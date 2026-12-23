"""PROTOFUZZ-LLM command-line entry point.

Actions (pick one):
  --demo              offline pipeline demo on LOCAL FIXTURES (no server)
  --validate-grammar  validate grammar/ftp_grammar.json
  --generate-seed     generate a state-valid seed
  --mutate            apply one grammar-aware mutation to a seed
  --run               LIVE fuzz against real vsftpd (protofuzz mode)
  --baseline          LIVE fuzz against real vsftpd (random baseline)
  --results           export results.csv / results.json / graphs from real runs

The live actions target ONLY the local, isolated vsftpd SUT on 127.0.0.1.
"""
from __future__ import annotations

import argparse
import json
import logging
import os
import time
from pathlib import Path
from typing import List

from src.grammar.extractor import extract_grammar
from src.grammar.grammar import Grammar
from src.grammar.validator import validate_grammar
from src.seeds.generator import generate_seed, save_seed
from src.mutation.mutator import mutate_seed, save_mutation
from src.baseline.random_mutator import mutate_seed_random
from src.harness.runner import run_sequence
from src.harness.monitor import Outcome, is_server_up
from src.harness.fixture_responder import FixtureResponder
from src.state.ftp_state import FTPStateMachine
from src.feedback.progress import ProgressSignal
from src.feedback.plateau import PlateauDetector
from src.triage import crash_detector
from src.triage.reporter import build_report
from src.results import RunStats, save_json, export_csv, export_json, export_graphs

PROJECT_ROOT = Path(__file__).resolve().parents[1]
SEEDS_DIR = PROJECT_ROOT / "seeds"
MUT_DIR = PROJECT_ROOT / "mutations"
logger = logging.getLogger("protofuzz.main")
BAR = "=" * 44


def _load_grammar(prefer_llm: bool) -> Grammar:
    return extract_grammar() if prefer_llm else Grammar.from_file()


def _host_port(args):
    host = args.host or os.environ.get("PROTOFUZZ_HOST", "127.0.0.1")
    port = args.port or int(os.environ.get("PROTOFUZZ_PORT", "2121"))
    return host, port


# --------------------------------------------------------------------- demo
def action_demo(args) -> int:
    """Offline demo driven entirely by LOCAL FIXTURES. Never opens a socket."""
    print(BAR); print("PROTOFUZZ-LLM DEMO MODE")
    print("LOCAL FIXTURES - NOT LIVE VSFTPD"); print(BAR)

    print("\n[1] Loading grammar")
    grammar = _load_grammar(prefer_llm=not args.no_llm)
    print(f"[OK] commands: {', '.join(grammar.command_names())}")

    print("\n[2] FTP state machine + valid seed generation")
    seed = generate_seed(grammar)
    for c in seed["commands"]:
        print(f"      {c['state_before']:>14}  ->  {c['raw']}")
    print("[OK]")

    print("\n[3] Applying one grammar-aware mutation")
    mut = mutate_seed(seed, grammar, rng_seed=args.rng)
    mutated_lines = mut.mutated_sequence
    if mut.scope == "field":
        print(f"      strategy={mut.strategy}  state={mut.state}  target={mut.target_index}")
        print(f"      {mut.original!r}  ->  {mut.mutated!r}")
    else:
        print(f"      strategy={mut.strategy} (sequence-level)")
    print("[OK]")

    print("\n[4] Responses from LOCAL FIXTURE (no live server)")
    responder = FixtureResponder()
    sm = FTPStateMachine(grammar)
    prog = ProgressSignal()
    banner = responder.banner()
    codes = [banner.code]
    print(f"      <<< {banner.raw.strip()}")
    mutated_index = mut.target_index if mut.scope == "field" else -1
    for i, line in enumerate(mutated_lines):
        verb = line.strip().split(" ", 1)[0].upper()
        resp = responder.respond(verb, mutated=(i == mutated_index))
        sm.apply(verb, resp.code)
        codes.append(resp.code)
        print(f"      >>> {line.strip():<30} <<< {resp.raw.strip()}  ({sm.get_current_state()})")

    print("\n[5] Progress signal")
    upd = prog.update(codes, sm.states_reached())
    print(f"      new_codes={upd['new_codes']} new_states={upd['new_states']} "
          f"total_codes={upd['total_codes']} total_states={upd['total_states']}")

    print("\n[6] Result (demo classification over fixtures)")
    abnormal = any(c.startswith(("4", "5")) for c in codes)
    print("      abnormal response code observed" if abnormal else "      all nominal")
    print("      NOTE: demo uses fixtures; real crash/hang detection runs in --run.")
    print("\n" + BAR)
    return 0


# ----------------------------------------------------------------- live fuzz
def _append_progress(path: str, record: dict) -> None:
    """Optional per-test JSON-lines log (only written when --progress-file is given)."""
    with open(path, "a", encoding="utf-8") as fh:
        fh.write(json.dumps(record, default=str) + "\n")


def _run_live(mode: str, args) -> int:
    host, port = _host_port(args)
    if not is_server_up(host, port):
        print("ERROR:")
        print(f"  Live vsftpd SUT is unavailable at {host}:{port}.")
        print("  Start the SUT first (inside WSL2):")
        print("    bash scripts/start_sut.sh")
        print("  Then verify:")
        print("    python scripts/connectivity_test.py")
        return 2

    grammar = _load_grammar(prefer_llm=not args.no_llm)
    base_seed = generate_seed(grammar)
    prog = ProgressSignal()
    plateau = PlateauDetector(window=args.plateau_window)
    stats = RunStats(mode=mode)
    tried: List[str] = []
    t0 = time.time()

    for i in range(args.iterations):
        if mode == "baseline":
            mut = mutate_seed_random(base_seed, rng_seed=i)
        else:
            mut = mutate_seed(base_seed, grammar, rng_seed=i)
            tried.append(mut.strategy)
        mut_d = mut.to_dict()

        result = run_sequence(mut.mutated_sequence, grammar, host, port, seed_id=base_seed["id"])
        upd = prog.update(result.response_codes, result.states_reached)
        stats.per_test.append({
            "test": i + 1,
            "strategy": mut_d.get("strategy"),
            "state": mut_d.get("state"),
            "outcome": result.outcome,
            "response_codes": result.response_codes,
            "new_codes": upd["new_codes"],
            "new_states": upd["new_states"],
            "total_codes": upd["total_codes"],
            "total_states": upd["total_states"],
            "duration_s": result.duration_s,
        })

        kind = crash_detector.classify(result.to_dict(), host, port)
        crash_dir = None
        if kind == "hang":
            stats.hangs += 1
        elif kind == "crash":
            stats.crashes_candidate += 1
            d = crash_detector.capture(result.to_dict(), mut_d, kind)
            build_report(d)
            crash_dir = d.name

        plateaued = False
        if mode == "protofuzz" and plateau.observe(upd):
            plateaued = True
            logger.info("plateau at test %d", i + 1)
            if args.llm_feedback:
                from src.feedback.llm_feedback import request_feedback
                if request_feedback(grammar.command_names(), sorted(prog.seen_states),
                                    sorted(prog.seen_codes), tried[-10:]):
                    stats.api_calls += 1
            plateau.reset()

        if args.progress_file:
            _append_progress(args.progress_file, {
                **stats.per_test[-1],
                "ts": time.time(),
                "target_index": mut_d.get("target_index"),
                "original": mut_d.get("original"),
                "mutated": mut_d.get("mutated"),
                "states_reached": result.states_reached,
                "steps": result.steps,
                "error": result.error,
                "kind": kind,
                "crash_dir": crash_dir,
                "plateau": plateaued,
                "api_calls": stats.api_calls,
            })

    stats.tests_executed = args.iterations
    stats.unique_response_codes = sorted(prog.seen_codes)
    stats.unique_states = sorted(prog.seen_states)
    stats.duration_s = round(time.time() - t0, 3)
    out = save_json(stats)
    print(f"[DONE] mode={mode} tests={stats.tests_executed} "
          f"codes={len(stats.unique_response_codes)} states={len(stats.unique_states)} "
          f"hangs={stats.hangs} crash_candidates={stats.crashes_candidate} "
          f"api_calls={stats.api_calls}  ({stats.duration_s}s)")
    print(f"       wrote {out}")
    return 0


# ------------------------------------------------------------- simple actions
def action_validate(args) -> int:
    path = Path(args.grammar) if args.grammar else (PROJECT_ROOT / "grammar" / "ftp_grammar.json")
    data = json.loads(Path(path).read_text(encoding="utf-8"))
    errs = validate_grammar(data)
    if not errs:
        print(f"[OK] grammar valid: {path}")
        return 0
    print(f"[FAIL] grammar invalid: {path}")
    for e in errs:
        print("  -", e)
    return 1


def action_generate_seed(args) -> int:
    grammar = _load_grammar(prefer_llm=not args.no_llm)
    seed = generate_seed(grammar)
    out = save_seed(seed, Path(args.out) if args.out else SEEDS_DIR / "seed_001.json")
    print(f"Wrote {out}")
    for c in seed["commands"]:
        print(f"  {c['state_before']:>14}  ->  {c['raw']}")
    return 0


def action_mutate(args) -> int:
    grammar = _load_grammar(prefer_llm=not args.no_llm)
    seed_path = Path(args.seed) if args.seed else SEEDS_DIR / "seed_001.json"
    if not seed_path.exists():
        seed = generate_seed(grammar)
        save_seed(seed, seed_path)
    else:
        seed = json.loads(seed_path.read_text(encoding="utf-8"))
    mut = mutate_seed(seed, grammar, rng_seed=args.rng, force_strategy=args.strategy)
    out = save_mutation(mut, Path(args.out) if args.out else MUT_DIR / "mutation_001.json")
    print(f"Strategy : {mut.strategy} ({mut.scope})  target={mut.target_index}  state={mut.state}")
    print(f"Original : {mut.original!r}")
    print(f"Mutated  : {mut.mutated!r}")
    print(f"Wrote {out}")
    return 0


def action_results(args) -> int:
    csv_path = export_csv()
    json_path = export_json()
    graphs = export_graphs()
    if json_path and json_path.exists():
        print(f"[OK] {json_path}")
        print(f"[OK] {csv_path}")
    else:
        print("[WARN] no results_*.json yet -- run --run or --baseline first. NOT YET RUN.")
    for g in graphs:
        print(f"[OK] {g}")
    if not graphs:
        print("[INFO] no graphs (matplotlib missing or no results yet).")
    return 0


def build_parser() -> argparse.ArgumentParser:
    ap = argparse.ArgumentParser(prog="python -m src.main",
                                 description="LLM-guided grammar-based FTP fuzzer (local SUT only).")
    g = ap.add_mutually_exclusive_group()
    g.add_argument("--demo", action="store_true", help="offline pipeline demo on local fixtures")
    g.add_argument("--validate-grammar", dest="validate", action="store_true", help="validate the grammar JSON")
    g.add_argument("--generate-seed", dest="gen_seed", action="store_true", help="generate a valid seed")
    g.add_argument("--mutate", action="store_true", help="apply one grammar-aware mutation")
    g.add_argument("--run", action="store_true", help="LIVE fuzz vs real vsftpd (protofuzz)")
    g.add_argument("--baseline", action="store_true", help="LIVE fuzz vs real vsftpd (random baseline)")
    g.add_argument("--results", action="store_true", help="export results.csv / results.json / graphs")

    ap.add_argument("--iterations", type=int, default=100)
    ap.add_argument("--host", default=None)
    ap.add_argument("--port", type=int, default=None)
    ap.add_argument("--rng", type=int, default=0, help="rng seed (demo/mutate reproducibility)")
    ap.add_argument("--no-llm", action="store_true", help="skip Claude; use hand-written grammar")
    ap.add_argument("--plateau-window", type=int, default=50)
    ap.add_argument("--llm-feedback", action="store_true", help="call Claude on plateau (needs key)")
    ap.add_argument("--strategy", default=None, help="force a mutation strategy (--mutate)")
    ap.add_argument("--grammar", default=None, help="grammar path (--validate-grammar)")
    ap.add_argument("--seed", default=None, help="seed path (--mutate)")
    ap.add_argument("--out", default=None, help="output path (--generate-seed / --mutate)")
    ap.add_argument("--progress-file", default=None,
                    help="append one JSON line per test (--run/--baseline; used by the dashboard API)")
    return ap


def main(argv=None) -> int:
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")
    ap = build_parser()
    args = ap.parse_args(argv)

    if args.demo:
        return action_demo(args)
    if args.validate:
        return action_validate(args)
    if args.gen_seed:
        return action_generate_seed(args)
    if args.mutate:
        return action_mutate(args)
    if args.run:
        return _run_live("protofuzz", args)
    if args.baseline:
        return _run_live("baseline", args)
    if args.results:
        return action_results(args)

    ap.print_help()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
