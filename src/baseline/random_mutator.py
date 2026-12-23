"""Random-mutation baseline (Phase 16 / Module 11).

Same seed, same harness, same SUT -- the ONLY difference from PROTOFUZZ is that
mutation is byte/char-random and grammar-UNaware. This is the control the
proposal requires for the comparison.
"""
from __future__ import annotations

import random
from dataclasses import dataclass, field
from typing import Any, Dict, List, Optional

PRINTABLE = [chr(c) for c in range(33, 127)]


@dataclass
class RandomMutation:
    strategy: str
    target_index: int
    original: str
    mutated: str
    original_sequence: List[str]
    mutated_sequence: List[str]

    def to_dict(self) -> Dict[str, Any]:
        return {
            "strategy": self.strategy, "scope": "field", "target_index": self.target_index,
            "target": f"index {self.target_index}", "state": "N/A",
            "original": self.original, "mutated": self.mutated,
            "original_sequence": self.original_sequence,
            "mutated_sequence": self.mutated_sequence,
        }


def _random_bytes_edit(line: str, rng: random.Random) -> str:
    chars = list(line)
    if not chars:
        return "".join(rng.choice(PRINTABLE) for _ in range(rng.randint(1, 20)))
    op = rng.choice(["flip", "insert", "delete", "truncate", "extend"])
    i = rng.randrange(len(chars))
    if op == "flip":
        chars[i] = rng.choice(PRINTABLE)
    elif op == "insert":
        chars.insert(i, rng.choice(PRINTABLE))
    elif op == "delete":
        chars.pop(i)
    elif op == "truncate":
        chars = chars[:i]
    elif op == "extend":
        chars += [rng.choice(PRINTABLE) for _ in range(rng.randint(1, 2048))]
    return "".join(chars)


def mutate_seed_random(seed: Dict[str, Any], rng_seed: Optional[int] = None) -> RandomMutation:
    rng = random.Random(rng_seed)
    original = [c["raw"] for c in seed["commands"]]
    if not original:
        return RandomMutation("random_bytes", 0, "", "", [], [])
    idx = rng.randrange(len(original))
    mutated_line = _random_bytes_edit(original[idx], rng)
    mutated = list(original)
    mutated[idx] = mutated_line
    return RandomMutation(
        strategy="random_bytes", target_index=idx,
        original=original[idx], mutated=mutated_line,
        original_sequence=original, mutated_sequence=mutated,
    )
