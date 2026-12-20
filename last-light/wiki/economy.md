# The economy

This page shows Last Light's resources in one view: what each material is, where it comes from, what the kilns make of it, and what it is spent on, with what each lantern level costs. These figures follow the design as of 2026-11-21.

Every number is a starting balance that the economy run and play tune. A number marked **(guess)** is a starting value, **(modelled)** is arithmetic on guesses, and **(built)** is in the code today. A number with no mark is a guess. Each table's last column says what the code does today where it differs, and names the file.

## Where each material goes

Six materials are gathered or earned: wood, ore, sulfur, blackwood, heartwood and embers. The kilns refine three goods from them: charcoal, iron and heart-charcoal. Embers are the one currency. Stone has left the economy: rocks are not gathered, and no recipe, kiln or stake takes it. It may come back as a mostly cosmetic building material when building has its own council.

### The kilns

Two kilns refine the three goods, as [the home page's kilns](mechanics/home.md#the-kilns) says. The flow shows where each material is found and what it makes:

```mermaid
flowchart LR
    wood["Wood<br/>trees, valley and Deep"]
    ore["Ore<br/>the whole valley, more in the Deep"]
    heartwood["Heartwood<br/>Deep 3 and Deep 4"]

    charcoal(["Charcoal<br/>level 2"])
    iron(["Iron<br/>level 4"])
    heartcharcoal(["Heart-charcoal<br/>level 7"])

    wood --> charcoal
    wood --> iron
    ore --> iron
    heartwood --> heartcharcoal
```

### The bench

The bench makes the rounds, the bandage and the tonic. A material shows once in each group that takes it. The design names which materials the kit takes, and sets no recipe for the kit:

```mermaid
flowchart TB
    subgraph fight ["Rounds"]
        direction LR
        f_charcoal(["Charcoal"]) --> hot["Hot round, level 2"]
        f_sulfur["Sulfur"] --> hot
        f_sulfur --> top["Top round, level 7"]
        f_heart(["Heart-charcoal"]) --> top
    end
    subgraph healing ["Healing"]
        direction LR
        h_wood["Wood"] --> bandage["Bandage, level 1"]
        h_blackwood["Blackwood"] --> tonic["Tonic, level 5"]
        h_charcoal(["Charcoal"]) --> tonic
        h_sulfur["Sulfur"] --> tonic
    end
    subgraph kit ["Kit: no recipe set"]
        direction LR
        k_iron(["Iron"]) --> gear["Tools, guns and coats"]
        k_wood["Each depth's wood:<br/>blackwood in Deep 2,<br/>heartwood in Deep 3 and Deep 4"] --> rings["That depth's kit"]
    end
    fight ~~~ healing ~~~ kit
```

### The home and the ladder

Each arrow into the stake names the levels whose stake takes the material:

```mermaid
flowchart LR
    wood["Wood<br/>trees, valley and Deep"]
    sulfur["Sulfur<br/>veins at workings"]
    blackwood["Blackwood<br/>Deep 2's trunks, camp chests"]
    heartwood["Heartwood<br/>Trunks and camp chests in Deep 3 and Deep 4"]
    iron(["Iron<br/>from level 4"])
    embers["Embers<br/>kills, chests, a night's pot"]

    building["Building pieces"]
    stake{{"The stake for a level"}}
    fuel["Lantern fuel"]
    boost["The boost"]
    prices["Every ember price at the bench"]

    wood --> building

    wood -- "3" --> stake
    sulfur -- "4, 11, 12" --> stake
    blackwood -- "5 to 7" --> stake
    iron -- "6 to 12" --> stake
    heartwood -- "8 to 12" --> stake
    embers -- "3 to 12" --> stake

    embers --> fuel
    embers --> boost
    embers --> prices
```

## The loop

A day's trips feed the stake, and a held night raises the level, which opens the next kit. Nothing locks a depth by place. At levels 4, 7 and 10 a guardian's spark from the depth the player has reached also opens the next depth's kit, and the Heart's credit raises level 12.

```mermaid
flowchart LR
    day["Day: gather in the valley and the Deep, fight for embers"]
    home["Home: build, refine, craft"]
    guardian["A guardian's spark before 4, 7 and 10,<br/>the Heart's credit before 12"]
    stake["Pay the stake at the lantern, from level 3"]
    night{"Start the night"}
    held["Held: the level rises, the pot is paid"]
    lost["Lost: the pot and 10% of the stake lost,<br/>the bell rests 5 minutes, not after levels 2 and 3"]
    replay["A held night rung again:<br/>no stake, no rise"]
    replaynight{"The replay's night"}
    replaywon["Held: a share of the pot, no rise"]
    opens["The next kit, and at 4, 7 and 10 the next depth's kit"]

    day --> home --> stake --> night
    day --> guardian --> stake
    night --> held --> opens --> day
    night --> lost --> day
    replaynight --> replaywon --> day
    replaynight --> lost
    home --> replay --> replaynight
```

The night's money is a working set for the economy run. The pot is the night's authored reference pot, fixed before the bell, and each defender on the home's roster wins it. A helper wins a quarter of it, and a plain replay of a held night at standard pays half. A lost night keeps 10% of the stake, rounded up for each part, and returns the rest. After the nights to levels 2 and 3 the bell does not rest. See [the night](mechanics/night.md) for the encounter rules.

## Each material

The following table lists each material, where it is found and every use:

| Material  | Where                                                         | First-tier yield (guess)                       | Refined into   | Uses                                                                 | Built today                                                                                                                                                                                                                                                 |
| --------- | ------------------------------------------------------------- | ---------------------------------------------- | -------------- | -------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Wood      | Woods spruces and reachable adult spruces in the Valley Deep  | 32 to 64 in the woods, 32 in the Deep          | Charcoal       | Building pieces, the bandage, charcoal, iron, level 3's stake        | Which trees fell and what each gives: [where the nodes stand](mechanics/gathering.md#where-the-nodes-stand).                                                                                                                                                |
| Ore       | Outcrops inside the line and at every depth, richer deeper    | 16 in the valley, then 16, 32, 48, 64 by depth | Iron           | Iron only                                                            | Outcrops on a 50 m lattice, 45% of its cells inside the line and 90% past it, 16 ore inside the line and 16, 32, 48, 64 by depth, `bandYields` in `src/gathering/kinds.ts`.                                                                                 |
| Sulfur    | Veins at workings and burnt camps, plus the open-ground trial | Varies by site kind and depth                  | None           | Hot and top rounds, the flare, the tonic, the stakes of 4, 11 and 12 | See the yields for [sulfur workings](mechanics/landmarks.md#the-sulfur-workings) and [burnt camps](mechanics/landmarks.md#the-burnt-camps). The [open-ground trial](mechanics/gathering.md#where-the-nodes-stand) adds supply outside the permanent budget. |
| Blackwood | Deep 2's trunks and camp chests                               | 24                                             | None           | Deep 2's kit, the tonic, the stakes of 5 to 7                        | Yield 24 (built, `nodeGathers`). Also the blackwood facing.                                                                                                                                                                                                 |
| Heartwood | Trunks and camp chests in Deep 3 and Deep 4                   | 24                                             | Heart-charcoal | The kit for Deep 3 and Deep 4, the stakes of 8 to 12                 | Yield 24 (built, `nodeGathers`).                                                                                                                                                                                                                            |
| Embers    | Kills, chests, a night's pot                                  |                                                | None           | Every stake from level 3, lantern fuel, the boost, every price       | Every use, carried first, then from [the bank](mechanics/gathering.md#embers-carried-and-banked). The stake and [the boost](mechanics/night.md#the-boost) are put into the lantern from either.                                                             |

The pick mines ore and sulfur. Ore and sulfur are richer deeper, and the PvP zone's multiplier comes on top. First-tier tools can gather both ore and heartwood. Nothing gathered spawns or grows back on a planted claim. The [PvP wedge](mechanics/wedge.md#the-richer-yield) gives 2.5 times the eligible yield. A fresh plain Valley Deep trunk gives 32 wood on average with a first-tier axe on either side of the wedge.

**Built today:** stone is out of every material, price, pay and stake, and a record that held it loads with it gone. The bench rows that took it keep their other inputs until the ladder's prices are built.

## Each recipe

| Made             | Recipe                                                | Where   | From level | What it does                                                       | Built today                                                                                                                |
| ---------------- | ----------------------------------------------------- | ------- | ---------- | ------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------- |
| Charcoal         | 4 wood, 15 s (built)                                  | A kiln  | 2          | Hot rounds, the tonic                                              | Built, `kilnRecipes` in `src/home/kiln.ts`.                                                                                |
| Iron ingot       | 16 ore and 4 wood, 60 s                               | A kiln  | 4          | Tools, guns, coats, the stakes of 6 to 12                          | Built, `kilnRecipes` in `src/home/kiln.ts`.                                                                                |
| Heart-charcoal   | 8 heartwood, 60 s (built)                             | A kiln  | 7          | Top rounds                                                         | From level 7, `src/home/kiln.ts`.                                                                                          |
| Plain round      | Free, never runs out                                  |         | 1          | The gun's own damage                                               | Built, `roundTiers` in `src/weapons/arms.ts`.                                                                              |
| Hot round        | 1 charcoal and 8 sulfur: 6 revolver or 3 rifle rounds | Bench   | 2          | 1.5 times on Ashen, 1.1 on players (built, `roundTiers`)           | At the bench from level 2, `src/lantern/bench.ts`. Recipe `roundRecipe` in `src/gathering/kinds.ts`.                       |
| Top round        | 1 heart-charcoal and 8 sulfur                         | Bench   | 7          | 2 times on Ashen, 1.2 on players (built, `roundTiers`)             | Takes 8 sulfur, `roundRecipe`. The bench row and heart-charcoal open at level 7.                                           |
| Flare            | Free, two a night                                     | Night   | 3          | Everything within 6 m flinches for 3 s, and a runner's fuse pauses | Two free a night, `flare` in `src/night/table.ts`.                                                                         |
| Bandage          | 12 wood                                               | Bench   | 1          | 10 at once, then 25 over 10 s, in a use of 2.5 s                   | Built, `benchCosts` in `src/gathering/kinds.ts`, and the use in `src/deep/healing.ts`.                                     |
| Tonic            | 8 blackwood, 1 charcoal and 8 sulfur                  | Bench   | 5          | 15 at once, then 25 over 5 s, in a use of 2 s                      | Built from level 5, `healRows` in `src/deep/heals.ts` and the recipe in `src/gathering/kinds.ts`.                          |
| Tools, grade 2   | 20 embers, 48 blackwood and the grade-1 tool          | Bench   | 4          | 6 hits (6.5 s), 1.125 times the base yield, rounded                | From level 4: 20 embers, 48 blackwood and the grade-1 tool traded, `src/lantern/bench.ts`. Yield rates are in `toolTiers`. |
| Tools, grade 3   | 40 embers, 48 heartwood and the grade-2 tool          | Bench   | 7          | 4 hits (4.1 s), 1.25 times the base yield, rounded                 | From level 7: 40 embers, 48 heartwood and the grade-2 tool traded. Yield rates are in `toolTiers`.                         |
| Coats I, II, III | No recipe set. Iron goes into coats                   | Not set | 5, 8, 11   | Ashen blows land at 75%, 55% and 40%                               | Not built.                                                                                                                 |
| The small kiln   | 40 wood                                               | Hammer  | 2          | One batch at a time, and a home may stand several                  | 40 wood, several a home, `src/home/pieces.ts`. A queue of 30 (built, `kilnQueueLength`).                                   |
| The large kiln   | 160 wood and 10 iron                                  | Hammer  | 7          | Three batches at once                                              | 160 wood and 10 iron, one a home, `src/home/pieces.ts`.                                                                    |

The bandage and the tonic share a cooldown from a use's finish and ride in the heal group beside the hotbar, as [the heals](mechanics/deep.md#the-heals) say. The light heals 2 health a second outside a rung night (built, `src/deep/healing.ts`), and not in one.

## Each level

Twelve levels in four depths of three. A held night and its stake raise each level from 2. The stake is paid before the night, and a lost night returns all but 10% of it. The following table lists each level, its stake and what it opens:

| Level | Raised by                        | Stake: embers (modelled) | Stake: materials (modelled)        | Opens                                                                                     |
| ----- | -------------------------------- | ------------------------ | ---------------------------------- | ----------------------------------------------------------------------------------------- |
| 1     | Planting                         |                          |                                    | Kit revolver, axe, pick, hammer with floors and walls, stash, bell, bandage               |
| 2     | The first held night             |                          |                                    | Roofs, doors, first chest (12 slots), the small kiln and charcoal, the hot round          |
| 3     | A held night                     | 40                       | 80 wood                            | Rifle, window walls, stairs, the flare                                                    |
| 4     | Deep 1's spark, a held night     | 45                       | 96 sulfur                          | Deep 2's kit, double-action revolver, straight-pull rifle, iron, grade-2 tools            |
| 5     | A held night                     | 120                      | 120 blackwood                      | Coat I, chests hold 24, the tonic                                                         |
| 6     | A held night                     | 150                      | 160 blackwood, 8 iron              | Blackwood revolver, Blackwood rifle, the belt's third heal slot                           |
| 7     | Deep 2's spark, a held night     | 180                      | 200 blackwood, 15 iron             | Deep 3's kit, the large kiln, grade-3 tools, heart-charcoal and the top round             |
| 8     | A held night                     | 350                      | 200 heartwood, 15 iron             | Heartwood revolver, coat II                                                               |
| 9     | A held night                     | 400                      | 280 heartwood, 20 iron             | Heavy rifle, with the brace and the scope's lens                                          |
| 10    | Deep 3's spark, a held night     | 450                      | 320 heartwood, 25 iron             | Deep 4's kit, the belt's fourth heal slot                                                 |
| 11    | A held night                     | 700                      | 360 heartwood, 25 iron, 160 sulfur | Coat III, at a lower price                                                                |
| 12    | The Heart's credit, a held night | 600                      | 480 heartwood, 30 iron, 240 sulfur | The white flame on the home and the pack lantern, the finished claim as the home's trophy |

The pack holds 24 slots from the first minute, and no level opens a larger one. The stakes sum to 3,035 embers and 138 iron (modelled). The economy model estimates at most about 3 hours of farming for one attempt, on net income after kit and fuel. Its [gather minute](mechanics/gathering.md#the-gather-minute) predates the longer harvests. Level 12 sits below 11 because the Heart is already its gate. The 138 iron costs 2,208 ore, 552 wood and 138 kiln-minutes, and the economy run prices both.

Fuel is one ember for 12 hours at every level. The tank holds 72 hours through level 6, never shrinks with a level, and is full at planting. [The lantern page](mechanics/lantern.md) lists the live tanks, and [the night page](mechanics/night.md) the live stakes. The light is 20 m at every level, the same circle as the claim. Today its radius is 16 m at level 1, rising in a straight line to 20 m from 8 (built, the same file).

## What reads thin

These are findings for the next design read, with no fix proposed. A material reads thin with fewer than three real uses, or uses that are small or one-off. A level reads thin when it opens almost nothing new.

The following table lists each material:

| Material       | Uses | What reads thin                                                                                                     |
| -------------- | ---- | ------------------------------------------------------------------------------------------------------------------- |
| Ore            | 1    | One use, iron. Iron then has four. Ore through the valley gives the starter pick work before iron opens at level 4. |
| Heart-charcoal | 1    | One use, the top round.                                                                                             |
| Blackwood      | 3    | No new kit after level 7. From then the tonic is its one repeating use.                                             |
| Wood           | 4    | Not thin. After level 3 it goes to building, the bandage and charcoal.                                              |
| Sulfur         | 4    | Not thin.                                                                                                           |
| Heartwood      | 3    | Not thin.                                                                                                           |
| Charcoal       | 3    | Not thin.                                                                                                           |
| Iron           | 4    | Not thin.                                                                                                           |
| Embers         | 4    | Not thin.                                                                                                           |

The following table lists each level:

| Level  | What reads thin                                                                                                    |
| ------ | ------------------------------------------------------------------------------------------------------------------ |
| 2 to 4 | Not thin. Each opens a gun or a kiln beside other kit.                                                             |
| 5      | Not thin. Coat I, larger chests and the tonic.                                                                     |
| 6      | Not thin. Two guns and a heal slot.                                                                                |
| 7      | Not thin.                                                                                                          |
| 8      | Not thin. Its stake is 1.9 times level 7's.                                                                        |
| 9      | Not thin. The heavy rifle, with the brace and the scope's lens, for 400 embers.                                    |
| 10     | Deep 4's kit and one heal slot.                                                                                    |
| 11     | One opening, coat III, the level that gives least, at a lower price and a 700-ember stake.                         |
| 12     | The white flame and the trophy, no new kit, for 600 embers. Levels 11 and 12 take 1,300 embers, 43% of all stakes. |
