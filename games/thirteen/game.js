// ============================================================
// TIẾN LÊN GAME — players, turns, buttons and drawing the screen.
// Needs: cards.js, rules.js and bots.js loaded first.
// ============================================================

// =====================================================================
// PART 7 — GAME STATE (everything the game needs to remember)
// =====================================================================
const players = [
  { name: 'You',      bot: false },
  { name: 'Bot An',   bot: true },
  { name: 'Bot Bình', bot: true },
  { name: 'Bot Châu', bot: true },
].map(p => ({ ...p, hand: [], passed: false, finished: false, points: 0 }));

// Finishing places. Vietnamese names: Nhất (1st), Nhì (2nd), Ba (3rd), Bét (last).
const PLACES = [
  { short: '1st', vi: 'Nhất', points: 3 },
  { short: '2nd', vi: 'Nhì',  points: 2 },
  { short: '3rd', vi: 'Ba',   points: 1 },
  { short: '4th', vi: 'Bét',  points: 0 },
];

const state = {
  turn: 0,                // whose turn it is (0 = you)
  table: null,            // the combo currently on the table, or null if a new round
  lastPlayer: null,       // who played that combo
  needThreeSpades: true,  // first play of the first game must include 3♠
  firstGame: true,
  over: false,
  lastWinner: null,
  finishOrder: [],        // player numbers in the order they ran out of cards
  message: ''
};
const selected = new Set(); // values of the cards you've tapped
let playCounter = 0;        // goes up by 1 with every play, so we know when to animate
let shownPlayId = null;     // which play the table is currently showing
let flyFrom = {};           // where each of YOUR played cards started, for the animation
let botTimer = null;
const verb = (i, you, them) => (i === 0 ? you : them); // "You have" vs "Bot An has"
const placeOf = i => state.finishOrder.indexOf(i);       // -1 if not finished yet
const stillPlaying = () => players.filter(p => !p.finished).length;

// =====================================================================
// PART 8 — GAME FLOW
// =====================================================================
function startGame() {
  clearTimeout(botTimer);
  document.getElementById('overlay').classList.remove('show');
  const deck = shuffle(newDeck());
  players.forEach((p, i) => {
    p.hand = deck.slice(i * 13, i * 13 + 13).sort(byValue);
    p.passed = false;
    p.finished = false;
  });
  selected.clear();
  state.table = null; state.lastPlayer = null; state.over = false; state.finishOrder = [];

  // Check instant wins before anyone plays.
  for (let i = 0; i < 4; i++) {
    const reason = instantWin(players[i].hand);
    if (reason) {
      state.finishOrder = [i];
      endGame(`Instant win (tới trắng)! ${players[i].name} ${verb(i, 'were', 'was')} dealt ${reason}.`, true);
      return;
    }
  }

  if (state.firstGame) {
    state.turn = players.findIndex(p => p.hand.some(c => c.value === THREE_SPADES));
    state.needThreeSpades = true;
    say(`${players[state.turn].name} ${verb(state.turn, 'have', 'has')} the 3♠ and ${verb(state.turn, 'lead', 'leads')}.`);
  } else {
    state.turn = state.lastWinner;
    state.needThreeSpades = false;
    say(`${players[state.turn].name} won last game and ${verb(state.turn, 'lead', 'leads')}.`);
  }
  nextTurn();
}

function nextTurn() {
  if (state.over) return;
  render();
  if (players[state.turn].bot) {
    // Bots play faster once you're out, so you aren't waiting long for the result.
    let delay = BOT_THINK_MS.min + Math.random() * (BOT_THINK_MS.max - BOT_THINK_MS.min);
    if (players[0].finished) delay /= 3;
    botTimer = setTimeout(() => botMove(state.turn), delay);
  }
}

function doPlay(i, combo) {
  const p = players[i];
  const played = new Set(combo.cards.map(c => c.value));
  p.hand = p.hand.filter(c => !played.has(c.value));
  const chop = isChop(combo, state.table);
  state.table = { ...combo, by: i, chop, id: ++playCounter };
  state.lastPlayer = i;
  state.needThreeSpades = false;
  let msg = `${chop ? 'Chặt! ' : ''}${p.name} played ${describe(combo)}.`;

  if (p.hand.length === 0) {
    // This player is out! Record their place.
    p.finished = true;
    state.finishOrder.push(i);
    const place = PLACES[state.finishOrder.length - 1];
    msg += ` ${p.name} ${verb(i, 'finish', 'finishes')} ${place.short} (${place.vi})!`;
    if (stillPlaying() === 1) {
      // Only one player left holding cards: they take last place, game over.
      const last = players.findIndex(pl => !pl.finished);
      state.finishOrder.push(last);
      endGame(msg);
      return;
    }
  }
  say(msg);
  advance();
}

function doPass(i) {
  players[i].passed = true;
  say(`${players[i].name} passed.`);
  advance();
}

// Move to the next player who hasn't passed and isn't finished.
// If we loop back to whoever made the last play, everyone else passed: new round.
function advance() {
  for (let k = 1; k <= 4; k++) {
    const next = (state.turn + k) % 4;
    if (next === state.lastPlayer) { newRound(); break; }
    const p = players[next];
    if (!p.passed && !p.finished) { state.turn = next; break; }
  }
  nextTurn();
}

function newRound() {
  state.table = null;
  players.forEach(p => (p.passed = false));
  // Normally the last player to play starts the new round. If they already went out,
  // the next player still in the game after them starts instead.
  let leader = state.lastPlayer;
  while (players[leader].finished) leader = (leader + 1) % 4;
  state.turn = leader;
  say(`${state.message} Everyone else passed — ${players[leader].name} ${verb(leader, 'start', 'starts')} a new round.`);
}

function botMove(i) {
  if (state.over || state.turn !== i) return;
  const moves = legalMoves(players[i].hand, state.table, state.needThreeSpades);
  const brain = BOT_BRAINS[document.getElementById('difficulty').value] || BOT_BRAINS.easy;
  // Card counts of opponents who are still in the game
  const others = players.filter((p, j) => j !== i && !p.finished).map(p => p.hand.length);
  const choice = brain(moves, state.table, players[i].hand, others);
  if (choice) doPlay(i, choice); else doPass(i);
}

function endGame(reason, instant = false) {
  clearTimeout(botTimer);
  state.over = true;
  state.lastWinner = state.finishOrder[0];
  state.firstGame = false;
  state.finishOrder.forEach((p, place) => (players[p].points += PLACES[place].points));
  say(reason);

  const winner = state.lastWinner;
  const yourPlace = placeOf(0);
  document.getElementById('resultTitle').textContent =
    winner === 0 ? 'You win! 🎉' :
    yourPlace > 0 ? `You placed ${PLACES[yourPlace].short} (${PLACES[yourPlace].vi})` :
    `${players[winner].name} wins`;
  document.getElementById('resultText').textContent = reason;

  // Results table: this game's places plus running scores.
  const order = instant ? [winner, ...[0, 1, 2, 3].filter(i => i !== winner)] : state.finishOrder;
  document.getElementById('resultRows').innerHTML = order.map((i, place) => {
    const placeText = instant && place > 0 ? '—' : `${PLACES[place].short} · ${PLACES[place].vi}`;
    const gained = instant && place > 0 ? 0 : PLACES[place].points;
    return `<tr${i === 0 ? ' class="me"' : ''}><td>${placeText}</td><td>${players[i].name}</td><td>+${gained}</td><td>${players[i].points}</td></tr>`;
  }).join('');
  document.getElementById('overlay').classList.add('show');
  document.getElementById('againBtn').focus();
}

// =====================================================================
// PART 9 — YOUR BUTTONS
// =====================================================================
function humanPlay() {
  if (state.over || state.turn !== 0) return;
  const cards = players[0].hand.filter(c => selected.has(c.value));
  const combo = analyze(cards);
  if (!combo) { say('Those cards don’t make a valid combination. Try a single, pair, triple, four of a kind, straight, or consecutive pairs.'); return; }
  if (state.needThreeSpades && !cards.some(c => c.value === THREE_SPADES)) { say('The first play of the first game must include the 3♠.'); return; }
  if (!beats(combo, state.table)) { say(`That doesn’t beat ${describe(state.table)}.`); return; }
  // Remember where each selected card sits on screen, so it can fly from there.
  flyFrom = {};
  document.querySelectorAll('#hand .card[aria-pressed="true"]').forEach(el => {
    const r = el.getBoundingClientRect();
    flyFrom[el.dataset.value] = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  selected.clear();
  doPlay(0, combo);
}

function humanPass() {
  if (state.over || state.turn !== 0 || !state.table) return;
  selected.clear();
  doPass(0);
}

function toggleCard(value) {
  if (state.over) return;
  selected.has(value) ? selected.delete(value) : selected.add(value);
  render();
}

// =====================================================================
// PART 10 — DRAWING THE SCREEN
// render() rebuilds what you see from the game state. Call it after any change.
// =====================================================================
function say(text) { state.message = text; render(); }

function cardHTML(c, extra = '') {
  const red = c.suit >= 2 ? ' red' : '';
  return `<span class="card${red} ${extra}" aria-hidden="true"><span class="r">${RANKS[c.rank]}</span><span class="s">${SUITS[c.suit]}</span></span>`;
}

// =====================================================================
// ANIMATION — cards fly from the player to the table.
// We measure where each card ENDS (on the table) and where it STARTS
// (your hand, or the bot's box), then CSS slides it between the two.
// =====================================================================
function animatePlay(container, play) {
  let start;
  if (play.by !== 0) {
    const box = document.querySelector(`.opp[data-seat="${play.by}"]`).getBoundingClientRect();
    start = { x: box.left + box.width / 2, y: box.top + box.height / 2 };
  } else {
    const hand = document.getElementById('hand').getBoundingClientRect();
    start = { x: hand.left + hand.width / 2, y: hand.top + hand.height / 2 };
  }
  [...container.children].forEach((el, k) => {
    const end = el.getBoundingClientRect();
    const from = (play.by === 0 && flyFrom[play.cards[k].value]) || start;
    el.style.setProperty('--dx', `${from.x - (end.left + end.width / 2)}px`);
    el.style.setProperty('--dy', `${from.y - (end.top + end.height / 2)}px`);
    el.style.setProperty('--rot', `${(Math.random() * 30 - 15).toFixed(0)}deg`);
    el.style.animationDelay = `${k * 70}ms`;  // cards land one after another
    el.classList.add('fly');
  });
  // A chop (chặt) gets a gold flash on the table.
  const table = document.getElementById('table');
  table.classList.remove('chop');
  if (play.chop) { void table.offsetWidth; table.classList.add('chop'); }
}

const pts = n => `${n} pt${n === 1 ? '' : 's'}`;

function render() {
  // Opponents
  document.getElementById('opponents').innerHTML = [1, 2, 3].map(i => {
    const p = players[i];
    const active = state.turn === i && !state.over;
    const place = placeOf(i);
    const status = place >= 0 ? `${PLACES[place].short} · ${PLACES[place].vi}` : p.passed ? 'Passed' : active ? 'Thinking<span class="dots" aria-hidden="true"><i>.</i><i>.</i><i>.</i></span>' : '';
    const spoken = `${p.name}: ${place >= 0 ? 'finished ' + PLACES[place].short : p.hand.length + ' cards'}${p.passed && place < 0 ? ', passed' : ''}${active ? ', their turn' : ''}, ${pts(p.points)}`;
    return `<div data-seat="${i}" class="opp${active ? ' active' : ''}${place >= 0 ? ' done' : ''}" role="group" aria-label="${spoken}">
      <div class="name">${p.name}</div>
      <div><span class="back"></span><span class="count">${p.hand.length}</span></div>
      <div class="state">${status}</div>
      <div class="pts">${pts(p.points)}</div>
    </div>`;
  }).join('');

  // Table
  const t = state.table;
  const tableCards = document.getElementById('tableCards');
  if (!t) { tableCards.innerHTML = ''; shownPlayId = null; }
  else if (t.id !== shownPlayId) {
    shownPlayId = t.id;
    tableCards.innerHTML = t.cards.map(c => cardHTML(c, 'small')).join('');
    animatePlay(tableCards, t);
  }
  document.getElementById('tableLabel').textContent = t
    ? `${players[t.by].name} played ${t.type === 'pairs' ? t.n / 2 + ' consecutive pairs' : TYPE_LABEL[t.type]}`
    : 'Table is clear — new round';

  // Status line
  const yourTurn = state.turn === 0 && !state.over;
  let msg = state.message;
  if (yourTurn) msg += t ? ' Your turn: beat it or pass.' : ' Your turn: lead with anything.';
  document.getElementById('status').textContent = msg;

  // Your hand — each card is a real <button> so it works with keyboards and screen readers.
  const focusedValue = document.activeElement && document.activeElement.dataset.value;
  const hand = players[0].hand;
  const myPlace = placeOf(0);
  document.getElementById('hand').innerHTML = myPlace >= 0 && !state.over
    ? `<p class="out">You finished ${PLACES[myPlace].short} (${PLACES[myPlace].vi})! Watching the bots play for the remaining places…</p>`
    : hand.map(c => {
        const on = selected.has(c.value);
        return `<button class="card${c.suit >= 2 ? ' red' : ''}" data-value="${c.value}" aria-pressed="${on}" aria-label="${cardSpeech(c)}">
          <span class="r" aria-hidden="true">${RANKS[c.rank]}</span><span class="s" aria-hidden="true">${SUITS[c.suit]}</span></button>`;
      }).join('');
  if (focusedValue !== undefined) {
    const again = document.querySelector(`#hand [data-value="${focusedValue}"]`);
    if (again) again.focus();
  }

  document.getElementById('you').classList.toggle('active', yourTurn);
  document.getElementById('youTitle').textContent = `Your hand (${hand.length})`;
  document.getElementById('youWins').textContent = pts(players[0].points);
  document.getElementById('playBtn').disabled = !yourTurn || selected.size === 0;
  document.getElementById('passBtn').disabled = !yourTurn || !t;
  document.getElementById('clearBtn').disabled = selected.size === 0;
}

// =====================================================================
// PART 11 — CONNECT BUTTONS TO FUNCTIONS, THEN START
// =====================================================================
document.getElementById('hand').addEventListener('click', e => {
  const btn = e.target.closest('button.card');
  if (btn) toggleCard(Number(btn.dataset.value));
});
document.getElementById('playBtn').addEventListener('click', humanPlay);
document.getElementById('passBtn').addEventListener('click', humanPass);
document.getElementById('clearBtn').addEventListener('click', () => { selected.clear(); render(); });
document.getElementById('newGameBtn').addEventListener('click', startGame);
document.getElementById('againBtn').addEventListener('click', startGame);
const rules = document.getElementById('rules');
document.getElementById('rulesBtn').addEventListener('click', () => rules.showModal());
document.getElementById('closeRules').addEventListener('click', () => rules.close());
rules.addEventListener('click', e => { if (e.target === rules) rules.close(); }); // tap outside to close

startGame();
