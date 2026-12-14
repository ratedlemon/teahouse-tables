// ============================================================
// LANDLORD (Đấu Địa Chủ · 斗地主) RULES
// Needs: js/cards.js loaded first.
//
// In Landlord, SUITS DON'T MATTER — only ranks:
//   0 = "3" ... 11 = "A", 12 = "2", 13 = small joker, 14 = big joker
// A combo is { type, key, len, n, cards }
//   type – what kind of play (see LL_LABEL below)
//   key  – the rank that decides who's higher (e.g. the triple in "triple + single")
//   len  – how long a chain is (a 6-card straight has len 6, an airplane of 3 triples has len 3)
//   n    – how many cards in total
// ============================================================

const LL_LABEL = {
  single: 'a single', pair: 'a pair', triple: 'a triple',
  triple1: 'a triple + single', triple2: 'a triple + pair',
  straight: 'a straight', chain: 'consecutive pairs',
  plane: 'an airplane', plane1: 'an airplane with single wings', plane2: 'an airplane with pair wings',
  four2: 'four + two singles', four22: 'four + two pairs',
  bomb: 'a BOMB', rocket: 'the ROCKET'
};
const LL_HIGHEST_CHAIN_RANK = 11; // chains (straights, pairs, airplanes) can go up to Ace, never 2 or jokers

// How many of each rank are in a group of cards. counts[5] = number of 8s, for example.
function rankCounts(cards) {
  const counts = Array(15).fill(0);
  cards.forEach(c => counts[c.rank]++);
  return counts;
}

// Are these ranks all in a row (like 5,6,7,8) and no higher than Ace?
const inARow = ranks => ranks.length > 0 && ranks[ranks.length - 1] <= LL_HIGHEST_CHAIN_RANK &&
  ranks.every((r, i) => i === 0 || r === ranks[i - 1] + 1);

// ---------------------------------------------------------------------
// What kind of play is this? Returns a combo, or null if it isn't legal.
// ---------------------------------------------------------------------
function analyzeLL(cards) {
  const n = cards.length;
  if (n === 0) return null;
  const counts = rankCounts(cards);
  const sorted = [...cards].sort(byValue);
  const combo = (type, key, len = 1) => ({ type, key, len, n, cards: sorted });
  const ranksWith = k => counts.map((c, r) => (c === k ? r : -1)).filter(r => r >= 0);
  const ones = ranksWith(1), twos = ranksWith(2), threes = ranksWith(3), fours = ranksWith(4);

  if (n === 2 && counts[SMALL_JOKER] && counts[BIG_JOKER]) return combo('rocket', BIG_JOKER);
  if (n === 4 && fours.length === 1) return combo('bomb', fours[0]);
  if (n === 1) return combo('single', sorted[0].rank);
  if (n === 2 && twos.length === 1) return combo('pair', twos[0]);
  if (n === 3 && threes.length === 1) return combo('triple', threes[0]);
  if (n === 4 && threes.length === 1) return combo('triple1', threes[0]);
  if (n === 5 && threes.length === 1 && twos.length === 1) return combo('triple2', threes[0]);
  if (n >= 5 && ones.length === n && inARow(ones)) return combo('straight', ones[0], n);
  if (n >= 6 && n % 2 === 0 && twos.length === n / 2 && inARow(twos)) return combo('chain', twos[0], n / 2);
  if (n === 6 && fours.length === 1) return combo('four2', fours[0]);
  if (n === 8 && fours.length === 1 && twos.length === 2) return combo('four22', fours[0]);

  // Airplanes: 2+ triples in a row, alone, with one single per triple, or one pair per triple.
  // Try the longest airplane first.
  for (let k = Math.floor(n / 3); k >= 2; k--) {
    for (let start = LL_HIGHEST_CHAIN_RANK - k + 1; start >= 0; start--) {
      let ok = true;
      for (let r = start; r < start + k; r++) if (counts[r] < 3) ok = false;
      if (!ok) continue;
      const rest = counts.slice();
      for (let r = start; r < start + k; r++) rest[r] -= 3;
      const extra = n - 3 * k;
      if (extra === 0) return combo('plane', start, k);
      if (extra === k) return combo('plane1', start, k);
      if (extra === 2 * k && rest.every(c => c % 2 === 0) && !rest[SMALL_JOKER] && !rest[BIG_JOKER])
        return combo('plane2', start, k);
    }
  }
  return null;
}

// ---------------------------------------------------------------------
// Does `play` beat `table`?
//   • The rocket beats everything.
//   • A bomb beats anything except a higher bomb or the rocket.
//   • Otherwise: same type, same number of cards, higher key.
// ---------------------------------------------------------------------
function beatsLL(play, table) {
  if (!table) return true;
  if (play.type === 'rocket') return true;
  if (table.type === 'rocket') return false;
  if (play.type === 'bomb') return table.type !== 'bomb' || play.key > table.key;
  if (table.type === 'bomb') return false;
  return play.type === table.type && play.n === table.n && play.key > table.key;
}
const isBigPlay = c => c.type === 'bomb' || c.type === 'rocket';

// ---------------------------------------------------------------------
// LIST EVERY LEGAL MOVE (bots and the Hint button use this)
// Because suits don't matter, we describe moves as lists of RANKS,
// then pick real cards from the hand for each rank.
// For "wings" (the extra cards on triples, airplanes and fours) we use the
// lowest cards that don't break up a pair or triple — the smart choice.
// ---------------------------------------------------------------------
function pickByRanks(hand, ranks) {
  const pool = [...hand], out = [];
  for (const r of ranks) {
    const i = pool.findIndex(c => c.rank === r);
    if (i < 0) return null;
    out.push(pool.splice(i, 1)[0]);
  }
  return out;
}

function allMovesLL(hand) {
  const counts = rankCounts(hand);
  const moves = [];
  const rep = (r, k) => Array(k).fill(r);
  const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);

  // Best ranks to use as wings: lone cards first (so we don't split pairs), lowest first.
  const singleWings = (exclude, k) => counts.map((c, r) => r)
    .filter(r => counts[r] >= 1 && !exclude.includes(r))
    .sort((a, b) => (counts[a] > 1) - (counts[b] > 1) || a - b)
    .slice(0, k);
  const pairWings = (exclude, k) => counts.map((c, r) => r)
    .filter(r => counts[r] >= 2 && r < SMALL_JOKER && !exclude.includes(r))
    .sort((a, b) => (counts[a] > 2) - (counts[b] > 2) || a - b)
    .slice(0, k);

  for (let r = 0; r < 15; r++) {
    if (counts[r] >= 1) moves.push([r]);
    if (counts[r] >= 2) moves.push(rep(r, 2));
    if (counts[r] >= 3) {
      moves.push(rep(r, 3));
      for (let o = 0; o < 15; o++) {
        if (o === r) continue;
        if (counts[o] >= 1) moves.push([...rep(r, 3), o]);
        if (counts[o] >= 2 && o < SMALL_JOKER) moves.push([...rep(r, 3), o, o]);
      }
    }
    if (counts[r] === 4) {
      moves.push(rep(r, 4)); // bomb
      const s = singleWings([r], 2);
      if (s.length === 2) moves.push([...rep(r, 4), ...s]);
      const p = pairWings([r], 2);
      if (p.length === 2) moves.push([...rep(r, 4), ...p.flatMap(x => [x, x])]);
    }
  }
  if (counts[SMALL_JOKER] && counts[BIG_JOKER]) moves.push([SMALL_JOKER, BIG_JOKER]);

  for (let s = 0; s <= LL_HIGHEST_CHAIN_RANK; s++) {
    // Straights (5+ ranks in a row)
    for (let e = s; e <= LL_HIGHEST_CHAIN_RANK && counts[e] >= 1; e++)
      if (e - s + 1 >= 5) moves.push(range(s, e));
    // Consecutive pairs (3+ pairs in a row)
    for (let e = s; e <= LL_HIGHEST_CHAIN_RANK && counts[e] >= 2; e++)
      if (e - s + 1 >= 3) moves.push(range(s, e).flatMap(r => [r, r]));
    // Airplanes (2+ triples in a row), plain and with wings
    for (let e = s; e <= LL_HIGHEST_CHAIN_RANK && counts[e] >= 3; e++) {
      const k = e - s + 1;
      if (k < 2) continue;
      const body = range(s, e);
      const main = body.flatMap(r => rep(r, 3));
      moves.push(main);
      const sw = singleWings(body, k);
      if (sw.length === k) moves.push([...main, ...sw]);
      const pw = pairWings(body, k);
      if (pw.length === k) moves.push([...main, ...pw.flatMap(x => [x, x])]);
    }
  }
  return moves.map(ranks => pickByRanks(hand, ranks)).filter(Boolean);
}

function legalMovesLL(hand, table) {
  return allMovesLL(hand).map(analyzeLL).filter(c => c && beatsLL(c, table));
}

// ---------------------------------------------------------------------
// HAND STRENGTH — used by bots to decide how much to bid.
// Jokers, 2s, Aces and bombs are what win Landlord.
// ---------------------------------------------------------------------
function handStrength(hand) {
  const counts = rankCounts(hand);
  let score = 0;
  if (counts[SMALL_JOKER] && counts[BIG_JOKER]) score += 8;            // the rocket
  else score += counts[BIG_JOKER] * 4 + counts[SMALL_JOKER] * 3;
  score += counts[TWO] * 2 + counts[11];                              // 2s and Aces
  for (let r = 0; r <= TWO; r++) if (counts[r] === 4) score += 5;     // bombs
  return score;
}

function describeLL(combo) {
  return `${LL_LABEL[combo.type]}: ${combo.cards.map(cardText).join(' ')}`;
}
