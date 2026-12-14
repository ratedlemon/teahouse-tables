# Teahouse Tables

Classic card and board games from Vietnam and China, playable in any browser on a phone or computer.

**Play:** https://ratedlemon.github.io/teahouse-tables/

## Games

| Game | Status |
|---|---|
| Tiến Lên (Vietnamese Thirteen) | Bots (Easy, Medium) or online with up to 3 friends |
| Landlord (Đấu Địa Chủ · 斗地主) | Bots (Easy, Medium) or online with up to 2 friends |
| Madiao (Mã Điếu · 馬吊) | Coming soon |
| Xiangqi (Cờ Tướng · 象棋) | Bots (Easy, Medium) or online with a friend |

## How the files are organized

```
index.html              The Teahouse Tables menu (first page people see)
css/common.css          Colors, buttons, cards and the lobby, shared by every page
js/cards.js             Deck, shuffling and card names, shared by every card game
js/online.js            Play with friends: rooms, invite links, sending moves
js/firebase-config.js   Your Firebase project settings (paste them here)
database.rules.json     Security rules to paste into Firebase
games/
  thirteen/             Tiến Lên
    index.html          What's on the game screen
    style.css           This game's look
    rules.js            What counts as a play, what beats what
    bots.js             Computer opponents (Easy, Medium)
    game.js             Turns, buttons and drawing the screen
  landlord/             Landlord — same five files as Tiến Lên
  xiangqi/              Xiangqi (Chinese chess) — same five files, with a board instead of cards
```

To add a game: make a new folder in `games/`, then add an entry to the `GAMES` list at the bottom of `index.html`.

## Online play

"Play with friends" uses [Firebase](https://firebase.google.com) (free Spark plan):
Realtime Database to pass moves between phones, and Anonymous sign-in so each
browser gets a private ID without making an account.

- The host's phone runs the game (dealing, bots, checking moves). Guests send moves.
- Each player can only read their own cards — enforced by `database.rules.json`.
- If a friend loses connection, a bot covers their seat until they're back.
- If the host reloads, the game picks up where it was.

**Practice mode:** add `&mock=1` to a "Play with friends" link (for example
`games/thirteen/index.html?online=1&mock=1`) to play between tabs in one browser
without Firebase. Handy for testing changes.
