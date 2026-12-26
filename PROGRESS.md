# Progress

## Status: PROMPT 1 complete
One sprint race: 3 laps, prone and standing, penalty loops, 29 rivals, tutorial, results, restart.

Run `npm install && npm run dev`. Tests: `npm test` (unit and balance), `npm run e2e` (browser, uses installed Chrome),
`node scripts/shots.mjs [scene]` (screenshots into `shots/`, needs `npx vite --port 5199`).

## Decisions
- **Bolt cycles by itself** after each shot (1 s). A separate bolt key added work, not tension.
- **Hold effort-down to snowplough.** The spec had no brake, and the hairpin needs one.
- **Shooters stand beside the stadium straight**, 16 lanes, so rivals on the track stay visible.
- **Starts are 10 s apart**, player has bib 14: rivals to chase and to fear. The race before your start is simulated, not faked.
- **Position is measured at 6 split points per lap**, like a broadcast of an interval start.
- **Rivals read the sight imperfectly** (`ai.eye`), more so with a high pulse. Same sway, bullets and physics as the player. The player always has attributes of 75.
- **Rivals have a day form** of about 1% power. The player does not.
- A thin ring on the black disc shows the smaller prone hit area.
- Three.js no longer ships the ambient occlusion pass we wanted, so `render/ao.ts` is our own (High only).

## Tuning changed from the spec
- Hill raised to about 15 m and tuck drag area set to 0.23 m², so the hairpin is dangerous only if you stay tucked too long.
- Skating power by effort: 125 / 280 / 345 / 435 W. Cruise is the 280 W from the spec.

## Balance (200 equal-attribute races, 60 pacing races)
- Smart pacing about 368 s, always Push slower, always Attack about 425 s.
- Crawling to the range cuts misses but loses about four places on average.
- Best personality wins 26.5% (limit 35%). Average winner 347 s, about 5:47.
- Shared shooting code, calm against all-out pulse: prone 98% to 83%, standing 96% to 69% (measured before the last small AI change; the tests still enforce the gap).

## Known limits
- Real frame rate on a Mac is not measured. F3 shows it. Budget: under 90 draw calls, about 700k triangles on Medium, more on High.
- Not tested in Safari.
- Sound was checked for signal, not by ear.
- Difficulty was judged with automated players, not humans.
- Spectators and tower are simple shapes. Faces and suits are planned for PROMPT 3.

## Next
Player feedback, then PROMPT 2 (feel).
