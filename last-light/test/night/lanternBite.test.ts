// @vitest-environment node
import {
    HealthTrait,
    OneShotClipTrait,
    readGameSeconds,
    readGameSecondsAfter,
    setTrait,
    spawn,
    TargetableTrait,
    type Entity,
} from "@spawnite/engine/core";
import { readControlled } from "@spawnite/engine";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test runs a room
import { startTestRoom, type TestRoom } from "@spawnite/room/testing";
import { afterEach, expect, it } from "vitest";
import { game } from "../../src/game";
import { commonStrikeSeconds, tellSeconds } from "../../src/night/claw";
import {
    createShadeTraits,
    readShadeScale,
    ShadeKind,
    ShadeNoticeTrait,
} from "../../src/night/shades";
import { SiegeShadeTrait } from "../../src/night/siege";
import { blowSeconds, flameBiter } from "../../src/night/table";

//  A flame-biter's bites at the lantern as the room's records play them,
//  its run's clock written each tick as `noteWardBlow` writes it.

let room: TestRoom | undefined;
afterEach(async () => {
    await room?.close();
    room = undefined;
});

it("plays each bite at the lantern as one coil faded in and one whole strike, no strike before a run's first coil, and a stop once it leaves", async () => {
    room = await startTestRoom({ game, tickRate: 20, minTickRate: 20 });
    const ada = await room.joinPage({ name: "Ada" });
    const [adas] = readControlled(room.world, ada.player);
    if (!adas) throw new Error("no woodsman");
    const biter: Entity = await room.runAuthoritativeSystem((step) =>
        spawn(step, {
            position: [0, 0, -6],
            rotation: [0, Math.PI, 0],
            scale: readShadeScale(ShadeKind.Shade),
            traits: [
                ...createShadeTraits(ShadeKind.Shade, adas, 1),
                ShadeNoticeTrait,
                HealthTrait({ current: 6000, maximum: 6000 }),
                TargetableTrait,
                SiegeShadeTrait({ isFlameBiter: true }),
            ],
        }),
    );
    await room.play(0.5);
    const { windUp } = blowSeconds.common;
    const coil = tellSeconds - commonStrikeSeconds;
    const starts: number[] = [];
    const fades: number[] = [];
    const stops: number[] = [];
    let plays = biter.get(OneShotClipTrait)?.plays ?? 0;
    let stopAt = biter.get(OneShotClipTrait)?.stopAtSeconds ?? 0;
    let runAt = -1;
    let bites = 0;
    let biteAt = -1;
    let endedAt = -1;
    let seen = 0;
    for (let tick = 0; tick < 20 * 10; tick++) {
        await room.runAuthoritativeSystem((step) => {
            const now = readGameSeconds(step);
            seen = now;
            const play = biter.get(OneShotClipTrait);
            if (play && play.plays !== plays && play.name) {
                starts.push(play.start);
                fades.push(play.fadeSeconds);
            }
            if (play && play.stopAtSeconds !== stopAt)
                stops.push(play.stopAtSeconds);
            plays = play?.plays ?? plays;
            stopAt = play?.stopAtSeconds ?? stopAt;
            if (endedAt >= 0) return;
            const record = biter.get(SiegeShadeTrait)!;
            let next = record.wardBlowAtSeconds;
            if (runAt < 0) {
                //  The run starts on a tick whose stored times put its
                //  first bite a hair over the wind-up away.
                const at = readGameSecondsAfter(step, windUp);
                if (at - now <= windUp) return;
                runAt = now;
                next = at;
            } else if (bites === 3 && now >= biteAt + 0.3) {
                //  Knocked off the post 0.3 s into its third strike.
                runAt = -1;
                next = -1;
                endedAt = now;
            } else if (now >= next) {
                bites++;
                biteAt = now;
                next = readGameSecondsAfter(step, flameBiter.intervalSeconds);
            }
            setTrait(step, biter, SiegeShadeTrait, {
                ...record,
                wardBlowAtSeconds: next,
                wardRunAtSeconds: runAt,
            });
        });
        if (endedAt >= 0 && seen > endedAt + 0.3) break;
    }
    expect(endedAt).toBeGreaterThan(0);
    //  The first play is the run's first coil, never a strike's tail.
    expect(starts[0]).toBeLessThan(coil);
    //  A coil and a strike for each of the three bites, and no more.
    expect(starts.length).toBe(6);
    //  Each coil fades in from the pose under it, the first and every
    //  later one, and each strike goes on from its coil with no fade.
    expect(fades).toEqual([0.2, 0, 0.2, 0, 0.2, 0]);
    //  No stop cuts a strike short: the one stop is the run's end.
    expect(stops).toHaveLength(1);
    expect(stops[0]).toBeGreaterThanOrEqual(endedAt);
}, 60_000);
