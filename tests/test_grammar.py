from src.grammar.grammar import Grammar


def test_load_fallback_grammar():
    g = Grammar.from_file()
    assert g.protocol == "FTP"
    assert "USER" in g.command_names()
    assert "QUIT" in g.command_names()


def test_fields_and_defaults():
    g = Grammar.from_file()
    assert g.default_value("USER", "username") == "anonymous"
    assert g.default_value("TYPE", "type_code") == "I"
    assert g.valid_states("PASV") == ["AUTHENTICATED"]


def test_transitions():
    g = Grammar.from_file()
    assert g.transitions("USER").get("331") == "USER_SENT"
    assert g.transitions("PASS").get("230") == "AUTHENTICATED"
