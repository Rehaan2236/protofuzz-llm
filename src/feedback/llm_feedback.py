"""Claude plateau-recovery feedback (Phase 12 / Module 9).

On a plateau, send the current grammar + recent attempts + progress snapshot
to Claude and ask for NEW seed structures / mutation ideas as STRICT JSON.
Everything is validated before use; the fuzzer stays in control. Degrades
gracefully (returns None) when no key/SDK is available or the output is bad.
"""
from __future__ import annotations

import json
import logging
import os
import re
from pathlib import Path
from typing import Any, Dict, List, Optional

logger = logging.getLogger("protofuzz.llm_feedback")
PROJECT_ROOT = Path(__file__).resolve().parents[2]

FEEDBACK_PROMPT = """You are assisting a grammar-based FTP fuzzer that has
plateaued. Given the current grammar, recent mutation strategies tried, the
states reached, and the response codes seen, suggest NEW ideas to escape the
plateau. Output STRICT JSON ONLY in this shape:

{{
  "new_seed_commands": [["USER anonymous","PASS x","PASV","LIST"]],
  "suggested_strategies": ["oversized_field","command_reorder"],
  "notes": "one short sentence"
}}

CURRENT GRAMMAR COMMANDS: {commands}
STATES REACHED: {states}
RESPONSE CODES SEEN: {codes}
STRATEGIES ALREADY TRIED: {tried}
Return JSON only.
"""

_ALLOWED_VERBS_HINT = {"USER", "PASS", "SYST", "PWD", "TYPE", "PASV", "LIST", "QUIT"}


def _strip_to_json(text: str) -> str:
    text = text.strip()
    if text.startswith("```"):
        text = re.sub(r"^```[a-zA-Z]*\n", "", text)
        text = re.sub(r"\n```$", "", text)
    s, e = text.find("{"), text.rfind("}")
    return text[s:e + 1] if s != -1 and e > s else text


def validate_feedback(data: Any) -> List[str]:
    errs: List[str] = []
    if not isinstance(data, dict):
        return ["feedback must be a JSON object"]
    seeds = data.get("new_seed_commands", [])
    if not isinstance(seeds, list):
        errs.append("new_seed_commands must be a list")
    else:
        for i, seq in enumerate(seeds):
            if not isinstance(seq, list) or not all(isinstance(x, str) for x in seq):
                errs.append(f"new_seed_commands[{i}] must be a list of strings")
    if not isinstance(data.get("suggested_strategies", []), list):
        errs.append("suggested_strategies must be a list")
    return errs


def request_feedback(
    grammar_commands: List[str],
    states_reached: List[str],
    codes_seen: List[str],
    strategies_tried: List[str],
    model: Optional[str] = None,
) -> Optional[Dict[str, Any]]:
    try:
        from dotenv import load_dotenv  # type: ignore
        load_dotenv(PROJECT_ROOT / ".env")
    except Exception:
        pass

    try:
        import anthropic  # type: ignore
    except ImportError:
        logger.info("anthropic SDK missing; skipping plateau feedback.")
        return None

    key = os.environ.get("ANTHROPIC_API_KEY")
    if not key or "REPLACE_ME" in key:
        logger.info("No ANTHROPIC_API_KEY; skipping plateau feedback.")
        return None

    model = model or os.environ.get("ANTHROPIC_MODEL", "claude-sonnet-4-5")
    prompt = FEEDBACK_PROMPT.format(
        commands=", ".join(grammar_commands),
        states=", ".join(states_reached),
        codes=", ".join(codes_seen),
        tried=", ".join(strategies_tried),
    )
    try:
        client = anthropic.Anthropic(api_key=key)
        msg = client.messages.create(
            model=model, max_tokens=1500,
            messages=[{"role": "user", "content": prompt}],
        )
        raw = "".join(b.text for b in msg.content if getattr(b, "type", "") == "text")
        data = json.loads(_strip_to_json(raw))
    except Exception as e:  # noqa: BLE001
        logger.warning("plateau feedback failed: %s", e)
        return None

    errs = validate_feedback(data)
    if errs:
        logger.warning("plateau feedback rejected: %s", errs[:3])
        return None
    return data
