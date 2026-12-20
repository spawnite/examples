# The PvP zone

Player damage is on in one place in every world, the PvP zone, and never inside the line. Every player who stands where it is on can be fought. Players read "PvP zone" on the map and on the cache's notice, and the code calls its shape the wedge. The rules follow the design page's PvP section. Who can be fought, the light's refusal and the combat mark, which also lets a marked player be fought outside the zone, are [the PvP rules'](pvp.md), in `src/pvp/`.

## Where player damage is on

`isInPvpZone` in `src/pvp/zone.ts` answers it for a point, and the hit rule and the cargo bag's opener read it. The PvP zone is a third of the turn round the Pine, from 50 m past the line outward. `isInWedge` in `src/gathering/bands.ts` reads it beside `readBand`, between the two bearings of `wedgeBearings` on the valley in `src/lantern/valley.ts`, past `wedgeSetback`.

The 50 m setback is 8 s at a sprint: a player who crosses the line walks that far before the zone begins, and every road ends 40 m past the line, so no road runs in the zone. A road can still lead to the zone's stones.

On the 2.4 km valley the sector runs from 120 to 240 degrees round the Pine, from +x toward +z. Its centre points due west. The south-west and north-west roads point into the sector and end about 10 m short of it.

On the forest edge, at 0.4 of the design's scale, the setback is 20 m and the wedge runs from 75 to 195 degrees. Its 195-degree edge runs on a road's bearing, so the road leads to the stones. Deep 4's corner past it, where the boss's grove stands, lies outside the wedge, from 211 degrees. Its 75-degree edge meets the map's side inside the line, so no dark lies along it, and its first 44 degrees hold no dark.

## How a player sees it

- **The stones:** a seam stone stands every 5 m along each edge of the wedge in the dark, from the setback out, with a seam of red resin on both faces that glows at night. `listWedgeStones` in `src/pvp/wedgeStoneLayout.ts` places them, and `<WedgeStones>` in the forest edge's scene stands them on the ground with their hulls, so a character walks between them.
- **The HUD:** crossing into the dark where player damage is on shows the place's title "PvP zone" over "Players can hurt you here. A hit marks both for 30 s" at the top centre for 6 s, in the danger red, as [the Deep's titles](deep.md#on-the-page) show. It comes after the Deep's title where one step crosses both, keeps quiet in a claim's light, where no hit lands, and goes on the step out. `<PvpZoneLine>` in `src/pvp/PvpZoneLine.tsx` posts it. While the player stands there, a tag in the vitals column at the bottom left reads "PvP zone", `<PvpZoneTag>` in `src/pvp/PvpZoneTag.tsx`. Beside it stands "Players can fight you" in the danger red, or "Safe in this light" in a claim's light, where no hit lands. It goes on the step out, and a marked player outside the zone reads the mark's own timer instead, as [the PvP rules](pvp.md) say.
- **The map:** the zone shows as a hatched red area inside a whole red edge, from its setback out, named "PvP zone", as [the lantern page's map](lantern.md#pick-ground-on-the-map) says.

The 5 m and the 6 s are estimates for the play check.

## The richer yield

Eligible materials come 2.5 times in the PvP zone, including ore, ember coal, and materials in a camp's or fort's chest. Plain Deep trunks give 32 wood on average with a first-tier axe on both sides of the wedge, starting with their next harvest. The zone multiplies amounts and never odds, so a chest rolls the same draw inside it. A finished supply, such as rounds, a bandage or a tonic, never scales, nor does a spark or the cache's sum. The dark outside the zone yields the plain count. See [how a harvest keeps its yield](gathering.md#rich-nodes).

The 2.5 is the design's knob, from 2 to 3. `readYieldCount` in `src/pvp/yields.ts` scales a yield, and a part of one rounds up by its share, so a valley outcrop of 16 ore gives 40 in the zone with a first-tier pick. A felled tree's or a broken node's harvest scales once, as its first stroke reads it, `readHarvest` in `src/gathering/chunks.ts`, so its strokes and its chunks share the scaled total. A pickup shows the amount the player got, scaled. A siege pays its authored pot, which no yield scales. No light with a stash stands in the zone, so nothing banks there: the road posts stand at the line, short of its 50 m setback.

## What stands in the zone

The zone holds camps, sulfur workings, a watch fort and a shared cache. The site's counts and the safe routes for every ladder input are on the [landmarks page](landmarks.md#where-the-sites-stand).

## One kind of world

Every world is a PvE world with the PvP zone in it, as the design page's PvP section says. The game names no setting for Browse to show or filter by, and the menu offers no way into another kind.

A world made in PvP mode by an earlier version still opens, and plays as every world does, with player damage in the zone alone. Its `mode` setting stays declared in `src/pvp/worldSettings.ts` and nothing reads it, because the platform's publish check refuses a version that drops a declared setting while any world of the game exists.
