// @vitest-environment node
import { readGlb } from "@spawnite/testing/draco";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { Quaternion, Vector3 } from "three";
import { characterMotion, PoseState } from "@spawnite/engine";
import {
    crouchedSeat,
    isCrouchedPose,
    readCrouchSeat,
    stepCrouchShare,
    createPackSway,
    easePackSway,
    followBack,
    lanternHookSeat,
    maxPackSway,
    maxStrapLift,
    packFarBand,
    packFarMetres,
    packSwayStiffness,
    PackModel,
    readPackPoint,
    readPackPose,
    readPackLensMetres,
    isFarPackLevel,
    isShownPackFar,
    readPackModels,
    easeStrapLift,
    readStrapLift,
    stepPackSway,
    strapRestHeight,
} from "../../src/woodsman/Pack";
import { Material } from "../../src/gathering/resources";
import { lanternHookNode } from "../../src/lantern/PackLantern";

//  The pack's switch between its models: the rucksack alone when empty,
//  one load slung under it for whatever fills it, and the ember's tin on its side.

describe("the pack's models", () => {
    it("draw the rucksack alone with no cargo", () => {
        expect(readPackModels([])).toEqual([PackModel.Rucksack]);
    });

    it("sling under it the wood load", () => {
        expect(readPackModels([Material.Wood])).toEqual([
            PackModel.Rucksack,
            PackModel.Timber,
        ]);
    });

    it("draw no piece for ore, which is no cargo, alone or beside a load", () => {
        expect(readPackModels([Material.Ore])).toEqual([PackModel.Rucksack]);
        expect(readPackModels([Material.Ore, Material.Wood])).toEqual([
            PackModel.Rucksack,
            PackModel.Timber,
        ]);
    });

    it("hang the ember's tin on its side with or without a load", () => {
        expect(readPackModels([Material.Ember])).toEqual([
            PackModel.Rucksack,
            PackModel.Ember,
        ]);
        expect(readPackModels([Material.Wood, Material.Ember])).toEqual([
            PackModel.Rucksack,
            PackModel.Timber,
            PackModel.Ember,
        ]);
    });
});

//  The lantern hook's seat, where the lantern on the pack hangs
//  its bail: the node the rucksack's file names for it, in the back
//  socket's axes.

/** The nodes of the pack model `model`'s file. */
function readModelNodes(model: PackModel) {
    const { json } = readGlb(
        readFileSync(
            join(import.meta.dirname, `../../public/assets/${model}.glb`),
        ),
    );
    return (
        (json as { nodes?: { name?: string; translation?: number[] }[] })
            .nodes ?? []
    );
}

/** The `name` node's place in the rucksack's file, in its own axes. */
function readModelNode(name: string) {
    const node = readModelNodes(PackModel.Rucksack).find(
        (each) => each.name === name,
    );
    return new Vector3(...(node?.translation ?? [Number.NaN, 0, 0]));
}

describe("the rucksack's far level", () => {
    it("draws past its distance and holds either level inside its band, so a pack at the edge does not flick", () => {
        const far = packFarMetres + packFarBand + 0.01;
        const near = packFarMetres - packFarBand - 0.01;
        expect(isFarPackLevel(false, far)).toBe(true);
        expect(isFarPackLevel(true, near)).toBe(false);
        for (const metres of [
            packFarMetres - packFarBand / 2,
            packFarMetres,
            packFarMetres + packFarBand / 2,
        ]) {
            expect(isFarPackLevel(false, metres), `near at ${metres}`).toBe(
                false,
            );
            expect(isFarPackLevel(true, metres), `far at ${metres}`).toBe(true);
        }
    });

    it("shows the level it wants only once that level's model has loaded, and never an empty one", () => {
        //  [shown far, wants far, near loaded, far loaded, shown far after],
        //  for another keeper's pack, which may draw far.
        const rows: [boolean, boolean, boolean, boolean, boolean][] = [
            [false, true, true, true, true],
            [false, true, true, false, false],
            [true, false, true, true, false],
            [true, false, false, true, true],
            [true, true, true, false, false],
            [false, false, false, true, true],
            [false, true, false, false, false],
            [true, false, false, false, true],
        ];
        for (const [shown, wants, near, far, expected] of rows)
            expect(
                isShownPackFar(shown, wants, near, far, true),
                `shown ${shown} wants ${wants} near ${near} far ${far}`,
            ).toBe(expected);
    });

    it("never shows the far level on a pack not yet known to be another keeper's, even where only the far model has loaded", () => {
        //  The local keeper's own pack, or one whose owner is not read yet:
        //  a cold load where the far file lands first, or the near copy
        //  loading again with the far one standing.
        for (const shown of [false, true])
            for (const wants of [false, true])
                for (const near of [false, true])
                    for (const far of [false, true])
                        expect(
                            isShownPackFar(shown, wants, near, far, false),
                            `shown ${shown} wants ${wants} near ${near} far ${far}`,
                        ).toBe(false);
    });

    it("reads the distance through the lens, so an aim's narrower lens keeps a farther pack near", () => {
        expect(readPackLensMetres(40, 50, 1)).toBeCloseTo(40);
        //  The aim's zoom of two narrows the lens to half its tangent.
        const aimed = 2 * Math.atan(Math.tan((25 * Math.PI) / 180) / 2);
        expect(readPackLensMetres(40, (aimed * 180) / Math.PI, 1)).toBeCloseTo(
            20,
        );
        expect(readPackLensMetres(40, 50, 2)).toBeCloseTo(20);
        //  A wider lens draws a pack smaller, so it reads farther.
        expect(readPackLensMetres(40, 90, 1)).toBeGreaterThan(40);
    });
});

describe("the lantern hook's seat", () => {
    it("stands where the rucksack's file puts its hook", () => {
        const fromFile = readPackPoint(readModelNode("lantern-hook"));
        expect(lanternHookSeat.distanceTo(fromFile)).toBeLessThan(0.001);
    });

    it("hangs the lantern over his left shoulder, behind the back", () => {
        expect(lanternHookSeat.x).toBeLessThan(-0.25);
        //  Over the shoulders' line, about 0.22 m over the back socket on
        //  the keeper's body.
        expect(lanternHookSeat.y).toBeGreaterThan(0.25);
        expect(lanternHookSeat.z).toBeGreaterThan(0.08);
    });

    it("is named by no node of a pack model's file, which the model's copy keeps under the body", () => {
        for (const model of Object.values(PackModel))
            expect(
                readModelNodes(model).map((node) => node.name),
                model,
            ).not.toContain(lanternHookNode);
    });
});

//  The pack's sway on its straps: a damped spring on its place against
//  the back, which the chest's acceleration drives.

/** A sway after `seconds` of frames `frameSeconds` apart under `push`. */
function swayUnder(push: Vector3, seconds: number, frameSeconds = 1 / 60) {
    const sway = { offset: new Vector3(), rate: new Vector3() };
    for (let elapsed = 0; elapsed < seconds; elapsed += frameSeconds)
        stepPackSway(sway, push, frameSeconds);
    return sway;
}

describe("the pack's sway", () => {
    it("settles against a steady push, lagging it by the push over the straps' stiffness", () => {
        const { offset } = swayUnder(new Vector3(0, -1, 0), 3);
        expect(offset.y).toBeCloseTo(1 / packSwayStiffness, 4);
        expect(offset.x).toBe(0);
        expect(offset.z).toBe(0);
    });

    it("never draws past its cap, however hard the push", () => {
        const { offset } = swayUnder(new Vector3(400, -900, 250), 1);
        for (const value of offset.toArray())
            expect(Math.abs(easePackSway(value))).toBeLessThanOrEqual(
                maxPackSway,
            );
        expect(easePackSway(0.001)).toBeCloseTo(0.001, 4);
    });

    it("comes to rest once the push ends", () => {
        const sway = swayUnder(new Vector3(0, 0, 20), 0.3);
        expect(sway.offset.z).toBeLessThan(-0.001);
        for (let frame = 0; frame < 120; frame++)
            stepPackSway(sway, new Vector3(), 1 / 60);
        expect(sway.offset.length()).toBeLessThan(1e-4);
    });

    it("settles alike on a slow page's frames", () => {
        const slow = swayUnder(new Vector3(0, -1, 0), 3, 0.1);
        expect(slow.offset.y).toBeCloseTo(1 / packSwayStiffness, 4);
    });
});

/** The most the pack bobs over the last 1.5 s of a run whose back rises
 *  and falls 2 cm at 2.7 steps a second, drawn at `fps` frames a second
 *  after 1 s at `fromFps`. */
function bobAt(fps: number, fromFps = fps) {
    const sway = createPackSway();
    const at = new Vector3();
    const root = new Vector3();
    const turn = new Quaternion();
    let most = 0;
    let seconds = 0;
    while (seconds < 2.5) {
        const frameSeconds = 1 / (seconds < 1 ? fromFps : fps);
        seconds += frameSeconds;
        at.set(
            0,
            1.3 + 0.02 * Math.cos(2 * Math.PI * 2.7 * seconds),
            -5 * seconds,
        );
        followBack(sway, {
            at,
            root: root.set(0, 0, at.z),
            rootTurn: turn,
            turn,
            seconds: frameSeconds,
        });
        if (seconds > 1.5) most = Math.max(most, Math.abs(sway.offset.y));
    }
    return most;
}

describe("the pack following the back", () => {
    it("bobs at a slow page's steady frame rate as at a fast one's", () => {
        const fast = bobAt(60);
        expect(fast).toBeGreaterThan(0.002);
        expect(bobAt(18)).toBeGreaterThan(fast / 2);
    });

    it("bobs on once a page's frame rate drops and stays down", () => {
        const fast = bobAt(60);
        expect(bobAt(18, 60)).toBeGreaterThan(fast / 2);
        expect(bobAt(30, 120)).toBeGreaterThan(fast / 2);
    });

    it("takes no push from one long frame among short ones", () => {
        const sway = createPackSway();
        const at = new Vector3(0, 1.3, 0);
        const turn = new Quaternion();
        const root = new Vector3();
        const body = { at, root, rootTurn: turn, turn };
        for (let frame = 0; frame < 60; frame++)
            followBack(sway, { ...body, seconds: 1 / 60 });
        //  A hitch, and the room's correction moves the body 0.6 m in it.
        at.set(0.6, 1.3, 0);
        root.set(0.6, 0, 0);
        followBack(sway, { ...body, seconds: 0.117 });
        followBack(sway, { ...body, seconds: 1 / 60 });
        expect(sway.offset.length()).toBeLessThan(0.002);
    });
});

//  The pack's push comes from the body's travel, never its turn: under
//  the shoulder camera the keeper turns as the player looks, and a strapped
//  pack turns with his torso as one body.

/** The body turned `yaw` radians about its root, as `followBack` reads it,
 *  its hips 5 cm behind the turn's axis. */
function turnedBody(yaw: number, root = new Vector3()) {
    const rootTurn = new Quaternion().setFromAxisAngle(
        new Vector3(0, 1, 0),
        yaw,
    );
    const at = new Vector3(0, 1, 0.05).applyQuaternion(rootTurn).add(root);
    return { at, root, rootTurn, turn: rootTurn.clone() };
}

describe("the pack on a turn", () => {
    it("stays at rest against the back while he turns in place, however fast", () => {
        const sway = createPackSway();
        let most = 0;
        //  A flick left and back right, near 10 radians a second at its
        //  fastest, as a mouse turns the camera, then a slow look round.
        for (let frame = 0; frame < 120; frame++) {
            const seconds = frame / 60;
            const yaw =
                seconds < 0.5
                    ? 1.5 * Math.sin(2 * Math.PI * seconds)
                    : 2 * (seconds - 0.5);
            followBack(sway, { ...turnedBody(yaw), seconds: 1 / 60 });
            most = Math.max(most, sway.offset.length());
        }
        expect(most).toBeLessThan(1e-4);
    });

    it("gives a few millimetres at a stop from a jog, and no more", () => {
        const sway = createPackSway();
        const root = new Vector3();
        let most = 0;
        for (let frame = 0; frame < 120; frame++) {
            const seconds = frame / 60;
            //  A jog at 5 m/s along -z that stops in a tenth of a second.
            const speed = seconds < 1 ? 5 : Math.max(0, 5 - 50 * (seconds - 1));
            root.z -= speed / 60;
            followBack(sway, {
                ...turnedBody(0, root.clone()),
                seconds: 1 / 60,
            });
            if (seconds > 1)
                most = Math.max(most, Math.abs(easePackSway(sway.offset.z)));
        }
        expect(most).toBeGreaterThan(0.0005);
        expect(most).toBeLessThanOrEqual(0.003);
    });
});

/** The pack's lag behind the back over the last 2 s of a gait whose hips
 *  bob `bob` metres either way at `steps` a second and `speed` metres a
 *  second, as the keeper's gaits do (`scripts/woodsman/clips.py`), peak to
 *  peak on each of the back's axes. */
function runLag({ bob = 0.035, steps = 2.73, speed = 5 } = {}) {
    const sway = createPackSway();
    const at = new Vector3();
    const root = new Vector3();
    const turn = new Quaternion();
    const least = new Vector3(Infinity, Infinity, Infinity);
    const most = new Vector3(-Infinity, -Infinity, -Infinity);
    for (let frame = 0; frame < 300; frame++) {
        const seconds = frame / 60;
        at.set(
            0,
            1.3 - bob * Math.cos(2 * Math.PI * steps * seconds),
            -speed * seconds,
        );
        followBack(sway, {
            at,
            root: root.set(0, 0, at.z),
            rootTurn: turn,
            turn,
            seconds: 1 / 60,
        });
        if (seconds < 3) continue;
        const drawn = new Vector3(
            easePackSway(sway.offset.x),
            easePackSway(sway.offset.y),
            easePackSway(sway.offset.z),
        );
        least.min(drawn);
        most.max(drawn);
    }
    return most.sub(least);
}

describe("the pack in the jog and the sprint", () => {
    it("rides the back as one body at a sprint, within 3 mm either way", () => {
        //  At 2 cm it lagged each step as a second motion, which
        //  read as a sloppy spring.
        const sprint = runLag({ bob: 0.045, steps: 3, speed: 6.5 });
        expect(sprint.y).toBeLessThanOrEqual(0.006);
        expect(sprint.z).toBeLessThanOrEqual(0.006);
    });

    it("sinks no more than 2 mm into the back", () => {
        expect(easePackSway(-1, "z")).toBeGreaterThanOrEqual(-0.002);
        expect(easePackSway(1, "z")).toBeCloseTo(maxPackSway, 4);
    });
});

describe("the pack's pose on its straps", () => {
    /** Where the pose carries a point of the frame, given in the back
     *  socket's axes, such as its foot or its top. */
    function carry(sway: Vector3, point: Vector3) {
        const { position, rotation } = readPackPose(sway);
        return point.clone().applyQuaternion(rotation).add(position);
    }
    //  The frame's foot, under the socket, and its top, at the straps.
    const foot = new Vector3(0, -0.44, 0);
    const top = new Vector3(0, 0.3, 0);

    it("tips its foot out from his back a hair as it lags up a footfall", () => {
        const moved = carry(new Vector3(0, 0.003, 0), foot);
        expect(moved.z - foot.z).toBeGreaterThan(0.001);
        expect(moved.z - foot.z).toBeLessThan(0.01);
    });

    it("tips no further than a degree, however hard it swings", () => {
        const { rotation } = readPackPose(new Vector3(0.06, 0.06, 0.06));
        expect(
            2 * Math.acos(Math.min(1, Math.abs(rotation.w))),
        ).toBeLessThanOrEqual(Math.PI / 180);
    });

    it("carries no part of the frame more than 2 mm into his back, however it swings", () => {
        for (const sway of [
            new Vector3(0, -0.06, -0.01),
            new Vector3(0.06, 0.06, -0.01),
            new Vector3(-0.06, 0.06, 0.06),
            new Vector3(0.06, -0.06, 0.06),
            new Vector3(-0.06, 0.04, -0.01),
            new Vector3(0.06, 0.04, -0.01),
        ])
            for (const point of [
                foot,
                top,
                new Vector3(0, 0, 0),
                //  The frame's outer corners, at its top and its foot.
                new Vector3(-0.3, 0.32, 0),
                new Vector3(0.3, 0.32, 0),
                new Vector3(-0.3, -0.45, 0),
                new Vector3(0.3, -0.45, 0),
            ])
                expect(carry(sway, point).z - point.z).toBeGreaterThanOrEqual(
                    -0.0021,
                );
    });
});

describe("the pack on the straps' lift", () => {
    const rest = strapRestHeight;

    it("stands where it hangs while both shoulders stand at their rest", () => {
        expect(readStrapLift(rest, rest)).toBeCloseTo(0, 9);
    });

    it("rises with both shoulders as he breathes in, by their mean rise", () => {
        expect(readStrapLift(rest + 0.02, rest + 0.016)).toBeCloseTo(0.018, 6);
    });

    it("rises by half as much where one shoulder comes up alone, as to aim", () => {
        expect(readStrapLift(rest, rest + 0.02)).toBeCloseTo(0.01, 6);
    });

    it("never moves further than its cap either way, however the shoulders stand", () => {
        expect(readStrapLift(rest + 1, rest + 1)).toBe(maxStrapLift);
        expect(readStrapLift(rest - 1, rest - 1)).toBe(-maxStrapLift);
        expect(maxStrapLift).toBeLessThanOrEqual(0.03);
    });
});

describe("the straps' lift over time", () => {
    /** The eased lift's largest swing once settled, under a shoulders'
     *  rise of `amplitude` at `hertz`, on 60 frames a second. */
    function swingAt(hertz: number, amplitude: number) {
        let lift = 0;
        let lowest = Infinity;
        let highest = -Infinity;
        for (let frame = 0; frame < 60 * 20; frame++) {
            const seconds = frame / 60;
            lift = easeStrapLift(
                lift,
                amplitude * Math.sin(2 * Math.PI * hertz * seconds),
                1 / 60,
            );
            if (seconds < 10) continue;
            lowest = Math.min(lowest, lift);
            highest = Math.max(highest, lift);
        }
        return (highest - lowest) / 2;
    }

    it("keeps most of a breath's slow rise", () => {
        //  Two breaths in the idle's 7.5 s.
        expect(swingAt(2 / 7.5, 0.012)).toBeGreaterThan(0.012 * 0.75);
    });

    it("takes little of a stride's arm pump, so the pack rides a jog and a sprint as before", () => {
        expect(swingAt(1.5, 0.012)).toBeLessThan(0.012 * 0.35);
    });

    it("never jumps a frame, however suddenly the shoulders move", () => {
        expect(easeStrapLift(0, maxStrapLift, 1 / 60)).toBeLessThan(0.002);
    });

    it("eases alike on a slow page's frames", () => {
        let fast = 0;
        for (let frame = 0; frame < 60; frame++)
            fast = easeStrapLift(fast, 0.02, 1 / 60);
        let slow = 0;
        for (let frame = 0; frame < 20; frame++)
            slow = easeStrapLift(slow, 0.02, 1 / 20);
        expect(slow).toBeCloseTo(fast, 6);
    });
});

//  Crouched, his trunk leans forward and the pack's foot stands far behind
//  him, so the pack slides up his back with the stance's fade, as a pack
//  hung from the shoulders rides toward the neck when its wearer bends.
describe("the pack's crouched seat", () => {
    const frame = 1 / 60;
    const fade = characterMotion.stanceFadeSeconds;
    /** The share after `seconds` of frames from `share`. */
    const run = (share: number, isCrouched: boolean, seconds: number) => {
        for (let t = 0; t < seconds - 1e-9; t += frame)
            share = stepCrouchShare(share, isCrouched, frame);
        return share;
    };

    it("reads the crouch idle and the crouch walk as crouched, and no other pose", () => {
        const lowered = { isRaised: false };
        expect(
            isCrouchedPose({ ...lowered, state: PoseState.CrouchIdle }),
        ).toBe(true);
        expect(
            isCrouchedPose({ ...lowered, state: PoseState.CrouchWalk }),
        ).toBe(true);
        expect(isCrouchedPose({ ...lowered, state: PoseState.Idle })).toBe(
            false,
        );
        expect(isCrouchedPose({ ...lowered, state: PoseState.Run })).toBe(
            false,
        );
        expect(isCrouchedPose(undefined)).toBe(false);
    });

    it("keeps the standing seat while a gun is raised, so a shouldered stock clears the pack", () => {
        expect(
            isCrouchedPose({ state: PoseState.CrouchIdle, isRaised: true }),
        ).toBe(false);
        expect(
            isCrouchedPose({ state: PoseState.CrouchWalk, isRaised: true }),
        ).toBe(false);
    });

    it("stands where the pack hangs today while he stands", () => {
        expect(readCrouchSeat(run(0, false, 1)).toArray()).toEqual([0, 0, 0]);
    });

    it("slides up his back by the whole seat once the stance's fade has run", () => {
        const seat = readCrouchSeat(run(0, true, fade));
        expect(seat.distanceTo(crouchedSeat)).toBeLessThan(1e-9);
        expect(crouchedSeat.y).toBeGreaterThan(0);
        //  Up the back only, so its panel stays on the coat.
        expect(crouchedSeat.z).toBe(0);
    });

    it("eases in over the stance's fade with no pop, starting and ending at rest", () => {
        let share = 0;
        let last = readCrouchSeat(share).y;
        const moves: number[] = [];
        for (let t = 0; t < fade - 1e-9; t += frame) {
            share = stepCrouchShare(share, true, frame);
            const y = readCrouchSeat(share).y;
            moves.push(y - last);
            last = y;
        }
        //  Each frame moves it a small share of the seat, the first and the
        //  last least of all.
        expect(Math.max(...moves)).toBeLessThan(crouchedSeat.y * 0.1);
        expect(moves[0]).toBeLessThan(moves[Math.floor(moves.length / 2)]);
        expect(moves.at(-1)!).toBeLessThan(moves[Math.floor(moves.length / 2)]);
    });

    it("eases back out over the same fade as he stands", () => {
        expect(run(run(0, true, fade), false, fade)).toBe(0);
        expect(readCrouchSeat(run(1, false, fade / 2)).y).toBeCloseTo(
            crouchedSeat.y / 2,
            9,
        );
    });

    it("starts at its seat on a body first drawn, as a page that meets him already crouched draws it", () => {
        expect(stepCrouchShare(Number.NaN, true, frame)).toBe(1);
        expect(stepCrouchShare(Number.NaN, false, frame)).toBe(0);
    });

    it("turns back from where it stands when he stands mid-fade", () => {
        const half = run(0, true, fade / 2);
        const next = stepCrouchShare(half, false, frame);
        expect(next).toBeLessThan(half);
        expect(half - next).toBeCloseTo(frame / fade, 9);
    });
});
