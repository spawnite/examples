// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { CarControls } from "../../src/car/inputs";
import { runSprung, startSprung, ticksIn } from "./sprungDrive";

//  A press alone, as the room reads a tap whose press and release reached
//  it in one late input: Jump or Boost up on every tick, its press on one.
//  It steps as the same tap read on time, and a press beside its held
//  input's rise is that one press.

/** The car's path from rest on the floor under `controls`: its height,
 *  its run along the court, its climb and speed, its boost bar and burn,
 *  and when it jumped from the floor and in the air. */
function readPath(controls: (tick: number) => Partial<CarControls>) {
    const drive = startSprung();
    runSprung(drive, ticksIn(1));
    const path: number[] = [];
    runSprung(drive, ticksIn(1.5), controls, ({ position, car }) =>
        path.push(
            position.y,
            position.z,
            car.velocity.y,
            car.velocity.z,
            car.boostLeftSeconds,
            car.isBoosting ? 1 : 0,
            car.jumpStartSeconds,
            car.secondJumpSeconds,
        ),
    );
    return path;
}

const still = readPath(() => ({}));

describe("a press alone", () => {
    it.each([
        [
            "Jump",
            { jump: true, wasJumpPressed: true },
            { wasJumpPressed: true },
        ],
        [
            "Boost",
            { boost: true, wasBoostPressed: true },
            { wasBoostPressed: true },
        ],
    ])(
        "steps %s's press with the key up as the one-tick tap read on time",
        (_, onTime, late) => {
            const tapped = readPath((tick) => (tick === 0 ? onTime : {}));
            expect(tapped).not.toEqual(still);
            expect(readPath((tick) => (tick === 0 ? late : {}))).toEqual(
                tapped,
            );
        },
    );

    it("jumps again on a press while Jump reads held", () => {
        //  A release and a press again inside one late input: the held
        //  state never reads up, and the press is the player's own.
        const held = (tick: number) => tick < ticksIn(0.5);
        const pressedAgain = readPath((tick) => ({
            jump: held(tick),
            wasJumpPressed: tick === 0 || tick === ticksIn(0.3),
        }));
        const heldOnly = readPath((tick) => ({
            jump: held(tick),
            wasJumpPressed: tick === 0,
        }));
        expect(pressedAgain).not.toEqual(heldOnly);
    });
});

describe("a press beside its held input's rise", () => {
    it.each([
        ["a tapped jump", (tick: number) => tick < 3],
        ["a held jump", (tick: number) => tick < ticksIn(0.2)],
        [
            "a held jump and a second press",
            (tick: number) => tick < ticksIn(0.2) || tick === ticksIn(0.2) + 1,
        ],
    ])("is one press in %s", (_, isDown) => {
        const isRise = (tick: number) =>
            isDown(tick) && (tick === 0 || !isDown(tick - 1));
        expect(
            readPath((tick) => ({
                jump: isDown(tick),
                wasJumpPressed: isRise(tick),
            })),
        ).toEqual(readPath((tick) => ({ jump: isDown(tick) })));
    });

    it("is one boost, held or tapped", () => {
        for (const isDown of [
            (tick: number) => tick < 3,
            (tick: number) => tick < ticksIn(0.5),
        ])
            expect(
                readPath((tick) => ({
                    boost: isDown(tick),
                    wasBoostPressed: tick === 0,
                })),
            ).toEqual(readPath((tick) => ({ boost: isDown(tick) })));
    });
});
