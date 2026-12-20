// @vitest-environment node
import { act, create } from "@react-three/test-renderer";
import {
    readLocalCharacter,
    readyRendererForTest,
    Replicas,
    WorldProvider,
    type MusicProps,
} from "@spawnite/engine";
import {
    Audience,
    ChaseMode,
    ChaseTrait,
    HealthTrait,
    readControlled,
    requireAuthority,
    spawn,
    readTrait,
    setTrait,
    TargetableTrait,
    teleport,
    TransformTrait,
    type Entity,
    readGameSeconds,
} from "@spawnite/engine/core";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test runs a room, as the room's testing entry serves it
import { startTestRoom, type TestRoom } from "@spawnite/room/testing";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
    DeepMusic,
    DeepMusicState,
    findHunterMetres,
    readDeepMusic,
    threatHoldSeconds,
} from "../../src/deep/DeepMusic";
import { game } from "../../src/game";
import { interestRadius } from "../../src/room";
import { openDeep } from "./scene";
import { CommonHuntTrait } from "../../src/night/beat";
import {
    createShadeTraits,
    ShadeKind,
    ShadeNoticeTrait,
} from "../../src/night/shades";

//  The Deep's threat layer on the player's page: the dread rises while a
//  shade of the Deep hunts the local player, the nearer the more, and
//  falls once it gives up. A game's test has no audio stand-in to hear it,
//  so the case reads what the page hands the engine's music.

const asked = vi.hoisted(() => [] as MusicProps[]);
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    Music: (props: MusicProps) => {
        asked.push(props);
        return null;
    },
}));

let room: TestRoom | undefined;
afterEach(async () => {
    asked.length = 0;
    await room?.close();
    room = undefined;
});

describe("readDeepMusic", () => {
    it("plays nothing where no shade hunts the player", () => {
        expect(
            readDeepMusic({ hunterMetres: null, secondsSinceHunt: Infinity }),
        ).toEqual({ state: null, intensity: 0 });
    });

    it("rises while a shade hunts the player, the nearer the higher", () => {
        const far = readDeepMusic({ hunterMetres: 40, secondsSinceHunt: 0 });
        const near = readDeepMusic({ hunterMetres: 10, secondsSinceHunt: 0 });
        const close = readDeepMusic({ hunterMetres: 2, secondsSinceHunt: 0 });
        expect(far.state).toBe(DeepMusicState.Hunted);
        expect(far.intensity).toBeGreaterThan(0);
        expect(near.intensity).toBeGreaterThan(far.intensity);
        expect(close.intensity).toBe(1);
    });

    it("lets the layer fall once the hunt ends, and the state go after its hold", () => {
        expect(
            readDeepMusic({ hunterMetres: null, secondsSinceHunt: 1 }),
        ).toEqual({ state: DeepMusicState.Hunted, intensity: 0 });
        expect(
            readDeepMusic({
                hunterMetres: null,
                secondsSinceHunt: threatHoldSeconds + 0.1,
            }).state,
        ).toBeNull();
    });
});

describe("DeepMusic", () => {
    /** A room with Ada's and Bo's pages, a Deep common 8 m from Ada hunting
     *  her, and the music on both pages. */
    async function huntAda() {
        room = await startTestRoom({ game });
        const ada = await room.joinPage({ name: "Ada" });
        const bo = await room.joinPage({ name: "Bo" });
        const [adas] = readControlled(room.world, ada.player);
        if (!adas) throw new Error("Ada's page has no woodsman.");
        const shade: Entity = await room.runAuthoritativeSystem((step) =>
            spawn(step, {
                position: [8, 0, 0],
                traits: [
                    ...createShadeTraits(ShadeKind.Shade, null),
                    ShadeNoticeTrait({ atSeconds: readGameSeconds(step) }),
                    ChaseTrait({
                        speed: 0,
                        reach: 3,
                        target: adas,
                        mode: ChaseMode.Route,
                    }),
                    HealthTrait({ current: 30, maximum: 30 }),
                    TargetableTrait,
                ],
            }),
        );
        await room.play(0.5);
        await readyRendererForTest();
        const mount = (world: typeof ada.world) =>
            create(
                <WorldProvider world={world}>
                    <Replicas />
                    <DeepMusic />
                </WorldProvider>,
            );
        const adaMusic = await mount(ada.world);
        const adaAsked = () => asked.at(-1);
        await act(() => adaMusic.advanceFrames(2, 1 / 60));
        const adaFirst = adaAsked();
        asked.length = 0;
        const boMusic = await mount(bo.world);
        await act(() => boMusic.advanceFrames(2, 1 / 60));
        const boFirst = asked.at(-1);
        await boMusic.unmount();
        return { ada, adaMusic, shade, adaFirst, boFirst, adaAsked };
    }

    it.each([
        ["hears", "a common waiting on her place", 3, "ada", true],
        ["hears", "a common waiting on an overflow ring", 7.5, "ada", true],
        ["hears nothing of", "a common walking home", 3, null, false],
        [
            "hears nothing of",
            "a common waiting on another's place",
            3,
            "bo",
            false,
        ],
    ] as const)(
        "%s %s %f m off, whose chase names a point the page never holds",
        async (_, __, metres, hunted, isHeard) => {
            room = await startTestRoom({ game });
            const ada = await room.joinPage({ name: "Ada" });
            const bo = await room.joinPage({ name: "Bo" });
            const [adas] = readControlled(room.world, ada.player);
            const [bos] = readControlled(room.world, bo.player);
            if (!adas || !bos) throw new Error("A page has no woodsman.");
            const quarry =
                hunted === "ada" ? adas : hunted === "bo" ? bos : null;
            await room.runAuthoritativeSystem((step) => {
                const at = readTrait(adas, TransformTrait)?.position;
                if (!at) throw new Error("No place.");
                const place = spawn(step, {
                    position: [at.x + metres, 0, at.z],
                    visibility: Audience.Nobody,
                });
                spawn(step, {
                    position: [at.x + metres, 0, at.z],
                    traits: [
                        ...createShadeTraits(ShadeKind.Shade, null),
                        ShadeNoticeTrait({ atSeconds: readGameSeconds(step) }),
                        ChaseTrait({ speed: 0, reach: 0.4, target: place }),
                        CommonHuntTrait({ quarry }),
                        HealthTrait({ current: 30, maximum: 30 }),
                        TargetableTrait,
                    ],
                });
            });
            await room.play(0.5);
            const character = readLocalCharacter(ada.world);
            if (!character) throw new Error("Ada's page holds no character.");
            expect(findHunterMetres(ada.world, character) !== null).toBe(
                isHeard,
            );
        },
        60_000,
    );

    it("holds no quarry for a common that hunts a player past its interest radius", async () => {
        room = await startTestRoom({ game });
        const ada = await room.joinPage({ name: "Ada" });
        const bo = await room.joinPage({ name: "Bo" });
        const [adas] = readControlled(room.world, ada.player);
        const [bos] = readControlled(room.world, bo.player);
        if (!adas || !bos) throw new Error("A page has no woodsman.");
        //  Opposite corners of the meadow, whose edge stops a character
        //  at about 50 m from its middle.
        const corner = 40;
        await room.runAuthoritativeSystem((step) => {
            teleport(step, adas, {
                position: { x: -corner, y: 2, z: -corner },
                keepVelocity: false,
            });
            teleport(step, bos, {
                position: { x: corner, y: 2, z: corner },
                keepVelocity: false,
            });
            const place = spawn(step, {
                position: [3 - corner, 0, -corner],
                visibility: Audience.Nobody,
            });
            spawn(step, {
                position: [3 - corner, 0, -corner],
                traits: [
                    ...createShadeTraits(ShadeKind.Shade, null),
                    ShadeNoticeTrait({ atSeconds: readGameSeconds(step) }),
                    ChaseTrait({ speed: 0, reach: 0.4, target: place }),
                    CommonHuntTrait({ quarry: bos }),
                    HealthTrait({ current: 30, maximum: 30 }),
                    TargetableTrait,
                ],
            });
        });
        await room.play(0.5);
        const apart = (() => {
            const a = readTrait(adas, TransformTrait)?.position;
            const b = readTrait(bos, TransformTrait)?.position;
            if (!a || !b) throw new Error("No place.");
            return Math.hypot(a.x - b.x, a.z - b.z);
        })();
        expect(apart).toBeGreaterThan(interestRadius + 20);
        const character = readLocalCharacter(ada.world);
        if (!character) throw new Error("Ada's page holds no character.");
        const hunts = ada.world.query(CommonHuntTrait);
        expect(hunts.length).toBe(1);
        expect(hunts[0]?.get(CommonHuntTrait)?.quarry).toBeNull();
        expect(findHunterMetres(ada.world, character)).toBeNull();
    }, 60_000);

    it("raises the threat on the hunted player's page alone", async () => {
        const { adaMusic, adaFirst, boFirst } = await huntAda();
        try {
            expect(adaFirst?.state).toBe(DeepMusicState.Hunted);
            expect(adaFirst?.intensity).toBeGreaterThan(0);
            expect(boFirst?.state ?? null).toBeNull();
        } finally {
            await adaMusic.unmount();
        }
    }, 60_000);

    it("lets the threat fall as the shade turns home, then goes quiet", async () => {
        const { adaMusic, shade, adaAsked } = await huntAda();
        try {
            if (!room) throw new Error("No room stands.");
            //  It gives up, as its leash turns it home.
            await room.runAuthoritativeSystem((step) => {
                const chase = readTrait(shade, ChaseTrait);
                if (chase)
                    setTrait(step, shade, ChaseTrait, {
                        ...chase,
                        target: null,
                    });
            });
            await room.play(0.2);
            await act(() => adaMusic.advanceFrames(2, 1 / 60));
            expect(adaAsked()).toMatchObject({
                state: DeepMusicState.Hunted,
                intensity: 0,
            });
            await room.play(threatHoldSeconds + 0.5);
            await act(() => adaMusic.advanceFrames(2, 1 / 60));
            expect(adaAsked()?.state ?? null).toBeNull();
        } finally {
            await adaMusic.unmount();
        }
    }, 60_000);

    it("lets a hunt end with its character, so a new one hears no hold", async () => {
        const deepScene = await openDeep();
        const ada = deepScene.join("ada", 0, 0);
        spawn(requireAuthority(deepScene.world), {
            position: [8, 0, 0],
            traits: [
                ...createShadeTraits(ShadeKind.Shade, null),
                ShadeNoticeTrait({
                    atSeconds: readGameSeconds(deepScene.world),
                }),
                ChaseTrait({
                    speed: 0,
                    reach: 3,
                    target: ada.character,
                    mode: ChaseMode.Route,
                }),
                HealthTrait({ current: 30, maximum: 30 }),
                TargetableTrait,
            ],
        });
        deepScene.step(0.2);
        await readyRendererForTest();
        const music = await create(
            <WorldProvider world={deepScene.world}>
                <DeepMusic />
            </WorldProvider>,
        );
        try {
            await act(() => music.advanceFrames(2, 1 / 60));
            expect(asked.at(-1)?.state).toBe(DeepMusicState.Hunted);
            deepScene.leave(ada.player);
            deepScene.join("bo", 40, 0);
            await act(() => music.advanceFrames(2, 1 / 60));
            expect(asked.at(-1)?.state ?? null).toBeNull();
        } finally {
            await music.unmount();
        }
    }, 60_000);
});
