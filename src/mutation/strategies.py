"""Grammar-aware mutation strategies (Phase 8 / Module 6).

Each strategy takes a parsed command (verb + argument tokens) plus the grammar
and returns a mutated raw line (or, for sequence-level strategies, a mutated
list of lines). The goal is "structurally close to valid but semantically
abnormal" -- NOT random byte soup.

A strategy returns None when it does not apply to the given command (e.g. you
cannot empty a field on SYST, which has no fields), so the mutator can skip it.
"""
from __future__ import annotations

from typing import Callable, Dict, List, Optional

from src.grammar.grammar import Grammar

SPECIAL = "%n%s;|&`$(){}[]<>'\"\\!*?~#"


def _split(raw: str):
    parts = raw.split(" ")
    return parts[0], parts[1:]


def _join(verb: str, args: List[str]) -> str:
    return " ".join([verb] + args) if args else verb


# ---- field-level strategies (operate on a single command line) -------------

def empty_field(raw: str, grammar: Grammar) -> Optional[str]:
    verb, args = _split(raw)
    if not args:
        return None
    return _join(verb, [""] + args[1:])


def max_length(raw: str, grammar: Grammar) -> Optional[str]:
    verb, args = _split(raw)
    fields = grammar.fields(verb)
    if not args or not fields:
        return None
    fname = next(iter(fields))
    hi = fields[fname].get("max_length", 64)
    return _join(verb, ["A" * int(hi)] + args[1:])


def oversized_field(raw: str, grammar: Grammar) -> Optional[str]:
    verb, args = _split(raw)
    fields = grammar.fields(verb)
    if not args:
        return None
    hi = 64
    if fields:
        hi = fields[next(iter(fields))].get("max_length", 64)
    return _join(verb, ["A" * (int(hi) * 64 + 1)] + args[1:])


def boundary_values(raw: str, grammar: Grammar) -> Optional[str]:
    verb, args = _split(raw)
    if not args:
        return None
    return _join(verb, ["A" * 0 + "A"] if False else [" "] + args[1:])  # single space arg


def special_characters(raw: str, grammar: Grammar) -> Optional[str]:
    verb, args = _split(raw)
    if not args:
        return None
    return _join(verb, [SPECIAL] + args[1:])


def missing_argument(raw: str, grammar: Grammar) -> Optional[str]:
    verb, args = _split(raw)
    if not args:
        return None
    return verb  # drop all arguments


def extra_argument(raw: str, grammar: Grammar) -> Optional[str]:
    verb, _args = _split(raw)
    return _join(verb, (_args or []) + ["EXTRA", "ARGS", "HERE"])


def invalid_but_close_value(raw: str, grammar: Grammar) -> Optional[str]:
    verb, args = _split(raw)
    fields = grammar.fields(verb)
    if not fields:
        return None
    fname, fspec = next(iter(fields.items()))
    if fspec.get("type") == "enum":
        return _join(verb, ["Z"] + args[1:])  # not in the enum
    return _join(verb, ["anonymou" if args and args[0] == "anonymous" else "almost"] + (args[1:] if args else []))


def malformed_numeric_field(raw: str, grammar: Grammar) -> Optional[str]:
    verb, args = _split(raw)
    if not args:
        return None
    return _join(verb, ["12abc34"] + args[1:])


def line_ending_mutation(raw: str, grammar: Grammar) -> Optional[str]:
    # Return a line that already carries a non-standard terminator. The client
    # only appends \r\n if none is present, so this travels as-is. Safe variant:
    # bare LF instead of CRLF.
    return raw + "\n"


FIELD_STRATEGIES: Dict[str, Callable[[str, Grammar], Optional[str]]] = {
    "empty_field": empty_field,
    "max_length": max_length,
    "oversized_field": oversized_field,
    "boundary_values": boundary_values,
    "special_characters": special_characters,
    "missing_argument": missing_argument,
    "extra_argument": extra_argument,
    "invalid_but_close_value": invalid_but_close_value,
    "malformed_numeric_field": malformed_numeric_field,
    "line_ending_mutation": line_ending_mutation,
}


# ---- sequence-level strategies (operate on the whole command list) ---------

def repeated_command(lines: List[str], grammar: Grammar, rng) -> List[str]:
    if not lines:
        return lines
    i = rng.randrange(len(lines))
    return lines[:i] + [lines[i], lines[i]] + lines[i + 1:]


def command_reorder(lines: List[str], grammar: Grammar, rng) -> List[str]:
    if len(lines) < 2:
        return lines
    out = list(lines)
    i, j = rng.sample(range(len(out)), 2)
    out[i], out[j] = out[j], out[i]
    return out


SEQUENCE_STRATEGIES: Dict[str, Callable[[List[str], Grammar, object], List[str]]] = {
    "repeated_command": repeated_command,
    "command_reorder": command_reorder,
}
