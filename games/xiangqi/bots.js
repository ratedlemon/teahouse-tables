// ============================================================
// XIANGQI BOTS
//   choose(board, color) → a move [from, to]
// Needs: rules.js loaded first.
//
// MEDIUM looks a few moves ahead: "if I do this, what's their best reply,
// and then my best answer to that?" It scores each resulting board by
// counting material (a chariot is worth more than a soldier, etc.) and
// picks the move that leads to the best score. This is called MINIMAX,
// and "alpha-beta" is a trick that skips moves that can't possibly be better.
// ============================================================

// How much each piece is worth.
const XQ_VALUE = { K: 0, A: 20, B: 20, N: 40, R: 90, C: 45, P: 10 };

// Score a board from RED's point of view (positive = good for Red).
function evaluateXQ(b) {
  let score = 0;
  for (let i = 0; i < 90; i++) {
    const p = b[i];
    if (p === '.') continue;
    const red = isRedPiece(p), t = p.toUpperCase(), r = rowOf(i), c = colOf(i);
    let v = XQ_VALUE[t];
    if (t === 'P') {
      const crossed = red ? r <= 4 : r >= 5;
      if (crossed) v += 10 + (c >= 2 && c <= 6 ? 4 : 0);   // soldiers get stronger across the river
      const deep = red ? 4 - r : r - 5;
      if (crossed && deep >= 1 && deep <= 3) v += 3;
    }
    if (t === 'N' || t === 'C') v += c >= 2 && c <= 6 ? 3 : 0;  // pieces like the middle of the board
    if (t === 'R') v += red ? (r <= 6 ? 4 : 0) : (r >= 3 ? 4 : 0); // active chariots
    score += red ? v : -v;
  }
  return score;
}

const MATE = 100000;

// Try captures of valuable pieces first — that makes alpha-beta much faster.
function orderMoves(b, moves) {
  const gain = ([f, t]) => (b[t] === '.' ? 0 : 10 * XQ_VALUE[b[t].toUpperCase()] - XQ_VALUE[b[f].toUpperCase()]);
  return moves.sort((x, y) => gain(y) - gain(x));
}

// Best score `color` can force, looking `depth` moves ahead.
function search(b, color, depth, alpha, beta, ply) {
  const moves = legalMovesXQ(b, color);
  if (!moves.length) return -MATE + ply;   // no legal moves = you lose (checkmate or stalemate)
  if (depth === 0) return (color === 'r' ? 1 : -1) * evaluateXQ(b);
  for (const m of orderMoves(b, moves)) {
    const score = -search(applyMove(b, m), other(color), depth - 1, -beta, -alpha, ply + 1);
    if (score > alpha) alpha = score;
    if (alpha >= beta) break;
  }
  return alpha;
}

function bestMove(b, color, depth) {
  const moves = orderMoves(b, legalMovesXQ(b, color));
  let best = moves[0], bestScore = -Infinity;
  for (const m of moves) {
    // Search 1 point below our best so far, so a genuine TIE shows up as an exact tie.
    const floor = bestScore === -Infinity ? -Infinity : bestScore - 1;
    const score = -search(applyMove(b, m), other(color), depth - 1, -Infinity, -floor, 1);
    // Better move: take it. Exactly as good: sometimes take it, so games vary.
    if (score > bestScore || (score === bestScore && Math.random() < 0.35)) { bestScore = score; best = m; }
  }
  return best;
}

const XQ_BOTS = {
  // EASY: half the time a random move; otherwise grab the most valuable piece it can.
  easy(b, color) {
    const moves = legalMovesXQ(b, color);
    if (Math.random() < 0.5) return moves[Math.floor(Math.random() * moves.length)];
    return bestMove(b, color, 1);
  },
  // MEDIUM: looks 3 moves ahead (its move, your reply, its answer).
  medium(b, color) { return bestMove(b, color, 3); }
};

const XQ_THINK_MS = { min: 700, max: 1500 }; // minimum "thinking" pause, so moves don't appear instantly
