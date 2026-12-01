# Mapping: retro_game_foundation_osng.yaml to the Standards OSNG

Generated from `mapping.yaml` by `node tests/standards-osng-validate.mjs --write-mapping`; edit `mapping.yaml`, not this file.
In the destination column, "requirement" means binding text, "evidence" means part of the single success evidence, "should consider" means conditional guidance, and "graph" means carried by `standard_ancestor_osn_ids`.

## File header comments

| # | Original requirement | Destination | Note |
|---|---|---|---|
| H1 | Extend by adding a game OSN as a child of the interaction OSN, updating child_osn_ids reciprocally | graph: Snake, Physics, Flappy | Future games cite Standards via standard_ancestor_osn_ids; the standards nodes need no edit when a game is added. |
| H2 | The game must satisfy all three ancestors | requirement: Standards |  |
| H3 | Evidence entries are requirements; no completed attestation is claimed | requirement: Standards |  |

## OSN 1: Core State Engine & Loop (3279ce34)

| # | Original requirement | Destination | Note |
|---|---|---|---|
| C1 | Reusable browser game foundation for Snake, a 2D physics sandbox, or a Flappy Bird style game | requirement: Standards | Game titles removed; genre generalized so future games can cite it. |
| C2 | One self-contained HTML file, inline JS and CSS, no external dependencies, network requests, or build step | requirement: Standards |  |
| C3 | One authoritative state object (lifecycle, time, entities, counters, parameters, input) | requirement: Coding |  |
| C4 | Explicit init, input, update, render, reset functions so a game supplies its own rules | requirement: Coding |  |
| C5 | One requestAnimationFrame loop, fixed 1/60 s steps, accumulator, at most five updates per frame | requirement: Coding |  |
| C6 | Discard excess backlog to avoid unbounded catch-up after stalls | requirement: Coding |  |
| C7 | Grid-based movement may use a configurable tick interval | requirement: Coding |  |
| C8 | Same initial state, seed, and step-assigned inputs reproduce the same state | requirement: Standards, Coding | Principle in Standards; mechanism in Coding. |
| C9 | Pause explicitly and whenever the document becomes hidden | requirement: User Experience, Coding |  |
| C10 | Resume only by user action, clearing stale timing and input state | requirement: User Experience, Coding |  |
| C11 | Reset restores the initial game state while retaining selected parameters | requirement: User Experience |  |
| C12 | Reset creates no additional animation loops or event listeners | requirement: Coding |  |
| C13 | Game-specific movement, collision responses, scoring, victory, and failure belong to the game OSN | requirement: Standards |  |
| C-EV | Evidence: seeded replays at 30/60/120 Hz, five-update cap under stall, pause/hidden no advance, no jump on resume, one loop after ten resets | evidence: Coding |  |

## OSN 2: Canvas & Rendering (9600bc40)

| # | Original requirement | Destination | Note |
|---|---|---|---|
| R1 | Responsive Canvas 2D play surface with adjacent DOM controls in the same file | requirement: Coding |  |
| R2 | Default logical playfield 800 by 600, configurable by the game before initialization | requirement: Coding |  |
| R3 | Preserve aspect ratio; resizing must not alter simulation coordinates or reset the game | requirement: User Experience |  |
| R4 | Backing buffer from displayed size and devicePixelRatio; logical-coordinate transform, reapplied after changes | requirement: Coding, User Experience |  |
| R5 | Share logical playfield bounds with game rules so displayed edges and collision boundaries agree | requirement: Coding, User Experience |  |
| R6 | Clear the complete backing buffer before every redraw, no accumulated transforms, no trails | requirement: Coding, User Experience |  |
| R7 | Reusable drawing operations for circles, rectangles, optional grids, status overlays | requirement: Coding |  |
| R8 | Rendering reads state without mutating the simulation | requirement: Coding |  |
| R9 | Display running, paused, game-over status, readable instructions, labeled controls | requirement: User Experience |  |
| R10 | Persistent control panel beside the canvas on wide screens, below on narrow screens | requirement: User Experience |  |
| R11 | Record observed frame intervals with browser, device, viewport, entity count | requirement: Coding |  |
| R12 | Keep runtime measurements separate from agent generation latency and cost | requirement: Standards |  |
| R-EV | Evidence: browser report at DPR 1 and 2, wide and narrow; sharp, aspect, positions, edges, controls, no trails; measured frame intervals; no invented timing or cost | requirement: Standards; evidence: User Experience, Coding |  |

## OSN 3: User Input & Parameter Controls (f03ee857)

| # | Original requirement | Destination | Note |
|---|---|---|---|
| I1 | Labeled Pause, Resume, and Reset controls | requirement: User Experience |  |
| I2 | Declarative registration of sliders, toggles, buttons, keyboard actions, pointer actions | requirement: Coding |  |
| I3 | Numeric parameters declare initial value, range, step, visible current value; validate and clamp | requirement: Coding, User Experience |  |
| I4 | Slider and toggle changes apply by the next simulation step without reloading or unintended reset | requirement: User Experience, Coding |  |
| I5 | Do not debounce ordinary continuous slider updates | requirement: User Experience |  |
| I6 | Keyboard only while play surface focused; prevent scrolling only for handled keys; form controls keep normal behavior | requirement: Coding, User Experience |  |
| I7 | Distinguish held keys from one-shot presses; clear held keys on blur or pause | requirement: Coding |  |
| I8 | Mouse, pen, and touch through pointer events | requirement: Coding, User Experience |  |
| I9 | Convert client coordinates via bounding rect and scale; reject outside points; pass logical positions | requirement: Coding, User Experience |  |
| I10 | A child game OSN supplies exact rules, initial entities, parameter definitions, action bindings, and game evidence | requirement: Standards |  |
| I11 | Examples (Snake speed and autopilot; sandbox gravity, elasticity, spawn button; Flappy gravity, gap, colors) | requirement: Snake, Physics, Flappy | Removed from the shared layer (game titles); each example lives in its own game node. |
| I12 | The shared foundation must not hard-code any of these games | requirement: Standards |  |
| I13 | Build the selected game with all three ancestor specifications in scope | graph: Snake, Physics, Flappy | Citing Standards brings its cone (Standards, User Experience, Coding) into each game's build. |
| I-EV | Evidence: fixture with slider, toggle, button, key, pointer; next-step updates; limits; one-shot vs held; blur; form controls; pointer at center and corners after resize at DPR 1 and 2; fixture uses common interfaces; fixture evidence kept separate | requirement: Standards; evidence: Coding, User Experience |  |

## OSN 4: Snake with Auto-Pilot (b6af2656)

| # | Original requirement | Destination | Note |
|---|---|---|---|
| S1 | Build on the shared foundation, satisfying all ancestors, registering every control through the shared input layer | requirement: Standards; graph: Snake |  |
| S2 | 20 by 15 grid of 40-unit cells on an 800 by 600 playfield | requirement: Snake |  |
| S3 | Starts with three segments moving right; one cell per tick; speed slider 2 to 240 moves per second | requirement: Snake |  |
| S4 | Arrow keys, WASD, and pointer taps beside the head steer | requirement: Snake; should consider: User Experience |  |
| S5 | Reversal ignored; up to three turns buffered | requirement: Snake; should consider: User Experience |  |
| S6 | Food on a uniformly random free cell from the seeded generator | requirement: Snake; should consider: Coding |  |
| S7 | Eating grows by one and scores one point; best score survives reset | requirement: Snake; should consider: User Experience |  |
| S8 | Wall or body hit ends the game, except moving into the cell the tail vacates on the same tick | requirement: Snake; should consider: Coding |  |
| S9 | Filling every cell wins | requirement: Snake |  |
| S10 | Auto-Pilot toggle re-planning every move along a fixed Hamiltonian cycle with forward shortcuts | requirement: Snake; should consider: User Experience, Coding |  |
| S11 | Out-of-order engagement uses survival-checked moves until back in cycle order | requirement: Snake; should consider: Coding |  |
| S12 | Optional toggles show the planned route and the cycle | requirement: Snake; should consider: Coding |  |
| S13 | Manual input ignored while Auto-Pilot steers | requirement: Snake; should consider: User Experience |  |
| S-EV | Evidence: manual rules; Auto-Pilot fills board from start across seeds; mid-game takeover fills board; seeded replays; browser check of Auto-Pilot at max speed | evidence: Snake, Coding | The replay check is now the shared per-game check in Coding, which also requires different frame rates. |

## OSN 5: 2D Rigid-Body Physics Sandbox (54fbb4fb)

| # | Original requirement | Destination | Note |
|---|---|---|---|
| P1 | Reuse the three foundation modules and the arcade panel and stage unchanged; register every control via the shared input layer | requirement: Standards |  |
| P2 | Rectangular blocks translate and rotate on an 800 by 600 playfield whose edges are static walls | requirement: Physics |  |
| P3 | Displayed edges and collision boundaries agree | requirement: Coding, User Experience |  |
| P4 | Two substeps of SAT box collision, two clipped contacts, warm-started sequential impulses with Coulomb friction, velocity-free overlap correction | requirement: Physics; should consider: Coding |  |
| P5 | Sliders for gravity strength, gravity direction, block elasticity, wall elasticity, friction | requirement: Physics |  |
| P6 | Only new contacts faster than a threshold bounce, so piles come to rest | requirement: Physics; should consider: Coding |  |
| P7 | Spawn 9 blocks button (seeded 3x3 batch, least crowded spot, starts sandbox if idle); N key does the same | requirement: Physics; should consider: User Experience, Coding |  |
| P8 | Click on empty space drops a block, click on a block pokes it; Clear blocks or C removes all | requirement: Physics; should consider: User Experience |  |
| P9 | Block count capped at 180 by removing the oldest | requirement: Physics; should consider: Coding |  |
| P10 | A toggle shows contact points and normals | requirement: Physics; should consider: Coding |  |
| P-EV | Evidence: byte-identical foundation; contacts; Spawn 9 adds nine; piles settle; rebound and separation physics; no energy gain; gravity next step; cap; seeded replays at different frame rates; browser layouts at DPR 1 and 2, button, sliders, keys, pointer, frame intervals with a large pile | evidence: Standards, Physics, Coding, User Experience; should consider: Coding | Generic per-game checks (byte identity, replays, next-step parameters, layouts) moved to the standards nodes once instead of being repeated per game. |

## OSN 6: Flappy Bird with customization matrix (e452723f)

| # | Original requirement | Destination | Note |
|---|---|---|---|
| F1 | Reuse the foundation modules and the arcade panel and stage unchanged; register every control via the shared input layer | requirement: Standards |  |
| F2 | 800 by 600 playfield, ground at 540, bird at fixed x falls under gravity | requirement: Flappy |  |
| F3 | Flap from click, tap, Up, W, Enter; upward speed scaled so one flap lifts about 72 units | requirement: Flappy; should consider: User Experience |  |
| F4 | After starting, the bird hovers until the first flap | requirement: Flappy; should consider: User Experience |  |
| F5 | Pipes 84 wide every 300 units with seeded gap centers; passing scores; best score survives reset | requirement: Flappy; should consider: User Experience |  |
| F6 | Pipe touch makes the bird fall; ground ends the run; top edge only stops the bird | requirement: Flappy |  |
| F7 | Customization matrix (gravity, gap, speed sliders; 4 by 2 grid of eight validated skin swatches) | requirement: Flappy; should consider: Coding, User Experience |  |
| F8 | Settings apply immediately; gravity rescales vertical speed keeping arc height; gap resizes pipes beyond 180 units; skin is cosmetic | requirement: Flappy; should consider: User Experience, Coding |  |
| F9 | Gap shifts limited to what the bird can reach; pipes ahead re-limited when sliders change | requirement: Flappy; should consider: Coding |  |
| F-EV | Evidence: byte-identical foundation; validated matrix; constant flap height; gravity next step; pipes, scoring, crashes; automated player over 27 combinations and 120 pipes under changing settings; skin leaves simulation identical; seeded replays at different frame rates; browser layouts, flapping, sliders, swatches, game over, frame intervals | evidence: Standards, Flappy, Coding, User Experience; should consider: Coding |  |
