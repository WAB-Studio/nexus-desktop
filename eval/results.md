# Model eval results

Run on 2026-12-09 with `node eval/run.mjs` (149 phrases in `eval/phrases/`, fake apps with fixed reference data,
the real sidecar and the PC's Claude Code session). Rule (SPEC §3): the fastest model with at least 95 % accuracy wins.

| Model | Accuracy | Mean | p50 | p95 |
| --- | --- | --- | --- | --- |
| `claude-haiku-5-5` | 95.3 % (142/149) | 4.3 s | 4.1 s | 6.2 s |
| **`claude-sonnet-5-5`** | **98.0 % (146/149)** | **4.0 s** | **3.3 s** | 8.4 s |
| `claude-opus-5-5` | 98.7 % (147/149) | 5.0 s | 4.1 s | 9.1 s |

**Winner: `claude-sonnet-5-5`**, now the interpreter's default (`adapters/claude/mod.rs`, `DEFAULT_MODEL`). It is the
fastest on mean and median and well above the bar; Haiku only just passes and is slower on average. Latency includes
the read-only lookups Claude makes for ids and depends on API load at the time of the run.

## Failures

- All models: a bare amount with an ambiguous object ("moto 21.400") and a large supplier payment ("paneles proveedor C
  17 millones") where the expected account or kind wasn't clear from the phrase alone.
- Sonnet and Opus: a loan to a person paid in cash, proposed with a different account than expected.
- Haiku only: purchases for another person (`forPerson`), a card named by its nickname, a relative date ("ayer"), and a
  Nodex note whose folder it didn't look up.

## Fixes made during the eval

- The sidecar drops `x-*` keywords (the card's `x-card`) from action schemas: Claude Code's structured output rejected
  them.
- The prompt and `rules/homefund/rules.md` say more clearly that ids come from the read-only tools and how to treat a
  purchase for someone else. Haiku was re-run after these fixes; Sonnet and Opus ran just before them.

Re-run with `node eval/run.mjs` when the rules change or a new model comes out (outputs go to `eval/out/`, not committed).
