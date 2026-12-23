"""Lightweight FTP session state machine (Phase 6).

Drives which commands are legal "right now" and advances state from the
server's response code. Intentionally small: it models only the MVP subset,
not all of FTP.

States: CONNECTED -> USER_SENT -> AUTHENTICATED -> TRANSFER_READY -> TRANSFER -> CLOSED
"""
from __future__ import annotations

from typing import List, Optional

from src.grammar.grammar import Grammar


class FTPStateMachine:
    def __init__(self, grammar: Grammar, start_state: str = "CONNECTED") -> None:
        self.grammar = grammar
        self.start_state = start_state
        self.state = start_state
        self.history: List[str] = [start_state]

    def reset(self) -> None:
        self.state = self.start_state
        self.history = [self.start_state]

    def get_current_state(self) -> str:
        return self.state

    def can_execute(self, command: str) -> bool:
        """True if `command` is grammar-valid in the current state."""
        name = command.strip().split(" ", 1)[0].upper()
        valid = self.grammar.valid_states(name)
        return self.state in valid

    def apply(self, command: str, response_code: Optional[str]) -> str:
        """Advance state using the command's transition table and the code.

        Returns the new state. Unknown codes leave the state unchanged, which
        is the honest behaviour for an abnormal/unexpected server reply.
        """
        name = command.strip().split(" ", 1)[0].upper()
        transitions = self.grammar.transitions(name)
        if response_code and response_code in transitions:
            self.state = transitions[response_code]
        self.history.append(self.state)
        return self.state

    def states_reached(self) -> List[str]:
        return list(dict.fromkeys(self.history))  # unique, order-preserving
