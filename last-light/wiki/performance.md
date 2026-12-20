# The frame

This page lists what Last Light's GPU frame costs on the valley at Low, Medium and High, and at High part by part, so a look pass weighs a new element against the frame. Each line names its cost, what cutting it would trade away and what would cut it further. [The CPU frame](#the-cpu-frame-at-night) closes the page.

## How it was measured

High was measured part by part on 2026-11-08, and the three levels on 2026-11-09, both on one build server: an RTX 2070 on WebGPU, in a headless Chromium. Each run was alone on the GPU: `nvidia-smi` read it 0% busy before the page loaded on 2026-11-08, and on 2026-11-09 under 10% for 6 s before each run, with its own reading as the page loaded under 10% too. The one run that read 12% then is left out. The engine's [frame page](https://wiki.spawnite.com/engine/testing/measuring/) says what each pass holds.

The runs used two cameras:

- **The walk:** `spawnite play profile --quality <level> --hour 1.3 --gpu-passes --render --seconds 20`, with `--viewport 2560x1440` or `--viewport 3440x1440` for the larger screens. It reads the frame as a player meets it.
- **The spawn:** the same with `--drive idle --seconds 12`, the character standing at the valley's spawn. It reads a part's cost on and off from one camera, as `--hide` and `--override` set it.

Hour 1.3 is the middle of the dawn, and hour 20.5 is the night with the carried lantern lit. At the spawn the follow camera faces one of two ways from run to run, which the run's log reads as a yaw of 36.8° or 180°. Facing 180°, it sees 1.2 to 2 million more triangles and costs 2 to 4 ms more. Each delta below compares runs that faced the same way.

## Each level

Under Automatic, Last Light starts at Medium on computers the engine recognizes as having a recent graphics card, including those with large screens. Other computers, phones and tablets start at Low. Software renderers start at Minimum. Players can choose High or another preset in Settings, and their choice carries over to the next visit. See the [engine's device classes](https://wiki.spawnite.com/engine/ui/graphics-quality/#automatic).

The table reports GPU time in milliseconds on the RTX 2070 on 2026-11-09. Both Medium and High drew live cascades in these runs. A stable 60 frames a second needs every frame drawn in 16.7 ms, so the table gives the walk's 99th percentile beside its mean.

The walk's columns range over two runs, four for High at 1080p. The spawn is each run's 10th percentile facing 36.8°, the median of 1 to 3 runs. Grass and trees are what hiding them took out of the spawn's frame. Shadow covers the walk's sun shadow passes. Post covers ambient occlusion, the post stack's copies, SMAA, bloom, fog, and the output.

| Level  | Size      | Walk, mean   | Walk, p99    | Spawn | Grass    | Trees    | Shadow | Post |
| ------ | --------- | ------------ | ------------ | ----- | -------- | -------- | ------ | ---- |
| Low    | 1920x1080 | 11.1 to 11.4 | 12.5 to 13.2 | 10.6  | 2.3      | 3.5      | <0.01  | 0.65 |
| Medium | 1920x1080 | 14.4 to 14.7 | 16.5 to 16.6 | 13.4  | 3.6      | 3.9      | 0.05   | 2.11 |
| High   | 1920x1080 | 17.5 to 17.8 | 19.3 to 20.1 | 16.2  | 5.7      | 3.5      | 0.49   | 2.31 |
| Low    | 2560x1440 | 15.9 to 16.1 | 18.4 to 18.7 | 15.5  | not read | not read | 0.01   | 1.11 |
| Medium | 2560x1440 | 20.8 to 20.9 | 23.5 to 23.8 | 19.7  | not read | not read | 0.05   | 4.00 |
| High   | 2560x1440 | 24.2 to 24.3 | 27.0         | 22.6  | not read | not read | 0.50   | 4.36 |
| Low    | 3440x1440 | 21.6 to 22.1 | 23.9 to 25.7 | 20.8  | 4.1      | 6.1      | 0.01   | 1.54 |
| Medium | 3440x1440 | 27.3 to 28.0 | 30.7 to 31.4 | 26.2  | 5.5      | 6.8      | 0.07   | 5.54 |
| High   | 3440x1440 | 31.3 to 31.4 | 34.3 to 34.4 | 29.7  | 7.9      | 5.8      | 0.54   | 6.00 |

The CPUs ran 10 to 93% busy over the recordings, from other sessions' builds and tests, which the pull request gives run by run. At 2560 by 1440 the grass and trees were not read, so those cells hold no number.

What the numbers say against a stable 60 on this card's GPU, which needs each frame's GPU time under 16.7 milliseconds. The CPU frame is a budget of its own, and these runs' pages drew 29 to 60 frames a second under other sessions' load on the CPUs, so no frame rate is read here:

- **Low** keeps its GPU p99 under the line at 1920 by 1080, at 12.5 to 13.2 ms. At 2560 by 1440 its mean of 16 ms sits just under the line, but its p99 reads 18.4 to 18.7 ms, past it. At 3440 by 1440 it averages 22 ms, which caps the frame rate at about 45.
- **Medium** keeps its GPU p99 under the line at 1920 by 1080 with no room to spare, at 16.5 to 16.6 ms. One walk's single worst frame read 32 ms. At 2560 by 1440 it averages 21 ms, a cap of about 48 frames a second, and at 3440 by 1440 28 ms, about 36.
- **High** keeps its GPU p99 under the line at no size. At 1920 by 1080 it averages 17.5 to 17.8 ms, a cap of about 57 frames a second, at 2560 by 1440 24 ms, about 41, and at 3440 by 1440 31 ms, about 32.

In these runs, all three levels exceeded 16.7 ms at the GPU's 99th percentile above 1920 by 1080. At 3440 by 1440, with 2.39 times the pixels, each level's walk cost 1.8 to 1.9 times its 1080p walk. High's walk at 1080p read 17.5 to 17.8 ms against 18.6 ms on 2026-11-08, and the pass table below is from that day.

### Live cascades

Every current preset holds live cascades off. The cached and far maps carry still shadows. With live cascades held off, the cached map skips its checks on the camera and the light's turn. It still redraws when no map has landed, a still caster leaves, or its reach changes.

Moving things within 40 m cast no live sun or moon shadow and shade nothing of themselves. Each stands on the engine's cue shadow: a player's character on its soft disc and direct streak, and a creature on its disc. Held items and falling trees cast none while they move. Grass blades cast only into the near cascade, so the engine prepares no grass casters while a scene's sun draws none.

With High's cascades restored, the cached map adds the eye's distance from the square's center to the view's corner reach at 80% of the cascade distance. The sum must fit within 90% of the square's half side unless the far map already covers that corner. High and Medium keep their 40 m reach for a rollback. At the engine's 60 m, a 21:9 view lost the hold and the cascades shaded the still casters less. Medium drew 20% brighter than High in that test. A 120-degree field of view at 21:9 can still lose the hold.

In Medium's trial, dropping cascades took 0.6 to 1.0 ms off the main thread's median frame and 0.19 to 0.40 ms off the GPU's. The reference desktop was a Ryzen 9800X3D with an RTX 4070 SUPER, running WebGPU at 3440 by 1440 with the leaf pre-pass set to 32 draws. The savings held across five scenes over three alternating rounds on 2026-11-22. Only the noon stand kept both medians below 8.4 ms, the frame budget at 119 Hz: the GPU missed it standing and walking at night, and the main thread sat on it turning at night and read 8.6 ms turning at noon.

High dropped its cascades as a trial on 2026-11-23. With 20 players in view, 78% of its cascade draws were carried gear: guns, packs and lanterns. On an i9-9900KS and an RTX 2070 at 3440 by 1440 on WebGPU, at hour 22, over three alternated rounds each, these figures give the direction, and the reference desktop gives the milliseconds:

- **20 players in view, standing:** the main thread's mean frame fell from 40.1 to 35.0 ms, 12.6%, with the CPUs 16 to 17% busy. The card's fell from 31.2 to 29.7 ms. Instructions a frame fell 9.2%, from one comparable run a side.
- **Typical play, 2 other players and 8 creatures, standing:** instructions a frame fell 10.4%, from 117.5 to 105.3 million, over three comparable runs a side. Its timed runs ran with the CPUs 26 to 84% busy, too loaded to read.

Before comparing, clear any pinned Shadows row in graphics settings. Use `quality=high` for the current High preset and `quality=high&qualityLevels=%7B%22high%22%3A%7B%22shadowMapSize%22%3A2048%7D%7D` to restore its cascades. On a built page, start the query with `?profile&` so the override applies. To repeat the Medium trial, use `quality=medium` and restore its cascades with `quality=medium&qualityLevels=%7B%22medium%22%3A%7B%22shadowMapSize%22%3A1024%7D%7D`.

### What each level draws

To compare Low, Medium, and High as in the captures before the valley dressing cut, use the player's camera at the spawn at hours 12.8 and 16. Run `spawnite play screenshot --levels low,medium,high --no-hud` at 1920 by 1080.

From this camera the levels differ mostly in the lawn. Low's is sparse, with the painted ground showing between its blades. Medium's is close to High's at the feet and thins sooner behind them. The trees, the ferns and the sun's pools read alike at all three. The [quality page](https://wiki.spawnite.com/engine/ui/graphics-quality/#the-levels) lists each level's values, and the game's own overrides for Medium and High are in `src/app/app.tsx`.

The ambient occlusion and ground detail comparisons used an RTX 2070 at 3440 by 1440 on 2026-11-18, alone in the valley forest's middle. A reader judged paired screenshots without knowing which setting each used.

- **Medium turns off screen-space ambient occlusion.** At High it cost 3.0 to 3.5 ms of the frame at noon, and 0.8 ms at 1920 by 1080. The reader saw nothing at noon. At night the lantern's pool and the mid-tones read about 7% brighter without it, with the blacks unchanged, so Medium's darks match Low's, which draws none either.
- **High draws no ground detail, as no level does.** It cost 0.2 to 1.5 ms over four runs, and the reader saw no difference in the forest or at the Pine.

Ambient occlusion off at High is a trial, not a default: at night the reader saw the darks lifted and the lantern's pool brighter. To play it, first clear any row pinned in the Settings panel's graphics. Then add `quality=high&qualityLevels=%7B%22high%22%3A%7B%22ambientOcclusion%22%3Afalse%7D%7D` to the page's address. A built page reads `qualityLevels` only with `?profile` beside it.

## The frame at High, pass by pass

With High's live cascades enabled on 2026-11-08, the walk at dawn took the GPU 18.6 ms a frame at 1920 by 1080 and 33.2 ms at 3440 by 1440. The ultrawide's 2.39 times the pixels cost 1.78 times the frame, so about half the frame follows its pixels. At night with the lantern lit, the GPU took 18.2 ms at 1080p and 33.4 ms at the ultrawide.

In these walks the GPU frame held steady from frame to frame. At the ultrawide its 99th percentile was 36.6 ms against a median of 33.3, with the worst frame at 36.7.

At 1080p the whole-frame timer read one frame of 1,003 at 38.5 ms, while every frame the passes split stayed under 21.3 ms. Why the two timers differ on that frame is not known. No other frame of these walks read a GPU spike.

The following table splits the walk's frame by pass, in milliseconds:

| Pass                                  | 1920x1080, dawn | 1920x1080, night | 3440x1440, dawn | 3440x1440, night |
| ------------------------------------- | --------------- | ---------------- | --------------- | ---------------- |
| The scene                             | 15.68           | 15.36            | 26.70           | 27.02            |
| Ambient occlusion                     | 0.77            | 0.74             | 2.36            | 2.35             |
| The post stack's copies, `RTT`        | 0.61            | 0.59             | 1.43            | 1.43             |
| SMAA                                  | 0.55            | 0.52             | 1.25            | 1.20             |
| The sun's live cascades, `shadow map` | 0.55            | 0.54             | 0.60            | 0.59             |
| Bloom                                 | 0.20            | 0.21             | 0.40            | 0.41             |
| Ground fog, the output, the rest      | 0.25            | 0.21             | 0.46            | 0.44             |
| The whole frame                       | 18.61           | 18.17            | 33.19           | 33.44            |

## The cost list

The scene pass is 80 to 84% of the frame. The following list splits it at the spawn by what `--hide` takes out, then names the post passes. Each line gives its cost at 1920 by 1080, and at the ultrawide where it was measured:

- **The grass blades: 6.2 ms, 8.3 ms at the ultrawide, about a third of the frame, before the compute pass.** With live cascades enabled, the frame drew about 210,000 blades in the view and 111,000 in the near cascade. The near-cascade grass cast cost 0.46 ms in the 2026-11-08 runs. The 600,000 instances included about 300,000 far cards. Half the blades' cost came from repeating per-blade work at each vertex, and half came from their pixels.
    - A compute pass now works each blade out once a frame on WebGPU: the spawn's frame fell from 17.19 to 14.61 ms at 1080p and from 31.00 to 28.25 ms at the ultrawide, measured on 2026-11-09 with the pass on and off. The blades' cast fell from 0.37 to 0.22 ms.
    - Trade-off: the lawn is the forest floor the look is built on, and it hides nothing, so a level may thin it.
    - High and Medium also stopped drawing blades in the depth pre-pass, as [the depth pre-pass](#the-depth-pre-pass) says.
- **The trees: 3.9 ms.** Hidden alone, the leaf cards take out 2.0 ms, and the limbs that carry them nothing past the runs' spread. The impostors, the four crossed cards of each far tree, take out 2.9 ms, and 4.5 ms at the ultrawide. The parts add to more than the whole, since each hides what stands behind it.
    - Trade-off: the trees block and conceal, so they draw alike at every level.
    - The impostors at the dense night view, the valley's spawn facing 180, at High and 3440 by 1440: 2.42 of the 11.60 ms scene pass on the desktop, and 6.8 of 32.0 ms on the RTX 2070.
        - **The split, on the RTX 2070.** 73% of the impostors' cost was lighting the 6.2 M fragments a frame that pass the alpha cut, 94% of which nearer trees then hide. The other 27% was the cut itself over all 37.9 M card fragments. Drawn whole with no cut, the cards cost nothing.
        - **The impostor depth pre-pass.** The engine's `impostorDepthPrepass` lays the impostors' depth first and lights only their nearest cards. That took their cost on the RTX 2070 from about 6.9 to about 4.1 ms, with no change a player sees: against the frame without it, single pixels along the far cards' edges, 5 of a 3440 by 1440 night shot and 1,141 of a noon one. On WebGPU only: the WebGL2 fallback draws the impostors' depth pushed back, as the engine's quality page says.
    - **The leaves.** Lighting leaf fragments that end hidden is nearly all of the trees' cost on the RTX 2070: drawn unlit, the leaves took out 11.7 ms of a 32.6 ms scene pass. The engine's `cutoutDepthPrepassDraws` lays every leaf level's depth first, as the impostors' value does for the cards. At 32 it took the scene pass from 29.6 to 26.5 ms there, with the same picture by night and by noon. Every Last Light level draws it at 32 on WebGPU. Low uses it because its GPU cost otherwise exceeded Medium's, and Minimum because, drawn at the screen's ratio, it cost an RTX 2070 30.7 ms of a 2x frame without it, 13.2 ms with it and Low 14.5. On the RTX 2070 at the valley's spawn, 32 took 16 to 22% off Low's card standing, walking and turning for 6 to 9% more main-thread instructions.
        - **On the desktop RTX 4070 SUPER**, at the same view, measured at commit `8138fe86e4` on 2026-11-18: the scene pass fell by 1.64 ms alone and 1.93 ms at 15 players. The main thread's pre-pass phase rose 0.31 ms alone and 0.38 ms at 15, and its whole work 0.30 to 0.40 ms alone and 0.45 to 0.85 ms at 15.
        - **The trade:** a frame the card limits, alone and in ordinary play, gains about 8 frames a second there. A crowded view whose main thread limits, such as 40 players in view, pays about 0.4 ms and gains nothing, an estimate from the 15-player rows, since no row of the 40 was measured. The 0.3 ms main-thread budget was exceeded by 0.08 ms. High ships at 32 on the card's gain. Medium ships at 32 on an estimate from High's desktop rows pending a direct desktop measurement. On the RTX 2070 test machine standing at night (three alternated WebGPU rounds), Medium cut the scene pass's median p50 from 18.22 to 15.40 ms while raising main-thread instructions by 5.2%, roughly 0.4 ms by estimate.
    - Trimming each card to its crown reduced the measured cost by 27%.
- **The rest of the scene: about 5 ms in the original measurement.** Hiding the ground, ferns, rocks and logs, sky, sea or character saved under 0.5 ms each. Each hidden surface exposed another one to shade, so most of the cost went to shading each pixel once. The measurement predates the valley dressing cut.
    - Cut further: dynamic resolution, which the engine offers and starts off on a computer, as Unreal's and Unity's own render scaling does for a large screen.
- **Ambient occlusion: 0.77 ms, 2.36 ms at the ultrawide.** It draws at half resolution. Its `performance` preset read no faster than High's `medium` at the ultrawide, and changed its noise on 15% of the frame's pixels.
    - Cut further: occlusion at a quarter resolution, which no level offers today. [The quality page](https://wiki.spawnite.com/engine/ui/graphics-quality/#what-high-costs) estimates it would save about 0.6 ms on a desktop card, read on an earlier scene, not this one.
- **The post stack's copies and SMAA: 1.16 ms, 2.68 ms at the ultrawide.** The copies feed bloom and SMAA a texture of the frame. FXAA in SMAA's place blurs the edges, and read no faster under other pages' load.
- **Bloom, fog and the output: under 0.5 ms, 0.9 ms at the ultrawide.**

## What did not pay

Each of the following was read on and off at the spawn, three or four rounds each, alternating, with the GPU idle from other pages. Each moved the frame by less than its own rounds' spread, so the game keeps the engine's value or its own:

| Value at High                                       | Frame change            |
| --------------------------------------------------- | ----------------------- |
| `softShadows` off                                   | −0.06 ms at 1080p       |
| `grassNear` 15 to 10                                | −0.26 ms at 1080p       |
| `ambientOcclusionQuality` `medium` to `performance` | 0.0 ms at the ultrawide |

Three of the game's values do cut the frame, and each thins the lawn a player sees:

| Value at High          | Frame change                   | What it costs the look                                        |
| ---------------------- | ------------------------------ | ------------------------------------------------------------- |
| `grassFar` 40 to 30    | −0.65 to −1.0 ms at 1080p      | The blades end 10 m nearer, and the cards carry the band past |
| `grassShare` 1 to 0.85 | −0.65 ms at the ultrawide, 2%  | A slightly sparser lawn, 0.5 levels of 255 darker on average  |
| `grassShare` 1 to 0.7  | −1.4 ms at the ultrawide, 4.5% | Soil shows between the blades at the feet, 1.1 levels darker  |

None of the three changes is in use. High prioritizes the game's look above the performance floor.

## The depth pre-pass

The engine's depth pre-pass draws up to 32 of the frame's largest occluders into depth first, so the pixels behind them are not shaded. Last Light's High and Medium omit it because it cost more than it saved. They keep the impostors' own pre-pass, `impostorDepthPrepass`, as the cost list's trees line says. Low and Minimum draw without it at the engine's own values.

The picture does not change. At High on the RTX 2070, a held page shot with the pre-pass on and then off from one camera differed in 0 pixels of 1920 by 1080, at the valley's spawn at noon and at night and inside a dense stand at (−180, 310).

On a desktop with a Ryzen 7 9800X3D and an RTX 4070 SUPER, at High, on 2026-11-15 and 2026-11-16, each view read with the pre-pass on and off:

| View                                     | Size      | GPU p50, off minus on       | Main thread p50, off minus on |
| ---------------------------------------- | --------- | --------------------------- | ----------------------------- |
| The valley at noon, rounds 2 and 3       | 3440x1440 | 0.4 to 0.8 ms lower         | no higher                     |
| The valley at night, round 3             | 3440x1440 | lower                       | no higher                     |
| A crowd of 20 at yaw 180, twice          | 3440x1440 | lower                       | no higher                     |
| A crowd of 20 at yaw 37, three rounds    | 3440x1440 | +0.26, −0.20, −0.72 ms      | unread, the loads differed    |
| The forest edge, the old slice, still    | 2560x1440 | equal, 5.31 against 5.31 ms | 0.8 ms lower                  |
| The forest edge, the old slice, its walk | 2560x1440 | 0.14 ms lower               | 1.0 ms lower                  |

Every pair alike in load, GPU clock and route read the pre-pass off equal or lower on both clocks. No pair read it on lower on the GPU by more than 0.26 ms.

On the build server's RTX 2070, on 2026-11-16, the camera held at the valley's spawn facing 180°, 12 s a run, paced to 60 with the sampler off, the runs alternated on, off, off, on with the CPUs 9 to 16% busy. Each cell gives the two rounds' off minus on, in milliseconds:

| Hour, size       | GPU p50      | Scene pass p50 | Main thread p50 | Draws a frame, on and off |
| ---------------- | ------------ | -------------- | --------------- | ------------------------- |
| Noon, 1920x1080  | −0.13, −0.19 | −0.07, −0.13   | −1.4, −1.3      | 844 and 659               |
| Night, 1920x1080 | −0.06, −0.13 | −0.06, −0.13   | −1.2, −1.1      | 839 and 655               |
| Noon, 2560x1440  | +0.33, +0.13 | +0.40, +0.27   | −1.3, −1.1      | 968 and 782               |
| Night, 2560x1440 | +0.40, +0.40 | +0.46, +0.39   | −1.6, −0.9      | 964 and 778               |

So on the RTX 2070 the pre-pass off costs 0.13 to 0.40 ms of GPU at 2560 by 1440, where that card is bound by its GPU at 26 to 27 ms: about 0.5% fewer frames. At 1920 by 1080 it reads lower on both clocks. Every cell saves 0.9 to 1.6 ms of main thread and about 185 draws a frame.

Medium read the same way on the RTX 2070, in the same setup on the same day, at 1920 by 1080:

| Hour, size       | GPU p50      | Scene pass p50 | Main thread p50 | Draws a frame, on and off |
| ---------------- | ------------ | -------------- | --------------- | ------------------------- |
| Noon, 1920x1080  | −0.20, −0.06 | −0.19, 0.00    | −1.0, −0.8      | 779 and 594               |
| Night, 1920x1080 | 0.00, −0.20  | 0.00, −0.20    | −1.1, −1.2      | 776 and 591               |

Medium at 2560 by 1440 is not read; at High that size cost the pre-pass's absence up to 0.40 ms of GPU.

These rows supersede the RTX 2070's of 2026-11-09, on an older base, which read the pre-pass off 2.4 to 2.6 ms slower on the GPU at the spawn and 0.26 to 0.30 ms slower at 1080p. The same reads found a budget of 8 draws in place of 32 cost the GPU 1.3 to 1.4 ms on the walk. With no pre-pass at High or Medium, the budget is the engine's question, not the game's.

## The CPU frame at night

The main thread, not the GPU, sets a desktop's frame at night. Read on 2026-11-09 on the build server, an i9-9900KS, on WebGPU at High, with the CPUs 14 to 18% busy from other work. The run was `spawnite play profile --hour 22 --room-env BENCH_SPAWN=0,12.5,-615 --drive bot --invulnerable --quality high --seconds 30 --no-cpu`, 15 m past the line of light with the lantern lit, where 13 of the Deep's shades woke within 40 s.

The main thread took 17.1 ms a frame with the render preparation fixes, the median of three runs' means, against 17.5 ms before them. The GPU took 15 to 16 ms. Held still and turning, the same spot by day read 0.3 to 0.8 ms less than by night, with the same 528 draws.

The following list splits the main thread from the same run without `--no-cpu`, since V8's sampler adds about a tenth, as a share of the frame:

- **three's per-object refresh: 33%.** Each render object's nodes, bindings and uniforms, about 227 render objects a frame on WebGPU, each about 20 to 29 µs. Drawing the ground's 60 chunks as one object a pass puts a ceiling of about 1.1 ms. Updating the frame and render nodes once a render costs about 0.7 to 1.1 ms.
- **The engine's CPU culler: 18%, about 3.5 ms.** Its box tests over the valley's blocks for each instanced set and pass. Testing regions of blocks first brought the culler's own time down from 2.3 to 1.3 ms a frame in a later pair, sampler on. The remaining cell tests lie along the edges of a turning view.
- **three's projection, matrices and sort: 9%.** It walks about 2,460 nodes to draw 175 before the projection work was reduced.
- **three's draw encoding: 10%,** and the engine's render hooks and passes, 9%. Encoding costs about 2.3 µs a draw command.
- **The step, physics and the room client: 7% together.** Animation, Last Light's own code, React and garbage collection are each under 1% at the median.

The profile counts about 520 draw commands a frame on WebGPU and 270 on WebGL2 at the same spot, but that gap is not work. On WebGPU the engine's multi-drawn objects issue one indirect draw a slot inside one render object, and on WebGL2 one call holds them all; the grass alone is 211 of the difference. The work runs the other way: the census counts about 227 render objects a frame on WebGPU and 274 on WebGL2, which refreshes more. So draw commands price encoding alone, and the census's render objects price the refresh.

The depth pre-pass cost the main thread about 1 ms a frame, sampled, for its 32 render objects. High draws without it, as [the depth pre-pass](#the-depth-pre-pass) says.

Every line runs on the main thread, so each follows the core's single-thread speed. The culler and the projection also grow with the map's size, three's refresh and encoding with the render objects in view.

## A crowd of 40 at night

The launch is judged on a 40-player night fight on the bench desktop, a Ryzen 9800X3D and an RTX 4070 SUPER at High and 3440x1440. On 2026-11-16 the desktop ran the page alone against a room and a crowd of 40 held on a separate server at `3c6ae5fc37`, paced to 60, with `--drive idle --yaw 180`. The crowd stood round the spawn, so 12 to 13 of the 40 stood in view, every one held the same revolver, and nobody fired. The firing variant places the crowd in view.

The timed rows, sampler off, and the hidden-gun arm, which hid every revolver with `--hide 'revolver*'`. The CPUs column is the desktop's share of every core busy over the recording, the page alone:

| Run                   | fps  | 1% low | Main p50 / p99, ms | GPU p50, ms | CPUs | Posed / hidden of 41 | Draws | Program switches | Buffer uploads |
| --------------------- | ---- | ------ | ------------------ | ----------- | ---- | -------------------- | ----- | ---------------- | -------------- |
| Timed 1               | 34.6 | 12.2   | 27.1 / 46.2        | 15.73       | 26%  | 12.6 / 25.6          | 1,428 | 350              | 775            |
| Timed 2               | 33.2 | 16.2   | 28.4 / 48.0        | 15.73       | 25%  | 12.8 / 25.7          | 1,417 | 346              | 770            |
| Timed 3               | 36.0 | 20.1   | 26.1 / 44.9        | 15.99       | 24%  | 12.4 / 25.8          | 1,443 | 352              | 766            |
| Every revolver hidden | 51.4 | 22.9   | 17.8 / 28.9        | 16.38       | 20%  | 8.9 / 26.0           | 870   | 167              | 213            |

Hiding the guns took the main thread from 26 to 28 ms to 17.8 ms. It posed fewer bodies a frame, 8.9 against 12.4 to 12.8, but the pose loop runs by time, about 420 poses a second at any frame rate, so most of that gap is the faster frame. Instancing other players' guns brought paired readings from 25.6 and 25.9 ms to 20.9 and 21.4 ms, with 922 draws, one gun tier in every hand.

### Beside the count gate

The count gate, `test/profile-baseline.json`, reads the frame the launch ships: the valley at hour 22 on WebGPU, which `pnpm nx run @spawnite/last-light:perf` checks. It holds the page alone, since the check plays no crowd, so a crowd pair read on the same machine stands beside it here.

On 2026-11-17 the build server read that pair on `fa9897ca0e`: an i9-9900KS and an RTX 2070, WebGPU at High and 1920x1080, `--drive idle --yaw 180`, 30 s a run, sampler off. Each run held the hour at 22 with the rig's bench settings, `benchLoaded` and `benchTiers`. The crowd runs added `--crowd 40 --crowd-in-view 0,75,180 --crowd-script fire`, each client firing its own gun of the nine tiers. Two rounds alternated the page alone and the crowd. The room, the 40 clients and the page shared the server's CPUs, beside other sessions' work, so the crowd rows read the whole server's load, not a player's page. The desktop's rows above are the launch's measure.

| Run     | fps  | 1% low | Main p50 / p99, ms | GPU p50, ms | CPUs | In view | Shots a second | Room tick p50 / p99, ms |
| ------- | ---- | ------ | ------------------ | ----------- | ---- | ------- | -------------- | ----------------------- |
| Alone 1 | 34.1 | 7.8    | 25.4 / 84.1        | 19.66       | 71%  | none    | none           | 3.35 / 24.00            |
| Crowd 1 | 10.1 | 5.8    | 90.3 / 177.4       | 24.64       | 62%  | 40      | 26.7           | 13.34 / 35.45           |
| Alone 2 | 38.1 | 18.6   | 24.5 / 44.6        | 19.60       | 67%  | none    | none           | 3.12 / 9.88             |
| Crowd 2 | 9.5  | 5.7    | 102.0 / 188.1      | 24.25       | 63%  | 40      | 28.5           | 13.63 / 40.45           |

All 41 players joined each crowd run with no disconnect, and all 40 clients stood in view every second. The GPU took 4.6 to 5.0 ms more with the crowd in view. The main thread took about 66 to 78 ms more, which on this server holds the crowd's own processes as well as the page's work.
