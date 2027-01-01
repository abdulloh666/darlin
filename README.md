# Darlin'
Review your chess games with Stockfish 19, in the browser. There is no server and no account: games are saved on your own device.

- Paste a PGN to get accuracy, move labels and explanations
- Practise your own mistakes as puzzles
- Play against Stockfish
- Read a position from a screenshot
- Load a finished game from a Chess.com link (this asks Chess.com's public API for that player's games; nothing else leaves your device)

## Put it online
In this repository open **Settings, Pages**, choose **Deploy from a branch**, then **main** and **/ (root)**, and save.

## Run it on your computer
`python3 -m http.server 8000`, then open http://localhost:8000. There is no build step.

## Files
`engine.js` runs Stockfish, `review.js` scores moves, `coach.js` writes the explanations, `scan.js` reads screenshots, `board.js` is the board, `store.js` saves games, `app.js` is the interface, `sw.js` makes it work offline.

## Licences
GPLv3, see `LICENSE`.
- Stockfish 19: GPLv3, source at https://github.com/nmrugg/stockfish.js
- `data/pieces.json`: 28x28 comparison data for recognising pieces in screenshots, partly from the Cburnett and Merida sets in lichess-org/lila (GPLv2+)
- chess.js: BSD-2-Clause, see `LICENSE-chess.js.txt`
- Opening names: lichess-org/chess-openings, CC0
- Figtree font: OFL, see `font/LICENSE.txt`
- The board pieces, icon and sounds were made for this app
