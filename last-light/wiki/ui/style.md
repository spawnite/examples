# The Last Light look

Last Light's cards are soot-black plates lit along their top edge, as iron is by a flame. Text is bone ink. The lantern's amber marks the light and what the player chooses. Numbers and icons come before sentences, and the lantern's level shows in its seal on every lantern screen.

The frames in `wiki/ui/frames/` show every screen drawn this way over the game, exported at 1600 pixels wide. The built window differs from its `lantern-window-*` frames where the decisions made on them say so:

- A player puts in and takes back in their own spot alone.
- The bag is drawn as its own screen draws it, six cells across.
- The difficulty's mark is a moon.
- A night that can ask four costs or more, such as the rises to levels 4, 7 and 12, lays them in two rows of three smaller cards, both rows kept before a boost is picked. A level of more than six gifts shows their names alone, and the levels screen keeps the details.
- The boost has a card for each step, "No boost" first, where the frame clears a pick with a second click. Each card names what its step adds, as [the boost](../mechanics/night.md#the-boost) says.

## The rules every card keeps

- **One main action**, in amber, with its key. Every other key sits quiet at the foot: Back, Close, Bench.
- **Numbers and icons before words.** "18 / 30" beside an ember, never "Ember: 18 of 30".
- **A sentence only where a player would ask a question:** where a need comes from, what a boost does, when the night starts. A card holds about twenty words of sentences at most.
- **The seal shows the lantern's level** on the lantern's window, the night's strip, the result card, and the top bar for a few seconds after the level rises.
- **A thing the player lacks says the act and the place,** such as "Chop dark trees in Deep 2", with the map's key beside it. Past level 3 the lantern's window is the guide.
- **A loss names its cause and one fix,** on one key, Continue, with the rest's clock where the bell rests.
- **A station's open card hides the HUD prompts that compete with it:** the quest line, the world prompts and the toasts. The compass, health, the weapon bar and a downed friend's row stay, and the world behind it dims and blurs.
- **The night's result card hides the whole live HUD behind it,** the touch controls and the corner buttons included, and blurs the world. It gives way to a window and to the knockout screen. A held home night's plate opens after the victory bell and the 5 s settle, and its parts land one beat at a time from the top down, over about 3 to 7 s, each in its place from the first frame. One press shows it whole, the next continues, and G reopens it whole.
- **Lead with what comes back.** A rising night's held side leads with the level, then the night's pot, since its stake is a purchase. A loss leads with the stake lost, a replay with half the night's pot, and an unfinished night with the stake back. The lantern's window and the result card match to the unit.
- **The player's own beside the night's.** The plate's list shows each player's share of the pot, the night's figures. The side column is the player's own: "You win" with everything the night paid them as one package, their share of the pot and any first hold's find, each item with its own picture, as [the pot](../mechanics/night.md#the-pot) says.
- **The stake's rows are their payer's.** "The stake", "Stake back" and "Stake lost" show what the player put in and got back, so a player who put nothing in sees none.

## One word for one thing

| Thing             | The words                                                                                                                                                                                                                                    |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The lantern       | "Home lantern" and "Level 4" with the seal. "Lantern flame" for its life in a night. "Lamp" is only the one the player carries.                                                                                                              |
| The night's start | "Start the night" is the one verb, held for a second and a half, in the lantern's window alone. "The bell" names only the rest after a lost night and its sound.                                                                             |
| The map's areas   | "The Deep, 1 to 4".                                                                                                                                                                                                                          |
| Before a night    | "Level 5 needs", each player's "spot", "If you win", "If you lose". Replay: "A replay needs nothing put in", "Level 5 needs, for the rise". With a boost: "Tonight needs" over it, "A replay pays its boost's 6 embers from what is put in". |
| After a night     | "Night defended", "Night lost" or "The night ended unfinished". A rise: "The night's pot", "The stake". A replay: "Half the night's pot". A loss: "Stake lost" in red, "The stake", "Stake back". Unfinished: "Stake back".                  |
| Clocks            | One clock per screen, named by its event: "Bell rests", "Wave 3 in", "It answers in".                                                                                                                                                        |

## What the player lacks

- "12 short" in red on the row.
- A locked action leads with the act that unlocks it, "Gather 12 more embers", with its name small above it beside a lock.
- Two blockers take a line each, in the order they clear: "Bell rests 4:12", then "Then gather 3 embers and 8 blackwood".

## Keys

The keys sit where ARC Raiders puts them first, and Rust second. V talks and B talks to the group, as the platform sets them, so no game key takes either.

| Act                                                      | Key                         |
| -------------------------------------------------------- | --------------------------- |
| The two weapons                                          | 1, 2                        |
| The axe, the pick, the hammer                            | 3, 4, 5                     |
| The quick item in hand, held for a wheel                 | Q                           |
| Use what is in hand                                      | The left mouse button, held |
| Interact, open the lantern's window, and get a friend up | E                           |
| Reload, held for the next kind of round                  | R                           |
| Turn the piece, with the hammer in hand                  | R                           |
| The whole valley, on the map                             | R                           |
| Centre the map on the player                             | C                           |
| Chat                                                     | Enter                       |
| The lantern's plant tool                                 | L                           |
| The lantern's levels                                     | U                           |
| The bag, the map, the group                              | Tab, M, J                   |
| Reopen the last held night's result                      | G                           |
| The platform's menu, over any window                     | Esc                         |
| Close a window, or go back                               | Backspace, or a gamepad's B |
| Crouch, look around                                      | C, Alt                      |
| Auto-run, on and off                                     | Z                           |

Space held starts the night in the lantern's window, Space continues, and Backspace closes or goes back. E closes the bag's window as Tab does, so E closes a stash it opened, and W, A, S and D walk the keeper on at the jog while the window shows, with no sprint. Both are provisional, for the next play. The chat shows its key's hint while idle only for a newcomer and for 10 seconds after another player's message lands, and its log comes back on a new message or when the player opens it. At every station W and S choose, E does one, Shift and E do all, R stores and T takes.

## The HUD in play

The frames are at rest (`wiki/ui/frames/hud.webp`), the item in hand (`wiki/ui/frames/hud-in-hand.webp`), a heal in use (`wiki/ui/frames/hud-heal.webp`) and the wheel (`wiki/ui/frames/hud-wheel.webp`). The game draws the hammer on 5 beside their two tools. It draws no lamp mark and no voice mark: the engine draws voice, as [the group page](../mechanics/group.md#voice) says.

- **Bottom right, the weapon bar:** the quick item's card over three tool tiles, and beside them a card for each weapon. A slot keeps its place, and the one in hand takes the amber edge and the full ink. `src/weapons/WeaponBar.tsx` draws it.
- **The weapon cards:** each names its gun with its picture, the rounds loaded and the reserve, so the second weapon's rounds read without a swap.
- **The quick item's card:** its picture, the count and Q, on the same cell as the tool tiles beside it. It names no heal amount, which the player learns in use, where the frames show one. It fills from its foot through a use, takes the amber edge in hand, and dims at none.
- **Bottom left, from the foot:** the health, the chat line, then a row for each member of the player's group.
- **Under the crosshair:** only what is in the hand, as [the quick item](../mechanics/deep.md#quick-use) says.

## The inventory window

One layout holds on every screen that opens with the bag, as Rust keeps the player's inventory still and swaps the panel beside it. `src/inventory/InventoryPane.tsx` draws it.

- **Left, the player's own column:** the bank's cell, then heals, the bag, the weapons and the tools. It never moves or changes size, whatever is open.
- **Right, the pane:** one size on every tab. What the player opened stands in it alone, under its name, with no tab to leave it for. A crafting table shows the recipes, then MAKING and READY.
- **The bag alone:** the pane holds Crafting and the record, and a Looks button opens the engine's shop.
- **Crafting:** search, the recipe list, the chosen recipe, then the queue. The order in work wears a ring that fills round its cell, and all 8 orders fit one row.
- **A home chest, a stash, a cargo bag or a crate:** its slots five across, then its own lines.
- **The kiln:** INPUT over OUTPUT with one arrow between, as Rust's furnace. What burns stays in INPUT, its cell lit with a flame and a bar, and the time left under it. OUTPUT has Take all. Under them a line for each thing it burns, with its time or its level, and nothing to press.
- **The lantern's window:** a window of its own, its bag on the left as the Tab window draws it.
- **A camp's chest:** no window. Its loot lands in the bag.
- **The foot:** the keys and hints stay where they are.

## Colour

| Colour         | Means                                                                                                                                              |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Soot plate     | Every card and strip: soot-black, warmer at the top, a lit amber edge, corner ticks and a faint grain that fades under small text.                 |
| Bone ink       | Text, numbers and icons. 62% for labels, 34% for what is locked or next.                                                                           |
| Lantern amber  | The light, the level, the one action, what is chosen and what is won.                                                                              |
| Harm red       | What is lacking, a loss, a creature at the lantern, low flame. Fills use #e2483d. Words use #ff6b5e, 6.2:1 on a locked action and 7.0:1 on a card. |
| Creature green | Only the creatures that want the lantern, as their heads are drawn.                                                                                |

The night's end blurs the world. A held night glows warm with sparks at the seal. A lost one goes cold and grey, with the seal smoking.

## Type

One face, Archivo, in three roles. Display and labels are condensed capitals, and sentences stay in sentence case. Sizes are HUD units, one pixel at 1080 rows, and scale with the screen's height, never its width.

A window, such as the lantern's or the levels, reads this scale:

| Role    | Size      | Example                                  |
| ------- | --------- | ---------------------------------------- |
| Display | 88 and 44 | Held, Level 4                            |
| Number  | 26        | 108 / 120                                |
| Action  | 21        | Start the night                          |
| Body    | 19        | Kill creatures, open chests, hold nights |
| Label   | 15        | Put in for level 5                       |

The HUD in play reads a quieter scale, as ARC Raiders and Rust set theirs near 13 to 18 pixels at 1080 rows. Its sizes are the `--ll-play-*` tokens in `src/styles.css`, one place for every line over the world:

| Role     | Size | Example                                      |
| -------- | ---- | -------------------------------------------- |
| Title    | 44   | Night held                                   |
| Headline | 32   | Level 2, Wave 1 cleared                      |
| Banner   | 24   | The lantern's share on the night's strip     |
| Number   | 17   | Wave 2 / 3                                   |
| Lead     | 16   | Take a guardian's spark                      |
| Body     | 15   | Shoot runners before they reach the lantern. |
| Fine     | 14   | Beat the strongest creature at the fort      |
| Label    | 12   | Lantern                                      |

Fine is the smallest a sentence goes. Only a label or a count, which the player glances at rather than reads, sits below it.

The engine's day line takes the scale too: its words at Body and its countdown at Number, through the engine's `--hud-day-text-size` and `--hud-day-countdown-size`.

## The seal

The lantern's glass with its cap ring and the level inside. It glows brighter with each level, goes dim and smokes on a lost night's result, and shows dashed for the level a night would reach. It is the one decorative mark, and the only place the lantern appears as an icon.

## The top of the screen

The top holds one fixed bar right under the compass's marks, as Rust keeps its HUD small, still and in fixed places. The time stands alone in its middle, small and on no plate, but while a home's night is fought. It shows the phase's mark and the time left to the next turn, the nightfall or the dawn, such as "6:00 left", with no word for the phase, since the sky says it. The small "left" keeps the figures from reading as the time of day, which the map's panel shows. For the last minute before nightfall it grows and turns to the accent. Dusk and night carry their danger in that minute and in the night's own strip.

The home's seal and "Level 4" stand on the bar's left for six seconds after the level rises, and never at rest. The Deep's depth, "Deep 2", stands small on its right, and beside it the combat mark's clock, "Marked 0:24", in the danger red, since the mark lasts. Under the time stands at most one plain line for the next night. A resting bell's clock comes first. Then comes what the home's setup still needs: the one kind missing, such as "Tonight needs 127 more blackwood", or "Tonight needs more materials" for two or more, a spark named beside them, as in "Tonight needs a spark and more materials". Then "Tonight is ready: ring the bell" or the next night's clock. The counts stand in the lantern's window. Each part is on no plate, and comes and goes without moving the time.

Under the bar, three rows each stand at a height of their own, so nothing in the top moves when a line comes or goes:

- **The night's row** holds a hold's strip while it runs, the Pine's line in its event, a place offered at the home's bell, or else the home's wait in line for it. On an ordinary day it is empty, so one row alone stands under the compass. Whatever fills it draws on one plate of one width, 580 units, and the row draws nothing when empty.
- **The boss's row** holds the Pine's boss bar or a fort guardian's, each a bar of one size, 300 units.
- **The news row** shows one line that matters for seconds at a time. From the highest: a lesson that also drives a cue elsewhere, such as the heal's prompt or the flame-biter's warning, a wave cleared, the night's lead or an offer, a guardian stirring, a lesson, a place's title, then the world's news. A higher line shows first and the rest wait their turn. A lesson or a place's title waits with its clock stood still, and a line broken into shows again for the time it had left.
    - A notice of one-time news, such as the Pine's cache paid on return or a guardian cleared, waits for its turn and then shows for its seconds, counted only while it shows. A newer record from the same source replaces one not yet shown, so the player gets the current news, not a backlog.
    - A live notice, such as the cache's countdown, goes with its moment.

`src/hud/topSlots.tsx` holds the rows, and `src/hud/DayTrack.tsx` draws them.

## The night's strip

While a night the player holds is fought, their home's or one they help defend, its strip stands under the compass in the bar's row, a little lower than the time stands by day. The time and the home's level hide, since neither is acted on in a hold, and the Deep's depth and the combat mark stand at the strip's sides. The lantern's life leads it: the seal, the top's largest bar, 260 by 14 units, and its share at Banner size. The wave and the creatures left stand at Fine size on its right. Red on the strip is the lantern's alone, under a third of its life. The strip holds one width, 580 units, through its states, so a count that changes moves nothing beside it.

On a screen too narrow for that line, such as a phone held upright, the strip takes two. The time's row keeps its place over it. The seal and the bar keep the first line, and the wave's facts take the line under it, wrapping inside it, so a fact that comes or goes never moves the bar.

## The menu's keys

At the first spawn of each session the player controls, one line at the foot of the screen names "Esc Menu · J Group · Tab Inventory · M Map · U Lantern levels" for 10 seconds of play, then fades whole and stays gone for the session. Loading, the menu, an open card, a free cursor and a knockout hide it and pause its clock. Minecraft's first toasts teach the inventory's key the same way.

Each key is read from the game's bindings, so a moved key shows moved. The Interface setting "Show shortcut hints" hides the line, and the device keeps the choice across reloads and sessions.

The Escape menu lists Group, Inventory, Map and Lantern levels above Settings. Each row opens the same window as the key shown beside it. "The night's result" appears below the settings while G can reopen the result. While the player is alive, the Respawn row opens a 3-second hold to confirm (`src/hud/RespawnConfirm.tsx`). Touch screens draw the engine's Menu button instead and name no keys.

## The tracker

The top left holds a short quest list, as World of Warcraft and Guild Wars 2 keep their objectives. It shows [the current card's sections](../mechanics/lantern.md#the-first-hours-cards) together. The current section has the strongest type and a line of help. Finished sections keep their ticks. Upcoming steps read a little dimmer, with each target as clear as its count. A step a group shares, such as a guardian's spark, reads from the group's record, so a teammate's progress advances everyone's list.

A dark wash under the words and a soft halo keep the list readable over sunlit grass and sky. The wash fades past the right edge. The map tip and the invitation below the list use the same quiet ink. An amber rule marks the left edge.

The reference frames name the flame-biter. While the runner is the creature that goes for the lantern, the hint and the result card name the runner.

## The lantern's levels

A full screen over the dimmed play, in two frames: the next level open (`wiki/ui/frames/lantern-levels-next.webp`) and a later level open (`wiki/ui/frames/lantern-levels-later.webp`). The approach is decided, and each part is provisional until review of the built screen.

- **The track** holds the 12 levels on one line, under the ground each stretch opens. Each has its seal and one or two pictures of what it gives. A reached level is solid amber, the next is dashed amber, and one beyond it is dashed grey with its pictures grey.
- **The open level** stands in an amber tab with a pointer to its panel. A level beyond the next keeps its grey when opened, tab and panel, so it reads as locked. The home's own level is marked "You are here".
- **What it asks** stands on the left, a row a cost: the picture, the name, where it comes from, and the count. A cost that is short reads "6 short" in red beside its count, and a thin bar along the row's foot fills as it is put in. "Put in / needed" heads the counts. The night or the planting is the last row, dashed. Every row keeps one height on every level, so nothing moves as another level opens.
- **What it gives** stands on the right as picture cards, in one row of up to three or in two, each the same size. A lone gift spans two thirds of the row. A number that is the gift itself, such as "16 m", stands on the picture.
- **The foot** has one action: the lantern where the player stands at it, else the map. On another level the action is the quiet way back.

The frames differ from the game in these ways:

- They show N, and the key is U, since N enrols in a night.
- A level beyond the next carries no "Comes after" line: its colour says it.
- They draw rewards the build does not hold, such as the coat, which the screen leaves out.
- A short cost has a red edge in them, and only its red count in the game.
- They put the map's key beside a short cost. The map has no mark for most sources, so the key stands at the foot alone, as "Open the map".
- Items are their painted pictures in place of line glyphs.

## Icons

- The flame is the lantern's flame alone. Embers are a coal.
- Get-ups are words and pips, "1 get-up left", with a hollow pip for one spent.
- The up-arrow means only "unlocked".
- Items are painted pictures of the thing, lit by the lantern's amber, in cells of 64 HUD units. A home's piece is rendered from its model the same way. A weapon's upgrade shows as amber pips on its cell.
- A gun's picture wears the gun finish the local player wears, in the bag, a chest, the bench and the weapon bar, as [the gun finishes](../mechanics/outfits.md#gun-finishes) say. `scripts/items/icons.ts` renders each plain picture with `spawnite model icon`, which cannot draw a finish. One command renders every tier in every finish, and each finish's card and "Front" still in the shop, in the game's own renderer. From the game's folder, run `node ../../scripts/gpu.mjs run --slots 3 -- pnpm dlx vite-node@6.0.0 scripts/items/finishIcons.ts`.
