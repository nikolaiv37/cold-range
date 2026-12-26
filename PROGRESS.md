# Progress

## Status: PROMPT 1, PROMPT 2 and PROMPT 3 complete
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

## PROMPT 2: feel (before to after, `scripts/feel.mjs`)
| Measure | Before | After |
|---|---|---|
| Unfair misses at 175 bpm, prone / standing | 5.5% / 4.7% | 0.3% / 0.0% |
| Sight frozen on screen | 1.20 s | 0.00 s |
| Time on the mat without control | 6.43 s | 5.13 s |
| Crash until back at 6 m/s | 10.1 s | 8.2 s |
| Clicks accepted just before ready | 12.5% | 100% |
| Steering reaches 90% | 0.25 s | 0.12 s |
| Rhythm kept with 70 ms timing spread | 82.0% | 88.1% |
| Sight surprise (worse, accepted) | 1.32 | 1.50 radii |

- Also added: replay, photo finish, crash and pass feedback, side and line cameras, sound layers, F4 tuning panel.
- Changed tuning: groups `camera`, `feel`, `sound`; `heartRise` 0.11, `clickBuffer` 0.2, setup and pack times, crash times, steering. Reasons are in the comments of `src/data/tuning.ts`.
- A clean stage after arriving all out is now harder: prone 26% (was about 41%), standing 12.7%. Average winner 343.3 s, best win share 27%. Measured just before the last `heartRise` change; the tests still enforce the limits.

## Realism pass
Asked for by the player: closer to real life in athletes, suits, movement, range and landscape.
- **Athletes** (`render/body.ts`): one skinned body with muscles, face, glasses, gloves and boots; race suits with printed panels, sponsors, seams, folds, bib and thigh numbers; different skin, hair and build per person. A simpler body is used beyond 14 m and for shadows.
- **Movement**: longer sideways push, hips cross to the gliding ski, steady head, elbows on the mat, hands hold the rifle while it is taken off and put back.
- **Landscape** (`render/trees.ts`): spruces from needle branches with snow, pictures of the same tree far away, rock and gullies on the mountains, corduroy snow, wooden walls, light from the sky.
- **Range**: painted steel targets with old hits, globe front sight with ring. **Crowd**: detailed people nearby.
- **Budget**: things behind the camera are skipped. Climb: 530k triangles and 150 draw calls on Medium, 601k and 164 on High, 430k and 129 on Low. Draw calls went up from under 90; the limit is 250. `scripts/cost.mjs` lists what costs most.

## PROMPT 3: visual leap
- **Light and weather** (`render/look.ts`, `lamps.ts`): morning, sunset, cloudy, storm, floodlit night. Chosen before a race; changes the picture only, never speed or wind.
- **Crowd** (`render/crowd.ts`): packed stands on the climb and hairpin, three levels of detail, stadium wave, cowbells, about one national flag for every eight people.
- **Life** (`render/life.ts`): officials, coaches with scopes, camera operators, drone, ravens, chimney smoke.
- **TV graphics** (`ui/hud.ts`, `ui/board.ts`), laid out like the reference picture the player sent, with our own names and one accent colour: chips on top, course map, pulse and speed strip, live standings at the last split (three leaders and the places around you), list of shooters with five targets each. Text updates four times a second.
- The picture is shifted up a little during a race (`camera.lift`) so the standings never cover the skis.
- **Imported characters** (`render/models.ts`, instructions in `public/models/README.md`): optional GLB or FBX with Mixamo bone names. Poses are retargeted from the rest pose, clips blend into hips, back and head, two-bone correction puts feet in the bindings and hands on the grips, up to 6 at once. Missing or broken files fall back to the built-in athletes. Tested only with a character generated by `scripts/make-test-model.mjs`, **not with a real Mixamo download**, which needs the player's own login.

### Art review: 12 fixed shots, three rounds (`node scripts/shots.mjs review`)
1. Standings covered the skis; black wedges looked like holes in the snow; clouds too grey; two range shots caught the change to the sight; empty boxes in the standings. All fixed.
2. Spectators looked like pegs; no flags; distant trees beige in the sun; crowd colours too uniform. New bodies with shoulders, legs, scarves and sunglasses, two-tone jackets, flags, less snow on the needles.
3. Hole visible at the top of the shoulder in close-up; foam blocks sunk in the snow bank. Fixed. Still weaker than the rest: faces close up, and hillside trees facing the sun remain pale.

## Known limits
- The look is realistic in detail but not photographic: all models are generated by code, without scans or motion capture.
- Frame rate on an Apple M2 at 1440x900, automated Chrome, measured alone (`scripts/fps.mjs`): Medium is about 17 ms (59 fps) at full resolution, also at night and in the storm. High does not hold 60: 18.5 to 19.3 ms, slowest 5% 25 to 30 ms, with resolution cut to 0.60. Medium is the recommended setting. A fanless MacBook Air during a long session is not measured.
- Heaviest point, the climb: 630k triangles and 172 draw calls on Medium, 683k and 189 on High. Limits are 700k and 250.
- Not tested in Safari. Sound was checked for signal, not by ear.
- Difficulty was judged with automated players, not humans.
- The photo finish picture has not been looked at.

## Next
PROMPT 4: rivals with character.
