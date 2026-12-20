// @vitest-environment node
import { PieceTrait } from "@spawnite/engine/building";
import {
    destroy,
    editTrait,
    requireAuthority,
    spawn,
    TransformTrait,
} from "@spawnite/engine/core";
import { it, setTraitForTest, setUnixSeconds } from "@spawnite/engine/testing";
import { expect, vi } from "vitest";
import { game } from "../../src/game";
import { GroupTrait } from "../../src/group/group";
import { homePieces } from "../../src/home/kit";
import { Facing, HomePiece } from "../../src/home/pieces";
import { TableTier } from "../../src/home/table";
import { invalidateTableTiers } from "../../src/home/tableTier";
import { TableTierTrait } from "../../src/home/traits";
import {
    LanternTrait,
    pauseFuelClock,
    resumeFuelClock,
    writeTankFuel,
} from "../../src/lantern/lantern";
import { LanternPieceTrait } from "../../src/lantern/save";
import { readGroundHeight } from "../../src/night/ground";
import { spawnTestLantern } from "../group/fixtures";

const counts = vi.hoisted(() => ({
    tableTierLanternReads: 0,
}));

vi.mock("../../src/lantern/lantern", async (importOriginal) => {
    const actual =
        await importOriginal<typeof import("../../src/lantern/lantern")>();
    return {
        ...actual,
        readLanternLights: (
            ...args: Parameters<typeof actual.readLanternLights>
        ) => {
            const stack = new Error().stack ?? "";
            if (
                stack.includes("settleTableTiers") ||
                stack.includes("readTableTierForPiece") ||
                stack.includes("readTableLevel")
            ) {
                counts.tableTierLanternReads++;
            }
            return actual.readLanternLights(...args);
        },
    };
});

it("settles crafting table tiers only on tier-relevant changes and reads the lantern list once per settlement", ({
    createTestWorld,
}) => {
    const made = createTestWorld({ plugins: game.plugins });
    const writer = requireAuthority(made.world);
    const startUnix = 10_000;
    setUnixSeconds(made.world, startUnix);

    const lanterns: ReturnType<typeof spawnTestLantern>[] = [];
    const tables: ReturnType<typeof spawn>[] = [];
    for (let i = 0; i < 10; i++) {
        const lx = -120 + i * 26;
        const lz = 60;
        const ly = readGroundHeight(made.world, lx, lz);
        const lantern = spawnTestLantern(made.world, {
            position: [lx, ly, lz],
            level: 1,
            planter: `keeper-${i}`,
        });
        //  Leave room in each tank so every fuel refill actually writes LanternTrait.
        writeTankFuel(writer, lantern, 120, startUnix);
        lanterns.push(lantern);
        const cx = Math.round((lx + 4) / 2);
        const cz = Math.round(lz / 2);
        const table = spawn(writer, homePieces[HomePiece.CraftingTable], {
            position: [cx * 2, ly, cz * 2],
            traits: [
                LanternPieceTrait({ lantern }),
                PieceTrait({
                    piece: HomePiece.CraftingTable,
                    x: cx,
                    y: 0,
                    z: cz,
                    quarterTurns: 0,
                    variant: Facing.Wood,
                    placedBy: `keeper-${i}`,
                    isStored: false,
                    storedBy: "",
                }),
            ],
        });
        tables.push(table);
    }

    //  Initial settlement after spawning all 10 lanterns and 10 tables.
    made.step();

    counts.tableTierLanternReads = 0;
    let settlements = 0;

    //  600 ticks (20 s) of a night with 10 burning lanterns: 20 fuel refills,
    //  4 bell fuel pause/resume writes, and 10 non-level group writes.
    for (let tick = 1; tick <= 600; tick++) {
        const now = startUnix + tick / 30;
        setUnixSeconds(made.world, now);
        if (tick % 30 === 0) {
            for (const lantern of lanterns) {
                writeTankFuel(writer, lantern, 120 + (tick % 60), now);
            }
        }
        if (tick === 60 || tick === 300) {
            for (const lantern of lanterns) {
                pauseFuelClock(writer, lantern, now);
            }
        }
        if (tick === 180 || tick === 420) {
            for (const lantern of lanterns) {
                resumeFuelClock(writer, lantern, now, 3600);
            }
        }
        if (tick % 60 === 0) {
            for (const lantern of lanterns) {
                const group = lantern.get(LanternTrait)?.group;
                if (group) {
                    setTraitForTest(group, GroupTrait, (prev) => ({
                        ...prev,
                        bellNight: prev.bellNight + 1,
                    }));
                }
            }
        }
        const before = counts.tableTierLanternReads;
        made.step();
        if (counts.tableTierLanternReads > before) settlements++;
    }

    expect(settlements).toBe(0);
    expect(counts.tableTierLanternReads).toBe(0);

    //  Raising one group's level to 4 (Tier II) triggers 1 settlement and 1
    //  lantern-list read across all 10 tables.
    counts.tableTierLanternReads = 0;
    const firstGroup = lanterns[0]?.get(LanternTrait)?.group;
    expect(firstGroup).toBeDefined();
    if (firstGroup) {
        setTraitForTest(firstGroup, GroupTrait, (prev) => ({
            ...prev,
            level: 4 as const,
        }));
    }
    made.step();
    expect(counts.tableTierLanternReads).toBe(1);
    expect(tables[0]?.get(TableTierTrait)?.tier).toBe(TableTier.Two);

    //  Packing/removing the lantern triggers 1 settlement and drops the table
    //  back to Tier I.
    counts.tableTierLanternReads = 0;
    if (lanterns[0]) destroy(writer, lanterns[0]);
    made.step();
    expect(counts.tableTierLanternReads).toBe(1);
    expect(tables[0]?.get(TableTierTrait)?.tier).toBe(TableTier.One);
});

it("updates a table's tier when a tool moves one of two lanterns in place and invalidates the cache", ({
    createTestWorld,
}) => {
    const made = createTestWorld({ plugins: game.plugins });
    const writer = requireAuthority(made.world);
    const lx = 0;
    const lz = 40;
    const ly = readGroundHeight(made.world, lx, lz);

    //  Two lanterns overlap the table at (lx + 4, lz): a Tier III (level 7)
    //  lantern at (lx, lz) and a Tier II (level 4) lantern at (lx + 8, lz).
    const tier3Lantern = spawnTestLantern(made.world, {
        position: [lx, ly, lz],
        level: 7,
        planter: "ada",
    });
    spawnTestLantern(made.world, {
        position: [lx + 8, ly, lz],
        level: 4,
        planter: "ben",
    });

    const cx = Math.round((lx + 4) / 2);
    const cz = Math.round(lz / 2);
    const table = spawn(writer, homePieces[HomePiece.CraftingTable], {
        position: [cx * 2, ly, cz * 2],
        traits: [
            LanternPieceTrait({ lantern: tier3Lantern }),
            PieceTrait({
                piece: HomePiece.CraftingTable,
                x: cx,
                y: 0,
                z: cz,
                quarterTurns: 0,
                variant: Facing.Wood,
                placedBy: "ada",
                isStored: false,
                storedBy: "",
            }),
        ],
    });

    made.step();
    expect(table.get(TableTierTrait)?.tier).toBe(TableTier.Three);

    //  Move the Tier III lantern out of range in place (as a playtest tool
    //  would) and invalidate the fixed-pose cache: Tier II lantern now holds
    //  the table.
    editTrait(writer, tier3Lantern, TransformTrait).position.set(
        lx - 80,
        ly,
        lz,
    );
    invalidateTableTiers(made.world);
    counts.tableTierLanternReads = 0;
    made.step();
    expect(counts.tableTierLanternReads).toBe(1);
    expect(table.get(TableTierTrait)?.tier).toBe(TableTier.Two);

    //  Move the Tier III lantern back in range and invalidate: returns to Tier III.
    editTrait(writer, tier3Lantern, TransformTrait).position.set(lx, ly, lz);
    invalidateTableTiers(made.world);
    counts.tableTierLanternReads = 0;
    made.step();
    expect(counts.tableTierLanternReads).toBe(1);
    expect(table.get(TableTierTrait)?.tier).toBe(TableTier.Three);
});
