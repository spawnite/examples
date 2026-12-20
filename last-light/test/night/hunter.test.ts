// @vitest-environment node
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { Vector3 } from "three";
import {
    createGameWorld,
    loadMap,
    requireHeightfieldMap,
} from "@spawnite/engine";
import {
    createGroundSurface,
    destroy,
    HealthTrait,
    measureLength,
    requireAuthority,
    spawn,
    TransformTrait,
    type BotPoint,
    type CharacterBotTurn,
    type Entity,
} from "@spawnite/engine/core";
import { addPlayer, spawnBareCharacter } from "@spawnite/engine/testing";
import {
    Band,
    bandStarts,
    readBand,
    type DeepBand,
} from "../../src/gathering/bands";
import {
    lineRadius,
    mapHalfSize,
    pinePosition,
} from "../../src/lantern/claims";
import { gameMap } from "../../src/lantern/valley";
import { game } from "../../src/game";
import { refillClearance } from "../../src/deep/population";
import {
    countPartyApart,
    isHunter,
    readFollowTarget,
    readHunterShare,
    readHuntDestination,
    readPartySize,
} from "../../src/night/hunter";
import { ShadeKind, ShadeTrait } from "../../src/night/shades";
import { SiegeShadeTrait } from "../../src/night/siege";
import { readGroundHeight } from "../../src/night/ground";
import { openDeepNight } from "../deep/nightScene";
import { openNight, type NightScene } from "./scene";

//  The bench's hunter, which walks the Deep from camp to camp: after the
//  nearest Deep shade it sees, and with none in sight to a point in bands
//  1 to 3 past the refill's clearance.

/** A hunter bot's character at `x`, `z` and its turn, `moveSeconds` a
 *  move. */
function joinHunter(
    night: NightScene,
    { x, z, number = 1 }: { x: number; z: number; number?: number },
) {
    const character = spawnBareCharacter(night.world, {
        position: new Vector3(x, 0, z),
        facing: 0,
        health: HealthTrait.schema,
    });
    const player = addPlayer(night.world, {
        name: `Bot ${number}`,
        account: `bot-${number}`,
        controlled: character,
    });
    const turn: CharacterBotTurn = {
        world: night.world,
        player,
        controlled: [character],
        character,
        input: { set: () => undefined },
        send: () => undefined,
        moveSeconds: 1,
    };
    return { character, turn, number };
}

/** A shade of `kind` standing at `x`, `z`, of the siege where `isSiege`. */
function standShade(
    night: NightScene,
    { x, z, kind = ShadeKind.Shade, isSiege = false }: ShadePlace,
) {
    return spawn(requireAuthority(night.world), {
        position: [x, 0, z],
        traits: [
            ShadeTrait({ kind }),
            HealthTrait({ current: 30, maximum: 30 }),
            ...(isSiege ? [SiegeShadeTrait] : []),
        ],
    });
}

interface ShadePlace {
    x: number;
    z: number;
    kind?: ShadeKind;
    isSiege?: boolean;
}

/** Where `entity` stands, as a bot's point. */
function readPoint(entity: Entity): BotPoint {
    const at = entity.get(TransformTrait)?.position;
    if (!at) throw new Error("It has no place.");
    return [at.x, at.y, at.z];
}

/** Metres along the ground between two points. */
const measureApart = (a: BotPoint, b: BotPoint) =>
    measureLength(a[0] - b[0], a[2] - b[2]);

/** Whether `point` lies in bands 1 to 3 and inside the map. */
function isDeepPoint([x, , z]: BotPoint) {
    const band = readBand(x, z);
    return (
        band >= Band.First &&
        band <= Band.Third &&
        Math.abs(x) <= mapHalfSize &&
        Math.abs(z) <= mapHalfSize
    );
}

describe("the bench's hunter", () => {
    it("walks to the nearest Deep shade it sees, passing a watcher and a siege's creature", async () => {
        const night = await openNight({ second: 600, lanterns: [] });
        const hunter = joinHunter(night, { x: 0, z: 0 });
        standShade(night, { x: 10, z: 0, kind: ShadeKind.Watcher });
        standShade(night, { x: 0, z: 12, isSiege: true });
        const near = standShade(night, { x: -20, z: 0 });
        standShade(night, { x: 0, z: -40 });
        night.step(0.1);
        expect(readHuntDestination(hunter.turn, hunter.number)).toEqual(
            readPoint(near),
        );
    });

    //  A player crossing the dark walks on past the camps it wakes, so
    //  they stand full behind it.
    it("walks to its point past a shade it sees where it travels", async () => {
        const night = await openNight({ second: 600, lanterns: [] });
        const hunter = joinHunter(night, { x: 0, z: 0 });
        const near = standShade(night, { x: -20, z: 0 });
        night.step(0.1);
        const point = readHuntDestination(hunter.turn, hunter.number, {
            travel: true,
        });
        expect(point).toBeDefined();
        expect(point).not.toEqual(readPoint(near));
    });

    it("passes a shade another character stands nearer, so a room's hunters spread over the camps", async () => {
        const night = await openNight({ second: 600, lanterns: [] });
        const hunter = joinHunter(night, { x: 0, z: 0, number: 1 });
        joinHunter(night, { x: 25, z: 0, number: 2 });
        standShade(night, { x: 20, z: 0 });
        const free = standShade(night, { x: 0, z: -40 });
        night.step(0.1);
        expect(readHuntDestination(hunter.turn, hunter.number)).toEqual(
            readPoint(free),
        );
    });

    it("with no shade in sight, walks to a point in bands 1 to 3 past the refill's clearance", async () => {
        const night = await openNight({ second: 600, lanterns: [] });
        const hunter = joinHunter(night, { x: 0, z: 0 });
        night.step(0.1);
        const point = readHuntDestination(hunter.turn, hunter.number);
        if (!point) throw new Error("The hunter walks nowhere.");
        expect(isDeepPoint(point)).toBe(true);
        expect(
            measureApart(point, readPoint(hunter.character)),
        ).toBeGreaterThan(refillClearance);
        //  It keeps the point while it walks there.
        expect(readHuntDestination(hunter.turn, hunter.number)).toEqual(point);
    });

    it("draws its next point once it arrives, past the clearance from there", async () => {
        //  The forest edge, whose Deep the meadow's 100 m never reaches.
        const scene = await openDeepNight({
            second: 600,
            map: "forest-edge",
        });
        const { player, character } = scene.join("Bot 1", 0, 0);
        const turn: CharacterBotTurn = {
            world: scene.world,
            player,
            controlled: [character],
            character,
            input: { set: () => undefined },
            send: () => undefined,
            moveSeconds: 1,
        };
        const first = readHuntDestination(turn, 1);
        if (!first) throw new Error("The hunter walks nowhere.");
        scene.moveTo(character, first[0], first[2]);
        const next = readHuntDestination(turn, 1);
        if (!next) throw new Error("The hunter walks nowhere.");
        expect(isDeepPoint(next)).toBe(true);
        expect(measureApart(next, first)).toBeGreaterThan(refillClearance);
        //  On the ground there, which a walk to it needs.
        expect(next[1]).toBeCloseTo(
            readGroundHeight(scene.world, next[0], next[2]),
        );
    }, 120_000);

    //  A bot's world mounts no scene, so it holds no ground to read.
    it("in a world with no ground, walks to a point on the map's ground", async () => {
        const world = createGameWorld(game);
        onTestFinished(() => world.destroy());
        const character = spawnBareCharacter(world, {
            position: new Vector3(0, 6, 0),
            facing: 0,
            health: HealthTrait.schema,
        });
        const player = addPlayer(world, {
            name: "Bot 1",
            account: "bot-1",
            controlled: character,
        });
        const turn: CharacterBotTurn = {
            world,
            player,
            controlled: [character],
            character,
            input: { set: () => undefined },
            send: () => undefined,
            moveSeconds: 0.05,
        };
        const point = readHuntDestination(turn, 1);
        if (!point) throw new Error("The hunter walks nowhere.");
        expect(isDeepPoint(point)).toBe(true);
        const surface = createGroundSurface(
            requireHeightfieldMap(await loadMap(gameMap), gameMap),
        );
        expect(point[1]).toBeCloseTo(
            surface.readHeightAt({ x: point[0], z: point[2] }),
        );
    });

    it("gives up on a point it has not reached in 90 s", async () => {
        const night = await openNight({ second: 600, lanterns: [] });
        const hunter = joinHunter(night, { x: 0, z: 0 });
        night.step(0.1);
        const first = readHuntDestination(hunter.turn, hunter.number);
        for (let seconds = 1; seconds < 90; seconds++)
            expect(readHuntDestination(hunter.turn, hunter.number)).toEqual(
                first,
            );
        expect(readHuntDestination(hunter.turn, hunter.number)).not.toEqual(
            first,
        );
    });

    it("gives up on a shade it has not cleared in 30 s, and goes after the next", async () => {
        const night = await openNight({ second: 600, lanterns: [] });
        const hunter = joinHunter(night, { x: 0, z: 0 });
        const near = standShade(night, { x: 20, z: 0 });
        const next = standShade(night, { x: 0, z: 40 });
        night.step(0.1);
        for (let seconds = 0; seconds < 30; seconds++)
            expect(readHuntDestination(hunter.turn, hunter.number)).toEqual(
                readPoint(near),
            );
        expect(readHuntDestination(hunter.turn, hunter.number)).toEqual(
            readPoint(next),
        );
    });

    //  The worst case's Deep stands camps in every band, band 4's too, as
    //  players spread over the map do; a hunter's walk keeps to 1 to 3.
    it("keeps its points inside the band its walk is given, and a hunter's out of band 4", () => {
        //  A world with no scene, so no shade draws the walk, on the
        //  map's ground read from its file.
        const world = createGameWorld(game);
        onTestFinished(() => world.destroy());
        const corner = [-mapHalfSize, -mapHalfSize] as const;
        const toCorner = measureLength(
            corner[0] - pinePosition.x,
            corner[1] - pinePosition.z,
        );
        /** The point `depth` metres past the line, toward the map's
         *  farthest corner, where every band lies within a walk. */
        const toward = (depth: number) => {
            const out = lineRadius + depth;
            return {
                x:
                    pinePosition.x +
                    ((corner[0] - pinePosition.x) / toCorner) * out,
                z:
                    pinePosition.z +
                    ((corner[1] - pinePosition.z) / toCorner) * out,
            };
        };
        //  Each walks on from every point it reaches, its character
        //  standing there anew, so its draws cover the ground round it.
        const bandsWalked = (
            number: number,
            depth: number,
            band?: DeepBand,
        ) => {
            const stand = ({ x, z }: { x: number; z: number }) =>
                spawnBareCharacter(world, {
                    position: new Vector3(x, 0, z),
                    facing: 0,
                    health: HealthTrait.schema,
                });
            let character = stand(toward(depth));
            const player = addPlayer(world, {
                name: `Bot ${number}`,
                account: `bot-${number}`,
                controlled: character,
            });
            const bands = new Set<Band>();
            for (let hop = 0; hop < 30; hop++) {
                const point = readHuntDestination(
                    {
                        world,
                        player,
                        controlled: [character],
                        character,
                        input: { set: () => undefined },
                        send: () => undefined,
                        moveSeconds: 1,
                    },
                    number,
                    { band },
                );
                if (!point) throw new Error("The hunter walks nowhere.");
                bands.add(readBand(point[0], point[2]));
                character = stand({ x: point[0], z: point[2] });
            }
            return [...bands];
        };
        const intoFourth = bandStarts[Band.Fourth] + 30;
        expect(bandsWalked(1, intoFourth)).not.toContain(Band.Fourth);
        expect(bandsWalked(2, intoFourth, Band.Fourth)).toEqual([Band.Fourth]);
        expect(bandsWalked(3, 50, Band.First)).toEqual([Band.First]);
        expect(bandsWalked(4, 50, Band.Third)).toEqual([Band.Third]);
    });

    it("finds a band-4 point from a corner its band barely reaches, as the draws round the Pine found one before the grid near its feet", () => {
        const world = createGameWorld(game);
        onTestFinished(() => world.destroy());
        //  The forest edge's south-east corner: band 4 from 180 m past the
        //  line holds a sliver round it, none 90 m off.
        const character = spawnBareCharacter(world, {
            position: new Vector3(280, 0, -280),
            facing: 0,
            health: HealthTrait.schema,
        });
        expect(readBand(280, -280)).toBe(Band.Fourth);
        const player = addPlayer(world, {
            name: "Bot 9",
            account: "bot-9",
            controlled: character,
        });
        const point = readHuntDestination(
            {
                world,
                player,
                controlled: [character],
                character,
                input: { set: () => undefined },
                send: () => undefined,
                moveSeconds: 1,
            },
            9,
            { band: Band.Fourth },
        );
        if (!point) throw new Error("The hunter walks nowhere.");
        expect(readBand(point[0], point[2])).toBe(Band.Fourth);
    });

    it("finds a band-4 point where its band's ground within a walk is a sliver no draw and no grid point near its feet holds", () => {
        const world = createGameWorld(game);
        onTestFinished(() => world.destroy());
        //  Band 4's corner starts 200 m south of here, where a walk's reach
        //  ends: the ground both share is a sliver under a metre wide.
        const character = spawnBareCharacter(world, {
            position: new Vector3(285, 0, -63),
            facing: 0,
            health: HealthTrait.schema,
        });
        const player = addPlayer(world, {
            name: "Bot 3",
            account: "bot-3",
            controlled: character,
        });
        const point = readHuntDestination(
            {
                world,
                player,
                controlled: [character],
                character,
                input: { set: () => undefined },
                send: () => undefined,
                moveSeconds: 1,
            },
            3,
            { band: Band.Fourth },
        );
        if (!point) throw new Error("The hunter walks nowhere.");
        expect(readBand(point[0], point[2])).toBe(Band.Fourth);
    });

    it("never takes a point on the line itself, which lies in the woods", () => {
        //  Two walks whose draws land exactly on the line, 240 m from the
        //  forest edge's Pine: one in bands 1 to 3, one in band 1.
        const walks = [
            {
                number: 631835670,
                x: -17.207476084155985,
                z: -71.85645004102642,
            },
            {
                number: 1,
                x: -116.98505576929622,
                z: 154.6790123721065,
                band: Band.First,
            },
        ] as const;
        for (const walk of walks) {
            const world = createGameWorld(game);
            onTestFinished(() => world.destroy());
            const character = spawnBareCharacter(world, {
                position: new Vector3(walk.x, 0, walk.z),
                facing: 0,
                health: HealthTrait.schema,
            });
            const player = addPlayer(world, {
                name: `Bot ${walk.number}`,
                account: `bot-${walk.number}`,
                controlled: character,
            });
            const point = readHuntDestination(
                {
                    world,
                    player,
                    controlled: [character],
                    character,
                    input: { set: () => undefined },
                    send: () => undefined,
                    moveSeconds: 1,
                },
                walk.number,
                "band" in walk ? { band: walk.band } : {},
            );
            if (!point) throw new Error("The hunter walks nowhere.");
            expect(readBand(point[0], point[2])).not.toBe(Band.Woods);
        }
    });

    it("draws points of its own, apart from another hunter's", async () => {
        const night = await openNight({ second: 600, lanterns: [] });
        const first = joinHunter(night, { x: 0, z: 0, number: 1 });
        const second = joinHunter(night, { x: 0, z: 0, number: 2 });
        night.step(0.1);
        expect(readHuntDestination(first.turn, first.number)).not.toEqual(
            readHuntDestination(second.turn, second.number),
        );
    });
});

describe("the share of a bench room's bots that hunt", () => {
    afterEach(() => {
        vi.unstubAllEnvs();
    });

    it("reads BENCH_HUNTERS, none without it", () => {
        expect(readHunterShare()).toBe(0);
        vi.stubEnv("BENCH_HUNTERS", "0.25");
        expect(readHunterShare()).toBe(0.25);
        vi.stubEnv("BENCH_HUNTERS", "1");
        expect(readHunterShare()).toBe(1);
    });

    for (const text of ["0", "1.5", "-0.25", "a quarter", "", " "])
        it(`refuses the share ${JSON.stringify(text)}, naming the setting`, () => {
            vi.stubEnv("BENCH_HUNTERS", text);
            expect(() => readHunterShare()).toThrow(
                `BENCH_HUNTERS=${text} hunts no share of the bots`,
            );
        });

    it("refuses hunters in a room whose bots spread, since the spread walks each home instead", () => {
        vi.stubEnv("BENCH_HUNTERS", "1");
        vi.stubEnv("BOT_SPREAD", '{"map":"forest-edge"}');
        expect(() => readHunterShare()).toThrow("drop the room's spread");
    });

    it("hunts every fourth bot at a quarter, every third at a third, each at all, and none at none", () => {
        const numbers = [1, 2, 3, 4, 5, 6, 7, 8];
        const hunting = (share: number) =>
            numbers.filter((number) => isHunter(number, share));
        expect(hunting(0.25)).toEqual([4, 8]);
        expect(hunting(1 / 3)).toEqual([3, 6]);
        expect(hunting(1)).toEqual(numbers);
        expect(hunting(0)).toEqual([]);
    });
});

describe("a party of the bench's hunters", () => {
    afterEach(() => {
        vi.unstubAllEnvs();
    });

    /** Every bot hunting, in parties of three: bots 1 to 3, then 4 to 6. */
    function stubParties() {
        vi.stubEnv("BENCH_HUNTERS", "1");
        vi.stubEnv("BENCH_PARTY", "3");
    }

    it("walks its lead's own way, its members each to a place of their own a few metres off the lead's feet", async () => {
        stubParties();
        const night = await openNight({ second: 600, lanterns: [] });
        const lead = joinHunter(night, { x: 0, z: 0, number: 1 });
        const second = joinHunter(night, { x: 20, z: 0, number: 2 });
        const third = joinHunter(night, { x: -10, z: 15, number: 3 });
        night.step(0.1);
        const point = readHuntDestination(lead.turn, lead.number);
        if (!point) throw new Error("The lead walks nowhere.");
        expect(measureApart(point, readPoint(lead.character))).toBeGreaterThan(
            refillClearance,
        );
        const places = [second, third].map(({ turn, number }) => {
            const place = readHuntDestination(turn, number);
            if (!place) throw new Error("A member walks nowhere.");
            expect(
                measureApart(place, readPoint(lead.character)),
            ).toBeLessThanOrEqual(5);
            return place;
        });
        expect(measureApart(places[0], places[1])).toBeGreaterThan(1);
    });

    it("brings a member that lags far behind back to its lead", async () => {
        stubParties();
        const night = await openNight({ second: 600, lanterns: [] });
        const lead = joinHunter(night, { x: 0, z: 0, number: 1 });
        const lagging = joinHunter(night, { x: 150, z: 0, number: 3 });
        night.step(0.1);
        const place = readHuntDestination(lagging.turn, lagging.number);
        if (!place) throw new Error("The member walks nowhere.");
        expect(
            measureApart(place, readPoint(lead.character)),
        ).toBeLessThanOrEqual(5);
    });

    it("goes after a shade its own member stands nearer, every member with it", async () => {
        stubParties();
        const night = await openNight({ second: 600, lanterns: [] });
        const lead = joinHunter(night, { x: 0, z: 0, number: 1 });
        const member = joinHunter(night, { x: 18, z: 0, number: 2 });
        const shade = standShade(night, { x: 20, z: 0 });
        night.step(0.1);
        expect(readHuntDestination(lead.turn, lead.number)).toEqual(
            readPoint(shade),
        );
        //  Within reach of the lead's camp, a member goes after its shades.
        const camp = standShade(night, { x: 5, z: 5 });
        night.step(0.1);
        expect(readHuntDestination(member.turn, member.number)).toEqual(
            readPoint(camp),
        );
    });

    it("passes a shade another party stands nearer, as a hunter alone does", async () => {
        stubParties();
        const night = await openNight({ second: 600, lanterns: [] });
        const lead = joinHunter(night, { x: 0, z: 0, number: 1 });
        const member = joinHunter(night, { x: 2, z: 2, number: 2 });
        joinHunter(night, { x: 13, z: 0, number: 4 });
        standShade(night, { x: 10, z: 0 });
        const free = standShade(night, { x: 0, z: -40 });
        night.step(0.1);
        expect(readHuntDestination(lead.turn, lead.number)).toEqual(
            readPoint(free),
        );
        const place = readHuntDestination(member.turn, member.number);
        if (!place) throw new Error("The member walks nowhere.");
        expect(
            measureApart(place, readPoint(lead.character)),
        ).toBeLessThanOrEqual(5);
    });

    it("is led by its next member where its first has no character", async () => {
        stubParties();
        const night = await openNight({ second: 600, lanterns: [] });
        const lead = joinHunter(night, { x: 0, z: 0, number: 2 });
        const member = joinHunter(night, { x: 20, z: 0, number: 3 });
        night.step(0.1);
        const point = readHuntDestination(lead.turn, lead.number);
        if (!point) throw new Error("The lead walks nowhere.");
        expect(measureApart(point, readPoint(lead.character))).toBeGreaterThan(
            refillClearance,
        );
        const place = readHuntDestination(member.turn, member.number);
        if (!place) throw new Error("The member walks nowhere.");
        expect(
            measureApart(place, readPoint(lead.character)),
        ).toBeLessThanOrEqual(5);
    });

    it("parties the hunters in turn at a quarter: bots 4, 8 and 12 together, 16 leading the next", async () => {
        vi.stubEnv("BENCH_HUNTERS", "0.25");
        vi.stubEnv("BENCH_PARTY", "3");
        const night = await openNight({ second: 600, lanterns: [] });
        const lead = joinHunter(night, { x: 0, z: 0, number: 4 });
        const member = joinHunter(night, { x: 30, z: 0, number: 12 });
        const next = joinHunter(night, { x: -30, z: 0, number: 16 });
        night.step(0.1);
        const place = readHuntDestination(member.turn, member.number);
        if (!place) throw new Error("The member walks nowhere.");
        expect(
            measureApart(place, readPoint(lead.character)),
        ).toBeLessThanOrEqual(5);
        const point = readHuntDestination(next.turn, next.number);
        if (!point) throw new Error("The next party's lead walks nowhere.");
        expect(measureApart(point, readPoint(next.character))).toBeGreaterThan(
            refillClearance,
        );
    });

    //  A room's page holds only the characters within its interest reach,
    //  60 m, so a member that falls far behind no longer sees its lead,
    //  and the lead no longer sees it.
    it("waits where it last saw its lead once the lead leaves its view, for at most 90 s, then hunts alone", async () => {
        stubParties();
        const night = await openNight({ second: 600, lanterns: [] });
        const lead = joinHunter(night, { x: 0, z: 0, number: 1 });
        const member = joinHunter(night, { x: 20, z: 0, number: 2 });
        night.step(0.1);
        readHuntDestination(member.turn, member.number);
        destroy(requireAuthority(night.world), lead.character);
        night.step(0.1);
        //  Stuck where it stands, or arrived there, it keeps to the place.
        for (let seconds = 1; seconds < 90; seconds++) {
            const place = readHuntDestination(member.turn, member.number);
            if (!place) throw new Error("The member walks nowhere.");
            expect(measureApart(place, [0, 0, 0])).toBeLessThanOrEqual(5);
        }
        const point = readHuntDestination(member.turn, member.number);
        if (!point) throw new Error("The member walks nowhere.");
        expect(
            measureApart(point, readPoint(member.character)),
        ).toBeGreaterThan(refillClearance);
    });

    it("walks its lead back to where it last saw a member that left its view, for at most 90 s", async () => {
        stubParties();
        const night = await openNight({ second: 600, lanterns: [] });
        const lead = joinHunter(night, { x: 0, z: 0, number: 1 });
        const member = joinHunter(night, { x: 20, z: 0, number: 2 });
        night.step(0.1);
        readHuntDestination(lead.turn, lead.number);
        const seen = readPoint(member.character);
        destroy(requireAuthority(night.world), member.character);
        night.step(0.1);
        for (let seconds = 1; seconds < 90; seconds++)
            expect(readHuntDestination(lead.turn, lead.number)).toEqual(seen);
        const point = readHuntDestination(lead.turn, lead.number);
        if (!point) throw new Error("The lead walks nowhere.");
        expect(measureApart(point, readPoint(lead.character))).toBeGreaterThan(
            refillClearance,
        );
    });

    it("leaves out a player no room bot plays, whatever digits the name holds", async () => {
        stubParties();
        const night = await openNight({ second: 600, lanterns: [] });
        const lead = joinHunter(night, { x: 0, z: 0, number: 1 });
        for (const name of ["Ada", "Ada 1"]) {
            const character = spawnBareCharacter(night.world, {
                position: new Vector3(2, 0, 0),
                facing: 0,
                health: HealthTrait.schema,
            });
            addPlayer(night.world, {
                name,
                account: name,
                controlled: character,
            });
        }
        night.step(0.1);
        const point = readHuntDestination(lead.turn, lead.number);
        if (!point) throw new Error("The lead walks nowhere.");
        expect(measureApart(point, readPoint(lead.character))).toBeGreaterThan(
            refillClearance,
        );
    });

    it("counts the members that stand farther from their lead than a page sees, for the room's timeline", async () => {
        const night = await openNight({ second: 600, lanterns: [] });
        for (const [number, x] of [
            [1, 0],
            [2, 10],
            [3, 100],
            [4, 200],
            [5, 205],
        ])
            joinHunter(night, { x, z: 0, number });
        night.step(0.1);
        expect(countPartyApart(night.world)).toBe(0);
        stubParties();
        night.step(1.1);
        expect(countPartyApart(night.world)).toBe(1);
    });
});

describe("the size of the bench hunters' parties", () => {
    afterEach(() => {
        vi.unstubAllEnvs();
    });

    it("reads BENCH_PARTY, a hunter alone without it", () => {
        vi.stubEnv("BENCH_HUNTERS", "1");
        expect(readPartySize()).toBe(1);
        vi.stubEnv("BENCH_PARTY", "3");
        expect(readPartySize()).toBe(3);
    });

    for (const text of ["0", "1.5", "-3", "three", "", " "])
        it(`refuses the size ${JSON.stringify(text)}, naming the setting`, () => {
            vi.stubEnv("BENCH_HUNTERS", "1");
            vi.stubEnv("BENCH_PARTY", text);
            expect(() => readPartySize()).toThrow(
                `BENCH_PARTY=${text} names no party size`,
            );
        });

    it("refuses a party in a room with no hunters", () => {
        vi.stubEnv("BENCH_PARTY", "3");
        expect(() => readPartySize()).toThrow(
            "name a share with BENCH_HUNTERS",
        );
    });
});

describe("a hunter that follows a player", () => {
    afterEach(() => {
        vi.unstubAllEnvs();
    });

    /** A player no room bot plays, named `name`, whose character stands
     *  at `x`, `z`. */
    function joinPlayer(
        night: NightScene,
        { name, x, z }: { name: string; x: number; z: number },
    ) {
        const character = spawnBareCharacter(night.world, {
            position: new Vector3(x, 0, z),
            facing: 0,
            health: HealthTrait.schema,
        });
        addPlayer(night.world, { name, account: name, controlled: character });
        return character;
    }

    it("walks a few metres off the named player's character, whatever the name's case and spacing", async () => {
        vi.stubEnv("BENCH_HUNTERS", "1");
        vi.stubEnv("BENCH_FOLLOW", "  ada   LOVELACE ");
        const night = await openNight({ second: 600, lanterns: [] });
        joinPlayer(night, { name: "Bo", x: -30, z: 0 });
        const ada = joinPlayer(night, { name: "Ada Lovelace", x: 0, z: 0 });
        const hunter = joinHunter(night, { x: 30, z: 0 });
        night.step(0.1);
        const place = readHuntDestination(hunter.turn, hunter.number);
        if (!place) throw new Error("The hunter walks nowhere.");
        expect(measureApart(place, readPoint(ada))).toBeLessThanOrEqual(5);
    });

    it("follows the first player no room bot plays where BENCH_FOLLOW is 1", async () => {
        vi.stubEnv("BENCH_HUNTERS", "1");
        vi.stubEnv("BENCH_FOLLOW", "1");
        const night = await openNight({ second: 600, lanterns: [] });
        joinHunter(night, { x: -20, z: 0, number: 2 });
        const ada = joinPlayer(night, { name: "Ada", x: 0, z: 0 });
        const hunter = joinHunter(night, { x: 30, z: 0 });
        night.step(0.1);
        const place = readHuntDestination(hunter.turn, hunter.number);
        if (!place) throw new Error("The hunter walks nowhere.");
        expect(measureApart(place, readPoint(ada))).toBeLessThanOrEqual(5);
    });

    it("follows a player it is named, even one named as a room bot is", async () => {
        vi.stubEnv("BENCH_HUNTERS", "1");
        vi.stubEnv("BENCH_FOLLOW", "Bot 42");
        const night = await openNight({ second: 600, lanterns: [] });
        const named = joinPlayer(night, { name: "Bot 42", x: 0, z: 0 });
        const hunter = joinHunter(night, { x: 30, z: 0 });
        night.step(0.1);
        const place = readHuntDestination(hunter.turn, hunter.number);
        if (!place) throw new Error("The hunter walks nowhere.");
        expect(measureApart(place, readPoint(named))).toBeLessThanOrEqual(5);
    });

    it("fights the shades of the player's camp beside the player", async () => {
        vi.stubEnv("BENCH_HUNTERS", "1");
        vi.stubEnv("BENCH_FOLLOW", "Ada");
        const night = await openNight({ second: 600, lanterns: [] });
        joinPlayer(night, { name: "Ada", x: 0, z: 0 });
        const hunter = joinHunter(night, { x: 30, z: 0 });
        const camp = standShade(night, { x: 4, z: -4 });
        night.step(0.1);
        expect(readHuntDestination(hunter.turn, hunter.number)).toEqual(
            readPoint(camp),
        );
    });

    it("hunts on its own before the player joins, and waits where it last saw the player after they leave", async () => {
        vi.stubEnv("BENCH_HUNTERS", "1");
        vi.stubEnv("BENCH_FOLLOW", "Ada");
        const night = await openNight({ second: 600, lanterns: [] });
        const hunter = joinHunter(night, { x: 30, z: 0 });
        night.step(0.1);
        const point = readHuntDestination(hunter.turn, hunter.number);
        if (!point) throw new Error("The hunter walks nowhere.");
        expect(
            measureApart(point, readPoint(hunter.character)),
        ).toBeGreaterThan(refillClearance);
        const ada = joinPlayer(night, { name: "Ada", x: 0, z: 0 });
        night.step(0.1);
        readHuntDestination(hunter.turn, hunter.number);
        destroy(requireAuthority(night.world), ada);
        night.step(0.1);
        const place = readHuntDestination(hunter.turn, hunter.number);
        if (!place) throw new Error("The hunter walks nowhere.");
        expect(measureApart(place, [0, 0, 0])).toBeLessThanOrEqual(5);
    });
});

describe("the player the bench's hunters follow", () => {
    afterEach(() => {
        vi.unstubAllEnvs();
    });

    it("reads BENCH_FOLLOW as a name, or any player at 1, and none without it", () => {
        vi.stubEnv("BENCH_HUNTERS", "1");
        expect(readFollowTarget()).toBeUndefined();
        vi.stubEnv("BENCH_FOLLOW", " Ada  Lovelace ");
        expect(readFollowTarget()).toEqual({ name: "ada lovelace" });
        vi.stubEnv("BENCH_FOLLOW", "1");
        expect(readFollowTarget()).toEqual({ name: undefined });
    });

    for (const text of ["", " "])
        it(`refuses the name ${JSON.stringify(text)}, naming the setting`, () => {
            vi.stubEnv("BENCH_HUNTERS", "1");
            vi.stubEnv("BENCH_FOLLOW", text);
            expect(() => readFollowTarget()).toThrow(
                `BENCH_FOLLOW=${text} names no player`,
            );
        });

    it("refuses a player to follow in a room with no hunters", () => {
        vi.stubEnv("BENCH_FOLLOW", "Ada");
        expect(() => readFollowTarget()).toThrow(
            "name a share with BENCH_HUNTERS",
        );
    });

    it("refuses a player to follow beside parties of hunters, since the player leads every hunter", () => {
        vi.stubEnv("BENCH_HUNTERS", "1");
        vi.stubEnv("BENCH_PARTY", "3");
        vi.stubEnv("BENCH_FOLLOW", "Ada");
        expect(() => readFollowTarget()).toThrow("drop BENCH_PARTY");
    });
});
