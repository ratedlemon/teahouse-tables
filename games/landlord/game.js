// ============================================================
// LANDLORD GAME — bidding, turns, buttons and drawing the screen.
// Needs: cards.js, rules.js and bots.js loaded first.
// ============================================================

// =====================================================================
// PART 1 — GAME STATE
// =====================================================================
const BOT_NAMES = ['Bot Lan', 'Bot Ming', 'Bot Mei'];
const players = [
  { name: 'You',      bot: false },
  { name: 'Bot Ming', bot: true },
  { name: 'Bot Mei',  bot: true },
].map(p => ({ ...p, uid: null, hand: [], note: '', plays: 0, points: 0 }));

// ME = which seat is "you" on this screen (always 0 when playing alone).
let ME = 0;
// note  – what they just did, shown under their name ("Pass", "Bid 2")
// plays – how many times they've played cards this game (for the "spring" bonus)

const state = {
  phase: 'bidding',  // 'bidding' → 'playing' → 'over'
  turn: 0,
  firstBidder: Math.floor(Math.random() * 3),
  bid: 0,            // highest bid so far
  bidder: null,      // who made it
  bidsTaken: 0,      // everyone gets one chance to bid
  landlord: null,
  kitty: [],         // the 3 extra cards the landlord gets
  table: null,       // the combo to beat, or null when leading
  lastPlayer: null,
  passesInRow: 0,    // two passes in a row = new round
  multiplier: 1,     // doubles for every bomb, the rocket and a spring
  results: null,     // filled in when a game ends, so every screen can show them
  gameNo: 0,
  message: ''
};
const selected = new Set();
let botTimer = null;
let playCounter = 0, shownPlayId = null, flyFrom = {}, resultsShownFor = null;
const verb = (i, you, them) => (!Online.active && i === 0 ? you : them);
// Bots always play themselves; online, the host also covers for anyone who lost connection.
const actsAsBot = i => players[i].bot ||
  (Online.active && Online.isHost && i !== ME && !Online.isPresent(players[i].uid));
const isTeammate = (a, b) => a !== b && a !== state.landlord && b !== state.landlord;
const roleOf = i => (state.landlord === null ? '' : i === state.landlord ? 'landlord' : 'farmer');

// =====================================================================
// PART 2 — DEALING AND BIDDING
// =====================================================================
function startGame() {
  clearTimeout(botTimer);
  state.results = null;
  state.gameNo++;
  const deck = shuffle(newDeckWithJokers());
  players.forEach((p, i) => {
    p.hand = deck.slice(i * 17, i * 17 + 17).sort(byValue);
    p.note = ''; p.plays = 0;
  });
  state.kitty = deck.slice(51).sort(byValue);
  Object.assign(state, { phase: 'bidding', bid: 0, bidder: null, bidsTaken: 0, landlord: null,
    table: null, lastPlayer: null, passesInRow: 0, multiplier: 1 });
  state.turn = state.firstBidder;
  state.firstBidder = (state.firstBidder + 1) % 3; // next game, the next player bids first
  selected.clear();
  say(`New deal. ${players[state.turn].name} ${verb(state.turn, 'bid', 'bids')} first.`);
  nextTurn();
}

function doBid(i, amount) {
  const p = players[i];
  if (amount > state.bid) {
    state.bid = amount; state.bidder = i;
    p.note = `Bid ${amount}`;
    say(`${p.name} ${verb(i, 'bid', 'bids')} ${amount}.`);
  } else {
    p.note = 'No bid';
    say(`${p.name} ${verb(i, 'pass', 'passes')}.`);
  }
  state.bidsTaken++;
  if (amount === 3 || state.bidsTaken === 3) return finishBidding();
  state.turn = (i + 1) % 3;
  nextTurn();
}

function finishBidding() {
  if (state.bidder === null) {
    say('Nobody bid — reshuffling and dealing again…');
    render();
    botTimer = setTimeout(startGame, 1800);
    return;
  }
  const L = state.bidder;
  state.landlord = L;
  state.phase = 'playing';
  players[L].hand = [...players[L].hand, ...state.kitty].sort(byValue);
  players.forEach(p => (p.note = ''));
  state.turn = L;
  say(`${players[L].name} ${verb(L, 'are', 'is')} the Landlord (地主) for ${state.bid} point${state.bid > 1 ? 's' : ''} and ${verb(L, 'take', 'takes')} the 3 extra cards.`);
  nextTurn();
}

// =====================================================================
// PART 3 — PLAYING
// =====================================================================
function nextTurn() {
  if (state.phase === 'over') return;
  render();
  armBot();
}

// If it's a bot's turn, start its "thinking" timer. (Online, only the host runs bots.)
function armBot() {
  clearTimeout(botTimer);
  if (state.phase === 'over' || (Online.active && !Online.isHost)) return;
  const i = state.turn;
  if (!actsAsBot(i)) return;
  const delay = LL_THINK_MS.min + Math.random() * (LL_THINK_MS.max - LL_THINK_MS.min);
  botTimer = setTimeout(() => botAct(i), delay);
}

function brain() {
  return LL_BOTS[document.getElementById('difficulty').value] || LL_BOTS.easy;
}

// What a player needs to know to decide (used by bots and the Hint button)
function infoFor(i) {
  const t = state.table;
  const enemies = [0, 1, 2].filter(j => j !== i && !isTeammate(i, j));
  return {
    table: t,
    hand: players[i].hand,
    partnerOnTable: !!t && isTeammate(i, t.by),
    enemyMin: Math.min(...enemies.map(j => players[j].hand.length)),
    isLandlord: i === state.landlord,
    landlordOnTable: !!t && t.by === state.landlord,
    partnerCards: i === state.landlord ? null
      : players[[0, 1, 2].find(j => isTeammate(i, j))].hand.length
  };
}

function botAct(i) {
  if (state.turn !== i || state.phase === 'over') return;
  if (state.phase === 'bidding') return doBid(i, brain().bid(players[i].hand, state.bid));
  const moves = legalMovesLL(players[i].hand, state.table);
  const choice = brain().play(moves, infoFor(i));
  if (choice) doPlay(i, choice); else doPass(i);
}

function doPlay(i, combo) {
  const p = players[i];
  const played = new Set(combo.cards.map(c => c.value));
  p.hand = p.hand.filter(c => !played.has(c.value));
  p.plays++;
  players.forEach(pl => (pl.note = ''));
  p.note = '';
  const big = isBigPlay(combo);
  if (big) state.multiplier *= 2;
  state.table = { ...combo, by: i, big, id: ++playCounter };
  state.lastPlayer = i;
  state.passesInRow = 0;
  say(`${big ? (combo.type === 'rocket' ? '🚀 ' : '💣 ') : ''}${p.name} played ${describeLL(combo)}.${big ? ' Score doubled!' : ''}`);
  if (p.hand.length === 0) return endGame(i);
  state.turn = (i + 1) % 3;
  nextTurn();
}

function doPass(i) {
  players[i].note = 'Pass';
  state.passesInRow++;
  if (state.passesInRow === 2) {
    // Both other players passed: the table clears and the last player leads again.
    state.table = null;
    state.passesInRow = 0;
    state.turn = state.lastPlayer;
    players.forEach(p => (p.note = ''));
    say(`${players[i].name} ${verb(i, 'pass', 'passes')}. ${players[state.turn].name} ${verb(state.turn, 'start', 'starts')} a new round.`);
  } else {
    state.turn = (i + 1) % 3;
    say(`${players[i].name} ${verb(i, 'pass', 'passes')}.`);
  }
  nextTurn();
}

// =====================================================================
// PART 4 — SCORING
//   score = bid × 2 for every bomb/rocket × 2 for a spring
//   The landlord wins or loses double (they're playing against two people).
//   Spring (春天): the landlord wins and the farmers never played a single card.
//   Reverse spring: the farmers win and the landlord only ever played their first lead.
// =====================================================================
function endGame(winner) {
  clearTimeout(botTimer);
  state.phase = 'over';
  const L = state.landlord;
  const landlordWins = winner === L;
  const farmers = [0, 1, 2].filter(j => j !== L);
  let spring = '';
  if (landlordWins && farmers.every(j => players[j].plays === 0)) spring = 'Spring (春天)! The farmers never got to play.';
  if (!landlordWins && players[L].plays === 1) spring = 'Reverse spring! The landlord only played once.';
  if (spring) state.multiplier *= 2;
  const score = state.bid * state.multiplier;
  const change = [0, 1, 2].map(j =>
    j === L ? (landlordWins ? 2 * score : -2 * score) : (landlordWins ? -score : score));
  change.forEach((c, j) => (players[j].points += c));

  const teamText = landlordWins ? `The Landlord (${players[L].name}) wins` : 'The farmers win';
  // Save the results in the game state; render() draws the popup on every screen.
  state.results = { change, L, score, spring, teamText };
  say(`${players[winner].name} played ${verb(winner, 'your', 'their')} last card. ${teamText}!`);
}

// =====================================================================
// PART 5 — YOUR BUTTONS
// =====================================================================
function humanBid(amount) {
  if (state.phase !== 'bidding' || state.turn !== ME) return;
  if (amount > 0 && amount <= state.bid) return;
  if (Online.active && !Online.isHost) { Online.send({ type: 'bid', amount }); return; }
  doBid(ME, amount);
}

function humanPlay() {
  if (state.phase !== 'playing' || state.turn !== ME) return;
  const cards = players[ME].hand.filter(c => selected.has(c.value));
  const combo = analyzeLL(cards);
  if (!combo) { say('Those cards don’t make a valid combination. Tap Rules to see what you can play, or Hint for a suggestion.'); return; }
  if (!beatsLL(combo, state.table)) { say(`That doesn’t beat ${describeLL(state.table)}.`); return; }
  flyFrom = {};
  document.querySelectorAll('#hand .card[aria-pressed="true"]').forEach(el => {
    const r = el.getBoundingClientRect();
    flyFrom[el.dataset.value] = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  selected.clear();
  if (Online.active && !Online.isHost) { Online.send({ type: 'play', cards: combo.cards.map(c => c.value) }); render(); }
  else doPlay(ME, combo);
}

function humanPass() {
  if (state.phase !== 'playing' || state.turn !== ME || !state.table) return;
  selected.clear();
  if (Online.active && !Online.isHost) { Online.send({ type: 'pass' }); render(); }
  else doPass(ME);
}

// ONLINE (host only): a move arrived from a friend's phone. Check it, then do it.
function onlineAction(seat, a) {
  if (state.turn !== seat) return;
  if (state.phase === 'bidding' && a.type === 'bid') {
    const n = Number(a.amount);
    if (![0, 1, 2, 3].includes(n) || (n > 0 && n <= state.bid)) return;
    clearTimeout(botTimer); doBid(seat, n); return;
  }
  if (state.phase !== 'playing') return;
  if (a.type === 'pass') { if (state.table) { clearTimeout(botTimer); doPass(seat); } return; }
  if (a.type !== 'play' || !Array.isArray(a.cards)) return;
  const cards = players[seat].hand.filter(c => a.cards.includes(c.value));
  if (cards.length !== a.cards.length) return;
  const combo = analyzeLL(cards);
  if (!combo || !beatsLL(combo, state.table)) return;
  clearTimeout(botTimer);
  doPlay(seat, combo);
}

// Hint: ask the Medium bot what it would play from your hand, and select those cards.
function humanHint() {
  if (state.phase !== 'playing' || state.turn !== ME) return;
  const moves = legalMovesLL(players[ME].hand, state.table);
  selected.clear();
  if (!moves.length) { say('Nothing in your hand beats that — you’ll have to pass.'); return; }
  const info = infoFor(ME);
  let pick = LL_BOTS.medium.play(moves, info);
  if (!pick && info.partnerOnTable) { say('Your teammate is winning this round — passing is a good idea.'); return; }
  if (!pick) pick = moves.filter(m => !isBigPlay(m)).sort((a, b) => a.key - b.key)[0] || moves[0];
  pick.cards.forEach(c => selected.add(c.value));
  hintNote = `Hint: ${describeLL(pick)}.`;
  render();
}

function toggleCard(value) {
  if (state.phase === 'over') return;
  selected.has(value) ? selected.delete(value) : selected.add(value);
  render();
}

// =====================================================================
// PART 6 — DRAWING THE SCREEN
// =====================================================================
function say(text) { state.message = text; hintNote = ''; render(); }
let hintNote = ''; // shown only on your screen

function cardHTML(c, extra = '') {
  const f = cardFace(c);
  return `<span class="card${f.red ? ' red' : ''}${isJoker(c) ? ' joker' : ''} ${extra}" aria-hidden="true"><span class="r">${f.rank}</span><span class="s">${f.suit}</span></span>`;
}
const backHTML = () => `<span class="card small back-card" aria-hidden="true"></span>`;
const badge = i => roleOf(i) === 'landlord' ? '<span class="role landlord">Landlord 地主</span>'
                : roleOf(i) === 'farmer'   ? '<span class="role farmer">Farmer 农民</span>' : '';

function render() {
  const bidding = state.phase === 'bidding', over = state.phase === 'over';

  // Opponents
  document.getElementById('opponents').innerHTML = [1, 2].map(k => {
    const i = (ME + k) % 3;
    const p = players[i];
    const active = state.turn === i && !over;
    const away = Online.active && !p.bot && !Online.isPresent(p.uid);
    const status = active ? 'Thinking<span class="dots" aria-hidden="true"><i>.</i><i>.</i><i>.</i></span>' : p.note || (away ? 'Offline' : '');
    const spoken = `${esc(p.name)}${roleOf(i) ? ', ' + roleOf(i) : ''}: ${p.hand.length} cards${p.note ? ', ' + p.note : ''}${active ? ', their turn' : ''}${away ? ', offline' : ''}, ${p.points} points`;
    return `<div data-seat="${i}" class="opp${active ? ' active' : ''}" role="group" aria-label="${spoken}">
      <div class="name">${esc(p.name)}</div>
      ${badge(i)}
      <div><span class="back"></span><span class="count">${p.hand.length}</span></div>
      <div class="state">${status}</div>
      <div class="pts">${p.points} pts</div>
    </div>`;
  }).join('');

  // Landlord's 3 cards: hidden while bidding, shown face-up after.
  document.getElementById('kitty').innerHTML = bidding
    ? [0, 1, 2].map(backHTML).join('')
    : state.kitty.map(c => cardHTML(c, 'small')).join('');
  document.getElementById('kittyLabel').textContent = bidding ? 'Landlord’s 3 cards' : 'Landlord’s cards';
  document.getElementById('stakes').textContent = state.bid
    ? `Bid ${state.bid} · ×${state.multiplier}` : 'No bids yet';

  // Table
  const t = state.table;
  const tableCards = document.getElementById('tableCards');
  if (!t) { tableCards.innerHTML = ''; shownPlayId = null; }
  else if (t.id !== shownPlayId) {
    shownPlayId = t.id;
    tableCards.innerHTML = t.cards.map(c => cardHTML(c, 'small')).join('');
    animatePlay(tableCards, t);
  }
  document.getElementById('tableLabel').textContent = bidding ? 'Bidding…'
    : t ? `${players[t.by].name} played ${LL_LABEL[t.type]}` : over ? '' : 'Table is clear — new round';

  // Status line
  const yourTurn = state.turn === ME && !over;
  let msg = hintNote || state.message;
  if (yourTurn && bidding) msg += ` Your bid: the current bid is ${state.bid || 'none'}.`;
  else if (yourTurn) msg += t ? ' Your turn: beat it or pass.' : ' Your turn: lead with anything.';
  document.getElementById('status').textContent = msg;

  // Your hand
  const focusedValue = document.activeElement && document.activeElement.dataset.value;
  const hand = players[ME].hand;
  document.getElementById('hand').innerHTML = hand.map(c => {
    const f = cardFace(c);
    return `<button class="card${f.red ? ' red' : ''}${isJoker(c) ? ' joker' : ''}" data-value="${Number(c.value)}" aria-pressed="${selected.has(c.value)}" aria-label="${cardSpeech(c)}">
      <span class="r" aria-hidden="true">${f.rank}</span><span class="s" aria-hidden="true">${f.suit}</span></button>`;
  }).join('');
  if (focusedValue !== undefined) {
    const again = document.querySelector(`#hand [data-value="${focusedValue}"]`);
    if (again) again.focus();
  }
  document.getElementById('you').classList.toggle('active', yourTurn);
  document.getElementById('youTitle').innerHTML = `Your hand (${hand.length}) ${badge(ME)}`;
  document.getElementById('youPts').textContent = `${players[ME].points} pts`;

  // Buttons: bidding buttons while bidding, play buttons after.
  document.getElementById('bidControls').hidden = !bidding;
  document.getElementById('playControls').hidden = bidding;
  document.querySelectorAll('[data-bid]').forEach(b => {
    const n = Number(b.dataset.bid);
    b.disabled = !(yourTurn && bidding) || (n > 0 && n <= state.bid);
  });
  document.getElementById('playBtn').disabled = !yourTurn || bidding || selected.size === 0;
  document.getElementById('passBtn').disabled = !yourTurn || bidding || !t;
  document.getElementById('hintBtn').disabled = !yourTurn || bidding;
  document.getElementById('clearBtn').disabled = selected.size === 0;

  renderResults();
  Online.changed(); // online host: send the new state to everyone (does nothing offline)
}

// The end-of-game popup, drawn from state.results so it looks right on every screen.
function renderResults() {
  const overlay = document.getElementById('overlay');
  const r = state.phase === 'over' && state.results;
  if (!r) { overlay.classList.remove('show'); return; }
  const youWon = r.change[ME] > 0;
  document.getElementById('resultTitle').textContent = youWon ? 'You win! 🎉' : 'You lose';
  document.getElementById('resultText').textContent =
    `${r.teamText}. Bid ${state.bid} × ${state.multiplier} = ${r.score} point${r.score > 1 ? 's' : ''}.${r.spring ? ' ' + r.spring : ''}`;
  document.getElementById('resultRows').innerHTML = [0, 1, 2].map(j => `
    <tr${j === ME ? ' class="me"' : ''}><td>${esc(players[j].name)}</td><td>${j === r.L ? 'Landlord' : 'Farmer'}</td>
    <td>${r.change[j] > 0 ? '+' : ''}${r.change[j]}</td><td>${players[j].points}</td></tr>`).join('');
  const again = document.getElementById('againBtn');
  const guest = Online.active && !Online.isHost;
  again.disabled = guest;
  again.textContent = guest ? 'Waiting for the host to deal…' : 'Play again';
  overlay.classList.add('show');
  if (resultsShownFor !== state.gameNo) { resultsShownFor = state.gameNo; again.focus(); }
}

// Names typed by people online could contain < or & — show them as plain text.
function esc(s) {
  return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// Cards fly from the player to the table (same idea as Tiến Lên).
function animatePlay(container, play) {
  let start;
  if (play.by !== ME) {
    const box = document.querySelector(`.opp[data-seat="${play.by}"]`).getBoundingClientRect();
    start = { x: box.left + box.width / 2, y: box.top + box.height / 2 };
  } else {
    const hand = document.getElementById('hand').getBoundingClientRect();
    start = { x: hand.left + hand.width / 2, y: hand.top + hand.height / 2 };
  }
  [...container.children].forEach((el, k) => {
    const end = el.getBoundingClientRect();
    const from = (play.by === ME && flyFrom[play.cards[k].value]) || start;
    el.style.setProperty('--dx', `${from.x - (end.left + end.width / 2)}px`);
    el.style.setProperty('--dy', `${from.y - (end.top + end.height / 2)}px`);
    el.style.setProperty('--rot', `${(Math.random() * 30 - 15).toFixed(0)}deg`);
    el.style.animationDelay = `${k * 60}ms`;
    el.classList.add('fly');
  });
  const table = document.getElementById('table');
  table.classList.remove('boom');
  if (play.big) { void table.offsetWidth; table.classList.add('boom'); } // shake for bombs and the rocket
}

// =====================================================================
// PART 7 — CONNECT BUTTONS, THEN START
// =====================================================================
document.getElementById('hand').addEventListener('click', e => {
  const btn = e.target.closest('button.card');
  if (btn) toggleCard(Number(btn.dataset.value));
});
document.querySelectorAll('[data-bid]').forEach(b => b.addEventListener('click', () => humanBid(Number(b.dataset.bid))));
document.getElementById('playBtn').addEventListener('click', humanPlay);
document.getElementById('passBtn').addEventListener('click', humanPass);
document.getElementById('hintBtn').addEventListener('click', humanHint);
document.getElementById('clearBtn').addEventListener('click', () => { selected.clear(); render(); });
document.getElementById('newGameBtn').addEventListener('click', startGame);
document.getElementById('againBtn').addEventListener('click', () => { if (!Online.active || Online.isHost) startGame(); });
const rules = document.getElementById('rules');
document.getElementById('rulesBtn').addEventListener('click', () => rules.showModal());
document.getElementById('closeRules').addEventListener('click', () => rules.close());
rules.addEventListener('click', e => { if (e.target === rules) rules.close(); });

// =====================================================================
// PART 8 — ONLINE PLAY (see js/online.js for how rooms work)
// =====================================================================
function onlineScreen() {
  ME = Online.me;
  const guest = !Online.isHost;
  document.getElementById('newGameBtn').hidden = guest;
  document.querySelector('label.diff').hidden = guest;
}

Online.init({
  id: 'landlord', title: 'Landlord', seatCount: 3,
  setupPlayers(seats) {
    onlineScreen();
    seats.forEach((s, i) => Object.assign(players[i], s
      ? { name: s.name, uid: s.uid, bot: false }
      : { name: BOT_NAMES[i], uid: null, bot: true }));
  },
  start: startGame,
  snapshot() {
    // The landlord's 3 cards stay secret until bidding is over.
    const shared = { ...state, kitty: state.phase === 'bidding' ? [] : state.kitty };
    return {
      public: { state: shared, players: players.map(p => ({ name: p.name, uid: p.uid, bot: p.bot, note: p.note, plays: p.plays, points: p.points, count: p.hand.length })) },
      hands: Object.fromEntries(players.filter((p, i) => p.uid && i !== ME).map(p => [p.uid, p.hand])),
      full: { state, players, playCounter }
    };
  },
  apply(pub, myHand) {
    onlineScreen();
    Object.assign(state, pub.state);
    pub.players.forEach((q, i) => {
      Object.assign(players[i], q);
      players[i].hand = i === ME ? myHand : Array(q.count).fill(null);
    });
    const have = new Set(myHand.map(c => c.value));
    [...selected].forEach(v => { if (!have.has(v)) selected.delete(v); });
    render();
  },
  restore(full) {
    onlineScreen();
    Object.assign(state, full.state);
    full.players.forEach((q, i) => Object.assign(players[i], q));
    playCounter = full.playCounter;
    render();
    armBot();
  },
  action: onlineAction,
  onPresence() { render(); if (Online.isHost) armBot(); }
}).then(online => { if (!online) startGame(); });
