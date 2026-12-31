// @vitest-environment node
import { Matrix4, Quaternion, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import {
    decideSetPress,
    isClearOfNet,
    isRiseIntoCar,
    readSetApex,
    keepSetSpend,
    readPossessionKey,
    readSetTier,
    readSlowFeed,
    SetRefusal,
    SetTier,
    solveSet,
    traceSetFlight,
    type SetCourt,
    type SetPress,
} from "../../src/ball/set";
import { readCarBox } from "../../src/ball/contact";
import { readFlightApex } from "../../src/bots/machine";
import { RallyPhase } from "../../src/ball/ball";
import {
    isInsideCourtVolume,
    readArenaNumbers,
    readBallFacetPlanes,
    type FacetPlane,
} from "../../src/arena/dimensions";
import { buildArenaSurface } from "../../src/arena/surface";
import { Side } from "../../src/rules/sides";
import { pinnedCourtTuning } from "../arena/pinnedCourt";
import { tuningDefaults } from "../../src/tuning/defaults";

//  The set's own rule as pure functions: the tier from the dome, the press's
//  refusals in their order, the apex, a rise over the ball under the roof, and the
//  launch that reaches it and stays on the setter's side.

//  The court the cars below stand in, by the walls, bevels and roof, with
//  the set's numbers the rule's cases are written in: a loose set that
//  keeps 30% of its speed across shows the cuts the rule makes.
const tuning = {
    ...pinnedCourtTuning,
    setReach: 3,
    setCleanReach: 1.5,
    setRise: 6.5,
    setLooseRise: 4.5,
    setLooseKeep: 0.3,
};
const tickSeconds = 1 / 60;
const court: SetCourt = {
    gravity: tuning.ballGravity,
    drag: tuning.ballDrag,
    radius: tuning.ballRadius,
    halfLength: tuning.arenaLength / 2,
    halfWidth: tuning.arenaWidth / 2,
    cornerCut: tuning.cornerCut,
    topEdge: tuning.topEdge,
    netThickness: tuning.netThickness,
    roofHeight: tuning.roofHeight,
    tickSeconds,
};

describe("the set on the reference court", () => {
    const defaults = pinnedCourtTuning;
    const dome = {
        ...tuningDefaults,
        ballRadius: 1.15,
        setReach: 1.5,
        setCleanReach: 1,
        setHeightFactor: 1.45,
    };

    it.each([
        [2.15, 0, SetTier.Clean],
        [2.16, 0, SetTier.Loose],
        [2.65, 0, SetTier.Loose],
        [2.66, 0, null],
        [0, 2.6, SetTier.Clean],
        [0, 2.61, SetTier.Loose],
        [0, 3.32, SetTier.Loose],
        [0, 3.33, null],
        [1.59, 2.65, SetTier.Loose],
        [1.59, 2.67, null],
        [0, -0.01, null],
        [25, 0, null],
    ])(
        "a center %f m across and %f m above the roof gives %s",
        (across, height, tier) => {
            expect(readSetTier(across, height, dome)).toBe(tier);
        },
    );

    it.each([
        [SetTier.Clean, 11],
        [SetTier.Loose, 9],
    ])(
        "rises straight up from a %s set pressed at 2.5 m to %f m",
        (tier, height) => {
            const set = solveSet(
                {
                    position: { x: -12, y: 2.5, z: 0 },
                    velocity: { x: -8, y: -5, z: 4 },
                    tier,
                    sideSign: -1,
                },
                court,
                defaults,
            );
            expect(set.velocity.x).toBe(0);
            expect(set.velocity.z).toBe(0);
            expect(set.apex).toBeCloseTo(height, 2);
        },
    );
});

describe("the set's tier", () => {
    it.each([1, 2, 3])(
        "adds the reach times %f above one ball radius",
        (setHeightFactor) => {
            const changed = { ...tuning, setHeightFactor };
            const top = tuning.ballRadius + setHeightFactor * tuning.setReach;
            expect(readSetTier(0, top, changed)).toBe(SetTier.Loose);
            expect(readSetTier(0, top + 0.01, changed)).toBeNull();
            expect(readSetTier(2.4, 0, changed)).toBe(SetTier.Clean);
            expect(readSetTier(2.41, 0, changed)).toBe(SetTier.Loose);
        },
    );
});

/** A ready press on a slow ball in clean reach, which each row changes. */
const ready: SetPress = {
    nowSeconds: 10,
    readyAtSeconds: 0,
    isDead: false,
    isUnseated: false,
    isOthersServe: false,
    isSideSpent: false,
    isAtNet: false,
    isIntoCar: false,
    tier: SetTier.Clean,
    ballSpeed: 5,
};

describe("a set press", () => {
    it.each<[string, Partial<SetPress>, ReturnType<typeof decideSetPress>]>([
        ["sets a slow ball in clean reach", {}, { tier: SetTier.Clean }],
        [
            "sets a slow ball in loose reach",
            { tier: SetTier.Loose },
            { tier: SetTier.Loose },
        ],
        [
            "takes a ball at the fastest speed",
            { ballSpeed: 20 },
            { tier: SetTier.Clean },
        ],
        [
            "is refused while the set cools, with no new cooldown",
            { readyAtSeconds: 10.5 },
            { refusal: SetRefusal.SetCooling, isWhiff: false },
        ],
        [
            "is refused on a dead ball with no whiff",
            { isDead: true, tier: null },
            { refusal: SetRefusal.DeadBall, isWhiff: false },
        ],
        [
            "is refused with no whiff for a car the match did not seat",
            { isUnseated: true, isOthersServe: true, tier: null },
            { refusal: SetRefusal.NotInMatch, isWhiff: false },
        ],
        [
            "is refused with no whiff on a serve that is another car's",
            { isOthersServe: true },
            { refusal: SetRefusal.HeldServe, isWhiff: false },
        ],
        [
            "is refused with no whiff on another car's serve, even out of reach",
            { isOthersServe: true, tier: null },
            { refusal: SetRefusal.HeldServe, isWhiff: false },
        ],
        [
            "sets the held serve for its own server, a still ball",
            { ballSpeed: 0 },
            { tier: SetTier.Clean },
        ],
        [
            "is refused with no whiff once the side has set, even out of reach",
            { isSideSpent: true, tier: null },
            { refusal: SetRefusal.SideSetSpent, isWhiff: false },
        ],
        [
            "whiffs with no ball in reach",
            { tier: null },
            { refusal: SetRefusal.OutOfReach, isWhiff: true },
        ],
        [
            "whiffs on a ball across the net or over its top",
            { isAtNet: true },
            { refusal: SetRefusal.OutOfReach, isWhiff: true },
        ],
        [
            "whiffs on a ball whose set would rise into the setter's car",
            { isIntoCar: true },
            { refusal: SetRefusal.OutOfReach, isWhiff: true },
        ],
        [
            "whiffs on a ball too fast",
            { ballSpeed: 20.5 },
            { refusal: SetRefusal.BallTooFast, isWhiff: true },
        ],
        [
            "names the reach before the speed",
            { tier: null, ballSpeed: 30 },
            { refusal: SetRefusal.OutOfReach, isWhiff: true },
        ],
    ])("%s", (_name, change, decision) => {
        expect(decideSetPress({ ...ready, ...change }, tuning)).toEqual(
            decision,
        );
    });
});

/** The default court, as the room builds it. */
const defaultNumbers = readArenaNumbers(tuningDefaults);
const defaultCourt: SetCourt = {
    gravity: tuningDefaults.ballGravity,
    drag: tuningDefaults.ballDrag,
    radius: tuningDefaults.ballRadius,
    halfLength: tuningDefaults.arenaLength / 2,
    halfWidth: tuningDefaults.arenaWidth / 2,
    cornerCut: tuningDefaults.cornerCut,
    topEdge: tuningDefaults.topEdge,
    netThickness: tuningDefaults.netThickness,
    roofHeight: tuningDefaults.roofHeight,
    tickSeconds,
    surface: buildArenaSurface(defaultNumbers),
    facets: readBallFacetPlanes(defaultNumbers),
};

/** The setter's box, as the room reads it. */
const carBox = readCarBox();
const carAt = new Vector3(0, 8, 0);
const level = new Quaternion();
/** The car's world pose turned by `turn`: where the box's centre stands. */
const readBoxCentre = (turn: Quaternion) =>
    new Vector3().copy(carBox.centre).applyQuaternion(turn).add(carAt);
/** The belly's height, and the nose's distance ahead of the car's centre
 *  (forward is -z), on a level car. */
const belly = carAt.y + carBox.centre.y - carBox.halves[1];
const nose = -carBox.centre.z + carBox.halves[2];
const pitchedUp = new Quaternion().setFromAxisAngle(
    new Vector3(1, 0, 0),
    Math.PI / 6,
);
const upsideDown = new Quaternion().setFromAxisAngle(
    new Vector3(0, 0, 1),
    Math.PI,
);
//  On the +x wall: its roof faces the court, -x, and its nose points up.
const onWall = new Quaternion().setFromRotationMatrix(
    new Matrix4().makeBasis(
        new Vector3(0, 0, 1),
        new Vector3(-1, 0, 0),
        new Vector3(0, -1, 0),
    ),
);
/** A car at rest on the sand, its centre at the wheels' height. */
const onSand = new Vector3(0, 0.45, 0);
// The nose offsets below measure millimetre grazes with this sphere.
const radius = 1.15;
const rise = tuningDefaults.setRise;

describe("a set that would rise into the setter's own car", () => {
    it.each<[string, Vector3, Quaternion, Vector3, boolean]>([
        [
            "under the belly, 0.3 m down",
            carAt,
            level,
            new Vector3(0, belly - radius - 0.3, 0),
            true,
        ],
        [
            "under the belly, 4.5 m down",
            carAt,
            level,
            new Vector3(0, belly - radius - 4.5, 0),
            true,
        ],
        [
            "below the nose, its centre 0.5 m ahead of it",
            carAt,
            level,
            new Vector3(0, belly - radius - 1.5, -nose - 0.5),
            true,
        ],
        [
            "below and 1.5 m ahead of the nose",
            carAt,
            level,
            new Vector3(0, belly - radius - 1.5, -nose - 1.5),
            false,
        ],
        [
            "beside the car and below it, clear of its side",
            carAt,
            level,
            new Vector3(carBox.halves[0] + radius + 0.05, belly - 2, 0),
            false,
        ],
        [
            "over the roof",
            carAt,
            level,
            new Vector3(0, belly + 2 * carBox.halves[1] + radius + 0.5, 0),
            false,
        ],
        [
            "under a car pitched 30° nose up",
            carAt,
            pitchedUp,
            readBoxCentre(pitchedUp).add(new Vector3(0, -2.5, 0)),
            true,
        ],
        [
            "beside a car pitched 30° nose up",
            carAt,
            pitchedUp,
            readBoxCentre(pitchedUp).add(new Vector3(2, -1.5, 0)),
            false,
        ],
        [
            "under an upside-down car's roof",
            carAt,
            upsideDown,
            readBoxCentre(upsideDown).add(new Vector3(0, -2, 0)),
            true,
        ],
        [
            "over an upside-down car's wheels",
            carAt,
            upsideDown,
            readBoxCentre(upsideDown).add(new Vector3(0, 2, 0)),
            false,
        ],
        [
            "below a car on a wall, against the wall",
            carAt,
            onWall,
            readBoxCentre(onWall).add(new Vector3(-0.3, -2.5, 0)),
            true,
        ],
        [
            "below a car on a wall and out in the court",
            carAt,
            onWall,
            readBoxCentre(onWall).add(new Vector3(-2.5, -1, 0)),
            false,
        ],
        [
            "on the sand beside a car at rest",
            onSand,
            level,
            new Vector3(0, radius, -nose - 0.2),
            false,
        ],
        [
            "against the side of a car at rest",
            onSand,
            level,
            new Vector3(carBox.halves[0] + radius - 0.02, radius, 0),
            false,
        ],
        [
            "sunk into the roof of a car at rest",
            onSand,
            level,
            new Vector3(
                0,
                onSand.y + carBox.centre.y + carBox.halves[1] + radius - 0.05,
                0,
            ),
            false,
        ],
        //  A ball pressed against the car's side or nose rises along it, as
        //  the launch clears it out first: free to rise, however it sits.
        [
            "3 cm into the nose, its centre level with the car's origin",
            carAt,
            level,
            new Vector3(0, carAt.y, -nose - radius + 0.03),
            false,
        ],
        [
            "3 cm into the side, its centre level with the car's origin",
            carAt,
            level,
            new Vector3(
                carBox.centre.x + carBox.halves[0] + radius - 0.03,
                carAt.y,
                carBox.centre.z,
            ),
            false,
        ],
        [
            "3 cm into the nose at the box's middle",
            carAt,
            level,
            new Vector3(0, carAt.y + carBox.centre.y, -nose - radius + 0.03),
            false,
        ],
        [
            "2 cm into the hood's front edge, met from below its centre line",
            carAt,
            level,
            new Vector3(
                0,
                carAt.y +
                    carBox.centre.y +
                    carBox.halves[1] +
                    (radius - 0.02) / Math.SQRT2,
                -nose - (radius - 0.02) / Math.SQRT2,
            ),
            false,
        ],
        [
            "carried on the roof of a car in the air, 2 cm in",
            carAt,
            level,
            new Vector3(
                0,
                carAt.y + carBox.centre.y + carBox.halves[1] + radius - 0.02,
                carBox.centre.z,
            ),
            false,
        ],
        //  Clear at the press, the rise meets the nose 5 mm deep, and the
        //  contact's sweep finds it closing.
        [
            "47 cm clear below and ahead of the nose, grazing it 5 mm deep",
            new Vector3(-12, 8, 0),
            level,
            new Vector3(-12, 6.864254, -1.886292),
            true,
        ],
        //  Touching, and left at the press by the net's margin, the rise
        //  gains 7.5 mm on the box: more than a graze along its face.
        [
            "touching, the rise gaining 7.5 mm on the box",
            new Vector3(2.863497, 6.115746, 0),
            level,
            new Vector3(1.31, 6, -0.138757),
            true,
        ],
        //  Below the nose's lower edge, the rise meets the nose 15 cm deep.
        [
            "3 cm into the nose's lower edge from below and ahead",
            carAt,
            level,
            (() => {
                const below = 0.5;
                const ahead = Math.sqrt((radius - 0.03) ** 2 - below ** 2);
                return new Vector3(0, belly - below, -nose - ahead);
            })(),
            true,
        ],
    ])("%s", (_name, car, turn, ball, isInto) => {
        expect(isRiseIntoCar(car, turn, ball, radius, rise, carBox)).toBe(
            isInto,
        );
    });
});

describe("the set's apex", () => {
    //  The same rise over the ball wherever it is pressed, low, mid or high,
    //  from the sand or in the air, until the roof less the ball's radius and
    //  the margin, 0.5, caps it.
    it.each([
        ["a clean set from low", 2, SetTier.Clean, 30, 8.5],
        ["a loose set from low", 2, SetTier.Loose, 30, 6.5],
        ["a clean set at mid height", 6, SetTier.Clean, 30, 12.5],
        ["a loose set at mid height", 6, SetTier.Loose, 30, 10.5],
        ["a clean set high in the air", 12, SetTier.Clean, 30, 18.5],
        ["a loose set high in the air", 12, SetTier.Loose, 30, 16.5],
        [
            "the roof caps a set from low",
            2,
            SetTier.Clean,
            9.5,
            9.5 - tuning.ballRadius - 0.5,
        ],
        [
            "the roof caps a set under it, which launches level",
            8,
            SetTier.Clean,
            10,
            10 - tuning.ballRadius - 0.5,
        ],
    ])("%s", (_name, ballY, tier, roof, apex) => {
        expect(readSetApex(ballY, tier, tuning, roof)).toBeCloseTo(apex, 9);
    });

    it.each([SetTier.Clean, SetTier.Loose])(
        "gives a %s set the same pop at any height under the roof",
        (tier) => {
            const rise =
                tier === SetTier.Clean
                    ? tuningDefaults.setRise
                    : tuningDefaults.setLooseRise;
            const solve = (y: number) =>
                solveSet(
                    {
                        position: { x: -8, y, z: 0 },
                        velocity: { x: 2, y: -3, z: 1 },
                        tier,
                        sideSign: -1,
                    },
                    defaultCourt,
                    tuningDefaults,
                );
            const low = solve(2.5);
            for (const y of [1.6, 6, 10, 12]) {
                const set = solve(y);
                expect(set.velocity.y).toBeCloseTo(low.velocity.y, 2);
                expect(set.apex - y).toBeCloseTo(rise, 1);
            }
            //  Near the roof the cap wins, and the pop is smaller.
            const capped = solve(18);
            expect(capped.apex).toBeCloseTo(
                defaultCourt.roofHeight -
                    tuningDefaults.ballRadius -
                    tuningDefaults.setRoofMargin,
                1,
            );
            expect(capped.velocity.y).toBeLessThan(low.velocity.y);
        },
    );
});

describe("a ball clear of the net", () => {
    const radius = tuning.ballRadius;
    const net = tuning.netThickness;
    const clear = radius + net / 2 + 0.05;

    it.each<[string, number, -1 | 1, boolean]>([
        ["at the clearance on orange's side", -clear, -1, true],
        ["at the clearance on blue's side", clear, 1, true],
        ["a centimetre nearer on orange's side", -clear + 0.01, -1, false],
        ["a centimetre nearer on blue's side", clear - 0.01, 1, false],
        ["over the net's top from orange", -0.5, -1, false],
        ["over the net's top from blue", 0.5, 1, false],
        ["on the plane", 0, -1, false],
        ["across the net from orange", 3, -1, false],
        ["across the net from blue", -3, 1, false],
    ])("a ball %s: %s", (_, x, sideSign, isClear) => {
        expect(isClearOfNet(x, sideSign, radius, net)).toBe(isClear);
    });
});

describe("the set's launch", () => {
    it("rises straight up to the clean height whatever the ball's speed across", () => {
        const set = solveSet(
            {
                position: { x: -6, y: 2, z: 1 },
                velocity: { x: 6, y: -8, z: 3 },
                tier: SetTier.Clean,
                sideSign: -1,
            },
            court,
            tuning,
        );
        expect(set.velocity.x).toBe(0);
        expect(set.velocity.z).toBe(0);
        expect(
            readFlightApex(
                2,
                set.velocity,
                court.gravity,
                court.drag,
                tickSeconds,
            ),
        ).toBeCloseTo(8.5, 2);
        expect(set.apex).toBeCloseTo(8.5, 2);
    });

    it("keeps 30% of a loose ball's speed across, away from the net", () => {
        const set = solveSet(
            {
                position: { x: -12, y: 3, z: 0 },
                velocity: { x: -8, y: -5, z: 4 },
                tier: SetTier.Loose,
                sideSign: -1,
            },
            court,
            tuning,
        );
        expect(set.velocity.x).toBeCloseTo(-2.4, 9);
        expect(set.velocity.z).toBeCloseTo(1.2, 9);
        expect(
            readFlightApex(
                3,
                set.velocity,
                court.gravity,
                court.drag,
                tickSeconds,
            ),
        ).toBeCloseTo(3 + tuning.setLooseRise, 2);
    });

    it("cuts a loose ball's speed across toward the net to what keeps it on the setter's side", () => {
        const from = { x: -3, y: 4, z: 0 };
        const set = solveSet(
            {
                position: from,
                //  30% of 10 m/s would carry it over the net in its flight.
                velocity: { x: 10, y: -3, z: 2 },
                tier: SetTier.Loose,
                sideSign: -1,
            },
            court,
            tuning,
        );
        expect(set.velocity.x).toBeGreaterThan(0);
        expect(set.velocity.x).toBeLessThan(3);
        //  The whole speed across is cut, along the net too.
        expect(set.velocity.z / set.velocity.x).toBeCloseTo(0.2, 9);
        const line = court.radius + court.netThickness / 2 + 0.05;
        const path = traceSetFlight(from, set.velocity, court, -1);
        expect(path.nearestToNet).toBeGreaterThanOrEqual(line);
        //  Cut no more than it needs: within a centimetre of the line.
        expect(path.nearestToNet).toBeLessThan(line + 0.01);
        expect(
            readFlightApex(
                4,
                set.velocity,
                court.gravity,
                court.drag,
                tickSeconds,
            ),
        ).toBeCloseTo(4 + tuning.setLooseRise, 2);
    });

    it("cuts a set along the net to what keeps it off a corner wall", () => {
        //  A small court with deep corners: 4.8 m/s along the net reaches
        //  the corner wall.
        const small = {
            ...court,
            halfLength: 16,
            halfWidth: 15,
            cornerCut: 12,
        };
        //  0.6 m clear of the side wall.
        const from = { x: -4, y: 5, z: small.halfWidth - court.radius - 0.6 };
        expect(
            traceSetFlight(from, { x: 0, y: 3, z: 4.8 }, small, -1).touches,
        ).toBe(true);
        const set = solveSet(
            {
                position: from,
                velocity: { x: 0, y: 0, z: 16 },
                tier: SetTier.Loose,
                sideSign: -1,
            },
            small,
            tuning,
        );
        expect(set.velocity.z).toBeGreaterThan(0);
        expect(set.velocity.z).toBeLessThan(4.8);
        expect(traceSetFlight(from, set.velocity, small, -1).touches).toBe(
            false,
        );
    });

    it.each<[string, -1 | 1]>([
        ["orange", -1],
        ["blue", 1],
    ])(
        "keeps a loose set by an end wall and a corner off both, on %s's side",
        (_, sideSign) => {
            //  A small court with deep corners and the whole speed kept:
            //  18 m/s into the end wall beside the corner wall.
            const small = {
                ...court,
                halfLength: 16,
                halfWidth: 15,
                cornerCut: 14,
            };
            const from = { x: sideSign * 15, y: 2, z: 0.7262 };
            const set = solveSet(
                {
                    position: from,
                    velocity: { x: sideSign * 18, y: 0, z: 0 },
                    tier: SetTier.Loose,
                    sideSign,
                },
                small,
                { ...tuning, setLooseKeep: 1 },
            );
            const path = traceSetFlight(from, set.velocity, small, sideSign);
            expect(path.touches).toBe(false);
            expect(path.nearestToNet).toBeGreaterThan(14);
            expect(set.apex).toBeCloseTo(path.apex, 9);
        },
    );

    it("rises straight beside a wall it already stands within the clearance of", () => {
        //  2 cm off the end wall, with its speed into the wall: no drift
        //  toward it fits, and straight up comes no nearer.
        const halfLength = court.halfLength;
        const from = { x: -(halfLength - court.radius - 0.02), y: 3, z: 0 };
        const set = solveSet(
            {
                position: from,
                velocity: { x: -10, y: 0, z: 0 },
                tier: SetTier.Loose,
                sideSign: -1,
            },
            court,
            tuning,
        );
        expect(Math.abs(set.velocity.x)).toBe(0);
        expect(traceSetFlight(from, set.velocity, court, -1).touches).toBe(
            false,
        );
        expect(set.apex).toBeCloseTo(from.y + tuning.setLooseRise, 2);
    });

    it("lets a set drift to the clearance and no nearer", () => {
        //  4 m from the end wall: 30% of 20 m/s would reach it.
        const from = { x: -(court.halfLength - 4), y: 3, z: 0 };
        const set = solveSet(
            {
                position: from,
                velocity: { x: -20, y: 0, z: 0 },
                tier: SetTier.Loose,
                sideSign: -1,
            },
            court,
            tuning,
        );
        expect(set.velocity.x).toBeLessThan(0);
        expect(set.velocity.x).toBeGreaterThan(-6);
        const path = traceSetFlight(from, set.velocity, court, -1);
        expect(path.touches).toBe(false);
        //  The drift scaled up by a hundredth reaches the wall's clearance.
        expect(
            traceSetFlight(
                from,
                {
                    x: set.velocity.x * 1.01,
                    y: set.velocity.y,
                    z: set.velocity.z,
                },
                court,
                -1,
            ).touches,
        ).toBe(true);
    });

    it("keeps a blue set on the blue side", () => {
        const set = solveSet(
            {
                position: { x: 2, y: 3, z: 0 },
                velocity: { x: -12, y: 0, z: 0 },
                tier: SetTier.Loose,
                sideSign: 1,
            },
            court,
            tuning,
        );
        const path = traceSetFlight(
            { x: 2, y: 3, z: 0 },
            set.velocity,
            court,
            1,
        );
        expect(path.nearestToNet).toBeGreaterThanOrEqual(
            court.radius + court.netThickness / 2 - 1e-6,
        );
    });

    it("sends a ball at the net's clearance no nearer to it", () => {
        const at = court.radius + court.netThickness / 2 + 0.05;
        const set = solveSet(
            {
                position: { x: -at, y: 5, z: 0 },
                velocity: { x: 5, y: 0, z: 0 },
                tier: SetTier.Loose,
                sideSign: -1,
            },
            court,
            tuning,
        );
        expect(set.velocity.x).toBeLessThanOrEqual(0);
    });

    it("launches level under a low roof and still counts", () => {
        const low = { ...court, roofHeight: 10 };
        const set = solveSet(
            {
                position: { x: -6, y: 8.8, z: 0 },
                velocity: { x: 0, y: -3, z: 0 },
                tier: SetTier.Clean,
                sideSign: -1,
            },
            low,
            tuning,
        );
        expect(set.velocity.y).toBe(0);
        expect(set.apex).toBeCloseTo(8.8, 9);
    });
});

describe("the slow feed", () => {
    const car = { x: -10, y: 0.35, z: 0 };

    /** The feed's start and its fastest speed on its way in, before drag. */
    function readFeed(at: typeof car, sideSign: -1 | 1, change = {}) {
        const feedTuning = { ...tuning, ...change };
        const feed = readSlowFeed(at, sideSign, feedTuning, level);
        if (!feed) return null;
        //  To where it comes in, half the clean reach over the roof.
        const arrival =
            at.y +
            readCarBox().centre.y +
            readCarBox().halves[1] +
            feedTuning.ballRadius +
            (feedTuning.setCleanReach * feedTuning.setHeightFactor) / 2;
        let fastest = 0;
        const velocity = feed.velocity.clone();
        let y = feed.position.y;
        for (let tick = 0; tick < 600; tick++) {
            fastest = Math.max(fastest, velocity.length());
            if (velocity.y < 0 && y <= arrival) break;
            velocity.y -= feedTuning.ballGravity * tickSeconds;
            y += velocity.y * tickSeconds;
        }
        return { position: feed.position, fastest };
    }

    it.each([1, 2])(
        "aims halfway through the clean drop at factor %f",
        (setHeightFactor) => {
            const feed = readSlowFeed(
                car,
                -1,
                {
                    ...tuningDefaults,
                    setHeightFactor,
                },
                level,
            );
            if (!feed) throw new Error("No feed.");
            const seconds = (car.x - feed.position.x) / feed.velocity.x;
            const target = feed.position
                .clone()
                .addScaledVector(feed.velocity, seconds);
            target.y -= (tuningDefaults.ballGravity * seconds ** 2) / 2;
            const box = readCarBox();
            expect(target.y - car.y - box.centre.y - box.halves[1]).toBeCloseTo(
                tuningDefaults.ballRadius +
                    (tuningDefaults.setCleanReach * setHeightFactor) / 2,
            );
            expect(target.z).toBeCloseTo(car.z + box.centre.z);
        },
    );

    it("comes in under 80% of the fastest ball, from inside the court", () => {
        const feed = readFeed(car, -1);
        expect(feed?.fastest).toBeLessThanOrEqual(16.5);
        expect(feed?.position.y).toBeLessThan(tuning.roofHeight - 1);
    });

    it("flies longer and slower for a lowered fastest ball", () => {
        const feed = readFeed(car, -1, { setFastestBall: 9 });
        expect(feed?.fastest).toBeLessThanOrEqual(0.8 * 9 + 0.5);
    });

    it("starts clear of the net and the walls for a car beside them", () => {
        const byNet = readFeed({ x: -1, y: 0.35, z: 17 }, -1);
        const inside = tuning.arenaWidth / 2 - tuning.ballRadius;
        expect(Math.abs(byNet?.position.z ?? Infinity)).toBeLessThan(inside);
        expect(byNet?.position.x).toBeLessThan(
            -(tuning.ballRadius + tuning.netThickness / 2),
        );
        const blue = readFeed({ x: 31, y: 0.35, z: 0 }, 1);
        expect(blue?.position.x).toBeLessThan(
            tuning.arenaLength / 2 - tuning.ballRadius,
        );
    });

    describe("under a top edge's bevel", () => {
        const change = {
            topEdge: 6,
            setReach: 0.5,
            setCleanReach: 0.5,
            feedDistance: 1,
            feedHeight: 2,
        };
        const bevelled = { ...tuning, ...change };

        it("finds none for a car tucked into the bevel", () => {
            expect(
                readSlowFeed({ x: -30, y: 15, z: 0 }, -1, bevelled, level),
            ).toBeNull();
        });

        it("draws the start in clear of the bevel, at a settable speed", () => {
            //  As high under the bevel as a default ball's feed still fits.
            const at = { x: -30, y: 13.6, z: 0 };
            const start = readSlowFeed(at, -1, bevelled, level);
            expect(start).not.toBeNull();
            expect(
                isInsideCourtVolume(
                    readArenaNumbers(bevelled),
                    start?.position ?? at,
                    tuning.ballRadius,
                ),
            ).toBe(true);
            expect(readFeed(at, -1, change)?.fastest).toBeLessThanOrEqual(
                0.8 * tuning.setFastestBall,
            );
        });
    });

    it("finds no feed for a car up under the roof", () => {
        expect(readFeed({ x: -10, y: 19, z: 0 }, -1)).toBeNull();
    });
});

describe("a side's possession", () => {
    const rally = { phase: RallyPhase.Rally, phaseAtSeconds: 40 };

    it("keeps no side's set in free practice, and a new one each rally", () => {
        expect(
            readPossessionKey({ ...rally, phase: RallyPhase.Free }, 60),
        ).toBeNull();
        expect(
            readPossessionKey({ ...rally, phaseAtSeconds: 52 }, 60),
        ).not.toBe(readPossessionKey(rally, 60));
    });

    it("reads the same key from the room's start and the streamed one", () => {
        //  A rally from tick 601 at 60 Hz: the stream carries its start
        //  to the tenth of a millisecond.
        const room = { ...rally, phaseAtSeconds: 601 / 60 };
        const page = { ...rally, phaseAtSeconds: 10.0167 };
        expect(readPossessionKey(page, 60)).toBe(readPossessionKey(room, 60));
        expect(
            readPossessionKey({ ...rally, phaseAtSeconds: 602 / 60 }, 60),
        ).not.toBe(readPossessionKey(room, 60));
    });

    it.each<[string, Side | null, Side, Side | null, Side | null]>([
        [
            "stays spent while the ball stays on its half",
            Side.Orange,
            Side.Orange,
            null,
            Side.Orange,
        ],
        [
            "stays spent through its own side's touch",
            Side.Orange,
            Side.Orange,
            Side.Orange,
            Side.Orange,
        ],
        [
            "comes back as the ball crosses the net",
            Side.Orange,
            Side.Blue,
            null,
            null,
        ],
        [
            "comes back on the other side's touch or block",
            Side.Orange,
            Side.Orange,
            Side.Blue,
            null,
        ],
        ["stays unspent with none spent", null, Side.Orange, Side.Blue, null],
    ])("%s", (_name, spent, ballSide, toucher, kept) => {
        expect(keepSetSpend(spent, ballSide, toucher)).toBe(kept);
    });
});

describe("a set under a top edge's bevel", () => {
    const bevelled: SetCourt = {
        ...court,
        halfLength: 16,
        roofHeight: 40,
        topEdge: 6,
    };
    const rising = { ...tuning, setRise: 6, setLooseRise: 6 };
    const from = { x: -15, y: 35.45, z: 0 };

    it.each([SetTier.Clean, SetTier.Loose])(
        "keeps a %s set off the bevel, and answers the apex it flies",
        (tier) => {
            const straight = traceSetFlight(
                from,
                { x: 0, y: 5.668, z: 0 },
                bevelled,
                -1,
            );
            expect(straight.touches).toBe(true);
            const set = solveSet(
                {
                    position: from,
                    velocity: { x: 0, y: 0, z: 1 },
                    tier,
                    sideSign: -1,
                },
                bevelled,
                rising,
            );
            const path = traceSetFlight(from, set.velocity, bevelled, -1);
            expect(path.touches).toBe(false);
            expect(path.nearestToNet).toBeGreaterThanOrEqual(
                bevelled.radius + bevelled.netThickness / 2,
            );
            expect(set.apex).toBeCloseTo(path.apex, 9);
            expect(set.apex).toBeLessThan(from.y + rising.setRise);
        },
    );
});

describe("a set's landing", () => {
    //  A slow ball just over the sand, on a flat court with no drag: it
    //  lands inside its first tick, at (height over its radius) / (g dt)
    //  seconds, where the trace's tick crosses the radius's height.
    const flat: SetCourt = { ...court, radius: 0.9, gravity: 5, drag: 0 };
    const rows: {
        name: string;
        over: number;
        velocity: { x: number; y?: number; z: number };
        /** Where the first tick leaves it level or rising, its seconds. */
        seconds?: number;
    }[] = [
        {
            name: "early in its tick",
            over: 0.0002,
            velocity: { x: -0.6, z: 0 },
        },
        {
            name: "beside the net's margin",
            over: 0.0005,
            velocity: { x: -0.6, z: 0 },
        },
        { name: "late in its tick", over: 0.0013, velocity: { x: -0.6, z: 0 } },
        {
            name: "drifting along both axes",
            over: 0.0009,
            velocity: { x: -0.6, z: 0.8 },
        },
        { name: "from the sand at rest", over: 0, velocity: { x: 0, z: 0 } },
        //  Already under its radius: it lands as its first tick starts.
        {
            name: "from under its radius",
            over: -0.0005,
            velocity: { x: 1, z: 0 },
        },
        //  Rising at a hair over a tick's gravity, the first tick leaves it
        //  level with the floor's height, rolling on, and the second brings
        //  it down as it starts.
        {
            name: "after a tick level with the floor",
            over: 0,
            velocity: { x: 1, y: (5 / 60) * (1 + 1e-9), z: 0 },
            seconds: tickSeconds,
        },
    ];
    it.each(rows)("reports where it lands $name", (row) => {
        const { over, velocity } = row;
        const from = { x: 1.055, y: flat.radius + over, z: 0 };
        const seconds =
            row.seconds ?? Math.max(0, over / (flat.gravity * tickSeconds));
        const path = traceSetFlight(
            from,
            { x: velocity.x, y: velocity.y ?? 0, z: velocity.z },
            flat,
            1,
        );
        expect(path.seconds).toBeCloseTo(seconds, 9);
        expect(path.landFromNet).toBeCloseTo(from.x + velocity.x * seconds, 9);
        expect(path.nearestToNet).toBeCloseTo(
            Math.min(from.x, path.landFromNet),
            9,
        );
        expect(path.landAcross).toBeCloseTo(velocity.z * seconds, 9);
    });

    it("lets a ball level with the floor roll on along it, as the engine's sweep does", () => {
        const path = traceSetFlight(
            { x: 1.055, y: flat.radius, z: 0 },
            { x: 1, y: 0, z: 0 },
            { ...flat, gravity: 0 },
            1,
        );
        expect(path.landFromNet).toBe(Infinity);
    });
});

describe("a set on a curved court", () => {
    //  The small court with deep corners, its walls curved as the default
    //  court's.
    const numbers = readArenaNumbers({
        ...tuning,
        arenaLength: 32,
        arenaWidth: 30,
        cornerCut: 14,
        curveRadius: 2.56,
    });
    const curved = (radius: number, facets: readonly FacetPlane[]) => ({
        ...court,
        radius,
        halfLength: 16,
        halfWidth: 15,
        cornerCut: 14,
        surface: buildArenaSurface(numbers),
        facets,
    });
    //  Under a corner wall's top edge, where the facets decide the set.
    const solveUnderEdge = (radius: number, facets: readonly FacetPlane[]) =>
        solveSet(
            {
                position: { x: -6.4866, y: 21.6692, z: -9.1596 },
                velocity: { x: -14.7781, y: -5.5234, z: -9.6165 },
                tier: SetTier.Loose,
                sideSign: -1,
            },
            curved(radius, facets),
            tuning,
        ).velocity;

    //  A still ball pressed over the end wall's curve on the default
    //  court drifts in to the flat floor. Each start height comes down at
    //  another point of its last tick, from just over the floor to a whole
    //  tick's fall under it, and each tops out at its tier's apex.
    it.each([4.4, 4.5, 4.6, 4.7, 4.8, 4.9, 4.95, 5])(
        "tops a set over the end wall's curve out at its tier's apex, from %f m",
        (height) => {
            const set = solveSet(
                {
                    position: { x: -37, y: height, z: 0 },
                    velocity: { x: 0, y: 0, z: 0 },
                    tier: SetTier.Clean,
                    sideSign: -1,
                },
                defaultCourt,
                tuningDefaults,
            );
            expect(set.velocity.x).toBeGreaterThan(0);
            expect(set.apex).toBeCloseTo(
                readSetApex(
                    height,
                    SetTier.Clean,
                    tuningDefaults,
                    defaultCourt.roofHeight,
                ),
                2,
            );
        },
    );

    it("solves a ball as cold after a smaller one on the same court", () => {
        const cold = solveUnderEdge(1.2, [...readBallFacetPlanes(numbers)]);
        const shared = [...readBallFacetPlanes(numbers)];
        solveUnderEdge(0.6, shared);
        expect(solveUnderEdge(1.2, shared)).toEqual(cold);
    });
});
