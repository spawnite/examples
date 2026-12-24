import { Landscape, loadMap } from "@spawnite/engine";
import { IslandChain } from "../../src/scenes/IslandChain";
import { requireAuthority, setTrait } from "@spawnite/engine/core";
import { TreasuryTrait } from "../../src/juice/stations";
import { findTreasury } from "../../src/juice/treasury";
import { game } from "../../src/tapGame";
import { checkpoint, openBareIslandAt } from "../island";

// The market starts with the old balance plus 30 per level above one.
// The first pile still belongs to the first player to reach it.
export const version50Islands = [
    {
        name: "broke",
        coins: 0,
        level: 1,
        expected: { coins: 0, started: false, built: 0, lastMinute: 0 },
    },
    {
        name: "advanced",
        coins: 247,
        level: 5,
        expected: { coins: 367, started: false, built: 0, lastMinute: 0 },
    },
];

type OldIsland = (typeof version50Islands)[number];

// The published scene put the chain after the shore and player spawn.
// Both sibling positions are part of the engine's saved entity paths.
function TapIsland() {
    return (
        <Landscape map="island">
            {null}
            {null}
            <IslandChain />
        </Landscape>
    );
}

export const tapScene = { scene: TapIsland, name: "island" };

export async function saveVersion50Island({ level, coins }: OldIsland) {
    await loadMap("island");
    const island = await openBareIslandAt(
        level,
        null,
        1_800_000_000,
        game,
        undefined,
        tapScene,
    );
    const { world } = island;
    setTrait(requireAuthority(world), findTreasury(world)!, TreasuryTrait, {
        coins,
    });
    return checkpoint(island);
}
