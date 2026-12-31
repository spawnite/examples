// @vitest-environment node
import { act, create } from "@react-three/test-renderer";
import { WorldProvider } from "@spawnite/engine";
import {
    equipProduct,
    FlightTrait,
    ProductOwnership,
    readFlight,
    readControlled,
    readGameSeconds,
    readTickRate,
    readTrait,
    setTrait,
    type Trait,
} from "@spawnite/engine/core";
import {
    addPlayer,
    drainEvents,
    it,
    runAuthoritativeSystemForTest,
    type CreateTestWorld,
} from "@spawnite/engine/testing";
import { Mesh, Texture, Vector3 } from "three";
import { afterEach, expect, vi } from "vitest";
import {
    findBall,
    launchBall,
    RallyPhase,
    RallyTrait,
} from "../../../src/ball/ball";
import { CarTrait, resetCar } from "../../../src/car/car";
import { game } from "../../../src/game";
import {
    MatchMode,
    MatchRoomTrait,
    newMatchRoom,
    PrivateMatchTrait,
} from "../../../src/lobby/matchRoomRecord";
import { products } from "../../../src/products";
import { room } from "../../../src/room";
import { tuningDefaults } from "../../../src/tuning/defaults";
import {
    findMatchEntity,
    MatchPhase,
    MatchTrait,
    readMatch,
} from "../../../src/rules/match";
import { playPointCrowd, playPointCue } from "../../../src/sound/courtSounds";
import {
    isPageBallHidden,
    readDrawnBallSeconds,
} from "../../../src/views/effects/pointBall";
import {
    PointEffectName,
    pointEffects,
} from "../../../src/views/effects/pointEffectDefinitions";
import { PointEffects } from "../../../src/views/effects/PointEffects";

//  A match's ball on the page: the fan bursts on the frame the page draws
//  it down, ahead of the room's point, and the room's point keeps that
//  burst, adds the stands and keeps the ball hidden until the next serve.

//  Seconds the page draws the ball ahead of the world's own clock, as it
//  does near the player's own car over a link, where the room's point
//  arrives after the drawn landing.
const drawLead = vi.hoisted(() => ({ seconds: 0 }));
vi.mock("@spawnite/engine/core", async (importOriginal) => {
    const core = await importOriginal<typeof import("@spawnite/engine/core")>();
    const readLeadingFlight: typeof core.readDrawnFlight = (world, ball) => {
        if (drawLead.seconds === 0) return core.readDrawnFlight(world, ball);
        const atSeconds = core.readGameSeconds(world) + drawLead.seconds;
        const flown = core.readFlight(world, ball, { atSeconds });
        return (
            flown && { atSeconds, rate: 1, position: flown.position.clone() }
        );
    };
    return { ...core, readDrawnFlight: readLeadingFlight };
});
//  Node paints no canvas, so the cards' sprites are blank.
vi.mock("../../../src/views/effects/effectSprites", async (importOriginal) => {
    const sprites =
        await importOriginal<
            typeof import("../../../src/views/effects/effectSprites")
        >();
    const blank = new Texture();
    return Object.fromEntries(
        Object.keys(sprites).map((name) => [name, () => blank]),
    );
});
vi.mock("../../../src/views/carEffects/carFireSprite", () => {
    const blank = new Texture();
    return { readFireLick: () => blank, readGreyFireLick: () => blank };
});
//  Node plays no sound: the point's cue and the stands, spied on.
const cueSound = vi.hoisted(() => ({ stop: vi.fn(), isPlaying: () => true }));
vi.mock("../../../src/sound/courtSounds", async (importOriginal) => ({
    ...(await importOriginal<
        typeof import("../../../src/sound/courtSounds")
    >()),
    preloadPointCues: () => undefined,
    playPointCue: vi.fn(() => cueSound),
    playPointCrowd: vi.fn(() => ({ stop: vi.fn(), isPlaying: () => true })),
}));

let renderer: Awaited<ReturnType<typeof create>> | undefined;
afterEach(async () => {
    await renderer?.unmount();
    renderer = undefined;
    vi.mocked(playPointCue).mockClear();
    vi.mocked(playPointCrowd).mockClear();
    cueSound.stop.mockClear();
    drawLead.seconds = 0;
    vi.unstubAllGlobals();
});

/** A place on the sand. */
interface Place {
    x: number;
    z: number;
}

/** Six ticks: the room's point reaches the page this long after the page
 *  draws the ball down. */
const leadSeconds = 0.1;

/** The flight as a correction writes it. A game has no call that rewrites
 *  a launch, so the engine's types refuse the write without the cast. */
const correctedFlight = FlightTrait as unknown as Trait;

function countShownCards() {
    return (
        renderer?.scene.findAll(
            ({ instance }) => instance instanceof Mesh && instance.visible,
        ).length ?? 0
    );
}

/** A rally on Ada's court, a contest or a custom match, with the point's
 *  effects mounted and the page drawing `drawLead` ahead. Bea's car stands
 *  at rest at `beaAt` where it is given. */
async function openRally(
    createTestWorld: CreateTestWorld,
    {
        isContest = true,
        wearsBloom = false,
        beaAt,
    }: { isContest?: boolean; wearsBloom?: boolean; beaAt?: Place } = {},
) {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const made = createTestWorld({ plugins: game.plugins, products, room });
    const { world } = made;
    const ada = addPlayer(world, {
        name: "Ada",
        owned: { pearlBloom: ProductOwnership.Bought },
    });
    const bea = beaAt && addPlayer(world, { name: "Bea" });
    made.step(3);
    const [beaCar] = bea ? readControlled(world, bea, CarTrait) : [];
    if (bea && !beaCar) throw new Error("No car for Bea.");
    if (isContest) {
        world.spawn(
            MatchRoomTrait({ ...newMatchRoom(), mode: MatchMode.Private }),
        );
        world.spawn(PrivateMatchTrait);
    }
    const found = findBall(world);
    if (!found) throw new Error("No ball.");
    const ball = found;
    runAuthoritativeSystemForTest(made, (step) => {
        const match = findMatchEntity(step.world);
        if (!match) throw new Error("No match.");
        if (wearsBloom)
            expect(equipProduct(step, ada, "pearlBloom")).toBeNull();
        if (beaAt && beaCar) resetCar(step, beaCar, { ...beaAt, yaw: 0 });
        setTrait(step, match, MatchTrait, {
            phase: MatchPhase.Playing,
            phaseAtSeconds: readGameSeconds(step),
        });
        setTrait(step, ball, RallyTrait, {
            phase: RallyPhase.Rally,
            phaseAtSeconds: readGameSeconds(step),
        });
        launchBall(step, {
            position: { x: 6, y: tuningDefaults.ballRadius + 1.85, z: 0 },
            velocity: { x: 0, y: 0, z: 0 },
        });
    });
    renderer = await create(
        <WorldProvider world={world}>
            <PointEffects />
        </WorldProvider>,
    );
    const mounted = renderer;
    drawLead.seconds = leadSeconds;
    const frames = { count: 0 };
    const play = async (ticks: number, frameSeconds = 1 / 60) => {
        for (let tick = 0; tick < ticks; tick++) {
            made.step();
            drainEvents(world);
            await act(() => mounted.advanceFrames(1, frameSeconds));
            frames.count += 1;
        }
    };
    const isScored = () => readMatch(world)?.phase === MatchPhase.Point;
    const isDrawnDown = () =>
        readFlight(world, ball, {
            atSeconds: readDrawnBallSeconds(world, ball),
        })?.landedAtSeconds != null;
    return {
        ...made,
        ball,
        play,
        frames,
        isScored,
        isHidden: () => isPageBallHidden(world, ball),
        /** Plays to the first frame the page draws the ball down, and
         *  fails where it never comes down. */
        playToDrawnLanding: async () => {
            for (let tick = 0; tick < 300; tick++) {
                await play(1);
                if (isDrawnDown()) return;
            }
            throw new Error("The ball never came down.");
        },
        /** Plays to the room's last tick before the ball lands. */
        playToTickBeforeLanding: async () => {
            const landsNext = () =>
                readFlight(world, ball, {
                    atSeconds: readGameSeconds(world) + 1 / readTickRate(world),
                })?.landedAtSeconds != null;
            for (let tick = 0; tick < 60 && !landsNext(); tick++) await play(1);
            expect(landsNext()).toBe(true);
        },
        /** Plays until the room's point, and fails where it never comes. */
        playToPoint: async () => {
            for (let tick = 0; tick < 60 && !isScored(); tick++) await play(1);
            expect(isScored()).toBe(true);
        },
    };
}

it(
    "leaves no flash on the court where one long frame takes the ball after the fan is over",
    { timeout: 60_000 },
    async ({ createTestWorld }) => {
        const rally = await openRally(createTestWorld);
        await rally.playToDrawnLanding();
        //  As a player who comes back to the tab: the frame that takes the
        //  ball holds the flash over it, though the fan's seconds are gone.
        await rally.play(1, pointEffects[PointEffectName.SandFan].seconds * 2);
        expect(countShownCards()).toBe(1);
        await rally.play(1);
        expect(countShownCards()).toBe(0);
    },
);

it(
    "bursts on the frame the page draws the ball down, before the room's point, which keeps it",
    { timeout: 60_000 },
    async ({ createTestWorld }) => {
        const rally = await openRally(createTestWorld);
        await rally.playToDrawnLanding();
        const groundFrame = rally.frames.count;
        //  The ground frame itself: the fan and its cue, no stands yet.
        expect(rally.isScored()).toBe(false);
        expect(playPointCue).toHaveBeenCalledTimes(1);
        expect(countShownCards()).toBeGreaterThan(0);
        expect(playPointCrowd).not.toHaveBeenCalled();
        await rally.play(4);
        expect(rally.isHidden()).toBe(true);
        await rally.playToPoint();
        //  The room's word came several frames after the ground frame.
        expect(rally.frames.count - groundFrame).toBeGreaterThanOrEqual(5);
        //  The room's point adds the stands and plays no second burst.
        expect(playPointCrowd).toHaveBeenCalledTimes(1);
        expect(playPointCue).toHaveBeenCalledTimes(1);
        expect(cueSound.stop).not.toHaveBeenCalled();
        expect(rally.isHidden()).toBe(true);
        //  The fan keeps the clock of the ground frame, not the point's.
        const fanFrames = Math.round(
            pointEffects[PointEffectName.SandFan].seconds * 60,
        );
        while (
            countShownCards() > 0 &&
            rally.frames.count - groundFrame < fanFrames + 30
        )
            await rally.play(1);
        expect(rally.frames.count - groundFrame).toBeLessThanOrEqual(
            fanFrames + 1,
        );
        //  The dead ball's hops burst nothing more, and it stays hidden
        //  until the room holds it for the next serve.
        await rally.play(20);
        expect(playPointCue).toHaveBeenCalledTimes(1);
        expect(readTrait(rally.ball, FlightTrait)?.held).toBe(false);
        expect(rally.isHidden()).toBe(true);
    },
);

it(
    "ends the early burst and shows the ball where the room's word sends it up again",
    { timeout: 60_000 },
    async ({ createTestWorld }) => {
        const rally = await openRally(createTestWorld);
        await rally.playToDrawnLanding();
        await rally.play(4);
        expect(rally.isHidden()).toBe(true);
        //  A touch the page never foresaw: the same launch, sent up.
        runAuthoritativeSystemForTest(rally, (step) =>
            setTrait(step, rally.ball, correctedFlight, {
                velocity: new Vector3(0, 14, 0),
            }),
        );
        await rally.play(1);
        expect(rally.isScored()).toBe(false);
        expect(cueSound.stop).toHaveBeenCalledTimes(1);
        expect(countShownCards()).toBe(0);
        expect(rally.isHidden()).toBe(false);
        expect(playPointCrowd).not.toHaveBeenCalled();
    },
);

it.for([
    { name: "a court where a driver wears the pearl bloom", wearsBloom: true },
    {
        name: "a custom match, whose trial the page cannot read",
        isContest: false,
    },
])(
    "waits for the room's point on $name",
    { timeout: 60_000 },
    async ({ wearsBloom, isContest }, { createTestWorld }) => {
        const rally = await openRally(createTestWorld, {
            wearsBloom,
            isContest,
        });
        await rally.playToDrawnLanding();
        await rally.play(2);
        expect(playPointCue).not.toHaveBeenCalled();
        expect(rally.isHidden()).toBe(false);
        await rally.playToPoint();
        await rally.play(1);
        expect(playPointCue).toHaveBeenCalledTimes(1);
        expect(playPointCrowd).toHaveBeenCalledTimes(1);
    },
);

//  The ball comes down at x 6, z 0: Bea's car 3.5 m beside it is within
//  reach, and 20 m off it is not.
it(
    "waits for the room where another player's car could still save the ball, and the save shows no point",
    { timeout: 60_000 },
    async ({ createTestWorld }) => {
        const rally = await openRally(createTestWorld, {
            beaAt: { x: 6, z: 3.5 },
        });
        await rally.playToDrawnLanding();
        expect(playPointCue).not.toHaveBeenCalled();
        expect(countShownCards()).toBe(0);
        expect(rally.isHidden()).toBe(false);
        //  Bea saves it on the room's last tick before it lands.
        await rally.playToTickBeforeLanding();
        expect(playPointCue).not.toHaveBeenCalled();
        runAuthoritativeSystemForTest(rally, (step) => {
            const at = readFlight(step.world, rally.ball, {
                atSeconds: readGameSeconds(step),
            })?.position;
            if (!at) throw new Error("No flight.");
            launchBall(step, {
                position: { x: at.x, y: at.y, z: at.z },
                velocity: { x: 0, y: 10, z: 0 },
            });
        });
        await rally.play(3);
        expect(rally.isScored()).toBe(false);
        expect(playPointCue).not.toHaveBeenCalled();
        expect(cueSound.stop).not.toHaveBeenCalled();
        expect(countShownCards()).toBe(0);
        expect(rally.isHidden()).toBe(false);
        expect(playPointCrowd).not.toHaveBeenCalled();
    },
);

it(
    "still bursts on the ground frame where every other car is out of reach",
    { timeout: 60_000 },
    async ({ createTestWorld }) => {
        const rally = await openRally(createTestWorld, {
            beaAt: { x: -14, z: 0 },
        });
        await rally.playToDrawnLanding();
        expect(rally.isScored()).toBe(false);
        expect(playPointCue).toHaveBeenCalledTimes(1);
        expect(countShownCards()).toBeGreaterThan(0);
        await rally.playToPoint();
        expect(playPointCue).toHaveBeenCalledTimes(1);
        expect(playPointCrowd).toHaveBeenCalledTimes(1);
        expect(cueSound.stop).not.toHaveBeenCalled();
    },
);
