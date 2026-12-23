"""Dashboard API adapter tests (no live SUT required).

Covers the network-safety boundary (fixed target, no overrides), input
validation, the offline demo run end-to-end through the real CLI, and graceful
handling of missing artifacts. Skips if FastAPI is not installed.
"""
import os
import time

import pytest

pytest.importorskip("fastapi")
pytest.importorskip("httpx")


@pytest.fixture(scope="module")
def client(tmp_path_factory):
    os.environ["PROTOFUZZ_API_RUNS_DIR"] = str(tmp_path_factory.mktemp("runs"))
    from fastapi.testclient import TestClient
    from api.server import app
    return TestClient(app)


def _sut_up():
    from src.harness.monitor import is_server_up
    return is_server_up("127.0.0.1", 2121, timeout=0.5)


# ---------------------------------------------------------------- safety
def test_health_reports_fixed_loopback_target_and_no_secrets(client):
    r = client.get("/api/health")
    assert r.status_code == 200
    body = r.json()
    assert body["sut"]["host"] == "127.0.0.1" and body["sut"]["port"] == 2121
    key = os.environ.get("ANTHROPIC_API_KEY")
    if key:
        assert key not in r.text
    assert "sk-ant" not in r.text


def test_config_target_not_overridable(client):
    t = client.get("/api/config").json()["target"]
    assert t == {"host": "127.0.0.1", "port": 2121, "overridable": False}


@pytest.mark.parametrize("extra", [{"host": "10.0.0.5"}, {"port": 21}, {"target": "example.com:21"}])
def test_run_request_rejects_target_fields(client, extra):
    r = client.post("/api/runs", json={"mode": "protofuzz", "iterations": 5, "confirm_live": True, **extra})
    assert r.status_code == 422
    assert r.json()["error"]["code"] == "invalid_request"


def test_execute_rejects_target_fields(client):
    r = client.post("/api/sut/execute", json={"confirm": True, "host": "192.168.1.10"})
    assert r.status_code == 422


def test_argv_builder_refuses_host_override():
    from api import safety
    with pytest.raises(safety.UnsafeCommand):
        safety.python_module_argv("src.main", "--run", "--host", "8.8.8.8")
    with pytest.raises(safety.UnsafeCommand):
        safety.python_module_argv("src.main", "--run", "--port=21")


def test_child_env_forces_loopback(monkeypatch):
    from api import safety
    monkeypatch.setenv("PROTOFUZZ_HOST", "203.0.113.9")
    monkeypatch.setenv("PROTOFUZZ_PORT", "21")
    env = safety.child_env()
    assert env["PROTOFUZZ_HOST"] == "127.0.0.1" and env["PROTOFUZZ_PORT"] == "2121"


# ---------------------------------------------------------------- validation
@pytest.mark.parametrize("n", [0, -5, 5001, 10**9])
def test_iteration_limits(client, n):
    r = client.post("/api/runs", json={"mode": "baseline", "iterations": n, "confirm_live": True})
    assert r.status_code == 422


def test_live_requires_confirmation(client):
    r = client.post("/api/runs", json={"mode": "protofuzz", "iterations": 5})
    assert r.status_code == 400
    assert r.json()["error"]["code"] == "confirmation_required"


@pytest.mark.skipif(_sut_up(), reason="SUT is running; this checks the SUT-down path")
def test_live_refused_when_sut_down_no_fixture_substitution(client):
    r = client.post("/api/runs", json={"mode": "protofuzz", "iterations": 5, "confirm_live": True})
    assert r.status_code == 503
    assert r.json()["error"]["code"] == "sut_unavailable"


def test_unknown_strategy_rejected(client):
    r = client.post("/api/mutations", json={"strategy": "rm_rf"})
    assert r.status_code == 422


# ---------------------------------------------------------------- functionality
def test_strategies_match_backend(client):
    from src.mutation import strategies as S
    names = {s["name"] for s in client.get("/api/strategies").json()["strategies"] if s["engine"] == "grammar"}
    assert names == set(S.FIELD_STRATEGIES) | set(S.SEQUENCE_STRATEGIES)


def test_grammar_endpoint_validates_fallback(client):
    g = client.get("/api/grammar").json()["grammars"]
    fb = next(x for x in g if x["provenance"] == "fallback")
    assert fb["exists"] and fb["valid"] and fb["stats"]["commands"] == 8


def test_mutation_preview_each_strategy(client):
    for s in client.get("/api/strategies").json()["strategies"]:
        body = {"rng": 3, "engine": s["engine"]}
        if s["engine"] == "grammar":
            body["strategy"] = s["name"]
        r = client.post("/api/mutations", json=body)
        assert r.status_code == 200, r.text
        m = r.json()
        assert len(m["static_checks"]) == len(m["mutation"]["mutated_sequence"])


def test_seed_generation_without_saving(client):
    r = client.post("/api/seeds", json={"name": "seed_test", "save": False})
    assert r.status_code == 200
    assert r.json()["saved_to"] is None
    assert r.json()["seed"]["commands"][0]["command"] == "USER"


def test_offline_demo_run_end_to_end(client):
    r = client.post("/api/runs", json={"mode": "demo", "rng": 1})
    assert r.status_code == 201, r.text
    run_id = r.json()["run"]["id"]
    assert r.json()["run"]["target"] is None  # demo opens no socket
    for _ in range(120):
        run = client.get(f"/api/runs/{run_id}").json()["run"]
        if run["status"] not in ("queued", "running"):
            break
        time.sleep(0.25)
    assert run["status"] == "completed", run
    assert run["summary"]["fixture"] is True
    assert len(run["summary"]["exchanges"]) == 8
    assert "--no-llm" in run["command"]
    log = client.get(f"/api/runs/{run_id}/log").json()["text"]
    assert "LOCAL FIXTURES - NOT LIVE VSFTPD" in log
    # demo never yields results for evaluation
    assert client.get(f"/api/runs/{run_id}/results").status_code == 404


# ---------------------------------------------------------------- missing data
def test_artifact_path_traversal_blocked(client):
    for p in ["../.env", ".env", "src/main.py", "results/../.env", "C:/Windows/win.ini"]:
        assert client.get("/api/artifacts", params={"path": p}).status_code == 404


def test_missing_items_are_404(client):
    assert client.get("/api/runs/run_nope").status_code == 404
    assert client.get("/api/crashes/crash_999").status_code == 404
    assert client.get("/api/crashes/..%2F.env").status_code == 404
    assert client.get("/api/evaluation/datasets/cli:nothing").status_code == 404


def test_results_endpoint_handles_empty(client):
    r = client.get("/api/results")
    assert r.status_code == 200
    assert isinstance(r.json()["cli_results"], list)
