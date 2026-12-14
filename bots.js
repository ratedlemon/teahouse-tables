// ============================================================
// TIẾN LÊN BOTS — one function per difficulty level.
// Needs: js/cards.js and rules.js loaded first.
// ============================================================

// =====================================================================
// PART 6 — BOTS
// Each difficulty is just a different way to pick from the list of legal moves.
// Add 'medium' and 'hard' here later!
// =====================================================================
// Every brain gets the same information:
//   moves  – list of legal plays        table – what's on the table (null = leading)
//   hand   – the bot's own cards        others – how many cards each opponent has left
// It returns one move, or null to pass.
const BOT_BRAINS = {
  easy(moves, table) {
    // Sometimes pass even when it could play, otherwise pick any legal move at random.
    if (table && (moves.length === 0 || Math.random() < 0.25)) return null; // null means "pass"
    return moves[Math.floor(Math.random() * moves.length)];
  },

  medium(moves, table, hand, others) {
    if (moves.length === 0) return null;

    // 1. If one play gets rid of every card, take the win.
    const finisher = moves.find(m => m.n === hand.length);
    if (finisher) return finisher;

    // Useful facts about the situation
    const danger   = Math.min(...others) <= 2;   // an opponent is about to win
    const lateGame = hand.length <= 4;           // few cards left: stop saving things
    const counts = Array(13).fill(0);
    hand.forEach(c => counts[c.rank]++);

    // "Precious" plays are worth saving: anything with a 2, four of a kind,
    // or consecutive pairs (those are what chop 2s).
    const precious = m => m.cards.some(c => c.rank === TWO) || m.type === 'quad' || m.type === 'pairs';
    // Does this play split up a pair or triple we're holding?
    const breaksGroup = m => m.cards.some(c =>
      counts[c.rank] >= 2 && m.cards.filter(x => x.rank === c.rank).length < counts[c.rank]);

    if (!table) {
      // 2. LEADING: get rid of the lowest card, in the biggest group possible
      //    (a straight like 3-4-5-6 clears four weak cards in one turn).
      const lowest = hand[0].value;
      let options = moves.filter(m => !precious(m) && m.cards.some(c => c.value === lowest));
      if (!options.length) options = moves.filter(m => !precious(m));
      if (!options.length) options = moves;
      options.sort((a, b) => (b.n - a.n) || (breaksGroup(a) - breaksGroup(b)) || (a.top - b.top));
      let pick = options[0];
      // If an opponent has 1 card, never lead a low single — play our highest single instead.
      if (danger && Math.min(...others) === 1 && pick.type === 'single') {
        const singles = moves.filter(m => m.type === 'single');
        pick = singles[singles.length - 1];
      }
      return pick;
    }

    // 3. FOLLOWING: beat the table as cheaply as possible.
    const tableHasTwo = table.cards.some(c => c.rank === TWO);
    let options = moves;
    if (!danger && !lateGame && !tableHasTwo) options = moves.filter(m => !precious(m));
    if (!options.length) return null; // only precious plays left: save them and pass
    const cost = m => m.top + (breaksGroup(m) ? 15 : 0) + (precious(m) ? 60 : 0);
    options.sort((a, b) => cost(a) - cost(b));
    return options[0];
  }
};
// How long a bot "thinks" before playing, in milliseconds (1000 ms = 1 second).
// Each turn picks a random time between min and max, so bots feel less robotic.
const BOT_THINK_MS = { min: 1100, max: 2400 };
