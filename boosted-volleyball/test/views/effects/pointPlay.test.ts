// @vitest-environment node
import { describe, expect, it } from "vitest";
import { Side } from "../../../src/rules/sides";
import { PointEffectName } from "../../../src/views/effects/pointEffectDefinitions";
import {
    createEffectClock,
    stopPointPlay,
    tickEffectClock,
    type PointPlay,
} from "../../../src/views/effects/pointPlay";

function createPlay(): PointPlay {
    return {
        serial: 0,
        name: PointEffectName.SandFan,
        point: {
            side: Side.Blue,
            x: 0,
            y: 1,
            z: 0,
            speed: 0,
            ballRadius: 1,
            pauseSeconds: 3,
        },
        hide: { atSeconds: -Infinity, isTaken: true },
        isStopped: false,
    };
}

describe("an effect's clock", () => {
    it("starts its effect on the frame the host plays it, and ends it when the next point plays another", () => {
        const play = createPlay();
        const clock = createEffectClock(play);
        const name = PointEffectName.PearlBloom;
        expect(tickEffectClock(clock, { play, name, delta: 1 / 60 })).toBe(
            false,
        );
        play.serial += 1;
        play.name = PointEffectName.PearlBloom;
        expect(tickEffectClock(clock, { play, name, delta: 1 / 60 })).toBe(
            true,
        );
        tickEffectClock(clock, { play, name, delta: 0.3 });
        expect(clock.elapsed - clock.startedAt).toBeCloseTo(0.3, 9);
        //  The next point plays the sand fan: the bloom ends at once, so
        //  the two never draw over each other.
        play.serial += 1;
        play.name = PointEffectName.SandFan;
        expect(tickEffectClock(clock, { play, name, delta: 1 / 60 })).toBe(
            false,
        );
        expect(clock.elapsed - clock.startedAt).toBe(Infinity);
    });

    it("ends a playing effect at once when the host stops it, and starts the next point's", () => {
        const play = createPlay();
        const clock = createEffectClock(play);
        const name = PointEffectName.SandFan;
        play.serial += 1;
        play.hide.isTaken = false;
        expect(tickEffectClock(clock, { play, name, delta: 1 / 60 })).toBe(
            true,
        );
        stopPointPlay(play);
        expect(play.hide.isTaken).toBe(true);
        expect(tickEffectClock(clock, { play, name, delta: 1 / 60 })).toBe(
            false,
        );
        expect(clock.elapsed - clock.startedAt).toBe(Infinity);
        //  A second stop changes nothing, and the next point plays.
        const stopped = play.serial;
        stopPointPlay(play);
        expect(play.serial).toBe(stopped);
        play.serial += 1;
        play.isStopped = false;
        expect(tickEffectClock(clock, { play, name, delta: 1 / 60 })).toBe(
            true,
        );
    });
});
