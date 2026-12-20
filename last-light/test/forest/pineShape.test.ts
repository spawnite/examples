// @vitest-environment node
import { join } from "node:path";
import { measureLength } from "@spawnite/engine/core";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { describe, expect, it } from "vitest";
import {
    isInPineClearing,
    pineModel,
    pineScale,
    pineTrunk as rulesTrunk,
    readPineSeat,
    pineClearing,
    readPineClearing,
    readPineTrunk,
} from "../../src/forest/pineShape";
import trunk from "../../src/forest/pineTrunk.json";
import models from "../../src/models.json";
import { isInLandmarkCut } from "../../src/landmarks/sites";
import { stashChestPositions, stashReach } from "../../src/gathering/stash";
import { wardenBodyRadius } from "../../src/creatures/kindScales";
import { pineBossTree } from "../../src/pine/bossRules";
import { designMapValley, forestEdgeValley } from "../../src/lantern/valley";
import { pinePost } from "../../src/pine/bell";
import { placeStandIn, stages } from "../../src/weapons/check";

//  The valley's Pine, where the gun stages stand: the tests read the
//  forest edge's valley unless told otherwise.
const pineTrunk = readPineTrunk(designMapValley);
const gameValley = designMapValley;

type Point = [number, number, number];

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);

/** Each triangle of a GLB's `bark` primitives, in the model's own metres. */
async function readBarkTriangles(path: string) {
    const document = await io.read(
        join(import.meta.dirname, "../../public", path),
    );
    const triangles: Point[][] = [];
    for (const mesh of document.getRoot().listMeshes())
        for (const primitive of mesh.listPrimitives()) {
            if (primitive.getMaterial()?.getName() !== "bark") continue;
            const positions = primitive.getAttribute("POSITION")!;
            const indices = primitive.getIndices()!;
            const at = (k: number) =>
                positions.getElement<Point>(indices.getScalar(k), [0, 0, 0]);
            for (let k = 0; k < indices.getCount(); k += 3)
                triangles.push([at(k), at(k + 1), at(k + 2)]);
        }
    return triangles;
}

/** `polygon`'s part on the side of height `y` that `keep` names. */
function clipAt(polygon: Point[], y: number, keep: "over" | "under") {
    const inside = (p: Point) => (keep === "over" ? p[1] >= y : p[1] <= y);
    const out: Point[] = [];
    polygon.forEach((p, k) => {
        const q = polygon[(k + 1) % polygon.length];
        if (inside(p)) out.push(p);
        if (inside(p) !== inside(q)) {
            const t = (y - p[1]) / (q[1] - p[1]);
            out.push([p[0] + (q[0] - p[0]) * t, y, p[2] + (q[2] - p[2]) * t]);
        }
    });
    return out;
}

/** The bark's section at height `y`: where each triangle crosses it. */
function readSection(triangles: Point[][], y: number) {
    return triangles.flatMap((triangle) =>
        clipAt(clipAt(triangle, y, "over"), y, "under"),
    );
}

/** `section`'s width as a player sees it, the extent across its axis
 *  averaged over the bearings a player looks from. */
function measureAcross(section: Point[]) {
    let sum = 0;
    const bearings = 36;
    for (let k = 0; k < bearings; k++) {
        const a = (Math.PI * k) / bearings;
        const along = section.map(
            ([x, , z]) => x * Math.cos(a) + z * Math.sin(a),
        );
        sum += Math.max(...along) - Math.min(...along);
    }
    return sum / bearings;
}

/** Metres round a character's middle its body takes on the ground, a
 *  little over the player's capsule. */
const body = 0.5;

/** Metres from the Pine's axis to the segment from `from` to `to`. */
function readClearance(
    from: { x: number; z: number },
    to: { x: number; z: number },
) {
    const dx = to.x - from.x;
    const dz = to.z - from.z;
    const along = Math.min(
        1,
        Math.max(
            0,
            ((pineTrunk.x - from.x) * dx + (pineTrunk.z - from.z) * dz) /
                (dx * dx + dz * dz),
        ),
    );
    return measureLength(
        from.x + dx * along - pineTrunk.x,
        from.z + dz * along - pineTrunk.z,
    );
}

describe("the Pine's tree", () => {
    it("stands at the trunk the line and the bands are measured from", () => {
        expect(pineTrunk.x).toBe(gameValley.pine.x);
        expect(pineTrunk.z).toBe(gameValley.pine.z);
        //  A solid inside the drawn trunk, under the Pine's dark's 80 m lid.
        expect(pineTrunk.solidRadius).toBeLessThan(pineTrunk.footRadius);
        expect(pineTrunk.height).toBeLessThan(80);
    });

    it("draws the girth and the roots its file gives, round the solid", async () => {
        const bark = await readBarkTriangles(models[pineModel].path);
        //  The drawn trunk across at the wall's height, its outline's
        //  width over every bearing, within a twentieth of the file's girth.
        const across =
            pineScale *
            measureAcross(readSection(bark, trunk.girthHeight / pineScale));
        expect(across / trunk.girth).toBeCloseTo(1, 1);
        //  The longest root's tip at the ground, at the file's flare, within
        //  the step between the trunk's corners.
        const reach =
            pineScale *
            Math.max(
                ...bark
                    .flat()
                    .filter(([, y]) => y < 0.01)
                    .map(([x, , z]) => Math.hypot(x, z)),
            );
        expect(reach / (trunk.flare / 2)).toBeCloseTo(1, 1);
        expect(pineTrunk.footRadius).toBe(trunk.flare / 2);
        //  The baked solid stands inside the drawn trunk, within a tenth.
        expect(pineTrunk.solidRadius / (across / 2)).toBeGreaterThan(0.9);
        expect(pineTrunk.solidRadius).toBeLessThan(across / 2);
        //  On every bearing, from a standing player's chest to the eye of one
        //  on the wall's walk, 3.2 m over the plaza, the drawn bark stands
        //  within 6 cm inside the solid at most, so a shot past a furrow
        //  strikes no air a player can see. Higher, the trunk's taper leaves
        //  the straight solid, as every pine's does.
        for (let height = 1; height <= 5; height += 0.25) {
            const nearest = Math.min(
                ...readSection(bark, height / pineScale).map(([x, , z]) =>
                    Math.hypot(x, z),
                ),
            );
            expect(pineScale * nearest, `${height} m`).toBeGreaterThan(
                pineTrunk.solidRadius - 0.06,
            );
        }
        //  Past the trunk's own flare, a hand outside the solid, no bark
        //  stands from 0.6 m, the height a stump keeps under to hide no one
        //  (src/gathering/GatherTrees.tsx), so a shot over a root meets no
        //  wood the solid leaves out. Each triangle cut to the band from
        //  0.6 m to 3 m, under the limbs the bark holds too; a cut
        //  triangle reaches farthest out at a corner, within a centimetre
        //  of modelling.
        const over = bark
            .map((triangle) =>
                clipAt(
                    clipAt(triangle, 0.6 / pineScale, "over"),
                    3 / pineScale,
                    "under",
                ),
            )
            .flat()
            .map(([x, , z]) => pineScale * Math.hypot(x, z));
        expect(Math.max(...over)).toBeLessThan(
            pineTrunk.solidRadius + 0.3 + 0.01,
        );
        //  The roots spread to twice the solid's radius at the ground: the
        //  hero pine's flare reached one and a half and read as a pole's.
        expect(reach).toBeGreaterThanOrEqual(2 * pineTrunk.solidRadius);
    });

    it("seats the tree at the trunk on the lowest ground under its foot", () => {
        //  A slope of 1 in 5 along x: the downhill edge of the flare.
        const seat = readPineSeat((x) => x * 0.2);
        expect(seat.position[0]).toBe(rulesTrunk.x);
        expect(seat.position[2]).toBe(rulesTrunk.z);
        expect(seat.scale).toBe(pineScale);
        expect(seat.position[1]).toBeCloseTo(
            (rulesTrunk.x - rulesTrunk.footRadius) * 0.2 - 0.05,
            5,
        );
    });

    it("leaves a body room round the bell's post and the Pine's chest", () => {
        const post = {
            x: gameValley.pine.x,
            z: gameValley.pine.z + pinePost.fromTrunk,
        };
        const chest = stashChestPositions.pine;
        //  A body pressing either stands between it and the flare.
        for (const [spot, reach] of [
            [post, pinePost.reach],
            [chest, stashReach],
        ] as const)
            expect(
                measureLength(spot.x - pineTrunk.x, spot.z - pineTrunk.z) -
                    pineTrunk.footRadius,
            ).toBeGreaterThan(Math.min(reach, 2 * body));
    });

    it("keeps the bell's post and the Pine's chest out of the Warden's body where it strikes the tree", () => {
        //  The Warden stands its footing off the trunk, its capsule round it.
        const body =
            pineTrunk.solidRadius + pineBossTree.footing + wardenBodyRadius;
        for (const spot of [
            { x: gameValley.pine.x, z: gameValley.pine.z + pinePost.fromTrunk },
            stashChestPositions.pine,
        ])
            expect(
                measureLength(
                    spot.x - gameValley.pine.x,
                    spot.z - gameValley.pine.z,
                ),
            ).toBeGreaterThan(body + 0.5);
    });

    it("stands clear of every gun stage's lanes", () => {
        for (const [name, stage] of Object.entries(stages))
            for (const standIn of stage.standIns) {
                const at = placeStandIn(stage, standIn);
                expect(
                    readClearance(stage.at, at),
                    `${name}'s stand-in ${standIn.ahead} m ahead, ${standIn.right} m right`,
                ).toBeGreaterThan(pineTrunk.footRadius + body);
            }
    });
});

describe("the Pine's clearing", () => {
    const clearing = readPineClearing(designMapValley);
    const isOpen = (x: number, z: number) => isInPineClearing(x, z, clearing);

    it("leaves the plaza open and the stand whole past its thinning", () => {
        for (let bearing = 0; bearing < 360; bearing += 15) {
            const radians = (bearing * Math.PI) / 180;
            const at = (metres: number) =>
                [
                    Math.cos(radians) * metres,
                    Math.sin(radians) * metres,
                ] as const;
            expect(isOpen(...at(59))).toBe(true);
            expect(isOpen(...at(71))).toBe(false);
        }
    });

    it("thins the stand back over the ring past the plaza", () => {
        const shareOpen = (from: number, to: number) => {
            let open = 0;
            let count = 0;
            for (let x = -to; x <= to; x += 0.37)
                for (let z = -to; z <= 0; z += 0.37) {
                    const away = Math.hypot(x, z);
                    if (away < from || away >= to) continue;
                    count++;
                    if (isOpen(x, z)) open++;
                }
            return open / count;
        };
        expect(shareOpen(60, 63)).toBeGreaterThan(0.8);
        expect(shareOpen(67, 70)).toBeLessThan(0.2);
    });

    it("opens the one tree that hid the Pine from the spawn, and no other", () => {
        expect(isOpen(11.5, 88.9)).toBe(true);
        expect(isOpen(11.5, 90.5)).toBe(false);
        expect(isOpen(0.9, 70.4)).toBe(false);
        expect(readPineClearing(forestEdgeValley).opened).toEqual([]);
    });

    it("is the landmarks' cut on the map the rules read", () => {
        //  The tests read the forest edge's valley.
        expect(pineClearing.x).toBe(forestEdgeValley.pine.x);
        const { x, z } = forestEdgeValley.pine;
        expect(isInLandmarkCut(x + 30, z)).toBe(true);
        expect(isInLandmarkCut(x, z - 59)).toBe(true);
        expect(isInLandmarkCut(x + 80, z)).toBe(false);
    });
});
