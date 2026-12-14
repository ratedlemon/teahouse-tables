// ============================================================
// TIẾN LÊN RULES — what counts as a play, what beats what.
// Needs: js/cards.js loaded first.
// ============================================================

// =====================================================================
// PART 2 — WHAT KIND OF PLAY IS THIS?
// analyze(cards) looks at the selected cards and returns a "combo":
//   { type, n (number of cards), top (value of the highest card), cards }
// or null if the cards don't form a legal combination.
// =====================================================================
const TYPE_LABEL = {
  single: 'a single', pair: 'a pair (đôi)', triple: 'a triple (sám)',
  quad: 'four of a kind (tứ quý)', straight: 'a straight (sảnh)', pairs: 'consecutive pairs (đôi thông)'
};

function analyze(cards) {
  const n = cards.length;
  if (n === 0) return null;
  const c = [...cards].sort(byValue);
  const top = c[n - 1].value;
  const combo = type => ({ type, n, top, cards: c });
  const allSameRank = c.every(x => x.rank === c[0].rank);

  if (n === 1) return combo('single');
  if (allSameRank) {
    if (n === 2) return combo('pair');
    if (n === 3) return combo('triple');
    if (n === 4) return combo('quad');
  }
  // Straight: 3+ cards, each rank exactly one higher than the last, and no 2s allowed.
  const noTwos = c[n - 1].rank !== TWO;
  if (n >= 3 && noTwos && c.every((x, i) => i === 0 || x.rank === c[i - 1].rank + 1))
    return combo('straight');
  // Consecutive pairs (đôi thông): 3+ pairs in a row, e.g. 33 44 55. No 2s.
  if (n >= 6 && n % 2 === 0 && noTwos) {
    let ok = true;
    for (let i = 0; i < n / 2; i++) {
      const a = c[2 * i], b = c[2 * i + 1];
      if (a.rank !== b.rank) ok = false;                              // must be a pair
      if (i > 0 && a.rank !== c[2 * i - 2].rank + 1) ok = false;      // must follow the previous pair
    }
    if (ok) return combo('pairs');
  }
  return null;
}

function describe(combo) {
  const label = combo.type === 'pairs' ? `${combo.n / 2} consecutive pairs (đôi thông)` : TYPE_LABEL[combo.type];
  return `${label}: ${combo.cards.map(cardText).join(' ')}`;
}

// =====================================================================
// PART 3 — DOES THIS PLAY BEAT WHAT'S ON THE TABLE?
// Normal rule: same type, same number of cards, higher top card.
// Chopping (chặt) rules — special plays that beat 2s:
//   • single 2        ← four of a kind, or 3+ consecutive pairs
//   • pair of 2s      ← four of a kind, or 4 consecutive pairs
//   • 3 consecutive pairs ← four of a kind, or 4 consecutive pairs
//   • four of a kind  ← 4 consecutive pairs
// =====================================================================
function beats(play, table) {
  if (!table) return true; // empty table: anything legal can lead
  if (play.type === table.type && play.n === table.n) return play.top > table.top;

  const tableIsTwos = table.cards[table.n - 1].rank === TWO;
  const isQuad = play.type === 'quad';
  const pairsCount = play.type === 'pairs' ? play.n / 2 : 0;

  if (table.type === 'single' && tableIsTwos) return isQuad || pairsCount >= 3;
  if (table.type === 'pair'   && tableIsTwos) return isQuad || pairsCount >= 4;
  if (table.type === 'pairs'  && table.n === 6) return isQuad || pairsCount === 4;
  if (table.type === 'quad') return pairsCount === 4;
  return false;
}
const isChop = (play, table) => table && !(play.type === table.type && play.n === table.n);

// =====================================================================
// PART 4 — LIST EVERY LEGAL MOVE (the bots use this)
// We build every possible combination from a hand, then keep the ones that
// analyze() accepts and that beat the table.
// =====================================================================

// choose([a,b,c], 2) → [[a,b],[a,c],[b,c]]  (all ways to pick k items)
function choose(arr, k, start = 0, current = [], out = []) {
  if (current.length === k) { out.push([...current]); return out; }
  for (let i = start; i < arr.length; i++) {
    current.push(arr[i]); choose(arr, k, i + 1, current, out); current.pop();
  }
  return out;
}

function allCombos(hand) {
  const byRank = Array.from({ length: 13 }, () => []);
  hand.forEach(c => byRank[c.rank].push(c)); // hand is sorted, so each group is lowest suit first
  const out = [];

  hand.forEach(c => out.push([c]));                                  // singles
  byRank.forEach(group => {
    choose(group, 2).forEach(x => out.push(x));                      // pairs
    choose(group, 3).forEach(x => out.push(x));                      // triples
    if (group.length === 4) out.push([...group]);                    // four of a kind
  });

  // Straights. Only the TOP card matters for comparing, so for the lower cards
  // we just use the lowest suit, and try every suit for the top card.
  for (let s = 0; s <= 9; s++) {
    if (!byRank[s].length) continue;
    for (let e = s + 1; e <= 11; e++) {            // 11 = Ace; 2s can't be in straights
      if (!byRank[e].length) break;
      if (e - s + 1 < 3) continue;
      const base = [];
      for (let r = s; r < e; r++) base.push(byRank[r][0]);
      byRank[e].forEach(t => out.push([...base, t]));
    }
  }
  // Consecutive pairs, same idea.
  for (let s = 0; s <= 9; s++) {
    if (byRank[s].length < 2) continue;
    for (let e = s + 1; e <= 11; e++) {
      if (byRank[e].length < 2) break;
      if (e - s + 1 < 3) continue;
      const base = [];
      for (let r = s; r < e; r++) base.push(byRank[r][0], byRank[r][1]);
      choose(byRank[e], 2).forEach(p => out.push([...base, ...p]));
    }
  }
  return out;
}

function legalMoves(hand, table, needThreeSpades) {
  return allCombos(hand)
    .map(analyze)
    .filter(c => c && beats(c, table))
    .filter(c => !needThreeSpades || c.cards.some(x => x.value === THREE_SPADES));
}

// =====================================================================
// PART 5 — INSTANT WINS (tới trắng), checked right after dealing
// =====================================================================
function instantWin(hand) {
  const counts = Array(13).fill(0);
  hand.forEach(c => counts[c.rank]++);
  if (counts[TWO] === 4) return 'four 2s (tứ quý heo)';
  if (counts.slice(0, 12).every(x => x >= 1)) return 'a dragon straight, 3 to Ace (sảnh rồng)';
  if (counts.reduce((sum, x) => sum + Math.floor(x / 2), 0) >= 6) return 'six pairs (sáu đôi)';
  let run = 0;
  for (let r = 0; r < 12; r++) {
    run = counts[r] >= 2 ? run + 1 : 0;
    if (run >= 5) return 'five consecutive pairs (năm đôi thông)';
  }
  return null;
}
