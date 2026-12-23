"""In-memory representation of an FTP grammar loaded from JSON.

Inputs:  a grammar dict or a path to a grammar JSON file.
Outputs: a Grammar object the state machine, seed generator and mutation
         engine all consume.
"""
from __future__ import annotations

import json
from pathlib import Path
from typing import Any, Dict, List, Optional

# Project root = three levels up from this file (src/grammar/grammar.py).
PROJECT_ROOT = Path(__file__).resolve().parents[2]
DEFAULT_GRAMMAR_PATH = PROJECT_ROOT / "grammar" / "ftp_grammar.json"


class Grammar:
    """Thin accessor over the grammar dict. Does not validate; use validator.py."""

    def __init__(self, data: Dict[str, Any]) -> None:
        self.data = data

    # ---- constructors -----------------------------------------------------
    @classmethod
    def from_file(cls, path: Optional[Path | str] = None) -> "Grammar":
        path = Path(path) if path else DEFAULT_GRAMMAR_PATH
        with open(path, "r", encoding="utf-8") as fh:
            return cls(json.load(fh))

    @classmethod
    def from_dict(cls, data: Dict[str, Any]) -> "Grammar":
        return cls(data)

    # ---- accessors --------------------------------------------------------
    @property
    def protocol(self) -> str:
        return self.data.get("protocol", "FTP")

    @property
    def terminator(self) -> str:
        return self.data.get("terminator", "\r\n")

    @property
    def states(self) -> List[str]:
        return list(self.data.get("states", []))

    @property
    def commands(self) -> Dict[str, Any]:
        return self.data.get("commands", {})

    def command_names(self) -> List[str]:
        return list(self.commands.keys())

    def get_command(self, name: str) -> Optional[Dict[str, Any]]:
        return self.commands.get(name.upper())

    def fields(self, name: str) -> Dict[str, Any]:
        cmd = self.get_command(name)
        return dict(cmd.get("fields", {})) if cmd else {}

    def valid_states(self, name: str) -> List[str]:
        cmd = self.get_command(name)
        return list(cmd.get("valid_states", [])) if cmd else []

    def transitions(self, name: str) -> Dict[str, str]:
        cmd = self.get_command(name)
        return dict(cmd.get("transitions", {})) if cmd else {}

    def default_value(self, name: str, field: str) -> str:
        spec = self.fields(name).get(field, {})
        if "default" in spec:
            return str(spec["default"])
        if spec.get("type") == "enum" and spec.get("values"):
            return str(spec["values"][0])
        return "x"


if __name__ == "__main__":
    g = Grammar.from_file()
    print(f"Loaded {g.protocol} grammar (RFC {g.data.get('rfc')})")
    print("Commands:", ", ".join(g.command_names()))
    print("States:  ", ", ".join(g.states))
