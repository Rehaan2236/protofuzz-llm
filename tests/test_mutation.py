from src.grammar.grammar import Grammar
from src.seeds.generator import generate_seed
from src.mutation.mutator import mutate_seed
from src.mutation import strategies as S


def _seed():
    return generate_seed(Grammar.from_file())


def test_oversized_field_is_longer():
    g = Grammar.from_file()
    out = S.oversized_field("USER anonymous", g)
    assert out is not None and len(out) > len("USER anonymous")


def test_missing_argument_drops_args():
    g = Grammar.from_file()
    assert S.missing_argument("USER anonymous", g) == "USER"


def test_invalid_but_close_enum():
    g = Grammar.from_file()
    out = S.invalid_but_close_value("TYPE I", g)
    assert out == "TYPE Z"


def test_mutate_seed_records_provenance():
    g = Grammar.from_file()
    mut = mutate_seed(_seed(), g, rng_seed=1, force_strategy="special_characters")
    assert mut.strategy == "special_characters"
    assert mut.original != mut.mutated
    assert len(mut.mutated_sequence) == len(mut.original_sequence)


def test_mutation_is_deterministic():
    g = Grammar.from_file()
    a = mutate_seed(_seed(), g, rng_seed=42)
    b = mutate_seed(_seed(), g, rng_seed=42)
    assert a.strategy == b.strategy
    assert a.mutated_sequence == b.mutated_sequence


def test_sequence_reorder_keeps_commands():
    g = Grammar.from_file()
    mut = mutate_seed(_seed(), g, rng_seed=3, force_strategy="command_reorder")
    assert sorted(mut.mutated_sequence) == sorted(mut.original_sequence)
