// @vitest-environment node
import {
    CommandStatus,
    readControlled,
    sendCommand,
} from "@spawnite/engine/core";
import {
    addPlayer,
    it,
    runAuthoritativeSystemForTest,
    setCreatorClaim,
} from "@spawnite/engine/testing";
import { describe, expect } from "vitest";
import { CarTrait } from "../../src/car/car";
import { game } from "../../src/game";
import {
    readActivityStamp,
    readPracticeActivity,
} from "../../src/practice/activity";
import { readPackIndex, readPackShots } from "../../src/practice/drillShots";
import {
    DrillKind,
    DrillTrait,
    drills,
    practiceDrills,
} from "../../src/practice/drills";
import { room } from "../../src/room";
import { standDrillCourt } from "./practiceRoom";

//  Every shot of every pack the game ships fits the shipped court at the
//  reference size: the room places it whole, with no feed or set held back by a
//  wall, the net or the court's edge.

const packs = practiceDrills.filter((drill) => drill !== DrillKind.FreePlay);

describe("the shipped packs on the shipped court", () => {
    for (const drill of packs)
        it(`places every shot of the ${drill} pack with nothing held back`, async ({
            createTestWorld,
        }) => {
            const made = createTestWorld({ plugins: game.plugins, room });
            const player = addPlayer(made.world, { name: "Ada" });
            setCreatorClaim(made.world, player, true);
            made.step(3);
            runAuthoritativeSystemForTest(made, standDrillCourt);
            made.step(2);
            expect(readControlled(made.world, player, CarTrait)).toHaveLength(
                1,
            );
            const started = sendCommand(
                made.world,
                drills.commands.startDrill,
                { ...readActivityStamp(made.world), drill },
            );
            made.step(2);
            expect((await started).status).toBe(CommandStatus.Accepted);
            const blocked: string[] = [];
            for (const entry of readPackShots(drill)) {
                const held = made.world.queryFirst(DrillTrait)?.get(DrillTrait);
                if (!held) throw new Error("No drill record.");
                expect(readPackIndex(drill, held)).toBe(
                    readPackShots(drill).indexOf(entry),
                );
                if (held.lastFeedBlock !== null)
                    blocked.push(`${entry.id}: ${held.lastFeedBlock}`);
                if (readPackShots(drill).length === 1) continue;
                const stepped = sendCommand(
                    made.world,
                    drills.commands.stepShot,
                    {
                        ...readActivityStamp(made.world),
                        direction: "next",
                        expectedEpoch: readPracticeActivity(made.world)
                            .repEpoch,
                    },
                );
                made.step(2);
                expect((await stepped).status).toBe(CommandStatus.Accepted);
            }
            expect(blocked).toEqual([]);
        });
});
