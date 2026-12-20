// @vitest-environment node
import { describe, expect, it } from "vitest";
import { Color, Vector3 } from "three";
import {
    addTrait,
    createQuery,
    DownedTrait,
    GameplayLightEdge,
    HealthTrait,
    readGameplayLight,
    Relevance,
    RelevanceTrait,
    requireAuthority,
    TransformTrait,
} from "@spawnite/engine/core";
import { addPlayer, spawnBareCharacter } from "@spawnite/engine/testing";
import { cycleSeconds, duskSeconds, nightSeconds } from "../../src/night/clock";
import { LanternTrait, readLightRadius } from "../../src/lantern/lantern";
import { carriedLantern } from "../../src/night/light";
import { night as nightPlugin, NightTrait } from "../../src/night/night.plugin";
import { openNight } from "./scene";

const duskStart = cycleSeconds - nightSeconds - duskSeconds;
const lanterns = createQuery(LanternTrait, TransformTrait);
const nights = createQuery(NightTrait);

//  Steps the whole 150 s pour: 25 s at a load of 40 (2026-11-19).
it(
    "holds each burning lantern's claim and the day still held round the Pine as gameplay lights on the room, the day's shrinking with the pour",
    { timeout: 90_000 },
    async () => {
        const night = await openNight({ second: duskStart });
        night.step(1);
        const lantern = night.world.query(lanterns)[0];
        const day = night.world.query(nights)[0];
        expect(readGameplayLight(lantern)?.radius).toBe(readLightRadius(1));
        const early = readGameplayLight(day)?.radius ?? 0;
        expect(early).toBeGreaterThan(0);
        //  The day lays no light of its own: it lights the ground for the rules.
        expect(readGameplayLight(day)?.intensity).toBe(0);

        night.step(duskSeconds / 2);
        expect(readGameplayLight(day)?.radius ?? 0).toBeLessThan(early);
        //  To a second past the nightfall, not 75 s into the night.
        night.step(duskSeconds / 2);
        //  Night: the day is gone, its light kept with a radius of 0.
        expect(readGameplayLight(day)?.radius).toBe(0);
        expect(readGameplayLight(lantern)?.radius).toBe(readLightRadius(1));
    },
);

it("lays a ring in a home's light for each spark its group spent, one from 4 to 6 and two at 7, and none below 4", async () => {
    for (const [level, rings] of [
        [1, 0],
        [4, 1],
        //  A level-6 home, saved when a spark rose every level from 4,
        //  lays one ring: the sparks at 4, 7, 10 and 12 are the ones spent.
        [6, 1],
        [7, 2],
    ] as const) {
        const night = await openNight({ second: duskStart, level });
        night.step(1);
        const lantern = night.world.query(lanterns)[0];
        expect(readGameplayLight(lantern)?.rings).toBe(rings);
    }
}, 60_000);

it("keeps the night's entity on every page of a room that culls by interest, whatever the distance from the Pine", async () => {
    const night = await openNight({ second: duskStart });
    const [entity] = night.world.query(nights);
    expect(entity.get(RelevanceTrait)?.relevance).toBe(Relevance.Always);
});

describe("the pools the lights lay", () => {
    //  The light mask stops each colour channel of a pool at 1, so what a
    //  pool lays at a share of its centre's light is its colour times its
    //  intensity times the share, each channel stopped there.
    function readPoolLuminance(
        light: ReturnType<typeof readGameplayLight>,
        share: number,
    ) {
        const color = new Color().setHex(light?.color ?? 0);
        const lay = (channel: number) =>
            Math.min(channel * (light?.intensity ?? 0) * share, 1);
        return (
            0.2126 * lay(color.r) +
            0.7152 * lay(color.g) +
            0.0722 * lay(color.b)
        );
    }

    it("lays a lantern's pool as a warm island: the mask's full amber at the post, a skirt of about half of it at the rule's line", async () => {
        const night = await openNight({ second: duskStart + duskSeconds });
        night.step(1);
        const light = readGameplayLight(night.world.query(lanterns)[0]);
        expect(light?.radius).toBe(readLightRadius(1));
        const centre = readPoolLuminance(light, 1);
        const rim = readPoolLuminance(light, light?.rimShare ?? 0);
        expect(centre).toBeGreaterThan(0.95);
        expect(rim / centre).toBeGreaterThan(0.35);
        expect(rim / centre).toBeLessThan(0.65);
    }, 30_000);

    it("lays a carried lamp's pool hot round its foot and falling to none at its 3 m line, so its edge draws no ring", async () => {
        const night = await openNight({
            second: duskStart + duskSeconds,
            lanterns: [],
            carried: carriedLantern,
        });
        const character = spawnBareCharacter(night.world, {
            position: new Vector3(40, 0, 0),
            facing: 0,
            health: HealthTrait.schema,
        });
        addPlayer(night.world, {
            name: "ada",
            account: "ada",
            controlled: character,
        });
        night.step(0.1);
        const light = readGameplayLight(character);
        expect(light?.radius).toBe(carriedLantern.radius);
        //  0.75 of the mask's full light at its centre, as the follow
        //  camera's checkpoint set it.
        const centre = readPoolLuminance(light, 1);
        expect(centre).toBeCloseTo(0.75, 1);
        expect(light?.rimShare).toBe(0);
        expect(readPoolLuminance(light, light?.rimShare ?? 1)).toBe(0);
    }, 30_000);

    it("fades a carried lamp's lit ground over metres centred on its 3 m line, so the mask draws no hard disc round the carrier", async () => {
        const night = await openNight({
            second: duskStart + duskSeconds,
            lanterns: [],
            carried: carriedLantern,
        });
        const character = spawnBareCharacter(night.world, {
            position: new Vector3(40, 0, 0),
            facing: 0,
            health: HealthTrait.schema,
        });
        addPlayer(night.world, {
            name: "ada",
            account: "ada",
            controlled: character,
        });
        night.step(0.1);
        const light = readGameplayLight(character);
        //  3 m wide, a look value for the play check: from 1.5 m round the
        //  carrier to 4.5 m, about the valley mask's 2.4 m texel and more.
        expect(light).toMatchObject({
            radius: 3,
            edge: GameplayLightEdge.Soft,
            edgeWidth: 3,
        });
    }, 30_000);
});

describe("the carried lamp", () => {
    it("has no order that puts it out", () => {
        expect(Object.keys(nightPlugin.commands)).not.toContain("toggleLamp");
    });

    it.each([
        ["noon", cycleSeconds / 2],
        ["the dusk", duskStart],
        ["midnight", cycleSeconds - nightSeconds / 2],
    ])(
        "keeps every character's carried 3 m at %s, through a knockout",
        async (_, second) => {
            const night = await openNight({
                second,
                lanterns: [],
                carried: carriedLantern,
            });
            const character = spawnBareCharacter(night.world, {
                position: new Vector3(40, 0, 0),
                facing: 0,
                health: HealthTrait.schema,
            });
            addPlayer(night.world, {
                name: "ada",
                account: "ada",
                controlled: character,
            });
            night.step(0.1);
            expect(readGameplayLight(character)?.radius).toBe(
                carriedLantern.radius,
            );
            addTrait(requireAuthority(night.world), character, DownedTrait);
            night.step(1);
            expect(readGameplayLight(character)?.radius).toBe(
                carriedLantern.radius,
            );
        },
        30_000,
    );
});
