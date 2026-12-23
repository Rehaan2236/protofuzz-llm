from src.grammar.grammar import Grammar
from src.seeds.generator import generate_seed


def test_seed_is_state_valid():
    g = Grammar.from_file()
    seed = generate_seed(g)
    raws = [c["raw"] for c in seed["commands"]]
    assert raws[0].startswith("USER")
    assert raws[-1].startswith("QUIT")
    # AUTHENTICATED and TRANSFER_READY should both be reached
    assert "AUTHENTICATED" in seed["states"]
    assert "TRANSFER_READY" in seed["states"]
