// ============================================================
// SHARED CARD BASICS — used by every card game in Teahouse Tables
// ============================================================

// =====================================================================
// PART 1 — CARD BASICS
// Every card is a small object: { rank, suit, value }
//   rank: 0 = "3", 1 = "4", ... 11 = "A", 12 = "2"   (3 is lowest, 2 is highest)
//   suit: 0 = ♠, 1 = ♣, 2 = ♦, 3 = ♥                  (♠ lowest, ♥ highest)
//   value: one number for "how strong is this card" = rank * 4 + suit
//          So 3♠ = 0 (weakest card) and 2♥ = 51 (strongest card).
// =====================================================================
const RANKS      = ['3','4','5','6','7','8','9','10','J','Q','K','A','2'];
const RANK_NAMES = ['3','4','5','6','7','8','9','10','Jack','Queen','King','Ace','2'];
const SUITS      = ['♠','♣','♦','♥'];
const SUIT_NAMES = ['spades','clubs','diamonds','hearts'];
const TWO = 12;          // the rank number of a "2" (heo)
const THREE_SPADES = 0;  // the value of 3♠

function newDeck() {
  const deck = [];
  for (let rank = 0; rank < 13; rank++)
    for (let suit = 0; suit < 4; suit++)
      deck.push({ rank, suit, value: rank * 4 + suit });
  return deck; // 52 cards
}

// Shuffle: walk backwards through the deck, swapping each card with a random earlier one.
function shuffle(deck) {
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

const byValue    = (a, b) => a.value - b.value;          // used to sort weakest → strongest
const cardText   = c => RANKS[c.rank] + SUITS[c.suit];    // "7♥"
const cardSpeech = c => RANK_NAMES[c.rank] + ' of ' + SUIT_NAMES[c.suit]; // "7 of hearts" for screen readers
