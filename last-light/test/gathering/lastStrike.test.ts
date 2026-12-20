// @vitest-environment node
import { Box3, Ray, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import {
    placeSite,
    readStoneSite,
    readStrikeSite,
    type PlacedSite,
} from "../../src/gathering/forestSites";
import { findAimedSite } from "../../src/gathering/GatheringNodes";
import { NodeKind, nodeHealth } from "../../src/gathering/resources";
import { readRockPose } from "../../src/gathering/rockPoses";
import {
    isWithinPickReach,
    readStoneMatrix,
} from "../../src/gathering/stoneFace";
import models from "../../src/models.json";
import { forestEdgeCamera } from "../../src/scenes/forestEdgeCamera";

//  A rock takes its last strike as easily as its first. Each strike shrinks
//  the drawn rock, and its last piece stands a third smaller, so a pick
//  judged on the drawn piece missed from where the rest was mined, and the
//  crosshair had a smaller rock to find. The strike's reach is judged on
//  the whole rock at every step and the crosshair on the half-mined block
//  past the first, from a standing player's stance and play camera, at the
//  distances a player mines from.

/** Each mined step: health left after none, one, two and three of a
 *  first-tier pick's four hits. */
const steps = [
    ["whole", nodeHealth],
    ["after one hit", (nodeHealth * 3) / 4],
    ["after two hits", nodeHealth / 2],
    ["after three hits", nodeHealth / 4],
] as const;
const kinds = [NodeKind.OreOutcrop, NodeKind.SulfurVein] as const;

/** Flat ground, and ground rising 0.3 m a metre along +z. */
const grounds = [
    ["flat", () => 0],
    ["a slope", (_x: number, z: number) => 0.3 * z],
] as const;

const placeRock = (
    kind: NodeKind,
    readHeight: (x: number, z: number) => number = () => 0,
) => placeSite({ kind, x: 0, z: 0, id: `${kind}-0` }, readHeight);

const bearings = Array.from(
    { length: 24 },
    (_, index) => (index / 24) * 2 * Math.PI,
);
/** Metres from the rock's axis a player mines from: a body's width off its
 *  face to past the whole rock's farthest reach. */
const distances = Array.from({ length: 33 }, (_, index) => 0.8 + index * 0.05);
const feetAt = (bearing: number, away: number) => ({
    x: Math.sin(bearing) * away,
    y: 0,
    z: Math.cos(bearing) * away,
});

describe("the pick's reach at each mined step", () => {
    it.each(
        grounds.flatMap(([ground, readHeight]) =>
            kinds.flatMap((kind) =>
                steps.map(
                    ([label, health]) =>
                        [kind, label, ground, readHeight, health] as const,
                ),
            ),
        ),
    )(
        "%s %s on %s: every stance that reaches the whole rock reaches it",
        (kind, _, __, readHeight, health) => {
            const site = placeRock(kind, readHeight);
            const whole = readStrikeSite(site, nodeHealth);
            const now = readStrikeSite(site, health);
            for (const bearing of bearings)
                for (const away of distances) {
                    const { x, z } = feetAt(bearing, away);
                    const feet = { x, y: readHeight(x, z), z };
                    expect(isWithinPickReach(feet, now)).toBe(
                        isWithinPickReach(feet, whole),
                    );
                }
        },
    );

    it("would have missed the drawn last piece from stances that mined the rest", () => {
        for (const kind of kinds) {
            const site = placeRock(kind);
            const drawn = readStoneSite(site, nodeHealth / 4);
            const whole = readStrikeSite(site, nodeHealth);
            const missed = bearings.flatMap((bearing) =>
                distances.filter((away) => {
                    const feet = feetAt(bearing, away);
                    return (
                        isWithinPickReach(feet, whole) &&
                        !isWithinPickReach(feet, drawn)
                    );
                }),
            );
            expect(missed.length).toBeGreaterThan(0);
        }
    });
});

//  The play camera: the crosshair's ray runs through the aim, which stands
//  over the eyes and to the right of the character, from the eye standing
//  back along it.
/** Metres from the feet to the eyes of a standing keeper. */
const eyeHeight = 1.5;
const aimRise = eyeHeight + forestEdgeCamera.pivotRise;

/** The aim over the right shoulder of a keeper at `feet` facing the
 *  rock's axis. */
function readAim(feet: { x: number; z: number }) {
    const facing = new Vector3(-feet.x, 0, -feet.z).normalize();
    const right = new Vector3(-facing.z, 0, facing.x);
    return new Vector3(feet.x, aimRise, feet.z).addScaledVector(
        right,
        forestEdgeCamera.shoulderOffset,
    );
}

/** The crosshair's ray from the eye behind `aim` along `direction`. */
const castFrom = (aim: Vector3, direction: Vector3) =>
    new Ray(
        aim.clone().addScaledVector(direction, -forestEdgeCamera.distance),
        direction,
    );

/** The crosshair's ray for feet at `feet`, turned to the rock's axis and
 *  pitched `pitchRadians` down. */
function readCrosshair(feet: { x: number; z: number }, pitchRadians: number) {
    const aim = readAim(feet);
    const level = new Vector3(-aim.x, 0, -aim.z).normalize();
    const direction = level
        .multiplyScalar(Math.cos(pitchRadians))
        .setY(-Math.sin(pitchRadians));
    return castFrom(aim, direction);
}

/** Degrees of pitch, down from level, over which the crosshair from feet
 *  at `feet` meets `site` with `health` left. */
function measureAimWindow(
    site: PlacedSite,
    health: number,
    feet: { x: number; z: number },
) {
    let hits = 0;
    const step = 0.25;
    for (let pitch = -10; pitch <= 70; pitch += step)
        if (
            findAimedSite(
                [site],
                readCrosshair(feet, (pitch * Math.PI) / 180),
                {
                    readHealth: () => health,
                },
            )
        )
            hits++;
    return hits * step;
}

describe("the crosshair's aim at each mined step", () => {
    it.each(
        kinds.flatMap((kind) =>
            steps.map(([label, health]) => [kind, label, health] as const),
        ),
    )(
        "%s %s: the crosshair finds it over as wide a sweep as the half-mined rock",
        (kind, _, health) => {
            const site = placeRock(kind);
            for (const bearing of bearings.filter(
                (__, index) => index % 4 === 0,
            ))
                for (const away of [1.2, 1.6, 2]) {
                    const feet = feetAt(bearing, away);
                    expect(
                        measureAimWindow(site, health, feet),
                    ).toBeGreaterThanOrEqual(
                        measureAimWindow(site, nodeHealth / 2, feet),
                    );
                }
        },
    );

    it("meets the drawn last piece where the crosshair lies on its middle", () => {
        for (const kind of kinds) {
            const { rock } = placeRock(kind);
            if (!rock) throw new Error(`A ${kind} site stands no rock.`);
            const site = placeRock(kind);
            const pose = readRockPose(rock, nodeHealth / 4);
            const hull = models[pose.model].collider.hull;
            const box = new Box3();
            const matrix = readStoneMatrix(pose);
            for (let index = 0; index < hull.length; index += 3)
                box.expandByPoint(
                    new Vector3().fromArray(hull, index).applyMatrix4(matrix),
                );
            const middle = box.getCenter(new Vector3());
            const aim = readAim(feetAt(bearings[3], 1.6));
            const onMiddle = castFrom(aim, middle.clone().sub(aim).normalize());
            expect(
                findAimedSite([site], onMiddle, {
                    readHealth: () => nodeHealth / 4,
                }),
            ).toBe(site);
        }
    });
});
