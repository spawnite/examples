// @vitest-environment node
import type { Entity } from "@spawnite/engine/core";
import { Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { HitGrade } from "../../../src/ball/hitRule";
import { HitTier } from "../../../src/ball/hitTier";
import { tuningDefaults, type Tuning } from "../../../src/tuning/defaults";
import { FlashKind, takeRumble } from "../../../src/views/ball/hitFlashes";
import { readFlightGlow } from "../../../src/views/ball/hitLook";
import {
    createHitWatch,
    isContactOwned,
    readBallFlame,
    readFlame,
    createFlameScan,
    scanFlameWindow,
    readHitLook,
    watchGuess,
    watchRoomHit,
    watchRoomLaunch,
    type FlameRecord,
    type FlameState,
    type FlashedHit,
    type HitWatch,
} from "../../../src/views/ball/hitWatch";

//  What a page makes of a hit's guess, its room word and its launch, and
//  whether the flight's flame burns at a drawn moment. Each row plays its
//  facts with the room's events in every order they can arrive, and reads
//  the same answer from each.

const ball = 101 as unknown as Entity;
const ada = 1 as unknown as Entity;
const bea = 2 as unknown as Entity;
//  The glows' base lives, which the rows' times read: the life's share
//  has its own row.
const tuning = { ...tuningDefaults, hitEffectLife: 1 };
const tickSeconds = 1 / 60;
const gravity = new Vector3(0, -9.81, 0);
const radius = tuningDefaults.ballRadius;

/** A hit by `car` that made launch `launch`, as hard as `strength`: a
 *  closing speed and a leave speed of that many metres a second. */
function hit(car: Entity, launch: number, strength: number): FlashedHit {
    return {
        car,
        grade: HitGrade.Good,
        fromLaunch: launch - 1,
        launch,
        setTier: "",
        closingSpeed: strength,
        speed: strength,
        timing: 0,
    };
}

/** The ball's launch of count `launches` at `seconds` from 2 m up with
 *  `velocity`. */
function launch(
    launches: number,
    velocity: [number, number, number],
    seconds = 1,
): FlameRecord {
    return {
        atSeconds: seconds,
        position: new Vector3(0, 2, 0),
        velocity: new Vector3(...velocity),
        gravity,
        held: false,
        launches,
    };
}

/** `record`'s flight with no drag, landing where it comes down to the
 *  sand. */
function flyer(record: FlameRecord) {
    const { position: p, velocity: v } = record;
    const fall = -record.gravity.y;
    //  The moment its lowest point meets the sand, coming down.
    const drop = p.y - radius;
    const landsAfter = (v.y + Math.sqrt(v.y * v.y + 2 * fall * drop)) / fall;
    return (seconds: number): FlameState => {
        const after = seconds - record.atSeconds;
        const landedAtSeconds =
            after >= landsAfter ? record.atSeconds + landsAfter : null;
        return {
            velocity: landedAtSeconds
                ? new Vector3()
                : new Vector3(v.x, v.y - fall * Math.max(after, 0), v.z),
            landedAtSeconds,
            isHeld: false,
        };
    };
}

/** `record`'s whole window, read through a moment long after it. */
function windowOf(record: FlameRecord, through = 100) {
    return scanFlameWindow(
        createFlameScan(),
        record,
        flyer(record),
        { trailSpeed: tuning.ballTrailSpeed, tickSeconds },
        through,
    );
}

/** A fact the page hears, a hit's when the ball's drawn clock reaches
 *  `at`, before the first draw where left out. */
type Fact =
    | {
          guess: FlashedHit;
          contested?: boolean;
          flight?: FlameRecord;
          at?: number;
      }
    | { room: FlashedHit; at?: number }
    | { launched: FlameRecord; at?: number };

function hear(watch: HitWatch, fact: Fact, lookTuning: Tuning = tuning) {
    const context = { courtBall: ball, tuning: lookTuning, side: null };
    if ("guess" in fact)
        return watchGuess(watch, ball, fact.guess, {
            ...context,
            flight: fact.flight ?? launch(fact.guess.launch, [17, 3, 0]),
            isContested: () => fact.contested ?? false,
        });
    if ("room" in fact)
        return watchRoomHit(watch, ball, fact.room, {
            ...context,
            flight: undefined,
        });
    return watchRoomLaunch(watch, ball, fact.launched);
}

/** Every order of `items`. */
function orders<Item>(items: readonly Item[]): Item[][] {
    if (items.length <= 1) return [[...items]];
    return items.flatMap((item, index) =>
        orders([...items.slice(0, index), ...items.slice(index + 1)]).map(
            (rest) => [item, ...rest],
        ),
    );
}

/** A flight the page draws until the drawn second `until`. */
interface Draw {
    record: FlameRecord;
    until: number;
}

/** The flame on the last of `flights` at `drawnSeconds`: the page draws
 *  each tick from the first flight's launch, each flight until its
 *  `until`, after hearing `first` in order, then `unordered` in each order,
 *  each fact once the drawn clock reaches its `at`. Its launch, heat and
 *  tier, or null, the same from every order. */
function readBurning(
    first: readonly Fact[],
    unordered: readonly Fact[],
    flights: FlameRecord | readonly Draw[],
    drawnSeconds: number,
    lookTuning: Tuning = tuning,
) {
    const draws: readonly Draw[] =
        "launches" in flights
            ? [{ record: flights, until: drawnSeconds }]
            : flights;
    const windows = draws.map(({ record }) => windowOf(record));
    const start = draws[0]?.record.atSeconds ?? drawnSeconds;
    const ticks = Math.round((drawnSeconds - start) * 60);
    const answers = orders(unordered).map((order) => {
        const watch = createHitWatch(null);
        const facts = [...first, ...order];
        const heard = new Set<Fact>();
        let flame: ReturnType<typeof readFlame> = null;
        for (let tick = 0; tick <= ticks; tick++) {
            const seconds = tick === ticks ? drawnSeconds : start + tick / 60;
            for (const fact of facts)
                if (!heard.has(fact) && (fact.at ?? -Infinity) <= seconds) {
                    heard.add(fact);
                    hear(watch, fact, lookTuning);
                }
            const found = draws.findIndex(({ until }) => seconds <= until);
            const at = found < 0 ? draws.length - 1 : found;
            const draw = draws[at] ?? draws[0];
            if (!draw) break;
            flame = readFlame(
                watch,
                ball,
                draw.record,
                windows[at] ?? windowOf(draw.record),
                seconds,
            );
        }
        return flame
            ? { launch: flame.launch, heat: flame.heat, tier: flame.tier }
            : null;
    });
    for (const answer of answers) expect(answer).toEqual(answers[0]);
    return answers[0];
}

/** The heat the room's numbers give `word`. */
const heatOf = (word: FlashedHit) => readHitLook(word, tuning).heat;
/** The flame `word` burns on launch `launch`: the room's heat and tier. */
const burnOf = (launch: number, word: FlashedHit) => {
    const { heat, tier } = readHitLook(word, tuning);
    return { launch, heat, tier };
};

describe("a hit's flame under prediction, in every order of the room's events", () => {
    it("burns with the room's heat where the room accepts the guess", () => {
        const guess = hit(ada, 4, 17);
        const word = { ...guess, closingSpeed: 20 };
        const record = launch(4, [17, 3, 0]);
        expect(
            readBurning(
                [{ guess }],
                [{ room: word }, { launched: record }],
                record,
                1.05,
            ),
        ).toEqual(burnOf(4, word));
    });

    it("burns on the corrected flight where the room's launch corrects the guess", () => {
        const word = hit(ada, 4, 17);
        const corrected = launch(4, [17, 3, 0]);
        expect(
            readBurning(
                [{ guess: hit(ada, 4, 12), flight: launch(4, [12, 2, 0]) }],
                [{ room: word }, { launched: corrected }],
                corrected,
                1.05,
            ),
        ).toEqual(burnOf(4, word));
    });

    it("burns where the room raises a light guess past the medium cut, after the guessed path had landed", () => {
        const light = tuning.hitMediumStrength - 0.1;
        //  The guessed path lands about 0.3 s in, the corrected one rises.
        const guessed = launch(4, [light, -6, 0]);
        const corrected = launch(4, [9, 6, 0]);
        //  Heavy, so its glow outlasts the guessed path's landing.
        const word = hit(ada, 4, tuning.hitHeavyStrength + 1);
        expect(
            readBurning(
                [{ guess: hit(ada, 4, light), flight: guessed }],
                [{ room: word }, { launched: corrected }],
                corrected,
                1.4,
            ),
        ).toEqual(burnOf(4, word));
    });

    it("burns at the room's medium tier where the room raises a light guess, after the guessed path had landed, and is gone by 0.45 s", () => {
        const light = tuning.hitMediumStrength - 0.1;
        const guessed = launch(4, [light, -6, 0]);
        const corrected = launch(4, [9, 6, 0]);
        const word = hit(ada, 4, tuning.hitMediumStrength + 1);
        const at = (seconds: number) =>
            readBurning(
                [{ guess: hit(ada, 4, light), flight: guessed }],
                [{ room: word }, { launched: corrected }],
                corrected,
                seconds,
            );
        expect(at(1.2)).toEqual(burnOf(4, word));
        expect(at(1.2)?.tier).toBe(HitTier.Medium);
        expect(at(1.45)).toBeNull();
    });

    it("burns at the room's tier where the room moves a guess across the heavy cut, on the same flight and a corrected one", () => {
        const medium = tuning.hitMediumStrength + 1;
        const heavy = tuning.hitHeavyStrength + 2;
        const record = launch(4, [17, 3, 0]);
        const corrected = launch(4, [18, 4, 0]);
        for (const [guessed, said, tier] of [
            [medium, heavy, HitTier.Heavy],
            [heavy, medium, HitTier.Medium],
        ] as const)
            for (const [flight, flown] of [
                [record, record],
                [launch(4, [12, 2, 0]), corrected],
            ]) {
                const word = hit(ada, 4, said);
                const burning = readBurning(
                    [{ guess: hit(ada, 4, guessed), flight }],
                    [{ room: word }, { launched: flown }],
                    flown,
                    1.05,
                );
                expect(burning).toEqual(burnOf(4, word));
                expect(burning?.tier).toBe(tier);
            }
    });

    it("burns a medium hit's glow no longer than its 0.42 s, where a heavy one's burns on", () => {
        const record = launch(4, [17, 3, 0]);
        const at = (strength: number, seconds: number) =>
            readBurning(
                [{ guess: hit(ada, 4, strength), flight: record }],
                [{ room: hit(ada, 4, strength) }, { launched: record }],
                record,
                seconds,
            );
        const medium = tuning.hitMediumStrength + 1;
        expect(at(medium, 1.4)?.tier).toBe(HitTier.Medium);
        expect(at(medium, 1.45)).toBeNull();
        expect(at(tuning.hitHeavyStrength + 2, 1.45)?.tier).toBe(HitTier.Heavy);
    });

    it("burns a medium hit's glow for the tuning's share of its life", () => {
        const record = launch(4, [17, 3, 0]);
        const medium = tuning.hitMediumStrength + 1;
        const at = (hitEffectLife: number, seconds: number) =>
            readBurning(
                [{ guess: hit(ada, 4, medium), flight: record }],
                [{ room: hit(ada, 4, medium) }, { launched: record }],
                record,
                seconds,
                { ...tuning, hitEffectLife },
            );
        expect(at(1, 1.45)).toBeNull();
        expect(at(1.5, 1.45)?.tier).toBe(HitTier.Medium);
        expect(at(1.5, 1.65)).toBeNull();
    });

    it("burns no flame where the room drops a guess under the medium cut", () => {
        const record = launch(4, [17, 3, 0]);
        expect(
            readBurning(
                [{ guess: hit(ada, 4, tuning.hitMediumStrength + 0.5) }],
                [
                    { room: hit(ada, 4, tuning.hitMediumStrength - 0.5) },
                    { launched: record },
                ],
                record,
                1.05,
            ),
        ).toBeNull();
    });

    it("burns no flame on a contested guess's cue, and the room's hit lights it for either car", () => {
        const record = launch(4, [17, 3, 0]);
        const cue = { guess: hit(ada, 4, 17), contested: true };
        expect(readBurning([cue], [], record, 1.05)).toBeNull();
        for (const car of [ada, bea])
            expect(
                readBurning(
                    [cue],
                    [{ room: hit(car, 4, 17) }, { launched: record }],
                    record,
                    1.05,
                ),
            ).toEqual(burnOf(4, hit(car, 4, 17)));
    });

    it("burns the earlier accepted flight again where the room refuses the page's newer guess, its word early or late", () => {
        const accepted = hit(bea, 4, 17);
        const flight4 = launch(4, [17, 3, 0], 1);
        const guess5 = {
            guess: hit(ada, 5, 17),
            flight: launch(5, [-15, 4, 0], 1.05),
        };
        //  The word for 4 before the guess.
        expect(
            readBurning(
                [{ room: accepted }, { launched: flight4 }, guess5],
                [],
                flight4,
                1.1,
            ),
        ).toEqual(burnOf(4, accepted));
        //  The word for 4 after it, in either order.
        expect(
            readBurning(
                [{ guess: accepted }, guess5],
                [{ room: accepted }, { launched: flight4 }],
                flight4,
                1.1,
            ),
        ).toEqual(burnOf(4, accepted));
    });

    it("leaves the newer hit's flame alone where an older hit's word arrives late", () => {
        const newer = hit(ada, 5, 20);
        const flight5 = launch(5, [20, 3, 0], 1.2);
        expect(
            readBurning(
                [{ guess: newer }],
                [
                    { room: newer },
                    { room: hit(bea, 4, 8) },
                    { launched: flight5 },
                ],
                flight5,
                1.25,
            ),
        ).toEqual(burnOf(5, newer));
    });

    it("lends a refused guess's look to no other launch of the same count, a tick later or seconds later", () => {
        const guess = { guess: hit(ada, 5, 17), flight: launch(5, [17, 3, 0]) };
        const feed = launch(5, [8, 6, 0], 1.0167);
        expect(
            readBurning([guess], [{ launched: feed }], feed, 1.05),
        ).toBeNull();
        const reset = launch(5, [17, 3, 0], 3);
        expect(readBurning([guess], [], reset, 3.05)).toBeNull();
    });

    it("burns the page's own guessed flight until the room says otherwise, and the room's identical launch keeps it", () => {
        const guess = { guess: hit(ada, 4, 17), flight: launch(4, [17, 3, 0]) };
        const record = launch(4, [17, 3, 0]);
        const expected = burnOf(4, hit(ada, 4, 17));
        expect(readBurning([guess], [], record, 1.05)).toEqual(expected);
        expect(
            readBurning([guess], [{ launched: record }], record, 1.05),
        ).toEqual(expected);
    });

    it("waits for the room's word where the room's launch differs from the guess only in its moment or its gravity", () => {
        const guessed = launch(4, [17, 3, 0]);
        for (const corrected of [
            launch(4, [17, 3, 0], 1 + 1 / 60),
            { ...guessed, gravity: new Vector3(0, -8, 0) },
        ])
            expect(
                readBurning(
                    [{ guess: hit(ada, 4, 17), flight: guessed }],
                    [{ launched: corrected }],
                    corrected,
                    1.1,
                ),
            ).toBeNull();
    });

    it("takes no guessed flight where the room confirmed the guess's launch before the page took the guess", () => {
        const confirmed = launch(4, [12, 2, 0]);
        //  The record the page reads when it takes the guess is the room's.
        expect(
            readBurning(
                [
                    { launched: confirmed },
                    { guess: hit(ada, 4, 17), flight: confirmed },
                ],
                [],
                confirmed,
                1.05,
            ),
        ).toBeNull();
    });

    it("waits for the room's word on a hit whose launch the room corrected", () => {
        const corrected = launch(4, [17, 3, 0]);
        expect(
            readBurning(
                [{ guess: hit(ada, 4, 12), flight: launch(4, [12, 2, 0]) }],
                [{ launched: corrected }],
                corrected,
                1.05,
            ),
        ).toBeNull();
    });

    it("lends the room's hit for another car to no guessed flight of the page's", () => {
        const guessed = launch(4, [17, 3, 0]);
        expect(
            readBurning(
                [{ guess: hit(ada, 4, 17), flight: guessed }],
                [{ room: hit(bea, 4, 17) }],
                guessed,
                1.05,
            ),
        ).toBeNull();
    });
});

describe("a flame's window on its flight", () => {
    it("opens at the first tick at the trail's speed and closes at the landing", () => {
        const record = launch(4, [17, 3, 0]);
        const window = windowOf(record);
        expect(window.from).toBe(1);
        const fly = flyer(record);
        expect(fly(window.until).landedAtSeconds).not.toBeNull();
        expect(fly(window.until - tickSeconds).landedAtSeconds).toBeNull();
    });

    it("closes at a lob's first slowdown, so it never lights again as the ball falls from its apex", () => {
        //  Up at 9 m/s and across at 3: under 6 m/s near its apex, about
        //  0.92 s up, and fast again on the way down.
        const record = launch(4, [3, 9, 0]);
        const window = windowOf(record);
        expect(window.from).toBe(1);
        expect(window.until).toBeLessThan(1.92);
        const falling = flyer(record)(2.7);
        expect(falling.landedAtSeconds).toBeNull();
        expect(
            Math.hypot(falling.velocity.x, falling.velocity.y),
        ).toBeGreaterThan(tuning.ballTrailSpeed);
        expect(2.7).toBeGreaterThan(window.until);
    });

    it("reads a long flight to its own landing, with no end of its own", () => {
        //  Gravity at 1 from 22 m up: about 6.5 s in the air, fast across.
        const record = {
            ...launch(4, [10, 0, 0]),
            position: new Vector3(0, 22, 0),
            gravity: new Vector3(0, -1, 0),
        };
        const window = windowOf(record);
        expect(window.until).toBeGreaterThan(7.4);
        expect(flyer(record)(window.until).landedAtSeconds).not.toBeNull();
    });

    it("reads only as far as the drawn moment, then goes on from there", () => {
        const record = launch(4, [17, 3, 0]);
        const scan = createFlameScan();
        const read = (through: number) =>
            scanFlameWindow(
                scan,
                record,
                flyer(record),
                { trailSpeed: tuning.ballTrailSpeed, tickSeconds },
                through,
            );
        expect(read(1.2)).toEqual({ from: 1, until: Infinity });
        expect(read(3).until).toEqual(windowOf(record).until);
    });

    it("reads the engine's whole ticks from a launch on a rounded moment", () => {
        const record = launch(4, [17, 3, 0], 1.0167);
        const read: number[] = [];
        const fly = flyer(record);
        scanFlameWindow(
            createFlameScan(),
            record,
            (seconds) => {
                read.push(seconds);
                return fly(seconds);
            },
            { trailSpeed: tuning.ballTrailSpeed, tickSeconds },
            1.2,
        );
        expect(read[0]).toBeCloseTo(61 / 60, 12);
        for (const seconds of read)
            expect(
                Math.abs(seconds * 60 - Math.round(seconds * 60)),
            ).toBeLessThan(1e-9);
    });

    it("is empty for a held ball and a flight that never reaches the trail's speed", () => {
        const held = { ...launch(4, [17, 3, 0]), held: true };
        const heldWindow = scanFlameWindow(
            createFlameScan(),
            held,
            () => ({
                velocity: new Vector3(),
                landedAtSeconds: null,
                isHeld: true,
            }),
            { trailSpeed: tuning.ballTrailSpeed, tickSeconds },
            100,
        );
        expect(heldWindow.from).toBeGreaterThanOrEqual(heldWindow.until);
        const slow = windowOf(launch(4, [1, -1, 0]));
        expect(slow.from).toBeGreaterThanOrEqual(slow.until);
    });

    it("reads no state of a flight whose launch has no lit look", () => {
        const record = launch(4, [17, 3, 0]);
        let reads = 0;
        const counted = (seconds: number) => {
            reads += 1;
            return flyer(record)(seconds);
        };
        const options = { trailSpeed: tuning.ballTrailSpeed, tickSeconds };
        const read = (watch: HitWatch) =>
            readBallFlame(
                watch,
                ball,
                record,
                createFlameScan(),
                counted,
                options,
                1.2,
            );
        const light = createHitWatch(null);
        hear(light, { guess: hit(ada, 4, tuning.hitMediumStrength - 1) });
        expect(read(light)).toBeNull();
        expect(read(createHitWatch(null))).toBeNull();
        expect(reads).toBe(0);
        //  A refused heavy guess's look, lit, on another flight of its
        //  count.
        const stale = createHitWatch(null);
        hear(stale, { guess: hit(ada, 4, 17), flight: launch(4, [8, 6, 0]) });
        expect(read(stale)).toBeNull();
        expect(reads).toBe(0);
        const lit = createHitWatch(null);
        hear(lit, { guess: hit(ada, 4, 17) });
        expect(read(lit)).not.toBeNull();
        expect(reads).toBeGreaterThan(0);
    });

    it("burns inside the window alone", () => {
        const watch = createHitWatch(null);
        const record = launch(4, [17, 3, 0]);
        hear(watch, { guess: hit(ada, 4, 17) });
        const window = windowOf(record);
        expect(readFlame(watch, ball, record, window, 0.99)).toBeNull();
        expect(readFlame(watch, ball, record, window, 1.2)).not.toBeNull();
        expect(readFlame(watch, ball, record, window, window.until)).toBeNull();
        expect(
            readFlame(watch, ball, { ...record, held: true }, window, 1.2),
        ).toBeNull();
    });

    it("burns for the glow's life from the window's start alone, easing out at its end", () => {
        //  Gravity at 1 from 22 m up: a long flight, fast to its landing.
        const record = {
            ...launch(4, [20, 0, 0]),
            position: new Vector3(0, 22, 0),
            gravity: new Vector3(0, -1, 0),
        };
        const window = windowOf(record);
        const watch = createHitWatch(null);
        const guess = hit(ada, 4, 17);
        hear(watch, { guess, flight: record });
        const { heat, tier } = readHitLook(guess, tuning);
        const life = readFlightGlow(heat, tier).lifeSeconds;
        const at = (seconds: number) =>
            readFlame(watch, ball, record, window, seconds);
        //  The page draws the flight from its launch.
        at(record.atSeconds);
        expect(window.until).toBeGreaterThan(window.from + 5);
        expect(at(window.from + 0.1)?.glow).toBe(1);
        const fading = at(window.from + life - 0.1)?.glow ?? 0;
        expect(fading).toBeGreaterThan(0);
        expect(fading).toBeLessThan(1);
        expect(at(window.from + life + 1e-6)).toBeNull();
        expect(at(window.from + 3)).toBeNull();
    });

    it("plays the guess's contact once, and the room's word for it none", () => {
        const watch = createHitWatch(null);
        const guess = hit(ada, 4, 17);
        expect(hear(watch, { guess })).toBe(FlashKind.Full);
        expect(hear(watch, { room: guess })).toBe(false);
    });
    it("plays a real hit's contact and burns its flame where it follows a refused guess on the same launch", () => {
        //  The room refused the first guess, so the page's ball flew
        //  launch 3 on with the guess's record still drawn, and Ada met it
        //  again.
        const refused = hit(ada, 4, 17);
        const again = hit(ada, 4, 15);
        const flight = launch(4, [15, 4, 0], 1.1);
        const facts: Fact[] = [
            { guess: refused, flight: launch(4, [17, 3, 0]) },
            { guess: refused, flight: launch(3, [-5, 2, 0], 0.5) },
            { guess: again, flight },
        ];
        const watch = createHitWatch(null);
        expect(facts.map((fact) => hear(watch, fact))).toEqual([
            FlashKind.Full,
            FlashKind.None,
            FlashKind.Full,
        ]);
        expect(
            readFlame(watch, ball, flight, windowOf(flight), 1.15)?.heat,
        ).toBe(heatOf(again));
        expect(
            readBurning(
                facts,
                [{ room: again }, { launched: flight }],
                flight,
                1.15,
            ),
        ).toEqual(burnOf(4, again));
        expect(hear(watch, { room: again })).toBe(false);
    });

    it("rumbles once for a real heavy hit after a refused light guess on the same launch", () => {
        const light = hit(ada, 4, tuning.hitMediumStrength - 1);
        const heavy = hit(ada, 4, tuning.hitHeavyStrength + 1);
        const watch = createHitWatch(null);
        hear(watch, { guess: light });
        expect(takeRumble(watch.rumbled, ball, light, ada)).toBe(true);
        hear(watch, { guess: light, flight: launch(3, [-5, 2, 0], 0.5) });
        expect(hear(watch, { guess: heavy })).toBe(FlashKind.Full);
        expect(takeRumble(watch.rumbled, ball, heavy, ada)).toBe(true);
        expect(takeRumble(watch.rumbled, ball, heavy, ada)).toBe(false);
    });

    it("burns on a re-predicted guess's moved flight with no second contact", () => {
        //  A correction re-ran Ada's hit a tick later on a moved flight.
        const first = hit(ada, 4, 17);
        const rerun = hit(ada, 4, 17);
        const moved = launch(4, [16.5, 3.2, 0], 1 + tickSeconds);
        const watch = createHitWatch(null);
        hear(watch, { guess: first, flight: launch(4, [17, 3, 0], 1) });
        expect(hear(watch, { guess: rerun, flight: moved })).toBe(
            FlashKind.None,
        );
        expect(
            readFlame(watch, ball, moved, windowOf(moved), 1.1),
        ).not.toBeNull();
    });
});

describe("how long a hit's glow lasts from when it first burns", () => {
    const medium = tuningDefaults.hitMediumStrength + 1;
    const light = tuningDefaults.hitMediumStrength - 1;
    const record = launch(4, [9, 6, 0]);
    const guessed = { guess: hit(ada, 4, medium), flight: record, at: 1 };
    const confirmed = { room: hit(ada, 4, medium), at: 1.3 };
    /** A refused guess on launch 4, the ball fallen back to launch 3 at
     *  1.1, and Ada's next hit on launch 4 making `again` from 1.2, which
     *  the page hears at 1.3 on its drawn clock. */
    const refused = launch(4, [17, 3, 0]);
    const fallen = launch(3, [-5, 2, 0], 0.5);
    const again = launch(4, [9, 6, 0], 1.2);
    //  Each row: what the page hears, the flights it draws, and a moment
    //  where the medium glow still shows and one where it is gone, 0.42 s
    //  after the hit first burns.
    const rows: {
        name: string;
        first: readonly Fact[];
        facts: readonly Fact[];
        flights: FlameRecord | readonly Draw[];
        shows: number;
        gone: number;
    }[] = [
        {
            name: "the room's word heard late burns its whole life from then",
            first: [],
            facts: [confirmed, { launched: record }],
            flights: record,
            shows: 1.65,
            gone: 1.75,
        },
        {
            name: "a word landing while the drawn clock lags counts on the drawn clock",
            first: [],
            facts: [{ ...confirmed, at: 1.15 }, { launched: record }],
            flights: record,
            shows: 1.5,
            gone: 1.6,
        },
        {
            name: "the room's word on the guess keeps the guess's first burn",
            first: [guessed],
            facts: [confirmed, { launched: record }],
            flights: record,
            shows: 1.4,
            gone: 1.45,
        },
        ...(
            [
                ["within rounding", [9.005, 6, 0]],
                ["by a long way", [12, 4, 0]],
            ] satisfies [string, [number, number, number]][]
        ).map(([how, velocity]) => {
            const corrected = launch(4, velocity);
            return {
                name: `the room's correction of the same car's hit ${how} keeps its first burn`,
                first: [guessed],
                facts: [confirmed, { launched: corrected, at: 1.3 }],
                flights: [
                    { record, until: 1.29 },
                    { record: corrected, until: 2 },
                ],
                shows: 1.4,
                gone: 1.45,
            };
        }),
        {
            name: "another car's hit burns its own from the room's word",
            first: [guessed],
            facts: [
                { room: hit(bea, 4, medium), at: 1.3 },
                { launched: record },
            ],
            flights: record,
            shows: 1.65,
            gone: 1.75,
        },
        {
            name: "a contested cue, which lit nothing, burns from the room's word",
            first: [{ ...guessed, contested: true }],
            facts: [confirmed, { launched: record }],
            flights: record,
            shows: 1.65,
            gone: 1.75,
        },
        {
            name: "a light touch made medium by the room burns from the room's word",
            first: [{ ...guessed, guess: hit(ada, 4, light) }],
            facts: [confirmed, { launched: record }],
            flights: record,
            shows: 1.65,
            gone: 1.75,
        },
        {
            name: "the same car's next hit after a refused guess burns its own",
            first: [
                { guess: hit(ada, 4, medium), flight: refused, at: 1 },
                { guess: hit(ada, 4, medium), flight: fallen, at: 1.1 },
                { guess: hit(ada, 4, medium), flight: again, at: 1.3 },
            ],
            facts: [],
            flights: [
                { record: refused, until: 1.09 },
                { record: fallen, until: 1.19 },
                { record: again, until: 2 },
            ],
            shows: 1.65,
            gone: 1.75,
        },
    ];

    it.each(rows)("$name", ({ first, facts, flights, shows, gone }) => {
        expect(readBurning(first, facts, flights, shows)?.tier).toBe(
            HitTier.Medium,
        );
        expect(readBurning(first, facts, flights, gone)).toBeNull();
    });

    it("counts from the first draw inside the window, where the drawn clock jumps over its start", () => {
        const watch = createHitWatch(null);
        hear(watch, { room: hit(ada, 4, medium) });
        hear(watch, { launched: record });
        const at = (seconds: number) =>
            readFlame(watch, ball, record, windowOf(record), seconds);
        expect(at(0.98)).toBeNull();
        expect(at(1.3)?.glow).toBe(1);
        expect(at(1.65)?.tier).toBe(HitTier.Medium);
        expect(at(1.75)).toBeNull();
    });
});

describe("which flight a hit's contact belongs to", () => {
    /** Whether the contact `ada` struck on launch `launchCount` belongs to
     *  `record` after the page hears `first`, then `unordered` in each
     *  order, the same from every order. */
    function readOwned(
        first: readonly Fact[],
        unordered: readonly Fact[],
        record: FlameRecord,
        launchCount = record.launches,
    ) {
        const answers = orders(unordered).map((order) => {
            const watch = createHitWatch(null);
            for (const fact of [...first, ...order]) hear(watch, fact);
            return isContactOwned(watch, ball, record, {
                car: ada,
                launch: launchCount,
            });
        });
        for (const answer of answers) expect(answer).toBe(answers[0]);
        return answers[0];
    }

    it("belongs to the guess's own flight, and to the room's identical launch", () => {
        const record = launch(4, [17, 3, 0]);
        const guess = { guess: hit(ada, 4, 17), flight: record };
        expect(readOwned([guess], [], record)).toBe(true);
        expect(readOwned([guess], [{ launched: record }], record)).toBe(true);
    });

    it("belongs to no other launch of the same count that replaces a refused guess", () => {
        const guess = { guess: hit(ada, 5, 17), flight: launch(5, [17, 3, 0]) };
        const feed = launch(5, [8, 6, 0], 1.0167);
        expect(readOwned([guess], [{ launched: feed }], feed)).toBe(false);
    });

    it("belongs to the room's corrected flight once the room gives the hit to the same car, its word early or late", () => {
        const guess = { guess: hit(ada, 4, 12), flight: launch(4, [12, 2, 0]) };
        const corrected = launch(4, [17, 3, 0]);
        expect(
            readOwned(
                [guess],
                [{ room: hit(ada, 4, 17) }, { launched: corrected }],
                corrected,
            ),
        ).toBe(true);
        expect(
            readOwned(
                [guess],
                [{ room: hit(bea, 4, 17) }, { launched: corrected }],
                corrected,
            ),
        ).toBe(false);
    });

    it("belongs to no later launch, a reset's or a new hit's", () => {
        const record = launch(4, [17, 3, 0]);
        const guess = { guess: hit(ada, 4, 17), flight: record };
        const later = launch(5, [17, 3, 0], 2);
        expect(readOwned([guess], [{ launched: later }], later, 4)).toBe(false);
    });
});
