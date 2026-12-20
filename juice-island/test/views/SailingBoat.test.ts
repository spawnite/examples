// @vitest-environment node
import { readFile } from "node:fs/promises";
import { expect, it } from "vitest";
import { Color, Mesh, Vector3 } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import {
    BoatOffer,
    BoatState,
    boatRows,
    countLooseBottles,
    sailSeconds,
    type Boat,
} from "../../src/dock/boat";
import {
    deckCrateSpots,
    calculateDockPoint,
    boatDeck,
    deckhandSpot,
} from "../../src/land/layout";
import models from "../../src/models.json";
import {
    boatModel,
    bottleCrateScale,
    boatScale,
    placeBoat,
    unplace,
} from "../../src/views/SailingBoat";

//  A hull moves along its keel: it never crabs sideways, and its heading
//  never jumps.

const steps = 2000;
const boat = (state: BoatState): Boat => ({
    state,
    arrivesAtSeconds: 100,
    leftAtSeconds: 100,
    waitLeftSeconds: 0,
    sailed: 0,
    asks: [],
    loaded: [],
    loose: [],
    stacked: 0,
    order: BoatOffer.Trader,
    chosen: BoatOffer.Trader,
    offers: {},
    trust: 0,
});

function sail(state: BoatState) {
    const record = boat(state);
    const poses: { at: Vector3; yaw: number }[] = [];
    for (let step = 0; step <= steps; step++) {
        const at = new Vector3();
        const yaw = placeBoat(
            record,
            100 + (sailSeconds * step) / steps - (step === steps ? 1e-6 : 0),
            at,
        );
        if (yaw === null) throw new Error(`hidden at step ${step}`);
        poses.push({ at, yaw });
    }
    return poses;
}

for (const state of [BoatState.Arriving, BoatState.Away])
    it(`moves along its keel and turns smoothly, ${state}`, () => {
        const poses = sail(state);
        for (let step = 1; step < poses.length; step++) {
            const { at, yaw } = poses[step];
            const before = poses[step - 1];
            const motion = at.clone().sub(before.at).setY(0);
            const turn = Math.atan2(
                Math.sin(yaw - before.yaw),
                Math.cos(yaw - before.yaw),
            );
            expect(Math.abs(turn)).toBeLessThan(0.05);
            if (motion.length() < 1e-4) continue;
            const keel = new Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
            const slide = keel.cross(motion.normalize()).length();
            expect(slide, `sideways at step ${step}`).toBeLessThan(0.05);
        }
    });

it("ends its arrival moored, where it starts its departure", () => {
    const arrived = sail(BoatState.Arriving).at(-1)!;
    const moored = new Vector3();
    const mooredYaw = placeBoat(boat(BoatState.Moored), 0, moored)!;
    expect(arrived.at.distanceTo(moored)).toBeLessThan(0.01);
    expect(Math.cos(arrived.yaw - mooredYaw)).toBeGreaterThan(0.9999);
    const leaving = sail(BoatState.Away)[0];
    expect(leaving.at.distanceTo(moored)).toBeLessThan(0.01);
    expect(Math.cos(leaving.yaw - mooredYaw)).toBeGreaterThan(0.9999);
});

it("holds its heading through the stop before it goes astern", () => {
    const record = boat(BoatState.Arriving);
    const at = new Vector3();
    const stop = 100 + sailSeconds * 0.68;
    const before = placeBoat(record, stop - 1e-6, at)!;
    const after = placeBoat(record, stop + 1e-6, at)!;
    expect(Math.abs(Math.sin(after - before))).toBeLessThan(1e-4);
});

it("stands the loaded bottles until the deckhand lays their crate", () => {
    const moored = {
        ...boat(BoatState.Moored),
        asks: [24, 48],
        loaded: [1, 12],
        loose: [1, 0],
        waitLeftSeconds: 60,
    };
    expect(countLooseBottles(moored)).toEqual(
        boatRows.map((_, row) => (row === 0 ? 1 : 0)),
    );
    //  Due off, the part stands until its crate is laid.
    expect(
        countLooseBottles({ ...moored, waitLeftSeconds: 0, sailed: 1 }),
    ).toEqual(boatRows.map((_, row) => (row === 0 ? 1 : 0)));
});

//  The engine turns a model file's +z front round to -z, the facing every
//  entity shares, so the boat's bow is its -z, and a point in the file's
//  own space is (-x, y, -z) in the boat's.

it("sails bow first, its bow the boat's -z", () => {
    const away = sail(BoatState.Away);
    const arriving = sail(BoatState.Arriving).slice(0, steps / 2);
    for (const poses of [away, arriving])
        for (let step = 1; step < poses.length; step++) {
            const { at, yaw } = poses[step];
            const motion = at
                .clone()
                .sub(poses[step - 1].at)
                .setY(0);
            if (motion.length() < 1e-4) continue;
            const bow = new Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
            expect(bow.dot(motion), `astern at step ${step}`).toBeGreaterThan(
                0,
            );
        }
});

//  The deck of models/sailboat_parts.py, in its own metres along +z from
//  the bow at 2.1 to the stern at -2.1: its half beam inside the bulwark,
//  and its floor, which rises with the sheer.
const hullLength = 4.2;
const readShare = (z: number) => 0.5 - z / hullLength;
const readDeckHalfWidth = (z: number) =>
    0.8 * Math.sin(Math.PI * Math.min(1, 0.02 + readShare(z) * 0.86)) ** 0.7 -
    0.08;
const readDeckFloor = (z: number) => {
    const share = readShare(z);
    return 0.43 + 0.5 * (0.3 * (1 - share) ** 2 + 0.1 * share ** 3);
};
/** The deckhouse's roof colour in models/sailboat_parts.py, which no
 *  other part of the boat wears. */
const roofColour = new Color("#e2a23c");

/** The aft edge of the shipped boat's deckhouse roof, in the file's
 *  metres along +z, or null where the file draws no deckhouse. */
async function readDeckhouseAft() {
    const file = await readFile(
        new URL(`../../public/${models[boatModel].path}`, import.meta.url),
    );
    const buffer = file.buffer.slice(
        file.byteOffset,
        file.byteOffset + file.byteLength,
    );
    const { scene } = await new GLTFLoader().parseAsync(buffer, "");
    let aft: number | null = null;
    const colour = new Color();
    scene.traverse((object) => {
        if (!(object instanceof Mesh)) return;
        const { position, color } = object.geometry.attributes;
        for (let index = 0; index < position.count; index++) {
            colour.fromBufferAttribute(color, index);
            if (
                Math.abs(colour.r - roofColour.r) +
                    Math.abs(colour.g - roofColour.g) +
                    Math.abs(colour.b - roofColour.b) >
                0.03
            )
                continue;
            const z = position.getZ(index);
            aft = aft === null ? z : Math.min(aft, z);
        }
    });
    return aft;
}

it("stands its load and its deckhand on the sailboat's deck, aft of its deckhouse", async () => {
    expect(boatModel).toBe("sailboat-empty");
    const { min, max } = models["crate-bottles"].bounds;
    const half = (bottleCrateScale / boatScale / 2) * 0.99;
    const crate = {
        x: (max[0] - min[0]) * half,
        z: (max[2] - min[2]) * half,
    };
    const lift = -models[boatModel].bounds.min[1];
    const deckhouseAft = await readDeckhouseAft();
    expect(deckhouseAft).not.toBeNull();
    const deckhandRadius = models.deckhand.capsule.radius / boatScale;
    const footprint = (at: Vector3, x: number, z: number) =>
        [-1, 1].flatMap((sideX) =>
            [-1, 1].map((sideZ) => [at.x + sideX * x, at.z + sideZ * z]),
        );
    const stands = [
        ...deckCrateSpots.map(([along, across]) => ({
            spot: calculateDockPoint({ along, across, height: boatDeck }),
            ...crate,
        })),
        { spot: deckhandSpot, x: deckhandRadius, z: deckhandRadius },
    ];
    for (const { spot, x, z } of stands) {
        //  The engine stands a model on its lowest point, its keel here,
        //  so the file's space sits `lift` over the boat's.
        const at = new Vector3(...spot)
            .applyMatrix4(unplace)
            .multiply(new Vector3(-1, 1, -1))
            .sub(new Vector3(0, lift, 0));
        for (const [cornerX, cornerZ] of footprint(at, x, z)) {
            expect(Math.abs(cornerX)).toBeLessThan(readDeckHalfWidth(cornerZ));
            expect(cornerZ).toBeLessThan(deckhouseAft ?? -Infinity);
            expect(Math.abs(at.y - readDeckFloor(cornerZ))).toBeLessThan(0.015);
        }
    }
});
