// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MathUtils, Vector3, type SkinnedMesh } from "three";
import { ClipSlot, PoseState } from "@spawnite/engine";
import {
    CharacterTrait,
    playClip,
    PoseTrait,
    readHeldPose,
    readMoveSpeed,
    readTickRate,
    requireAuthority,
    sendPlayerInput,
    stopClip,
    VelocityTrait,
} from "@spawnite/engine/core";
import { characters } from "@spawnite/engine/characters";
import { isSprinting, sprinting } from "@spawnite/engine/sprinting";
import { it as worldIt, setTraitForTest } from "@spawnite/engine/testing";
import { addItem } from "@spawnite/engine/inventory";
import { WeaponId } from "../../src/weapons/arms";
import { keeperRiflePose } from "../../src/weapons/keeperHolds";
import { selectGun } from "../weapons/inHand";
import {
    dressKeeper,
    holdKeeperGun,
    requireKeeperBodyMesh,
} from "../keeperPoses";
import { makeSite } from "../home/site";

//  How far the keeper's belly stands out of his trunk in the sprint
//  against his stand: the frontmost skin of two bands picked at rest, 10
//  and 20 cm over the hips joint, read ahead of the line from the hips
//  joint to the neck's, posed by the game's own pose stack. The run's fit
//  once took its lean back by bending the lowest spine joint 24 degrees
//  backward over a pelvis tipped 23 forward, which carried the navel 2.2
//  cm and the band over it 2.1 cm further out than he stands.

/** Half the height of a band, in metres. */
const bandHalf = 0.012;
/** Each band's height over the hips joint, in metres. */
const rises = { navel: 0.1, upper: 0.2 } as const;
/** How far either side of his middle a band reaches, in metres. */
const bandReach = 0.12;
/** Poses read a second, through the clip's whole length. */
const rate = 30;
/** Frames a page draws a second, at which the start is read. */
const frameRate = 60;
/** Metres a band may stand further out in the sprint than standing. */
const mostSwell = 0.01;
/** Degrees the sprint's trunk leans forward at least, on average: the
 *  fit keeps the 14 the cold readers judged. */
const leastLean = 12;
/** Degrees it leans at most: the pack's own 34 hid his head behind his
 *  pack from the player's camera. */
const mostLean = 20;

type Keeper = Awaited<ReturnType<typeof dressKeeper>>;
type Band = keyof typeof rises;

let keeper: Keeper;
let mesh: SkinnedMesh;
const bands: Record<Band, number[]> = { navel: [], upper: [] };
/** His forward along the ground, from his stand. */
let forward: Vector3;

const joint = (
    name: "hips" | "neck" | "leftToes" | "rightToes" | "leftFoot" | "rightFoot",
) =>
    keeper.body.vrm.humanoid
        .getRawBoneNode(name)!
        .getWorldPosition(new Vector3());

beforeAll(async () => {
    keeper = await dressKeeper();
    const { vrm } = keeper.body;
    mesh = requireKeeperBodyMesh(vrm.scene);
    vrm.scene.updateMatrixWorld(true);
    forward = joint("leftToes")
        .sub(joint("leftFoot"))
        .add(joint("rightToes").sub(joint("rightFoot")))
        .setY(0)
        .normalize();
    const across = new Vector3(0, 1, 0).cross(forward);
    const hips = joint("hips");
    const at = new Vector3();
    for (
        let vertex = 0;
        vertex < mesh.geometry.attributes.position.count;
        vertex++
    ) {
        mesh.getVertexPosition(vertex, at)
            .applyMatrix4(mesh.matrixWorld)
            .sub(hips);
        if (at.dot(forward) <= 0 || Math.abs(at.dot(across)) > bandReach)
            continue;
        for (const band of Object.keys(rises) as Band[])
            if (Math.abs(at.y - rises[band]) < bandHalf)
                bands[band].push(vertex);
    }
});

afterAll(() => {
    keeper.body.undress();
    keeper.world.destroy();
});

/** Each band's frontmost skin ahead of the hips-to-neck line, in metres,
 *  and that line's lean forward, in degrees, as posed now. */
function readFront() {
    mesh.updateMatrixWorld(true);
    const hips = joint("hips");
    const line = joint("neck").sub(hips).normalize();
    const ahead = forward
        .clone()
        .addScaledVector(line, -forward.dot(line))
        .normalize();
    const at = new Vector3();
    const front = {} as Record<Band, number>;
    for (const band of Object.keys(rises) as Band[]) {
        front[band] = -Infinity;
        for (const vertex of bands[band]) {
            mesh.getVertexPosition(vertex, at)
                .applyMatrix4(mesh.matrixWorld)
                .sub(hips);
            front[band] = Math.max(front[band], at.dot(ahead));
        }
    }
    const lean = MathUtils.radToDeg(Math.atan2(line.dot(forward), line.y));
    return { front, lean };
}

/** Each band's most forward read through `clip`, and the line's mean
 *  lean. */
function readClip(clip: string) {
    const loaded = keeper.body.clips.get(clip);
    if (!loaded) throw new Error(`The keeper loads no clip "${clip}".`);
    playClip(requireAuthority(keeper.world), keeper.character, clip, {
        slot: ClipSlot.FullBody,
        fadeSeconds: 0,
    });
    const most: Record<Band, number> = { navel: -Infinity, upper: -Infinity };
    let lean = 0;
    const frames = Math.ceil(loaded.duration * rate);
    for (let frame = 0; frame < frames; frame++) {
        keeper.body.step(1, 1 / rate);
        const read = readFront();
        for (const band of Object.keys(rises) as Band[])
            most[band] = Math.max(most[band], read.front[band]);
        lean += read.lean / frames;
    }
    return { most, lean };
}

/** Seconds of the start read: the run is whole under him by 0.37 s. */
const startSeconds = 0.6;

/** Seconds he jogs before Shift, in the start from a jog. */
const jogSeconds = 1;

/** His ground speed on one tick, and his held gun's state, null with
 *  none. */
interface Moved {
    speed: number;
    held: string | null;
}

/** His ground speed and held state each tick from a stand, or from
 *  `jogSeconds` of a jog, as forward and Shift are held, on the game's own
 *  plugins, with `gun` taken first or none, and the world's tick rate. */
function recordSprintStart(
    site: ReturnType<typeof makeSite>,
    {
        fromJog = false,
        gun = null,
    }: {
        fromJog?: boolean;
        gun?: WeaponId.Revolver | WeaponId.Rifle | null;
    } = {},
) {
    const { character, step, world, player } = site;
    if (gun) {
        addItem(requireAuthority(world), character, { item: gun, count: 1 });
        selectGun(world, { player, character }, gun);
        step(3);
    }
    const heldPose = gun ? readHeldPose(character).pose : null;
    //  His sprint runs at 6.25 over 3.75 of his jog (`sprint.test.ts`).
    const jogSpeed = readMoveSpeed(character);
    const sprintSpeed = (jogSpeed * 6.25) / 3.75;
    const tickRate = readTickRate(world);
    const moved: Moved[] = [];
    const record = (seconds: number) => {
        for (let tick = 0; tick < seconds * tickRate; tick++) {
            step();
            moved.push({
                speed: character.get(CharacterTrait)!.groundSpeed,
                held: gun ? readHeldPose(character).state : null,
            });
        }
    };
    sendPlayerInput(character, characters.inputs.move, { x: 0, y: 1 });
    if (fromJog) record(jogSeconds);
    const jogged = moved.at(-1)?.speed ?? 0;
    sendPlayerInput(character, sprinting.inputs.sprint, true);
    record(startSeconds);
    return {
        moved,
        heldPose,
        tickRate,
        jogSpeed,
        jogged,
        sprintSpeed,
        isSprinting: isSprinting(character),
    };
}

/** Moves him along his forward at `speed` in pose state `state`, as his
 *  locomotion reads it, in his held gun's state `held`, numbered as
 *  `PoseTrait.heldPoseState` numbers it. */
function move(speed: number, state: PoseState, held = 0) {
    setTraitForTest(
        keeper.character,
        VelocityTrait,
        forward.clone().multiplyScalar(speed),
    );
    setTraitForTest(keeper.character, CharacterTrait, { groundSpeed: speed });
    setTraitForTest(keeper.character, PoseTrait, {
        state,
        heldPoseState: held,
    } as never);
}

/** Each band's front standing after a 3 s stand, and its most forward
 *  through `moved`, a sprint's start from there, every page frame,
 *  through his locomotion's own blend, with `gun` in his hand or none. */
function readStart(
    moved: readonly Moved[],
    tickRate: number,
    gun: WeaponId.Revolver | WeaponId.Rifle | null = null,
) {
    stopClip(requireAuthority(keeper.world), keeper.character, {
        slot: ClipSlot.FullBody,
    });
    const states = holdKeeperGun(keeper, gun);
    /** The number `PoseTrait.heldPoseState` gives the held state `held`. */
    const number = (held: string | null) => {
        if (held === null) return 0;
        const at = states.indexOf(held);
        if (at < 0) throw new Error(`The gun holds no state "${held}".`);
        return at;
    };
    move(0, PoseState.Idle, number(moved[0]?.held ?? null));
    keeper.body.step(3 * frameRate, 1 / frameRate);
    const standing = readFront().front;
    const most: Record<Band, number> = { navel: -Infinity, upper: -Infinity };
    const framesPerTick = frameRate / tickRate;
    //  A page resolves a grounded body its steer pushes to the run's pose,
    //  whose legs blend by speed from the jog to the sprint
    //  (`resolvePoseRecord`).
    for (const { speed, held } of moved) {
        move(speed, PoseState.Run, number(held));
        for (let frame = 0; frame < framesPerTick; frame++) {
            keeper.body.step(1, 1 / frameRate);
            const { front } = readFront();
            for (const band of Object.keys(rises) as Band[])
                most[band] = Math.max(most[band], front[band]);
        }
    }
    move(0, PoseState.Idle);
    holdKeeperGun(keeper, null);
    return { standing, most };
}

describe("the keeper's belly in the sprint", () => {
    it("picks both bands across his front", () => {
        expect(bands.navel.length).toBeGreaterThan(20);
        expect(bands.upper.length).toBeGreaterThan(20);
    });

    it(`stands no band more than ${mostSwell * 100} cm further out than standing, his trunk leaning at least ${leastLean} degrees`, () => {
        const standing = readClip("idle");
        const sprint = readClip("run");
        //  Measured 2026-11-22: the navel -0.7 cm and the band over it
        //  -1.4 against standing, the trunk leaning 13.4 degrees, where
        //  the old fit read +2.2 and +2.1 at a lean of 14.4.
        expect(sprint.most.navel - standing.most.navel).toBeLessThan(mostSwell);
        expect(sprint.most.upper - standing.most.upper).toBeLessThan(mostSwell);
        expect(sprint.lean).toBeGreaterThan(leastLean);
        expect(sprint.lean).toBeLessThan(mostLean);
    });

    worldIt(
        `stands no band more than ${mostSwell * 100} cm further out at a sprint's start from a stand`,
        ({ createTestWorld }) => {
            //  The start as forward and Shift make it on the game's plugins,
            //  posed every page frame on the dressed keeper. Measured
            //  2026-11-22 from the stand: the navel -0.1 cm and the band over
            //  it +0.1, where the old fit read +2.5 and +2.7.
            const sprint = recordSprintStart(makeSite(createTestWorld));
            expect(sprint.isSprinting).toBe(true);
            expect(sprint.moved.at(-1)?.speed).toBeCloseTo(
                sprint.sprintSpeed,
                2,
            );
            expect(Number.isInteger(frameRate / sprint.tickRate)).toBe(true);
            const { standing, most } = readStart(sprint.moved, sprint.tickRate);
            expect(most.navel - standing.navel).toBeLessThan(mostSwell);
            expect(most.upper - standing.upper).toBeLessThan(mostSwell);
        },
    );

    worldIt(
        `stands no band more than ${mostSwell * 100} cm further out at a sprint's start from a jog, the rifle carried`,
        ({ createTestWorld }) => {
            //  Shift pressed after a second's jog, as the belly was seen in
            //  play, his rifle's held pose lowered over the jog and its
            //  sprint's over the sprint.
            const sprint = recordSprintStart(makeSite(createTestWorld), {
                fromJog: true,
                gun: WeaponId.Rifle,
            });
            //  His rifle as the game resolves it: lowered over the jog,
            //  its sprint's hold once he sprints.
            expect(sprint.heldPose).toBe(keeperRiflePose);
            expect(sprint.moved[0]?.held).toBe("lowered");
            expect(sprint.moved.at(-1)?.held).toBe("sprinting");
            expect(sprint.jogged).toBeCloseTo(sprint.jogSpeed, 2);
            expect(sprint.isSprinting).toBe(true);
            expect(sprint.moved.at(-1)?.speed).toBeCloseTo(
                sprint.sprintSpeed,
                2,
            );
            const { standing, most } = readStart(
                sprint.moved,
                sprint.tickRate,
                WeaponId.Rifle,
            );
            expect(most.navel - standing.navel).toBeLessThan(mostSwell);
            expect(most.upper - standing.upper).toBeLessThan(mostSwell);
        },
    );
});

describe("the keeper's belly in the jog", () => {
    it(`stands no band more than ${mostSwell * 100} cm further out than standing`, () => {
        //  The fitted take's runner stands tall with the pelvis tipped
        //  forward and the chest bent back, so his coat read as a belly
        //  until the fit leaned the trunk as the keyed jog's
        //  (scripts/motion-fit/README.md).
        const standing = readClip("idle");
        const jog = readClip("jog");
        //  Measured 2026-12-02: the navel and the band over it both 1.0
        //  cm inside standing, the trunk leaning 5.7 degrees.
        expect(jog.most.navel - standing.most.navel).toBeLessThan(mostSwell);
        expect(jog.most.upper - standing.most.upper).toBeLessThan(mostSwell);
    });
});
