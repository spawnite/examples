// @vitest-environment node
import {
    DoubleSide,
    MathUtils,
    Mesh,
    MeshBasicMaterial,
    Raycaster,
    Vector3,
    type BufferGeometry,
} from "three";
import { expect, it } from "vitest";
import { DoorSwing } from "../../../src/kits/diorama-village/doors";
import {
    readLeafTurn,
    type DoorHinge,
} from "../../../src/kits/diorama-village/objects/house";
import {
    buildWindmill,
    measureWindmill,
    shapeWindmill,
    windmillFields,
    windmillStepTop,
} from "../../../src/kits/diorama-village/objects/windmill";

it("stands the mill's hinged door on the tower's face, its leaf leaning in with the wall, over a doorway of its own", () => {
    const fields = windmillFields.parse({ doorName: "mill" });
    const { hinge, leaf, opening } = shapeWindmill({
        fields,
        seed: 3,
        readGroundHeight: () => 0,
        isHinged: true,
    });
    const { radiusAt } = measureWindmill(fields, 3);
    //  The tower leans in as it rises, so the door's foot stands out of
    //  the wall at the ground, where the play camera sees it.
    expect(hinge?.at[2]).toBeGreaterThan(radiusAt(0));
    const depths = leaf.flatMap(({ geometry }) => {
        const position = geometry.getAttribute("position");
        return Array.from({ length: position.count }, (_, index) =>
            position.getZ(index),
        );
    });
    //  Its top stands on the wall's face at the lintel.
    expect((hinge?.at[2] ?? 0) + Math.min(...depths)).toBeCloseTo(
        radiusAt(1.75) + 0.04,
    );
    //  The doorway is a niche of its own, which glows at night once the
    //  leaf swings into it.
    expect(opening).toHaveLength(1);
});

it("bounds the mill's leaf swung open outward, and keeps an inward leaf's bounds to the step", () => {
    const front = (doorSwing: DoorSwing) => {
        const { size, offset = [0, 0, 0] } = buildWindmill({
            fields: windmillFields.parse({ doorName: "mill", doorSwing }),
            seed: 3,
            readGroundHeight: () => 0,
        }).bounds;
        return offset[2] + size[2] / 2;
    };
    const { hinge } = shapeWindmill({
        fields: windmillFields.parse({ doorName: "mill" }),
        seed: 3,
        readGroundHeight: () => 0,
        isHinged: true,
    });
    //  Wide open, the free edge stands straight out from the hinge, 0.9 m.
    const reach = (hinge?.at[2] ?? 0) + 0.9;
    expect(front(DoorSwing.Outward)).toBeGreaterThanOrEqual(reach);
    expect(front(DoorSwing.Inward)).toBeLessThan(reach);
});

/** Whether the play camera, `pitchDegrees` above the horizon to the
 *  south, sees the middle of the mill's leaf swung open inward past
 *  `parts`. */
function isLeafSeenPast(
    parts: readonly { geometry: BufferGeometry }[],
    hinge: DoorHinge,
    pitchDegrees: number,
) {
    //  The leaf's middle, up its hinge's leaning line, swung open.
    const axis = new Vector3(...hinge.axis);
    const middle = new Vector3((-hinge.side * 0.9) / 2, 0, 0)
        .addScaledVector(axis, 0.875 / axis.y)
        .applyQuaternion(readLeafTurn(hinge, DoorSwing.Inward, 1))
        .add(new Vector3(...hinge.at));
    const pitch = MathUtils.degToRad(pitchDegrees);
    const ray = new Raycaster(
        middle,
        new Vector3(0, Math.sin(pitch), Math.cos(pitch)),
    );
    const material = new MeshBasicMaterial({ side: DoubleSide });
    return parts.every(
        ({ geometry }) =>
            ray.intersectObject(new Mesh(geometry, material)).length === 0,
    );
}

it("shows the mill's leaf swung open inward from the play camera, past the tower and its niche", () => {
    const { tower, opening, hinge } = shapeWindmill({
        fields: windmillFields.parse({ doorName: "mill" }),
        seed: 3,
        readGroundHeight: () => 0,
        isHinged: true,
    });
    if (!hinge) throw new Error("no hinge");
    for (const pitch of [32, 45]) {
        expect(isLeafSeenPast(tower, hinge, pitch)).toBe(true);
        expect(isLeafSeenPast(opening, hinge, pitch)).toBe(true);
    }
});

/** The mill's leaf corners, turned on its hinge to `opening` of `swing`. */
function turnLeafCorners(
    leaf: readonly { geometry: BufferGeometry }[],
    hinge: DoorHinge,
    swing: DoorSwing,
    opening: number,
) {
    const turn = readLeafTurn(hinge, swing, opening);
    return leaf.flatMap(({ geometry }) => {
        const position = geometry.getAttribute("position");
        return Array.from({ length: position.count }, (_, index) =>
            new Vector3()
                .fromBufferAttribute(position, index)
                .applyQuaternion(turn)
                .add(new Vector3(...hinge.at)),
        );
    });
}

it("turns the mill's leaf about the tower's leaning hinge, so it stays between the doorway's jambs and over its step", () => {
    const { hinge, leaf } = shapeWindmill({
        fields: windmillFields.parse({ doorName: "mill", height: 5 }),
        seed: 3,
        readGroundHeight: () => 0,
        isHinged: true,
    });
    if (!hinge) throw new Error("no hinge");
    const shut = turnLeafCorners(leaf, hinge, DoorSwing.Inward, 0);
    for (const swing of [DoorSwing.Inward, DoorSwing.Outward])
        for (const opening of [0, 0.5, 1])
            turnLeafCorners(leaf, hinge, swing, opening).forEach(
                (corner, index) => {
                    if (Math.abs(shut[index].x - hinge.at[0]) < 1e-6)
                        expect(corner.distanceTo(shut[index])).toBeLessThan(
                            1e-6,
                        );
                    expect(Math.abs(corner.x)).toBeLessThanOrEqual(0.45 + 1e-6);
                    expect(corner.y).toBeGreaterThan(windmillStepTop);
                },
            );
});

it("bounds the mill's outward leaf wide open on a footing 2 m below its origin", () => {
    const fields = windmillFields.parse({
        doorName: "mill",
        doorSwing: DoorSwing.Outward,
        height: 5,
    });
    const low = () => -2;
    const { size, offset = [0, 0, 0] } = buildWindmill({
        fields,
        seed: 3,
        readGroundHeight: low,
    }).bounds;
    const { hinge, leaf } = shapeWindmill({
        fields,
        seed: 3,
        readGroundHeight: low,
        isHinged: true,
    });
    if (!hinge) throw new Error("no hinge");
    const reach = Math.max(
        ...turnLeafCorners(leaf, hinge, DoorSwing.Outward, 1).map(({ z }) => z),
    );
    expect(offset[2] + size[2] / 2).toBeGreaterThanOrEqual(reach);
});
