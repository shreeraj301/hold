# Hold

A tabletop tower defense game with six fields and twelve waves.

[Play Hold](https://hold-six.vercel.app) · [Download the standalone edition](https://github.com/shreeraj301/hold/raw/main/standalone/Hold-Edition.html)

## Run

```bash
npm ci
npm start
```

Open http://localhost:8080. Use `npm run lint`, `npm run typecheck`, `npm test` and `npm run build` for the repository checks.

## Phase 2

- Choose a field with its diagram, arrow keys or a swipe on the tabletop. Select a preview instrument to open its guide.
- Continue a saved field from the last preparation window. Leaving during combat restarts that wave. Each field has its own best score, best wave and perfect clear.
- Practice any wave with adjustable lives and gold. Retry restores the positions from the last send. Use Reset setup to start with an empty field.
- Daily rotates at midnight UTC. Everyone gets the same board, gold and lives. Scores are local. Replacing an unfinished first attempt records zero. Share opens a PNG of the run.
- Progress is stored in the current browser on the current origin. Ribbon reads hold-save-v2 without changing it. The original theme and settings keys still work.

After npm ci, run node scripts/edition.mjs to rebuild the self-contained game in standalone/Hold-Edition.html. Run node --experimental-strip-types --test scripts/game.test.mjs on Node 22.18 or newer to check routes, challenges and saved data.

## Play

- Choose **Play** to bring the tabletop into plan view. Open the field guide for instrument and enemy demonstrations.
- Select an instrument and point at a free cell. The highlighted parts of the route show exactly where it can reach. Tap or drag on a touchscreen and confirm to place.
- Select a placed instrument to compare upgrades, choose a target priority or sell it. Drift slows everything in its radius.
- Send each wave early for 15 extra gold. Survive all twelve to win.
- Pause to restart, end a run or adjust settings. Leaving the tab pauses the field.
- Review your final field, stops, lives lost, instrument performance and score after a run.

## Keyboard

| Key | Action |
| --- | --- |
| 1–4 | Choose an instrument |
| Arrow keys | Move the grid cursor |
| Enter | Place or inspect |
| Space | Play, send a wave or pause |
| P / F | Pause or resume / change speed |
| Esc | Cancel or go back |
| Delete | Review a sale |
| ? | Field guide |

The Paper and Graphite themes, sound options and records are local to the browser. The downloadable HTML includes the fonts and runs without a development server. Browser storage for local files can differ from storage on the live site.
