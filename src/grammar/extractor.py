"""Claude-driven grammar extraction (Phase 4).

Pipeline:  RFC 959 text  ->  Claude API  ->  strict JSON grammar
                                             -> validate -> cache

Design rule from the proposal: the LLM ONLY produces the grammar. Its output
is validated by validator.py before any other module touches it. If the API
key is missing, the SDK is absent, the call fails, or the JSON is malformed
after retries, we fall back to the committed hand-written grammar so the rest
of the system still works.

CLI:  python -m src.grammar.extractor [--rfc data/sample_rfc.txt]
"""
from __future__ import annotations

import argparse
import json
import logging
import os
import re
from pathlib import Path
from typing import Any, Dict, Optional

from src.grammar.grammar import Grammar
from src.grammar.validator import validate_grammar

logger = logging.getLogger("protofuzz.extractor")

PROJECT_ROOT = Path(__file__).resolve().parents[2]
FALLBACK_GRAMMAR = PROJECT_ROOT / "grammar" / "ftp_grammar.json"
GENERATED_GRAMMAR = PROJECT_ROOT / "grammar" / "ftp_grammar.generated.json"
CACHE_DIR = PROJECT_ROOT / "grammar" / ".cache"
DEFAULT_RFC = PROJECT_ROOT / "data" / "sample_rfc.txt"

MVP_COMMANDS = ["USER", "PASS", "SYST", "PWD", "TYPE", "PASV", "LIST", "QUIT"]

PROMPT_TEMPLATE = """You are a protocol-grammar extraction tool. Read the FTP
specification text below (RFC 959) and output a machine-readable grammar as
STRICT JSON ONLY. No prose, no markdown fences, no commentary.

Extract ONLY these commands: {commands}.

Output EXACTLY this JSON shape:
{{
  "protocol": "FTP",
  "rfc": "959",
  "terminator": "\\r\\n",
  "states": ["CONNECTED","USER_SENT","AUTHENTICATED","TRANSFER_READY","TRANSFER","CLOSED"],
  "commands": {{
    "USER": {{
      "syntax": "USER <username>",
      "fields": {{"username": {{"type":"string","min_length":1,"max_length":64,"required":true,"default":"anonymous"}}}},
      "valid_states": ["CONNECTED"],
      "success_codes": ["331","230"],
      "transitions": {{"331":"USER_SENT","230":"AUTHENTICATED"}}
    }}
  }}
}}

Rules:
- field "type" must be one of: "string", "int", "enum". enum fields need a "values" list.
- "valid_states" and every transition target must be one of the declared states.
- transition keys are 3-digit response codes as strings.
- Return JSON only.

SPECIFICATION TEXT:
{rfc_text}
"""


def _load_dotenv() -> None:
    try:
        from dotenv import load_dotenv  # type: ignore
        load_dotenv(PROJECT_ROOT / ".env")
    except Exception:
        pass  # dotenv is optional; env vars may already be set


def _strip_to_json(text: str) -> str:
    """Claude is asked for raw JSON, but defensively strip ``` fences / prose."""
    text = text.strip()
    if text.startswith("```"):
        text = re.sub(r"^```[a-zA-Z]*\n", "", text)
        text = re.sub(r"\n```$", "", text)
    start, end = text.find("{"), text.rfind("}")
    if start != -1 and end != -1 and end > start:
        return text[start:end + 1]
    return text


def _call_claude(prompt: str, model: str, max_retries: int = 2) -> Optional[Dict[str, Any]]:
    try:
        import anthropic  # type: ignore
    except ImportError:
        logger.warning("anthropic SDK not installed; cannot call Claude.")
        return None

    api_key = os.environ.get("ANTHROPIC_API_KEY")
    if not api_key or "REPLACE_ME" in api_key:
        logger.warning("ANTHROPIC_API_KEY not set; skipping live extraction.")
        return None

    client = anthropic.Anthropic(api_key=api_key)
    last_err: Optional[str] = None
    for attempt in range(1, max_retries + 2):
        try:
            logger.info("Claude extraction attempt %d (model=%s)", attempt, model)
            msg = client.messages.create(
                model=model,
                max_tokens=4000,
                messages=[{"role": "user", "content": prompt}],
            )
            raw = "".join(
                block.text for block in msg.content if getattr(block, "type", "") == "text"
            )
            data = json.loads(_strip_to_json(raw))
            return data
        except json.JSONDecodeError as e:
            last_err = f"malformed JSON: {e}"
        except Exception as e:  # network / auth / rate-limit
            last_err = f"{type(e).__name__}: {e}"
        logger.warning("attempt %d failed: %s", attempt, last_err)
    logger.error("all Claude attempts failed: %s", last_err)
    return None


def extract_grammar(
    rfc_path: Path | str = DEFAULT_RFC,
    model: Optional[str] = None,
    use_cache: bool = True,
) -> Grammar:
    """Return a validated Grammar. Falls back to the hand-written grammar on any failure."""
    _load_dotenv()
    model = model or os.environ.get("ANTHROPIC_MODEL", "claude-sonnet-4-5")
    rfc_path = Path(rfc_path)

    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    cache_file = CACHE_DIR / "grammar.json"
    if use_cache and cache_file.exists():
        try:
            data = json.loads(cache_file.read_text(encoding="utf-8"))
            if not validate_grammar(data):
                logger.info("using cached grammar: %s", cache_file)
                return Grammar.from_dict(data)
        except Exception:
            pass

    if not rfc_path.exists():
        logger.warning("RFC text %s not found; using fallback grammar.", rfc_path)
        return Grammar.from_file(FALLBACK_GRAMMAR)

    rfc_text = rfc_path.read_text(encoding="utf-8", errors="replace")[:60000]
    prompt = PROMPT_TEMPLATE.format(commands=", ".join(MVP_COMMANDS), rfc_text=rfc_text)

    data = _call_claude(prompt, model)
    if data is None:
        logger.info("Falling back to hand-written grammar: %s", FALLBACK_GRAMMAR)
        return Grammar.from_file(FALLBACK_GRAMMAR)

    errors = validate_grammar(data)
    if errors:
        logger.error("Claude grammar failed validation (%d errors); using fallback.", len(errors))
        for e in errors[:5]:
            logger.error("  - %s", e)
        return Grammar.from_file(FALLBACK_GRAMMAR)

    GENERATED_GRAMMAR.write_text(json.dumps(data, indent=2), encoding="utf-8")
    cache_file.write_text(json.dumps(data, indent=2), encoding="utf-8")
    logger.info("Claude grammar validated and written to %s", GENERATED_GRAMMAR)
    return Grammar.from_dict(data)


def _main() -> int:
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")
    ap = argparse.ArgumentParser(description="Extract an FTP grammar from an RFC using Claude.")
    ap.add_argument("--rfc", default=str(DEFAULT_RFC), help="path to RFC/spec text")
    ap.add_argument("--no-cache", action="store_true", help="ignore cached grammar")
    args = ap.parse_args()

    g = extract_grammar(args.rfc, use_cache=not args.no_cache)
    source = "Claude-generated" if GENERATED_GRAMMAR.exists() else "hand-written fallback"
    print(f"Grammar ready ({source}). Commands: {', '.join(g.command_names())}")
    return 0


if __name__ == "__main__":
    raise SystemExit(_main())
