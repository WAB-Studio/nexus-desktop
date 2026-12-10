# Model eval results

Latest run: 2026-12-10, 200 phrases in `eval/phrases/`, fake apps answering in the real apps' shapes, the real
sidecar and the PC's Claude Code session. Rule (SPEC §3): the fastest model with at least 95 % accuracy wins.
Full report, with every failure: [`docs/eval-2026-12-10.md`](../docs/eval-2026-12-10.md); raw replies in
`eval/raw/2026-12-10/`.

| Model | Accuracy (run B) | Mean | p50 | p95 (435 calls over three runs) |
| --- | --- | --- | --- | --- |
| `claude-haiku-5-5` | 96.5 % (193/200) | 5.6 s | 5.3 s | 8.8 s |
| `claude-sonnet-5-5` | 98.5 % (197/200) | 4.9 s | 4.6 s | 8.1 s |
| **`claude-opus-5-5`** | **98.5 % (197/200)** | **4.4 s** | **4.2 s** | **6.6 s** |

**Winner: `claude-opus-5-5`**, the interpreter's default (`adapters/claude/mod.rs`, `DEFAULT_MODEL`). The previous run
(2026-12-09, 149 phrases) had picked `claude-sonnet-5-5`.

Rerun with `npm run build:sidecar` and `node eval/run.mjs --workers 3 --pause 1500` when the rules change or a new
model comes out (outputs go to `eval/out/`, not committed).
