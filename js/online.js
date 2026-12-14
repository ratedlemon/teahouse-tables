// ============================================================
// ONLINE PLAY — shared by every game in Teahouse Tables.
//
// HOW IT WORKS
// • One player is the HOST. Their phone runs the real game: it deals, runs the
//   bots, checks every move and decides what happens.
// • Everyone else is a GUEST. Their phone shows the game and sends their moves
//   ("play these cards", "pass") to the host.
// • Firebase (a free Google service) passes messages between phones. The room
//   is stored like folders:
//     rooms/ABCD/info       – which game, who's host, lobby or playing
//     rooms/ABCD/seats      – who sits where
//     rooms/ABCD/public     – what everyone can see (table, card counts, scores)
//     rooms/ABCD/hands/UID  – one player's cards (only that player can read it)
//     rooms/ABCD/actions    – moves sent by guests, waiting for the host
//     rooms/ABCD/presence   – who's connected right now
//     rooms/ABCD/hostState  – the host's full game, so they can reload safely
//
// A game page opts in with Online.init({...}) — see the bottom of game.js.
// Add ?mock=1 to a link to practise with browser tabs instead of Firebase.
// ============================================================

const Online = (() => {
  const params = new URLSearchParams(location.search);
  const api = {
    active: false,   // true when this page is an online game
    isHost: false,
    me: 0,           // my seat number
    uid: null,
    code: null,
    started: false,
  };
  let db = null, game = null;
  let info = null, seats = [], present = {};
  let lobbyView = 'loading', lobbyError = '';
  const listeners = [];
  const MOCK = params.has('mock');
  const ROOT = MOCK ? 'mock/' : '';
  const path = p => `${ROOT}rooms/${api.code}/${p}`;
  const NAME_KEY = 'teahouse-name';
  const KNOWN_GAMES = ['thirteen', 'landlord', 'xiangqi'];

  // ---------------------------------------------------------------
  // 1. DATABASE DRIVERS — the same small set of operations, two ways.
  // ---------------------------------------------------------------
  const loadScript = src => new Promise((ok, fail) => {
    const s = document.createElement('script');
    s.src = src; s.onload = ok; s.onerror = () => fail(new Error('Could not load ' + src));
    document.head.appendChild(s);
  });

  async function firebaseDriver() {
    const V = '10.14.1';
    await loadScript(`https://www.gstatic.com/firebasejs/${V}/firebase-app-compat.js`);
    await loadScript(`https://www.gstatic.com/firebasejs/${V}/firebase-auth-compat.js`);
    await loadScript(`https://www.gstatic.com/firebasejs/${V}/firebase-database-compat.js`);
    firebase.initializeApp(FIREBASE_CONFIG);
    const fdb = firebase.database();
    // Anonymous sign-in gives each browser a private ID without making an account.
    // Firebase remembers it, so reloading the page keeps your seat.
    const cred = await firebase.auth().signInAnonymously();
    return {
      uid: cred.user.uid,
      get: async p => (await fdb.ref(p).get()).val(),
      set: (p, v) => fdb.ref(p).set(v),
      remove: p => fdb.ref(p).remove(),
      push: (p, v) => fdb.ref(p).push(v),
      // Write only if nothing is there yet. Returns true if we won.
      claim: async (p, v) => (await fdb.ref(p).transaction(cur => (cur === null ? v : undefined))).committed,
      onValue(p, cb) { const r = fdb.ref(p), h = s => cb(s.val()); r.on('value', h); return () => r.off('value', h); },
      onChildAdded(p, cb) { const r = fdb.ref(p), h = s => cb(s.key, s.val()); r.on('child_added', h); return () => r.off('child_added', h); },
      presence(p) {
        const r = fdb.ref(p);
        fdb.ref('.info/connected').on('value', s => {
          if (s.val()) r.onDisconnect().remove().then(() => r.set(true));
        });
      }
    };
  }

  // Practice driver: pretends to be Firebase using this browser's storage,
  // so several TABS on one computer can play together. Great for testing.
  function mockDriver() {
    const KEY = 'teahouse-mockdb';
    let uid = sessionStorage.getItem('teahouse-mockuid');
    if (!uid) { uid = 'u' + Math.random().toString(36).slice(2, 10); sessionStorage.setItem('teahouse-mockuid', uid); }
    const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } };
    const parts = p => p.split('/').filter(Boolean);
    const read = (tree, p) => parts(p).reduce((n, k) => (n == null ? null : n[k] ?? null), tree);
    const subs = [];
    const notify = () => subs.forEach(s => s());
    const write = (p, v) => {
      const tree = load(), ks = parts(p);
      let n = tree;
      ks.slice(0, -1).forEach(k => { if (typeof n[k] !== 'object' || n[k] === null) n[k] = {}; n = n[k]; });
      if (v === null || v === undefined) delete n[ks[ks.length - 1]]; else n[ks[ks.length - 1]] = JSON.parse(JSON.stringify(v));
      localStorage.setItem(KEY, JSON.stringify(tree)); // other tabs get a 'storage' event
      setTimeout(notify, 0);                             // this tab tells itself
    };
    addEventListener('storage', e => { if (e.key === KEY) notify(); });
    return {
      uid,
      get: async p => read(load(), p),
      set: async (p, v) => write(p, v),
      remove: async p => write(p, null),
      push: async (p, v) => write(`${p}/${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, v),
      claim: async (p, v) => { if (read(load(), p) !== null) return false; write(p, v); return true; },
      onValue(p, cb) {
        let last;
        const check = () => { const v = read(load(), p), s = JSON.stringify(v); if (s !== last) { last = s; cb(v); } };
        subs.push(check); check();
        return () => subs.splice(subs.indexOf(check), 1);
      },
      onChildAdded(p, cb) {
        const seen = new Set();
        const check = () => {
          const v = read(load(), p) || {};
          Object.keys(v).sort().forEach(k => { if (!seen.has(k)) { seen.add(k); cb(k, v[k]); } });
        };
        subs.push(check); check();
        return () => subs.splice(subs.indexOf(check), 1);
      },
      presence(p) {
        write(p, true);
        addEventListener('pagehide', () => write(p, null));
      }
    };
  }

  // ---------------------------------------------------------------
  // 2. LOBBY SCREEN — create or join a room, invite friends, start.
  // ---------------------------------------------------------------
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let lobby;

  function buildLobby() {
    lobby = document.createElement('dialog');
    lobby.id = 'lobby';
    lobby.setAttribute('aria-labelledby', 'lobbyTitle');
    lobby.addEventListener('cancel', e => e.preventDefault()); // Escape shouldn't close it
    lobby.addEventListener('click', onLobbyClick);
    lobby.addEventListener('submit', e => { e.preventDefault(); onLobbySubmit(); });
    document.body.appendChild(lobby);
    const banner = document.createElement('div');
    banner.id = 'netBanner'; banner.setAttribute('role', 'status'); banner.hidden = true;
    document.body.appendChild(banner);
  }

  const inviteLink = () => `${location.origin}${location.pathname}?room=${api.code}${MOCK ? '&mock=1' : ''}`;
  const savedName = () => { try { return localStorage.getItem(NAME_KEY) || ''; } catch { return ''; } };

  function seatListHTML() {
    return `<ol class="seats">${Array.from({ length: game.seatCount }, (_, i) => {
      const s = seats[i];
      const who = s ? esc(s.name) + (i === 0 ? ' <span class="tag">host</span>' : '') + (s.uid === api.uid ? ' <span class="tag you">you</span>' : '')
                    : `<span class="empty">Open seat — a bot will play</span>`;
      return `<li>${who}</li>`;
    }).join('')}</ol>`;
  }

  function renderLobby() {
    const title = game.title;
    let body = '';
    if (lobbyView === 'loading') body = `<p>Connecting…</p>`;
    else if (lobbyView === 'nosetup') body = `
      <p>Online play isn’t switched on for this site yet. The site owner needs to paste their Firebase settings into <code>js/firebase-config.js</code>.</p>
      <a class="btn primary" href="${location.pathname}">Play against bots instead</a>`;
    else if (lobbyView === 'error') body = `
      <p class="err">${esc(lobbyError)}</p>
      <a class="btn primary" href="${location.pathname}">Play against bots instead</a>`;
    else if (lobbyView === 'create' || lobbyView === 'join') body = `
      <form>
        ${lobbyView === 'join' ? `<p>You’re invited to room <b class="code">${esc(api.code)}</b>.</p>` : `<p>Make a room, then send the link to friends. Empty seats are filled by bots.</p>`}
        <label for="lobbyName">Your name</label>
        <input id="lobbyName" maxlength="16" autocomplete="nickname" required value="${esc(savedName())}">
        <button class="btn primary" type="submit">${lobbyView === 'join' ? 'Join room' : 'Create room'}</button>
      </form>`;
    else if (lobbyView === 'waiting') body = `
      <p class="codeline">Room <b class="code">${esc(api.code)}</b></p>
      ${api.isHost ? `
        <p>Send this link to friends:</p>
        <div class="invite"><input readonly id="inviteLink" value="${esc(inviteLink())}" aria-label="Invite link">
          <button class="btn" data-act="copy">Copy</button>
          ${navigator.share ? '<button class="btn" data-act="share">Share</button>' : ''}</div>` : ''}
      ${seatListHTML()}
      ${api.isHost
        ? `<button class="btn primary" data-act="start">Start game</button>`
        : `<p class="wait">Waiting for ${esc(info && info.hostName || 'the host')} to start…</p>`}
      <a class="leave" href="../../index.html" data-act="leave">Leave</a>`;
    lobby.innerHTML = `<h2 id="lobbyTitle">${esc(title)} · Play with friends</h2>${body}`;
    if (!lobby.open) lobby.showModal();
    const nameBox = lobby.querySelector('#lobbyName');
    if (nameBox) nameBox.focus();
  }

  async function onLobbyClick(e) {
    const act = e.target.closest('[data-act]');
    if (!act) return;
    const a = act.dataset.act;
    if (a === 'copy') {
      try { await navigator.clipboard.writeText(inviteLink()); act.textContent = 'Copied!'; }
      catch { lobby.querySelector('#inviteLink').select(); }
    }
    if (a === 'share') { try { await navigator.share({ title: `Join my ${game.title} game`, url: inviteLink() }); } catch {} }
    if (a === 'start') startOnline();
    if (a === 'leave') {
      e.preventDefault();
      const mine = seats.findIndex(s => s && s.uid === api.uid);
      if (mine > 0) await db.remove(path(`seats/${mine}`));
      location.href = act.href;
    }
  }

  async function onLobbySubmit() {
    const name = lobby.querySelector('#lobbyName').value.trim().slice(0, 16);
    if (!name) return;
    try { localStorage.setItem(NAME_KEY, name); } catch {}
    const joining = lobbyView === 'join';
    lobbyView = 'loading'; renderLobby();
    try {
      if (joining) await joinRoom(name); else await createRoom(name);
    } catch (err) { fail('Something went wrong: ' + err.message); }
  }

  function fail(msg) { lobbyView = 'error'; lobbyError = msg; renderLobby(); }

  // ---------------------------------------------------------------
  // 3. ROOMS
  // ---------------------------------------------------------------
  const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // no I or O (they look like 1 and 0)
  const newCode = () => Array.from({ length: 4 }, () => LETTERS[Math.floor(Math.random() * LETTERS.length)]).join('');

  async function createRoom(name) {
    for (let tries = 0; tries < 10; tries++) {
      api.code = newCode();
      const ok = await db.claim(path('info'), { host: api.uid, hostName: name, game: game.id, status: 'lobby', created: Date.now() });
      if (ok) break;
      api.code = null;
    }
    if (!api.code) throw new Error('could not make a room code');
    await db.set(path('seats/0'), { uid: api.uid, name });
    history.replaceState(null, '', `?room=${api.code}${MOCK ? '&mock=1' : ''}`);
    api.isHost = true; api.me = 0;
    enterRoom();
  }

  async function joinRoom(name) {
    const current = await db.get(path('seats')) || {};
    for (let i = 1; i < game.seatCount; i++) {
      if (current[i]) continue;
      if (await db.claim(path(`seats/${i}`), { uid: api.uid, name })) { api.me = i; return enterRoom(); }
    }
    fail('Sorry, this room is full.');
  }

  // Start listening to the room (both host and guests).
  function enterRoom() {
    db.presence(path(`presence/${api.uid}`));
    listeners.push(db.onValue(path('presence'), v => { present = v || {}; refreshBanner(); if (api.started) game.onPresence(); }));
    listeners.push(db.onValue(path('seats'), v => {
      seats = Array.from({ length: game.seatCount }, (_, i) => (v && v[i]) || null);
      if (!api.started) { lobbyView = 'waiting'; renderLobby(); }
    }));
    listeners.push(db.onValue(path('info'), v => {
      info = v;
      if (!v) return fail('This room was closed.');
      if (v.status === 'playing' && !api.started && !api.isHost) beginAsGuest();
    }));
  }

  // HOST: lock the seats, fill the rest with bots, deal.
  async function startOnline() {
    api.started = true;
    lobby.close();
    game.setupPlayers(seats);
    listenForActions();
    await db.set(path('info/status'), 'playing');
    game.start();
  }

  function listenForActions() {
    listeners.push(db.onChildAdded(path('actions'), (key, val) => {
      db.remove(path(`actions/${key}`));
      if (!val) return;
      const seat = seats.findIndex(s => s && s.uid === val.uid);
      if (seat < 0) return;
      try { game.action(seat, JSON.parse(val.a)); } catch (err) { console.warn('Bad action', err); }
    }));
  }

  // GUEST: watch the shared table and my own cards.
  function beginAsGuest() {
    api.started = true;
    lobby.close();
    let pub = null, hand = [];
    const show = () => { if (pub) game.apply(pub, hand); };
    listeners.push(db.onValue(path('public'), v => { if (v) { pub = JSON.parse(v); show(); } }));
    listeners.push(db.onValue(path(`hands/${api.uid}`), v => { hand = v ? JSON.parse(v) : []; show(); }));
  }

  // HOST coming back after a reload: pick up where the game was.
  async function resumeAsHost() {
    const saved = await db.get(path('hostState'));
    const s = await db.get(path('seats')) || {};
    seats = Array.from({ length: game.seatCount }, (_, i) => s[i] || null);
    api.isHost = true; api.me = 0; api.started = true;
    enterRoom();
    lobby.close();
    listenForActions();
    if (saved) game.restore(JSON.parse(saved)); else { game.setupPlayers(seats); game.start(); }
  }

  function refreshBanner() {
    const b = document.getElementById('netBanner');
    if (!b || !info) return;
    const hostAway = api.started && !api.isHost && !present[info.host];
    b.hidden = !hostAway;
    b.textContent = hostAway ? `Waiting for ${info.hostName} (the host) to reconnect…` : '';
  }

  // ---------------------------------------------------------------
  // 4. WHAT THE GAMES CALL
  // ---------------------------------------------------------------

  // Returns true if this page is an online game (the game should then NOT start by itself).
  api.init = async function (hooks) {
    if (!params.has('room') && !params.has('online')) return false;
    game = hooks; api.active = true;
    buildLobby(); renderLobby();
    if (!MOCK && !FIREBASE_CONFIG) { lobbyView = 'nosetup'; renderLobby(); return true; }
    try { db = MOCK ? mockDriver() : await firebaseDriver(); }
    catch (err) { fail('Couldn’t connect to the game server. Check your internet connection and try again.'); return true; }
    api.uid = db.uid;

    if (!params.has('room')) { lobbyView = 'create'; renderLobby(); return true; }

    api.code = params.get('room').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
    info = await db.get(path('info'));
    if (!info) { fail(`Room ${api.code} doesn’t exist. Check the link, or ask for a new one.`); return true; }
    if (info.game !== game.id) {
      // The link was for a different game: go there — but only to one of OUR game pages.
      if (!KNOWN_GAMES.includes(info.game)) { fail('That room link isn’t valid.'); return true; }
      location.href = `../${info.game}/index.html?room=${api.code}${MOCK ? '&mock=1' : ''}`; return true;
    }
    const s = await db.get(path('seats')) || {};
    const mySeat = Object.keys(s).find(k => s[k] && s[k].uid === api.uid);

    if (info.host === api.uid) {                        // I'm the host, back after a reload
      if (info.status === 'playing') { await resumeAsHost(); return true; }
      api.isHost = true; api.me = 0; enterRoom(); return true;
    }
    if (mySeat !== undefined) {                          // I already have a seat: rejoin
      api.me = Number(mySeat); enterRoom();
      if (info.status === 'playing') beginAsGuest();
      return true;
    }
    if (info.status === 'playing') { fail('That game has already started. Ask the host to make a new room for the next one.'); return true; }
    lobbyView = 'join'; renderLobby();
    return true;
  };

  api.isPresent = uid => !!present[uid];

  // HOST: send the latest game to everyone. Called after every change (batched).
  let publishTimer = null;
  const lastHands = {};
  api.changed = function () {
    if (!api.active || !api.isHost || !api.started || publishTimer) return;
    publishTimer = setTimeout(() => {
      publishTimer = null;
      const snap = game.snapshot();
      db.set(path('public'), JSON.stringify(snap.public));
      Object.entries(snap.hands).forEach(([uid, hand]) => {
        const json = JSON.stringify(hand);
        if (lastHands[uid] !== json) { lastHands[uid] = json; db.set(path(`hands/${uid}`), json); }
      });
      db.set(path('hostState'), JSON.stringify(snap.full));
    }, 40);
  };

  // GUEST: send a move to the host.
  api.send = action => db.push(path('actions'), { uid: api.uid, a: JSON.stringify(action) });

  return api;
})();
