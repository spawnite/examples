# Gathering

Gathering is how a player in Last Light gets wood, ore, sulfur and the Deep's woods: from the forest's trees and ore rocks, and from the Deep's nodes past the line. Stone has left the economy: the forest's granite is scenery and is not gathered. What the player gathers goes into the character's bag, which the player's record keeps. The gathering's code lives under `src/gathering/`.

## Gather from a node

The player takes a tool in hand from the hotbar, as Rust's belt does, and a click swings it once. On a touch screen, the Fire button swings it. A swing at a node in reach gathers, and a swing with no node in reach strikes the air. A script swings at a node with `gathering.swing` and at the air with `gathering.swingFree`. A press while a swing or an equip is under way is dropped, so nothing repeats on its own, and there is no hold, no bar and no timer. The interact key and a tap on a swing node's prompt swing nothing. A click while the hammer or the lantern's planting is in hand swings nothing either.

A swing with the axe plays the keeper's chop, and a swing with the pick his pick stroke, low into the outcrop's face, on the chop's beat. The swing takes 1.2 s, and its hit lands at the strike mark, 0.52 s in, while the player stands within the node's reach with its tool in hand. The stroke then plays on into a recovery the next swing chains from, as [the props page](../model/props.md) says. Each hit throws chips from the bite, chops, shakes the tree and puts its share of the yield in the bag, as [what each stroke pays](#what-each-stroke-pays) says. The last stroke fells a tree away from the player and gives the rest. The trunk creaks as it tips, the crown rushes down, and the trunk hits the ground 2.2 s after the fall starts. It leaves a stump. An ore outcrop breaks on the pick's last strike.

What a stroke pays that the bag has no room for lies on the ground as chunks, as Rust drops a gather its inventory cannot hold, and the readout says the bag is full and the rest drops to the ground. A stroke's chunk lies at the node's foot on the player's side at once. The felling stroke's lie along the fall once it lands 2.2 s later, and a breaking stroke's round the stone at once. The player takes a chunk by walking over it, as Valheim picks up a drop, and anyone may take it. A chunk nobody takes goes after 10 minutes. A wood chunk lies as a metre of fallen log, an ore chunk as a few pale small rocks, and a sulfur chunk as three yellow pieces of the sulfur rock's broken block, each on the ground under it: `src/gathering/ChunkView.tsx`.

A trunk the axe fells takes a swing within a swing's reach of its bark: the chop's blade and the half metre a page may slide him, 1.39 m. Its bark is read at the chop's height, 0.6 of its drawn foot. The trunk takes a click there, and one from further off swings at nothing; the room still takes a walking player's swing 1 m past it, the engine's allowance for its lag. On a bark 0.56 m from the trunk's axis, that is out to 1.95 m from it. An ore rock and a sulfur rock take a swing within the pick's reach of their face, where its point meets the stone 0.32 m over the player's feet: the point and the half metre, 1.35 m. The face is read along the bearing from the rock toward the player's feet, from the whole rock's convex hull at every stage, so its thin side takes a nearer stance than its long side. The hull is the one the model's bake keeps in `src/models.json`, within 1 cm of the drawn mesh on the mean and 4 cm at worst at the point's height.

Where the rock stands lower than the point on that bearing, such as its last piece, or its uphill side on a slope, the point meets its top instead, and the body bends forward by up to 12 degrees to bring it down 17 cm. A rock's Interact sphere covers the possible stances round its whole block, and so round every smaller stage. The room, the page's click, the interaction's choice and the prompt read one reach on the player's side of the whole rock, `isStrikeInReach` in `src/gathering/strike.ts`. The point's contact, the chips and the solid stay the drawn stage's, so the stroke reaches a little short of a small last piece from the far edge of the reach. The room allows the same 1 m past it that the engine allows every press. `src/gathering/stoneFace.ts` reads the contact, and `src/gathering/rockPoses.ts` poses each rock for the page, the pick and the solid alike.

Over the chop the page turns his drawn body by up to 60 degrees and slides it by up to 0.5 m, so the blade meets the bark from any stance, and over the pick's stroke so its point meets the face, as Unreal's motion warping lands a melee strike. His character, the camera and the room's rules stay where they are.

The warp turns him to the node he aimed at. The player's page predicts the target as the player presses, so there the turn heads toward that node from its first turning frame. The room sends its target to pages that can see the character. A tree still standing as no node is read at its site's place, where the room's node then appears, so the turn moves nothing as it arrives. Once the warp has started to turn him, he keeps that node to the stroke's end, so a correction never slides him from one trunk to another. A swing at nothing turns him nowhere. A page that holds no target for the stroke turns him to the nearest standing node in front of him within the reach.

On the player's own page the blade bites the bark's face toward the camera, under the crosshair; another page has it bite the face toward him. The pick's point meets a stone's face toward his feet on every page, as the room's reach reads it. The warp follows the share of the stroke his legs hold, so a stroke over his gait turns and slides nothing under his walking feet. `src/gathering/bite.ts` holds the reach and the warp's bounds, and `src/woodsman/chopWarp.ts` the turn.

Where the warp slides him, his feet step rather than slide. Each foot stands where the stroke put it, then steps on a low arc to where the whole warp puts it, onto the ground's height there. The second foot starts lifting as the first comes down. The warp eases the whole step and each foot eases into its landing. At a trunk his body rises or falls with the ground. At a stone it keeps its height, which the pick's bend onto the contact is solved for. He holds that stand-off through each swing that follows on the same node and steps back only once no swing follows, or as he walks off. `src/woodsman/chopSteps.ts` holds the steps.

The player's own page draws him ahead of the room, so it answers his swing as his drawn chop crosses its strike mark: the chips, the chop's sound, the shake of the tree and the gain line. The room's hit then confirms it and is not answered twice, and only the room's felling hit starts the fall. Every other hit is answered as the room's hit arrives. The chips leave the bark at the drawn blade's own height, and a stone from the point the pick's body drew, or from its contact where the page drew none.

The answer keys off the clip's `strike` mark, never a time in the code, so a new stroke keeps it on the beat while its mark sits on its contact. `test/woodsman/chopContact.test.ts` checks the chop's, and `packStroke.py` the pick's. Each part is provisional, for the play check:

- **The sound** plays in the strike's own frame with the engine's `playSound`. A chop draws one of three CC0 takes, `axe-chop-1` to `-3` in the asset library, at a pitch from 0.95 to 1.05. The felling blow plays `axe-felling-blow` at 0.96 to 1.02. The pick on ore draws one of four takes of steel on rock, `pick-ore-1` to `-4`, and its breaking blow plays `pick-ore-break`, the rock falling in. Sulfur draws `pick-sulfur-1` to `-3`, a duller crumbling strike, and breaks with `pick-sulfur-break`. Each stone sound plays at 0.95 to 1.05. `src/gathering/hitSounds.ts` holds the sets, and `scripts/sounds/pick_sounds.py` builds the pick's files from Kenney's CC0 Impact Sounds.
- **The shake** turns the trunk about its foot, at once away from the blow, from the player's own first strike on a whole tree. It peaks at 30 mrad about 35 ms after it, and is still by 0.45 s, before the next stroke's swing. `hitShake` in `src/gathering/motion.ts` holds it.
- **The felling blow** leans the trunk 0.04 rad away in 0.12 s, and holds it there for up to 1 s until the room's felling starts the fall from that lean, so the blow and the fall read as one motion. Where no felling comes, the lean stands up again over 0.3 s.

| Node        | Where                                                                                                                                                | Tool | Gather         | First-tier yield                                  | Whole again     |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ---- | -------------- | ------------------------------------------------- | --------------- |
| Plain tree  | The woods’ spruces, the birch groves and reachable standing trunks in the Valley Deep                                                                | Axe  | 8, 6 or 4 hits | 32 to 64 in the woods, 32 in the Deep, on average | The second dawn |
| Ore rock    | One a 6,000 m² inside the line, one a 3,000 m² past it                                                                                               | Pick | 8, 6 or 4 hits | 16 to 64 ore                                      | The second dawn |
| Blackwood   | Deep 2                                                                                                                                               | Axe  | 8, 6 or 4 hits | 24 blackwood                                      | The second dawn |
| Heartwood   | Deep 3 and Deep 4 in the Valley                                                                                                                      | Axe  | 8, 6 or 4 hits | 24 heartwood                                      | The second dawn |
| Sulfur rock | One at each [burnt camp](landmarks.md#the-burnt-camps), six to eight at each [working](landmarks.md#the-sulfur-workings), plus the open-ground trial | Pick | 8, 6 or 4 hits | 24 to 80 sulfur at sites, 16 to 40 on open ground | The next dawn   |

A first-tier tool spends a node in eight hits, a second-tier tool in six, and a third-tier tool in four, as [tool tiers](#tool-tiers) lists. With uninterrupted swings every 1.2 s and the strike mark 0.52 s into each swing, the first press to the final strike takes about 8.9 s, 6.5 s or 4.1 s, respectively. A rich node triples the base yield over the same number of strokes, as [rich nodes](#rich-nodes) says. Every yield and chunk count is an estimate the playtest tunes.

### What each stroke pays

Each tool tier has a take, the base yield times its yield rate rounded to the nearest whole item. On a node that does not vary, each stroke pays the take times the stroke share, divided by the tier's hits and rounded down. The stroke share is 0.5 for trees and 0.75 for rocks. The final stroke adds the rest of the tier's take as a bonus, so the bonus is at least half the take for a tree and a quarter for a rock. If different tool tiers strike the same node, each hit pays its tier's stroke amount, up to its remaining take. The last hit pays the finishing tier's take minus what the node already paid. See `readTierPay` and `readStrokePay` in `src/gathering/kinds.ts`.

Plain wood varies, so no two trees pay alike. A tree holds up to an eighth more or less than its base yield, 28 to 36 for a tree of 32. Each hit pays up to 1 wood either side of its share, so a first-tier hit on that tree pays 1, 2 or 3. The last hit still pays the rest of what the tree holds. The averages are the amounts in the table below, and `test/gathering/yieldDraws.test.ts` holds them there. Both draws are hashes of the tree's site, `src/gathering/yieldDraws.ts`, so the room and the player's page read the same amount and a restart changes nothing. `isVaried` on a node's row turns it on: every other node pays the same each hit.

The base yield is the one the node's first stroke found, rich or plain at its dawn. Its state keeps that base yield until the node is spent, even across a dawn, a room restart or a checkpoint continue. A node struck before its record kept a yield takes the yield of the dawn its next stroke lands in. That harvest may pay a total different from its first dawn's. The following examples show the pay per stroke, the extra bonus on the final stroke, and the total take when the player uses the same tier for the whole harvest. A tree's are averages:

| Node                 | Stroke share | First tier                    | Second tier                    | Third tier                      |
| -------------------- | ------------ | ----------------------------- | ------------------------------ | ------------------------------- |
| Marked tree          | 0.5          | 2 per hit, 16 bonus, 32 total | 3 per hit, 18 bonus, 36 total  | 5 per hit, 20 bonus, 40 total   |
| A rich tree          | 0.5          | 6 per hit, 48 bonus, 96 total | 9 per hit, 54 bonus, 108 total | 15 per hit, 60 bonus, 120 total |
| Blackwood, heartwood | 0.5          | 1 per hit, 16 bonus, 24 total | 2 per hit, 15 bonus, 27 total  | 3 per hit, 18 bonus, 30 total   |
| Ore outcrop, valley  | 0.75         | 1 per hit, 8 bonus, 16 total  | 2 per hit, 6 bonus, 18 total   | 3 per hit, 8 bonus, 20 total    |
| Camp vein, Deep 1    | 0.75         | 3 per hit, 8 bonus, 32 total  | 4 per hit, 12 bonus, 36 total  | 7 per hit, 12 bonus, 40 total   |
| Working vein, Deep 1 | 0.75         | 2 per hit, 8 bonus, 24 total  | 3 per hit, 9 bonus, 27 total   | 5 per hit, 10 bonus, 30 total   |

Each stroke's share is announced with `ItemsTakenEvent`, and the player's own page shows it as the gain line: the material's picture and the amount in green, such as "+2 Wood", rising and fading from the bite for 1.4 s. The line is in the HUD's number role, 26 units, and pops from 1.2 to 1 in 0.12 s. A stroke lands every 1.2 s and its line rises 0.84 m in that time.

The line shows on the player's own drawn strike, read as the room will land the stroke, in `src/gathering/ownGain.ts`. That reading takes the node's yield, from the page's own sites for a whole node and from the yield its first stroke kept, which its entity carries, for a struck one. It also takes the stroke's share at the tier in hand and the bag's room. A bag with no room shows no line, and neither does a stroke the page already sees miss, out of reach or downed.

The room's take of that swing then confirms the line, and takes the room's count in place where it differs, with no second line. Where the room's word that the strike is past reaches the page with no take, as for a swing the room refused, the line fades out in 0.1 s. A take that comes as it fades replaces it, and a take with no line shown for it draws its own, 0.3 m clear of every line still rising. The take feed at the left sums a material's takes into its one line while it shows, `src/hud/MaterialFeed.tsx`, as Rust's pickup notice runs one count for quick hits. A line goes 4 s after its last take, and a full feed of four lines gives way to the one taken longest ago. The green and the line's times are provisional, for the play check.

A sulfur vein's return is read from the clock, not counted: the room keeps the second each was spent. A running room makes each whole at the next dawn it sees. A room that opens again makes whole each one whose next dawn on the wall clock has passed, so a dawn that passed while it was closed counts. The other nodes count the dawns a room sees.

A spent node waits for a dawn of the night's 28-minute clock. "The second dawn" keeps a felled tree down for one whole day at least. A node struck and left short of spent, such as a tree hit twice, keeps its hits until it is felled, across any number of dawns, as Rust's and Valheim's trees do; `isStruckWholeAtDawn` in `src/gathering/kinds.ts` makes it whole at each dawn instead. The world's record keeps each node that is not whole, its yield as [what each stroke pays](#what-each-stroke-pays) says. It keeps the dawn the last step stood in too, so a room that closes and opens again inside one dawn counts it once, and one that opens in a later dawn counts that dawn. For the other nodes, a dawn that passes while the room is closed is not counted. A swing is refused with one of the following reasons, and the readout shows the first four for two seconds:

- `no-tool`: his hand holds no tool, so the click swings nothing.
- `spent`: the node waits for its dawn.
- `dropped`: the bag had no room for all a stroke paid, and the rest drops to the ground. The stroke itself landed.
- `out-of-reach`: "Too far: move closer". The room shows it for a stroke whose player left the reach before its strike, such as one still pressing on round a rock's face. The player's own page shows it for a click with the pick in hand and the crosshair on a stone node past its reach, which swings at the air. With the axe in hand there, the page shows `wrong-tool` instead, since moving closer would not help. A click the room turns away at the press shows nothing, so a far click learns nothing of the node.
- `swinging`, `downed` and `not-a-node` answer a click the room turns away.

A swing with the other tool in hand, such as the pick at a tree, is taken rather than refused: the stroke plays and gathers nothing, and the readout shows `wrong-tool` for two seconds, which says the axe fells trees and the pick mines ore and sulfur.

A swing of the pick at a solid that is no node, such as a scenery boulder, within the pick's reach of its face, shows no prompt and gathers nothing. The stroke plays, and at its strike mark the player's own page plays the ore's strike, steel on hard stone, and throws five grey chips where the crosshair meets the rock, so the swing never passes into the rock in silence. Only a stroke the swing takes knocks: a click inside a swing under way knocks nothing, and neither does a character, a building piece or a node, an ore or sulfur rock's solid included. `readDryPoint` in `src/gathering/SwingClick.tsx` finds the point.

Small growth refuses the axe in sight. Every young spruce the forest draws, and the Deep's low snapped stub, is no node, so a swing of the axe at one plays the stroke and takes nothing. At its strike mark the player's own page plays a wooden knock at the little tree, throws no chips, and the readout shows "Too small to fell" for two seconds. The crosshair takes the small growth before a trunk behind it. Growth a home's land cleared is gone and refuses nothing. The page keeps the planting's small growth and reads the aim in `src/gathering/smallGrowth.ts`, so the room's step holds none of it.

The world's record keeps every chunk on the ground, with what is left of it and when it goes, so a restart loses none. A fall still in the air is saved as the chunks it will lay, with their life counted from the save, and returns landed. A chunk whose 10 minutes ran out while the room was closed is not laid again.

A new character starts with [the start kit](weapons.md#keys-and-rounds), the axe on the hotbar's 3 and the pick on 4 among it. A player whose bag holds no pick, such as one whose pick is in the stash, [crafts one](lantern.md#craft) anywhere.

## Take a tool in hand

A tool shows only in his hand: out of it, the hatchet and the pick are out of sight, the pick in the pack. A pick the bench makes takes the next free slot of the tools group, 4 where the start kit's pick left it. A press of a tool's key plays its equip on his upper body: 0.7 s for the hatchet, which his hand takes from behind his right hip at 0.26 s, and 0.4 s for the pick. He then carries it lowered in his right hand through every gait, and the swing takes his arm from there.

Another hotbar key puts the tool away before the next item comes out. The hatchet goes back behind his right hip and leaves sight as his hand lets it go at 0.44 s, and the pick goes down in 0.4 s. A swap from the revolver to the hatchet takes 1.1 s in all, and back 0.84 s, near the second Rust's tools take to draw. The room plays each equip and unequip, and keeps the tool in hand in `ToolCarryTrait`, `src/woodsman/toolCarry.ts`, so every page draws the same hand. The player's own trigger holds while that record names a tool, and the gun fires from its own draw's end after it, as [the weapons page](weapons.md#a-drawn-weapon-fires) says.

A swing node's prompt names the tool it takes and that tool's hotbar key, such as 3 and Equip axe, while another thing is in hand. It picks the best tier on the hotbar. Where only the bag holds one, it reads Put the pick on the hotbar, and where the bag holds none, Needs a pick. On a touch screen it draws no key, since a tap on the hotbar's tile equips. `src/gathering/swingPrompt.ts` reads it.

With its tool in hand, or on its way there, a node shows no prompt: neither the click nor the node's name, as in Rust. The tracker's first wood step teaches the click once, "Press LMB to chop a tree", or "Tap Fire to chop a tree" on a touch screen. Each stroke's gain line and the bag name what the node gives. The page starts forwarding clicks one step before the room's swing timer ends.

## Tool tiers

The axe and the pick each have two refits, which the bench makes as it makes a gun's refit: the second tier at level 4 and the third at 7, each taking the tier before it from the bag (N7-08, Q8). Each refit gathers faster and yields more from a node. `toolTiers` in `src/gathering/kinds.ts` holds them:

| Tier | Axe           | Pick           | Gather rate | Hits per node | Take   | Costs, each tool                    |
| ---- | ------------- | -------------- | ----------- | ------------- | ------ | ----------------------------------- |
| 1    | Axe           | Pick           | 1x          | 8             | 1x     | The start kit, a pick again 24 wood |
| 2    | Blackwood axe | Blackwood pick | 1.33x       | 6             | 1.125x | 20 ember, 48 blackwood, tier 1      |
| 3    | Heartwood axe | Heartwood pick | 2x          | 4             | 1.25x  | 40 ember, 48 heartwood, tier 2      |

A swing gathers at the tier in hand. A node holds 24 parts of work, its health. A first-tier hit takes 3 parts, a second-tier hit 4, and a third-tier hit 6, as `readHitDamage` in `src/gathering/kinds.ts` calculates. Hits from different tiers each take their own amount of health. The final stroke spends the node when its health reaches zero. The bench refuses a refit with no tier before it in the bag `no-tool-to-refit`. The costs are estimates the economy run reads (M-50).

Each tier reads as its wood in the hand, on every page, over the starter tool's own mesh. A Blackwood tool's wood is glossy black with embers in its grain and along the steel's honed edge, and a Heartwood tool's is pale bone with red veins, as the Deep's two trunks are drawn. `src/woodsman/toolLooks.ts` repaints the wood where the file's metalness map reads no metal, so a tier adds no texture. Each page reads the tier from the hotbar's item in his hand, and a tool he puts away keeps its tier through its return.

Amber pips on the item pictures mark each refit. The bag names each tier, and the bench's row names the tool it takes, such as "Heartwood axe (40 Ember and 48 Heartwood and the Blackwood axe)".

## Rich nodes

About one swing node in thirty is rich at a dawn, `richNodeShare` in `src/gathering/rich.ts`, and triples its base yield over the same number of strokes (N7-09). A new plain wood harvest in the Valley Deep gives 32 wood on average with a first-tier axe, including in the PvP wedge. A harvest started before this rule keeps the yield from its first swing. The renewed trunk has a base yield of 32. The draw for eligible nodes is a hash of the site, the world the room holds and the wall clock's 28-minute cycle, which opens on its dawn. So the room and every page agree with nothing sent, each world draws its own set, and a room that restarts at noon draws the set it drew at that dawn. A room or a page that holds no world, as a test or a game played alone that keeps none, draws one set every such world shares.

A rich node looks like any other: no mark on it tells it apart. The player learns it from what it pays. Its gain lines read the larger take as it enters the bag, "+5 Wood" to "+7 Wood" at a first-tier stroke where a plain tree's read "+1 Wood" to "+3 Wood", as [what each stroke pays](#what-each-stroke-pays) lists. The take feed counts a rich node's gains the same way as any other node. A part-harvested node keeps the base yield from its first hit, whatever a later dawn draws.

## Where the nodes stand

The forest's own rules place the woods' trees, so a marked tree is a full-grown tree of the forest's stand that the gathering takes for felling. Inside the line every full-grown tree of the stand fells, as the design's valley gives wood from any tree, the large ones included, and no mark tells one from another. A full-grown tree is one of the six adult spruce models or the leafed birch of the Woods' groves, `fullGrownTrees` in `src/forest/standTrees.ts`, read by its model and never by its size. The young spruces are small growth, `smallGrowth` in `src/forest/forestPlanting.ts`, and refuse as [gather from a node](#gather-from-a-node) says. The Pine never chops.

Each tree's base yield depends on its height, as `readStandTreeYield` in `src/gathering/kinds.ts` calculates: 32 wood up to a full-grown valley spruce's 24 m. Above that, the yield grows in proportion to the height, rounded to the nearest whole item and capped at 64. Each then varies a little, as [what each stroke pays](#what-each-stroke-pays) says. In the Valley Deep, reachable burnt adult spruces give 32 wood on average with a first-tier axe. Their bark has no axe blaze. A snapped stub gives no wood. Plain trunks stay harvestable up to 1,164 m while the keeper can still find a foothold beside them. Those in full smoke stay scenery. On Forest Edge, one spruce in five past the line still stands marked for harvesting. A planted home clears the small trees on its land, as [the home page](home.md#the-land-is-cleared) says.

The ore rocks stand on a lattice of 50 m cells over the whole map, `src/gathering/homeStones.ts`. Inside the line a cell holds a lone boulder, now and then two or three together, from the plaza's edge to the line, and an ore rock stands in place of the first boulder of 45% of the cells. Past the line a cell holds an ore rock alone, in 90% of the cells, so ore stands at one rate through the valley and twice it in the Deep. On the valley that is 1,109 ore rocks. Half of the homes planted from the plaza's edge to the line have one within 36 m, nine in ten within 63 m and every one within 100 m. The other boulders are scenery granite, and the dressing stands no granite where an ore rock stands.

With a first-tier pick, an ore rock gives 16 ore inside the line and in Deep 1. It gives 32, 48 or 64 in Deep 2 through Deep 4. From Deep 1 through Deep 4, a camp vein gives 32, 48, 64 or 80 sulfur. A working vein gives 24, 32, 40 or 48.

Each 30 m cell past the line rolls for a premium trunk. Valley Heartwood stands at Deep 3 and Deep 4. The Heart's clearing and approach stay open.

The open-ground sulfur trial rolls separately and yields 16, 24, 32 or 40 sulfur by depth with a first-tier pick. Trial sites keep clear of landmark cuts. A site's ID encodes its kind and position to the decimetre.

On the forest edge the line is 240 m from the Pine, so Deep 1 through Deep 3 lie on the map's south and west and Deep 4 in its corners, and the rule places the Deep's nodes there. [The gathering scene](../scene/gathering.md) adds fixtures by its spawn to play on.

## The depths

`readBand(x, z)` in `src/gathering/bands.ts` reads where a point lies, from its distance past the line, `lineRadius` from the Pine. [The valley's page](../scene/valley.md) gives the depths' starts at the design's distances. The forest edge scales them to 0.4 with the line, as [the lantern's page](lantern.md#where-a-lantern-may-stand) says, and the table gives its metres:

| Depth | Metres past the line | What it holds                       |
| ----- | -------------------- | ----------------------------------- |
| Woods | 0 and inside         | Marked trees and outcrops           |
| 1     | 0 to 60              | Outcrops and the burnt camps' veins |
| 2     | 60 to 120            | Blackwood                           |
| 3     | 120 to 180           | Heartwood                           |
| 4     | 180 and in           | The boss's grove                    |

A point on the line itself lies in the woods, and a point on any other edge lies in the deeper depth. The night's shades and the Deep's spawns read the same function.

## The stash

Two chests open the stash, as the design's stash row places it at home or the Pine. One stands against the back wall of the spawn's home, 6.8 m east of the spawn and 3.3 m north, a stand-in for each player's home lantern. The other stands on the plaza, 8 m from the Pine's trunk, past the Warden's body where the Warden strikes the tree. The player presses E at either to open the player's own stash, a bag of 24 slots beside the character's own bag of 24, its hotbar of 6 and its heals' 4. A stash saved at the earlier 32 slots comes back at 24, unless a stack lies past them. The press opens the stash in the engine's inventory window beside the bag, with the engine's `openStorage` at that chest, so the session closes once the player walks away. A drag or a Shift-click moves a stack across, and Store every material in the window's pane moves each material and leaves the tools, through the engine's `transferAll` with the `material` tag.

Every player opens the same chests and sees only their own stash. Each stash is an entity the player owns, holding the engine's inventory, so a room sends it to that player alone. The player's record in the world keeps it under `kits.gathering.stash`, so what a player stores in one world stays in that world, and another world opens with an empty stash.

## The bag in each world

The character's bag, what the character wears, the rounds loaded in each gun and the night's record of the player are each world's too, as the design keeps a world's goods in that world. `src/game.ts` keeps them in the player's record in each world, with `perWorld` on the inventory's bag, the arms' magazine and the night's rewards. So PvP farming and a veteran's gear never reach a newcomer's world, a level's drop pays once in each world, and what is owed is paid into that world's bag.

A player's first join of a world gives the start kit there, as a new character's does. A bag the game kept game-wide before this change moves once, into the first world the player joins whose record holds none, with the magazine and the night's record beside it. The engine makes the move, as [the saves page](https://wiki.spawnite.com/engine/structure/saves/where-saves-go/#turn-a-published-save-per-world) says. A returning player whose last world held their home goes back there first, since Play fills the player's last world first.

Material counts in worlds saved before the unit change are multiplied by their material's unit once on load, through `src/gathering/unitScale.ts` and `src/gathering/bagUnits.ts`. The node save's version 8 also doubles stored node health from twelfths to 24 parts once on load, using `scaleStoredHealth` in `src/gathering/kinds.ts`.

## The materials

A material is a bag item with the `material` tag. Each stack holds up to 400 wood, 800 ore, 800 sulfur, 800 blackwood or heartwood, or 100 of any other material, as `readMaterialStack` in `src/gathering/kinds.ts` reads it. Each has a name, a colour and an icon, `materialNames` in `src/gathering/kinds.ts`, and the bag and the readouts list them in this order:

| Material       | Where it comes from                                       | Lost in a knockout |
| -------------- | --------------------------------------------------------- | ------------------ |
| Wood           | Full-grown trees, and Forest Edge's marked trees          | Yes                |
| Ore            | Ore outcrops, under the pick                              | No                 |
| Ember          | Kills, chests, a held night's pot and drop                | What is carried    |
| Blackwood      | Blackwood trunks, in Deep 2                               | No                 |
| Heartwood      | A giant's heartwood, at Deep 3 and Deep 4 in the Valley   | No                 |
| Sulfur         | Sulfur veins past the line, under the pick                | Yes                |
| Charcoal       | [A kiln](home.md#the-kilns), from wood, from level 2      | No                 |
| Heart-charcoal | [A kiln](home.md#the-kilns), from heartwood, from level 7 | No                 |
| Iron           | [A kiln](home.md#the-kilns), from 16 ore and 4 wood       | No                 |

Every material draws a painted item picture. A bag saved before they existed loads with none of each. A bag, a stash, a chest, a crate or a cargo bag saved with stone, the bench's stone facing or the lantern fitting loads with them gone, `src/gathering/retired.ts`. One saved with resin loads with it as embers, 3 for every 5 rounded up, `convertResin` in `src/gathering/kinds.ts`. `roundRecipe` holds the crafted rounds' recipe, which the bench's round rows read: a charcoal, or a heart-charcoal, and 8 sulfur make 6 revolver rounds or 3 rifle rounds.

## Embers, carried and banked

Embers are the one currency. They buy every price, fuel the home and stake every rise from level 3. A player always sees two counts apart: the embers carried in the bag, at risk, and the embers banked, safe. Beside the bank's cell, in the inventory and the lantern's window, a small Carried count says how many the bag holds, even when it is 0.

- **Carried embers** are an ordinary stack in the bag: a coal's, a chest's, a guardian's and a cache's. They split and move as wood does, and drop with the cargo on a knockout.
- **The bank** is a player's banked embers in a world, a number on the player, `PurseTrait` in `src/gathering/purse.ts`. It is no item, so nothing drops it and a knockout keeps it. Only the player's own page holds it, and the player's record in the world keeps it under `kits.gathering.purse`.
- **Banking** is the player's own act, never automatic, as Rust's scrap goes into a box by hand. In a light that banks, the player drags a carried stack onto the bank's cell, or presses Bank all. The page sends `gathering.bank` with the stack's slot, or -1 for every carried ember, and the room moves them, `bankEmbers` in `src/gathering/banking.ts`. A light that banks is the lit home of the player's own group, the Pine's plaza out to 60 m, or a road post's. Another group's home and a dark home bank nothing, no light banks in the PvP zone, and a marked player banks nothing. The command takes 4 a second.
- **A pay in the light** goes to the bank at once: a night's pot and drop, a refund, the stake back, a thank-you and the Pine's win. A pickup in the world goes to the bag.
- **Every price takes carried embers first, then banked:** the bench, the fuel and a stake put in by a press. A stake dragged into the lantern takes from the stack or the bank the player dragged.
- **No chest and no stash takes an ember.** The item is not `storable`, so the window refuses the move with "It stays in your bag". The bank is the one safe place.

The bank's cell, `src/gathering/BankCell.tsx`, draws the same above the bag in [the inventory window](../ui/style.md#the-inventory-window), whatever the pane shows, and in the lantern's window: an ember, its count and the word Banked under a lock, framed apart from the bag's cells. Out of a light that banks, a drop on it says "Bank at your lantern, the Pine or a road post.". A bank flies the stacks into the cell with the fire's feed sound, and the count ticks up. A bank also adds a line to the take feed, with the bank's count. These are provisional, for the maintainer's review.

A record kept before the bank loses no ember. A stash's resin and embers move to its player's bank within two seconds of the load, `src/gathering/storedEmbers.ts`. A home chest's, a kiln's, a crate's and a packed home's move to the bank of the home's planter, else its group's leader, owed while that player is away. A fallen chest's or kiln's, waiting on the night's ledger to stand again, go by the same rule on the room's first step. A bag's, a cargo bag's and a chunk's become carried embers, the bag's on the first step after it loads.

## A player's materials

`src/gathering/materials.ts` reads and writes what a player has to spend: the embers carried and banked, and every other material on the character's bag. A rise's stake, the night's drops, the fuel and the bench spend through it, and the night's `src/night/materials.ts` re-exports it:

- `readEmbers(world, player)` reads the carried and the banked embers apart.
- `readMaterials(world, player, from)` reads what a player holds, embers carried and banked together, or from one `EmberSource` alone.
- `isAffordable(world, player, cost)` reads whether the player holds all of `cost`, embers carried and banked together.
- `addMaterials(step, player, gain)` pays the embers into the bank and as much of the rest as fits into the bag, and answers what it put.
- `takeMaterials(step, player, cost, from)` takes it all or nothing, its embers from `from`, or the carried first and then the banked, and answers how many of each it took. The feed, the craft and a put answer the same counts to the page, which says them.

## A rise's cost

`readRiseCost(level)` gives what a rise to `level` costs, which a bell that calls a rising night stakes and a held rise spends. The Rise's cost column of [the night's table](night.md#the-night-it-calls) lists it level by level. Each is a row of the ladder, `ladder` in `src/lantern/ladder.ts`, with no stone. Their sum is on [the economy page](../economy.md). The ember is in the design's whole ember, the scale [the night's pot](night.md#the-pot) pays.

## The gather minute

The economy scripts use a gather minute to compare how long materials take to collect. It includes the walk between nodes and assumes first-tier tools. The estimates in `gatherMinute` in `src/gathering/kinds.ts` are 64 wood, 32 ore, 56 sulfur, 32 blackwood, 24 heartwood or 3 embers per minute. These estimates predate the eight-hit nodes, so first-tier gathering now runs slower than they suggest.

The gather minute is the base rate: the economy run's gatherer passes rich nodes by, `scripts/bench/gather.ts`. A player who takes every rich node met gathers about 7% more from swing nodes, derived rather than measured: one node in thirty gives two yields more, 2/30. Higher tool tiers reduce the hits and increase the yield, on top of the gather minute's base rates.

See [what each chest pays](landmarks.md#what-each-chest-pays).

## What a room costs

A node is data until a player comes near it or strikes it. The map's rules give every site, the same list on the room and every page, and `NodeStatesTrait` on the room holds what each node that is not whole has left. The room's `gathering.nodes` system spawns a node's entity near a player and destroys it once every player is past, in `src/gathering/nodeEntities.ts`:

| Node                                                                        | Stands within             | Goes past |
| --------------------------------------------------------------------------- | ------------------------- | --------- |
| A whole marked tree past the Forest Edge line                               | 15 m                      | 25 m      |
| A whole plain tree in the Valley, or inside the Forest Edge line            | 4.5 m, or its first swing | 6 m       |
| A node struck or spent, or a Deep trunk or a rock, whose solid stops a shot | 75 m                      | 90 m      |

A first-strike tree stands as an entity once a player's character is within 4.5 m of it, `aimSpawnRadius` in `src/gathering/nodeEntities.ts`, or when a stroke names it. A whole one goes again once every character is 6 m past it, so a walk through the woods stands only the few trees beside it. Its prompt therefore names its wood before the first swing. A click that lands before the room's next pass stands the tree swings at it all the same. The dressing and gathering share the standing model and collider, which stay at the same place as the tree takes the hit.

The distances are measured from every entity a player controls and every player's view target, the origins the room's interest reads. A node's Interact stands only within 10 m of a character, since the engine checks each Interact once a step. The room sets it with each spawn and destroy pass, every third of a second, and a sprint covers 2.3 m between two passes. That keeps the prompt, which shows within a node's reach of 2 to 3 m, ahead of the player. A click names its node by its site, so a node within the player's reach that does not stand yet, as just after a join, is spawned for the swing.

Every ore and sulfur rock stands in one list from the load, `src/gathering/MineralRocks.tsx`, and draws within 350 m of the camera, the reach of a yard's pieces that hide a crouching character. A walk never changes the sun's static set: only a strike or a dawn draws a batch again. Each rock draws in the stage its node's health shows where the page holds the node, as rubble while the room's ledger of spent rocks lists its site, as the next paragraphs say, and else whole. The gathering's trees, the marked trees and the Deep's trunks, draw at every distance. On the 2.4 km valley, with a hundred players 220 m apart, the room holds 412 of its 5,323 nodes as entities, most of them Deep trunks round the players in the Deep. Counted on the valley's own depths on 2026-11-15, by the rule `test/gathering/scatter.test.ts` checks node by node, before the ore outcrops replaced the rocks and added about 1,400 sites, most of them in the Deep.

A felled tree, a marked tree, a blackwood or a heartwood, draws as a stump on every page at any distance, past the node entities a page's interest holds, as the room's solids stand it. The room keeps each felled tree's site in lists of up to 8,000 entries on entities with no pose. Every page receives the lists and draws the stumps it does not hold as node entities. A felling sends each page one site, about 25 bytes, and the dawn that stands the tree again takes it out.

A joining page receives every stump list. If all 15,221 fellable Valley sites are down, two lists carry 8,000 and 7,221 entries. Encoding those site IDs and their two ledger entities adds about 198 kB to the binary welcome. The page builds its membership index when a list changes, so reading one site's state takes a set lookup.

A spent ore or sulfur rock draws as rubble on every page at any distance, and whole on every page at the dawn that renews it, whatever the page saw. The room keeps each spent rock's site in a second list of the same kind, a site added when the rock is spent and taken out at its renewal. A page draws rubble while the site is listed, so a page that missed the strike or the dawn, such as one in a hidden tab, draws each rock as the room holds it. A rock mined part of the way draws whole past the room's interest radius, where the page holds no node for it, until the page comes near.

A page's welcome carries this list whole as well: 2 bytes with nothing mined, and 4,219 bytes with 326 rocks spent, measured with the stream's codec on 2026-11-15. All 1,109 ore rocks and 321 sulfur rocks spent would weigh about 18 KB, an estimate at the same bytes a site. One spent rock sends each page its site, 16 to 22 bytes.

The world's record keeps the nodes that are not whole, by their site's id, its kind and its place to the decimetre. An edit of the map, its rules or the hand-placed sites keeps every node whose site stayed. A restored record keeps the first of two records of one site, and the first step drops a record whose site the map no longer places, or places as another kind.

## How a node looks

On Forest Edge, a marked tree past the line carries an axe blaze on two sides of its trunk. The lit rim shows out to 8 m. In the Valley Deep, standing trunks have no axe blaze. Blackwood's embers and Heartwood's red veins identify the premium trunks.

`models/marks_kit.py` builds the blaze, and `src/gathering/GatherTrees.tsx` draws it with its tree.

An ore rock and a sulfur rock are one authored block in two finishes, `src/content/ore-rock.ts` and `src/content/sulfur-rock.ts`. Its planes shade flatter than the granite boulders', so its facets read struck. Ore is cool slate with slanted orange rust veins, their rims weathered pale, and small metal flecks. Sulfur is a whole lemon-yellow rock, ochre in its shade, with a pale bloom on its top, orange-brown stains in its hollows and crystal glints. A broken block's struck top shows fresh stone, pale grey on the ore and bright lemon on the sulfur. A spent rock of either leaves one rubble, `src/content/rock-rubble.ts`: fourteen loose stones in plain grey, with no vein, no yellow and no fresh face, so nothing left on the ground reads as a hit to take. `models/rock_kit.py` builds them all. Each rock stands in a stage the room holds, based on the fraction of its full health remaining. A first-tier pick's eight hits take it through the following stages:

| Hits left of eight | Stage | Model                  | Scale              | Solid                           |
| ------------------ | ----- | ---------------------- | ------------------ | ------------------------------- |
| 8, 7 or 6          | Whole | `ore-rock-node`        | 1                  | The block's hull, 1.05 m high   |
| 5, 4 or 3          | Half  | `ore-rock-node-broken` | 1                  | The broken block's, 0.72 m high |
| 2 or 1             | Last  | `ore-rock-node-broken` | 0.62, 0.6 and 0.62 | The same scaled, 0.43 m high    |
| 0                  | Spent | `rock-rubble`          | 1                  | None, until the dawn            |

The sulfur rock uses `sulfur-rock-node` and `sulfur-rock-node-broken` the same way, and leaves the same `rock-rubble`. Every tool tier shows each stage, since even the third-tier pick takes less than a third of the node health per hit. Each standing stage has one pose, leaned 0.75 of the way into the slope and bedded under its lowest corner, from which the page draws the rock, the pick reads its face and the node stands its solid. The rubble lies along the whole slope, `seatRubble` in `src/content/mineral-rock.ts`, so no stone of it hangs.

The dressing leaves the marked trees out of its stand, and `src/gathering/GatherTrees.tsx` draws them in its place, beside the Deep's trunks. Each stands as an old-growth spruce, a lifted-crown spruce, a valley spruce or a grove's birch, as `src/forest/standTrees.ts` chooses. Its birch groves are marked on the same stand by the gathering's sites and the planting's canopy, so the canopy shades each birch at its own height. It keeps the tree's trunk width and seat, in the stand's painted material and levels at every quality, so it hides a character as the stand's trees do. A tree under the hatchet draws on its own so it can rock. A felled one leaves a stump under 0.6 m, too low to hide a crouching character.

A felled tree's crown leaves the canopy's shade and top, and the lake's mirror, until the dawn that makes it whole, at every quality level. `src/gathering/GatheringNodes.tsx` hands the felled trees to the page's canopy, which writes again only the texels over each crown and adds each row of them to its texture as an update range with `needsUpdate`, as [the canopy's light](https://wiki.spawnite.com/engine/graphics/looks/lights-and-shadows/#light-under-a-canopy) asks.

A blackwood and a heartwood each stand as its kind's own trunk, turned by its place: `readNodeTrunk` in `src/forest/standTrees.ts`. Both are one dead giant's bole on six root buttresses, with deep twisted fissures, blunt snapped limbs and a torn top. A blackwood's bark is glossy black, with embers glowing in a ring of cracks round its foot and up its fissures to about 1.6 m. A heartwood's wood is pale as bone, with red veins rising from its roots, brightest low on the trunk. Each glow is its file's emissive map, held through the frame's exposure, so it reads by day, at night and at every quality level, and the Deep's burn tint leaves both trunks as drawn. `models/premium_trunk_kit.py` builds both files, and `src/forest/premiumTrunkLooks.ts` makes their materials.

A Deep trunk's solid is an upright cylinder of the node's radius, 0.7 m, or 0.9 m for a heartwood, round the bole to its top, and the trunk stands at least 0.85 of its file's 16.5 m, so a heartwood is a giant. It draws one level at every distance and hides a character as the Deep's burnt trees do. The solid stands on the node's entity.

Blackwood and Heartwood in the Valley Deep have clear bark until struck. Each shakes, falls and leaves a stump as a plain tree does. The Forest Edge showcase keeps the premium axe blazes.

A rock's solid is the baked collision hull of its stage, about the node's foot, on the node's entity, which the room sets as the stage changes: `src/gathering/rockSolids.ts`. A spent rock keeps its last piece's hull, 0.43 m high, as a trigger, over rubble 0.12 m high. It stops nobody, hides nobody and takes no aim. At the dawn that renews it, the whole rock draws again at once. Any solid that stands where the one before did not waits as a trigger while a character's capsule meets it, and stands the step the capsule is clear. That covers a renewal, a stage whose broken face stands out past the one before, and a home planted round rubble. So a rock never pushes, traps or holds anyone. The test reads the whole capsule against the solid's own hull.

No walk steps up onto a rock's solid, which declares the engine's `characterStepUp: false`. The last piece stands about 0.43 m, and on a slope's high side the half-mined block stands under the 0.6 m step a body walks up too, so without it a walk into either stood the player on the stone, and the pick swung at the air. A walk into any stage now stops at its face, a player's, and a creature's on a tick the character controller moves it. A creature that nav-walks follows the navmesh, which the flag does not change. A jump may still land a player on a last piece, and the strike lands from there too. A rock on a home's land stands whole and solid, as cover, and takes no pick until the home packs.

The crosshair picks a rock by the hull its stage stands in, never smaller than the half-mined block, and a tree by its trunk. The last piece so stands as large a mark as the half block, and a ray over a mined rock passes on to what lies past it. A rock's solid is stone to a shot. A part-mined rock past the room's 60 m interest radius draws whole until the page comes within it, since the ledger lists only spent rocks.

Every rock is reached from every side of it on flat ground. Each stage of a rock is reached from every stance its whole rock is, since the reach reads the whole rock's hull, so a last piece on a slope keeps the whole rock's stances uphill too. `test/gathering/lastStrike.test.ts` checks each stage on flat ground and on a slope of 0.3 m a metre. `test/gathering/strikeStance.test.ts` walks a body into each stage from 12 bearings, on flat ground and slopes of 0.3 and 0.4 m a metre, past the valley rocks' steepest of 0.37. It checks that the walk stops at a solid it may not step up onto, that a strike lands from there and from a step back, and that one lands from on top of a last piece, where a jump may stand a player. `test/gathering/mineOut.room.test.ts` mines the valley's steepest ore rock and sulfur vein out to nothing from both sides of their slopes, through the page's own click.
