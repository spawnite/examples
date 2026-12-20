// @vitest-environment node
import {
    CommandStatus,
    findCommandResult,
    readPlayerId,
    requireAuthority,
    setTrait,
    writeCommand,
    type PlayerSaveContext,
} from "@spawnite/engine/core";
import { addPlayer, test as it } from "@spawnite/engine/testing";
import { describe, expect, vi } from "vitest";
import {
    carLook,
    CarLookTrait,
    defaultCarNumber,
    defaultLivery,
    LiveryKey,
    lookSave,
    paintKeys,
    PaintKey,
    pickFirstLook,
    readCarNumber,
    readCarPaint,
    readFreeLivery,
    readLivery,
    readLook,
} from "../../src/car/carLook";
import {
    MatchPhase,
    MatchTrait,
    RefereeTrait,
} from "../../src/rules/matchState";

//  The door number and the livery on the saved and replicated look: the
//  look a new player is given once, the commands that change them, and a
//  save from before either field. The livery switch is pinned off here,
//  as it ships; `carLookLivery.test.ts` pins it on.

vi.mock("../../src/car/liveryChoice", () => ({ isLiveryChoiceOn: false }));

describe("the first look", () => {
    it("gives a new player a free paint and a number from the player's account, and the default livery", ({
        createTestWorld,
    }) => {
        const made = createTestWorld({ plugins: [carLook()] });
        const ada = addPlayer(made.world, { name: "Ada" });
        const look = pickFirstLook(readPlayerId(ada));
        expect(ada.get(CarLookTrait)).toEqual(look);
        expect(paintKeys).toContain(look.paint);
        expect(Number.isInteger(look.number)).toBe(true);
        expect(look.number).toBeGreaterThanOrEqual(0);
        expect(look.number).toBeLessThanOrEqual(99);
        //  No livery control, so the first look keeps today's slash.
        expect(look.livery).toBe(defaultLivery);
    });

    it("draws the paints and numbers apart across accounts, and alike for one", () => {
        const looks = Array.from({ length: 200 }, (_, index) =>
            pickFirstLook(`account-${index}`),
        );
        expect(new Set(looks.map((look) => look.paint)).size).toBe(
            paintKeys.length,
        );
        expect(new Set(looks.map((look) => look.number)).size).toBeGreaterThan(
            60,
        );
        expect(pickFirstLook("account-7")).toEqual(looks[7]);
    });
});

describe("the number and the livery", () => {
    it("takes a number from 0 to 99 and refuses any other", ({
        createTestWorld,
    }) => {
        const made = createTestWorld({ plugins: [carLook()] });
        const car = made.world.spawn();
        const ada = addPlayer(made.world, { name: "Ada", controlled: car });
        const send = (number: number) => {
            const sent = writeCommand(requireAuthority(made.world), ada, {
                command: carLook.commands.setNumber,
                payload: { number },
            });
            made.step();
            return findCommandResult(made.world, ada, sent)?.status;
        };
        expect(send(0)).toBe(CommandStatus.Accepted);
        expect(readCarNumber(made.world, car)).toBe(0);
        expect(send(99)).toBe(CommandStatus.Accepted);
        for (const number of [100, -1, 2.5])
            expect(send(number)).toBe(CommandStatus.Refused);
        expect(ada.get(CarLookTrait)?.number).toBe(99);
    });

    it("refuses a livery while the Garage offers none", ({
        createTestWorld,
    }) => {
        const made = createTestWorld({ plugins: [carLook()] });
        const ada = addPlayer(made.world, { name: "Ada" });
        const sent = writeCommand(requireAuthority(made.world), ada, {
            command: carLook.commands.setLivery,
            payload: { livery: LiveryKey.TwinStripe },
        });
        made.step();
        expect(findCommandResult(made.world, ada, sent)).toMatchObject({
            status: CommandStatus.Refused,
            reason: "livery-not-offered",
        });
        expect(ada.get(CarLookTrait)?.livery).toBe(defaultLivery);
    });

    it("draws the default for a livery id it does not know, and keeps the id", ({
        createTestWorld,
    }) => {
        expect(readLivery("racing-flames")).toBe(defaultLivery);
        expect(readLivery(LiveryKey.CleanBody)).toBe(LiveryKey.CleanBody);
        const made = createTestWorld({ plugins: [carLook()] });
        const car = made.world.spawn();
        const ada = addPlayer(made.world, { name: "Ada", controlled: car });
        setTrait(requireAuthority(made.world), ada, CarLookTrait, {
            livery: "racing-flames",
        });
        expect(readFreeLivery(made.world, car)).toBe(defaultLivery);
        expect(ada.get(CarLookTrait)?.livery).toBe("racing-flames");
    });
});

describe("the look's save", () => {
    it("brings a save from before the number and the livery to today's look", () => {
        const migrate = lookSave.migrations?.[2];
        if (!migrate) throw new Error("The look's save has no step 2.");
        const migrated = migrate({ paint: "teal" });
        expect(migrated).toEqual({
            paint: "teal",
            number: defaultCarNumber,
            livery: defaultLivery,
        });
        expect(lookSave.schema.parse(migrated)).toEqual(migrated);
    });

    it("brings version 1's sand and its default white to the cream the car draws today", () => {
        const migrate = lookSave.migrations?.[2];
        if (!migrate) throw new Error("The look's save has no step 2.");
        for (const paint of ["sand", "chalk-white"])
            expect(migrate({ paint })).toMatchObject({ paint: "cream" });
        expect(migrate({ paint: "charcoal" })).toMatchObject({
            paint: "charcoal",
        });
    });

    it("reads a saved look with no livery as today's slash", () => {
        expect(lookSave.schema.parse({ paint: "teal", number: 7 })).toEqual({
            paint: "teal",
            number: 7,
            livery: defaultLivery,
        });
    });

    it("keeps a livery id it does not know as the save holds it", () => {
        const saved = { paint: "teal", number: 7, livery: "racing-flames" };
        expect(lookSave.schema.parse(saved)).toEqual(saved);
        //  Every id a command could carry, up to the command field's bound.
        const longest = "l".repeat(256);
        expect(lookSave.schema.parse({ ...saved, livery: longest })).toEqual({
            ...saved,
            livery: longest,
        });
    });
});

describe("a saved value this build does not draw", () => {
    it("loads a paint id it does not know and a number past 99, as written", () => {
        const saved = { paint: "neon", number: 250, livery: "racing-flames" };
        expect(lookSave.schema.parse(saved)).toEqual(saved);
        //  A whole number in a small, non-negative range, and nothing else.
        for (const number of [-1, 2.5, 70_000])
            expect(() => lookSave.schema.parse({ ...saved, number })).toThrow();
    });

    it("draws the default for each, and keeps what the save holds", ({
        createTestWorld,
    }) => {
        expect(
            readLook({ paint: "neon", number: 250, livery: "racing-flames" }),
        ).toEqual({
            paint: PaintKey.Cream,
            number: defaultCarNumber,
            livery: defaultLivery,
        });
        expect(
            readLook({ paint: "teal", number: 0, livery: "clean-body" }),
        ).toEqual({
            paint: PaintKey.Teal,
            number: 0,
            livery: LiveryKey.CleanBody,
        });
        const made = createTestWorld({ plugins: [carLook()] });
        const car = made.world.spawn();
        const ada = addPlayer(made.world, { name: "Ada", controlled: car });
        setTrait(requireAuthority(made.world), ada, CarLookTrait, {
            paint: "neon",
            number: 250,
        });
        expect(readCarPaint(made.world, car)).toBe(PaintKey.Cream);
        expect(readCarNumber(made.world, car)).toBe(defaultCarNumber);
        expect(ada.get(CarLookTrait)).toMatchObject({
            paint: "neon",
            number: 250,
        });
    });
});

describe("the save's read", () => {
    it("reads a player with no look as today's car, never the pending paint", ({
        createTestWorld,
    }) => {
        //  A player whose world holds no car look, so no look and no mark.
        const made = createTestWorld({ plugins: [] });
        const ada = addPlayer(made.world, { name: "Ada" });
        const context: PlayerSaveContext = {
            world: made.world,
            player: ada,
            target: ada,
            account: { id: readPlayerId(ada) },
            entities: [],
        };
        expect(ada.has(CarLookTrait)).toBe(false);
        expect(lookSave.read(context)).toEqual({
            paint: PaintKey.Cream,
            number: defaultCarNumber,
            livery: defaultLivery,
        });
    });
});

describe("a change during a match", () => {
    it("refuses the three look commands while a match is in play, and takes them otherwise", ({
        createTestWorld,
    }) => {
        const made = createTestWorld({ plugins: [carLook()] });
        const ada = addPlayer(made.world, { name: "Ada" });
        const match = made.world.spawn(MatchTrait, RefereeTrait);
        //  Each batch waits out the engine's four commands a second.
        const send = () => {
            for (let index = 0; index < 120; index++) made.step();
            return [
                writeCommand(requireAuthority(made.world), ada, {
                    command: carLook.commands.setPaint,
                    payload: { paint: PaintKey.Teal },
                }),
                writeCommand(requireAuthority(made.world), ada, {
                    command: carLook.commands.setNumber,
                    payload: { number: 42 },
                }),
                writeCommand(requireAuthority(made.world), ada, {
                    command: carLook.commands.setLivery,
                    payload: { livery: LiveryKey.DiagonalSlash },
                }),
            ] as const;
        };
        for (const phase of [
            MatchPhase.Countdown,
            MatchPhase.Playing,
            MatchPhase.Point,
        ]) {
            setTrait(requireAuthority(made.world), match, MatchTrait, {
                phase,
            });
            const sent = send();
            made.step();
            for (const each of sent)
                expect(findCommandResult(made.world, ada, each)).toMatchObject({
                    status: CommandStatus.Refused,
                    reason: "match-in-play",
                });
        }
        for (const phase of [MatchPhase.Off, MatchPhase.Over]) {
            setTrait(requireAuthority(made.world), match, MatchTrait, {
                phase,
            });
            const [paint, number] = send();
            made.step();
            expect(findCommandResult(made.world, ada, paint)?.status).toBe(
                CommandStatus.Accepted,
            );
            expect(findCommandResult(made.world, ada, number)?.status).toBe(
                CommandStatus.Accepted,
            );
        }
        expect(ada.get(CarLookTrait)).toMatchObject({
            paint: "teal",
            number: 42,
        });
    });
});
