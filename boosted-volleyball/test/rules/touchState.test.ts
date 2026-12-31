// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    judgeRally,
    readRefereeRules,
    serveRally,
    type RefereeRules,
    type RefereeState,
    type TickReading,
} from "../../src/rules/referee";
import { Side } from "../../src/rules/sides";
import {
    readSideTouches,
    readTouchState,
    TouchState,
    type TouchReading,
} from "../../src/rules/touchState";
import { tuningDefaults } from "../../src/tuning/defaults";

//  The touch rule as the local player reads it, from the referee's record:
//  one row a state, then a rally played through the referee whose every
//  step reads the state each car sees.

const { Orange, Blue } = Side;
const rules = readRefereeRules({ ...tuningDefaults, touchesPerSide: 3 });

/** Cars by name: ada and bea play orange, cal and dee blue. */
const [ada, bea, cal, dee] = ["ada", "bea", "cal", "dee"];
const sides: Record<string, Side> = {
    ada: Orange,
    bea: Orange,
    cal: Blue,
    dee: Blue,
};
const mates: Record<string, string> = {
    ada: bea,
    bea: ada,
    cal: dee,
    dee: cal,
};

/** A referee record with orange holding the ball, as tuned by `patch`. */
function record(
    patch: Partial<RefereeState<string>> = {},
): RefereeState<string> {
    return {
        touches: 0,
        countSide: null,
        toucher: null,
        contactCar: null,
        contactAtSeconds: 0,
        isServe: false,
        lastTouchSide: Blue,
        ballSide: Orange,
        sideClockAtSeconds: 0,
        stallAtSeconds: -1,
        crossings: 1,
        ...patch,
    };
}

/** What `car` reads from `referee`. */
function read(
    car: string,
    referee: RefereeState<string>,
    options: {
        rules?: RefereeRules;
        teammate?: string | null;
        isServeHeld?: boolean;
        server?: string;
    } = {},
): TouchReading<string> {
    return readTouchState({
        referee,
        car,
        side: sides[car] ?? Orange,
        teammate:
            options.teammate === undefined
                ? (mates[car] ?? null)
                : options.teammate,
        rules: options.rules ?? rules,
        isServeHeld: options.isServeHeld ?? false,
        server: options.server ?? null,
    });
}

describe("readTouchState", () => {
    it.each<{
        name: string;
        car: string;
        referee: RefereeState<string>;
        isServeHeld?: boolean;
        server?: string;
        expected: Partial<TouchReading<string>>;
    }>([
        {
            name: "a fresh side: either may touch, none used",
            car: ada,
            referee: record(),
            expected: {
                state: TouchState.Fresh,
                touchesUsed: 0,
                touchesLeft: 3,
                mayTouch: true,
                mustPlay: null,
            },
        },
        {
            name: "the teammate touched: you may, and you must",
            car: ada,
            referee: record({ touches: 1, countSide: Orange, toucher: bea }),
            expected: {
                state: TouchState.Yours,
                touchesUsed: 1,
                touchesLeft: 2,
                mayTouch: true,
                mustPlay: ada,
            },
        },
        {
            name: "you touched: the teammate must",
            car: ada,
            referee: record({ touches: 1, countSide: Orange, toucher: ada }),
            expected: {
                state: TouchState.Teammate,
                touchesUsed: 1,
                touchesLeft: 2,
                mayTouch: false,
                mustPlay: bea,
            },
        },
        {
            name: "one touch left, and it is yours",
            car: ada,
            referee: record({ touches: 2, countSide: Orange, toucher: bea }),
            expected: {
                state: TouchState.LastTouch,
                touchesUsed: 2,
                touchesLeft: 1,
                mayTouch: true,
                mustPlay: ada,
            },
        },
        {
            name: "one touch left, and it is the teammate's",
            car: ada,
            referee: record({ touches: 2, countSide: Orange, toucher: ada }),
            expected: {
                state: TouchState.Teammate,
                touchesUsed: 2,
                touchesLeft: 1,
                mayTouch: false,
                mustPlay: bea,
            },
        },
        {
            name: "none left: the ball must cross",
            car: ada,
            referee: record({ touches: 3, countSide: Orange, toucher: bea }),
            expected: {
                state: TouchState.MustCross,
                touchesUsed: 3,
                touchesLeft: 0,
                mayTouch: false,
                mustPlay: null,
            },
        },
        {
            name: "your own third touch: the ball must cross, not the teammate's",
            car: ada,
            referee: record({ touches: 3, countSide: Orange, toucher: ada }),
            expected: {
                state: TouchState.MustCross,
                touchesUsed: 3,
                touchesLeft: 0,
                mayTouch: false,
                mustPlay: null,
            },
        },
        {
            name: "your own third touch, as the teammate reads it",
            car: bea,
            referee: record({ touches: 3, countSide: Orange, toucher: ada }),
            expected: {
                state: TouchState.MustCross,
                touchesUsed: 3,
                mayTouch: false,
                mustPlay: null,
            },
        },
        {
            name: "the other side's ball",
            car: ada,
            referee: record({
                ballSide: Blue,
                touches: 1,
                countSide: Blue,
                toucher: cal,
            }),
            expected: {
                state: TouchState.TheirSide,
                touchesUsed: 1,
                touchesLeft: 2,
                mayTouch: false,
                mustPlay: null,
            },
        },
        {
            name: "the serve held, for the server",
            car: ada,
            referee: record(),
            isServeHeld: true,
            server: ada,
            expected: {
                state: TouchState.Serve,
                touchesUsed: 0,
                mayTouch: true,
                mustPlay: ada,
            },
        },
        {
            name: "the serve held, for anyone else",
            car: cal,
            referee: record(),
            isServeHeld: true,
            server: ada,
            expected: {
                state: TouchState.Serve,
                touchesUsed: 0,
                mayTouch: false,
                mustPlay: ada,
            },
        },
        {
            name: "the serve hit but not across: the serving side may not touch",
            car: bea,
            referee: serveRally({ server: ada, side: Orange, nowSeconds: 0 }),
            expected: {
                state: TouchState.MustCross,
                touchesUsed: 1,
                mayTouch: false,
                mustPlay: null,
            },
        },
    ])("$name", ({ car, referee, isServeHeld, server, expected }) => {
        expect(read(car, referee, { isServeHeld, server })).toMatchObject(
            expected,
        );
    });

    it("counts no limit with the touch limit off", () => {
        const free = { ...rules, touchLimit: false };
        const referee = record({ touches: 5, countSide: Orange, toucher: bea });
        expect(read(ada, referee, { rules: free })).toMatchObject({
            state: TouchState.Yours,
            touchesUsed: 5,
            touchesLeft: null,
            touchesPerSide: null,
            mayTouch: true,
        });
    });

    it("gives the one touch of a one-touch side the last-touch state", () => {
        const one = { ...rules, touchesPerSide: 1 };
        expect(read(ada, record(), { rules: one })).toMatchObject({
            state: TouchState.LastTouch,
            touchesUsed: 0,
            touchesLeft: 1,
            mayTouch: true,
            mustPlay: null,
        });
    });

    it("lets a car touch twice with the double touch fault off", () => {
        const free = { ...rules, doubleTouchFault: false };
        const referee = record({ touches: 1, countSide: Orange, toucher: ada });
        expect(read(ada, referee, { rules: free })).toMatchObject({
            state: TouchState.Yours,
            mayTouch: true,
            mustPlay: null,
        });
    });

    it("locks a car alone on its side out after its own touch", () => {
        const referee = record({ touches: 1, countSide: Orange, toucher: ada });
        expect(read(ada, referee, { teammate: null })).toMatchObject({
            state: TouchState.MustCross,
            mayTouch: false,
            mustPlay: null,
        });
    });

    it("reads the ball over the net after the side's own block as the other side's", () => {
        //  A block over blue's half: the count is orange's, the ball blue's.
        const referee = record({
            ballSide: Blue,
            touches: 0,
            countSide: Orange,
            toucher: null,
        });
        expect(read(ada, referee).state).toBe(TouchState.TheirSide);
        expect(read(cal, referee).state).toBe(TouchState.Fresh);
    });
});

describe("readSideTouches", () => {
    it("counts the touches of the side that holds the ball, and none for the other", () => {
        const referee = record({ touches: 2, countSide: Orange, toucher: bea });
        expect(readSideTouches(referee, Orange)).toBe(2);
        expect(readSideTouches(referee, Blue)).toBe(0);
    });

    it("counts none on a side the ball just reached", () => {
        expect(readSideTouches(record(), Orange)).toBe(0);
    });
});

describe("a rally through the referee", () => {
    /** One tick: `toucher` touches over its own half, or the ball sits at `x`. */
    function tick(
        nowSeconds: number,
        x: number,
        toucher?: string,
    ): TickReading<string> {
        return {
            nowSeconds,
            touch: toucher
                ? {
                      car: toucher,
                      side: sides[toucher] ?? Orange,
                      isBlock: false,
                  }
                : null,
            ball: { x, y: 3, z: 0, speed: 10, isLanded: false },
        };
    }

    it("moves every car's state through the serve, three touches and two crossings", () => {
        const steps: {
            at: TickReading<string> | null;
            states: Record<string, TouchState>;
        }[] = [
            //  Ada serves from orange's half: her side may not touch it again.
            {
                at: null,
                states: {
                    ada: TouchState.MustCross,
                    bea: TouchState.MustCross,
                    cal: TouchState.TheirSide,
                    dee: TouchState.TheirSide,
                },
            },
            //  The serve crosses: blue's side is fresh.
            {
                at: tick(1, 5),
                states: {
                    ada: TouchState.TheirSide,
                    bea: TouchState.TheirSide,
                    cal: TouchState.Fresh,
                    dee: TouchState.Fresh,
                },
            },
            //  Cal digs: dee must play next.
            {
                at: tick(2, 5, cal),
                states: {
                    ada: TouchState.TheirSide,
                    cal: TouchState.Teammate,
                    dee: TouchState.Yours,
                },
            },
            //  Dee sets: one touch left, cal's.
            {
                at: tick(3, 5, dee),
                states: { cal: TouchState.LastTouch, dee: TouchState.Teammate },
            },
            //  Cal plays the third: none left for blue.
            {
                at: tick(4, 5, cal),
                states: {
                    cal: TouchState.MustCross,
                    dee: TouchState.MustCross,
                },
            },
            //  It crosses back: orange is fresh again.
            {
                at: tick(5, -5),
                states: {
                    ada: TouchState.Fresh,
                    bea: TouchState.Fresh,
                    cal: TouchState.TheirSide,
                    dee: TouchState.TheirSide,
                },
            },
        ];
        let referee = serveRally<string>({
            server: ada,
            side: Orange,
            nowSeconds: 0,
        });
        for (const { at, states } of steps) {
            if (at) {
                const judged = judgeRally(referee, at, rules);
                expect(judged.call).toBeNull();
                referee = judged.state;
            }
            for (const [car, state] of Object.entries(states))
                expect([car, read(car, referee).state]).toEqual([car, state]);
        }
        //  The crossing reset blue's count: only orange's pips show, unlit.
        expect(readSideTouches(referee, Blue)).toBe(0);
        expect(readSideTouches(referee, Orange)).toBe(0);
        expect(read(cal, referee).mustPlay).toBeNull();
    });
});
