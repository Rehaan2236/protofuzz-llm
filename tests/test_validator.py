from src.grammar.grammar import Grammar
from src.grammar.validator import validate_grammar, is_valid


def test_valid_grammar_passes():
    g = Grammar.from_file()
    assert validate_grammar(g.data) == []
    assert is_valid(g.data)


def test_missing_top_level_key():
    bad = {"protocol": "FTP", "terminator": "\r\n", "commands": {}}  # no 'states'
    errs = validate_grammar(bad)
    assert any("states" in e for e in errs)


def test_bad_field_type_rejected():
    bad = {
        "protocol": "FTP", "terminator": "\r\n", "states": ["CONNECTED"],
        "commands": {"USER": {"syntax": "USER <u>", "valid_states": ["CONNECTED"],
                              "fields": {"u": {"type": "banana"}}}},
    }
    errs = validate_grammar(bad)
    assert any("banana" in e for e in errs)


def test_unknown_state_in_transition_rejected():
    bad = {
        "protocol": "FTP", "terminator": "\r\n", "states": ["CONNECTED"],
        "commands": {"USER": {"syntax": "USER <u>", "valid_states": ["CONNECTED"],
                              "fields": {}, "transitions": {"331": "GHOST_STATE"}}},
    }
    errs = validate_grammar(bad)
    assert any("GHOST_STATE" in e for e in errs)
