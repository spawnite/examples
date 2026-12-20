// @vitest-environment node
import { Matrix3, Vector3 } from "three";
import { OBB } from "three/addons/math/OBB.js";
import { expect, it } from "vitest";
import {
    carShare,
    carSpacing,
    packTrain,
    roundSeconds,
    trainSteps,
} from "../../../src/views/venue/coasterTrain";

const texels = packTrain();

/** A row's four values at a share of the round, between its two nearest
 *  columns, as the train's material reads them. */
function read(share: number, row = 0) {
    const at = (share - Math.floor(share)) * trainSteps;
    const from = Math.floor(at);
    return [0, 1, 2, 3].map((k) => {
        const a = texels[(row * trainSteps + (from % trainSteps)) * 4 + k] ?? 0;
        const b =
            texels[(row * trainSteps + ((from + 1) % trainSteps)) * 4 + k] ?? 0;
        return a + (b - a) * (at - from);
    });
}

const readLead = (share: number) => share + (read(share)[3] ?? 0);
const readPlace = (share: number) => new Vector3(...read(share).slice(0, 3));

/** A car's body where the train's material stands it: 2.8 m long with its
 *  nose, 1.9 m wide and 1.5 m tall, over the rails. */
function readBody(share: number) {
    const along = readPlace(share + carShare / 3)
        .sub(readPlace(share - carShare / 3))
        .normalize();
    const side = along
        .clone()
        .cross(new Vector3(...read(share, 1).slice(0, 3)))
        .normalize();
    const up = side.clone().cross(along);
    return new OBB(
        readPlace(share).addScaledVector(along, 0.1).addScaledVector(up, 1.1),
        new Vector3(1.4, 0.75, 0.95),
        new Matrix3(
            along.x,
            up.x,
            side.x,
            along.y,
            up.y,
            side.y,
            along.z,
            up.z,
            side.z,
        ),
    );
}

it("keeps the coaster's cars together and clear of each other all the way round", () => {
    for (let second = 0; second < roundSeconds; second += 0.05) {
        const lead = readLead(second / roundSeconds);
        const gap = readPlace(lead).distanceTo(readPlace(lead - carShare));
        expect(gap).toBeLessThan(carSpacing * 1.02);
        expect(
            readBody(lead).intersectsOBB(readBody(lead - carShare)),
            `${second.toFixed(2)} s`,
        ).toBe(false);
    }
});

it("runs the train once round a round, slowest on its lift", () => {
    expect(readLead(1) - readLead(0)).toBeCloseTo(1, 6);
    const speeds = Array.from({ length: trainSteps }, (_, i) => {
        const metres =
            ((readLead((i + 1) / trainSteps) - readLead(i / trainSteps)) *
                carSpacing) /
            carShare;
        return metres / (roundSeconds / trainSteps);
    });
    expect(Math.min(...speeds)).toBeGreaterThan(6);
    expect(Math.min(...speeds)).toBeLessThan(8);
    expect(Math.max(...speeds)).toBeGreaterThan(20);
    expect(Math.max(...speeds)).toBeLessThan(32);
});
