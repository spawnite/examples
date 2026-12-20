// @vitest-environment node
import { Box3, Vector3 } from "three";
import { expect, it } from "vitest";
import {
    homeStage,
    practiceStep,
    readLineup,
    readParkingHeight,
} from "../../../src/views/lobby/lobbyStage";
import {
    buildParkingBays,
    createBayMaterials,
} from "../../../src/views/lobby/ParkingBays";

it.each([16 / 9, 3440 / 1440])(
    "keeps all four bays in place as the party fills at aspect %f",
    (aspect) => {
        const slots = readLineup(4, aspect);
        const solo = buildParkingBays(slots, 1);
        const full = buildParkingBays(slots, 4);
        const positions = solo.getAttribute("position");
        expect(positions.count).toBeGreaterThan(0);
        expect(full.getAttribute("position").array).toEqual(positions.array);
        const point = new Vector3();
        for (const [index, slot] of slots.entries()) {
            const box = new Box3();
            let darker = false;
            for (let vertex = 0; vertex < positions.count; vertex++) {
                point.fromBufferAttribute(positions, vertex);
                if (Math.hypot(point.x - slot.x, point.z - slot.z) > 1)
                    continue;
                box.expandByPoint(point);
                if (
                    full.getAttribute("color").getX(vertex) <
                    solo.getAttribute("color").getX(vertex)
                )
                    darker = true;
            }
            expect(box.min.x).toBeLessThan(slot.x - 0.45);
            expect(box.max.x).toBeGreaterThan(slot.x + 0.45);
            expect(box.min.z).toBeLessThan(slot.z - 0.45);
            expect(box.max.z).toBeGreaterThan(slot.z + 0.45);
            expect(darker).toBe(index > 0);
        }
        solo.dispose();
        full.dispose();
    },
);

it("fades the timber and lights back to bare sand on Practice", () => {
    const bays = createBayMaterials(null);
    const home = homeStage.eye.x;
    for (const share of [0, 0.5, 1, 0.75, 0]) {
        const eye = home + practiceStep.x * share;
        bays.updateForCamera(eye);
        for (const layer of [bays.boards, bays.spill]) {
            expect(layer.visible).toBe(share < 1);
            expect(layer.opacity).toBeCloseTo(1 - share, 1);
        }
        expect(readParkingHeight(eye)).toBeCloseTo(0.024 - 0.016 * share, 3);
    }
    bays.dispose();
});
