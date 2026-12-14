# Teahouse Tables

Classic card and board games from Vietnam and China, playable in any browser on a phone or computer.

**Play:** https://ratedlemon.github.io/teahouse-tables/

## Games

| Game | Status |
|---|---|
| Tiến Lên (Vietnamese Thirteen) | Playable vs. Easy and Medium bots |
| Landlord (Đấu Địa Chủ · 斗地主) | Playable vs. Easy and Medium bots |
| Madiao (Mã Điếu · 馬吊) | Coming soon |
| Xiangqi (Cờ Tướng · 象棋) | Coming soon |

## How the files are organized

```
index.html              The Teahouse Tables menu (first page people see)
css/common.css          Colors, buttons and cards shared by every page
js/cards.js             Deck, shuffling and card names, shared by every card game
games/
  thirteen/             Tiến Lên
    index.html          What's on the game screen
    style.css           This game's look
    rules.js            What counts as a play, what beats what
    bots.js             Computer opponents (Easy, Medium)
    game.js             Turns, buttons and drawing the screen
  landlord/             Landlord — same five files as Tiến Lên
```

To add a game: make a new folder in `games/`, then add an entry to the `GAMES` list at the bottom of `index.html`.
