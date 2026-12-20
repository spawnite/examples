# The home

A home is what a player builds inside a lantern's light in Last Light: floors, walls, doorways, doors, window walls, gable roofs, gable ends, stairs, fences, gates, torches, garden beds, a chest, a crafting table and the two kilns. The low wall and the single-slope roof are off the menu, `palette` in `src/home/palette.ts`, and stay registered, so one a save kept still stands. Its pieces are prefabs on the engine's [building kit](https://wiki.spawnite.com/engine/structure/building/), and the home's rules sit in the kit's hooks. The code lives under `src/home/`.

## Build with the hammer

Every keeper's character carries a hammer, the starting kit's tool: a character with a bag and no hammer gets one. The hammer sits on the hotbar's tools group, on 5 from the start kit. The slot's key takes it in hand or puts it away, and on a phone the Hammer button does from whichever slot holds it. One tool is in hand at a time: taking the lantern out puts the item in hand away, and taking an item in hand puts the lantern away. While the hammer is in hand, every page draws it in his right hand, closed round its haft, once a gun's stow or a tool's return has left the hand. It rides the clip that plays, `src/woodsman/KeeperHeldProps.tsx`.

While the hammer is out, the edge of the lantern's light shows, `readHomeEdge` in `src/lantern/homeEdgeRead.ts`. A small red ring marks the post while the post is the reason a piece is refused.

A piece may stand anywhere in the light but on the post itself. On the post's storey, no piece comes within 0.8 m of the post's centre on the ground plan, `postClearMetres` in `src/home/rules.ts`, so the post and the lamp on its 0.5 m arm stay free and a hand reaches them. A piece whose underside stands over the post's cap, 2.4 m up, such as a floor on a wall's top or a roof, may stand over it, so a post at a room's middle leaves no hole in the floor above. A floor's board reaches a quarter metre under its plane. A floor aimed through the post itself is refused with the same line and ring on the page.

### The wheel

Holding the right mouse button opens the build wheel at the screen's centre, `BuildWheel` in `src/home/BuildWheel.tsx`, the way Rust's building plan opens its piece wheel (from memory). The pointer's travel from the centre aims at a slice, past a dead zone, and letting go over a slice takes that piece in hand. Letting go outside the ring picks nothing and closes the wheel. A quick press and release that never leaves the dead zone, within a quarter of a second, `wheelTapSeconds` in `src/home/wheel.ts`, leaves the wheel open for a left click, and Backspace, or a gamepad's B, closes it. A wheel left open so shows "Hold the right button and release on a piece" under its ring, `wheelTapHint` in `src/home/wheel.ts`. A right press there holds it again, and its release picks what it points at or closes it on nothing.

Three tabs, Build, Stations and Yard, change with the mouse wheel or 1 to 3. A tab lists the kinds whose kit row names its group, `palette` in `src/home/palette.ts`. The structure comes first: the floor at the wheel's top, then the wall, the doorway, the window, the door, the stairs, the gable roof and the gable end. The crafting table, the kilns, the chest and the torch follow, then the garden bed, the fence and the gate. The strip and the brackets keep the same order.

Each slice draws the piece's picture, its name, and its cost or the lantern level it waits on. The hub names the piece the pointer is on, its cost against what the player carries, and what a release does. The door's cost is its share, and the hub says where a door goes. A locked piece can be aimed at to read why, and a release keeps the piece in hand.

A piece the player cannot pay for can be picked, as in Rust: its preview shows, the line under the crosshair says what is missing, such as "Can't place: Need 12 more wood", and the room refuses the placement with the same line. A locked piece is never taken in hand, by the wheel, the piece sheet or the piece keys. A press of play's left button held while the wheel opened and shut acts on nothing. The hub's lower chip turns the hammer to taking down. From the level that grants blackwood, its upper chip switches the facing between wood and blackwood. While the wheel is open, the world blurs and takes no click, and the wheel takes only its own keys. `src/home/WheelPresses.tsx` reads the pointer. A phone's piece sheet holds the input the same way while it shows: the walk goes on, no other key, prompt or button acts, and its Close button, Backspace or a gamepad's B shuts it.

### Placing and taking down

A see-through preview of the piece in hand stands where the player aims, facing the way it will stand: blueprint blue where it may stand, and red with hatching where it may not. The preview draws the piece's own models, `pieceModels` in `src/home/PieceViews.tsx`, the same models its placed view draws, from `src/home/HomeTool.tsx`. A wall's preview shows its first draw of boards, where a placed wall picks one by its place. A line under the crosshair says "Can't place:" and why, or where to build while the aim meets nothing, so a refusal reads in words as well as in colour.

Where a click acts the line stays empty, since the strip at the foot names the click. On a touch screen the line reads in the strip instead, since the screen's buttons stand under the crosshair. The preview draws a second, fainter pass through the ground, grass and placed pieces, so a piece half sunk in a slope still shows whole, and it draws a little toward the camera, so it never flickers against a placed piece it meets. While the hammer aims, the lantern's own prompt hides and its key opens nothing, `LanternPrompts` in `src/lantern/LanternPanel.tsx`. A chevron on the ground marks the front of a chest or a kiln, the side its lid's lock or its mouth faces.

Each click sends its piece at once. The page keeps a click pending for its own cell, so a row of walls goes down as fast as the clicks. A refusal the room sends is kept for that piece, place and turn, and a click there asks nothing. It lasts until the room's state changes, a step of the player's character included, or 4 s pass, `roomRefusalSeconds` in `src/home/HomeTool.tsx`, and 1 s for a refusal of the command itself, such as one sent too fast.

In take-down, the aimed piece turns orange with an amber outline as it stands, an open door's leaf open, or red and hatched where the room would keep it, and the line under the crosshair shows the room's reason. It also shows faintly through whatever stands in front of it.

A floor rounded down to its level can lie up to 0.25 m under the ground it stands on. So where the aim meets the terrain first, take-down aims the first piece behind it whose hit lies under the ground at its own spot by at most 0.3 m, `pickTakeDownHit` in `src/home/aim.ts`. A hit is the terrain where it names the ground's entity and lies within 2 cm of where the ray meets the Landscape's surface alone, `findGroundHit`. Scenery in the way, such as a rock, stops the aim, and so does a second hit on the ground or a piece that stands over its own ground past a crest. Scenery baked into the ground and met within 2 cm of its surface is the one case read as the terrain.

A placed piece lands with a wooden thunk and a taken-down one with a clack of loose boards, played where the piece stands for everyone within 30 m, as other world sounds are, `HomeSounds` in `src/home/HomeSounds.tsx`. Only a player's own place or take-down sounds, never a room path or a piece stored by the night's sweep. The pair is set in one file, `src/home/hammerSounds.ts`, beside two more candidates of each under `public/assets/sounds/`, all CC0 cuts that `scripts/sounds/home_sounds.sh` rebuilds.

A strip at the bottom of the screen shows the piece in hand, its cost against the bag and the keys, `HammerStrip` in `src/home/HomeView.tsx`. Each key fades once the page has placed five pieces and has shown that key for 5 seconds, as Fortnite fades its build hints, so a key first met later, such as R on a stair, still shows. A key the build guide points at, or one barred where the hammer aims, stays, `src/home/hammerHints.ts`. The top right reads "Home pieces 42 / 150", the home's count against the most a home holds, as the room sends it, read through `readPieceAllowance` in `src/home/allowance.ts`. It shows only while the wheel is open or from 80% of the most, where it turns amber.

| Input                | Mouse and keyboard                                                                 | Touch                                                   |
| -------------------- | ---------------------------------------------------------------------------------- | ------------------------------------------------------- |
| Take a piece in hand | Hold the right button, let go over a slice                                         | The Pieces button's sheet                               |
| Step the piece       | [ and ] step through every piece on the menu                                       | The sheet's rows                                        |
| Turn it a quarter    | R, on a piece a turn changes                                                       | The Rotate button, or Turn the hinge for a gate         |
| Turn a placed piece  | R in take-down, on a piece a turn changes                                          | The Turn button, or Turn the hinge for a door or a gate |
| Build or take down   | Y, or the wheel's hub                                                              | The Take down button                                    |
| Wood or blackwood    | The wheel's hub                                                                    | The sheet's Facing button                               |
| Act where it aims    | A still left click                                                                 | The Place button                                        |
| Back out             | Backspace closes the wheel. T steps back from take-down, then puts the hammer away | The Done button                                         |
| Put the hammer away  | 5                                                                                  | The Hammer button                                       |

The menu's pieces step with a wrap from the last to the first. A piece taken in hand starts unturned, and the piece and its turn stay for the next click. A chest or a kiln faces the player as the player aims it, the way Minecraft's chest and furnace face the player who places them (from memory), and each press of R turns it a quarter from there. A large kiln keeps the same cells whichever way it turns. The keys are placeholders. The kit's own tool keys, R and X, are dropped with `controls()` in `src/game.ts`, since the lantern's tool holds X. R is the guns' reload, which the hammer in hand reads as a turn.

## The grid

A cell is 2 m across and half a metre tall. A floor or a roof is a 4 m block of two by two cells, and a wall stands on any 2 m line, so a wall can split a floor down its middle. A storey is six levels, 3 m, as Rust and Valheim size a home, and a low wall is half a storey, 1.5 m. Half-metre levels let a floor on a slope step half a metre, not a storey. The arithmetic is in `src/home/layout.ts` and matches the kit's own; where the hammer puts each piece from the aim is `aimPiece` in `src/home/aim.ts`.

Aimed at a floor's top within 1 m of its edge, a floor goes on the block beside it past that edge, and further in it stays on the block under the crosshair. A roof aimed at a floor's top goes on that floor's block a storey up, where its walls' tops hold it. Aimed at the upper half of a storey-tall wall's face, a floor or a roof takes the wall's top on the block on the aim's side, since a camera on the ground never meets that 0.2 m top. From outside a room, aim at the far wall's inner face to roof the room.

A floor aimed at open ground takes the lowest level whose plane stands at or over the ground under its middle and every corner, less 5 cm the boards' grain shows through, `liftOverGround` in `src/home/footing.ts`. So a slope buries no part of it, wherever on the block the crosshair is, and its footing fills the low side. The preview shows that level. A floor whose footing would reach more than 2 m under its boards at a corner is refused with "The ground is too steep here".

The level holds on a bank of the terrain too steep to count as a top, though not on a rock's face. On flat ground the floor's top stands from 5 cm under the ground to 0.45 m over it. A floor aimed at a placed floor's top keeps that floor's plane, and one aimed low on a wall's face takes the face's level there. A standing floor never moves: the rule places new ones alone.

The room refuses a player's floor the ground would cover: one whose top lies more than 5 cm under the ground at its middle and every corner, the points its footing reads, `isFloorBuried` in `src/home/footing.ts`. The hammer never offers one. Where the ground would cover the floor it aims, such as beside a floor on rising ground or low on a wall whose base sank into a slope, the floor goes up to the lowest level the ground leaves it seen at, `liftOutOfGround`. A floor saved before these rules keeps its level, since a loaded save is not judged, and take-down still aims it under the ground.

## Where a piece may stand

One function, `judgeHomePiece` in `src/home/rules.ts`, judges a piece on the page for the ghost and on the room before anything is paid, inside the kit's `checkPlace`. After the kit's own refusals, such as `occupied` for a slot another piece holds or `blocked` where something stands, the home refuses a piece for these reasons:

| Refusal             | The command's answer                                               | The piece would                                                                       |
| ------------------- | ------------------------------------------------------------------ | ------------------------------------------------------------------------------------- |
| `outside-light`     | `not-allowed`                                                      | Stand partly outside the light of the group's lit home lantern.                       |
| `level-too-low`     | `invalid`, "Your lantern needs level"                              | Need a level the group has not reached.                                               |
| `unsupported`       | `invalid`, "Nothing holds it up"                                   | Stand on nothing.                                                                     |
| `too-steep`         | `invalid`, "The ground is too steep here"                          | Be a ground floor whose footing would reach past 2 m, as the next sections say.       |
| `roof-unheld`       | `invalid`, "A roof rests on walls"                                 | Be a roof with no wall's top under it, nor a gable roof it may rest on.               |
| `too-few-materials` | `no-resource`, `"Need N <material>"` or `"Need N more <material>"` | Cost more than the bag holds.                                                         |
| `large-kiln-built`  | `invalid`, "Your home has its large kiln"                          | Be a second large kiln on the group's home's land.                                    |
| `post-clear`        | `invalid`, "Keep the lantern's post clear"                         | Reach down into the post's storey within 0.8 m of its centre, to its nearest point.   |
| `too-high`          | `invalid`, "Homes build up to two storeys high"                    | Stand past the second storey, as the next list says.                                  |
| `stairs-too-high`   | `invalid`, "Stairs start from the ground floor"                    | Be stairs whose low end stands more than 1.5 m over the ground.                       |
| `night-under-way`   | `not-allowed`, "Wait for your home's night to end"                 | Be placed or taken down from the bell's admission to the night's settlement.          |
| `retired`           | `invalid`, "This piece is no longer built"                         | Be a low wall or a single-slope roof, off the menu and kept so a saved one stands.    |
| `roof-blocked`      | `invalid`, "A tree or rock is in the roof's way"                   | Be a roof whose model, eaves and ridge included, meets a trunk or a rock.             |
| `buried`            | `invalid`, "The ground would cover it"                             | Be a floor the ground stands over by more than 5 cm at every point its footing reads. |

A player's piece also meets the post's clear space, height, night and buried floor rules. The room's placement judge checks support, footing and scenery in a roof's way for every placement. Restoring a checkpoint brings back pieces that were standing as saved, and a sleeping piece checks its site before it wakes, so a saved floor the ground now covers, or a piece that slept near the post, still returns where it stood. The height rule in `src/home/height.ts` reads the terrain at each corner and the middle to find the lowest point under the piece.

- A floor's base stands at most 4.5 m over that ground: one storey and the 1.5 m a wall may sink into a slope. On a hillside an upper floor also passes level with a floor beside it that passes on its own ground, one block out and no further.
- A wall, a doorway, a door, a window wall, a fence, a gate, a torch, a garden bed or a station stands at most 4.5 m up, or on a floor at its level that passes.
- A roof's or a gable end's base stands at most 7.5 m up, or over a floor that passes a storey below it. A gable's peak is not measured.
- Stairs' low end stands at most 1.5 m up, with no reach from a floor.

So flat ground gives a ground floor and one upper floor, and never a third. The building kit's own clearance measures a piece's block alone, so a roof's eaves and ridge are checked against the trees and rocks beside it here.

### The land is cleared

A planted home clears [its land](lantern.md#plant-a-lantern) of gathering nodes other than large trees. It also clears young spruces. Nothing gathered stands or grows back there. An ore or sulfur rock on the land stays whole and solid, as cover, and takes no pick until the home packs, when it renews at the next dawn as before.

The page that sees the planting plays its sound, iron struck into earth and a flame catching, and runs a ring of embers out from the lantern to the land's edge over about 2 s. Each young tree burns down into its foot as the ring reaches it, over about 0.42 s, with a puff of embers, so the nearest goes first. The ring and the burn share one clock, the planting's beat in `src/lantern/sweepBeat.ts`. A page that did not see the planting, after a resync, or with less motion asked for, draws the land cleared. Members see a faint line, two screen pixels wide, on the ground where the home's light ends by day. It fades as the lamp's light rises, where the light's own edge on the ground takes over, and stays at any hour while the home's light is out, with no pool's edge in its place. With the hammer out it stays brighter at every hour, as [building with the hammer](#build-with-the-hammer) says. The room clears collision as soon as the home stands.

The large trees stay solid and fell as [the gathering page](gathering.md#where-the-nodes-stand) says. A tree felled there stays a stump while the home stands, and the dawn after the home packs stands it again. The room and pages read the same home lanterns to determine the clearings. `src/gathering/clearing.ts` holds the rule. The 16 m cutoff for large trees, the ring's and the burn's timing and the edge's look are provisional for the play check.

A piece on the home's land carries a link to the home, `findPieceLantern` in `src/home/settle.ts`. The design calls for each home to have its own share of the piece limit.

A piece stays where it stands, but turns there. The kit's storage is refused, and its move only turns a piece on the cells it stands on, as Rust's and Valheim's hammers rotate a placed piece in place. R in take-down sends that turn for the aimed piece, and the strip shows "R Turn", or "R Turn the hinge" on a door or a gate, only while the player may turn it. `readTurnMove` in `src/home/kit.ts` picks the turn by the room's own judge: the first of a quarter, half round and a quarter back that keeps the cells and that the room would take. A door's or a gate's quarter would leave its edge, so its hinge swaps ends half round.

The room judges a turn in `judgeTurn` in `src/home/kit.ts`:

- **Who:** only a player of the lantern's group, and not while the home's night runs, as a take-down. A chest with things in it still turns.
- **Where:** a move to other cells is refused with "A piece turns only where it stands", and a turn of a wall's kin, a fence or a torch with "It stands the same every way".
- **Support:** the turned piece must be held up, read by the rules standing pieces keep, as a take-down reads them, so a saved chest on a single-slope roof still turns. Stairs are the exception: a turn gives them new ends, so those are judged as new stairs' ends, held by the ground or a deck under the whole low end, or by a deck at their top over every cell past the high end. A roof's eaves must clear scenery. A turn that would drop a piece it holds is refused with "Turning it would drop what it holds", such as a gable roof turned off the ridge its neighbour rests along.
- **Only the angle:** a move that keeps the angle, or asks another facing such as blackwood, is refused with "A turn changes only the way it faces".
- **What it keeps:** a door or a gate keeps its state, open or shut, and every piece its contents. A turn costs nothing.

Only a player of a lantern's group takes a piece in that lantern's light down, and not while the home's night runs.

## How many pieces a home holds

The room counts each home's pieces by its lantern, in `src/home/allowance.ts`, through the building kit's count by scope: the kit's `scopeOf` option names each piece's lantern, and the kit counts each placement inside its own transaction. So a second placement of the same step is judged with the first counted, and a refused placement puts the count back. A piece whose lantern link is laid is rescoped at once, and one whose link changes or goes is rescoped at the room's next count write, since a change hands its listener no authority. Standing pieces, pieces the night holds and stored pieces all count. The building kit's own cap for each player is off.

- **A home holds at most 150 pieces,** `homePieceMost`.
- **The valley holds at most `valleyPieceMost` pieces,** 8,000, a measured row of the room's tick. The kit's own `maxPieces` is the same constant, so nothing is placed past it.
- **Every seat keeps room for a home's first 40 pieces,** `homePieceFloor`. Each seated player and each empty seat of the room's `worldPlayerCap` reserve 40 pieces. A group's home credits its first 40 pieces against one of its seated members' reserve. So a member who stays keeps the home's start, and a member who leaves, whose home stays with the group, still has room to plant and build a first 40 pieces. The reserve also keeps 40 for each of `rejoinReserveHomes` homes, 10, for members who left and come back while their homes sleep.
- **A home past 40 builds only while the free room is more than that reserve.** Above its floor a home is first come, first served, except while a returning home's batch or room wait holds the valley. A home under its floor builds while anything is free.

The cap judges a player's placement in the kit's `checkPlace`, on the room before anything is paid, and on the page from the room's last word for the ghost. A tool's placement, which no player makes, is counted and passes a home's 150 and the seats' reserve, but never the valley's most. The room writes each seated player's `HomeAllowanceTrait`, their home's count and what its next piece meets, in the step a piece, a lantern, a group or a seat changes.

| What the next piece meets | The player reads                                                  |
| ------------------------- | ----------------------------------------------------------------- |
| `home-full`               | "Your home is full: 150 of 150. Take one down to place another."  |
| `nearly-full`             | "The valley is nearly full. Homes past 40 pieces wait for room."  |
| `valley-full`             | "The valley is full. New homes build as room frees."              |
| `no-room-yet`             | "The valley has no room yet. Your first 40 pieces wait for room." |
| `returning`               | "A returning home is still standing. Wait for room."              |

A home under its floor never reads that the valley is full. It meets `no-room-yet` only where players who left keep homes standing and a new player takes the seat. In a full valley the kit's own wall refuses first, `world-full`. The hammer reads it by the home's count the room last sent: `home-full` at 150, `no-room-yet` under 40 and `valley-full` between. Before the room's first count it reads the kit's own line. Each line holds at most the 64 characters a command's refusal detail allows.

A player who respawns at a lit home stands at the edge of its light, never at the post, as [the Deep's page](deep.md) says, so walls round the post never box a player in.

## A home that sleeps

When the valley's room falls under `sleepStartRoom`, 800 pieces past the reserve, the room puts the longest-absent home to sleep, then the next, until the room is back at `sleepStopRoom`, 1,600. The numbers are in `src/home/room.ts`, and the rule in `src/home/sleep.ts`. A home sleeps only once its last member left more than `sleepGraceSeconds`, 15 minutes, ago, and never in its night, while a piece of it is still away from its night, or as a scene's fixture. A home folds `sleepPiecesPerStep`, 12, pieces a step.

A sleeping home's pieces fold into one record kept on the room alone, `DormantHomeTrait` in `src/home/traits.ts`, saved under `dormantHomes`. Each entry holds the piece's prefab, its pose and each part its saves keep, a door's state, a chest's stacks or a kiln's queue, at its save's version. Dependants fold before their supports, so every batch leaves the remaining pieces held. The lantern, its land and its tank stay, and no sleeping piece collides, draws, streams or counts. An open sleep pass keeps its stop mark through a restart or a gap while the next home is still in its grace. A record keeps at most `dormantPieceMost`, 150, sleeping pieces, and lowering that number strands every longer record as unreadable. If replacements later bring it to that limit, its remaining pieces stay standing and the sleep pass looks for another home.

A home stands again once one of its members is in the world, level by level from the lowest. On each level, each floor that holds a chest, a kiln or a crafting table stands first, with what it holds. Then come the other floors, the walls, the roofs and the other pieces inside. So a home held at its first 40 keeps its stock and a table that crafts, since a roof still asleep over the table counts as its cover.

The kit judges each piece as it stands, so a piece whose support has not stood yet, such as stairs held only at their top, waits a check. A valley shares a budget of at most `wakePiecesPerStep` pieces per step, rotating among returned homes under 40 first, then those above. A separate check budget lets blocked pieces keep retrying while ready pieces use the batch. A home with a night underway waits until its sweep has returned. A returning member enters the same queue after a room restart; already standing pieces load as usual.

A returned home's first 40 bypass the reserve, never the valley's hard limit. The rest stand while the valley has room past the reserve, up to the home's limit of 150 pieces. While a returned home stands its next batch, or waits for room before its first 40 stand, no home can place past its first 40, and its bell cannot ring. Past its first 40, a piece waiting only on the valley's room, a body, another piece or support holds neither the other homes nor the bell, since the valley's room can stay short for as long as other players stay.

The building kit checks the saved site's slots, support and clearance as it does for placement. Before a piece wakes, the room also checks its solid boxes at the saved pose against the characters' current capsules, after respawns and teleports and before movement. A saved-open door skips its leaf and still checks its frame. A character or piece in the way, missing support, the home's second large kiln or a full valley leaves the piece asleep. Anything depending on that support also waits. The room checks again on the home's next turn. A member can move away, take down a blocker or put back a wall to let the piece stand. The piece returns at its saved pose, with its open door still open. A legacy piece returns when its site passes, even after the hammer stops offering it.

While pieces wait, the room writes `HomeReturnTrait` on the lantern: how many wait and why, the valley's room, the home's limit, something in the way or nothing to hold them up. The lantern window shows it to the home's members as one line, such as "12 pieces wait to return: the valley has no room yet", `ReturnLine` in `src/home/ReturnLine.tsx`. The trait is not saved. The dormant record keeps the distinct pieces that waited, so the room's finished-wake log counts each by reason, even after a restart.

A dry pack reads the sleeping record directly, without standing its pieces. It returns materials and furniture contents, including the kilns' burnt outputs and unburnt inputs, just as a standing piece's pack does.

If the room cannot read a sleeping record, it leaves the whole record as it was. A wake reads it again once the record changes or the room restarts, and every pack request reads it again. Its owner reads that the home cannot return or pack right now, and that it is not their fault. Other homes continue to wake and pack. The owner can gather and build in their existing land under the usual caps, but cannot plant a second lantern or leave as its last member until the record can pack. The room logs the unreadable record once in its lifetime.

## What holds a home up

- A wall, a low wall, a gable end, a doorway, a window, a door, a fence or a gate stands on a floor beside its line, on the ground, or on a wall below it. Nothing stands on a gable end's peak, a fence's rail or a gate's top.
- A floor rests on the ground, or on a storey-tall wall's top along one of its edges or its middle line. A roof rests only on such a wall's top: a roof needs walls. A gable roof rests on a low wall's top too, since it carries no floor, and nothing stands on it. A gable roof also rests on the next gable roof along their shared ridge where a wall holds that one, one block out and no further, so the middle roof of a row of three stands with no wall under it. Either may also reach one block out from a floor that rests, and no further, and a piece a save kept reaching from a single-slope roof stays.
- New stairs stand on the ground under every cell of their low end, on a floor under every cell of their low end, or reach a floor a storey up that covers every cell past their high end. Ground or a floor that meets part of an end holds nothing. Stairs a save kept stand on any ground under their low end, a floor under their whole low end, or any floor past their high end, as they were placed.
- A single-slope roof holds no new piece. A piece a save kept on one stays.
- A torch, a chest, a kiln, a crafting table or a garden bed stands on a floor or the ground.

When a piece goes by a room path (`demolishPiece`), every piece of the home left standing on nothing falls after it, as `settleHomes` in `src/home/settle.ts` does on the room. The rules over the records are `src/home/structure.ts`, with the ground asked by a ray that meets anything fixed that is no piece.

## Taking a piece down

Only a member of a lantern's group takes a piece in that lantern's light down. A door comes out of its doorway instead, as [Doors](#doors) says, and the plain take-down refuses it with "A door comes out of its doorway". One pure function, `findHomeTakeDownRefusal` in `src/home/takedown.ts`, runs through `homeBuilding.checkAccess` on both the page and the room. The page reaches it through `findRemoveRefusal` (and through `readTakeDown` for callers that also show the formatted refund), while the room runs it on `building.commands.remove`, so preview and room always agree:

- **Full refund:** taking a piece down returns its full material cost (for its facing) to the player's bag inside `onPieceRemove` (`handleHomePieceRemove`). What reached the bag shows on the game's gain line, such as "+16 Wood", as a gathered item does. Any material that does not fit in the bag drops at the player's feet as persisted, expiring material chunks (`layChunks` in `src/gathering/chunks.ts`), and `RefundDroppedEvent` shows `"Bag full. Leftover materials dropped at your feet."` in `HomeRefundNotice`. Room paths (`player === null`), including `packHome`, keep their own refund or cascade path and never pay twice.
- **Support veto:** taking down a piece that leaves another standing piece unsupported is refused with `"Take down what it holds first"`. Nothing falls silently when a player removes a piece.
- **Contents:** taking down a chest or a kiln that holds any stored stack or queued burn is refused with `"Empty it first"`. Live storage and queue traits win where present, and `HomeLoadedTrait` replicates loaded state to pages viewing a closed station so `findRemoveRefusal` and `readTakeDown` show the refusal before the click.
- **Night lock:** no player take-down runs during the home's night (`"Wait for your home's night to end"`), gated through the `isHomeEditLockedForNight` seam in `src/home/takedown.ts`. A piece still returning from a finished night sweep answers `"Wait for this piece to return"`.
- **Refusals in words:** `readHomeRefusalLine` in `src/home/refusals.ts` gives every placement and take-down refusal one short line, and missing materials name the material and how many more are needed (`"Need 4 Wood"`, `"Need 2 more Wood"`). See [the playtest actions page](playtest.md#the-home-and-the-night) for the Play tools take-down action.

## Doors

A piece holds no health, so no hit wears it down: a piece goes only when a player takes it down, or when what held it up goes.

A door goes into a standing doorway of the player's own home, as Rust's does, and nowhere else. With the Door picked, the ghost is the door's leaf alone, `ghostModels` in `src/home/PieceViews.tsx`. It stands in the first doorway along the aim within 1 m of its opening, short of anything else the aim meets first, in the hammer's reach before one out of it, and an aim through the opening finds it too. A press swaps the doorway for the door in one step, `fitDoor` in `src/home/doorFit.ts`, for the door's share alone, `doorShare` in `src/home/pieces.ts`. Aimed at anything else the aim meets, the leaf shows refused with "A door fits a doorway", and the wheel's Door entry carries the same line. Aimed at a doorway that has its door, it reads "This doorway has its door". The room judges the fit as the ghost does: another home's doorway, one out of reach and one with its door are refused there.

A door keeps its doorway's place, turn and face, wood or blackwood, and the home's count. A door's cost is its doorway's in that face with the share on top, so the share is the same whatever the face. In take-down, a press on a door takes it out, `takeDoorOut`: its doorway stands again, the share goes back to the bag, and what the door held stays held. The hammer's sound plays for a fit and a take-out, from `DoorSwappedEvent`, since the kit's swap names no player. The doorway then comes down like any piece. A door that a save, a play tool or a sleeping home stands, stands as a doorway with its door in it.

A door and a gate open and close with E for a player of the lantern's group alone, and an open one lets anyone through. The leaf swings on a damped hinge, fast at first and slowing into its stop, most of the way in a third of a second and at rest within half a second, never past it: `stepLeafAngle` in `src/home/leafSwing.ts`. The swing is a look alone: the opening lets a player through from the step it opens, and bars the way again from the step it shuts.

In take-down, R turns a placed door or gate half round where it stands, which swaps its hinge as below. R in hand on a gate faces its other side out on the same edge, so it opens the other way, and R again turns it back: the strip names the key "Turn the hinge" then. A door in hand takes the turn of the doorway it goes into, so R offers no turn on it, and its hinge turns once it stands. A wall, a low wall, a doorway, a window, a gable end and a fence read the same from both faces, so R does nothing on them, and the strip and the touch buttons offer no turn. A log wall picks the same draw of its logs whichever way round it stands, `readWallDraw` in `src/home/draws.ts`, so one placed flipped before keeps its twin's logs, turned half round.

## The night's sweep

A rung night takes its home for the night: the pieces linked to its lantern alone, so a neighbour's home inside the column stands. An edge runs out from the lantern's foot over the home's beat of [the night's arrival](night.md#the-nights-arrival), `homeFadeAfterSeconds` and `homeFadeSeconds` in `src/home/fade.ts`, out to the night's column. Every night reaches its column's wall, the lantern's light plus `firstDuskReach`, as [the bell's own dusk](night.md#the-bells-own-dusk) reads it, `readFadeRadius` in `src/home/fade.ts`. When the night ends, held, lost or retreated, the edge starts back in at the siege's `endedAtSeconds` and runs over the first half of its column's draw back, `columnLeaveSeconds`, 5 s. A first dusk's sweep never runs past its dawn's end, so the home returns as the dark leaves. A Pine siege sweeps nothing.

- **The rules:** `sweepHomes` in `src/home/fade.ts` keeps one `HomeFadeTrait` entity a night, on every page. Each piece the edge passes takes `HomeGoneTrait`: its body meets nothing, so players, creatures and shots pass through, and it loses its prompt and its place as a target. It keeps its wall mark, which a night's route reads past while it is gone. A piece the room places inside a standing sweep, such as a play tool's, goes in the step it stands, and a player places none until the night is settled. A character standing on a piece falls as it goes, from a high home's roof too. The game has no fall damage, and a fall the sweep causes stays exempt from any it gains. A chest and the kiln cannot be opened, and nothing in them changes: a kiln's burn waits, and its input has the time it had left when it returns, a restart while it was gone included: `KilnRecordTrait.heldAtSeconds` keeps the second it went. The lantern stays, and its tables take no new order.
- **The return:** a piece the edge passes on its way back stands as it stood, a door open or shut as it was. `returnHomes` returns it in the physics phase, after every rule's respawn and teleport and before the players' characters and the creatures move. Every character is checked, a player's or a creature's. One whose capsule, crouched where it crouches, meets a returning piece is moved once, to the nearest place within 1.5 m clear of every returning piece and of the world: off a corner, out of a side, onto the top or under it. A character that already fits stays put. Where no such place is clear, the piece stays gone and passable until the character steps out, and returns the next tick. `HomeHeldTrait` marks it meanwhile, so every page draws it gone.
- **The dawn line:** in the step the home's last gone piece returns, the room tells each member connected to the room once, with `HomeStandsEvent` from `tellHomesStanding` in `src/home/dawn.ts`. A seat held for a rejoin is not told. Their pages play one short sound and show "Your home stands again" in the top's news row for 4 s, `src/home/HomeStandsNotice.tsx`. An event keeps no record, so a page that joins after the return shows nothing. A home that wakes from its sleep is restored by its own pass and sends no line.
- **The first bell's line:** at the first night of a player's own home with a wall, a doorway, a door or a window wall, the lesson line reads "Your home returns at dawn. Chests keep everything." A player helping at another home's night is not told. It shows once for each player, as every lesson does.
- **The look:** each piece dissolves behind a narrow line of embers, cut by a smoke noise, from `src/home/fadeLook.ts`. The ground inside the night's own edge, which runs ahead of the home's, turns to the night's ground of [the night's arrival](night.md#the-nights-arrival), and the grass and small growth part. A page's `?homeFade=` picks another look, `smoulder` or `death`, for a play check.
- **The cost:** each tick of a night the room reads the ringing lantern's own pieces, listed once at the bell, and a piece linked to it later joins the list. Pieces taken in one tick go in the order the world holds them, the order a return meets them in. A taken piece writes its body once, whatever its colliders. On a page one frame callback, `HomeFadePieces`, draws every piece's fade. It reads the kilns, the pieces still to warm, the held pieces, those drawn other than whole and those a standing sweep's lantern owns, and hears each change of a piece's link. A standing home keeps drawing in the engine's static merge. A piece wears its materials' twins only while the edge crosses it, and draws nothing once the edge has passed. The twins and the night's ground are compiled at load, so the first bell builds no program.

## The chest

A chest, the group's communal store from level 2, holds 12 stacks. They live in the engine's [storage](https://wiki.spawnite.com/engine/behaviours/storage/), which reaches the pages of its openers alone. Once the group of the lantern whose land it stands on reaches level 5, the ladder's larger chest, every chest on that land holds 24. A player of the lantern's group presses E on it within 3 metres to open it in the inventory window beside the bag. A press from anyone else opens nothing, and the room tells that player "Only its lantern's keepers open it" with `OpenRefusedEvent`, from `src/inventory/openRefused.ts`. The session closes once the player leaves the group or walks away. A drag, a Shift-click, Take all and Store all move stacks either way. The hammer is not `storable`, so it stays with its keeper.

A player must empty a chest before taking it down (`"Empty it first"`). A room path that demolishes a chest drops its stacks as loot at its place. `ChestTrait` keeps the copy of the stacks the world's record reads under `homeChests`, in the shape it always had.

## The crafting table

The crafting table is a station from level 2 for 32 wood, `src/home/table.ts` and `src/home/tables.ts`. A home can have several tables. Each takes one 2 m cell under a roof or upper floor. It is the one place every recipe of [crafting](lantern.md#craft) is made but two: the bandage and the pick are made anywhere. It keeps what it makes, as the kiln keeps its charcoal, `src/home/tableWork.ts`. An order is paid for at the table, runs there with nobody near, and lands in its READY slots. Any member of the home takes from READY, and none puts in. The first hour's card teaches it as the first shelter, as [the first hour's cards](lantern.md#the-first-hours-cards) says.

- **Who places and cancels:** an order joins the table the player has open, else the one within 3 m. Only the member who placed an order cancels it, and it gives its inputs back to that member's bag.
- **READY:** 5 slots. A batch with no room there waits at the head, in red, and lands the moment a member takes something.
- **The clock:** the Unix second, as the kiln's, so a table works on through a closed room and a restart. A night's sweep holds it, and the head's batch has as long left when it returns.
- **A knockout** leaves a table's orders alone, since they are no cargo.
- **Take-down** is refused while the table holds an order or a stack, as a loaded kiln's is. A pack takes READY and what each unfinished order took into the packed lantern, and its embers back to whoever placed it.
- **The record:** `TableRecordTrait` keeps the stacks, the orders with who placed each, the next order's number and the second a sweep held it, under `homeTables` at version 1. A table saved before it stands empty. Pages read `TableWorkTrait`, its orders and what stands ready, and each player's own `TableCraftsTrait` carries their orders and what is ready to the first hour's card from anywhere.

The hammer checks for a roof before placing a new crafting table. The room checks again before spending any materials. A roof, gable roof or upper floor must belong to the same home and cover the table's cell 2 m to 6 m above its base. A roof returning after a night counts for placement. The table can start a new order once the roof returns.

A roof [asleep in its home's record](#a-home-that-sleeps) counts too, from the site it slept at, whatever keeps it asleep, such as a full valley or a wall taken down. A piece of another home is no cover. Without one, its prompt says "Place your crafting table under your home's roof" and the crafting pane "Needs a roof". Its prompt shows no key then unless the table has orders or something ready, which a press opens it to watch, cancel or take. With one, its prompt names what stands ready on it, such as "Rifle ready", else its tier, or the first hour's step made there, such as "Make charcoal rounds", which the tracker hands it through `useTableHint` in `src/home/tableHint.ts`.

A table of another group shows no prompt, and E on it does nothing. A player of its home's group uses it within 3 m, as the chest's rule says who opens one, and E on it opens it in the inventory window, as a chest opens. The room checks the cover, the reach and the night at each new order. Removing the roof leaves the table in place. Existing orders finish, but the table needs a roof for new orders.

Its tier follows its home's lantern, with nothing to pay: tier I from level 2, tier II from level 4 and tier III from level 7 on. Tier I makes the charcoal rounds and the single-shot rifle, tier II the recipes of levels 4 to 6, and tier III those of level 7 and later. Each recipe keeps its own level too. The pane names the tier, and each tier has its look, `home-crafting-table`, `home-crafting-table-2` and `home-crafting-table-3`. A tier whose model is missing wears tier I's.

From its home's bell to the night's end it takes no new order, and orders already accepted finish there. It opens again once it has returned and has a cover as the paragraph above counts one, which can be after dawn where a character stands in a piece's place. Until then its prompt says so, and the pane reads "Not back yet". The room keeps each table's cover on the table, `TableShelterTrait`, and reads it again only when a home's pieces or its record of sleeping pieces change, or the room's read finds that record whole, never each tick.

## The kilns

A home has two kinds of kiln, `src/home/kiln.ts`, built with the hammer. The small kiln opens at level 2 for 40 wood and burns one input at a time, and a home stands as many as its pieces allow. The large kiln opens at level 7 for 160 wood and 10 iron and burns three at once, and a home stands one: a second on the land of any lantern of the same group is refused "Your home has its large kiln". Its three mouths show a fire each while their inputs burn. Each recipe opens by the lantern's level, in either kiln:

| Input     | Takes             | Makes          | Seconds each | From level |
| --------- | ----------------- | -------------- | ------------ | ---------- |
| Wood      | 4 wood            | Charcoal       | 15           | 2          |
| Ore       | 16 ore and 4 wood | Iron           | 60           | 4          |
| Heartwood | 8 heartwood       | Heart-charcoal | 60           | 7          |

Each number is an estimate the economy run reads; the levels and iron's recipe are the design's. A kiln saved at a home that now stands at level 1 burns out what it holds and takes no new wood until level 2. The queue holds 30 inputs at most, started in the order they went in. A member of the home's group presses E on a kiln to open it in the inventory window beside the bag, within 3 metres of a small kiln's middle and 4 of the large one's.

The kiln's tab in the window's pane is INPUT over OUTPUT, as [the inventory window](../ui/style.md#the-inventory-window) lays it out. Both are slots of one storage: 3 of INPUT, one for each thing a kiln burns, then 4 of OUTPUT. The storage takes materials tagged `burnable` alone, so every move the window knows loads a kiln or empties it: a drag, a Shift-click, a tap on a touch screen.

- **In:** a stack dropped on any slot of the kiln goes into the fire by whole batches, and the rest goes back to the bag. Of 27 wood, 24 go in. Ore takes its wood from the bag, 4 wood a batch, which the lines under the slots say.
- **Out of INPUT:** a stack taken out leaves the fire by whole batches, the ones still waiting first, and an iron's wood comes back with its ore. A batch that was burning loses its time and never what it took.
- **Out of OUTPUT:** what the kiln made waits until a member takes it. Take all empties OUTPUT and leaves the fire alone.
- **What burns stays in INPUT,** counted with the rest, until it is charcoal. Its cell is lit and fills along its foot, and the line under it says when the next batch and the whole queue are done.

A kiln that takes fewer whole batches than were put in, or none, says why in the pane, to the member who put them in alone, with `KilnReturnedEvent`. Its queue or its OUTPUT is full, the lantern's level is too low, the bag has no wood for the ore, or the stack is less than one batch. An item it does not burn, such as blackwood, stays in the bag, and the pane says so and names what the kiln takes. The hint under INPUT names the inputs the home's level opens, such as "Drag Wood or Ore here from your bag."

The queue is the truth and INPUT shows it. Each step lays every kiln's INPUT from its queue before the window's moves. After them `takeKilnMoves` reads what changed in the slots and makes the queue match. With several members at one kiln, each gets back what their own bag put in, and what a full bag cannot take goes into OUTPUT.

`KilnTrait` holds the queue, the Unix second its first input began and, for the large kiln, the seconds after it each other burning input began, so what is done is read from the clock, as a lantern's tank is. Each input after the burning ones begins the second a lane comes free. The room lays what is burnt into OUTPUT once the next input's time comes, and the answer is the same however often the room steps, with nobody in the world, across a closed room or a restart.

`settleKiln` lays what is burnt by a given second, and `emptyKilnQueue` also puts what is unburnt among the stacks: packing a home runs it before it takes them. A player must empty a kiln of its stacks and its queue before taking it down (`"Empty it first"`). A room path that demolishes a kiln settles first and puts each unburnt input's parts back among its stacks so its loot carries all of it. See [the night's sweep](#the-nights-sweep) for how a kiln it takes waits. Every page reads the queue, so a lit kiln shows its fire in its mouth to every player near it, as Rust shows a furnace's.

## Costs and levels

`src/home/pieces.ts` holds each piece's cost in materials by item name, `Material.Wood`, `Material.Iron` and `Material.Blackwood`, and the level it unlocks at. Every number is a placeholder for the playtest. The level is the player's group's, its home's:

| Level | Unlocks                                                                          |
| ----- | -------------------------------------------------------------------------------- |
| 1     | Floors, walls, doorways, fences, gates and torches, in wood                      |
| 2     | Gable roofs, gable ends, doors, the chest, the small kiln and the crafting table |
| 3     | Window walls and stairs                                                          |
| 4     | The garden bed                                                                   |
| 7     | The large kiln                                                                   |
| 11    | Blackwood facing                                                                 |

A facing is the piece's variant, so a faced wall keeps one slot whatever it is faced with. The stone facing left with stone on 2026-11-21: a piece a record kept faced with stone reads as plain, `readPieceFacing` in `src/home/pieces.ts`. The spike row is no longer a piece: one a record kept loads as nothing, as the home's piece save in `src/home/save.ts` takes it out.

## What the world keeps

Each piece is one record in the world's own record, as the lantern's are, which the building kit's `buildingSaves` keeps, as [a piece's own state](https://wiki.spawnite.com/engine/structure/building/#a-pieces-own-state-and-its-size) says. `homeSaves` in `src/home/save.ts` keeps beside it the piece's link to the lantern whose land it stands on, the lantern's `LanternPieceTrait`, a door's or a gate's state and a chest's stacks. It keeps a kiln's OUTPUT and a copy of its queue under `homeKilns`, one record a kiln, and a crafting table's READY and orders under `homeTables`. A sleeping home's entry leaves an empty table's part out, so an older build that knows no such part still reads it. The game lists `buildingSaves`, `homeSaves` and the lantern's saves on `defineGame`'s `worldSaves` in `src/game.ts`. `test/home/save.test.ts` brings a home back in a world that lists them, and `test/world/restart.test.tsx` brings a cabin and its chest back in a restarted room.

## Its look

Each piece is a painted model the size of its colliders, from `models/home_kit.py`. The walls are round logs with their sawn ends showing, a low wall five of them, and the floors planks on sill logs. The single-slope roof is split shingles. The gable roof is two slopes of split shakes over boards and purlins, with a ridge log, a bargeboard up each gable and its eaves past the walls. Its shakes are stained by its home's owner, the planter of the lantern whose land it stands on, or the player who placed it where it stands on no lantern's land. `readRoofColor` in `src/home/look.ts` gives each owner one of `roofColors`, the same every time, and a roof with no owner the first. A game that lets a player pick a colour returns the pick there.

A chest, a crafting table, a garden bed, a torch, a fence, a gate or a kiln stands where its place puts it on the lattice, up to 0.6 m over the ground, and stands on a footing down to the ground under its lowest corner, at most 2 m. A kiln's footing is stone and the others' dark timber, and a gate's stands under its two posts alone, clear of its threshold. The piece and its collider keep their place, so what a player sees is what blocks them. A piece a floor, a roof or a wall holds, by the rules above, draws none.

A floor the ground alone holds stands on a timber footing from under its boards down to the ground under its lowest corner. The ground holds it where the terrain lies between 1.5 m over and 0.6 m under one of the support probe's points, the probe's own reach, `isTerrainHolding` in `src/home/footing.ts`. An upper floor, one a floor beside it reaches to, or one on walls draws none. A rock under a floor holds it up but is no ground for a footing, so such a floor draws none either, and neither does one a rock holds where its footing would reach past 2 m.

A floor whose footing would reach past 2 m at a corner is refused with "Nothing holds it up". The rule reads the ground at the same corners and middle its footing draws to, `isFootingTooDeep`. A wall that holds up a floor whose footing would reach past 2 m without it stays until the floor comes down, unless a rock of its own also holds that floor. A floor saved before the rule, which the ground alone holds, keeps that hold, so a floor beside it may still come down.

`TownFootings` in `src/home/GroundFoot.tsx` draws every standing footing across the town in two instanced batches, stone and dark timber, swapping only actively sweeping pieces onto temporary fade twins. It works the depths out again only when a piece or the ground changes.

A gable end is upright boards cut to the roof's slopes on a plate. The ramp draws open-riser plank stairs on notched stringers (`home-stairs`), the garden bed draws a raised timber crib with tilled loam and opaque crops (`home-garden-bed`), and the door and gate are planks. The fence has split rails, the torch post an iron basket and its flame, and the chest is darker oak boards under a rounded lid with iron bands, corners, handles and a lock plate.

The crafting table is a plank workbench, waist high, its open front the side a player stands at: a thick top, a back board of hung tools and a leg vice holding a board. At tier II its legs are banded in iron, an iron vice takes the leg vice's place, an anvil stands on its top and a shelf of iron stock tops the back board. At tier III its top and back board are blackwood with copper fittings, a crest rises over the shelf and a grindstone stands on its top. Each tier changes the bench's outline as well as its colour. [The props page](../model/props.md) names its files.

By day each roof, and each floor with 2 m or more of room under its planks, lights the room under it with a soft warm light, the sunlit ground's colour, which follows the sun's height and is out at night. `HomeStoreyFills` in `src/home/StoreyFills.tsx` reads the floor index in `src/home/storeyFloors.ts`, mounts fill lights only within 20 m of the camera, and updates them in one frame pass as cues. They draw alike at every quality level, so a character inside reads alike at each. Every still piece stands in the sun's cached shadow, so a roof shades its home at Low, which draws no live cascade.

The blackwood facing is the wood facing's logs stained near black. [The props page](../model/props.md) says what the wood wears.
