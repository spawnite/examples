// @vitest-environment node
import { describe, expect, it } from "vitest";
import { Vector3 } from "three";
import {
    ChaseTrait,
    createQuery,
    HealthTrait,
    requireAuthority,
    spawn,
    TransformTrait,
    readGameplayLight,
    type World,
} from "@spawnite/engine/core";
import { addPlayer, spawnBareCharacter } from "@spawnite/engine/testing";
import {
    cycleSeconds,
    dawnSeconds,
    duskSeconds,
    nightSeconds,
    readCycleClock,
} from "../../src/night/clock";
import {
    lineRadius,
    pine,
    readDayRadius,
    readLightDistance,
} from "../../src/night/dark";
import { LanternTrait, readLightRadius } from "../../src/lantern/lantern";
import { carriedLantern } from "../../src/night/light";
import { ShadeKind, ShadeTrait } from "../../src/night/shades";
import { ashenSpeeds } from "../../src/night/table";
import { openNight } from "./scene";

const duskStart = cycleSeconds - nightSeconds - duskSeconds;
const nightStart = cycleSeconds - nightSeconds;
/** A player beside the fixture lantern, whom its watchers stand for. */
const keeper = [2, 0] as const;
const shades = createQuery(ShadeTrait, TransformTrait);
const lanternQuery = createQuery(LanternTrait, TransformTrait);

/** The watchers in `world`. */
const queryWatchers = (world: World) =>
    world
        .query(shades)
        .filter((entity) => entity.get(ShadeTrait)?.kind === ShadeKind.Watcher);

describe("the pour", () => {
    it("holds the day to the line, pours the dark in over the dusk, and withdraws it over the dawn", () => {
        expect(readDayRadius(readCycleClock(dawnSeconds + 10))).toBe(
            lineRadius,
        );
        expect(readDayRadius(readCycleClock(duskStart))).toBe(lineRadius);
        expect(
            readDayRadius(readCycleClock(duskStart + duskSeconds / 2)),
        ).toBeCloseTo(lineRadius / 2);
        expect(readDayRadius(readCycleClock(nightStart))).toBe(0);
        expect(readDayRadius(readCycleClock(dawnSeconds / 2))).toBeCloseTo(
            lineRadius / 2,
        );
    });

    it("leaves the Deep past the line dark at noon, and every lantern's circle lit all night", () => {
        const noon = {
            lights: [],
            lamps: [],
            darks: [],
            dayRadius: lineRadius,
        };
        expect(
            readLightDistance(noon, pine.x + lineRadius + 1, pine.z),
        ).toBeLessThan(0);
        expect(
            readLightDistance(noon, pine.x + lineRadius - 1, pine.z),
        ).toBeGreaterThan(0);
        const night = {
            lights: [{ x: 50, z: 0, radius: 8 }],
            lamps: [],
            darks: [],
            dayRadius: 0,
        };
        expect(readLightDistance(night, 57, 0)).toBeCloseTo(1);
        expect(readLightDistance(night, 59, 0)).toBeCloseTo(-1);
        expect(readLightDistance(night, 0, 0)).toBeLessThan(0);
    });
});

describe("a lit lantern at night", () => {
    it("gathers no watcher at its rim, from the dusk's dark to the night's middle", async () => {
        const night = await openNight({ keeper, second: nightStart - 20 });
        let seen = 0;
        for (let step = 0; step < 40; step++) {
            night.step(1);
            seen = Math.max(seen, queryWatchers(night.world).length);
        }
        expect(seen).toBe(0);
    }, 30_000);
});

describe("a shade's pace", () => {
    it("walks at one speed in a lantern's light and in the dark", async () => {
        const night = await openNight({
            second: nightStart + 10,
            lanterns: [
                [0, 0],
                [40, 0],
            ],
        });
        night.step(1 / 60);
        const far = night.world
            .query(lanternQuery)
            .find((entity) => entity.get(TransformTrait)!.position.x > 20)!;
        //  A shade called to the far lantern, starting inside the near
        //  one's light, clear of its post.
        const shade = spawn(requireAuthority(night.world), {
            position: [-4, 0, 4],
            traits: [
                ShadeTrait({ kind: ShadeKind.Shade, lantern: far }),
                ChaseTrait({
                    speed: ashenSpeeds.common,
                    reach: 1,
                    target: far,
                }),
            ],
        });
        const readX = () => shade.get(TransformTrait)!.position.x;
        night.step(0.1);
        let from = readX();
        night.step(1);
        const inLight = readX() - from;
        //  Past the near light's rim, short of the far one's.
        const dark = readLightRadius(1);
        for (let tries = 0; tries < 100 && readX() < dark; tries++)
            night.step(0.1);
        expect(readX()).toBeGreaterThanOrEqual(dark);
        from = readX();
        night.step(1);
        const inDark = readX() - from;
        expect(inLight).toBeCloseTo(ashenSpeeds.common, 1);
        expect(inDark).toBeCloseTo(ashenSpeeds.common, 1);
    });
});

describe("a carried lamp", () => {
    /** A night at its start with a carrier in the dark at x 30, and a
     *  claim's lantern at the origin. */
    async function openCarrier() {
        const night = await openNight({
            second: nightStart + 10,
            lanterns: [
                [0, 0],
                [80, 0],
            ],
            carried: carriedLantern,
        });
        night.step(1 / 60);
        const character = spawnBareCharacter(night.world, {
            position: new Vector3(30, 0, 4),
            facing: 0,
            health: HealthTrait.schema,
        });
        addPlayer(night.world, {
            name: "ada",
            account: "ada",
            controlled: character,
        });
        return { night, character };
    }

    it("glows 3 m round its carrier", async () => {
        const { night, character } = await openCarrier();
        night.step(0.1);
        expect(readGameplayLight(character)?.radius).toBe(3);
    });
});
