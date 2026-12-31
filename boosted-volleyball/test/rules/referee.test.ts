// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    ContactKind,
    describePoint,
    isNearNetTop,
    judgeRally,
    countServe,
    judgeTouch,
    PointReason,
    readContactKind,
    readRefereeRules,
    serveRally,
    wouldDoubleTouch,
    type BallReading,
    type RefereeState,
    type Touch,
} from "../../src/rules/referee";
import { Side } from "../../src/rules/sides";
import { tuningDefaults } from "../../src/tuning/defaults";

//  The referee's calls as pure functions: the touches, the faults, the
//  landing, the stall at the net wall's top edge and the side clock, from
//  the rally's record and one tick's reading of the ball.

const rules = readRefereeRules({ ...tuningDefaults, touchesPerSide: 3 });
const { Orange, Blue } = Side;

/** Cars by name: a value that tells two cars apart. */
const [ada, bea, cal, dee] = ["ada", "bea", "cal", "dee"];
const sideOf: Record<string, Side> = {
    ada: Orange,
    bea: Orange,
    cal: Blue,
    dee: Blue,
};

function touchBy(car: string, isBlock = false): Touch<string> {
    return { car, side: sideOf[car] ?? Orange, isBlock };
}

/** A ball in the air over `side`'s half, moving. */
function airborne(side: Side, at: Partial<BallReading> = {}): BallReading {
    return {
        x: side === Orange ? -10 : 10,
        y: 6,
        z: 0,
        speed: 12,
        isLanded: false,
        ...at,
    };
}

/** Plays `touches` in order from a serve by `server`, each on its own tick
 *  with the ball over the toucher's half, and answers the last call and
 *  record. */
function play(
    server: string,
    touches: Touch<string>[],
    options: { rules?: typeof rules } = {},
) {
    let state: RefereeState<string> = serveRally({
        server,
        side: sideOf[server] ?? Orange,
        nowSeconds: 0,
    });
    let nowSeconds = 0;
    for (const touch of touches) {
        nowSeconds += 0.5;
        const ball = airborne(
            touch.isBlock ? otherSide(touch.side) : touch.side,
        );
        const judged = judgeRally(
            state,
            { nowSeconds, touch, ball },
            options.rules ?? rules,
        );
        state = judged.state;
        if (judged.call) return judged;
    }
    return { state, call: null };
}

/** Each touch the referee counts as `touches` play from a serve by
 *  `server`, half a second apart, with its car, side and time. */
function countEach(server: string, touches: Touch<string>[]) {
    let state: RefereeState<string> = serveRally({
        server,
        side: sideOf[server] ?? Orange,
        nowSeconds: 0,
    });
    const counted = [];
    let nowSeconds = 0;
    for (const touch of touches) {
        nowSeconds += 0.5;
        const ball = airborne(
            touch.isBlock ? otherSide(touch.side) : touch.side,
        );
        const judged = judgeRally(state, { nowSeconds, touch, ball }, rules);
        state = judged.state;
        if (judged.counted)
            counted.push({
                car: touch.car,
                side: touch.side,
                ...judged.counted,
                atSeconds: nowSeconds,
            });
        if (judged.call) break;
    }
    return counted;
}

function otherSide(side: Side) {
    return side === Orange ? Blue : Orange;
}

describe("the touches", () => {
    it("lets a side take three touches, and the third leaves the ball playable", () => {
        //  The serve crosses, then blue digs, sets and attacks.
        const { state, call } = play(ada, [
            touchBy(cal),
            touchBy(dee),
            touchBy(cal),
        ]);
        expect(call).toBeNull();
        expect(state.touches).toBe(3);
        expect(state.countSide).toBe(Blue);
    });

    it("counts each touch it accepts, and names the side's final one", () => {
        expect(
            countEach(ada, [touchBy(cal), touchBy(dee), touchBy(cal)]),
        ).toEqual([
            { car: cal, side: Blue, count: 1, isFinal: false, atSeconds: 0.5 },
            { car: dee, side: Blue, count: 2, isFinal: false, atSeconds: 1 },
            { car: cal, side: Blue, count: 3, isFinal: true, atSeconds: 1.5 },
        ]);
    });

    it.each([
        [
            "a third touch that is a double touch",
            [touchBy(cal), touchBy(dee), touchBy(dee)],
            2,
        ],
        [
            "a block by a side with two touches used",
            [touchBy(cal), touchBy(dee), touchBy(cal, true)],
            2,
        ],
        ["a block, which counts no touch", [touchBy(cal, true)], 0],
    ])("counts no touch for %s", (_, touches, counted) => {
        expect(countEach(ada, touches)).toHaveLength(counted);
    });

    it("counts a contact inside its own touch window once", () => {
        const served = serveRally({ server: ada, side: Orange, nowSeconds: 0 });
        const first = judgeTouch(served, touchBy(cal), rules, 1);
        const again = judgeTouch(first.state, touchBy(cal), rules, 1.01);
        expect([first.counted, again.counted]).toEqual([
            { count: 1, isFinal: false },
            null,
        ]);
    });

    it("counts each side's final touch under the one-touch rule, a tick apart", () => {
        const oneTouch = { ...rules, touchesPerSide: 1 };
        const served = serveRally({ server: ada, side: Orange, nowSeconds: 0 });
        const blue = judgeTouch(served, touchBy(cal), oneTouch, 1);
        const orange = judgeTouch(
            blue.state,
            touchBy(bea),
            oneTouch,
            1 + 1 / 60,
        );
        expect([blue.counted, orange.counted]).toEqual([
            { count: 1, isFinal: true },
            { count: 1, isFinal: true },
        ]);
    });

    it.each([
        ["three touches", rules, { count: 1, isFinal: false }],
        [
            "one touch a side",
            { ...rules, touchesPerSide: 1 },
            { count: 1, isFinal: true },
        ],
        [
            "no touch limit",
            { ...rules, touchLimit: false, touchesPerSide: 1 },
            { count: 1, isFinal: false },
        ],
    ])(
        "counts the serve as the serving side's first touch, with %s",
        (_, rules, counted) => {
            expect(countServe(rules)).toEqual(counted);
        },
    );

    it("faults a fourth touch to the side that made it", () => {
        const { call } = play(ada, [
            touchBy(cal),
            touchBy(dee),
            touchBy(cal),
            touchBy(dee),
        ]);
        expect(call).toEqual({
            loser: Blue,
            reason: PointReason.TooManyTouches,
        });
    });

    it("allows the fourth touch under a four-touch rule, then faults the fifth", () => {
        const four = readRefereeRules({ ...tuningDefaults, touchesPerSide: 4 });
        const touches = [
            touchBy(cal),
            touchBy(dee),
            touchBy(cal),
            touchBy(dee),
        ];
        expect(play(ada, touches, { rules: four }).call).toBeNull();
        expect(
            play(ada, [...touches, touchBy(cal)], { rules: four }).call,
        ).toEqual({
            loser: Blue,
            reason: PointReason.TooManyTouches,
        });
    });

    it("faults the same car touching twice in a row", () => {
        const { call } = play(ada, [touchBy(cal), touchBy(cal)]);
        expect(call).toEqual({ loser: Blue, reason: PointReason.DoubleTouch });
    });

    it("lets the same car touch twice in a row with the double-touch fault off", () => {
        const { call, state } = play(ada, [touchBy(cal), touchBy(cal)], {
            rules: { ...rules, doubleTouchFault: false },
        });
        expect(call).toBeNull();
        expect(state.touches).toBe(2);
    });

    it("counts no touch for a block, so blocks in a row never fault", () => {
        //  Blue's cars reach over the net plane into orange's air, four
        //  times, the same car twice in a row among them.
        const { call, state } = play(ada, [
            touchBy(cal, true),
            touchBy(cal, true),
            touchBy(dee, true),
            touchBy(cal, true),
        ]);
        expect(call).toBeNull();
        expect(state.touches).toBe(0);
        expect(state.countSide).toBe(Blue);
        expect(state.lastTouchSide).toBe(Blue);
    });

    it("leaves the blocker free to play the ball next", () => {
        //  The block, then the ball comes down on blue's side, where the
        //  blocker digs it as blue's first touch.
        const { call, state } = play(ada, [
            touchBy(cal, true),
            touchBy(cal),
            touchBy(dee),
            touchBy(cal),
        ]);
        expect(call).toBeNull();
        expect(state.touches).toBe(3);
    });

    it("takes no touch limit when the limit is off", () => {
        const { call } = play(
            ada,
            [
                touchBy(cal),
                touchBy(dee),
                touchBy(cal),
                touchBy(dee),
                touchBy(cal),
            ],
            { rules: { ...rules, touchLimit: false } },
        );
        expect(call).toBeNull();
    });

    it("faults a touch by the serving side before the serve crosses", () => {
        const { call } = play(ada, [touchBy(bea)]);
        expect(call).toEqual({
            loser: Orange,
            reason: PointReason.ServeTouched,
        });
    });

    it("starts a side's count again once the ball has crossed", () => {
        let state = serveRally({ server: ada, side: Orange, nowSeconds: 0 });
        ({ state } = judgeRally(
            state,
            { nowSeconds: 0.5, touch: null, ball: airborne(Blue) },
            rules,
        ));
        expect(state.touches).toBe(0);
        expect(state.countSide).toBeNull();
        expect(state.crossings).toBe(1);
        //  Blue's touch sends it back, and orange's car that served may
        //  touch it again.
        ({ state } = judgeRally(
            state,
            { nowSeconds: 1, touch: touchBy(cal), ball: airborne(Orange) },
            rules,
        ));
        const { call } = judgeRally(
            state,
            { nowSeconds: 1.5, touch: touchBy(ada), ball: airborne(Orange) },
            rules,
        );
        expect(call).toBeNull();
    });

    it("counts one car's contacts inside the touch window as one touch", () => {
        let state = serveRally({ server: ada, side: Orange, nowSeconds: 0 });
        //  Cal's car takes the ball, which hops on its roof and meets it
        //  again 0.2 s later: one touch, no double touch.
        for (const nowSeconds of [1, 1.2, 1.3]) {
            const judged = judgeRally(
                state,
                { nowSeconds, touch: touchBy(cal), ball: airborne(Blue) },
                rules,
            );
            expect(judged.call).toBeNull();
            state = judged.state;
        }
        expect(state.touches).toBe(1);
        //  Past the window from its first contact, the same car again is
        //  a double touch.
        const { call } = judgeRally(
            state,
            { nowSeconds: 1.4, touch: touchBy(cal), ball: airborne(Blue) },
            rules,
        );
        expect(call).toEqual({ loser: Blue, reason: PointReason.DoubleTouch });
    });

    it("keeps a block's contact window: the blocker's next contact inside it is the same block", () => {
        //  Ada's touch takes the ball toward the net, and Cal blocks it
        //  over Orange's half: no touch counted.
        let { state } = judgeRally(
            serveRally({ server: ada, side: Orange, nowSeconds: 0 }),
            {
                nowSeconds: 1,
                touch: touchBy(cal, true),
                ball: airborne(Orange),
            },
            rules,
        );
        //  The ball comes back over Blue's half, and Cal's car meets it
        //  again 0.2 s after the block: the same block, still no touch.
        ({ state } = judgeRally(
            state,
            { nowSeconds: 1.1, touch: null, ball: airborne(Blue) },
            rules,
        ));
        const again = judgeRally(
            state,
            { nowSeconds: 1.2, touch: touchBy(cal), ball: airborne(Blue) },
            rules,
        );
        expect(again.call).toBeNull();
        expect(again.state).toMatchObject({ touches: 0, toucher: null });
        //  Past the window, Cal's contact is Blue's first touch.
        const later = judgeRally(
            again.state,
            { nowSeconds: 1.5, touch: touchBy(cal), ball: airborne(Blue) },
            rules,
        );
        expect(later.call).toBeNull();
        expect(later.state).toMatchObject({ touches: 1, toucher: cal });
    });

    it("marks the car whose next touch would be a double touch", () => {
        const { state } = play(ada, [touchBy(cal)]);
        expect(wouldDoubleTouch(state, touchBy(cal), rules)).toBe(true);
        expect(wouldDoubleTouch(state, touchBy(dee), rules)).toBe(false);
        //  A side with no touch left shows it by its pips, not a mark.
        const third = play(ada, [touchBy(cal), touchBy(dee), touchBy(cal)]);
        expect(wouldDoubleTouch(third.state, touchBy(dee), rules)).toBe(false);
        expect(wouldDoubleTouch(third.state, touchBy(cal), rules)).toBe(true);
        //  No mark with the double-touch fault off.
        expect(
            wouldDoubleTouch(state, touchBy(cal), {
                ...rules,
                doubleTouchFault: false,
            }),
        ).toBe(false);
    });

    it("judges one touch against the record before it", () => {
        const before = serveRally({ server: ada, side: Orange, nowSeconds: 0 });
        const { fault, state } = judgeTouch(before, touchBy(cal), rules, 1);
        expect(fault).toBeNull();
        expect(state).toMatchObject({
            touches: 1,
            countSide: Blue,
            toucher: cal,
            lastTouchSide: Blue,
            isServe: false,
        });
    });
});

describe("the contact's kind", () => {
    //  The car's side, where the contact stands along x, and the side
    //  whose touch launched the ball, null before any.
    const cases: [string, Side, number, Side | null, ContactKind][] = [
        ["over the car's own half", Orange, -1, Blue, ContactKind.Touch],
        [
            "over its own half on its side's ball",
            Orange,
            -1,
            Orange,
            ContactKind.Touch,
        ],
        [
            "past the plane on the other side's ball",
            Orange,
            0.5,
            Blue,
            ContactKind.Block,
        ],
        [
            "past the plane on the other side's serve",
            Blue,
            -0.5,
            Orange,
            ContactKind.Block,
        ],
        [
            "past the plane on its own side's ball",
            Orange,
            0.5,
            Orange,
            ContactKind.None,
        ],
        [
            "past the plane on a ball nobody launched",
            Blue,
            -0.5,
            null,
            ContactKind.None,
        ],
    ];
    for (const [name, side, x, launcher, kind] of cases)
        it(`reads a contact ${name} as ${kind}`, () => {
            expect(readContactKind(side, x, launcher)).toBe(kind);
        });
});

describe("the landing", () => {
    it("gives the point against the side whose floor the ball lands on", () => {
        for (const side of [Orange, Blue]) {
            const state = serveRally({
                server: ada,
                side: Orange,
                nowSeconds: 0,
            });
            const { call } = judgeRally(
                state,
                {
                    nowSeconds: 1,
                    touch: null,
                    ball: airborne(side, { y: 0.9, speed: 0, isLanded: true }),
                },
                rules,
            );
            expect(call).toEqual({ loser: side, reason: PointReason.BallDown });
        }
    });

    it("lets a save win on the landing's own tick: a touch the hit accepted this tick voids the landing", () => {
        //  The hit's sweep accepted a contact before the floor's fraction
        //  and launched the ball again, so the tick's reading carries the
        //  touch: the referee scores no landing.
        const state = serveRally({ server: ada, side: Orange, nowSeconds: 0 });
        const { call, state: after } = judgeRally(
            state,
            {
                nowSeconds: 1,
                touch: touchBy(cal),
                ball: airborne(Blue, { y: 0.9, speed: 0, isLanded: true }),
            },
            rules,
        );
        expect(call).toBeNull();
        expect(after.touches).toBe(1);
    });
});

describe("the stall", () => {
    const { netHeight, ballRadius } = rules;

    it("counts a slow ball within one radius of the net wall's top edge, for the side that touched it last", () => {
        let state = serveRally({ server: ada, side: Orange, nowSeconds: 0 });
        ({ state } = judgeRally(
            state,
            { nowSeconds: 0.5, touch: touchBy(cal), ball: airborne(Blue) },
            rules,
        ));
        const resting = {
            x: 0.05,
            y: netHeight + ballRadius,
            z: 3,
            speed: 0.4,
            isLanded: false,
        };
        for (let nowSeconds = 1; nowSeconds <= 2.4; nowSeconds += 0.1) {
            const judged = judgeRally(
                state,
                { nowSeconds, touch: null, ball: resting },
                rules,
            );
            state = judged.state;
            expect(judged.call).toBeNull();
        }
        const { call } = judgeRally(
            state,
            { nowSeconds: 2.55, touch: null, ball: resting },
            rules,
        );
        expect(call).toEqual({ loser: Blue, reason: PointReason.Stalled });
    });

    it("counts no stall anywhere but the net wall's top edge", () => {
        const spots = [
            //  Slow at the top of its arc mid-half.
            { x: -10, y: 8 },
            //  Rolling along a wall's foot.
            { x: -20, y: ballRadius },
            //  Low against the net wall's face.
            { x: -(rules.netThickness / 2 + ballRadius), y: netHeight / 5 },
        ];
        for (const spot of spots) {
            expect(isNearNetTop({ ...spot, z: 0 }, rules)).toBe(false);
            let state = serveRally({
                server: ada,
                side: Orange,
                nowSeconds: 0,
            });
            for (let nowSeconds = 0.1; nowSeconds < 5; nowSeconds += 0.1) {
                const judged = judgeRally(
                    state,
                    {
                        nowSeconds,
                        touch: null,
                        ball: { ...spot, z: 0, speed: 0.2, isLanded: false },
                    },
                    rules,
                );
                state = judged.state;
                expect(judged.call).toBeNull();
            }
        }
    });

    it("reads the edge's whole radius: on top, and against the face just under the top", () => {
        const half = rules.netThickness / 2;
        expect(
            isNearNetTop({ x: 0, y: netHeight + ballRadius, z: 0 }, rules),
        ).toBe(true);
        expect(
            isNearNetTop({ x: half + ballRadius, y: netHeight, z: 9 }, rules),
        ).toBe(true);
        expect(
            isNearNetTop(
                { x: 0, y: netHeight + ballRadius + 0.05, z: 0 },
                rules,
            ),
        ).toBe(false);
        expect(
            isNearNetTop(
                { x: half + ballRadius + 0.05, y: netHeight, z: 0 },
                rules,
            ),
        ).toBe(false);
    });

    it("needs the ball under the stall speed the whole time", () => {
        let state = serveRally({ server: ada, side: Orange, nowSeconds: 0 });
        const at = { x: 0, y: netHeight + ballRadius, z: 0, isLanded: false };
        for (let nowSeconds = 0.1; nowSeconds < 5; nowSeconds += 0.1) {
            //  A kick every second.
            const speed = Math.round(nowSeconds * 10) % 10 === 0 ? 3 : 0.5;
            const judged = judgeRally(
                state,
                { nowSeconds, touch: null, ball: { ...at, speed } },
                rules,
            );
            state = judged.state;
            expect(judged.call).toBeNull();
        }
    });
});

describe("the side clock", () => {
    it("loses the point for the side the ball stays on, when the clock is on", () => {
        const clocked = { ...rules, sideClockSeconds: 10 };
        let state = serveRally({ server: ada, side: Orange, nowSeconds: 0 });
        ({ state } = judgeRally(
            state,
            { nowSeconds: 1, touch: null, ball: airborne(Blue) },
            clocked,
        ));
        const saved = judgeRally(
            state,
            { nowSeconds: 10.9, touch: touchBy(cal), ball: airborne(Blue) },
            clocked,
        );
        expect(saved.call).toBeNull();
        const { call } = judgeRally(
            saved.state,
            { nowSeconds: 11, touch: null, ball: airborne(Blue) },
            clocked,
        );
        expect(call).toEqual({ loser: Blue, reason: PointReason.OutOfTime });
    });

    it("never runs with the clock at 0", () => {
        let state = serveRally({ server: ada, side: Orange, nowSeconds: 0 });
        for (let nowSeconds = 1; nowSeconds < 60; nowSeconds += 1) {
            const judged = judgeRally(
                state,
                { nowSeconds, touch: null, ball: airborne(Orange) },
                rules,
            );
            state = judged.state;
            expect(judged.call).toBeNull();
        }
    });
});

describe("the flash's words", () => {
    it("names each reason in two or three words", () => {
        for (const reason of Object.values(PointReason)) {
            const words = describePoint(reason, rules).split(" ");
            expect(words.length).toBeGreaterThanOrEqual(2);
            expect(words.length).toBeLessThanOrEqual(3);
        }
        expect(describePoint(PointReason.TooManyTouches, rules)).toBe(
            "Fourth touch",
        );
        expect(describePoint(PointReason.OutOfTime, rules)).toBe("Out of time");
    });
});
