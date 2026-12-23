from src.grammar.grammar import Grammar
from src.state.ftp_state import FTPStateMachine


def test_valid_progression():
    g = Grammar.from_file()
    sm = FTPStateMachine(g)
    assert sm.get_current_state() == "CONNECTED"
    assert sm.can_execute("USER anonymous")
    sm.apply("USER", "331")
    assert sm.get_current_state() == "USER_SENT"
    assert sm.can_execute("PASS test")
    sm.apply("PASS", "230")
    assert sm.get_current_state() == "AUTHENTICATED"


def test_invalid_command_in_state():
    g = Grammar.from_file()
    sm = FTPStateMachine(g)
    # LIST is only valid in TRANSFER_READY, not right after connecting
    assert not sm.can_execute("LIST")


def test_unknown_code_does_not_change_state():
    g = Grammar.from_file()
    sm = FTPStateMachine(g)
    sm.apply("USER", "999")  # abnormal reply
    assert sm.get_current_state() == "CONNECTED"
