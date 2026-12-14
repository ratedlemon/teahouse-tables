// ============================================================
// XIANGQI (象棋 · Cờ Tướng) RULES
//
// THE BOARD is 9 columns × 10 rows of points, stored as one string of
// 90 characters, row by row from Black's side (row 0) to Red's side (row 9).
// Point number = row * 9 + column.
//
// Each character is a piece, or "." for empty. Red is UPPERCASE, Black lowercase:
//   K/k General   A/a Advisor   B/b Elephant   N/n Horse
//   R/r Chariot   C/c Cannon    P/p Soldier
// ============================================================

const XQ_START =
  'rnbakabnr' +   // row 0 — Black's back row
  '.........' +
  '.c.....c.' +
  'p.p.p.p.p' +
  '.........' +   // ~~~ the river is between row 4 and row 5 ~~~
  '.........' +
  'P.P.P.P.P' +
  '.C.....C.' +
  '.........' +
  'RNBAKABNR';    // row 9 — Red's back row

// How each piece is written. Red and Black use different characters for some pieces.
const XQ_GLYPH = { K: '帥', A: '仕', B: '相', N: '傌', R: '俥', C: '炮', P: '兵',
                   k: '將', a: '士', b: '象', n: '馬', r: '車', c: '砲', p: '卒' };
const XQ_LETTER = { K: 'G', A: 'A', B: 'E', N: 'H', R: 'R', C: 'C', P: 'S' }; // English labels
const XQ_NAME = { K: 'general', A: 'advisor', B: 'elephant', N: 'horse', R: 'chariot', C: 'cannon', P: 'soldier' };
const XQ_FILES = 'abcdefghi';

const isRedPiece = p => p >= 'A' && p <= 'Z';
const pieceColor = p => (p === '.' ? null : isRedPiece(p) ? 'r' : 'b');
const other = color => (color === 'r' ? 'b' : 'r');
const rowOf = i => Math.floor(i / 9), colOf = i => i % 9;
const at = (r, c) => r * 9 + c;
const onBoard = (r, c) => r >= 0 && r < 10 && c >= 0 && c < 9;
const inPalace = (r, c, color) => c >= 3 && c <= 5 && (color === 'r' ? r >= 7 : r <= 2);
const onOwnSide = (r, color) => (color === 'r' ? r >= 5 : r <= 4);
// A point's name, like "e0": file letter a–i (left to right from Red's side), rank 0–9 from Red's side.
const pointName = i => XQ_FILES[colOf(i)] + (9 - rowOf(i));

const ORTHO = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const DIAG = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
const HORSE = [[2, 1], [2, -1], [-2, 1], [-2, -1], [1, 2], [1, -2], [-1, 2], [-1, -2]];

// ---------------------------------------------------------------------
// Every move a side's pieces can make, before checking whether it leaves
// their own general in danger. A move is [from, to].
// ---------------------------------------------------------------------
function pseudoMoves(b, color) {
  const moves = [];
  for (let i = 0; i < 90; i++) {
    const p = b[i];
    if (pieceColor(p) !== color) continue;
    const r = rowOf(i), c = colOf(i);
    // Try to move to (r2, c2). Returns true if that point was empty (so a slider can keep going).
    const tryTo = (r2, c2) => {
      if (!onBoard(r2, c2)) return false;
      const q = b[at(r2, c2)];
      if (q === '.') { moves.push([i, at(r2, c2)]); return true; }
      if (pieceColor(q) !== color) moves.push([i, at(r2, c2)]);
      return false;
    };
    switch (p.toUpperCase()) {
      case 'K': // one step sideways or up/down, inside the palace
        ORTHO.forEach(([dr, dc]) => { if (inPalace(r + dr, c + dc, color)) tryTo(r + dr, c + dc); });
        break;
      case 'A': // one step diagonally, inside the palace
        DIAG.forEach(([dr, dc]) => { if (inPalace(r + dr, c + dc, color)) tryTo(r + dr, c + dc); });
        break;
      case 'B': // two steps diagonally, can't cross the river, blocked if the middle point is taken
        DIAG.forEach(([dr, dc]) => {
          const r2 = r + 2 * dr, c2 = c + 2 * dc;
          if (onBoard(r2, c2) && onOwnSide(r2, color) && b[at(r + dr, c + dc)] === '.') tryTo(r2, c2);
        });
        break;
      case 'N': // an L-shape; blocked if the point right next to it (its "leg") is taken
        HORSE.forEach(([dr, dc]) => {
          const legR = Math.abs(dr) === 2 ? r + dr / 2 : r, legC = Math.abs(dc) === 2 ? c + dc / 2 : c;
          if (onBoard(r + dr, c + dc) && b[at(legR, legC)] === '.') tryTo(r + dr, c + dc);
        });
        break;
      case 'R': // any distance in a straight line
        ORTHO.forEach(([dr, dc]) => { let k = 1; while (tryTo(r + k * dr, c + k * dc)) k++; });
        break;
      case 'C': // moves like a chariot, but CAPTURES by jumping over exactly one piece
        ORTHO.forEach(([dr, dc]) => {
          let r2 = r + dr, c2 = c + dc;
          while (onBoard(r2, c2) && b[at(r2, c2)] === '.') { moves.push([i, at(r2, c2)]); r2 += dr; c2 += dc; }
          r2 += dr; c2 += dc; // jump the "screen"
          while (onBoard(r2, c2)) {
            const q = b[at(r2, c2)];
            if (q !== '.') { if (pieceColor(q) !== color) moves.push([i, at(r2, c2)]); break; }
            r2 += dr; c2 += dc;
          }
        });
        break;
      case 'P': { // forward one; after crossing the river, also sideways one
        const fwd = color === 'r' ? -1 : 1;
        tryTo(r + fwd, c);
        if (!onOwnSide(r, color)) { tryTo(r, c - 1); tryTo(r, c + 1); }
        break;
      }
    }
  }
  return moves;
}

// ---------------------------------------------------------------------
// Is this side's general in danger (in check)?
// We look outward FROM the general for anything that could hit it.
// This also covers the "flying general" rule: the two generals may never
// face each other on the same column with nothing in between.
// ---------------------------------------------------------------------
function inCheck(b, color) {
  const k = b.indexOf(color === 'r' ? 'K' : 'k');
  if (k < 0) return true;
  const r = rowOf(k), c = colOf(k);
  const enemy = ch => (color === 'r' ? ch.toLowerCase() : ch); // enemy pieces' letters
  const R = enemy('R'), C = enemy('C'), N = enemy('N'), P = enemy('P'), K = enemy('K');

  for (const [dr, dc] of ORTHO) {           // chariots, cannons, facing general
    let r2 = r + dr, c2 = c + dc, screens = 0;
    while (onBoard(r2, c2)) {
      const q = b[at(r2, c2)];
      if (q !== '.') {
        if (screens === 0) { if (q === R || (q === K && dc === 0)) return true; screens = 1; }
        else { if (q === C) return true; break; }
      }
      r2 += dr; c2 += dc;
    }
  }
  for (const [dr, dc] of HORSE) {            // horses (with their legs free)
    const hr = r + dr, hc = c + dc;
    if (!onBoard(hr, hc) || b[at(hr, hc)] !== N) continue;
    const legR = Math.abs(dr) === 2 ? hr - dr / 2 : hr, legC = Math.abs(dc) === 2 ? hc - dc / 2 : hc;
    if (b[at(legR, legC)] === '.') return true;
  }
  const pr = color === 'r' ? r - 1 : r + 1;  // soldiers in front or beside
  if (onBoard(pr, c) && b[at(pr, c)] === P) return true;
  if (onBoard(r, c - 1) && b[at(r, c - 1)] === P) return true;
  if (onBoard(r, c + 1) && b[at(r, c + 1)] === P) return true;
  return false;
}

// Make a move on a COPY of the board (an array of characters).
function applyMove(b, [from, to]) {
  const nb = b.slice();
  nb[to] = nb[from];
  nb[from] = '.';
  return nb;
}

// The real list of moves: ones that don't leave your own general in check.
function legalMovesXQ(b, color) {
  return pseudoMoves(b, color).filter(m => !inCheck(applyMove(b, m), color));
}

function describeMove(b, [from, to]) {
  const p = b[from], q = b[to];
  const side = pieceColor(p) === 'r' ? 'Red' : 'Black';
  return `${side} ${XQ_NAME[p.toUpperCase()]} ${pointName(from)}→${pointName(to)}` +
    (q !== '.' ? `, takes ${XQ_NAME[q.toUpperCase()]}` : '');
}
