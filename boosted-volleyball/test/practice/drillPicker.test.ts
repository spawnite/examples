// @vitest-environment node
import {
    CommandStatus,
    GamepadButton,
    readControlled,
    sendCommand,
} from "@spawnite/engine/core";
import {
    addPlayer,
    it,
    type CreateTestWorld,
    type CreateTestWorldResult,
} from "@spawnite/engine/testing";
import { describe, expect } from "vitest";
import { CarTrait } from "../../src/car/car";
import { game } from "../../src/game";
import {
    DrillKind,
    drills,
    practiceDrills,
    readDrill,
    readDrillReset,
    readDrillResets,
    readSteppedDrill,
} from "../../src/practice/drills";
import { room } from "../../src/room";
import { readActivityStamp } from "../../src/practice/activity";

//  The drill picker's room side: the next, the last and free play, each one
//  key and one button stamped with the activity, stepping through the drills a player
//  picks from in the picker's own order.

/** The game's world with one player, stepped until the car stands. */
function openPractice(createTestWorld: CreateTestWorld) {
    const made = createTestWorld({ plugins: game.plugins, room });
    const player = addPlayer(made.world, { name: "Ada" });
    made.step(3);
    const [car] = readControlled(made.world, player, CarTrait);
    if (!car) throw new Error("The player has no car.");
    return { ...made, player };
}

/** Sends `command` stamped with the activity the world holds, and steps
 *  until it settles. */
async function press(
    made: CreateTestWorldResult,
    command:
        | typeof drills.commands.nextDrill
        | typeof drills.commands.previousDrill
        | typeof drills.commands.freePlay,
) {
    const sent = sendCommand(
        made.world,
        command,
        readActivityStamp(made.world),
    );
    made.step(2);
    return sent;
}

describe("the picker's order", () => {
    it("lists every drill once, free play first and then the packs from the first touch a player meets", () => {
        expect(practiceDrills).toEqual([
            DrillKind.FreePlay,
            DrillKind.Dig,
            DrillKind.Smash,
            DrillKind.Hang,
            DrillKind.WallRead,
            DrillKind.Serve,
        ]);
        expect(new Set(practiceDrills).size).toBe(practiceDrills.length);
        for (const drill of Object.values(DrillKind))
            expect(practiceDrills).toContain(drill);
    });

    it("steps to the next and the last, wrapping at both ends", () => {
        const last = practiceDrills[practiceDrills.length - 1];
        expect(readSteppedDrill(DrillKind.FreePlay, 1)).toBe(practiceDrills[1]);
        expect(readSteppedDrill(DrillKind.FreePlay, -1)).toBe(last);
        expect(readSteppedDrill(last, 1)).toBe(DrillKind.FreePlay);
        for (const [index, drill] of practiceDrills.entries())
            expect(
                readSteppedDrill(readSteppedDrill(drill, 1), -1),
                `${index}`,
            ).toBe(drill);
    });
});

describe("the picker's keys", () => {
    it("binds the picker's actions on the arrows as the d-pad: right next, left last, down repeat, up left to driving", () => {
        const { nextDrill, previousDrill, resetDrill } = drills.actions;
        expect(nextDrill.keys).toEqual(["ArrowRight"]);
        expect(nextDrill.gamepad).toEqual([GamepadButton.DpadRight]);
        expect(previousDrill.keys).toEqual(["ArrowLeft"]);
        expect(previousDrill.gamepad).toEqual([GamepadButton.DpadLeft]);
        expect(resetDrill.keys).toEqual(["Backspace", "ArrowDown"]);
        expect(resetDrill.gamepad).toEqual([GamepadButton.DpadDown]);
        for (const action of [nextDrill, previousDrill, resetDrill])
            expect(action.displayName).toBeTruthy();
        for (const action of Object.values(drills.actions)) {
            expect(action.keys).not.toContain("ArrowUp");
            expect(action.gamepad ?? []).not.toContain(GamepadButton.DpadUp);
        }
    });

    it("binds no key to a drill command, so a press outside the picker sends nothing", () => {
        for (const command of [
            drills.commands.nextDrill,
            drills.commands.previousDrill,
            drills.commands.freePlay,
            drills.commands.resetDrill,
        ]) {
            expect(command.keys, command.name).toEqual([]);
            expect(command.gamepad ?? [], command.name).toEqual([]);
        }
    });
});

describe("the picker's commands", () => {
    it("steps forward and back through the drills, each step a reset by the player, at a quick tap's pace", async ({
        createTestWorld,
    }) => {
        const made = openPractice(createTestWorld);
        const before = readDrillResets(made.world);
        expect((await press(made, drills.commands.nextDrill)).status).toBe(
            CommandStatus.Accepted,
        );
        expect(readDrill(made.world).drill).toBe(practiceDrills[1]);
        expect(readDrillResets(made.world)).toBe(before + 1);
        expect(readDrillReset(made.world)?.name).toBe("Ada");
        //  Four more taps in well under a second, as a player skips past
        //  drills, each accepted.
        for (const command of [
            drills.commands.nextDrill,
            drills.commands.previousDrill,
            drills.commands.previousDrill,
            drills.commands.previousDrill,
        ])
            expect((await press(made, command)).status).toBe(
                CommandStatus.Accepted,
            );
        expect(readDrill(made.world).drill).toBe(
            practiceDrills[practiceDrills.length - 1],
        );
    });

    it("takes five next presses sent before one step, each a step and a reset", async ({
        createTestWorld,
    }) => {
        const made = openPractice(createTestWorld);
        const before = readDrillResets(made.world);
        const sent = Array.from({ length: 5 }, () =>
            sendCommand(
                made.world,
                drills.commands.nextDrill,
                readActivityStamp(made.world),
            ),
        );
        made.step(2);
        for (const result of await Promise.all(sent))
            expect(result.status).toBe(CommandStatus.Accepted);
        expect(readDrill(made.world).drill).toBe(practiceDrills[5]);
        expect(readDrillResets(made.world)).toBe(before + 5);
    });

    it("goes back to free play from any drill, and resets free play itself", async ({
        createTestWorld,
    }) => {
        const made = openPractice(createTestWorld);
        await press(made, drills.commands.nextDrill);
        expect(readDrill(made.world).drill).not.toBe(DrillKind.FreePlay);
        expect((await press(made, drills.commands.freePlay)).status).toBe(
            CommandStatus.Accepted,
        );
        expect(readDrill(made.world).drill).toBe(DrillKind.FreePlay);
        const resets = readDrillResets(made.world);
        await press(made, drills.commands.freePlay);
        expect(readDrill(made.world).drill).toBe(DrillKind.FreePlay);
        expect(readDrillResets(made.world)).toBe(resets + 1);
    });
});
