# The keeper's movement, measured

This record measures what the keeper plays in each state a player meets, on 5b9be92a5a, 2026-11-14. It sets each state beside Arc Raiders, the bar game, and gives the causes the plan on [the keeper's motion page](../mechanics/keeper-motion.md) builds on. Every number was measured on the shipping keeper unless a line says otherwise.

## How it was measured

- **The states.** The recipe (`scripts/keeper-audit/run.ts`) opens the forest edge's noon stand with the keeper and the game's own revolver and rifle. It holds each state's keys and samples the engine's own reads on every frame the page draws: the base layer's clips with their weights and times, the slots over them, the speed, the ankles and the newest sound. Run it with `node scripts/gpu.mjs run --slots 2 -- pnpm --dir games/last-light keeper-audit` from the repository's root.
- **The rates.** A clip's playback rate is its time's change between two frames over the frame's length, as the readings (`scripts/keeper-audit/readings.ts`) compute it.
- **The slide.** `spawnite play feet` reads the feet's slide while planted. The page drew 10 to 13 frames a second under the machine's load, so the slide is also given by construction: the body's speed less the clip's true speed times its rate.
- **The clips' own speeds.** Every clip of Quaternius's Universal Animation Library 1 (UAL1), and UAL2's walks, went onto the keeper through `packages/assets/scripts/retarget-clips.py`. Each was read three ways: the authored root motion in `UAL1_RM.glb`, forward kinematics of the in-place `UAL1.glb`, and the engine's planted-foot read.

## What each state plays

| State                  | Keys               | Speed, m/s       | Clips the legs play, weight and rate                     | Foot slide, by construction                |
| ---------------------- | ------------------ | ---------------- | -------------------------------------------------------- | ------------------------------------------ |
| Idle, revolver lowered | none               | 0                | his own `keeper-idle`, 1.0                               | none                                       |
| Jog                    | W                  | 5.00             | `jog` (UAL1 `Jog_Fwd_Loop`), 1.0 at 0.92                 | 0.27 m/s, 13 cm a step                     |
| Sprint                 | Shift and W        | 8.00             | `run` (`Sprint_Loop`), 1.0 at 1.04                       | 0.5 to 1.2 m/s, 16 to 38 cm a step         |
| Aimed walk             | right button and W | 2.75             | `jog` 0.54 at 0.80 and `walk` 0.42 at 1.15               | a blend of two paces that both miss        |
| Side step              | A or D             | 3.50             | `jogLeft` or `jogRight`, 1.0 at 1.25, the clamp's top    | 0.8 to 1.2 m/s, 30 to 43 cm a step         |
| Backpedal              | S                  | 3.00             | `jogBack`, 1.0 at 0.82                                   | 0.2 to 0.8 m/s, 10 to 43 cm a step         |
| Forward diagonal       | W and A            | 5.00             | `jogForwardLeft`, 1.0 at 0.91                            | 0.5 m/s                                    |
| Aimed side step        | right button and A | 1.92             | `jogLeft`, 1.0 at 0.96                                   | 1.4 m/s by root motion, 67 cm a step       |
| Aimed backpedal        | right button and S | 1.65             | `jogBack` 0.60 at 0.75, idle 0.40                        | 0.9 m/s on the jog's share                 |
| Start                  | W from a stand     | 0 to 5           | `jog` from the first frame; the idle gone in under 0.1 s | none                                       |
| Stop                   | W let go           | 5 to 0 in 0.08 s | `jog` held still, fading to the idle over 0.8 s          | the feet glide 0.8 s with the body stopped |

The measured slide agrees with the root-motion column. The side steps slide most: the planted feet move 1 to 2 m/s over the ground on A and D.

## The clips' own speeds

The following table lists the keeper's gait speeds in metres per second:

| Clip                              | Root motion | Engine read | Steps a minute | Metres a step |
| --------------------------------- | ----------- | ----------- | -------------- | ------------- |
| `Walk_Loop`                       | 1.04        | 0.90        | 90             | 0.65          |
| `Jog_Fwd_Loop`                    | 5.73        | 5.45        | 129            | 2.5           |
| `Sprint_Loop`                     | 8.83        | 8.18        | 180            | 2.8           |
| `Jog_Left_Loop`, `Jog_Right_Loop` | 3.44        | 1.86, 1.69  | 129            | 1.6           |
| `Jog_Bwd_Loop`                    | 3.44        | 4.58        | 129            | 1.6           |

The forward jog is a long-stride run, about 2.5 m a step at 129 steps a minute. A human jog at that pace takes about 1.1 m a step at 160 to 175 a minute, an estimate. Three methods agree on the forward gaits within about 15%. On the side and back gaits the engine's read is wrong by up to 1.8 times in the stride-speed measurements.

Neither UAL1 nor UAL2 holds a walk faster than 1.05 m/s or a forward gait between 1.05 and 4.3 m/s. UAL1's unused clips are the look-around, tired, torch and talking idles, `Sprint_Enter` and `Sprint_Exit`, the jog's two leans, and the pistol set: an idle, three aims, a shot and a reload. UAL2 adds a lantern idle.

## The look with the mouse

The pose trace reads the hips, chest and head yaw against the body's root, which turns with the camera at once. On a 90° flick:

- The head holds its place against the root, so it turns with the camera at once.
- The chest lags the camera by up to 45°.
- The hips lag it by up to 83°, held by the planted feet, and catch up through a turn on the spot 0.7 to 1.7 s later.
- On a slow pan of 90° in 1.5 s, the hips lag by up to about 60° before a turn steps them round.
- Aimed, the aim offset holds the chest on the aim, and the hips step at about 40° behind.

The idle stands the keeper turned 24° to his right in the clip itself, so even at rest the head sits 24° off his hips.

## The camera and the aim

| Case              | Lens, vertical and horizontal | Eye behind the feet, and above them | Head       | Right hand | Muzzle     | Crosshair  |
| ----------------- | ----------------------------- | ----------------------------------- | ---------- | ---------- | ---------- | ---------- |
| Lowered, revolver | 58.7°, 90°                    | 2.08 m, 1.63 m                      | 0.39, 0.56 | 0.48, 0.77 | 0.52, 0.83 | 0.50, 0.50 |
| Aimed, revolver   | 37.3°, 62°                    | 1.04 m, 1.58 m                      | 0.03, 0.64 | 0.40, 0.59 | 0.40, 0.47 | 0.50, 0.50 |
| Aimed, rifle      | 37.3°, 62°                    | 1.04 m, 1.58 m                      | 0.07, 0.63 | 0.26, 0.70 | 0.34, 0.52 | 0.50, 0.50 |

Screen places are shares of the width and the height from the top left, at a 16:9 page. The head point is the head bone, at the base of the skull. Aimed, the keeper's head and shoulder fill the left two fifths of the frame. The revolver's muzzle sits 0.10 of the width left of the crosshair and 0.03 above it, at the end of a straight arm. The frame measurement of Arc Raiders' Anvil pistol, mirrored to the right shoulder, put the head's centre at 0.22, 0.40 and the muzzle at 0.40, 0.52.

## The footsteps

The engine's footsteps fire when an ankle comes back within 2 cm of the lowest it stood, as `useFootsteps` reads it. The recipe reads the same touch, but at these frame rates its lag to each sound is not a sound measure. How long after the heel's strike that touch comes is not measured here: the page drew 10 to 13 frames a second, too few to place a strike. The jog at rate 0.92 takes about 119 steps a minute. The keeper's idle and footsteps check measures the strike against the sound.

## Arc Raiders

The reference frames come from the four Arc Raiders videos in the reference library's `locomotion` folder. The library holds the frames and the sheets, which never enter the tree. The speeds measured by the community are a jog of 3.65 m/s, a sprint of 6.32 and a toggled walk of 1.99.

The sheets set Arc Raiders' frames in the top row and ours below, one sheet a state, in the reference library outside the tree: `references/last-light/locomotion/14802-stop.jpg`, `14802-start.jpg`, `14802-idle.jpg` and `14802-aim-pistol.jpg`. On the stop, Arc Raiders' runner plants and turns within the second while the keeper's legs glide to rest with his body already still.
