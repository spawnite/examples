// @vitest-environment node
import {
    CommandStatus,
    definePlugin,
    defineSystem,
    Phase,
    readControlled,
    readEvents,
    readLocalPlayer,
    RunContext,
    sendCommand,
    setTrait,
    writeCommand,
    type Entity,
    type World,
} from "@spawnite/engine/core";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test runs a room, as the room's testing entry serves it
import { type TestRoom } from "@spawnite/room/testing";
import { Vector3 } from "three";
import { afterEach, describe, expect, it } from "vitest";
import { findBall, holdBall } from "../../src/ball/ball";
import { balls } from "../../src/ball/balls";
import { HitGrade } from "../../src/ball/hitRule";
import { BallHitEvent } from "../../src/ball/hits";
import { SetRefusal } from "../../src/ball/refusals";
import {
    readSetPressGuesses,
    SetPressedEvent,
} from "../../src/ball/setPresses";
import { CarTrait } from "../../src/car/car";
import { game } from "../../src/game";
import { tuningDefaults } from "../../src/tuning/defaults";
import { findTuningEntity, TuningTrait } from "../../src/tuning/tuning";
import { drillsOff, placeCar, stubDriver, timeout } from "./hitRoom";
import { startPracticeRoom } from "../practice/practiceRoom";

//  The set press's event in a real room: the room alone emits it, on the
//  pressing car, for a set and for a charged whiff, and names the
//  presser's command as its cause on the presser's page alone. The
//  presser's page notes its own guess, keyed by the command's request id.

/** Each press each world's systems read, with the cause each read. */
const pressesBy = new WeakMap<
    World,
    { car: Entity | null; isSet: boolean; cause: number | null }[]
>();
function readPresses(world: World) {
    let presses = pressesBy.get(world);
    if (!presses) pressesBy.set(world, (presses = []));
    return presses;
}
const pressLog = definePlugin(() => ({
    name: "press-log",
    systems: [
        defineSystem({
            name: "logPresses",
            phase: Phase.Rules,
            runsOn: RunContext.Both,
            run: (step) => {
                for (const { record, entity, cause } of readEvents(
                    step,
                    SetPressedEvent,
                ))
                    readPresses(step.world).push({
                        car: entity,
                        isSet: record.isSet,
                        cause,
                    });
                for (const { record } of readEvents(step, BallHitEvent)) {
                    if (record.grade !== HitGrade.Set) continue;
                    let sets = setsBy.get(step.world);
                    if (!sets) setsBy.set(step.world, (sets = []));
                    sets.push(record.car);
                }
            },
        }),
    ],
}));

/** The car of each set launch the room made. */
function heardSets(world: World) {
    return (setsBy.get(world) ?? []).slice();
}
const setsBy = new WeakMap<World, (Entity | null)[]>();

let room: TestRoom | undefined;
afterEach(async () => {
    await room?.close();
    room = undefined;
});

async function open(latencyMilliseconds: number) {
    room = await startPracticeRoom({
        game,
        seed: 1,
        testPlugins: [drillsOff(), stubDriver(), pressLog()],
    });
    const started = room;
    const link = {
        latencyMilliseconds,
        jitterMilliseconds: latencyMilliseconds > 0 ? 20 : 0,
    };
    const ada = await started.joinPage({ name: "Ada", link, seed: 1 });
    const bea = await started.joinPage({ name: "Bea", link, seed: 2 });
    await started.play(1);
    const [car] = readControlled(started.world, ada.player, CarTrait);
    const player = readLocalPlayer(ada.world);
    const [pageCar] = player ? readControlled(ada.world, player, CarTrait) : [];
    if (!car || !pageCar) throw new Error("Ada has no car.");
    return { room: started, ada, bea, car, pageCar };
}

/** Holds the ball over Ada's still car, `overRoof` metres over its
 *  centre: about 2 m sets clean, and 8 m is out of reach. */
async function holdOver(
    { room, car }: Awaited<ReturnType<typeof open>>,
    overRoof: number,
) {
    const carAt = new Vector3(-10, 2.6, 0);
    await room.runAuthoritativeSystem((step) => {
        holdBall(step, new Vector3(-10, 2.6 + overRoof, 0));
        placeCar(car, carAt)(step);
    });
    await room.play(0.5);
}

/** Ada's press from her page, played until the room's word reaches her. */
async function press(opened: Awaited<ReturnType<typeof open>>) {
    const ball = findBall(opened.ada.world);
    if (!ball) throw new Error("No page ball.");
    const sent = sendCommand(
        opened.ada.world,
        balls.commands.set,
        { ball },
        { entity: opened.pageCar },
    );
    await opened.room.play(0.6);
    return sent;
}

it(
    "tells every page of the winning set alone when two cars press on one tick",
    async () => {
        const opened = await open(0);
        const { room, ada, bea, car } = opened;
        const [beaCar] = readControlled(room.world, bea.player, CarTrait);
        if (!beaCar) throw new Error("Bea has no car.");
        //  Both cars still, either side of a ball held over the gap between
        //  them, each inside the clean reach.
        await room.runAuthoritativeSystem((step) => {
            holdBall(step, new Vector3(-10, 4.8, 0));
            placeCar(car, new Vector3(-10, 2.6, -1.6))(step);
            placeCar(beaCar, new Vector3(-10, 2.6, 1.6))(step);
        });
        await room.play(0.5);
        //  Both presses written on one room tick, as two pages' presses
        //  that reach it together.
        await room.runAuthoritativeSystem((step) => {
            const ball = findBall(step.world);
            if (!ball) throw new Error("No ball.");
            for (const [player, entity] of [
                [ada.player, car],
                [bea.player, beaCar],
            ] as const)
                writeCommand(step, player, {
                    command: balls.commands.set,
                    payload: { ball },
                    entity,
                });
        });
        await room.play(0.6);
        const sets = heardSets(room.world);
        expect(sets).toHaveLength(1);
        expect(readPresses(room.world)).toEqual([
            { car: sets[0], isSet: true, cause: null },
        ]);
        expect(readPresses(ada.world)).toHaveLength(1);
        expect(readPresses(bea.world)).toHaveLength(1);
    },
    timeout,
);

describe.each([0, 150])("at %i ms", (latency) => {
    it(
        "a set plays as a set on every page, named as the presser's own on her page alone, and noted at once as her guess",
        async () => {
            const opened = await open(latency);
            const { room, ada, bea, car } = opened;
            await holdOver(opened, 2.2);
            const result = await press(opened);
            expect(result).toMatchObject({ status: CommandStatus.Accepted });
            expect(readPresses(room.world)).toEqual([
                { car, isSet: true, cause: null },
            ]);
            expect(readPresses(ada.world)).toEqual([
                {
                    car: opened.pageCar,
                    isSet: true,
                    cause: result.requestId,
                },
            ]);
            expect(readPresses(bea.world)).toMatchObject([
                { isSet: true, cause: null },
            ]);
            expect(readPresses(bea.world)[0]?.car).not.toBeNull();
            expect(readSetPressGuesses(ada.world)).toMatchObject([
                {
                    car: opened.pageCar,
                    isSet: true,
                    requestId: result.requestId,
                },
            ]);
            //  The room and the other page note no guess.
            expect(readSetPressGuesses(room.world)).toEqual([]);
            expect(readSetPressGuesses(bea.world)).toEqual([]);
            //  A press while the set cools plays nothing, on any page.
            expect(await press(opened)).toMatchObject({
                status: CommandStatus.Refused,
                reason: SetRefusal.SetCooling,
            });
            expect(readPresses(room.world)).toHaveLength(1);
            expect(readPresses(ada.world)).toHaveLength(1);
            expect(readPresses(bea.world)).toHaveLength(1);
            expect(readSetPressGuesses(ada.world)).toHaveLength(1);
        },
        timeout,
    );

    it.each([
        ["the whiff's own", tuningDefaults.setWhiffSeconds],
        ["no", 0],
    ])(
        "a whiff with %s cooldown plays as a whiff on every page",
        async (_name, setWhiffSeconds) => {
            const opened = await open(latency);
            const { room, ada, bea } = opened;
            await room.runAuthoritativeSystem((step) => {
                const record = findTuningEntity(step.world);
                if (record)
                    setTrait(step, record, TuningTrait, { setWhiffSeconds });
            });
            await holdOver(opened, 8);
            const result = await press(opened);
            expect(result).toMatchObject({
                status: CommandStatus.Refused,
                reason: SetRefusal.OutOfReach,
            });
            expect(readPresses(room.world)).toEqual([
                { car: opened.car, isSet: false, cause: null },
            ]);
            expect(readPresses(ada.world)).toEqual([
                {
                    car: opened.pageCar,
                    isSet: false,
                    cause: result.requestId,
                },
            ]);
            expect(readPresses(bea.world)).toMatchObject([
                { isSet: false, cause: null },
            ]);
            expect(readSetPressGuesses(ada.world)).toMatchObject([
                { isSet: false, requestId: result.requestId },
            ]);
        },
        timeout,
    );
});
