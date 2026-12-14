// ============================================================
// LANDLORD BOTS — each difficulty has two jobs:
//   bid(hand, currentBid)  → a number 1–3 to bid, or 0 to pass
//   play(moves, info)      → one move from the list, or null to pass
//
// `info` tells the bot what it needs to know:
//   info.table          – what's on the table (null = it's leading)
//   info.hand           – its own cards
//   info.partnerOnTable – true if its TEAMMATE made the play on the table
//   info.enemyMin       – fewest cards held by anyone on the other team
//   info.isLandlord     – true if this bot is the landlord
//   info.landlordOnTable – true if the LANDLORD made the play on the table
//   info.partnerCards   – how many cards its teammate has (null for the landlord)
// Needs: js/cards.js and rules.js loaded first.
// ============================================================

const LL_BOTS = {
  easy: {
    bid(hand, currentBid) {
      // A rough guess with some randomness.
      const s = handStrength(hand) + Math.random() * 6 - 3;
      const want = s >= 10 ? 3 : s >= 7 ? 2 : s >= 4 ? 1 : 0;
      return want > currentBid ? want : 0;
    },
    play(moves, info) {
      if (info.table && (moves.length === 0 || Math.random() < 0.25)) return null;
      return moves[Math.floor(Math.random() * moves.length)];
    }
  },

  medium: {
    bid(hand, currentBid) {
      const s = handStrength(hand);
      const want = s >= 11 ? 3 : s >= 8 ? 2 : s >= 6 ? 1 : 0;
      return want > currentBid ? want : 0;
    },

    play(moves, info) {
      if (moves.length === 0) return null;
      const { table, hand, partnerOnTable, enemyMin, isLandlord, landlordOnTable, partnerCards } = info;

      // 1. If one play empties the hand, win.
      const finisher = moves.find(m => m.n === hand.length);
      if (finisher) return finisher;

      const counts = rankCounts(hand);
      const danger = enemyMin <= 2;                                      // the other team is about to win
      const highCards = m => m.cards.filter(c => c.rank >= TWO).length;   // 2s and jokers
      const breaksGroup = m => rankCounts(m.cards)
        .some((used, r) => used > 0 && used < counts[r] && counts[r] >= 2) ? 1 : 0;

      if (!table) {
        // 2. LEADING: get rid of the lowest card in the biggest combo possible,
        //    keeping bombs, the rocket, 2s and jokers for later.
        let options = moves.filter(m => !isBigPlay(m) && highCards(m) === 0);
        if (!options.length) options = moves.filter(m => !isBigPlay(m));
        if (!options.length) options = moves;
        // Farmer teamwork: if our partner is almost out, lead our lowest single or pair
        // so they can easily beat it and win.
        if (!isLandlord && partnerCards !== null && partnerCards <= 2 && enemyMin > 2) {
          const easy = moves.filter(m => m.n === partnerCards && !isBigPlay(m)).sort((a, b) => a.key - b.key);
          if (easy.length) return easy[0];
        }
        const lowest = hand[0].rank;
        const withLowest = options.filter(m => m.cards.some(c => c.rank === lowest));
        if (withLowest.length) options = withLowest;
        options.sort((a, b) => (b.n - a.n) || (breaksGroup(a) - breaksGroup(b)) || (a.key - b.key));
        let pick = options[0];
        // If an enemy has 1 card left, never lead a single they could beat — lead a bigger combo,
        // or our highest single.
        if (enemyMin === 1 && pick.type === 'single') {
          const bigger = moves.filter(m => m.type !== 'single' && !isBigPlay(m)).sort((a, b) => b.n - a.n);
          pick = bigger[0] || moves.filter(m => m.type === 'single').sort((a, b) => b.key - a.key)[0];
        }
        return pick;
      }

      // 3. FOLLOWING. If our teammate is winning this round, let them keep it.
      if (partnerOnTable) return null;

      let options = moves.filter(m => !isBigPlay(m));
      // Farmers fight the landlord hard: don't hold back 2s and jokers against them.
      const fightLandlord = !isLandlord && landlordOnTable;
      // Otherwise save 2s and jokers unless the table is already high, our hand is small, or we're in danger.
      const keepHigh = !fightLandlord && !danger && hand.length > 6 && table.key < 10;
      if (keepHigh) options = options.filter(m => highCards(m) === 0);
      // Bombs and the rocket: only when it really matters.
      const bombTime = danger || hand.length <= 6 || (fightLandlord && enemyMin <= 6);
      if (!options.length && bombTime) options = moves.filter(isBigPlay);
      if (!options.length) return null;

      const cost = m => m.key + 8 * breaksGroup(m) + 10 * highCards(m) + (isBigPlay(m) ? 50 : 0);
      options.sort((a, b) => cost(a) - cost(b));
      return options[0];
    }
  }
};

// How long a bot "thinks" before acting, in milliseconds.
const LL_THINK_MS = { min: 1100, max: 2400 };
