// @vitest-environment node
import { describe, expect, it } from "vitest";
import { Euler, Matrix4, Vector3 } from "three";
import type { InstancePlacement } from "@spawnite/engine";
import { createGroundSurface } from "@spawnite/engine/core";
import { heightfieldMapSchema } from "@spawnite/schema";
import valleyMap from "../../src/maps/valley.json";
import models from "../../src/models.json";
import { interestRadius } from "../../src/room";
import { playLens } from "../../src/scenes/forestEdgeCamera";
import { downedDistanceShare } from "../../src/camera/playLens";
import { keeperSpeeds } from "../../src/movement/speeds";
import { valleySpawn } from "../../src/lantern/valley";
import {
    layYards,
    listYardMounts,
    type YardMount,
} from "../../src/landmarks/LandmarkYards";
import { layCamps, layWorkings } from "../../src/landmarks/BurntCampYards";
import {
    landmarkSites,
    listCampYards,
    listSitesOfKind,
    SiteKind,
    sulfurWorkings,
} from "../../src/landmarks/sites";
import {
    pieceReach,
    readYardReach,
    yardLevels,
    yardReaches,
    type YardModelId,
} from "../../src/landmarks/yardReach";

//  Each yard file draws to its reach and no farther, so a camp 700 m off
//  costs the camera pass nothing for its lean-to. A site's markers stay
//  drawn at any distance, and nothing that can hide a
//  character stops drawing where another player can be seen.

/** Metres a crouching character stands, the engine's crouch height. */
const crouchHeight = 0.8;

const surface = createGroundSurface(heightfieldMapSchema.parse(valleyMap));
const readHeight = (x: number, z: number) => surface.readHeightAt({ x, z });

/** Metres the tallest point of any copy stands over the valley's ground
 *  right under it: its hull's points turned and seated as a copy stands,
 *  so a copy tilted on a slope reads what its downhill side reaches. */
function measureReachOverGround(
    model: string,
    copies: readonly InstancePlacement[],
) {
    const hull = (models as Record<string, { hullPoints?: number[] }>)[model]
        .hullPoints;
    if (!hull) throw new Error(`${model} has no hull`);
    let tallest = 0;
    for (const copy of copies) {
        const turn = new Matrix4()
            .makeRotationY(copy.yawRadians ?? 0)
            .multiply(
                new Matrix4().makeRotationFromEuler(
                    new Euler(
                        ...((copy.rotation as [number, number, number]) ?? [
                            0, 0, 0,
                        ]),
                    ),
                ),
            );
        const scale =
            typeof copy.scale === "number"
                ? [copy.scale, copy.scale, copy.scale]
                : (copy.scale ?? [1, 1, 1]);
        const points: Vector3[] = [];
        for (let index = 0; index + 2 < hull.length; index += 3)
            points.push(
                new Vector3(
                    hull[index] * scale[0],
                    hull[index + 1] * scale[1],
                    hull[index + 2] * scale[2],
                ).applyMatrix4(turn),
            );
        const foot = Math.min(...points.map((point) => point.y));
        for (const point of points) {
            const x = copy.position[0] + point.x;
            const z = copy.position[2] + point.z;
            tallest = Math.max(
                tallest,
                copy.position[1] + point.y - foot - readHeight(x, z),
            );
        }
    }
    return tallest;
}

describe("the yards' reach on the valley", () => {
    const camps = listCampYards(landmarkSites);
    const watchposts = layYards(
        listSitesOfKind(landmarkSites, SiteKind.WatchFort),
        readHeight,
    );
    const drawn = new Map<YardModelId, readonly InstancePlacement[]>([
        ...listYardMounts({
            camps: layCamps(camps, readHeight),
            watchposts,
            workings: layWorkings(sulfurWorkings, readHeight),
        }).map((mount) => [mount.model, mount.instances] as const),
        ["watchpost", watchposts.towers],
        ["watchpost-gate", watchposts.gates],
        ["stump-cut", watchposts.stumps],
    ]);
    const mounted: YardModelId[] = [...drawn.keys(), "road-post"];

    it("names a reach for every file a yard draws", () => {
        for (const model of mounted)
            expect(Object.keys(yardReaches)).toContain(model);
    });

    it("takes only a file the reach table names, so a wrong id fails the typecheck", () => {
        const misspelt = "watchpost-crates";
        // @ts-expect-error: no yard file is named watchpost-crates.
        expect(() => readYardReach(misspelt)).toThrow(/no reach/);
        const mount: YardMount = {
            // @ts-expect-error: a yard mount names a file of the table.
            model: misspelt,
            instances: [],
            isSolid: false,
        };
        expect(mount.model).toBe(misspelt);
    });

    it("keeps the tower, its palisade ring and the road post drawn at any distance", () => {
        for (const model of [
            "watchpost",
            "watchpost-palisade",
            "watchpost-gate",
            "road-post",
        ] as const)
            expect(readYardReach(model)).toBeUndefined();
    });

    it("draws every piece that can hide a crouching character far past where a character can be seen", () => {
        //  A page holds another player's character only inside the room's
        //  interest radius, the long gun's range too, so a piece that can
        //  hide one draws whole there and culls only far past it.
        expect(pieceReach).toBeGreaterThan(interestRadius * 5);
        for (const [model, copies] of drawn) {
            if (measureReachOverGround(model, copies) < crouchHeight) continue;
            const reach = readYardReach(model);
            if (reach !== undefined) expect(reach).toBe(pieceReach);
        }
        expect(readYardReach("stump-cut")).toBe(pieceReach);
    });

    it("draws every far level only past where a character can be seen, so a level never changes what hides one", () => {
        //  The room keeps a character a page already holds to 1.4 times
        //  its interest radius, measured to the character's bounds (the
        //  engine's relevance grid). A copy keeps its far level on the way
        //  in to a tenth inside the level's distance (the engine's kernel
        //  hysteresis), measured from the camera to its placement, and
        //  fades out over the engine's default quarter second, which a
        //  sprint crosses. The camera stands at most the knocked-out
        //  lens's distance behind the page's character. A copy reaches
        //  from its placement at most its bounds' farthest corner, scaled
        //  by its largest scale, however it is turned or laid down.
        const keptTo = interestRadius * 1.4;
        const characterBounds = 1;
        const held = 1 - 0.1;
        const fadeSeconds = 0.25;
        const longestLens = playLens.distance * downedDistanceShare;
        for (const [model, levels] of Object.entries(yardLevels))
            for (const level of levels ?? []) {
                const corner = Math.max(
                    ...[model, level.model].flatMap((id) => {
                        const { min, max } = (
                            models as Record<
                                string,
                                { bounds: { min: number[]; max: number[] } }
                            >
                        )[id].bounds;
                        return [0, 1, 2, 3, 4, 5, 6, 7].map((bits) =>
                            Math.hypot(
                                ...[0, 1, 2].map((axis) =>
                                    bits & (1 << axis) ? max[axis] : min[axis],
                                ),
                            ),
                        );
                    }),
                );
                const copies = drawn.get(model as YardModelId) ?? [];
                expect(copies.length).toBeGreaterThan(0);
                const scale = Math.max(
                    ...copies.flatMap((copy) =>
                        typeof copy.scale === "number"
                            ? [copy.scale]
                            : (copy.scale ?? [1]),
                    ),
                );
                const extent = corner * scale;
                const nearest =
                    level.distance * held -
                    longestLens -
                    extent -
                    keeperSpeeds.sprint * fadeSeconds;
                expect(nearest).toBeGreaterThan(keptTo + characterBounds);
            }
    });

    it("stands every site past the pieces' reach from the spawn, where the census reads the row", () => {
        const [spawnX, , spawnZ] = valleySpawn.position;
        const spawn = { x: spawnX, z: spawnZ };
        const nearest = Math.min(
            ...landmarkSites.map((site) =>
                Math.hypot(site.middle.x - spawn.x, site.middle.z - spawn.z),
            ),
        );
        //  A copy that drew holds a tenth past its reach on the way out.
        expect(nearest).toBeGreaterThan(pieceReach * 1.1 + 30);
    });
});
