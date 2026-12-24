# The lantern

A lantern is the light a player plants in Last Light. Its circle of land is its group's: the group builds inside it, and the dark stops at its light. A group keeps one home lantern, whose level is the group's, as [the group's page](group.md) says. The lantern's code lives under `src/lantern/`, and `src/lantern/lantern.ts` is the one module the game's other parts read it through.

## Plant a lantern

The player presses L to take the lantern out. The tracker's first step, "Plant your home lantern" at the top left, shows L in a chip read from the action, so a new player finds the key, and the gather, bench, build and bell steps show theirs the same way. [The first hour's cards](#the-first-hours-cards) say when a gather step shows its key. A ghost of the lantern follows the player's aim. It shows the post at its full height, with its arm and hanging lamp where they will stand. Two rings mark the ground around it:

- The inner ring shows the light the lantern would give now, 16 m in radius at level 1.
- The outer ring shows the land the lantern holds from planting, 20 m in radius for a home.

A plate under the crosshair says whether the ground takes the lantern. On ground that accepts it, the ghost and both rings turn green, and the plate shows a solid ring and "Plant your lantern here" with the click's key. On refused ground, the ghost and both rings turn red. The rings switch to dashes, and the plate shows a dashed ring and the reason in red. `src/lantern/plantSign.ts` holds the sign's reads.

A still left click, or the Place button on a phone, plants it, and a home's planting clears the small growth on its land, as [the land is cleared](home.md#the-land-is-cleared) says. A player in no group founds a group of one by planting, and leads it. A right click, X, the Cancel button or L puts it away.

While the lantern is out, every land within 120 m shows its ring: green for a friend's and grey for a stranger's. A land the ghost would crowd lights: its ring turns dashed and red. Where crowding is the reason, the plate names it as the map's card does, such as "Too near Ada's home", or "Too near a home" while its leader is away. A stranger's also shows a dashed red ring at its land and the 10 m of woods past it, the line the ghost's outer ring must stay outside, so two rings that do not touch still read as too near. That ring is laid on the ground the first time the land blocks, and drawn only while it does.

A planting is the command `lanterns.plant`, with the point's `x` and `z`. The room answers it. The ghost and the room judge it with one function, `judgePlanting` in `src/lantern/claims.ts`, so the ghost shows what the room will say. A room can still refuse what the ghost passed, such as when another player planted first; the ghost then keeps the room's reason until the aim moves or the page reads the same reason.

## Where a lantern may stand

A lantern's whole land, its 20 m circle, must lie on claimable ground. A planting is refused for one of these reasons:

| Refusal        | The land may not                                                                                                                                                                                                                                         |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `outside-line` | Reach past the line, 240 m from the Pine on the forest edge. The Deep lies past it.                                                                                                                                                                      |
| `map-edge`     | Reach past the map's edge, 300 m from its middle on each side.                                                                                                                                                                                           |
| `in-plaza`     | Reach within 60 m of the Pine's trunk, the plaza.                                                                                                                                                                                                        |
| `near-road`    | Reach a road, 6 m wide, or the 8 m of open ground on either side of it.                                                                                                                                                                                  |
| `near-arrival` | Have its post nearer than 54.02 m to the map's spawn, measured from the post, `arrivalKeepOut`: a crowd's 12 m ring, the widest light's 20 m, a home night's 20 m arena and its rising wall's 2.02 m, so no home's fight reaches an arrival or moves it. |
| `out-of-range` | Stand more than 10 m from the player's character's feet, its height counted.                                                                                                                                                                             |
| `home-exists`  | Be planted while the player's group keeps its home: a group plants one lantern.                                                                                                                                                                          |
| `marked`       | Be planted by a player who carries the combat mark, so nobody makes a light round themselves.                                                                                                                                                            |
| `others-land`  | Overlap another group's land, or keep less than 10 m of woods from it.                                                                                                                                                                                   |
| `no-ground`    | Stand where no ground lies under the aim.                                                                                                                                                                                                                |
| `steep`        | Stand on ground steeper than about 37 degrees, or on what stands on it.                                                                                                                                                                                  |
| `in-water`     | Stand where the ground lies under water, as a lake's bed does.                                                                                                                                                                                           |

The 10 m of woods between two groups' lands is a chosen value, `strangerGap` in `src/lantern/claims.ts`: two groups' lights never merge, and a hundred solos still fit at the loop's average of about 45 m of woods apart.

A friend is a player in the lantern's group.

`forestEdgeValley` in `src/lantern/valley.ts` holds the valley as data: the Pine, the scale of the line and the depths, the plaza and the roads. The design's line is 600 m on the real terrain. On the 600 m forest edge it is scaled to 0.4, 240 m, as design call D5 asks until the terrain spike lands.

The Pine stands at (60, 90), on the lake's south-east shore, 108 m from the spawn, so the plaza clears the spawn's home. The lake and the spawn's view down to it lie in the bowl, and the line is 132 m from the spawn. Four straight roads leave the Pine at 70, 195, 255 and 330 degrees from +x toward +z, keeping off the lake. The 255-degree road passes 35 m from the spawn. Each value is chosen against the map's heights, and the design's roads bend with the ground.

## Pick ground on the map

M, the Map row of the Escape menu, or the Map button on a phone opens the valley's map as its own screen: it hides the world and the HUD. The world runs on behind it, and the keys still walk, crouch and jump, while the mouse belongs to the map. M or Backspace closes it. A blow on the player's character flashes the map's edges red.

It opens centred on the player, at a span that takes in their home and the place they chose, their waypoint or the tracker's, or else the nearest known landmark. The span runs from 1,600 m down the screen, two thirds of the valley, to its whole circle, 2,400 m. Where only the whole circle takes them in, as for a player at the rim with the home across the valley, it opens on the valley's middle. The forest edge's square map opens from 400 m to its whole 600 m square, its corners shown, on its middle where only all of it takes them in. The player's mark is the one violet disc, the largest mark, and a ring closes on it as the map opens and at C. The player's home is filled where every other home is an outline, and no filter hides it. A route shows only to a waypoint.

The ground is a survey map of the valley with an ochre meadow, woods drawn as one soft dark disc a tree's crown, hills shaded from the north-west, contours every 5 m and the lake with its shore. The valley lies inside the line's amber dashed ring. Beyond it, pale rings separate Deep 1 through Deep 4. Labels sit inside the depths they name and read outward on each side. As you zoom in and pan around the Deep, nearby labels follow the visible ground. A faint grid of 300 m cells, A to H west to east and 1 to 8 north to south, names a place for a callout.

Names keep their size, give way by importance, and more show as the player zooms in: the Pine, Stillwater, Greyback Ridge and the depths from afar, then the homes' names and each site's short kind, then the roads and each lantern's level. The player's mark and the group's members, each with a number, a colour and a shape, stay at the screen's edge when off it.

Camps, forts and sulfur workings appear once the player visits them. The map keeps each discovery for that player in this world, as [the landmarks page](landmarks.md#the-sites-on-the-map) describes.

Every lantern shows its state by shape and colour, lit, low or dark, its light as a warm pool and its land as a ring, amber for the player's group, light for a friend's and muted for a stranger's. At night the pools glow and the nearest lit lantern names itself with its distance. A solid red edge and light hatching mark the [PvP zone](wedge.md) at every zoom. A siege being fought glows red, with an arrow down each lane.

The valley card at the top left holds the hour, the player's home with its level and distance, and their night. It reads "Ready", "Under way", "Rests 4:12", "Lantern out", "Settling" while its last night settles, "2nd in line" while the home waits, or "Your turn 0:42" while the room holds its offer. It reads "Free at nightfall" once the home's picked night is held for the day, and "Not ready" while Start names what the lantern still needs, and "Checking" until the page holds the home's bill. It reads the night the home picked, as [the lantern's window](#open-the-lantern) shows it. A group with no home has no night, and no line. Under it are the filters, kept between sessions, with Reset: other homes, homes under attack, the group, the forts and the Heart, the sulfur workings, the road posts, the player's waypoint and lantern light. Last come the states of a site's mark and the three grounds that need a word: the line, the Deep's four depths and the PvP zone. Each sample is the map's own mark.

Before a mark is chosen, and while no invitation waits, a hover shows its card at the top right, its state and what it holds, with no actions. A touch screen, or a screen too narrow for the legend and a card side by side, opens the card on a click alone. A click chooses a mark: a ring marks it, its whole name stands beside it, and its card shows at the top right. The card holds what it is, its depth, distance and grid cell, its state, why a player would go, and one main action on E, "Set a waypoint on the Fort". A group member's card holds no distance and offers no waypoint: the map gives no player's distance, and a pin on a player's place would outlast their place in the group. A guarded site's mark and card carry its state, as [the landmarks' page](landmarks.md#the-sites-on-the-map) says.

A right-click sets the player's waypoint, a pin with a dashed line from the player, cleared by a right-click on it or by reaching it within 6 m. A middle-click opens the group ping's chooser: Go, Danger or Defend, keyed 1 to 3. In the world a middle-click pings Go where the crosshair meets the ground, a second within half a second makes it Danger, and one held makes it Defend. A ping reaches the player's group alone and shows for 10 seconds on the map and over its ground in the world, with its sender and distance. In the world the waypoint and each ping stand on the engine's `WorldMarker`, held at the screen's edge while off it and dimmed behind a hill, mounted by `WorldMarks` in `src/map/WorldMarks.tsx`. While the hammer is out, its strip and count hold the screen's bottom and its top right, so the waypoint and the objective's mark hide off the screen rather than stand on its edge over them, and the compass carries both.

The keys bar at the foot says what each key does, and Close, Find you, Whole valley and Claim view are buttons. C finds the player and R fits the valley, and neither crouches nor reloads while the map is open. An invitation waiting for the player stands above the chosen mark's card, in one column at the top right. E reaches no world under the map from its opening, its drawing included, nor with free look's Alt held, and Close stands under the drawing's words. On a screen taller than wide or under 900 px across, the keys wrap onto lines, the scale stands over them, and the legend steps aside while a card or an invitation shows. Under 600 px high the legend and the card scroll, and a touch screen's bar keeps its buttons alone.

The claim view, which `openClaimMap()` in `src/map/MapScreen.tsx` opens from anywhere, such as the claim board at the Pine, adds what planting reads: a dashed red ring round each land marks where the player's next home may not stand. A player whose group keeps its home sees no ring, since a group plants one lantern.

The engine bakes the ground once while the page idles, as [the engine's map page](https://wiki.spawnite.com/engine/ui/map/) says, and `src/map/mapGround.ts` colours it. A ground baked before the forest's crowns stood is baked again once they do, while the map is shut.

Round the player's home, `src/map/homeGround.ts` bakes a second picture four times as sharp, 600 m at half a metre a pixel. Before a home stands it bakes round where the player stands, and again once they stray 150 m from its middle, so the map is sharp where a newcomer picks a spot. The map zooms in to about 340 m of the valley down the screen, where that picture still reads sharp. Both pictures draw the woods from the forest's crowns, `src/map/mapCrowns.ts`, and the valley's picture reads the canopy's average cover only before the crowns stand. It sets up in a turn of its own, then bakes for 1 ms a frame: the crowns first, then bands of 8 rows through the engine's paced bake. A frame's turn runs in its idle time, and a frame that ends with none hands its turn to the start of the next. It bakes while the map is shut and no night is fought, again when the lantern or the spot moves, and again once the forest's crowns stand after a bake that went without them.

A map opened before the picture is whole shows the last whole picture where it still holds the player, as after a walk of 150 m, and otherwise the rows baked so far, over the valley's picture. The open map keeps the pictures it opened on, so nothing sharpens on screen.

`readMapPicture` in `src/map/mapPicture.ts` gives what the map draws, from `readMapLands` in `src/lantern/mapLands.ts`. The pings are the `pings` plugin in `src/map/pings.plugin.ts`, and the waypoint and the pings a page shows are `useMapMarks` in `src/map/mapMarks.ts`.

## The objective's place

A starter step that names a place marks it with one glyph and one colour, the HUD's accent, over the place in the world and on the compass, while the tracker marks each section with a ring it ticks once done. The map shows the same mark for known destinations and for any burnt camp objective before discovery. The bandages, the build, the start, the night and the iron steps, once its ore is in, name the home, whose own mark on the compass and the map is theirs. The wood steps name the nearest stand of trees, marked "Tree" on its trunk, and the iron step the nearest outcrop while its ore is short. The camp step names its burnt camp. A rise's spark step names a watch fort of the spark's depth, as the cards' list below says. A fort objective shows on the map after the player's visit. Its glyph guides the player on the compass and in the world from the start of the step.

The planting step names the nearest open ground where a lantern may stand, marked "Open ground", and the player may plant anywhere else the rules allow. It looks within 200 m of the player. Where no open ground lies that near, it names the nearest of the valley's free surveyed spots, as [packing for room](#packing-for-room) reads them, which every page can read since every lantern is sent to it. `src/hud/plantSpot.ts` chooses it and holds it until it stops taking a lantern, until one 40 m nearer opens, or, for a far spot, until the spot is no longer free.

A player who may plant a packed home gets the same mark at every level, because [the plant step leads their list again](#the-first-hours-cards). The mark shows only to a player the plant tool would let plant, so while a party's leader is in the world to plant its packed lantern, the other members get none.

The stand is the nearest marked tree that stands, or the nearest outcrop with ore left, inside the line by 20 m, within 160 m of the player. It is chosen once and held, so the marker never swaps between two stands a step apart. It lets go once the tree is felled or the outcrop mined, or once the player has come within 4 m of it and walked 12 m on, and a tie goes to the lower site id. The world's mark hides within 4 m of the stand and 12 m of the home, and goes when its step completes. `src/hud/objectivePlaces.ts` holds the choice and the place, read four times a second, and `src/hud/placeLooks.tsx` the glyphs.

## The first hour's cards

The tracker at the top left shows the leading card's sections together, as a short checklist with no pips, no count of steps and no next line. A card with a goal draws it over the sections as its header, while a card split into parts draws the active part's name and its line where it has one. Nothing of a later card shows until the card before it is done. Each section ticks once every step in it is done. The section to do now reads strongest, a done one reads quiet with its tick, and one not reached yet reads dimmer.

Only the section to do now carries a line of help, its first step not done's, with its key drawn inside, such as "Press L for your lantern, then LMB on open ground." on the planting step. Every line says what to do first, then at most one short reason, and a reason the player needs only later waits for the step that needs it. A step that points at a site names no distance, which the compass's mark of the site carries. A section of several steps lists them as check lines with their counts, such as "Gather Wood 8/24". A material step that leads its section shows its count beside the title. The step with the help line gets the strongest emphasis. A section's tick lands first, then the next section takes the emphasis a third of a second later, with no motion under Reduced Motion. `readTrackerGroup` in `src/hud/trackerGroup.ts` reads the group, and `SectionTracker` in `src/hud/StepTracker.tsx` draws it.

Each card reads what the world holds, the lanterns, the bag and the bank, the pieces, the group's level and sparks, and the stash, and a group past a card's level reads it done, except the plant step of a packed home. The tracker keeps five page memories per world. One is the first build's pieces, for when they leave the page's interest: a reload far from home loses it, and the card reopens until the player is back in range. Whether a table and a roof stood there, and whether a covered table of the group did, are kept the same way. Another is that the group planted, for the invite note. The third holds the first charcoal, rounds, camp-clear bypass, and camp payout seen done, so the steps hold while rounds are fired or embers are spent. The fourth holds that the first-night chop was taught (`chopTaughtSeen`), so plain trees stay clear of the click prompt. No card's words or reads assume the night's rule. `readStarterObjectives` in `src/hud/starterChain.ts` holds the cards.

While a player's home is packed and they may plant it, the first card's plant step leads the list again at every level. The list goes back to its former step once a home stands. A member who waits for the leader to plant keeps the former step.

1. **The first night,** in three sections shown from the player's load: "Plant your home lantern", then "Get ready for the night" with 24 wood and 2 bandages, then "Call the Long Night". The wood counts the bandages made of it and wood paid into running bandage craft orders. A group's first night waits for the bandages, as [the first night's gate](night.md#the-first-nights-gate) says. While its night stands, the tracker shows nothing, since the night's own display carries the hold. After a lost night the third section reads "Call the Long Night again" and leads. The lantern's window says how a dry home packs once it is dark, and [the pack](#the-pack) says when one packs on its own. For a player in a party the plant reads "Plant your party's lantern". [The group page](group.md) says when the card carries its note on inviting friends. A gather step shows its tool's hotbar key until the tool is in hand, when [the gathering page](gathering.md#take-a-tool-in-hand) sets whether a node shows its click prompt.

    Its lines read "Press 3 for your axe, then chop a tree.", "Press Tab and craft them. They heal you in the night." and, for the hold, "Keep the lantern lit through every wave."

    Each card after the card to level 3 shows its steps a section each, at most four, each named by the item it asks for as the bag names it. The axe's materials gather, the pick's mine, and embers are earned.

2. **Reach lantern level 3,** split into two data-driven parts shown one at a time under the part's name, each item-named row with its Tab picture. Running craft orders count toward their own recipe's material steps. The card leads once the first night is held, at level 2, where the chest and the kiln open:
    - **Part 1 (A roof of your own):**
        - **Build a chest** and **Build a small kiln:** 64 wood from the pieces' rows ("Press 3 for your axe, then chop trees. A chest and a small kiln take 64 wood."), then each piece with the hammer. Both steps walk the player to the piece [press by press](#the-first-piece-press-by-press), so a player whose friend built the chest still gets the hammer's key. The bank is taught by [its own lesson](night.md#the-lessons), when the player carries embers where they bank.
        - The chest and the kiln count the home's own pieces, whoever placed them, a friend's outside the group included, and a member's piece not yet linked to the home.
        - **Make charcoal:** 4 in the bag, queued, or already spent on rounds. A kiln's stacks reach a page only while the kiln is open, so the line reads "Open your kiln E, put in 16 wood and take the charcoal." What charcoal is for waits for the rounds' step.
        - **Build a shelter.** The hint says "Use the Build tab for floors, walls and roofs." With the hammer in hand, hold the right mouse button to open the wheel. The next instruction depends on what the home has:
            - Without a floor, pick Floor.
            - With a floor but no walls, pick Wall and set it on a floor edge.
            - With walls, pick Gable roof and place it on the walls. A roof completes the step.
        - **Place a crafting table under your roof.** Pick Crafting table on Stations. If a table already stands in the open, the guide asks the player to build a roof over it. When the roof stands elsewhere, the guide also shows how to move the table.
        - The table step reads the pieces of the group's home, whoever placed them. It is done the moment a covered table of the home stands, whatever the shell, and stays done while a night takes it, which also marks the shelter done. A rise to level 3 under way passes it, and a lost rise gives it back.
        - **Make charcoal rounds:** 24 revolver rounds, four batches of the first win's 32 sulfur, made at the crafting table on its interact key, the key its prompt shows. Rounds that wait in the table's READY count toward the step, which then asks for them to be taken there. After what to do, the line states their percentage damage bonus to the Ashen from `readRoundGainLine` in `src/weapons/slotRounds.ts`. A player with too little sulfur for a batch in the bag or a running order is sent to the burnt camp's vein with its distance, and the guide follows home to craft or to the camp to mine.

        The take-down's lesson line shows once, at the first wall of the player's home: "Press Y, then LMB a piece to take it down. You get its cost back." The table's step names it again only for a table that stands outside the roof.

    - **Part 2 (The burnt camp):**
        - **Clear the burnt camp in the Deep:** guides to Deep 1's camp nearest the home, marked on the map while its step leads, and completes once any burnt camp's guards fall. Clearing a camp also marks charcoal and rounds done and latches them for the group on this page.
        - **Open its chest:** points at the cleared camp's chest on the interact key for embers. Done once 8 embers are carried or banked, so neither the first night's pot, which pays the bank, nor one coal skips it.
        - **Get ready for level 3:** 80 wood and 40 embers, counted in the bag, the bank and the lantern as Start would count them. Each line says what to do first, then what the level takes, such as "Clear another camp, or hunt Ashen in the burnt woods. Level 3 takes 40 embers."
        - **Call the Long Night:** "Open your lantern and hold Start". The rises to levels 2 and 3 never wait.
3. **Make the rifle:** its row's cost and the craft at the crafting table on its interact key. A rifle that waits in the table's READY holds the cost done, and the step asks for it to be taken there.
4. **Lantern level 4, 5 and 6,** a card each: the level's materials, and "Call the Long Night". The card for level 4 leads with the spark from a guardian in Deep 1, whose line names the guardian's fort. A material had in the burnt woods says so before its tool's key. The rises to 5 and 6 need no spark. The start kit holds a pick, so a material the pick gathers names the key of the hotbar slot that holds it, while the pick is out of hand. Only a bag that holds no pick of any grade, such as one whose pick is in the stash, gets a step before it to make one anywhere, and the step goes once the bag holds one. The spark's step names the depth's watch fort nearest the home whose whole yard lies clear of the PvP zone, so it passes over a fort in the zone or across its edge. Where the depth has no such fort, it names the nearest. `findGuardianFort` in `src/hud/stepSites.ts` picks it.

    From the night to level 4 a home holds one night a day, which resets at the world's nightfall. So the bell's step adds the quiet line "After this night, the bell answers again at nightfall." While the day's night is held, its line reads "The bell answers again at nightfall: one night a day from level 4", with no clock. The day's track counts down to nightfall, and the line beside it reads "Next night at nightfall".

    Level 6's 8 iron is the first the chain spends, so its card teaches ore: a pick where the bag holds none, then "Make Iron", which names the pick's key and points at the ore while the 128 ore the iron takes are short, then says what the kiln takes. The ore counts what the group's kilns burn and the iron made of it, in a kiln or the bag, so a load into the kiln never sets the step back. Ore put in a chest and iron spent elsewhere no longer count. The room writes the kilns' part into `KilnIronTrait` on the player, which that player's page alone reads, wherever they stand.

5. **Keep what you carry:** open the Pine's stash once. The stash's record keeps that it was opened, so the step stays done after a reload.

### The first piece, press by press

The chest and the small kiln are the first things a player builds, so each step lights one press at a time, each in an amber ring that goes out as the player makes it. Under Reduced Motion the ring holds still:

1. The hammer's cell on the hotbar, whose key takes it in hand.
2. "Hold for pieces" on the hammer's strip, the right mouse button that opens the build wheel.
3. The wheel's Stations tab, with "Press 2 for Stations" over the tabs.
4. The piece's slice of the wheel, with "Point at the chest, then let go", or "Click the chest" on a wheel a tap left open.

With the piece in hand nothing is lit, and the step's line says where to click. `readGuideStep` in `src/home/buildGuide.ts` reads the next press from the hammer and the wheel as they stand, so a player who already made a press never sees it lit. Nothing is lit while a night of the home runs, or away from home. `src/home/GuideOverlay.tsx` draws the part over the wheel, and a touch screen, which picks from a sheet, draws none of it: there the step's line names the screen's own buttons, such as Hammer, Pieces and Place.

## The compass

A compass strip stands at the top centre while the player plays, over [the top bar](../ui/style.md#the-top-of-the-screen), as [the engine's HUD page](https://wiki.spawnite.com/engine/ui/hud/) draws it. It carries the player's waypoint and home with their distance, the group's live pings and the group's members. It carries each road post always, and within 200 m each site with an ordinary map mark, which leaves out the burnt camps, as [the landmarks page](landmarks.md#the-kinds) says. A camp still rides it while its [signal for help](landmarks.md#signal-for-help) runs or the tracker's step points at it. The home takes the map's house glyph in the HUD's accent, so the two read as one mark. No creature, no stranger's light and no sound rides on it. It gives way while the map is open, which shows every bearing itself. `CompassStrip` in `src/map/CompassStrip.tsx` mounts it, and `readCompassPicture` in `src/map/mapPicture.ts` reads its home and members. The page's address `?compass=off` turns it off, so a profile prices it as a pair: `spawnite play profile --query compass=off --query compass=on`.

## The light, the level and the fuel

`LanternTrait` holds each lantern's record. Its level, its sparks and its bell are its group's, in `GroupTrait`, as [the group's page](group.md#the-record) says:

| Field             | What it holds                                                                             |
| ----------------- | ----------------------------------------------------------------------------------------- |
| `group`           | The group whose lantern it is.                                                            |
| `emptyAtSeconds`  | The Unix second the tank runs dry. Fuel is a stamp, so it burns while the room is closed. |
| `pausedAtSeconds` | The Unix second a home night's bell stopped the tank's clock, or -1 while it runs.        |
| `planter`         | The planter's player id; empty for a fixture a scene placed.                              |

A fixture lantern a scene places carries `FixtureLevelTrait` with the level it stands at, and the room gives it a group of its own that nobody leads.

A home's light is 16 m at level 1 and grows in a straight line to 20 m at level 8, about 0.6 m a level, so every level to 8 widens it. Levels 9 to 12 keep 20 m. At 16 m a first home of 4 by 4 floors and a porch row, each floor a 4 m block on the world's grid, stands round the lantern in at least four layouts wherever the grid falls under the post, `test/home/firstHomeRoom.test.ts`. A home of that size beside the post, clear of it, would need a light of 22 to 24 m. The land never grows: it is 20 m from the start, so growth never takes another player's land.

### The tank

A home's tank burns while its group is online and while it is away, and it never shrinks with a level. Each level's tank is a row of the ladder, `ladder` in `src/lantern/ladder.ts`, which `tankHours` in `src/lantern/lantern.ts` reads for every rule, warning, cost line and test:

| Level  | A full tank | Its cost in embers |
| ------ | ----------- | ------------------ |
| 1 to 6 | 72 h        | 6                  |
| 7      | 96 h        | 8                  |
| 8      | 108 h       | 9                  |
| 9      | 120 h       | 10                 |
| 10     | 144 h       | 12                 |
| 11     | 156 h       | 13                 |
| 12     | 168 h       | 14                 |

A new lantern comes full. A held rise fills the home's tank to at least the new level's full tank, as `raiseLevel` writes it once settlement has let the tank's clock run again, so the fill stands whole. A saved tank already past it keeps its fuel. Any other end of a night leaves the tank where the bell found it (M-5).

The tank is a stamp, `emptyAtSeconds`, and nothing ticks it. A restart, a room closed for hours and a world with nobody in it read the same hour, as `test/lantern/save.test.ts` checks.

A home night's bell stops the tank's clock: `pausedAtSeconds` keeps the moment, and the fuel left then stands until the night ends. Every read of a lantern's fuel goes through `readEmptyAtSeconds` and `readFuelSecondsAt` in `src/lantern/lantern.ts`, so the light, the claim ward, the panel and the view agree. A feed waits for the night's end, and the window offers none until then. A refill while paused, the playtest's reset or the bench's level, writes the fuel from the pause, `writeTankFuel`. The night's end moves the stamp later by the night's length, at most 40 minutes for a retreat and 40 minutes 30 s for a held night, `readResumedEmptyAt`, so time a stalled room runs past that burns. A lantern a restart left paused with no night resumes its clock on the room's first step, credited the time from its bell up to 40 minutes, `resumeIdleFuel` in `src/night/settlement.ts`.

The playtest's Tank buttons, `playtest.setFuel`, stand a home's tank full, a minute inside either warning, or dry. They act on the creator's own home, or else on a scene's fixture whose light the creator stands in, and never on another player's home.

### The warnings

The first warning comes when a quarter of the tank is left: 18 h ahead through level 6, and 42 h at level 12. Since a quarter of every tank is more than 12 h, a second warning comes 12 h ahead, `lastWarningSeconds` (N14-03). `readFuelWarning(fuelSeconds, tankSeconds)` reads which stands, `none`, `quarter` or `last`. Each warning does the following:

- **The light dims:** to `lowLightShare`, 0.3 of its strength, from the first warning and `lastLightShare`, 0.08, from the second. Its circle never shrinks. Both values are provisional, for the play check.
- **The map marks the home:** as lit and low, by shape and colour.
- **The windows give the hours:** the group's window and the lantern's window say the hours left, such as "9.5 h left: low, feed it embers".

### A dry tank

On empty the light goes dark and its land stays held. A dark lantern has no ward, no bell and no healing, since each reads a burning light, until it is fed. A member may also pack a dry home by hand, as [the pack](#the-pack) says.

A dry home with no member in the world falls due to pack 10 min after its last member's clean exit, `cleanExitPackSeconds`, and 15 min after a disconnect, `disconnectPackSeconds`, the later of the two governing (K-5). A home that runs dry while everyone is away is due as it runs dry. `readPackDueAtSeconds(world, home)` in `src/lantern/due.ts` reads the second, or null while the tank holds fuel or a member is in the world. The room packs it once that second passes, every 2 s.

The groups plugin stamps each exit on the group's room record, as [the group's page](group.md#the-record) lists. A quit counts as a clean exit, and a dropped connection, an idle timeout, a kick or a closing room counts as a disconnect.

### The pack

A home packs into its lantern in one room step (T-1, B-33, N14-09). The kiln's queue settles first, and every piece goes in one batch, so no piece of a packed home stands. One packed lantern then holds every piece's full materials, and every chest's and the kiln's items. It also holds what each crafting table made and the inputs of what it had not, as [the home's crafting table](home.md#the-crafting-table) says. The level and the sparks stay on the group. `packHome(step, home, trigger)` in `src/lantern/pack.ts` is the one pack, and each trigger names itself:

| Trigger            | When it packs                                                                                                                  | What refuses it                                                                                               |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------- |
| `dry`              | The room's, once a dry home's due second passes.                                                                               | A lit tank, its night, a member in the world, knocked out, or dropped within 15 min.                          |
| `by-hand`          | A member's, from the lantern's window: Pack the home, then a second press.                                                     | A lit tank, its night, a member knocked out.                                                                  |
| `left`             | A home of one, as its player joins another group or leaves, as [the group's page](group.md#joining-and-leaving) says.          | Its night, its player knocked out.                                                                            |
| `room`             | The room's, when the valley runs short of free ground, as [packing for room](#packing-for-room) says.                          | Its night, a member in the world, knocked out, or dropped within 15 min, and for a lit home its 30 min grace. |
| `room-under-floor` | The room's, under 5 free spots when nothing packs for room at the 30 min grace, as [packing for room](#packing-for-room) says. | As `room`, with a lit home's grace cut to the dry pack's: 10 min after the last clean exit.                   |

The command is `lanterns.pack`, with no payload, refused `no-home`, `lit`, `night-called`, `member-downed` and `downed`. `night-called` holds from the bell until the night's column has drawn back, so its wall never moves under it. Cargo on the ground in the land stays where it lies. A chest open in a member's window closes, and its stacks travel.

The packed lantern is the group's and no cargo: it never drops, cannot be taken, and stays in its world. It keeps with no time limit (N14-10), and the bag's window shows it beside the bag. `PackedLanternTrait` keeps its group, the second its light went out, and its stacks, one entry an item for plain stacks and each stack that carries data as it is. `packedLanternSave` keeps it under `packedLanterns`, on the room alone.

Planting it is a home's planting with L, free, at the group's level and with a full tank. Every plant fills the tank, whatever packed it: the price of a pack is rebuilding every piece by hand. The leader plants it while in the world and active in the last 10 min, `idleSeconds` in `src/group/idle.ts`; otherwise any member in the world does. The first accepted plant wins, and a second in the same step is refused `home-exists`.

A take-only crate then stands on the first dry spot 1.6 m round the post, from the planter's side, clear of rocks, trunks and pieces, else on a dry, clear one at the light's edge. With every spot taken it stands 1.6 m toward the planter. It has the home chest's look and the record's stacks. Only the group's members open it, it takes nothing in, and it goes once emptied. Pieces are never placed for the player. A home that packs again takes a crate still standing along.

On entering the world, a member of a packed home reads one card: the day the light went out, what travels with the lantern and who plants it. A home the room packed for room while it still burned adds one line, that the valley needed room for new homes and its materials and items wait in the crate beside the lantern once it is planted again, `roomPackedLine` in `src/lantern/packLines.ts`. The group's window then reads that pack in its log as "The valley needed the room, so the home was packed into its lantern". A group with no members and no player to return to ends, its packed lantern with it.

#### Packing for room

The valley's plot survey, `src/maps/plots/valley.plots.json`, lays 406 spots on the valley map. A spot is free where a stranger could plant on it now: the ground's rule passes, and no home's post stands nearer than `strangerSpacing`, two lands and the gap of woods. `listFreeSpots` in `src/lantern/roomPack.ts` reads them. Homes are still planted by eye anywhere the rules allow: the spots only count the free ground. The survey holds the valley map's spots alone, so on any other map, such as the forest edge, the room packs nothing for room.

The valley aims to keep 15 spots free, `freeSpotReserve` in `src/lantern/packOrder.ts`, a target and never a refusal: a planting always goes ahead. When a planting leaves fewer free, the room packs one absent home with the `room` trigger in the planting's step. It does the same on its first step on a world, and every 10 s while the valley stays short, so the reserve comes back as homes become eligible.

The order is `listPackOrder`: dry homes first, the longest dry first, then lit homes, the lowest level first, then the longest absent. A home's size plays no part: a built home packs like any other, and its pieces come back as materials in the crate to rebuild by hand. A lit home waits 30 min after its last member leaves, `litPackGraceSeconds`. The room never packs a home with a member in the world, knocked out or dropped within 15 min, a home whose night is called or fought, or a home whose sleeping record it cannot read. It also passes over a home whose packing alone frees no spot, because another standing home reaches every spot it reaches. One home packs a pass. A spot that only several homes free together waits for the valley to have no spot free, as the next paragraph says, and then those homes pack in the pass in its place. A pack that fails leaves the world as it was, logs an error, and the room tries the next home, or the next set of homes.

With no spot free and no home that frees one alone, the homes that together hold a spot pack in one change, all or nothing, where every one of them may pack. Of such sets, the one whose last home comes earliest in the order packs first, then the one of fewer homes.

So a new player can always plant, the room cuts the wait under 5 free spots, `freeSpotFloor`. When neither one home nor a set packs for room there, it tries both again with the `room-under-floor` trigger, and a lit home waits only the dry pack's graces: 10 min after the last clean exit.

A group whose last departure went unstamped counts from the room's opening as a drop: one with no exit stamp, or with a member seen in the world since an exit stamped before the room opened, as when a room stops. An exit stamped while the room runs stands, since the room can hold a dropped member's character for a while after the drop. It waits 30 min from the opening, or 15 min under the floor.

When no home can pack, nothing packs and the valley stands below 15 free. The room logs one line each time it crosses below, with the free spots and the homes. It logs again only after the valley is back at 15 free.

### Before leaving

The group's window and a home's window both say the hour the light lasts to, in the player's own time, and that a crowded valley may take the land sooner while everything travels with the lantern (R3-3). `readLeavingLine` and `crowdedValleyLine` in `src/lantern/fuelLines.ts` hold the words. The platform's own leave confirm takes no line from a game, so the windows say it before the player leaves.

## Raise the group's level

A group rises one level for each rising night its members hold at its home, from 1 to 12. The rises to levels 2 and 3 never wait, and a replay below level 4 holds once a night. From the rise to 4, a home holds one night between nightfalls, a rise or a replay, as [the bell](night.md#the-bell) says. The rises to levels 4, 7 and 10 each need a guardian's spark, and the rise to 12 the Heart's, beside the materials and a held night. Every other rise needs its materials and a held night alone. Each level's way up, stake, tank and what it opens are one row of `ladder` in `src/lantern/ladder.ts`.

- **A spark:** the group's, never taken and never dropped, `Spark` in `src/lantern/sparks.ts`. It carries its depth, Deep 1 to Deep 4, or `any`. Only the playtest and the bench grant an `any` spark, which serves every rise but the Heart's 12. Deep 1 serves the rise to 4, Deep 2 the rise to 7, Deep 3 the rise to 10 and Deep 4 the rise to 12, and a deeper depth serves a shallower rise. A group may hold several, in `GroupTrait.sparks`. A group saved before this rule keeps its level and every spark it holds. A Deep 1 spark it kept past level 4 serves no later rise, and its home's light lays one ring for each spark the rule has spent, so a level-6 home lays one.
- **The materials:** a rise's stake, `readRiseCost(level)` in `src/gathering/resources.ts`, read from the ladder's row. It is nothing at level 2, then 40 embers and 80 wood at 3, up to 600 embers, 480 heartwood, 30 iron and 240 sulfur at 12, as [the night's table](night.md#the-night-it-calls) lists it.
- **The rise:** a held rising night calls `raiseLevel(writer, lantern, roster, nowSeconds)` in `src/lantern/levels.ts`. It counts the night, raises the group a level, fills the home's tank and spends the shallowest spark that serves, and an `any` spark only when no spark of a depth does.

A held replay calls `countHeldNight(writer, lantern, roster)`, which counts the night and raises nothing. `grantSpark(writer, group, spark)` gives a group a spark, and the playtest's spark buttons, such as `Home: a depth-1 spark`, send it without a clear. The playtest's `Give: the next rise's materials` button, `playtest.giveRiseCost`, gives the creator the rise's cost, its embers in the bank. A raise is refused `top-level` at 12, the top of the ladder's table, `readNextLevel(level)`. Each raise widens the light, and `LanternRaisedEvent` on the lantern carries the level reached and the roster. Every page that draws the lantern answers the event with [the rise's moment](#its-look).

`readLadderRows(homeLevel)` in `src/lantern/ladderRows.ts` reads the ladder as a screen shows it, 0 for a player with no home. Each of the 12 rows holds the following:

- **What it asks:** the stake in the bag's names, the spark in `readSparkNeed`'s words, and whether it takes a held night. The numbers are `ladder`'s.
- **What it gives, in a player's words:** what the level opens, a light or a tank that grows and the Pine's full cache at a new depth. A reward the build does not hold yet is left out, `unbuiltOpens`.
- **Its state for the home:** reached, next or later.

A guardian's clear is the spark's one source, as [the guardians](landmarks.md#the-guardians) say, and the Pine pays none. A fixture lantern's bell that no player rings, such as the night bench's, calls a free rise; a player who rings a fixture's bell pays the stake like any ringer.

### See every level

U opens the lantern's levels anywhere, `LadderScreen` in `src/hud/LadderScreen.tsx`, and so does the Lantern levels row of the Escape menu. U or Backspace closes it. It stands on the home's next level, or on the top one once reached. A and D, the arrows or a click open another level, and Space goes back, unless the player tabbed to a button. [The look's page](../ui/style.md#the-lanterns-levels) draws it.

- It reads [the ladder's rows](../../src/lantern/ladderRows.ts) and no price of its own, and leaves out a reward the build does not hold.
- The next level counts what the players inside the ring have put in the lantern against each cost, up to the cost, as [the lantern's window](#open-the-lantern) shows it, and the group's spark. A level behind or beyond shows its costs alone. While the home's rising night is fought, each cost counts as put in whole.
- A player with no home, alone or in a party, sees every level with nothing put in, and L takes the lantern out from it.
- It reads the player's own group alone, so no other home's level or place shows.
- Its one action at the home lantern is Put in at the lantern, on the interact key, which opens [the lantern's window](#open-the-lantern). Away from it the action opens the map.
- It holds the player's input, so no key walks the character, and the world runs on behind it. A blow flashes its edges red, and a knock-out closes it. It shuts the map and the group's and the lantern's windows as it opens.

## Open the lantern

The interact key, E, or the Lantern button on a phone, opens the window of a lantern of the player's group within 3 m, or of the home whose night card the player is on as a helper, as [a helper's window](night.md#the-window) says. It shows the lantern's level, and its fuel as the time left over the tank's cells, such as "3 days", with the day and hour it runs out on a hover. A dark home's window shows its pack in the place of the next level's gifts.

A home's window lays the next rise out in three plates, `readLanternWindow` in `src/lantern/windowState.ts`, drawn by `src/lantern/LanternWindow.tsx`:

- **The bag**, drawn as the bag's own screen draws it, with the player's embers over it. A click or a drag opens the amount picker, which puts in on its confirm, and a right click takes back, as [the night's window](night.md#the-window) says.
- **The level:** the seal now and the next one dashed, and the spark the next level needs. A guardian's of that depth or deeper serves, or the Heart's, and the Heart's alone for 12, worded by `readSparkNeed` in `src/lantern/needSources.ts`.
- **Each material it costs:** what the players in the ring have put in against the cost. Under it stands what the reader has where that covers the rest, such as "You have 400", embers as "You have 20 and 387 banked". Where it does not, the card's edge turns red and names the main source, such as "Deep 2 trees, chests", `needCardSources` in `src/lantern/needSources.ts`. A picked [boost](night.md#the-boost) is one more need, its embers a head times the players. Then each member's spot, what the level gives by picture, name and number, and the fuel.
- **Tonight:** a rise or a repeat, the difficulty, [the boost](night.md#the-boost), who fights, what a win pays and a loss returns, and Start, as [the night's page](night.md#the-window) says.

## Feed the lantern

At the home lantern's window, the fuel's empty cells take embers. Where none takes a press, the line under them says why: the player has no ember, the night is called, or the window is a helper's, `readFeedLine` in `src/lantern/fuelLines.ts`. The room's answers stand on the same line for their few seconds. A press on an empty fuel cell opens the amount picker on the embers up to it, with what they add, and its Feed button sends `lanterns.feed` with the window's lantern and the embers the picker names. The room takes them carried first, then banked, or as many as the tank takes, and never more than the button said, and the window's line says how many came from each, such as "Fed 5 embers: 3 carried, 2 banked.". It feeds the nearest lantern of the group in whose light the player stands, and refuses where that is not the window's. A bench's builder bots refuel through the same command, with a null lantern, which is the nearest.

One ember gives 12 hours of light at every level, `emberSeconds`. A feed takes an ember while the tank has room, and the last one tops it up to full, so a top-up may use part of an ember. Before the player spends them, the picker says what they add, such as "Adds 30 h, filling the tank". Carried and [banked](gathering.md#embers-carried-and-banked) embers both feed it. A tank within a minute of full, `fullTankSlackSeconds`, counts as full, so a second press just after a feed spends nothing. A feed is refused for one of these reasons:

- `no-lantern`: the player stands in the light of no lantern of the group.
- `no-embers`: the player has no embers, carried or banked.
- `full`: the tank is full.
- `night-called`: the lantern's ward night stands. The tank's clock stands still from the bell to the night's end, so a feed waits for the end.

Every page that draws the lantern answers a feed: the flame stands up to 1.8 times as tall and its light burns up to 2.2 times as bright, then settles over 1.6 s, and the feed's sound plays from the lamp. The page reads the feed from the fuel left rising by half an ember or more, so a relight swells it too, and a night's hold, which stands the fuel still, swells nothing. The values are provisional, for the Deep's play check, in `src/lantern/feedBeat.ts`.

## Start the night

A member opens the home lantern's window with E, the interact key, within 3 m of it, and starts the night there with a hold, at any hour, as [the night's page](night.md#the-window) says. Each member puts in embers and materials from their own spot, as [the deposit](night.md#the-deposit) says, and the total pays for the rise. A refusal names what is missing, before anything is spent, from the one table of lines in `src/lantern/lines.ts`.

`mayRingBell(record, playerId, actingLeader)` in `src/lantern/bell.ts` says whose bell it is: any member's of its group, or anyone's at a lantern no player planted.

The prompt at the lantern names what the night waits on, such as "The lantern: ready for level 5" or "The lantern: 2nd in line".

The top bar shows the home's seal and "Level 4" on its left for six seconds after the level rises, `RisenLevelTag` in `src/hud/DayTrack.tsx`, and never at rest, so the time stands alone. The lantern's window and the map's card hold the level. It hides while a night the player holds is fought, their home's or one they help defend, since that night's strip carries a seal of its own. A resting bell's line, "Bell rests" with its clock, stands under the time from anywhere. [The top of the screen](../ui/style.md#the-top-of-the-screen) says where each part stands.

Until the player's group has held its first night, which raises its home to level 2, the day's line shows the phase's mark alone and no count to the world's nightfall. The world's night brings no creature to a home, so its count would read as a second night beside the one the tracker says the player starts. Its three warning sounds, two minutes, half a minute and the nightfall, stay silent too. A player who joins a group that has held a night reads the count from the start. `PhaseLine` in `src/hud/DayTrack.tsx` draws it, provisional for the play check.

While the player stands in the home's light by day, the line under the time says the night's state where the player can act on it, `BellLine`. The state is "Tonight is ready: ring the bell", "Bell rests" with its clock in red after a lost night, "Next night at nightfall" where the day's night is held, or "Next repeat at nightfall" for a repeat below level 4 that waits. The time above it counts down to nightfall, such as "6:00 left", so the line draws no clock of its own. A night not ready shows nothing there, and the lantern's window says what it needs. The line reads the window's own judgement of a start, `readStartState` in `src/lantern/windowState.ts`, so it never says ready where the room refuses the start. During a night [the night's strip](night.md#the-home-night) stands under the bar and this line goes.

The lantern's window, the bench, a chest, the kiln, the map and the lantern's levels each keep [the rules every card keeps](../ui/style.md#the-rules-every-card-keeps), such as what dims and what hides behind them. `OpenCardFlag` in `src/hud/openCard.tsx` marks the page while one is open.

## Craft

A player crafts from one menu, the Crafting tab of the inventory window that Tab opens, everywhere, `src/lantern/CraftingPane.tsx`. The bag keeps its place on the left, and the pane beside it keeps one size whichever tab, search or recipe it shows, as [the inventory window](../ui/style.md#the-inventory-window) lays it out. Where E opened a station, such as a stash, a kiln or a cargo bag, the station stands alone under its name, with no tab beside it, as Rust shows a furnace. E on a crafting table opens the same pane, under the table's name. With no station open, a Record tab after Crafting shows the player's own counts: nights helped, caches taken and Pine wins. Over every tab the pane's head shows [the bank's cell](gathering.md#embers-carried-and-banked) and the embers carried beside it, even when they are 0, with Bank all after them while the player carries embers in a light that banks. A bag stack of embers dragged onto it banks.

The heading's right end, beside the open table's name or the tab row, names where the player crafts and how many recipes the player can queue a batch of now, such as "Tier II · 3 ready". At an open table that makes its recipes it reads its tier with the hammer's mark. At a table with no roof over it, it reads "Needs a roof". At a table its home's night shuts it reads "Shut for the night", and at one whose night is over before it or its roof has returned "Not back yet". Otherwise it reads "In the field". The pane holds, from the top:

- **A search field**, always shown, with "Search recipes" in it. It matches a recipe's name, an input's name and a refit's gun or tool, so "blackwood" finds every recipe that takes blackwood. While it has the focus, the keys type and no game key fires.
- **The recipe list**, which takes the pane's height the other parts leave, about eight rows at a table, one row a recipe, each one height: the picture, the name, and the time a craft takes, or what it waits for. The rows the player can make now lead, then the open rows short of materials, each group in the ladder's order. The locked rows fold into one line after them, such as "14 more locked", which a press opens and closes. In the field, where only the place locks them, the line says so, such as "3 more at a crafting table". A search shows every row it finds, and the first hour's recipe stays out of the fold. An open locked row stays readable and names what unlocks it.
- **A row's lock:** away from a table, with a table of the group's home on the page, a row reads "At your crafting table", with the level where one is owed, such as "At your crafting table · Level 5". Its line says "Stand at your crafting table to make it". With the table in reach but not open, a row reads "Open your crafting table" and its line says "Press E at your crafting table to make it". With none in sight, it reads "Needs a crafting table" and its line says "Make it at a crafting table under your home's roof". A page holds only the pieces near the player, so a table out of sight says nothing of the home, and the line never claims there is none. At a table it reads "Level 4" or "Needs the Revolver", and below the row's tier "Table tier II". At a table with no roof it reads "Needs a roof", at a table not back yet "When it returns", and at a table its home's night shuts "After the night".
- **The selected recipe:** its output and how many, where it is made, its time for the amount, what one does where the data says, such as a heal's numbers, and each input with the amount needed and the amount held, red where it is short. Then the amount, stepped with − and +, or Max, the most the bag and the bank afford, then Craft. A refit stays at one. A locked recipe shows its lock and the next action in Craft's place.
- **At an open table, MAKING and READY:** MAKING shows the table's orders, every member's, and READY its 5 slots of what it made, with Take all, as [the home's crafting table](home.md#the-crafting-table) says. A member cancels only an order of their own.
- **In the field, the queue:** a cell an order, up to 8, all 8 in one row that never scrolls, with the whole queue's time. The head's ring fills round its cell as it is made, with its seconds left. A press on a cell cancels that order, as its × and the line under the cells say.

With the focus in the search field or the list, the up and down arrows move the selection and Enter crafts. From the list, the left and right arrows step the amount. Tab closes the window from the search field as from play. Backspace closes it from the list, and deletes text in the search field. The window opens on the recipe the first hour's current step asks for, such as the bandage while the tracker asks for two, `readLeadRecipe`, and otherwise on the first row the player can make. Opened from play or from another tab, the focus starts on the selected row. The recipe shown selected is the one kept, by its item, the first open one where a search hides the last, so it stays selected while the list reorders, such as after a craft spends the bag. Elsewhere the arrows walk, as W and S do.

A bandage and the pick are made anywhere, by hand. Every other recipe is made at a crafting table of your group's home, under its roof, as [the home's crafting table](home.md#the-crafting-table) says, and the table's tier gates the recipes of the later levels. The lantern makes nothing, and its prompt names its own key alone. The table's prompt names what stands ready on it first, such as "Rifle ready", then the first hour's step made there, such as "Make the rifle". The first hour's bandage step reads "Craft Bandages anywhere on Tab", the item's name as the bag reads it. An order a table took into the player's queue before tables kept their work finishes there, since the queue lives on the character.

| Level | Unlocks                                                                              |
| ----- | ------------------------------------------------------------------------------------ |
| 1     | The pick, which mines ore and sulfur, the bandage                                    |
| 2     | The charcoal rounds, and doors, which the hammer builds                              |
| 3     | Window walls and stairs, which the hammer builds, the rifle                          |
| 4     | The double action, the straight-pull rifle, the grade-2 axe and pick, the garden bed |
| 5     | The tonic, and the group's chests hold 24                                            |
| 6     | The blackwood revolver, the blackwood rifle, a third heal slot                       |
| 7     | The grade-3 axe and pick, the heart-charcoal rounds                                  |
| 8     | The heartwood revolver                                                               |
| 9     | The heartwood rifle, with the scope and brace                                        |
| 10    | A fourth heal slot                                                                   |
| 11    | Blackwood facing, which the hammer builds                                            |
| 12    | The finished claim                                                                   |

A refit opens at the ladder's level and also takes the gun it refits, so the double action opens at 4 and needs the start revolver in the bag. Each row's level is the one row of `ladder` in `src/lantern/ladder.ts` that opens it. Doors, window walls, stairs, the garden bed and the blackwood facing are no rows: the ladder opens them for the hammer, as [the home's levels](home.md#costs-and-levels) say. Its screen lists each as "Built with the hammer", and a door as "Built into a doorway with the hammer".

The spears and the spike row are no rows. Their items stay registered as retired items, so a bag a record kept with one loads with it gone, and a queued order of one gives back what it took. Level 5's larger chest makes nothing: the ladder's screen shows it.

The rows are data, `benchUnlocks` in `src/lantern/bench.ts`, each a `BenchItem` with a name, an icon and its cost. A row draws the item's picture as the bag draws it, and an output no bag holds draws its picture in `src/items/icons.ts`, or its icon. Each cost is the gathering's `benchCosts` in `src/gathering/kinds.ts`, by the item's name, such as 24 wood for the pick. A craft takes the embers carried first, then banked, and the rest from the character's bag, and the pane's line says how many came from each. A round's row makes a batch: 6 revolver or 3 rifle rounds of a crafted tier for a charcoal, or a heart-charcoal, and 8 sulfur. A gun's plain round needs no row, as [the weapons page](weapons.md#keys-and-rounds) says.

The rifle costs 27 ember, about two nights' pots. A refit's row also takes the gun it refits, drawn or not. The double action costs 60 ember, 32 blackwood and the start revolver, so a player who never leaves the light cannot buy it.

The blackwood revolver costs 123 ember, 48 blackwood and the double action, and the heartwood revolver 304 ember, 64 heartwood and the blackwood one. The three top refits, the magazine refit, the heavy refit and the heartwood revolver, cost 183, 304 and 304 ember. They are one set, `topRefitEmber` in `src/gathering/kinds.ts`, the economy run's first knob. Every price is an estimate the economy run tunes. The axe's and the pick's refits are [tool tiers](gathering.md#tool-tiers). The items but the pick, the tools' refits and [the weapons](weapons.md#keys-and-rounds) are placeholders, and [the heals](deep.md#the-heals) take the night council's rows. Each of the rifle's refits takes the rifle below it, as [the weapons page](weapons.md#the-long-guns-refits) lists them, with its ember and a material of its depth.

### The queue

Every craft takes time. What is made anywhere, the bandage and the pick, joins the player's own queue, as Rust's does, `src/lantern/craftQueue.ts`, and the room runs it wherever the player goes. What needs a table joins the table's queue and lands in its READY slots, as [the home's crafting table](home.md#the-crafting-table) says, and both queues run on the same rules. A first table of times, `craftSeconds`, is the one place they are set:

| Craft                        | Seconds a batch |
| ---------------------------- | --------------- |
| A bandage or a round's batch | 4               |
| A tonic                      | 6               |
| A tool or its refit          | 10              |
| A gun's refit                | 20              |
| A gun, the finished claim    | 30              |

An order is up to 50 batches of one recipe, and a refit's order is one. The queue holds 8 orders and makes them in turn. Each way an order ends leaves the player the inputs or the item:

- **Done:** on the player's own queue each batch goes in the bag as its time passes, and an old order's refit lands in the slot its gun or tool left. At a table each batch goes in READY, and a refit waits there too.
- **Cancelled:** a press on its cell, `lanterns.cancelCraft`, or `lanterns.cancelTableCraft` for an order at the open table, gives back every batch not made yet. Only the member who placed a table's order cancels it, and another is refused `not-yours`. The embers the bag paid go back to the bag first, so a queued craft never banks a carried ember, and the rest go to the bank. The other materials and a refit's gun go back to the bag. Where the bag has no room for them, the cancel is refused `bag-full` and the order stays.
- **A full bag, or a full READY:** a finished batch with no room waits at the head, in red. On the player's own queue the HUD and the queue say "Bag full", and the pane's line says to make room. It lands once the bag has room, and the next batch starts then.
- **A knockout that drops cargo:** a table's orders stay where they are. On the player's own queue the room cancels every order first and gives back what each had not made, as a cancel does, so the queue shelters no cargo, the embers the bag paid among it. [The cargo bag](deep.md#the-cargo-bag) then takes the bag's cargo as if nothing had been queued, and a refund the bag has no room for drops in the cargo bag with it. A batch that landed before the knockout stays. The knocked-out panel says "Your crafts were cancelled".
- **A knockout that drops nothing:** the queue runs on, such as one the bank paid with no cargo in the bag, or a fall in the Pine's fight. A craft's output is never cargo.
- **A disconnect and a restart:** the queue's clock is the Unix second, as the kiln's and the tank's are, and the queue is kept in the record that keeps the bag. A batch whose time passed while the player was away lands at the room's next step. A head stamped past a room's clock starts at the room's now, and a head that was done and waiting for room stays done.

The command is `lanterns.craft`, with the item and the batches. It takes every batch's inputs at once and is refused as follows:

- `locked` below the item's level.
- `no-bench` with no crafting table of the group open in the player's window or within 3 m, for any recipe but the bandage and the pick. Its line names the next action as the pane's lock does: "Stand at your crafting table to make it" with a table of the group in sight, else "Make it at a crafting table under your home's roof".
- `table-no-cover` at a table with no roof of its home over it, and `table-not-back` at a table that, or whose every roof, has not returned from its home's night.
- `table-tier` at a table whose tier is below the recipe's.
- `not-enough` where the player's carried and banked embers, or the bag, hold too little for every batch.
- `queue-full` past 8 orders in the queue it would join, the table's or the player's own, and `one-at-a-time` for a refit of more than one.
- `no-gun-to-refit` or `no-tool-to-refit` without the item a refit takes.

It is refused `home-gone` from a home's bell until its night ends at the home's table, which [the night's sweep](home.md#the-nights-sweep) has taken. The pane's line names the level a row opens at or the materials the player lacks, with the next action.

The HUD shows the queue's head at the bottom right, just above the weapon bar, where Rust stacks its queue: its picture inside a circular fill ring, its name and seconds left, and how many wait behind it, or "Bag full: make room" in red. Over it, each landing reads what it gave, such as "+1 Bandage", "+2 Bandage" where one step lands two, or "+1 Bandage, +1 Pick" where it lands both, for about 3 s, as Rust's "+1" line does. The room counts each landing on the queue, so a cancel's refund never shows as one. It steps aside while the inventory window is open, which shows the queue itself. `src/lantern/CraftQueueHud.tsx` draws it.

## What the world keeps

The saves keep every lantern in the world's own record, one record a lantern, so it is there after a room restarts and after a reload. `lanternSave` in `src/lantern/save.ts` keeps the whole trait, and `groupSave` keeps its group's level, bell and sparks beside it. The engine keeps its prefab and its place beside them.

Version 3 of the save moved the level, the rise, the bell and the list of player ids into the group's record. A version 2 record comes back as a home with no group, which the room's `adoptStrayLanterns` gives its planter's group, or a new group of one at level 1. No published world holds one. A version 1 record's UTC day of its last rise comes back as the start of that day. Version 2 of `groupSave` drops the group's last rise, which no wait reads now, and gives a version 1 group no sparks. Version 3 adds the group's held difficulties, its day's rise and replay marks and its rest, which an older group takes as none held, -1 and -1. A group that comes back with a malformed one of these is refused, as for its level and sparks. A lantern saved under the 7-day tank comes back with its stamp as saved, though longer than its level's tank holds now, and burns down from there. A group's room record saved before the exit stamps comes back with both at -1.

Version 5 of the lantern's save adds `pausedAtSeconds`, and a lantern from before comes back with its clock running, at -1.

Version 6 drops each lantern's kind, place and dark cause: every lantern is a home, dark only when its tank runs dry. No published world holds an outpost, and a record saved as one loads as a lantern of its group. Version 5 of `groupRosterSave` drops an outpost's planting and put-out from the group's log.

Each piece built on a lantern's land carries `LanternPieceTrait`, which names its lantern, and `lanternPieceSave` keeps that link. `listLanternPieces(world, lantern)` finds a lantern's pieces. The game lists both saves on `defineGame`'s `worldSaves`, as `lanterns` and `lanternPieces`, in `src/game.ts`. A room that restarts finds the lantern's fuel less the hours it was closed.

A home keeps its land until it packs, as [the pack](#the-pack) says. A checkpoint reads the whole world at one tick, as [the engine's saves page](https://wiki.spawnite.com/engine/structure/saves/when-saves-are-written/) says, and a pack runs in one step. So a world's record holds the home with its pieces or its packed lantern, never pieces gone with no record holding them. `test/lantern/save.test.ts` restarts a room on each side of a pack.

Version 4 of `lanternSave` drops the salvager and the kept fuel of a home put out at its group of one's join, and brings such a home back dry, to pack.

## Read a lantern's light

`readLanternLight(world, entity)` reads one lantern's light, and `readLanternLights(world)` reads every lantern's. Each read gives the following:

- `position`: where the lantern stands, its foot on the ground.
- `radius`: the light's radius at its level, in metres, lit or dark.
- `landRadius`: the land it holds from planting, 20 m.
- `group`: its group's entity.
- `level`: its group's, 1 to 12.
- `isLit`: whether its tank holds fuel.
- `isLow`: whether a warning stands, from a quarter of its tank.
- `warning`: which warning stands, as [The warnings](#the-warnings) says.
- `fuelSeconds`: the seconds of fuel left.

`addFuel(writer, lantern, embers, nowSeconds)` feeds embers, one at a time while the tank has room, and answers how many it took. A dark lantern lights again from `nowSeconds`.

Every page holds every lantern and every group wherever its player stands, so the night and the map read each light. A page reads a lantern's light once its group has arrived.

## Its look

A lantern is a post with an arm and a hung lamp, the model [the props page](../model/props.md) describes, with a flame inside its glass and a point light that reaches about two thirds of the light's radius, so its light stays round the post. Where the light stops is the scene's light mask's clean line on the ground, with the dark lying past it, not a ring of the lantern's own.

A lantern burns at every hour, since its fuel and its claim never pause, but the sun outshines it. By day its glass shows a faint glow and its light reaches nothing. Its light follows the sun's height alone, `readLampShare` in `src/night/clock.ts`: none with the sun 3 degrees up or more, whole with it half a degree under, eased between. On the cycle's sun that rises through the dusk, from about a seventh of the night's strength at the dusk's start to a half at its middle and nearly whole at sunset. It is whole 15 s into the night and goes 40 s after sunrise. Every lamp's light, a claim's glow and the home's edge read that one share, though the edge stays at every hour while the hammer is out, as [the home](home.md#build-with-the-hammer) says. The night's light mask carries the pool on the ground, so the lamp's own light stays low and lights what stands in it, such as a player 2 m from the post.

The pool's warm light is whole up to 6 m over the ground, a home's two storeys, and gone by 9 m, so a tree standing in a home's light keeps the wood's night in its crown. The height is provisional, for a play check, and `createNightMask` in `src/night/NightViews.tsx` sets it.

A rise has a moment at its lantern, on every page that draws it. The flame, its light and its glass swell for 0.5 s, stand at their peak for 0.25 s and settle over 1.25 s at the new level's light, `src/lantern/riseBeat.ts`. One chime plays from the lamp, heard across the home's light. The flame stands up to twice as tall, and the lamp gives one and a half times its light more, by the same share as its light, so by day the flame and the glass carry the moment and the ground takes no pool. A rise settles as its night ends, so the page waits for the player to continue past the night's result, even one that waits behind another night. It adds no light, draw or material. The fill a rise gives the tank swells and sounds as no feed. Its strengths and its sound are provisional, for a play check.

A lost siege puts the lamp out till the day, as [the night](night.md) says: its flame, its glass and its light go dark while its fuel stays.

A home lays one ring in its light for each spark its group spent (B-23), from the light's edge inward, `readSparksSpent(level)` in `src/lantern/sparks.ts`: a level-7 home lays two. The room gives the home's gameplay light its count, `keepNightLights` in `src/night/light.ts`, and the engine's light mask draws the rings on the ground and the grass alike, a sharp warm edge and a soft tail each, `src/night/rings.ts`. They are faint by day and clear at night, and a new ring appears at a rise. The strengths and the spacing are provisional, for a play check.

## The carried lantern

Every character carries a lantern on a hook at the pack's left shoulder, at every hour and whatever he holds. It is resin light, as a claim's lantern is: the dark stops 3 m round its carrier. The claim keeps everything else: the land, building, the bell and its 12 to 20 m pool.

The lantern hangs on a hook at his left shoulder under its small tin hood, so from the camera behind him the glass shows beside his head. Its lamp lights him and the ground round him at every quality level, on the carrier's own page and, as the crowd paragraph below says, on other players' pages. Its warm light falls off over about 8 m with no edge, faster than linearly, past the 3 m pool the rules keep: the picture's falloff and the rules' pool read apart. Unlike a claim's pool, the carried pool falls to none at its 3 m line, and the mask's dark comes in over 3 m centred on that line, from 1.5 m round the carrier to 4.5 m, so no ring follows the carrier. A handful of moths flutter round the glass at night. `carriedLantern` in `src/night/light.ts` holds the pool, placed from the carrier on the step, and `src/lantern/PackLantern.tsx` draws the lantern on the pack.

In a crowd, each page lights only the viewer's own lamp and the 7 other lamps nearest the viewer's character. Every other carried lamp keeps its lit glass and its core and lights no ground, and the 3 m gameplay pool stays in the light mask for every carrier. A lamp fades between the two states over 0.8 s, and a keeper must stand 3 m nearer than a lit lamp to take its place, so two keepers at about the same distance never swap. At most one lamp past the 7 gives light at a time while one fades in and another fades out, and a change of the viewer's character may hold one more for one fade. Changes closer than a fade apart hold no more than that one: the faintest fading lamp past it goes dark. The viewer's own lamp is whole from its first frame.

Past about 50 m a carried lamp shows as the engine's glow sprite, a 3-pixel amber point, so a far keeper still shows where he stands at every quality level. The lamps the crowd lights rank ahead of every other light in the engine's light pool, so they take at most 10 of its 32 slots. A crowd of 40 thus lights the ground no more than a group of 8, and no lamp goes dark by the pool's rank. `src/lantern/crowdLamps.ts` ranks the lamps.

A development page, and one that `spawnite play profile` opens, takes `?crowdLamps=` to price the lamps apart from the bodies that carry them, with no code edit between runs. It names how many other keepers' lamps keep their whole light, `all` of them, or `none`, which puts out the viewer's own light too.

The carried lamp is always lit, at every hour and through a knockout, and no key or button puts it out. It shows its carrier to every player, and a Deep shade or a landmark's watch notices the carrier by it, as [the Deep's noticing](deep.md#the-deeps-shades) says. The HUD shows no mark for the lamp. A lamp plays no sound of its own.
