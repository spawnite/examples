// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import {
    ControlledTrait,
    createQuery,
    HealthTrait,
    teleport,
    TransformTrait,
    type Entity,
} from "@spawnite/engine/core";
import { dawnSeconds } from "../../src/night/clock";
import { carriedLantern } from "../../src/night/light";
import { SiegeShadeTrait } from "../../src/night/siege";
import { readGroundHeight } from "../../src/night/ground";
import { gameValley } from "../../src/lantern/valley";
import { topLightRadius } from "../../src/lantern/lantern";
import { readRoadBearing } from "../../src/pine/event";
import { pineSpawnBand } from "../../src/pine/rules";
import { joinPlayers, requireSiege, ring, runStep } from "./pineScene";
import { openNight, type NightScene } from "../night/scene";

//  The Pine's wave beside the lamps players carry: the spawn band
//  is 10 m deep, so two lamps on each of a road's five rays light every
//  point, and its creatures come out at the point farthest from every
//  player.

vi.setConfig({ testTimeout: 300_000 });

const creatures = createQuery(SiegeShadeTrait, HealthTrait, TransformTrait);
const characters = createQuery(ControlledTrait, TransformTrait);
const readCreatures = (night: NightScene, siege: Entity) =>
    night.world
        .query(creatures)
        .filter((creature) => creature.get(SiegeShadeTrait)?.siege === siege);

const enoughCreatures = 16;
// The 13-defender wave takes about 42 seconds to release this many.
const watchSeconds = 60;

/** Watches the first births until enough creatures stand or the watch ends. */
function watchWave(night: NightScene, siege: Entity) {
    const seen = new Set<Entity>();
    let most = 0;
    let nearest = Infinity;
    const cameOut: [number, number][] = [];
    for (
        let tick = 0;
        tick < watchSeconds * 20 && most < enoughCreatures;
        tick++
    ) {
        night.step(1 / 20);
        const out = readCreatures(night, siege);
        most = Math.max(most, out.length);
        for (const creature of out) {
            if (seen.has(creature)) continue;
            seen.add(creature);
            const at = creature.get(TransformTrait)?.position;
            if (!at) continue;
            cameOut.push([at.x, at.z]);
            for (const character of night.world.query(characters)) {
                const feet = character.get(TransformTrait)?.position;
                if (feet)
                    nearest = Math.min(
                        nearest,
                        Math.hypot(feet.x - at.x, feet.z - at.z),
                    );
            }
        }
    }
    return { most, nearest, cameOut };
}

/** Spots `metres` from the Pine down every ray each road's spawns try. */
function readRaySpots(roads: number, metres: readonly number[]) {
    const spots: [number, number][] = [];
    for (let lane = 0; lane < roads; lane++)
        for (const turn of [0, 0.5, -0.5, 1, -1])
            for (const out of metres) {
                const angle = readRoadBearing(lane) + turn;
                spots.push([
                    gameValley.pine.x + Math.cos(angle) * out,
                    gameValley.pine.z + Math.sin(angle) * out,
                ]);
            }
    return spots;
}

/** Metres a lamp reaches that lights every point of the band, and the
 *  dark past it, from anywhere in the plaza. */
const crowdReach = 4 * pineSpawnBand.to;

/** The Pine at night, each player's lamp reaching `radius` metres: the
 *  game's own, or one wide enough that the crowd in the plaza lights every
 *  ray with nobody standing on one. */
const openPine = ({
    lanterns = [],
    radius = carriedLantern.radius,
}: { lanterns?: readonly [number, number][]; radius?: number } = {}) =>
    openNight({
        second: dawnSeconds + 60,
        lanterns,
        level: 11,
        pine: true,
        map: "forest-edge",
        carried: { ...carriedLantern, radius },
    });

describe("the Pine's wave beside players' lights", () => {
    it("players standing with lamps lit down every ray", async () => {
        const night = await openPine();
        //  Thirteen in the plaza, so the wave comes down 4 roads, and 40
        //  standing on the rays before it opens.
        const crowd = joinPlayers(
            night,
            Array.from({ length: 53 }, (_, index) => `pine-${index}`),
        );
        const { from } = pineSpawnBand;
        const spots = readRaySpots(4, [from + 2, from + 8]);
        runStep(night, (step) => {
            for (const [index, [x, z]] of spots.entries())
                teleport(step, crowd[13 + index].character, {
                    position: { x, y: readGroundHeight(night.world, x, z), z },
                    keepVelocity: false,
                });
        });
        ring(night, crowd[0]);
        const { most, nearest } = watchWave(night, requireSiege(night));
        console.log(
            `lamps: ${spots.length}, most alive ${most}, nearest ${nearest}`,
        );
        expect(most).toBeGreaterThanOrEqual(enoughCreatures);
    });

    //  A lantern's light and ward still refuse its points, so the land
    //  rules stay the only way a home's light meets a road.
    it("keeps a lantern's light a refusal under lamplight down every ray", async () => {
        const { from, to } = pineSpawnBand;
        const angle = readRoadBearing(0);
        const middle = (from + to) / 2;
        const lantern: [number, number] = [
            gameValley.pine.x + Math.cos(angle) * middle,
            gameValley.pine.z + Math.sin(angle) * middle,
        ];
        const night = await openPine({
            lanterns: [lantern],
            radius: crowdReach,
        });
        const crowd = joinPlayers(
            night,
            Array.from({ length: 40 }, (_, index) => `pine-${index}`),
        );
        ring(night, crowd[0]);
        const { most, cameOut } = watchWave(night, requireSiege(night));
        expect(most).toBeGreaterThanOrEqual(enoughCreatures);
        for (const [x, z] of cameOut)
            expect(Math.hypot(x - lantern[0], z - lantern[1])).toBeGreaterThan(
                topLightRadius + 2,
            );
    });

    //  The distance to the players keeps a creature off the one standing
    //  on a ray.
    it("comes out farthest from every player, one standing on a ray among them", async () => {
        const night = await openPine({ radius: crowdReach });
        const crowd = joinPlayers(
            night,
            Array.from({ length: 40 }, (_, index) => `pine-${index}`),
        );
        const { from } = pineSpawnBand;
        //  On the first ray's first point, which ties for the least lit,
        //  before the wave opens.
        const [[x, z]] = readRaySpots(1, [from]);
        const { character } = crowd[39];
        runStep(night, (step) => {
            teleport(step, character, {
                position: { x, y: readGroundHeight(night.world, x, z), z },
                keepVelocity: false,
            });
        });
        ring(night, crowd[0]);
        const { most, nearest } = watchWave(night, requireSiege(night));
        expect(most).toBeGreaterThanOrEqual(enoughCreatures);
        expect(nearest).toBeGreaterThan(10);
    });
});
