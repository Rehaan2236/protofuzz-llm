"""Plateau detector (Phase 11 / Module 8).

Declares a plateau when no new response codes, states, or log lines have
appeared for `window` consecutive test cases. Intentionally simple.
"""
from __future__ import annotations

from dataclasses import dataclass


@dataclass
class PlateauDetector:
    window: int = 100
    _stale: int = 0

    def observe(self, progress_update: dict) -> bool:
        """Feed one ProgressSignal.update() result. Returns True on plateau."""
        gained = (progress_update.get("new_codes", 0)
                  + progress_update.get("new_states", 0)
                  + progress_update.get("new_logs", 0))
        if gained > 0:
            self._stale = 0
        else:
            self._stale += 1
        return self._stale >= self.window

    def reset(self) -> None:
        self._stale = 0

    @property
    def stale_count(self) -> int:
        return self._stale
