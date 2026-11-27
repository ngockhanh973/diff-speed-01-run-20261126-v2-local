// A faster drop-in for makefun-diff 1.0.0.
//
// The answer is byte-identical to the reference on every input. The speed
// comes from never running the greedy search over the whole text: the case
// is cut into small independent pieces at points the greedy path is forced
// to pass through, and the exact Myers search runs on each piece alone. A
// piece is bounded on both sides by the middle of a long run of consecutive
// single-occurrence lines that match in order in both texts. Such a run
// cannot be skipped by any shortest script: stepping into it late means
// deleting and re-inserting the run lines it jumps over, which costs more
// than any saving a different resolution of a nearby ambiguity could ever
// give back, and stepping onto its diagonal early just snakes through the
// whole run anyway. So every shortest script, the greedy one included,
// snakes the run from its start, and the cut in its middle is safe. Lines
// that repeat, blocks that moved, and swapped neighbours never become
// cuts: they are either dropped when the anchor chain is thinned to an
// increasing subsequence, or they sit inside a piece where the exact
// search resolves them with the reference's own tie-break.
//
// A text is cut after every "\n" (a "\r" stays part of its line); a final
// line with no "\n" is a line too, and the empty text has no lines. The
// search itself is the reference's: longest common prefix, then longest
// common suffix, then the greedy forward search, deletion winning every
// tie with an insertion, no edge diagonal pruned, every run of equal lines
// followed to its end.

const KEEP = 0, DEL = 1, INS = 2;

// A run of matched single-occurrence lines must be at least this long to
// hold a cut, and extra cuts inside a very long run sit at most this far
// apart, so no piece grows long enough to matter.
const MIN_RUN = 12;
const RUN_STEP = 32;

// One flat buffer holds every d-row of the forward search for the piece
// currently being solved, rows packed triangle by triangle: row d starts
// at d * (d + 1) / 2 and holds d + 1 slots, one per diagonal. It is grown,
// keeping what it holds, whenever a piece needs more room.
let rows = new Int32Array(0);
let room = 0;

function growRows(dMax) {
  const need = ((dMax + 1) * (dMax + 2)) >> 1;
  if (need <= room) return;
  let size = Math.max(1024, room * 2);
  while (size < need) size *= 2;
  const grown = new Int32Array(size);
  grown.set(rows);
  rows = grown;
  room = size;
}

/** Append a run to the parallel kind/count lists, joining it with the tail when the kind matches. */
function addRun(kinds, counts, kind, count) {
  if (count <= 0) return;
  const last = kinds.length - 1;
  if (last >= 0 && kinds[last] === kind) {
    counts[last] += count;
  } else {
    kinds.push(kind);
    counts.push(count);
  }
}

/**
 * The edit runs of one piece, appended to kinds/counts. a and b are the
 * interned ids of the whole texts; the piece is a[a0 .. a0+n) against
 * b[b0 .. b0+m). Positions inside the search are counts of lines consumed,
 * so the furthest point on a diagonal is a plain x, and y follows as x-k.
 * The choice at each step is the reference's: the deletion when it reaches
 * at least as far into the old text as the insertion, the insertion only
 * when it reaches further. A move past either text's end is no candidate:
 * a deletion needs an old line left (x < n) and an insertion needs its new
 * line to exist, which in the reference's -1 based positions reads as
 * x - k <= m.
 */
function solvePiece(a, b, a0, n, b0, m, kinds, counts) {
  if (n === 0 && m === 0) return;
  let endD = -1;
  let endK = 0;
  for (let d = 0; d <= n + m; d++) {
    growRows(d);
    const base = (d * (d + 1)) >> 1;
    const prev = d === 0 ? 0 : ((d - 1) * d) >> 1;
    let done = false;
    for (let slot = 0; slot <= d; slot++) {
      const k = slot * 2 - d;
      let x;
      if (d === 0) {
        x = 0;
      } else {
        const delPrev = slot > 0 ? rows[prev + slot - 1] : -1;
        const insPrev = slot < d ? rows[prev + slot] : -1;
        const canDel = delPrev >= 0 && delPrev < n;
        const canIns = insPrev >= 0 && insPrev - k <= m;
        if (!canDel && !canIns) {
          rows[base + slot] = -1;
          continue;
        }
        const delX = canDel ? delPrev + 1 : -1;
        const insX = canIns ? insPrev : -1;
        x = canDel && (!canIns || delX >= insX) ? delX : insX;
      }
      let y = x - k;
      while (x < n && y < m && a[a0 + x] === b[b0 + y]) {
        x++;
        y++;
      }
      rows[base + slot] = x;
      if (x >= n && y >= m) {
        endD = d;
        endK = k;
        done = true;
        break;
      }
    }
    if (done) break;
  }
  if (endD < 0) {
    throw new Error('diff: the search ended without reaching both ends');
  }

  // Walk the stored rows backwards. At each depth the step that produced
  // the point is re-derived from the row below with the same choice rule
  // the forward pass used, so the script is the reference's own.
  const revKind = [];
  const revCount = [];
  let d = endD;
  let k = endK;
  let x = rows[((d * (d + 1)) >> 1) + ((k + d) >> 1)];
  while (d > 0) {
    const prev = ((d - 1) * d) >> 1;
    const slot = (k + d) >> 1;
    const delPrev = slot > 0 ? rows[prev + slot - 1] : -1;
    const insPrev = slot < d ? rows[prev + slot] : -1;
    const canDel = delPrev >= 0 && delPrev < n;
    const canIns = insPrev >= 0 && insPrev - k <= m;
    const delX = canDel ? delPrev + 1 : -1;
    const insX = canIns ? insPrev : -1;
    const takeDel = canDel && (!canIns || delX >= insX);
    const before = takeDel ? delX : insX;
    const kept = x - before;
    if (kept > 0) {
      revKind.push(KEEP);
      revCount.push(kept);
    }
    revKind.push(takeDel ? DEL : INS);
    revCount.push(1);
    x = takeDel ? delPrev : insPrev;
    k = takeDel ? k - 1 : k + 1;
    d--;
  }
  if (x > 0) {
    revKind.push(KEEP);
    revCount.push(x);
  }
  for (let i = revKind.length - 1; i >= 0; i--) {
    addRun(kinds, counts, revKind[i], revCount[i]);
  }
}

/**
 * Cut the middle window into pieces and solve each one. The anchors are
 * the lines that occur exactly once in each text of the window, matched
 * between the two; they are thinned to a longest increasing subsequence so
 * a moved block's copies and a swapped pair cannot both stay in, then
 * maximal runs of anchors that sit side by side in both texts are scanned
 * for cuts. A cut is never placed on a repeated line, never on a moved
 * line, and never at either end of its run.
 */
function splitAndSolve(a, b, a0, n, b0, m, kinds, counts, distinct) {
  if (n === 0 && m === 0) return;
  const cntA = new Int32Array(distinct);
  const cntB = new Int32Array(distinct);
  for (let i = 0; i < n; i++) {
    cntA[a[a0 + i]]++;
  }
  for (let j = 0; j < m; j++) {
    cntB[b[b0 + j]]++;
  }
  const posB = new Int32Array(distinct).fill(-1);
  for (let j = 0; j < m; j++) {
    const id = b[b0 + j];
    if (cntB[id] === 1) posB[id] = j;
  }
  const ax = [];
  const ay = [];
  for (let i = 0; i < n; i++) {
    const id = a[a0 + i];
    if (cntA[id] !== 1) continue;
    const j = posB[id];
    if (j >= 0) {
      ax.push(i);
      ay.push(j);
    }
  }

  // Longest increasing subsequence of the new positions, patience style:
  // tails[t] is the anchor index ending the best chain of length t + 1,
  // prevIdx chains each anchor back to the one before it in its chain.
  const tails = [];
  const prevIdx = new Int32Array(ax.length).fill(-1);
  for (let t = 0; t < ax.length; t++) {
    const y = ay[t];
    let lo = 0;
    let hi = tails.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (ay[tails[mid]] < y) {
        lo = mid + 1;
      } else {
        hi = mid;
      }
    }
    if (lo > 0) prevIdx[t] = tails[lo - 1];
    if (lo === tails.length) {
      tails.push(t);
    } else {
      tails[lo] = t;
    }
  }
  const chain = [];
  let cur = tails.length === 0 ? -1 : tails[tails.length - 1];
  while (cur >= 0) {
    chain.push(cur);
    cur = prevIdx[cur];
  }
  chain.reverse();

  // The cuts: the window's corners, then one cut per long run of
  // side-by-side anchors, then the far corner.
  const cuts = [[0, 0]];
  let runStart = 0;
  for (let t = 1; t <= chain.length; t++) {
    const cont =
      t < chain.length &&
      ax[chain[t]] - ax[chain[t - 1]] === 1 &&
      ay[chain[t]] - ay[chain[t - 1]] === 1;
    if (cont) continue;
    const len = t - runStart;
    if (len >= MIN_RUN) {
      let added = 0;
      for (let s = runStart + 16; s <= runStart + len - 5; s += RUN_STEP) {
        cuts.push([ax[chain[s]], ay[chain[s]]]);
        added++;
      }
      if (added === 0) {
        const mid = runStart + (len >> 1);
        cuts.push([ax[chain[mid]], ay[chain[mid]]]);
      }
    }
    runStart = t;
  }
  cuts.push([n, m]);
  for (let s = 1; s < cuts.length; s++) {
    const x0 = cuts[s - 1][0];
    const y0 = cuts[s - 1][1];
    const x1 = cuts[s][0];
    const y1 = cuts[s][1];
    if (x1 === x0 && y1 === y0) continue;
    solvePiece(a, b, a0 + x0, x1 - x0, b0 + y0, y1 - y0, kinds, counts);
  }
}

/** How many lines a text holds, counted without splitting it. */
function countLines(text) {
  let n = 0;
  let at = -1;
  while ((at = text.indexOf('\n', at + 1)) !== -1) n++;
  if (text.length > 0 && !text.endsWith('\n')) n++;
  return n;
}

/**
 * Intern both texts through one shared table: every distinct line gets a
 * small integer id, equal lines (newline included) always sharing one id,
 * and the spellings are kept in id order for rendering the patch.
 */
function buildIds(oldText, newText) {
  const table = new Map();
  const spellings = [];
  const idFor = (line) => {
    let id = table.get(line);
    if (id === undefined) {
      id = spellings.length;
      table.set(line, id);
      spellings.push(line);
    }
    return id;
  };
  const encodeText = (text) => {
    const ids = [];
    let cut = 0;
    let nl = text.indexOf('\n');
    while (nl !== -1) {
      ids.push(idFor(text.slice(cut, nl + 1)));
      cut = nl + 1;
      nl = text.indexOf('\n', cut);
    }
    if (cut < text.length) ids.push(idFor(text.slice(cut)));
    return Int32Array.from(ids);
  };
  return {
    a: encodeText(oldText),
    b: encodeText(newText),
    spellings,
    distinct: table.size,
  };
}

/** makefun-diff 1.0.0's answer for one case's input { old, new }. */
export function run(input) {
  const bad =
    input === null ||
    typeof input !== 'object' ||
    typeof input.old !== 'string' ||
    typeof input.new !== 'string';
  if (bad) {
    throw new TypeError('diff: the input is { old, new }, two strings');
  }
  const oldText = input.old;
  const newText = input.new;
  if (oldText === newText) {
    const n = countLines(oldText);
    const head = ['makefun-diff/1', `old=${n}`, `new=${n}`, 'hunks=0', 'deleted=0', 'inserted=0'].join(' ');
    return head + '\n';
  }

  const { a, b, spellings, distinct } = buildIds(oldText, newText);
  const N = a.length;
  const M = b.length;

  // The common prefix, then the common suffix of what is left.
  let pre = 0;
  while (pre < N && pre < M && a[pre] === b[pre]) pre++;
  let suf = 0;
  while (suf < N - pre && suf < M - pre && a[N - 1 - suf] === b[M - 1 - suf]) suf++;

  const kinds = [];
  const counts = [];
  addRun(kinds, counts, KEEP, pre);
  splitAndSolve(a, b, pre, N - pre - suf, pre, M - pre - suf, kinds, counts, distinct);
  addRun(kinds, counts, KEEP, suf);

  // Gather the runs into change blocks: a block is the deletions and
  // insertions between two kept stretches, at old line o and new line p.
  const blocks = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (let r = 0; r < kinds.length; r++) {
    const kind = kinds[r];
    const count = counts[r];
    if (kind === KEEP) {
      o += count;
      p += count;
      continue;
    }
    let blk = blocks[blocks.length - 1];
    const sameBlock =
      blk !== undefined && blk.o + blk.dels === o && blk.p + blk.ins === p;
    if (!sameBlock) {
      blk = { o, p, dels: 0, ins: 0 };
      blocks.push(blk);
    }
    if (kind === DEL) {
      blk.dels += count;
      o += count;
      deleted += count;
    } else {
      blk.ins += count;
      p += count;
      inserted += count;
    }
  }

  // Blocks at most 6 kept lines apart share one hunk (3 kept lines of
  // context on each side of a block).
  const hunks = [];
  for (const blk of blocks) {
    const h = hunks[hunks.length - 1];
    const prevBlk = h === undefined ? undefined : h[h.length - 1];
    if (prevBlk !== undefined && blk.o - (prevBlk.o + prevBlk.dels) <= 6) {
      h.push(blk);
    } else {
      hunks.push([blk]);
    }
  }

  const head = [
    'makefun-diff/1',
    `old=${N}`,
    `new=${M}`,
    `hunks=${hunks.length}`,
    `deleted=${deleted}`,
    `inserted=${inserted}`,
  ].join(' ');
  const out = [head + '\n'];
  // A patch line is its op, the line itself, and "%" on its own line when
  // the line had no newline. Chunks are collected and joined once.
  const emit = (op, line) => {
    out.push(op);
    out.push(line);
    if (line.charCodeAt(line.length - 1) !== 10) out.push('\n%\n');
  };
  for (const h of hunks) {
    const first = h[0];
    const last = h[h.length - 1];
    const oStart = Math.max(0, first.o - 3);
    const nStart = first.p - (first.o - oStart);
    const tail = Math.min(3, N - (last.o + last.dels));
    const oEnd = last.o + last.dels + tail;
    const nEnd = last.p + last.ins + tail;
    out.push(`@ ${oStart + 1} ${oEnd - oStart} ${nStart + 1} ${nEnd - nStart}\n`);
    let at = oStart;
    for (const blk of h) {
      for (; at < blk.o; at++) emit('=', spellings[a[at]]);
      for (let i = 0; i < blk.dels; i++) emit('-', spellings[a[blk.o + i]]);
      for (let i = 0; i < blk.ins; i++) emit('+', spellings[b[blk.p + i]]);
      at = blk.o + blk.dels;
    }
    for (; at < oEnd; at++) emit('=', spellings[a[at]]);
  }
  return out.join('');
}
