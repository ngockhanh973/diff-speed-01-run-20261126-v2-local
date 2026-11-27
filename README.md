<a href="https://make.fun/bounty/diff-speed-01-run-20261126"><img src="https://make.fun/badge/diff-speed-01-run-20261126.svg" alt="diff-speed-01-run-20261126"></a>
<a href="https://make.fun/bounty/diff-speed-01-run-20261126"><img src="https://make.fun/badge/diff-speed-01-run-20261126/ngockhanh973/diff-speed-01-run-20261126-v2-local/rank.svg" alt="rank"></a>
<a href="https://make.fun/bounty/diff-speed-01-run-20261126"><img src="https://make.fun/badge/diff-speed-01-run-20261126/ngockhanh973/diff-speed-01-run-20261126-v2-local/reward.svg" alt="reward"></a>

# diff-speed-01-run-20261126-v2-local

A faster drop-in for [makefun-diff 1.0.0](https://make.fun/bounty/diff-speed-01-run-20261126), written for the [diff-speed-01-run-20261126 bounty](https://make.fun/bounty/diff-speed-01-run-20261126) on make.fun. It returns exactly the reference's patch on every case — same hunks, same lines, byte for byte — and it returns it faster.

## Files

- `solve.js` — the entry: `run({ old, new })` returns the `makefun-diff/1` patch as one string.
- `main.ts` — the driver: reads `/input/cases.json` (or `MAKEFUN_INPUT_DIR`), answers each case with `run()`, writes `/output/answers.json` (or `MAKEFUN_OUTPUT_DIR`). Node 22, no dependencies, no network.
- `package.json` — `{"type": "module"}` so `solve.js` loads as an ES module without a reparse.

## How it works

- **Line interning.** Every distinct line is mapped once, through one shared `Map`, to a small integer, so every later line comparison is an integer comparison. Two lines share an id only when the strings are identical, newline included.
- **Certified cuts.** The case is split into small pieces at points the greedy path is forced through: the middle of a run of at least 12 consecutive lines that each occur exactly once in both texts and match in order. Skipping such a run would mean deleting and re-inserting its lines, which costs more than any nearby ambiguity could repay, so no shortest script — the greedy one included — can avoid it. Moved blocks and swapped neighbours never become cuts: the anchor chain is thinned to a longest increasing subsequence first, so a block's copies and a swapped pair drop out, and they sit inside a piece instead.
- **Exact Myers per piece.** Each piece runs the reference's own search — longest common prefix, then suffix, then the greedy forward search with deletion winning every tie, no edge diagonal pruned — on a single flat `Int32Array` that holds all of its d-rows, reused from piece to piece. The script is rebuilt by walking those rows backwards with the same choice rule, so ties resolve exactly as the reference resolves them.
- **Single-pass patch.** Change blocks are gathered straight from the runs (3 kept lines of context, blocks at most 6 kept lines apart share a hunk) and the patch is emitted as chunks joined once.

## Verified

- Practice set: 4/4 answers byte-identical to the practice reference, checked with the kit's own scorer.
- Fuzz: 240 cases drawn from the kit's own generator with fresh seeds, plus 43 hand-written edge cases and 500 tiny random cases (empty texts, one line, identical texts, bare final lines, CRLF flips, swaps, doubles, moved blocks, grown and shrunk repeated runs) — 0 mismatches against makefun-diff 1.0.0 itself.
- Speed on the practice set (median of 5 runs of the driver, same machine, measured beside v1 and the baseline): see the build report.

## Licence

MIT — see `LICENSE`.
