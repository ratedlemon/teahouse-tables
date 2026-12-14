// ============================================================
// XIANGQI GAME — turns, tapping pieces, drawing the board.
// Needs: rules.js, bots.js and js/online.js loaded first.
// ============================================================

// =====================================================================
// PART 1 — GAME STATE
// =====================================================================
const BOT_NAMES = ['Bot Hùng', 'Bot Long'];
const players = [
  { name: 'You',      bot: false },
  { name: 'Bot Long', bot: true },
].map(p => ({ ...p, uid: null, wins: 0, draws: 0 }));

let ME = 0; // which seat is "you" on this screen

const state = {
  board: XQ_START,     // 90 characters (see rules.js)
  redSeat: 0,          // which seat plays Red this game (swaps every game)
  turn: 0,             // whose turn: a seat number
  history: [],         // every move: { board (before), from, to, captured, noCap }
  lastMove: null,      // { from, to, id } for highlighting and animation
  noCapture: 0,        // moves in a row without a capture (120 = draw)
  seen: {},            // how many times each position has appeared (3 = draw)
  over: false,
  results: null,
  gameNo: 0,
  message: ''
};
let selectedSq = null;      // the point of the piece you've picked up
let targets = [];           // where it can go
let botTimer = null, moveCounter = 0, shownMoveId = null, resultsShownFor = null;
let focusIdx = null;        // keyboard focus on the board (display position 0–89)
let labels = 'chinese';
try { labels = localStorage.getItem('xq-labels') || 'chinese'; } catch {}

const colorOfSeat = s => (s === state.redSeat ? 'r' : 'b');
const seatOfColor = c => (c === 'r' ? state.redSeat : 1 - state.redSeat);
const sideName = c => (c === 'r' ? 'Red' : 'Black');
const actsAsBot = i => players[i].bot ||
  (Online.active && Online.isHost && i !== ME && !Online.isPresent(players[i].uid));
const boardArr = () => state.board.split('');

// =====================================================================
// PART 2 — GAME FLOW
// =====================================================================
function startGame() {
  clearTimeout(botTimer);
  if (state.gameNo > 0) state.redSeat = 1 - state.redSeat; // take turns being Red (Red moves first)
  Object.assign(state, { board: XQ_START, history: [], lastMove: null, noCapture: 0, seen: {},
    over: false, results: null });
  state.gameNo++;
  state.turn = state.redSeat;
  selectedSq = null; targets = [];
  const youAreRed = !Online.active && state.redSeat === 0;
  say(youAreRed ? 'You play Red and go first.' : `${players[state.redSeat].name} plays Red and goes first.`);
  nextTurn();
}

function nextTurn() {
  if (state.over) return;
  render();
  armBot();
}

function armBot() {
  clearTimeout(botTimer);
  if (state.over || (Online.active && !Online.isHost)) return;
  const i = state.turn;
  if (!actsAsBot(i)) return;
  botTimer = setTimeout(() => {
    if (state.over || state.turn !== i) return;
    const started = Date.now();
    const level = document.getElementById('difficulty').value;
    const move = (XQ_BOTS[level] || XQ_BOTS.easy)(boardArr(), colorOfSeat(i));
    // Make sure every bot move takes at least a moment, so you can follow along.
    const pause = XQ_THINK_MS.min + Math.random() * (XQ_THINK_MS.max - XQ_THINK_MS.min) - (Date.now() - started);
    botTimer = setTimeout(() => { if (!state.over && state.turn === i) doMove(i, move); }, Math.max(0, pause));
  }, 50);
}

function doMove(seat, [from, to]) {
  const b = boardArr();
  const color = colorOfSeat(seat);
  const captured = b[to];
  let msg = describeMove(b, [from, to]) + '.';
  state.history.push({ board: state.board, from, to, captured, noCap: state.noCapture });
  const nb = applyMove(b, [from, to]);
  state.board = nb.join('');
  state.noCapture = captured === '.' ? state.noCapture + 1 : 0;
  state.lastMove = { from, to, id: ++moveCounter };
  selectedSq = null; targets = [];

  const opp = other(color);
  const key = state.board + opp;
  state.seen[key] = (state.seen[key] || 0) + 1;
  state.turn = 1 - seat;

  // Did that end the game?
  const replies = legalMovesXQ(nb, opp);
  const check = inCheck(nb, opp);
  if (!replies.length) {
    return endGame(seat, `${msg} ${check ? 'Checkmate (chiếu bí)!' : `${sideName(opp)} has no legal moves — that counts as a loss.`}`);
  }
  if (state.seen[key] >= 3) return endGame(null, `${msg} The same position has come up three times — it’s a draw.`);
  if (state.noCapture >= 120) return endGame(null, `${msg} 60 moves each with no captures — it’s a draw.`);
  say(`${msg}${check ? ' Check (chiếu)!' : ''}`);
  nextTurn();
}

function endGame(winnerSeat, reason, extra = '') {
  clearTimeout(botTimer);
  state.over = true;
  if (winnerSeat === null) players.forEach(p => p.draws++);
  else players[winnerSeat].wins++;
  state.results = { winner: winnerSeat, reason: reason + extra };
  selectedSq = null; targets = [];
  say(reason);
}

// =====================================================================
// PART 3 — YOUR TAPS AND BUTTONS
// =====================================================================
function myColor() { return colorOfSeat(ME); }

function tapPoint(sq) {
  if (state.over || state.turn !== ME) return;
  const b = boardArr();
  if (selectedSq !== null && targets.includes(sq)) return humanMove(selectedSq, sq);
  if (pieceColor(b[sq]) === myColor()) {
    // Pick up this piece and show where it can go.
    selectedSq = sq === selectedSq ? null : sq;
    targets = selectedSq === null ? [] : legalMovesXQ(b, myColor()).filter(m => m[0] === sq).map(m => m[1]);
    if (selectedSq !== null && !targets.length) say('That piece has no legal moves right now.');
    else render();
    return;
  }
  selectedSq = null; targets = [];
  render();
}

function humanMove(from, to) {
  if (Online.active && !Online.isHost) {
    Online.send({ type: 'move', from, to });
    selectedSq = null; targets = [];
    render();
    return;
  }
  doMove(ME, [from, to]);
}

// ONLINE (host only): a move from a friend's phone. Check it's legal, then do it.
function onlineAction(seat, a) {
  if (state.over) return;
  if (a.type === 'resign') return resign(seat);
  if (a.type !== 'move' || state.turn !== seat) return;
  const ok = legalMovesXQ(boardArr(), colorOfSeat(seat)).some(m => m[0] === a.from && m[1] === a.to);
  if (ok) { clearTimeout(botTimer); doMove(seat, [a.from, a.to]); }
}

function resign(seat) {
  if (state.over) return;
  endGame(1 - seat, `${players[seat].name} resigned. ${sideName(colorOfSeat(1 - seat))} wins.`);
}

function humanResign() {
  if (state.over) return;
  const btn = document.getElementById('resignBtn');
  if (btn.dataset.confirm !== 'yes') {          // ask once, so it isn't tapped by accident
    btn.dataset.confirm = 'yes'; btn.textContent = 'Sure?';
    setTimeout(() => { btn.dataset.confirm = ''; btn.textContent = 'Resign'; }, 3000);
    return;
  }
  btn.dataset.confirm = ''; btn.textContent = 'Resign';
  if (Online.active && !Online.isHost) Online.send({ type: 'resign' });
  else resign(ME);
}

// Undo (playing alone only): take back your last move and the bot's reply.
function undo() {
  if (Online.active || !state.history.length) return;
  clearTimeout(botTimer);
  const take = state.history.length >= 2 && state.turn === ME ? 2 : 1;
  for (let k = 0; k < take; k++) {
    const h = state.history.pop();
    const key = state.board + colorOfSeat(state.turn);
    if (state.seen[key]) state.seen[key]--;
    state.board = h.board;
    state.noCapture = h.noCap;
    state.turn = 1 - state.turn;
  }
  const last = state.history[state.history.length - 1];
  state.lastMove = last ? { from: last.from, to: last.to, id: shownMoveId } : null;
  selectedSq = null; targets = [];
  say('Move taken back.');
  nextTurn();
}

function toggleLabels() {
  labels = labels === 'chinese' ? 'english' : 'chinese';
  try { localStorage.setItem('xq-labels', labels); } catch {}
  render();
}

// =====================================================================
// PART 4 — DRAWING THE SCREEN
// The board is drawn from YOUR side: if you're Black, it's turned around.
// =====================================================================
function say(text) { state.message = text; render(); }

function esc(s) {
  return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

const flipped = () => myColor() === 'b';
const toSq = d => (flipped() ? 89 - d : d);   // display position → board point

function pieceHTML(p) {
  const red = isRedPiece(p);
  const text = labels === 'chinese' ? XQ_GLYPH[p] : XQ_LETTER[p.toUpperCase()];
  return `<span class="piece ${red ? 'red' : 'black'}${labels === 'english' ? ' en' : ''}" aria-hidden="true">${text}</span>`;
}

function capturedBy(color) {
  // Pieces this colour has taken (from the move history)
  return state.history.filter(h => h.captured !== '.' && pieceColor(h.captured) !== color).map(h => h.captured);
}

function playerBar(seat) {
  const p = players[seat], color = colorOfSeat(seat);
  const active = state.turn === seat && !state.over;
  const away = Online.active && !p.bot && !Online.isPresent(p.uid);
  const thinking = active && seat !== ME ? ' · thinking<span class="dots" aria-hidden="true"><i>.</i><i>.</i><i>.</i></span>' : '';
  const caps = capturedBy(color).sort((a, b) => XQ_VALUE[b.toUpperCase()] - XQ_VALUE[a.toUpperCase()]);
  return `<div class="pbar${active ? ' active' : ''}" role="group" aria-label="${esc(p.name)}, ${sideName(color)}${active ? ', to move' : ''}${away ? ', offline' : ''}. ${p.wins} wins.">
    <span class="dot ${color === 'r' ? 'red' : 'black'}" aria-hidden="true"></span>
    <span class="pname">${seat === ME ? 'You' : esc(p.name)}</span>
    <span class="pside">${sideName(color)}${away ? ' · offline' : ''}${thinking}</span>
    <span class="caps" aria-label="Captured: ${caps.length ? caps.map(c => XQ_NAME[c.toUpperCase()]).join(', ') : 'nothing yet'}">${caps.map(c => pieceHTML(c).replace('class="piece', 'class="piece mini')).join('')}</span>
    <span class="wins">${p.wins} W</span>
  </div>`;
}

function render() {
  const b = boardArr();
  const opp = 1 - ME;
  document.getElementById('oppBar').innerHTML = playerBar(opp);
  document.getElementById('meBar').innerHTML = playerBar(ME);

  // Points on the board
  const lm = state.lastMove;
  const checkSq = !state.over && inCheck(b, colorOfSeat(state.turn)) ? b.indexOf(colorOfSeat(state.turn) === 'r' ? 'K' : 'k') : -1;
  if (focusIdx === null) focusIdx = 85; // keyboard focus starts on your general's point
  const html = [];
  for (let d = 0; d < 90; d++) {
    const sq = toSq(d), p = b[sq];
    const cls = ['pt'];
    if (sq === selectedSq) cls.push('sel');
    if (targets.includes(sq)) cls.push(p === '.' ? 'tgt' : 'tgt cap');
    if (lm && (sq === lm.from || sq === lm.to)) cls.push('last');
    if (sq === checkSq) cls.push('check');
    const what = p === '.' ? 'empty' : `${sideName(pieceColor(p))} ${XQ_NAME[p.toUpperCase()]}`;
    const extra = targets.includes(sq) ? (p === '.' ? ', move here' : ', capture') : sq === selectedSq ? ', selected' : '';
    html.push(`<button class="${cls.join(' ')}" data-sq="${sq}" data-d="${d}" tabindex="${d === focusIdx ? 0 : -1}" aria-label="${pointName(sq)}, ${what}${extra}">${p === '.' ? '' : pieceHTML(p)}</button>`);
  }
  const grid = document.getElementById('points');
  const hadFocus = grid.contains(document.activeElement);
  grid.innerHTML = html.join('');
  if (hadFocus) grid.querySelector(`[data-d="${focusIdx}"]`).focus();
  document.getElementById('board').classList.toggle('flipped', flipped());

  // Slide the piece that just moved
  if (lm && lm.id !== shownMoveId) {
    shownMoveId = lm.id;
    const fromEl = grid.querySelector(`[data-sq="${lm.from}"]`), toEl = grid.querySelector(`[data-sq="${lm.to}"]`);
    const piece = toEl && toEl.querySelector('.piece');
    if (piece && fromEl) {
      const a = fromEl.getBoundingClientRect(), z = toEl.getBoundingClientRect();
      piece.style.setProperty('--dx', `${a.left - z.left}px`);
      piece.style.setProperty('--dy', `${a.top - z.top}px`);
      piece.classList.add('slide');
    }
  }

  // Status
  const yourTurn = state.turn === ME && !state.over;
  let msg = state.message;
  if (yourTurn) msg += selectedSq !== null ? ' Tap a highlighted point to move there.' : ' Your move.';
  document.getElementById('status').textContent = msg;

  document.getElementById('undoBtn').hidden = Online.active;
  document.getElementById('undoBtn').disabled = state.over || !state.history.length || (state.turn !== ME && !players[1 - ME].bot);
  document.getElementById('resignBtn').disabled = state.over;
  const lb = document.getElementById('labelsBtn');
  lb.textContent = labels === 'chinese' ? 'Show ABC' : 'Show 中文';
  lb.setAttribute('aria-label', labels === 'chinese' ? 'Show pieces as letters' : 'Show pieces as Chinese characters');

  renderResults();
  Online.changed();
}

function renderResults() {
  const overlay = document.getElementById('overlay');
  const r = state.over && state.results;
  if (!r) { overlay.classList.remove('show'); return; }
  document.getElementById('resultTitle').textContent =
    r.winner === null ? 'Draw (hòa)' : r.winner === ME ? 'You win! 🎉' : 'You lose';
  document.getElementById('resultText').textContent = r.reason;
  document.getElementById('resultRows').innerHTML = [ME, 1 - ME].map(i => `
    <tr${i === ME ? ' class="me"' : ''}><td>${i === ME ? 'You' : esc(players[i].name)}</td><td>${players[i].wins}</td><td>${players[i].draws}</td></tr>`).join('');
  const again = document.getElementById('againBtn');
  const guest = Online.active && !Online.isHost;
  again.disabled = guest;
  again.textContent = guest ? 'Waiting for the host…' : 'Play again (swap colors)';
  overlay.classList.add('show');
  if (resultsShownFor !== state.gameNo) { resultsShownFor = state.gameNo; again.focus(); }
}

// =====================================================================
// PART 5 — CONNECT BUTTONS, KEYBOARD, THEN START
// =====================================================================
const pointsEl = document.getElementById('points');
pointsEl.addEventListener('click', e => {
  const btn = e.target.closest('button.pt');
  if (!btn) return;
  focusIdx = Number(btn.dataset.d);
  tapPoint(Number(btn.dataset.sq));
});
// Arrow keys move around the board; Enter/Space taps (buttons do that already).
pointsEl.addEventListener('keydown', e => {
  const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -9, ArrowDown: 9 }[e.key];
  if (step === undefined) return;
  e.preventDefault();
  const d = focusIdx + step;
  if (d < 0 || d > 89 || (Math.abs(step) === 1 && Math.floor(d / 9) !== Math.floor(focusIdx / 9))) return;
  focusIdx = d;
  pointsEl.querySelectorAll('button.pt').forEach(b => (b.tabIndex = Number(b.dataset.d) === d ? 0 : -1));
  pointsEl.querySelector(`[data-d="${d}"]`).focus();
});
document.getElementById('undoBtn').addEventListener('click', undo);
document.getElementById('resignBtn').addEventListener('click', humanResign);
document.getElementById('labelsBtn').addEventListener('click', toggleLabels);
document.getElementById('newGameBtn').addEventListener('click', startGame);
document.getElementById('againBtn').addEventListener('click', () => { if (!Online.active || Online.isHost) startGame(); });
const rules = document.getElementById('rules');
document.getElementById('rulesBtn').addEventListener('click', () => rules.showModal());
document.getElementById('closeRules').addEventListener('click', () => rules.close());
rules.addEventListener('click', e => { if (e.target === rules) rules.close(); });

// =====================================================================
// PART 6 — ONLINE PLAY (see js/online.js)
// =====================================================================
function onlineScreen() {
  ME = Online.me;
  const guest = !Online.isHost;
  document.getElementById('newGameBtn').hidden = guest;
  document.querySelector('label.diff').hidden = guest;
}

Online.init({
  id: 'xiangqi', title: 'Xiangqi', seatCount: 2,
  setupPlayers(seats) {
    onlineScreen();
    seats.forEach((s, i) => Object.assign(players[i], s
      ? { name: s.name, uid: s.uid, bot: false }
      : { name: BOT_NAMES[i], uid: null, bot: true }));
  },
  start: startGame,
  // Nothing is secret in Xiangqi, so everyone gets the whole game.
  snapshot() {
    const pub = { state, players: players.map(p => ({ name: p.name, uid: p.uid, bot: p.bot, wins: p.wins, draws: p.draws })) };
    return { public: pub, hands: {}, full: { ...pub, moveCounter } };
  },
  apply(pub) {
    onlineScreen();
    Object.assign(state, pub.state);
    pub.players.forEach((q, i) => Object.assign(players[i], q));
    if (state.turn !== ME) { selectedSq = null; targets = []; }
    render();
  },
  restore(full) {
    onlineScreen();
    Object.assign(state, full.state);
    full.players.forEach((q, i) => Object.assign(players[i], q));
    moveCounter = full.moveCounter || 0;
    render();
    armBot();
  },
  action: onlineAction,
  onPresence() { render(); if (Online.isHost) armBot(); }
}).then(online => { if (!online) startGame(); });
