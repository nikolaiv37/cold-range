# COLD RANGE: biathlon game, full build prompts

"Cold Range" is a working title. Change it whenever you like.

**How to use this file**

1. Make an empty folder, put this file in it, and open Claude Code there.
2. Type: `Read BIATHLON_PROMPTS.md. Follow the RULES and the GAME SPEC, then execute PROMPT 1.`
3. Play the result. Send feedback with the FEEDBACK prompt until it feels good.
4. Start a fresh session for each next prompt: `Read BIATHLON_PROMPTS.md and PROGRESS.md, then execute PROMPT 2.`
5. After PROMPT 9, repeat the ENDLESS LOOP prompt as often as you want.

---

# RULES (apply to every prompt)

You are the lead developer, game designer and technical artist of this game.

**Working style**
- Work autonomously. Do not stop to ask about details; choose the option that makes the game more fun, and log it in `PROGRESS.md`.
- Finish what you start. No TODOs, dead buttons, placeholder screens or "coming soon".
- Build in small milestones. After each one: type-check, run tests, look at the game, commit to git.
- If something fails three times, step back, write down the cause, and choose a simpler design.
- Update `PROGRESS.md` before finishing: what works, known problems, tuning values changed, what comes next.

**Technology**
- TypeScript (strict), Vite, Three.js with WebGLRenderer, Vitest, Playwright. HTML/CSS for menus and HUD.
- Runs in Chrome and Safari on a MacBook Air. No backend. Saves go in IndexedDB, with a version number and migrations.
- Ask before adding any paid service. Only use assets with a licence that allows commercial use, and record each one in `CREDITS.md`.
- The game must always work with procedural assets only. External models are optional upgrades, never requirements.

**Architecture**
- `src/sim`: pure game logic. No Three.js, no DOM. Fixed 60 Hz step and seeded random numbers, so the same seed and inputs always give the same race.
- `src/render`: reads simulation state and draws it, interpolating between steps. Never changes game rules.
- `src/input`, `src/audio`, `src/ui`, `src/career`, `src/data`: separate modules.
- All tuning numbers live in `src/data/tuning.ts`, with a comment on each. No magic numbers elsewhere.
- Player and AI athletes use the same physics, stamina and shooting code. The AI never cheats and never rubber-bands.

**Performance budget**
- Target 60 fps at 1440x900 on a MacBook Air. Under 250 draw calls and 700k visible triangles.
- Use InstancedMesh for trees and spectators, pooled particles, and no object allocation in the frame loop.
- Quality presets Low, Medium, High. Drop render resolution automatically when the frame rate falls.

**Checking your work**
- Expose `window.__game` in development builds: start a race, set the seed, skip to any lap or shooting stage, set pulse, simulate at high speed, read state.
- Use Playwright to play through the real flow, take screenshots, and actually look at them. Fix what looks wrong, then look again.
- A headless browser cannot measure real frame rate. Show an in-game performance overlay (F3) and ask me to report the numbers from my Mac.
- Never claim something works unless you ran it. List anything you could not verify.

**Legal**
- Invented athletes, sponsors, events and venues only. Real country names and flags are fine. No real federation, broadcaster or brand names or logos.

---

# GAME SPEC

## The one idea everything serves
**Ski fast and your pulse rises. High pulse makes your aim shake. Every second of every race is a decision about how much to risk.**
If a feature does not make that decision more interesting, it has low priority.

## Feel
Tense, cold, fast, broadcast-quality. Easy to understand in one minute, hard to master in twenty hours.

## Skiing
- Forward motion uses real forces, tuned for fun:
  `acceleration = (propulsion - gravity on slope - snow friction - air drag) / mass`, where `propulsion = min(maxForce, power * technique / speed)`.
- Starting values: mass 78 kg, sustainable power 280 W, snow friction 0.03, drag area 0.5 m². This gives roughly 6.5 to 7 m/s on flat snow.
- Four effort levels: Recover, Cruise, Push, Attack. Each sets power, stamina drain and target pulse.
- Timed pushes: pressing on the rhythm improves efficiency by up to 6%. Missing the rhythm loses the bonus but never stops the skier. Offer an auto-rhythm assist.
- Technique follows slope and speed automatically: offset on steep climbs, one-skate on flats, two-skate at speed, tuck on descents.
- Steering picks a line. Tight inside lines are shorter. Entering a downhill corner too fast makes the skier drift wide, then crash.
- Drafting: 0.5 to 3 m behind another skier cuts air drag by up to 25%.
- Two energy stores: long-term stamina for the race, and a short sprint reserve that refills when easing off.
- Emptying stamina causes a clear, painful collapse in speed.

## Pulse
- Range 60 to 195. It moves smoothly toward a target set by effort, slope and fatigue: rising in about 12 s, falling in about 20 s.
- The player must see, hear and feel it: heartbeat audio, breathing, HUD, weapon sway.

## Shooting
- Five targets at 50 m. Prone hit area 45 mm wide, standing 115 mm.
- Switch to a diopter sight view. Sway combines slow drift, breathing and heartbeat kicks. Pulse, standing position, fatigue and wind all increase it.
- Hold breath: steadier for about 3 s, then worse than before.
- Wind: direction and strength shown by range flags. It moves the bullet, can change during the stage, and can be corrected with sight clicks.
- Five shots, manual bolt between them. A steady rhythm gives a small stability bonus. Waiting too long tires the arms.
- Every hit or miss needs a strong result: crack, recoil, target plate flipping, crowd reaction.
- A good player with a calm pulse should hit 90% or more prone. An all-out arrival should make 5 out of 5 rare but possible.

## Races
Compressed so a sprint lasts 5 to 6 minutes. Lap about 750 m, penalty loop about 75 m.

| Race | Laps | Shooting | Start | Miss costs |
|---|---|---|---|---|
| Sprint | 3 | Prone, standing | Interval | Penalty loop |
| Pursuit | 5 | P, P, S, S | Gaps from the sprint | Penalty loop |
| Individual | 5 | P, S, P, S | Interval | Fixed time penalty |
| Mass start | 5 | P, P, S, S | Together | Penalty loop |
| Relay | 4 athletes, 3 laps each | P, S per athlete | Together | 3 spare rounds, then loop |

## AI athletes
- Attributes 0 to 100: climbing, flat speed, descending, endurance, sprint, prone, standing, shooting speed, recovery, composure.
- Personalities change decisions: front-runner, patient, finisher, gambler, metronome.
- They pace by terrain, draft, overtake, ease off before the range, slow down in strong wind, and make human mistakes under pressure.

## Controls
| Action | Keyboard and trackpad |
|---|---|
| Effort up / down | W / S |
| Steer | A / D |
| Rhythm push | Space |
| Tuck | Shift |
| Aim | Pointer, arrow keys as alternative |
| Shoot | Click or Enter |
| Hold breath | Space, while shooting |
| Wind clicks | Q / E |
| Camera / Pause | C / Esc |

All keys can be rebound. Gamepad support comes in PROMPT 7.

## Look
- Stylized realism: clean shapes, believable proportions, excellent light. Never flat grey boxes.
- Low winter sun, long blue shadows, warm highlights, soft fog, sparkling snow, visible breath, ski spray, tracks left in the snow.
- Tone mapping, restrained bloom, ambient occlusion on High, subtle colour grading per venue.
- HUD like a premium sports broadcast: one accent colour, crisp numbers, no clutter. Dark and light menus.

---

# PROMPT 1: THE BIG JUMP

Build the first complete, playable version of the game described above. The result is one finished sprint race with a real beginning, middle and end, in a world that already looks good. This is not a tech demo.

Work through these milestones in order, and commit after each:

1. **Foundation.** Project setup, fixed-step simulation, seeded random numbers, input layer, `window.__game`, F3 overlay, tests.
2. **Skiing.** One hand-designed 750 m course defined by splines, with a start straight, a long climb, a fast descent with a risky corner, a flat drafting section and the stadium. Full force model, effort levels, rhythm, stamina, pulse, steering, crashes.
3. **Shooting.** Prone and standing, sway from pulse, breath, wind, bolt, targets, recoil. Smooth camera transition from skiing to the sight and back.
4. **Race.** Interval start, 3 laps, 2 shooting stages, penalty loop, split times, finish, full results table.
5. **Rivals.** 29 AI athletes with attributes and personalities, visible on course, with no overlapping bodies. Three difficulty levels.
6. **World.** Snowy terrain, dense instanced forest, mountains, stadium, range, banners, spectators, falling snow, sun and shadows, snow spray, ski tracks.
7. **Athletes.** Procedural articulated skiers with skis, poles and rifle. Animate skating, climbing, tucking, prone, standing, crashing and celebrating through blended joint poses. Skis and poles must visibly touch the snow.
8. **Presentation.** Main menu, race setup, 60-second interactive tutorial, HUD (position, gap, pulse, stamina, effort, mini-map, shooting result), pause, settings, restart.
9. **Sound.** Generated with Web Audio: skis on snow, poles, wind, breathing, heartbeat, rifle, target hit, crowd that reacts.
10. **Polish pass.** Play three full races through automation, study screenshots of every phase, and fix the ten weakest things.

**Balance tests.** Simulate 200 races without graphics and prove that:
- Attacking all the time loses to smart pacing for athletes with equal attributes.
- Arriving calmer clearly improves shooting, but slowing down too much still costs places.
- No personality wins more than 35% of races when attributes are equal.
- Finishing times look believable, with close gaps.

**Done when** I can run `npm install && npm run dev`, learn the controls in the tutorial, race 29 rivals to the finish, see results, and immediately want to restart.

Finish with: how to run it, controls, what you verified, what you could not verify, and the three things you want me to judge by playing.

---

# PROMPT 2: MAKE IT FEEL INCREDIBLE

Add no new features. Make the existing 6 minutes feel superb.

- **Skiing:** speed must be felt through camera height, field of view, wind, spray and sound. Climbs should feel heavy and descents dangerous.
- **Shooting:** tune sway until misses feel like the player's own fault. Add tension: sound narrows, heartbeat rises, the crowd holds its breath on the fifth shot.
- **Input:** response within one frame. Forgiving timing windows. Remove every moment where control feels lost.
- **Cameras:** chase, close, helicopter and side tracking, plus a finish camera and a short instant replay.
- **Reactions:** clean shooting, a miss, an overtake, a crash and a photo finish must each feel distinct in picture and sound.
- Add a developer tuning panel with live sliders and a button that exports values to `tuning.ts`.

Compare before and after for each change, and keep only those that improve the game.

---

# PROMPT 3: VISUAL LEAP

Raise the image to the level of a premium indie game.

- Snow shader: sparkle, soft subsurface blue, groomed corduroy texture, wind-blown surface, deformation from skis.
- Lighting presets: clear morning, golden hour, overcast, snowstorm, floodlit night.
- Better athletes: improved proportions, race suits with folds, bibs, national colours, faces, goggles, varied body types.
- Optional pipeline for rigged GLB characters and Mixamo clips: loading, retargeting, blending, foot contact correction, and automatic fallback to procedural athletes. Write simple instructions for which files I should download and where to put them.
- Crowd with waves, flags and cowbells. Living details: officials, coaches with scopes, drones, birds, chimney smoke.
- Level of detail for everything, then profile and stay inside the performance budget.

Produce a screenshot set of 12 fixed shots. Critique each like a strict art director, improve, and repeat three times.

Last step, added by the player: make the game look as close as possible to the reference picture and to real life. A much bigger, livelier crowd, live standings, television-style graphics and more detail everywhere.

---

# PROMPT 4: RIVALS WITH CHARACTER

- Create 60 invented athletes from 18 countries, with attributes, personalities, ages, histories and rivalries.
- Pack behaviour: drafting trains, attacks on climbs, blocking lines fairly, sprint finishes.
- Pressure: composure matters on the final standing stage, and leaders can crack.
- Range tactics: visible lanes, rivals shooting beside you, reactions to your hits.
- Difficulty changes decision quality and attributes, never the rules.
- Dynamic text commentary generated from race events, with enough variety to avoid repeats within a race. Optional browser speech, off by default.
- Extend the simulations to 1,000 races and report the balance.

---

# PROMPT 5: ALL RACES AND VENUES

- Add pursuit, individual, mass start and relay from the spec, with correct starts, penalties and results.
- Build 6 invented venues with different identities: alpine classic, dark northern forest, windy coast, high-altitude plateau, city night race, and a Bulgarian mountain venue inspired by the Rila landscape.
- Each has its own course profile, signature corner, light, crowd, and wind behaviour.
- Weather affects friction, visibility, wind and pacing. Add wax choice with a clear forecast: a meaningful decision, never a trap.
- Add quick race, custom race, time trial with ghost, and shooting challenge.

---

# PROMPT 6: CAREER MODE

Build a career worth playing for ten seasons.

- **Start:** create an athlete (name, country, look, style). Begin at 18 on the junior circuit with modest attributes.
- **Season:** 10 race weeks plus a championship. Overall and discipline standings, leader bibs, promotion through three levels.
- **Between races:** choose training, rest, travel and media. Training improves attributes but builds fatigue. Too much brings poor form, so timing peak form for the championship is the core strategy.
- **Growth:** potential, ageing, form curves, and skill perks that change play style instead of only adding numbers.
- **Team:** coach, wax technician, physio and shooting coach, each with a personality and an effect.
- **Money and equipment:** sponsors with goals, prize money, skis for different snow, rifle stocks. No pay-to-win and no real-money purchases.
- **Stories:** rivals who remember you, interviews with consequences, slumps, breakthroughs, national team selection, retirement and a hall of fame.
- **World simulation:** rivals develop, retire and are replaced by new talents each year.
- Multiple save slots, autosave, export and import, safe migrations.

Simulate 100 careers of 10 seasons. Fix runaway leaders, impossible starts, useless upgrades and broken economies.

---

# PROMPT 7: COMPLETE PRODUCT

- Gamepad support with vibration, full rebinding, and gamepad navigation in every menu.
- English and Bulgarian, with proper Bulgarian text and no overflow.
- Accessibility: colour-blind safe targets, text size, reduced motion, sway assist, auto rhythm, one-hand controls.
- Achievements, statistics, records, daily challenge from a date seed.
- Photo mode and replay viewer with free camera, speed control and timeline.
- Loading screen, error recovery, offline support, and first-run graphics detection.
- Test every screen at 1280x720, 1440x900 and 2560x1440.

---

# PROMPT 8: MULTIPLAYER

- First, local: split-screen for two, and hot-seat relay for up to four.
- Then asynchronous: export a ghost as a short file or code that a friend can race.
- Then write a plan for live online racing, covering costs, hosting, cheating and latency. Do not build it until I approve the plan.

---

# PROMPT 9: RELEASE

- Package as a Mac app and a web version. Compare Tauri and Electron briefly, then pick one.
- Full test pass: play every mode, complete one simulated career, and hunt for memory leaks over a 60-minute session.
- Create the icon, store screenshots, a 30-second trailer shot list, a description in English and Bulgarian, and release notes.
- List what I must do by hand, such as developer accounts, signing and store fees.

---

# ENDLESS LOOP (repeat as often as you like)

Read `BIATHLON_PROMPTS.md` and `PROGRESS.md`. Run and play the current game before changing anything.

1. Judge it as three people: a demanding player, a strict art director, and a performance engineer. Score fun, controls, graphics, sound, AI, clarity and stability from 1 to 10, with evidence.
2. Compare it with the best sports games you know. Name the five biggest gaps.
3. Choose the **one** improvement with the biggest effect on the player. Not the easiest one.
4. Build it completely, test it, look at it, and polish it.
5. Remove or simplify one thing that makes the game worse.
6. Score again. If the chosen area did not clearly improve, revise it or revert.
7. Commit, update `PROGRESS.md`, and tell me what to play for two minutes to feel the difference.

---

# FEEDBACK (after you play)

I played the game. Fix the causes, not only the symptoms, and do not break what I liked.

- What I liked:
- What felt bad, and when it happened:
- What confused me:
- What looked ugly (screenshot attached):
- Frame rate from F3:
- I want it to feel more like:

Reproduce each problem first. Then fix, test, and show me before and after.

---

# RESCUE (when something breaks)

Stop adding features. The problem is: [describe it].
Reproduce it, find the exact cause, and explain it in two sentences. Check which commit introduced it. Make the smallest correct fix, add a test that would have caught it, then play one full race to confirm nothing else broke.
