// @vitest-environment node
import { expect, it } from "vitest";
import { readArenaNumbers } from "../../../src/arena/dimensions";
import { tuningDefaults } from "../../../src/tuning/defaults";
import { Side } from "../../../src/rules/sides";
import { readCourt } from "../../../src/views/court/CourtView";

it("builds the court once while the scene renders again from the start", () => {
    const numbers = readArenaNumbers(tuningDefaults);
    const court = readCourt(numbers);
    const again = readCourt({ ...numbers });
    expect(again === court).toBe(true);
    expect(again.glass).toBe(court.glass);
    expect(court.floor.getAttribute("position").count).toBeGreaterThan(0);

    const wider = readCourt({ ...numbers, width: numbers.width + 1 });
    expect(wider).not.toBe(court);
    expect(wider.floor.getAttribute("position").array).not.toEqual(
        court.floor.getAttribute("position").array,
    );
    for (const built of [court, wider]) {
        built.glass.dispose();
        built.floor.dispose();
        built.boards[Side.Orange].dispose();
        built.boards[Side.Blue].dispose();
    }
});
