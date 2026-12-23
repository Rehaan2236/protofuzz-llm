# Methodology / Algorithm

## Main fuzz loop (pseudocode)

```
grammar <- extract_grammar(RFC)          # Claude; validated; fallback on failure
assert validate_grammar(grammar) == []   # safety boundary
base_seed <- generate_seed(grammar)      # state-valid happy path
progress <- empty ProgressSignal
plateau  <- PlateauDetector(window)

for i in 1..N:
    if mode == baseline:
        mut <- random_byte_mutation(base_seed, rng=i)
    else:
        mut <- grammar_aware_mutation(base_seed, grammar, rng=i)

    result <- run_sequence(mut.mutated_sequence, grammar, SUT)   # deliver + record
    delta  <- progress.update(result.codes, result.states)

    kind <- classify(result)             # None | "hang" | "crash"
    if kind == "crash":
        dir <- capture(result, mut); build_report(dir)   # confirm later via replay

    if mode == protofuzz and plateau.observe(delta):
        ideas <- claude_feedback(grammar, progress, tried)  # validated JSON
        plateau.reset()

write results_<mode>.json
```

## Grammar-aware mutation (the core contribution)

Instead of random byte flips, each mutation is chosen from a strategy set that
keeps the packet *structurally close to valid* so it passes initial parsing but
is *semantically abnormal* enough to hit edge cases:

```
field-level : empty_field, max_length, oversized_field, boundary_values,
              special_characters, missing_argument, extra_argument,
              invalid_but_close_value, malformed_numeric_field,
              line_ending_mutation
sequence    : repeated_command, command_reorder
```

Every mutation records: original line, mutated line, strategy, target field/
index, and the protocol state it runs in — so any finding is explainable.

## State machine

A finite-state model (`CONNECTED -> USER_SENT -> AUTHENTICATED ->
TRANSFER_READY -> TRANSFER -> CLOSED`) decides which commands are legal now and
advances state from the server's response code. This keeps most generated
sequences accepted past authentication so the fuzzer reaches deeper code.

## Progress signal + plateau

Per test case we count newly-seen response codes, states reached, and log lines.
When the sum of new signal is zero for `window` consecutive tests, we declare a
plateau and (in protofuzz mode) ask Claude for new seed structures / strategies.

## Evaluation method

Run PROTOFUZZ and the random baseline from the **same harness, same SUT, same
seed**, varying only the mutation source. Compare unique response codes, unique
states reached, hangs, crash candidates, confirmed (replayed) crashes, API
calls, and wall-clock time. A negative result (no new bugs in a hardened vsftpd)
is a valid, reportable outcome.
