// A faster drop-in for makefun-diff 1.0.0.
//
// Same patch as the reference on every input, byte for byte. The work is
// split before the search runs: the two texts are cut into short pieces
// at places the greedy path is forced to pass through, and the exact
// Myers search runs on each piece on its own. A cut sits in the middle of a long run of
// lines that each occur exactly once in both texts and line up in the
// same order. No shortest script can jump over such a run — leaping past
// it would mean deleting its lines and inserting them again, which costs
// strictly more than any saving a different reading of a nearby ambiguity
// could repay — so the greedy path snakes the whole run, and cutting in
// its middle cannot change the script. Lines that repeat, blocks that
// moved and neighbours that swapped never hold a cut: the anchor chain is
// first thinned to a longest increasing subsequence, which drops every
// copy a move or a swap would offer, and those lines fall inside a piece
// where the exact search settles them under the reference tie-break.
//
// A line is the text up to and including its "\n" (a "\r" belongs to the
// line); a last line without "\n" is a line too, and the empty text has
// none. The search is the reference's own: shared prefix, then shared
// suffix, then the greedy forward search, deletion winning each tie with
// an insertion, no edge diagonal pruned, each run of equal lines followed
// to its end.

const SAME = 0;
const GONE = 1;
const ADDED = 2;

// An anchor run must hold at least this many lines to carry a cut, and
// cuts inside one very long run sit at most this many anchors apart, so
// no piece is left long enough to dominate the time.
const RUN_AT_LEAST = 12;
const RUN_CUT_EVERY = 32;

// How far down a run a cut may sit from the run's start, and how far it
// must stay from the run's end, so a cut never lands on the run's edge.
const CUT_INSET = 16;
const CUT_MARGIN = 5;

// The forward search keeps every depth row in one flat Int32Array that
// lives across pieces: row d starts at d * (d + 1) / 2 and holds d + 1
// entries, one per diagonal. It only grows, never shrinks.
let vStore = new Int32Array(0);
let vRoom = 0;

function triBase(d) {
  return (d * (d + 1)) >> 1;
}

function roomFor(d) {
  const need = triBase(d + 1);
  if (need <= vRoom) return;
  let size = vRoom < 1024 ? 1024 : vRoom * 2;
  while (size < need) size *= 2;
  const next = new Int32Array(size);
  next.set(vStore);
  vStore = next;
  vRoom = size;
}

// One edit script as parallel runs: ops[i] is SAME/GONE/ADDED, lens[i]
// how many lines it covers. Adjacent runs of one op join into one.
function newScript() {
  return { ops: [], lens: [] };
}

function pushRun(script, op, n) {
  if (n <= 0) return;
  const ops = script.ops;
  const lens = script.lens;
  const last = ops.length - 1;
  if (last >= 0 && ops[last] === op) lens[last] += n;
  else {
    ops.push(op);
    lens.push(n);
  }
}

// The exact Myers script of one piece, appended to `out`. oldIds/newIds
// are the interned whole texts; the piece is oldIds[o0 .. o0+oLen)
// against newIds[n0 .. n0+nLen). Coordinates here are lines consumed, so
// the furthest point on a diagonal is a plain x and y is x minus the
// diagonal. At each step the reference's choice is remade: the deletion
// when it reaches at least as far into the old text as the insertion, the
// insertion only when it reaches further. A step past either text's end is
// not a candidate: a deletion needs an old line left (x < oLen) and an
// insertion needs its new line to exist (x - k <= nLen, the same test the
// reference makes in its -1-based positions).
function diffSlice(oldIds, newIds, o0, oLen, n0, nLen, out) {
  if (oLen === 0 && nLen === 0) return;
  let endDepth = -1;
  let endDiag = 0;
  for (let depth = 0; depth <= oLen + nLen; depth++) {
    roomFor(depth);
    const base = triBase(depth);
    const below = depth === 0 ? 0 : triBase(depth - 1);
    let reached = false;
    for (let col = 0; col <= depth; col++) {
      const diag = col * 2 - depth;
      let x;
      if (depth === 0) {
        x = 0;
      } else {
        const fromDel = col > 0 ? vStore[below + col - 1] : -1;
        const fromIns = col < depth ? vStore[below + col] : -1;
        const delOk = fromDel >= 0 && fromDel < oLen;
        const insOk = fromIns >= 0 && fromIns - diag <= nLen;
        if (!delOk && !insOk) {
          vStore[base + col] = -1;
          continue;
        }
        const delX = delOk ? fromDel + 1 : -1;
        const insX = insOk ? fromIns : -1;
        x = delOk && (!insOk || delX >= insX) ? delX : insX;
      }
      let y = x - diag;
      while (x < oLen && y < nLen && oldIds[o0 + x] === newIds[n0 + y]) {
        x++;
        y++;
      }
      vStore[base + col] = x;
      if (x >= oLen && y >= nLen) {
        endDepth = depth;
        endDiag = diag;
        reached = true;
        break;
      }
    }
    if (reached) break;
  }
  if (endDepth < 0) throw new Error('diff: the search ended without reaching both ends');

  // Walk the stored rows back down. At each depth the step that made the
  // point is remade from the row below with the same choice rule the
  // forward pass used, so the script is the reference's own.
  const backOps = [];
  const backLens = [];
  let depth = endDepth;
  let diag = endDiag;
  let x = vStore[triBase(depth) + ((diag + depth) >> 1)];
  while (depth > 0) {
    const below = triBase(depth - 1);
    const col = (diag + depth) >> 1;
    const fromDel = col > 0 ? vStore[below + col - 1] : -1;
    const fromIns = col < depth ? vStore[below + col] : -1;
    const delOk = fromDel >= 0 && fromDel < oLen;
    const insOk = fromIns >= 0 && fromIns - diag <= nLen;
    const delX = delOk ? fromDel + 1 : -1;
    const insX = insOk ? fromIns : -1;
    const takeDel = delOk && (!insOk || delX >= insX);
    const afterStep = takeDel ? delX : insX;
    const kept = x - afterStep;
    if (kept > 0) {
      backOps.push(SAME);
      backLens.push(kept);
    }
    backOps.push(takeDel ? GONE : ADDED);
    backLens.push(1);
    x = takeDel ? fromDel : fromIns;
    diag = takeDel ? diag - 1 : diag + 1;
    depth--;
  }
  if (x > 0) {
    backOps.push(SAME);
    backLens.push(x);
  }
  // The steps were gathered from the end backwards; flip them over and
  // append them in forward order.
  for (let i = 0, j = backOps.length - 1; i < j; i++, j--) {
    const t = backOps[i];
    backOps[i] = backOps[j];
    backOps[j] = t;
    const u = backLens[i];
    backLens[i] = backLens[j];
    backLens[j] = u;
  }
  for (let i = 0; i < backOps.length; i++) pushRun(out, backOps[i], backLens[i]);
}

// Cut the middle window into pieces and solve each one. The anchors are
// lines occurring exactly once on each side of the window, paired by
// their id; the chain is thinned to a longest increasing subsequence of
// the new positions, so a moved block's copies and a swapped pair cannot
// both survive, and maximal runs of anchors sitting side by side in both
// texts are scanned for cuts. A cut never lands on a repeated line, never
// on a moved line, and never at either end of its run.
function cutAndDiff(oldIds, newIds, o0, oLen, n0, nLen, out, vocab) {
  if (oLen === 0 && nLen === 0) return;
  const tallyOld = new Int32Array(vocab);
  const tallyNew = new Int32Array(vocab);
  for (let i = 0; i < oLen; i++) tallyOld[oldIds[o0 + i]]++;
  for (let j = 0; j < nLen; j++) tallyNew[newIds[n0 + j]]++;
  const spotNew = new Int32Array(vocab).fill(-1);
  for (let j = 0; j < nLen; j++) {
    const id = newIds[n0 + j];
    if (tallyNew[id] === 1) spotNew[id] = j;
  }
  const px = [];
  const py = [];
  for (let i = 0; i < oLen; i++) {
    const id = oldIds[o0 + i];
    if (tallyOld[id] !== 1) continue;
    const j = spotNew[id];
    if (j >= 0) {
      px.push(i);
      py.push(j);
    }
  }

  // Longest increasing subsequence of the new positions, patience style:
  // tops[t] is the anchor index ending the best chain of length t + 1,
  // link chains each anchor back to the one before it in its chain.
  const tops = [];
  const link = new Int32Array(px.length).fill(-1);
  for (let t = 0; t < px.length; t++) {
    const y = py[t];
    let lo = 0;
    let hi = tops.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (py[tops[mid]] < y) lo = mid + 1;
      else hi = mid;
    }
    if (lo > 0) link[t] = tops[lo - 1];
    if (lo === tops.length) tops.push(t);
    else tops[lo] = t;
  }
  const chain = [];
  let cur = tops.length === 0 ? -1 : tops[tops.length - 1];
  while (cur >= 0) {
    chain.push(cur);
    cur = link[cur];
  }
  chain.reverse();

  // The cuts: the window's corners, then one cut per long run of
  // side-by-side anchors, then the far corner.
  const cutX = [0];
  const cutY = [0];
  let runAt = 0;
  for (let t = 1; t <= chain.length; t++) {
    const carriesOn =
      t < chain.length &&
      px[chain[t]] - px[chain[t - 1]] === 1 &&
      py[chain[t]] - py[chain[t - 1]] === 1;
    if (carriesOn) continue;
    const span = t - runAt;
    if (span >= RUN_AT_LEAST) {
      let placed = 0;
      let at = runAt + CUT_INSET;
      while (at <= runAt + span - CUT_MARGIN) {
        cutX.push(px[chain[at]]);
        cutY.push(py[chain[at]]);
        placed++;
        at += RUN_CUT_EVERY;
      }
      if (placed === 0) {
        const mid = runAt + (span >> 1);
        cutX.push(px[chain[mid]]);
        cutY.push(py[chain[mid]]);
      }
    }
    runAt = t;
  }
  cutX.push(oLen);
  cutY.push(nLen);
  for (let s = 1; s < cutX.length; s++) {
    const x0 = cutX[s - 1];
    const y0 = cutY[s - 1];
    const x1 = cutX[s];
    const y1 = cutY[s];
    if (x1 === x0 && y1 === y0) continue;
    diffSlice(oldIds, newIds, o0 + x0, x1 - x0, n0 + y0, y1 - y0, out);
  }
}

// How many lines a text holds, counted without splitting it.
function countLines(text) {
  if (text.length === 0) return 0;
  let total = 1;
  for (let i = text.indexOf('\n'); i !== -1; i = text.indexOf('\n', i + 1)) total++;
  return text.endsWith('\n') ? total - 1 : total;
}

// Intern both texts through one shared table: every distinct line gets a
// small integer, equal lines (newline included) always sharing one id,
// and the spellings are kept in id order for rendering the patch.
function internPair(oldText, newText) {
  const table = new Map();
  const spell = [];
  const idOf = (line) => {
    let id = table.get(line);
    if (id === undefined) {
      id = spell.length;
      table.set(line, id);
      spell.push(line);
    }
    return id;
  };
  const encode = (text) => {
    const ids = new Int32Array(countLines(text));
    let cut = 0;
    let slot = 0;
    for (;;) {
      const nl = text.indexOf('\n', cut);
      if (nl === -1) break;
      ids[slot++] = idOf(text.slice(cut, nl + 1));
      cut = nl + 1;
    }
    if (cut < text.length) ids[slot++] = idOf(text.slice(cut));
    return ids;
  };
  return { oldIds: encode(oldText), newIds: encode(newText), spell, vocab: table.size };
}

// makefun-diff 1.0.0's answer for one case's input { old, new }.
export function run(input) {
  if (
    input === null ||
    typeof input !== 'object' ||
    typeof input.old !== 'string' ||
    typeof input.new !== 'string'
  ) {
    throw new TypeError('diff: the input is { old, new }, two strings');
  }
  const oldText = input.old;
  const newText = input.new;
  if (oldText === newText) {
    const n = countLines(oldText);
    return `makefun-diff/1 old=${n} new=${n} hunks=0 deleted=0 inserted=0\n`;
  }

  const { oldIds, newIds, spell, vocab } = internPair(oldText, newText);
  const N = oldIds.length;
  const M = newIds.length;

  // The shared prefix, then the shared suffix of what is left.
  let pre = 0;
  while (pre < N && pre < M && oldIds[pre] === newIds[pre]) pre++;
  let suf = 0;
  while (suf < N - pre && suf < M - pre && oldIds[N - 1 - suf] === newIds[M - 1 - suf]) suf++;

  const script = newScript();
  pushRun(script, SAME, pre);
  cutAndDiff(oldIds, newIds, pre, N - pre - suf, pre, M - pre - suf, script, vocab);
  pushRun(script, SAME, suf);

  // Gather the runs into change blocks: a block is the deletions and
  // insertions between two kept stretches, at old line o and new line p.
  const blkOld = [];
  const blkNew = [];
  const blkDel = [];
  const blkIns = [];
  let deleted = 0;
  let inserted = 0;
  let o = 0;
  let p = 0;
  for (let r = 0; r < script.ops.length; r++) {
    const op = script.ops[r];
    const n = script.lens[r];
    if (op === SAME) {
      o += n;
      p += n;
      continue;
    }
    const last = blkOld.length - 1;
    const sameBlock =
      last >= 0 && blkOld[last] + blkDel[last] === o && blkNew[last] + blkIns[last] === p;
    if (!sameBlock) {
      blkOld.push(o);
      blkNew.push(p);
      blkDel.push(0);
      blkIns.push(0);
    }
    const b = blkOld.length - 1;
    if (op === GONE) {
      blkDel[b] += n;
      o += n;
      deleted += n;
    } else {
      blkIns[b] += n;
      p += n;
      inserted += n;
    }
  }

  // Blocks at most 6 kept lines apart share one hunk: a hunk is a
  // contiguous run of blocks, kept as a [first, last) index pair.
  const hunkFrom = [];
  const hunkTo = [];
  for (let b = 0; b < blkOld.length; b++) {
    const last = hunkTo.length - 1;
    const prev = last >= 0 ? hunkTo[last] - 1 : -1;
    if (prev >= 0 && blkOld[b] - (blkOld[prev] + blkDel[prev]) <= 6) {
      hunkTo[last] = b + 1;
    } else {
      hunkFrom.push(b);
      hunkTo.push(b + 1);
    }
  }

  const parts = [
    `makefun-diff/1 old=${N} new=${M} hunks=${hunkFrom.length} deleted=${deleted} inserted=${inserted}\n`,
  ];
  // One patch line is its op, the line itself, and "%" on its own line
  // when the line had no newline. Lines are gathered and joined once.
  const show = (op, line) => {
    if (line.charCodeAt(line.length - 1) === 10) parts.push(op + line);
    else parts.push(op + line + '\n%\n');
  };
  for (let h = 0; h < hunkFrom.length; h++) {
    const first = hunkFrom[h];
    const last = hunkTo[h] - 1;
    const oStart = Math.max(0, blkOld[first] - 3);
    const nStart = blkNew[first] - (blkOld[first] - oStart);
    const tail = Math.min(3, N - (blkOld[last] + blkDel[last]));
    const oEnd = blkOld[last] + blkDel[last] + tail;
    const nEnd = blkNew[last] + blkIns[last] + tail;
    parts.push(`@ ${oStart + 1} ${oEnd - oStart} ${nStart + 1} ${nEnd - nStart}\n`);
    let at = oStart;
    for (let b = first; b <= last; b++) {
      for (; at < blkOld[b]; at++) show('=', spell[oldIds[at]]);
      for (let i = 0; i < blkDel[b]; i++) show('-', spell[oldIds[blkOld[b] + i]]);
      for (let i = 0; i < blkIns[b]; i++) show('+', spell[newIds[blkNew[b] + i]]);
      at = blkOld[b] + blkDel[b];
    }
    for (; at < oEnd; at++) show('=', spell[oldIds[at]]);
  }
  return parts.join('');
}
