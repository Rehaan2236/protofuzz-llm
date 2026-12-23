"""Mutation orchestrator (Phase 8 / Module 6).

Takes a valid seed sequence and applies exactly one grammar-aware mutation
(field-level or sequence-level), recording full provenance:
original, mutated, strategy, target field/index, and the state the mutated
command runs in.

Deterministic: pass a `rng_seed` to reproduce a mutation exactly.

CLI:  python -m src.mutation.mutator --seed seeds/seed_001.json
"""
from __future__ import annotations

import argparse
import json
import random
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Any, Dict, List, Optional

from src.grammar.grammar import Grammar
from src.mutation import strategies as S
from src.state.ftp_state import FTPStateMachine

PROJECT_ROOT = Path(__file__).resolve().parents[2]


@dataclass
class Mutation:
    strategy: str
    scope: str                 # "field" or "sequence"
    target_index: int          # which command (-1 for whole-sequence)
    state: str                 # state the mutated command runs in
    original: str              # original line (or "<sequence>")
    mutated: str               # mutated line (or joined sequence)
    original_sequence: List[str]
    mutated_sequence: List[str]

    def to_dict(self) -> Dict[str, Any]:
        d = asdict(self)
        # "target" is the proposal's metadata key: which field/command was hit.
        d["target"] = (f"index {self.target_index}" if self.scope == "field"
                       else "whole-sequence")
        return d


def _seed_lines(seed: Dict[str, Any]) -> List[str]:
    return [c["raw"] for c in seed["commands"]]


def _state_for_index(seed: Dict[str, Any], idx: int) -> str:
    cmds = seed.get("commands", [])
    if 0 <= idx < len(cmds):
        return cmds[idx].get("state_before", "CONNECTED")
    return "CONNECTED"


def mutate_seed(
    seed: Dict[str, Any],
    grammar: Grammar,
    rng_seed: Optional[int] = None,
    force_strategy: Optional[str] = None,
) -> Mutation:
    rng = random.Random(rng_seed)
    original = _seed_lines(seed)

    all_field = list(S.FIELD_STRATEGIES.keys())
    all_seq = list(S.SEQUENCE_STRATEGIES.keys())
    pool = all_field + all_seq
    name = force_strategy or rng.choice(pool)

    if name in S.SEQUENCE_STRATEGIES:
        mutated = S.SEQUENCE_STRATEGIES[name](list(original), grammar, rng)
        return Mutation(
            strategy=name, scope="sequence", target_index=-1, state="N/A",
            original="<sequence>", mutated="<sequence>",
            original_sequence=original, mutated_sequence=mutated,
        )

    # field-level: pick a command the strategy actually applies to
    fn = S.FIELD_STRATEGIES[name]
    indices = list(range(len(original)))
    rng.shuffle(indices)
    for idx in indices:
        out = fn(original[idx], grammar)
        if out is not None and out != original[idx]:
            mutated = list(original)
            mutated[idx] = out
            return Mutation(
                strategy=name, scope="field", target_index=idx,
                state=_state_for_index(seed, idx),
                original=original[idx], mutated=out,
                original_sequence=original, mutated_sequence=mutated,
            )
    # strategy did not apply anywhere -> fall back to extra_argument on index 0
    out = S.extra_argument(original[0], grammar) if original else ""
    mutated = list(original)
    if original:
        mutated[0] = out
    return Mutation(
        strategy="extra_argument", scope="field", target_index=0,
        state=_state_for_index(seed, 0),
        original=original[0] if original else "", mutated=out,
        original_sequence=original, mutated_sequence=mutated,
    )


def save_mutation(mut: Mutation, out: Path) -> Path:
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(mut.to_dict(), indent=2), encoding="utf-8")
    return out


def _main() -> int:
    ap = argparse.ArgumentParser(description="Apply one grammar-aware mutation to a seed.")
    ap.add_argument("--seed", default=str(PROJECT_ROOT / "seeds" / "seed_001.json"))
    ap.add_argument("--strategy", default=None, help="force a specific strategy")
    ap.add_argument("--rng", type=int, default=None, help="rng seed for reproducibility")
    ap.add_argument("--out", default=str(PROJECT_ROOT / "mutations" / "mutation_001.json"))
    args = ap.parse_args()

    grammar = Grammar.from_file()
    seed = json.loads(Path(args.seed).read_text(encoding="utf-8"))
    mut = mutate_seed(seed, grammar, rng_seed=args.rng, force_strategy=args.strategy)
    path = save_mutation(mut, Path(args.out))

    print(f"Strategy : {mut.strategy} ({mut.scope})")
    if mut.scope == "field":
        print(f"State    : {mut.state}")
        print(f"Original : {mut.original!r}")
        print(f"Mutated  : {mut.mutated!r}")
    else:
        print("Original :", " | ".join(mut.original_sequence))
        print("Mutated  :", " | ".join(mut.mutated_sequence))
    print(f"Wrote {path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(_main())
