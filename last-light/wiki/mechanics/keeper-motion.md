# The keeper's motion: the plan to 8 of 10

This page is a draft plan, for the maintainer's yes or no slice by slice. It takes the keeper's movement and gun hold from where [the audit's record](../records/14802-keeper-audit.md) measured them to the bar Arc Raiders sets. Each slice names the fault a player feels, its cause, the smallest change that fixes it, what it costs and what it touches. The slices run in the order a player feels them, and each one is its own issue once the maintainer says yes.

## The speeds come first

Every gait's clip depends on the speed it plays at, so the speeds are locked before any clip is chosen. The speeds were set against Arc Raiders and the shooters' range, with every library clip's speed and the rate it would play at. Two sets stand:

- **A, grounded, near Arc Raiders:** walk 2.0, jog 3.5, sprint 6.0, side 2.45, back 2.1, crouch 1.4, aimed 1.93 m/s.
- **B, today's:** jog 5.0, sprint 8.0, side 3.5, back 3.0, crouch 2.0, aimed 2.75 m/s, no walk.

The library's clips fit set B's jog, sprint, side and back, once the side and back are paced by root motion. They fit almost nothing of set A. Set A needs a forward walk near 2.0 m/s and a jog near 3.5 m/s in four to eight directions from another source. The speed lock is the maintainer's: it is a feel call.

The lock sits between them, as [the character's speeds](../model/props.md#the-characters-speeds) list it. A generated take, fitted as [the jog](#the-jog-a-generated-take-fitted) says, carries the jog at 0.99 of its pace, and the library's sprint, fitted to the lock as [the sprint](#the-sprint-the-bought-clip-fitted) says, carries the sprint at 0.99. His side steps, backpedal and aimed walk have clips keyed at their speeds, as [side steps, backpedal and aimed walk](#side-steps-backpedal-and-aimed-walk) says.

## The slices

| #   | Fault                                             | Cause                                                                                                                                                                                                                                    | Smallest change                                                                                                                                                          | Touches                                                                                                                                     |
| --- | ------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | The head turns first and the body follows late    | The root turns with the camera at once. The planted hips lag up to 83° and wait 0.75 s past 45° before a 2 s turn clip steps them round.                                                                                                 | Turn sooner and quicker: a delay near 0.1 s, a threshold near 30°, the turn clip played at about twice its rate. Trial the settings first.                               | Game: `characters({ turnInPlace })` in `src/game.ts`. Engine, if the defaults move: `gameplay/character/turnInPlace.ts`.                    |
| 2   | The walk reads as a jog, and moves too fast       | W is a 5 m/s run on UAL1's long-stride jog. The aimed walk at 2.75 blends the jog at 0.80 with the 1 m/s walk at 1.15.                                                                                                                   | Lock the speeds, then play a clip keyed near each speed: a jog and an aimed walk from a set that has them, or keyed by us.                                               | Game: speeds in `src/game.ts` and `src/weapons/arms.ts`, clips in `src/woodsman/forestAvatars.ts`. Library clips under `packages/assets`.   |
| 3   | The side step and the backpedal slide             | The engine paces the side jogs by a stride read of 1.7 to 1.9 m/s. The clip's root motion says 3.44. So A and D play clamped at 1.25 and the feet slide 1 to 2 m/s.                                                                      | An engine stride read that paces loops by root motion. Then A and D play near rate 1.0 at 3.5 m/s.                                                                       | Engine: `render/strideSpeed.ts`, the baked clip tracks, `packages/assets/scripts/retarget-clips.py`.                                        |
| 4   | The legs float back to rest after a stop          | The body stops in 0.08 s. The legs hold the jog's last pose and fade to the idle over 0.8 s, paced so no foot moves faster than the lowest loop, UAL1's 0.9 m/s walk.                                                                    | Trial a short stop first: the registration's `stopFadeSeconds` near 0.25. Then a stop clip, two planting steps from a run.                                               | Engine: `views/character/strideBlend.ts` and `avatarStride.ts`. Game: the keeper's registration.                                            |
| 5   | No idle motion; a stiff left hand                 | His own idle breathes over 8 s, but the gun's held pose likely holds the arms still, to be checked in the trial. The clip also turns his stance 24° off his facing.                                                                      | Trial UAL1's `Idle_Loop`, `Idle_LookAround_Loop` and UAL2's `Idle_Lantern_Loop` against his own, with the held pose over each. Let the free hand take the clip's motion. | Game: `src/woodsman/forestAvatars.ts`. Engine: `pose/stages/heldPose.ts` and `hands.ts`, the free hand's share.                             |
| 6   | The aimed pistol sits wrong against the crosshair | One-handed, with the arm straight out. The muzzle sits above the crosshair's line and the head off the frame's left. Arc Raiders holds the pistol two-handed, with the muzzle 0.03 to 0.05 below the line and the hands near 0.41, 0.61. | A two-handed revolver hold, with the support hand on the grip and the elbow soft. Recompose the aim camera so the head shows near 0.2 of the width.                      | Game: `src/weapons/keeperHolds.ts` and its joint angles, the aim camera. Engine: `pose/stages/item.ts` only if the hold needs a new option. |
| 7   | The footsteps do not land on the feet             | The step fires when the ankle settles within 2 cm, by construction later than the heel's strike, though the gap is not measured here, and on the frame the page reads it.                                                                | Fire at the heel's strike from the clip's own contact marks, read once per clip, rather than per frame from the drawn ankle.                                             | Engine: `components/useFootsteps.ts`, the stride read's contacts.                                                                           |

Slices 1 and 4 are the keeper's turn and stop, slices 5 and 7 his idle and footsteps, and slice 3 the engine's stride read. Slice 6 waits on the ruling on whether the carried lamp stays in the hand.

The pistol's shot and its kick, the gun rising and the hand moving back, read well, so no slice changes them.

## Clips we already ship

| Candidate                                                | What it could fix                                            | Fit                                                                                           | Cost                                                                                      |
| -------------------------------------------------------- | ------------------------------------------------------------ | --------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| UAL1 `Sprint_Enter`, `Sprint_Exit`                       | The start and the stop                                       | `Sprint_Exit` plants in 1.67 s over 0.64 m: long for a jog's stop                             | A trial recording; about 1 agent hour                                                     |
| UAL1 `Jog_Fwd_LeanL`, `LeanR`                            | A lean into a curve while running                            | Same pace as the jog                                                                          | About 2 agent hours to blend by turn rate                                                 |
| UAL1 idles: look-around, tired, torch; UAL2 lantern idle | The idle                                                     | Trial pending on the card's quiet window                                                      | A trial recording; about 1 agent hour                                                     |
| UAL1 pistol set: idle, three aims, shot, reload          | The pistol's hold                                            | Not yet seen on the keeper; the trial is pending                                              | About 3 agent hours to retarget the hold onto his held pose                               |
| His own removed walk 2.68, jog 4.45 and run 6.33         | Set A's jog at 3.5 (rate 0.79) and sprint at 6.0 (rate 0.95) | Inside the 0.75 to 1.25 clamp, where no library clip is; scored 5 of 10 against UAL1's 5 to 6 | About 2 agent hours to register them back for a trial, against several days for a new set |

## What other sets hold

The research report of 2026-11-14 found no set that publishes its clips' speeds:

- Kubold's Movement, Rifle and Pistol Animset Pro, US$165 together, hold the starts, the stops, the turns and the aimed strafes. Their licence is a high risk for loose clips a browser downloads.
- Kevin Iglesias's Basic Motions and Soldier, US$48, carry a medium, unresolved licence risk.
- 100STYLE is free under CC BY. It holds motion-captured walks and runs at many speeds, with no weapon set.

A set's speeds are read with the same three methods before a clip is chosen.

## Side steps, backpedal and aimed walk

No CC0 set holds a side jog, a backpedal or an aimed walk at set A's speeds. So his are keyed on his own rig by `scripts/woodsman/clips.py` and `gait.py`, near the middle of each speed. They are registered beside his jog in `src/woodsman/forestAvatars.ts` with the planted speeds read off his feet.

At 60 frames a second, at the locked 3.75 jog and 1.75 aimed walk, every keyed gait's planted foot slides under 3 cm a step: the side jogs under 1 cm, the backpedal 2.7, and the aimed walk 1.3 to 2.2. The aimed walk's diagonals back slide 5 to 6 cm a step, 0.2 of the travel. The engine's walk set has no diagonal samples.

Fresh readers score the keyed side jogs 6.5 to 7 of 10 and the backpedal 5 to 6, against the library's 4.5 to 6. What they lack is the upper body's motion on each step, the pack's roll and the shoulders' turn, with or without the revolver. The lowered revolver arm held out on a side step is still to fix.

The aimed walk also plays with his hands empty, as he starts, stops or moves slowly, and with the hatchet carried. Its free arms swing a little out from his sides and bent 50 degrees at the elbow, 60 on its backpedal, and stand further out as each hand passes his hip. So each fist clears the coat's skirt at the pass, where hanging closer it went 5.6 to 7.0 cm into the coat. Only the arms' tracks were replaced, as [the character's clips](../model/props.md#the-characters-clips) say.

The side jogs and the backpedal loop in 0.8 s at their locked paces: 150 steps a minute, beside the jog's 148. The side jogs turn the hips 20 degrees toward the step. They keep the chest within 19 degrees of the hips, as the bought pack's side jogs do, which halves the coat's stretch at the collar. Turned less, the side reach rolls the planted ankle past what the joint table allows. The gait tests in `test/woodsman/gaits.test.ts` hold the loop's length, the hips' and the chest's turns and the neck's lean.

On the right side jog the free left arm stands further out as it swings back. Its elbow and forearm reach 2.7 and 2.8 cm into the lantern's outline, hung plumb, against 4.3 and 4.9 before the arm was keyed out. The arm's tracks are spliced onto the clip as it was committed, by `scripts/woodsman/splice.py`, so the rest of the clip keeps its keys.

The pass-through measure, `test/woodsman/passThrough.ts`, reads how far his arms and his held gun or hatchet pass into his body, his pack and his lantern. It reads the drawn meshes, for every gait, idle and carry. Every carry, the empty hand included, walks him at each clip's planted speed, or stands him for an idle, so the held pose lies over the gait the game draws. With the hatchet it reads the hatchet and his right arm, which the carry poses, and leaves out his left, which swings as it does with an empty hand.

Each part is read past its own depth in his standing idle, where the sleeves already rest on the coat, with one exception: a hand against his body is read whole. Its depth is the deeper of how far it sits inside his body and how far the coat's cloth stands out past it, along a level line from his middle that reaches 15 cm. The lines a player notices, in `passThroughBaseline.ts`, are 1.5 cm for a hand in his body or coat, 8 cm for a forearm and 4 cm for the gun or the hatchet there. Any part but the shoulder notices at 4 cm into the pack, the lantern or a load.

The standard file reads the gaits at 30 frames a second and the idles at 5. The extended file reads all of them at 60. Each fails on a read that moves by more than 0.5 cm off `passThrough.baseline.json`. Each also fails on a pass a player would notice, unless the baseline accepts that exact row at that rate, with the reason it is accepted and the depth it was accepted at. A write lowers an acceptance, or drops one whose row went under the line, and never adds or raises one, so a new acceptance is an edit a reviewer reads. After a change that moves a read on purpose, write the figures again, then run the file without the variable to check them:

```sh
PASS_THROUGH_BASELINE=write pnpm exec vitest run test/woodsman/passThrough.test.ts
```

The extended file runs only in the game's repository, where a template copy leaves it out. There, write its figures after the standard file's:

```sh
PASS_THROUGH_BASELINE=write SPAWNITE_TEST_SUITE=full pnpm exec vitest run --coverage.enabled=false test/woodsman/passThrough.extended.test.ts
```

## The jog: a generated take, fitted

His jog is a take NVIDIA Kimodo generated from a prompt and hand keys, fitted to his rig by `scripts/motion-fit/fit.py`, as its `README.md` says. The take, its job and its keys are committed beside the script, so a refit needs neither a GPU nor Kimodo. It was chosen in play from takes at 148, 158 and 168 steps a minute:

- **The step:** 148 steps a minute at the locked 3.75 m/s, two steps of 1.52 m in 0.8 s, against the sprint's 178. Each stance lasts 0.2 s, 0.2 s pass between one foot's push-off and the other's landing, and the planted foot slides 1.4 cm a second.
- **The body:** the trunk leans as his earlier keyed jog's, 5.7 degrees, so his coat's front stands inside his stand's. His head holds 3 degrees down, level over his chest. The hips rise 11.7 cm a step, about the sprint's 11.4.
- **The legs:** each knee keeps the take's own turn about the thigh, so neither turns out.
- **The arms:** the take's own, bent 78 to 98 degrees, with the backswing held at 12 degrees behind so the elbow stays out of the pack. The free left arm's is held at 4, so it swings back 14 degrees, as far as the right. Each hand trails its swing by up to 16 degrees. The left elbow reaches 2.5 cm into the lantern's outline, hung plumb, and the forearm 2.0, against 3.8 and 3.9 with the left held at 12.

## The sprint: the bought clip, fitted

His sprint is the library's UAL1 `Sprint_Loop`, which plants at 8.18 m/s on his rig at 180 steps a minute. `scripts/woodsman/fit.py` fits it to the sprint's 6.25 at import, and `fit-gaits.sh` builds it from the options in `fit-specs.json`:

- **The step:** the stride cut to 0.772 at the clip's own cadence, so it plays at 0.99 of its pace, with the hips' rise and the swinging foot's lift scaled with it, and each knee rolled onto its hinge after the legs are solved again.
- **The body:** the chest's twist against the hips scaled to 0.772, and its forward lean from the hips to the neck brought in to 0.42, 34 degrees down to 13, so his head shows over the pack from the player's camera. The lean turns back at the hips joint (`leanAt=hips`), the pelvis with the trunk, so the whole trunk leans as one and the pelvis tips 10 degrees past the idle's. So the belly stays inside his trunk. The head follows the chest; keeping the clip's own head level bent the neck 21 to 24 degrees.
- **The arms:** his keyed run's arms laid over the fitted body, locked to its right foot's contact, the left one's back swing capped at 10 degrees and each hand kept under its shoulder. The left arm is keyed to swing within that cap and to open out as it swings back, so it never stands at the cap while it turns out and in. Empty-handed, the baseline records the left elbow and forearm 2.9 and 1.4 cm into the lantern's outline at 60 frames a second, under the 4 cm a player notices. With the revolver it records 2.2 and 0.8, under [its sprint frame](weapons.md), which leans the chest 15 degrees. With the rifle the arm is the rifle's sprinting hold's, and the measure reads it under 0.3 cm into the lantern. The clip's own arms flare up to 83 degrees out and swing into the pack and its lantern. The chest's twist carries each upper arm back past the pack's top corners, so the bedroll ends at the pack's sides there (`models/pack_kit.py`), and neither shoulder reads in the pack.
- **The hands:** the clip holds the fingers nearly straight, so each hand's fingers close 0.45 of a fist more with the upper arm 30 degrees ahead, and 0.3 more with it 30 degrees behind, eased between. So a runner's hand loosens on the backswing.

Two cold readers ranked it above his keyed sprint on in-game frames, 5 and 7 of 10 against 3 and 5, and both called it still stiff against Arc Raiders' and RDR2's runs. An engine stride fit at run time would replace this fit.

## The jumps, the landing and the crouch fitted

His jump, running jump and landing are the library's UAL1 `Jump_Start` and `Jump_Land`, the engine's own, fitted to his rig by the same `fit.py`, each boarded in the game against his keyed clip and read by two cold readers:

- **The jump:** from 0.1 s, so it opens on the push, each ankle kept at or over its height in his stand, and the clip's own arms pulled in to at most 31 degrees out. His keyed jump held each upper arm about 49 degrees out, which one reader called an arm standing out from the shoulder. Through the air his elbows stay 27 to 28 cm out from his spine, inside the pack's 28.5 cm half width, and reach 29 to 30 cm for a few frames at the touch.
- **The running jump:** the same fit under its own file, since the library has no running jump and the engine serves both from one.
- **The landing:** the clip's first 0.9 s played in the 0.5 s the game holds a landing, its give halved to 0.25 m at 0.12 s, its forward fold to 0.6 and its own arms pulled in. The library's landing sank his hips 0.5 m over 1.27 s.

His crouch idle and crouch walk are the pack's UAL1 `Crouch_Idle_Loop` and `Crouch_Fwd_Loop`, fitted by the same `fit.py` and read by two cold readers above his keyed crouch:

- **The depth:** his hips stay 0.32 m under his stand, where his keyed crouch and his crouched hit zones sat them, and 0.1 m ahead over his feet, so his pack sits nearer his axis. The pack's own crouch sat them near knee height.
- **The head:** the spine keeps half the pack's forward pitch, the neck turns back with it and the face lifts, so his head stands at three quarters of his standing head or higher over a step on average in every holding, 1.13 to 1.14 m against his 1.50 m. At a walk's lowest frame it dips to 0.72 of standing, as the forward walk did before the directions. The pack's own crouch folded the chest 40 degrees with the face to the ground, and his head went behind the bedroll at the player's camera.
- **The arms:** the free elbows bend, so the hands come forward over the thighs, where the pack's hung straight. On the forward-right diagonal the left collarbone turns 5 degrees down and 15 forward (`shoulderLeft=`), so the free elbow hangs further ahead. It reaches 1.1 cm into the lantern's outline, hung plumb, against 1.7, and 4.1 when the measure stood him in place. Its arm's tracks are spliced onto the clip as it was committed, by `scripts/woodsman/splice.py`.
- **The walk:** 1.8 times the pack's rate and 1.3 times its stride. Its feet plant at 1.8 m/s on average, which his registration declares, so it plays at 0.83 of its rate at his 1.5 m/s crouch.
- **The directions:** the side steps and the forward-right and back-right diagonals are the pack's own clips that way, each fitted along its travel (`travel=`), back-right the back-left mirrored. The step back is the forward walk written backward (`reverse`). Forward-left and back-left have no clip: the engine blends them from the forward, back and left steps. The pack's own clips for those, and for the back, lifted his right thigh through the revolver he holds low crouched. `src/woodsman/forestAvatars.ts` registers each with the speed its feet keep.
- **The pack:** it slides 0.1 m up his back while he crouches, over the same stance fade, and keeps its standing seat while a gun is raised, so a shouldered stock clears it (`src/woodsman/Pack.tsx`).

`scripts/woodsman/fit-gaits.sh` rebuilds each row it names from `fit-specs.json`, run from the repository's root. The whole crouch:

```sh
games/last-light/scripts/woodsman/fit-gaits.sh crouch-idle crouch-walk crouch-walk-back crouch-walk-left crouch-walk-right crouch-walk-forward-right crouch-walk-back-right
```

The forward-right diagonal's spec names `"splice": ["leftShoulder"]`, so its fit replaces only the left arm's tracks in the committed clip, by `scripts/woodsman/splice.py`. Its other tracks keep the keys they had before the left arm was keyed out of the lantern.

A stand into a crouch and back fades over the engine's 0.3 s stance fade, eased, and the pack's `Crouch_Enter` and `Crouch_Exit` play nowhere: each stands still for 0.4 s before the body moves.
