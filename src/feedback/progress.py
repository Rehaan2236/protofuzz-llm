"""Progress signal (Phase 10 / Module 8).

Tracks, across all test cases run so far:
  - diversity of server response codes
  - distinct protocol states reached
  - unique server log lines (when the harness supplies them)

For each test it reports how many NEW codes / states / log lines appeared,
which is what the plateau detector consumes.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Dict, Iterable, List, Set


@dataclass
class ProgressSignal:
    seen_codes: Set[str] = field(default_factory=set)
    seen_states: Set[str] = field(default_factory=set)
    seen_log_lines: Set[str] = field(default_factory=set)
    tests: int = 0

    def update(
        self,
        response_codes: Iterable[str],
        states_reached: Iterable[str],
        log_lines: Iterable[str] = (),
    ) -> Dict[str, int]:
        self.tests += 1
        new_codes = {c for c in response_codes if c and c not in self.seen_codes}
        new_states = {s for s in states_reached if s and s not in self.seen_states}
        new_logs = {l for l in log_lines if l and l not in self.seen_log_lines}
        self.seen_codes |= new_codes
        self.seen_states |= new_states
        self.seen_log_lines |= new_logs
        return {
            "test": self.tests,
            "new_codes": len(new_codes),
            "new_states": len(new_states),
            "new_logs": len(new_logs),
            "total_codes": len(self.seen_codes),
            "total_states": len(self.seen_states),
        }

    def snapshot(self) -> Dict[str, List[str]]:
        return {
            "response_codes": sorted(self.seen_codes),
            "states_reached": sorted(self.seen_states),
            "log_lines": sorted(self.seen_log_lines),
        }
