// @vitest-environment node
import {
    CommandRefusal,
    CommandStatus,
    requireAuthority,
    sendCommand,
    setTrait,
} from "@spawnite/engine/core";
import {
    addPlayer,
    it,
    setCreatorClaim,
    type CreateTestWorld,
} from "@spawnite/engine/testing";
import { describe, expect, vi } from "vitest";
import { arenas, readArena } from "../../src/arena/arena";
import { readArenaNumbers } from "../../src/arena/dimensions";
import {
    readPresetTuning,
    TuningPreset,
    tuningDefaults,
} from "../../src/tuning/defaults";
import {
    AppliedArenaTrait,
    findTuningEntity,
    readAppliedTuning,
    readTuning,
    readTuningRevision,
    tuning,
    TuningRefusal,
    TuningTrait,
} from "../../src/tuning/tuning";

//  The creator's tuning commands in a world alone: each value is checked
//  against its key's range and the record's ordered pairs before it is
//  written, a preset writes the whole record, and anyone but the creator
//  is refused `not-creator`. The same commands from a page in a room are
//  the room test's.

//  The first world loads the plugins' modules cold.
vi.setConfig({ testTimeout: 30_000 });

/** A world with the tuning and the arena, stepped once so the room's
 *  records stand, and a player who holds the creator's claim unless
 *  `isCreator` is false. */
function openTuning(
    createTestWorld: CreateTestWorld,
    { isCreator = true } = {},
) {
    const opened = createTestWorld({ plugins: [tuning(), arenas()] });
    const player = addPlayer(opened.world, { name: "Ada" });
    setCreatorClaim(opened.world, player, isCreator);
    opened.step();
    return opened;
}

describe("setTuning", () => {
    it("writes one value inside its key's range and leaves the rest", async ({
        createTestWorld,
    }) => {
        const { world, step } = openTuning(createTestWorld);
        const sent = sendCommand(world, tuning.commands.setTuning, {
            key: "ballGravity",
            value: 4.2,
        });
        step();
        expect(await sent).toMatchObject({ status: CommandStatus.Accepted });
        expect(readTuning(world)).toEqual({
            ...tuningDefaults,
            ballGravity: 4.2,
        });
    });

    it("takes a value at either end of its key's range", async ({
        createTestWorld,
    }) => {
        const { world, step } = openTuning(createTestWorld);
        const sent = [
            sendCommand(world, tuning.commands.setTuning, {
                key: "rollPower",
                value: 0,
            }),
            sendCommand(world, tuning.commands.setTuning, {
                key: "ballSpeedCap",
                value: 60,
            }),
        ];
        step();
        for (const result of await Promise.all(sent))
            expect(result.status).toBe(CommandStatus.Accepted);
        expect(readTuning(world)).toMatchObject({
            rollPower: 0,
            ballSpeedCap: 60,
        });
    });

    it("refuses a value outside its key's range, a switch other than 0 or 1, and a count that is not whole", async ({
        createTestWorld,
    }) => {
        const { world, step } = openTuning(createTestWorld);
        const sent = [
            sendCommand(world, tuning.commands.setTuning, {
                key: "ballGravity",
                value: 15.1,
            }),
            sendCommand(world, tuning.commands.setTuning, {
                key: "boostUnlimited",
                value: 0.5,
            }),
            sendCommand(world, tuning.commands.setTuning, {
                key: "touchesPerSide",
                value: 2.5,
            }),
        ];
        step();
        const results = await Promise.all(sent);
        for (const result of results)
            expect(result).toMatchObject({
                status: CommandStatus.Refused,
                reason: TuningRefusal.OutOfRange,
            });
        //  Each detail names the check that failed, not only the range.
        expect(
            results.map((result) => ("detail" in result ? result.detail : "")),
        ).toEqual([
            "ballGravity takes 1 to 15 m/s², and was given 15.1.",
            "boostUnlimited is a switch: give 0 for off or 1 for on.",
            "touchesPerSide takes a whole number, and was given 2.5.",
        ]);
        expect(readTuning(world)).toEqual(tuningDefaults);
    });

    it("refuses a value that puts an ordered pair out of order", async ({
        createTestWorld,
    }) => {
        const { world, step } = openTuning(createTestWorld);
        //  Inside its own range, yet past the strike window's end.
        const sent = sendCommand(world, tuning.commands.setTuning, {
            key: "rollPeakSeconds",
            value: 0.45,
        });
        step();
        expect(await sent).toMatchObject({
            status: CommandStatus.Refused,
            reason: TuningRefusal.OutOfOrder,
        });
        expect(readTuning(world).rollPeakSeconds).toBe(
            tuningDefaults.rollPeakSeconds,
        );
    });

    it("refuses anyone but the creator not-creator", async ({
        createTestWorld,
    }) => {
        const { world, step } = openTuning(createTestWorld, {
            isCreator: false,
        });
        const sent = [
            sendCommand(world, tuning.commands.setTuning, {
                key: "ballGravity",
                value: 4.2,
            }),
            sendCommand(world, tuning.commands.applyTuningPreset, {
                preset: TuningPreset.FastBall,
            }),
        ];
        step();
        for (const result of await Promise.all(sent))
            expect(result).toMatchObject({
                status: CommandStatus.Refused,
                reason: CommandRefusal.NotCreator,
            });
        expect(readTuning(world)).toEqual(tuningDefaults);
    });
});

describe("the revision", () => {
    it("moves on every accepted write but a view's switch, and its reset revision only on the ball's gravity", async ({
        createTestWorld,
    }) => {
        const { world, step } = openTuning(createTestWorld);
        expect(readTuningRevision(world)).toEqual({
            revision: 0,
            resetRevision: 0,
        });
        const writes: [string, number, number][] = [
            ["rollPower", 12, 0],
            ["ballGravity", 6, 1],
            //  Staged until Rebuild arena, which resets the drill itself.
            ["arenaWidth", 40, 0],
            //  Refused: no revision moves.
            ["ballGravity", 99, 0],
        ];
        let revision = 0;
        let resetRevision = 0;
        for (const [key, value, resets] of writes) {
            const sent = sendCommand(world, tuning.commands.setTuning, {
                key: key as "rollPower",
                value,
            });
            step();
            const isAccepted = (await sent).status === CommandStatus.Accepted;
            revision += isAccepted ? 1 : 0;
            resetRevision += resets;
            expect(readTuningRevision(world), key).toEqual({
                revision,
                resetRevision,
            });
        }
        //  A view's switch draws differently and changes no hit: the
        //  revision a hit was made under stays.
        const viewSent = sendCommand(world, tuning.commands.setTuning, {
            key: "flightArc",
            value: 1,
        });
        step();
        expect((await viewSent).status).toBe(CommandStatus.Accepted);
        expect(readTuning(world).flightArc).toBe(1);
        expect(readTuningRevision(world), "flightArc").toEqual({
            revision,
            resetRevision,
        });
        void sendCommand(world, tuning.commands.applyTuningPreset, {
            preset: TuningPreset.FastBall,
        });
        step();
        //  One write for the whole preset, which changes the gravity.
        expect(readTuningRevision(world)).toEqual({
            revision: revision + 1,
            resetRevision: resetRevision + 1,
        });
    });
});

describe("applyTuningPreset", () => {
    it("writes the whole record, so a value set before goes back to its default", async ({
        createTestWorld,
    }) => {
        const { world, step } = openTuning(createTestWorld);
        void sendCommand(world, tuning.commands.setTuning, {
            key: "throttleAcceleration",
            value: 20,
        });
        step();
        expect(readTuning(world).throttleAcceleration).toBe(20);

        const sent = sendCommand(world, tuning.commands.applyTuningPreset, {
            preset: TuningPreset.LightBall,
        });
        step();
        expect(await sent).toMatchObject({ status: CommandStatus.Accepted });
        expect(readTuning(world)).toEqual(
            readPresetTuning(TuningPreset.LightBall),
        );
    });

    it("rebuilds the arena when it changes an arena key, and only then", async ({
        createTestWorld,
    }) => {
        const { world, step } = openTuning(createTestWorld);
        //  From the defaults it changes no arena key: no rebuild.
        void sendCommand(world, tuning.commands.applyTuningPreset, {
            preset: TuningPreset.FastBall,
        });
        step();
        expect(readArena(world)?.version).toBe(1);

        void sendCommand(world, tuning.commands.setTuning, {
            key: "arenaLength",
            value: 80,
        });
        step();
        void sendCommand(world, arenas.commands.rebuildArena, {});
        step();
        expect(readArena(world)).toMatchObject({ length: 80, version: 2 });
        //  The whole record goes back to the defaults, the length with it.
        void sendCommand(world, tuning.commands.applyTuningPreset, {
            preset: TuningPreset.Default,
        });
        step();
        expect(readArena(world)).toMatchObject({
            length: tuningDefaults.arenaLength,
            version: 3,
        });
    });
});

describe("the record's copies", () => {
    it("hands every reader one copy of the record a world until it changes, then the changed record", async ({
        createTestWorld,
    }) => {
        const { world, step } = openTuning(createTestWorld);
        const tuned = readTuning(world);
        const applied = readAppliedTuning(world);
        expect(readTuning(world)).toBe(tuned);
        expect(readAppliedTuning(world)).toBe(applied);

        void sendCommand(world, tuning.commands.setTuning, {
            key: "ballGravity",
            value: 4.2,
        });
        step();
        expect(readTuning(world)).not.toBe(tuned);
        expect(readTuning(world).ballGravity).toBe(4.2);
        expect(readAppliedTuning(world).ballGravity).toBe(4.2);
        expect(readTuning(world)).toBe(readTuning(world));
    });

    it("drops the copies on a write the record's own writers did not make, before and after a reset of the world", async ({
        createTestWorld,
    }) => {
        const { world, step } = openTuning(createTestWorld);
        /** Writes `gravity`, then an arena key, straight to the records, as
         *  a page lands the room's write, each over copies that are kept. */
        const writeAround = (gravity: number, length: number) => {
            const record = findTuningEntity(world);
            if (!record) throw new Error("The world has no tuning record.");
            const writer = requireAuthority(world);
            expect(readTuning(world)).toBe(readTuning(world));
            expect(readAppliedTuning(world)).toBe(readAppliedTuning(world));
            setTrait(writer, record, TuningTrait, { ballGravity: gravity });
            expect(readTuning(world).ballGravity).toBe(gravity);
            expect(readAppliedTuning(world).ballGravity).toBe(gravity);
            setTrait(writer, record, AppliedArenaTrait, {
                arenaLength: length,
            });
            expect(readAppliedTuning(world).arenaLength).toBe(length);
        };

        writeAround(4.2, 70);
        world.reset();
        step();
        writeAround(5.5, 75);
        expect(Object.isFrozen(readTuning(world))).toBe(true);
        expect(Object.isFrozen(readAppliedTuning(world))).toBe(true);
    });
});

describe("the applied court", () => {
    it("holds a staged arena key back from the applied record until Rebuild arena", async ({
        createTestWorld,
    }) => {
        const { world, step } = openTuning(createTestWorld);
        void sendCommand(world, tuning.commands.setTuning, {
            key: "practiceSpawnX",
            value: -20,
        });
        step();
        expect(readTuning(world).practiceSpawnX).toBe(-20);
        expect(readAppliedTuning(world).practiceSpawnX).toBe(
            tuningDefaults.practiceSpawnX,
        );
        void sendCommand(world, arenas.commands.rebuildArena, {});
        step();
        expect(readAppliedTuning(world).practiceSpawnX).toBe(-20);
    });

    it("rebuilds for a preset that differs from the court as it stands, though not from the staged record", async ({
        createTestWorld,
    }) => {
        const { world, step } = openTuning(createTestWorld);
        void sendCommand(world, tuning.commands.setTuning, {
            key: "arenaLength",
            value: 80,
        });
        step();
        void sendCommand(world, arenas.commands.rebuildArena, {});
        step();
        //  Staged back to the default the preset also holds.
        void sendCommand(world, tuning.commands.setTuning, {
            key: "arenaLength",
            value: tuningDefaults.arenaLength,
        });
        step();
        const before = readTuningRevision(world).revision;
        void sendCommand(world, tuning.commands.applyTuningPreset, {
            preset: TuningPreset.Default,
        });
        step();
        //  The court a hit is made on changes, so the revision moves.
        expect(readTuningRevision(world).revision).toBe(before + 1);
        expect(readArena(world)).toMatchObject({
            length: tuningDefaults.arenaLength,
            version: 3,
        });
    });

    it("applies the preset's own arena over a slider write later in the same tick", async ({
        createTestWorld,
    }) => {
        const { world, step } = openTuning(createTestWorld);
        void sendCommand(world, tuning.commands.setTuning, {
            key: "arenaLength",
            value: 80,
        });
        step();
        void sendCommand(world, arenas.commands.rebuildArena, {});
        step();
        void sendCommand(world, tuning.commands.applyTuningPreset, {
            preset: TuningPreset.Default,
        });
        void sendCommand(world, tuning.commands.setTuning, {
            key: "arenaLength",
            value: 50,
        });
        step();
        expect(readArena(world)?.length).toBe(tuningDefaults.arenaLength);
        //  The slider's value waits, staged, for the next rebuild.
        expect(readTuning(world).arenaLength).toBe(50);
    });
});

describe("rebuildArena", () => {
    it("stands the arena again at the record's numbers for the creator alone", async ({
        createTestWorld,
    }) => {
        const { world, step } = openTuning(createTestWorld);
        void sendCommand(world, tuning.commands.setTuning, {
            key: "arenaLength",
            value: 40,
        });
        step();
        expect(readArena(world)?.length).toBe(tuningDefaults.arenaLength);

        const sent = sendCommand(world, arenas.commands.rebuildArena, {});
        step();
        expect(await sent).toMatchObject({ status: CommandStatus.Accepted });
        expect(readArena(world)).toEqual({
            ...readArenaNumbers({ ...tuningDefaults, arenaLength: 40 }),
            version: 2,
        });
    });

    it("refuses anyone but the creator not-creator", async ({
        createTestWorld,
    }) => {
        const { world, step } = openTuning(createTestWorld, {
            isCreator: false,
        });
        const sent = sendCommand(world, arenas.commands.rebuildArena, {});
        step();
        expect(await sent).toMatchObject({
            status: CommandStatus.Refused,
            reason: CommandRefusal.NotCreator,
        });
        expect(readArena(world)?.version).toBe(1);
    });
});
