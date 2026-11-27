[![diff-speed-01-run-20261126](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/ngockhanh973/diff-speed-01-run-20261126-v2-local/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/ngockhanh973/diff-speed-01-run-20261126-v2-local/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126)

# diff-speed-01-run-20261126-v2-local

A faster drop-in for [makefun-diff 1.0.0](https://make.fun/bounty/diff-speed-01-run-20261126), built for the [diff-speed-01-run-20261126 bounty](https://make.fun/bounty/diff-speed-01-run-20261126) on make.fun. It returns exactly the reference's patch on every case — same hunks, same lines, byte for byte — and it returns it faster.

## Files

- `solve.js` — the solver: `run({ old, new })` returns the `makefun-diff/1` patch as one string.
- `main.ts` — the driver: reads `/input/cases.json` (or `MAKEFUN_INPUT_DIR`), answers each case with `run()`, writes `/output/answers.json` (or `MAKEFUN_OUTPUT_DIR`). Node 22, no dependencies, no network.
- `package.json` — `{"type": "module"}` so `solve.js` loads as an ES module.

## How it works

- **One shared interning pass.** Every distinct line is mapped once, through a single `Map`, to a small integer, so every comparison later on is an integer comparison against a flat `Int32Array`. Two lines share an id only when the strings match exactly, newline included, so CRLF lines and a bare final line stay distinct from their lookalikes.
- **Cuts the greedy path cannot dodge.** Before any search runs, the case is split into short pieces at points the greedy path is forced through: the middle of a run of at least 12 lines that each occur exactly once in both texts and line up in order. Skipping such a run would cost deleting and re-inserting its lines, more than any nearby ambiguity could ever repay, so no shortest script — the greedy one included — can avoid it. Repeated lines never anchor a cut, and moved blocks and swapped neighbours never become cuts either: the anchor chain is thinned to a longest increasing subsequence first, so a block's copies and a swapped pair drop out and land inside a piece instead.
- **The reference search, per piece.** Each piece runs the reference's own Myers search — shared prefix, then shared suffix, then the greedy forward search with deletion winning every tie, no edge diagonal pruned, every run of equal lines followed to its end — on one flat `Int32Array` holding all of its depth rows, reused from piece to piece. The script is rebuilt by walking those rows backwards with the same choice rule, so ties resolve exactly as the reference resolves them.
- **One patch pass.** Change blocks are gathered straight from the runs (3 kept lines of context, blocks at most 6 kept lines apart share a hunk) and the patch is emitted as chunks joined once.

## Verified

- Practice set: 4/4 answers byte-identical to the practice reference, checked with the kit's own scorer.
- Fuzz: 240 cases drawn from the kit's own generator with fresh seeds, plus 49 hand-written edge cases and 300 tiny random cases — 589 cases in all, 0 mismatches against makefun-diff 1.0.0 itself.
- Speed on the practice set (median of 5 runs of the driver, same machine, measured beside v1 and the baseline): this entry 610 ms vs v1 966 ms vs baseline 1,947 ms. Solve-only per-case medians: 28.5 / 23.5 / 28.4 / 22.9 ms, 103.3 ms in total.

## Licence

MIT — see `LICENSE`.
