// @vitest-environment node
import { Quaternion, Vector3 } from "three";
import { expect, it, onTestFinished } from "vitest";
import { Hand, HoldPlacement } from "@spawnite/engine";
import {
    CharacterTrait,
    ItemInHandTrait,
    measureRaisedReach,
    PoseState,
    PoseTrait,
    readGameSeconds,
    TransformTrait,
    TurnSide,
    TurnTrait,
} from "@spawnite/engine/core";
import {
    addTraitForTest,
    readHandsReport,
    setTraitForTest,
} from "@spawnite/engine/testing";
import { dressKeeper } from "./keeperPoses";
import { GunFamily } from "../src/weapons/gunFamily";
import { readGunSockets, readGunSway } from "../src/weapons/keeperHolds";
import { WeaponId } from "../src/weapons/arms";
import "../src/weapons/arms.plugin";

//  The keeper raised and standing 40 degrees off his planted feet, through
//  the room's own pose stack: his idle stands square while his raised
//  poses were keyed over the engine's idle, 13.3 degrees to his right, so
//  his chest spends that much of the spine's cap at rest. His declared
//  idle stance pivots his feet sooner to the right, so his chest and his
//  gun stay on the aim to both sides.

const degree = Math.PI / 180;
const up = new Vector3(0, 1, 0);

/** Degrees `node` heads left of +z about up, as the world turns it. */
function readHeading(node: { getWorldQuaternion(q: Quaternion): Quaternion }) {
    const forward = new Vector3(0, 0, 1).applyQuaternion(
        node.getWorldQuaternion(new Quaternion()),
    );
    return Math.atan2(forward.x, forward.z) / degree;
}

/** The keeper raised with `gun`, the aim `lag` degrees left of his feet
 *  planted on 0, and a writer of his turn record. */
async function raiseKeeper(
    gun: "rifle" | "revolver",
    lag: number,
    isCrouched = false,
) {
    const keeper = await dressKeeper();
    const { character, body } = keeper;
    onTestFinished(() => {
        body.undress();
        keeper.world.destroy();
    });
    const family = gun === "rifle" ? GunFamily.Rifle : GunFamily.Revolver;
    const value = {
        right: gun === "rifle" ? WeaponId.Rifle : WeaponId.Revolver,
        left: null,
    };
    if (character.has(ItemInHandTrait))
        setTraitForTest(character, ItemInHandTrait, value);
    else addTraitForTest(character, ItemInHandTrait, value);
    body.drawHold(Hand.Right, {
        placement: HoldPlacement.Pose,
        handSockets: readGunSockets(family) ?? undefined,
        sway: readGunSway(family),
    });
    setTraitForTest(character, CharacterTrait, { isCrouched });
    /** Turns the aim to `degrees` left of the planted feet. */
    const look = (degrees: number) => {
        const aim = degrees * degree;
        character.get(TransformTrait)?.rotation.setFromAxisAngle(up, aim);
        setTraitForTest(character, PoseTrait, {
            state: isCrouched ? PoseState.CrouchIdle : PoseState.Idle,
            aimHeadingRadians: aim,
            isRaised: true,
            isAiming: true,
            aimPitchRadians: 0,
            strafe: true,
        });
    };
    look(lag);
    const record = {
        plantedHeadingRadians: 0,
        turnStartAtSeconds: 0,
        turnClip: "",
        turnPlayRate: 1,
        turnStartOffsetRadians: 0,
    };
    const writeTurn = (turn: typeof record) =>
        character.has(TurnTrait)
            ? setTraitForTest(character, TurnTrait, turn)
            : addTraitForTest(character, TurnTrait, turn);
    writeTurn(record);
    return { ...keeper, look, writeTurn };
}

/** The upper chest's heading and the gun's, after the keeper stands
 *  raised with the aim `lag` degrees left of his planted feet. */
async function standRaised(gun: "rifle" | "revolver", lag: number) {
    const { body } = await raiseKeeper(gun, lag);
    body.step(90, 1 / 60);
    const chest = body.vrm.humanoid.getRawBoneNode("upperChest");
    //  The room's body hangs each hand's item anchor under its scene, the
    //  right first, set by matrix: the frame the drawn gun's group takes.
    const anchor = body.vrm.scene.children.find(
        (child) => child.type === "Group" && !child.matrixAutoUpdate,
    );
    if (!chest || !anchor)
        throw new Error("The keeper has no chest or anchor.");
    const turn = anchor.getWorldQuaternion(new Quaternion());
    const way = new Vector3(0, 0, -1).applyQuaternion(turn);
    return {
        chest: readHeading(chest),
        gun: Math.atan2(-way.x, -way.z) / degree,
    };
}

/** Degrees `heading` stands off `rest` turned by `lag`, wrapped. */
const off = (heading: number, rest: number, lag: number) =>
    ((((heading - rest - lag) % 360) + 540) % 360) - 180;

for (const gun of ["revolver", "rifle"] as const)
    it(`keeps a raised keeper's chest and ${gun} on the aim standing 40 degrees off his feet to either side`, async () => {
        const rest = await standRaised(gun, 0);
        for (const lag of [40, -40]) {
            const stood = await standRaised(gun, lag);
            expect(Math.abs(off(stood.chest, rest.chest, lag))).toBeLessThan(
                0.5,
            );
            expect(Math.abs(off(stood.gun, rest.gun, lag))).toBeLessThan(0.5);
        }
    });

/** Whether the keeper's support hand stands off his gun's support socket:
 *  over 1 cm from it, or not reaching for it whole, as a hands stage that
 *  skipped the hand would leave it. */
function isSupportOff(character: Parameters<typeof readHandsReport>[0]) {
    const { left } = readHandsReport(character);
    //  Each test passes only on a measurement it can read, so a distance
    //  that is no number counts as off.
    const isOn =
        left.target === "support" &&
        left.weight === 1 &&
        left.reachError >= 0 &&
        left.reachError <= 0.01;
    return !isOn;
}

/** Seconds after a raised turn of 60 degrees toward `side` starts before
 *  the gun hand, read in the upper chest's frame, stays within 1 cm of where
 *  it ends, and the frames the support hand stands over 1 cm off its
 *  socket. */
async function turnRaised(gun: "rifle" | "revolver", clip: string) {
    const side = clip.includes("left") ? 1 : -1;
    const { character, body, world, writeTurn } = await raiseKeeper(
        gun,
        side * 60,
    );
    body.step(40, 1 / 60);
    writeTurn({
        plantedHeadingRadians: 0,
        turnStartAtSeconds: readGameSeconds(world),
        turnClip: clip,
        turnPlayRate: 1,
        turnStartOffsetRadians: side * 60 * degree,
    });
    const chest = body.vrm.humanoid.getRawBoneNode("upperChest");
    const hand = body.vrm.humanoid.getRawBoneNode("rightHand");
    if (!chest || !hand) throw new Error("The keeper has no chest or hand.");
    const places: Vector3[] = [];
    let supportFrames = 0;
    const length = body.clips.get(clip)?.duration;
    if (length === undefined) throw new Error(`The keeper has no ${clip}.`);
    for (let frame = 0; frame < Math.round((length + 0.6) * 60); frame++) {
        body.step(1, 1 / 60);
        places.push(chest.worldToLocal(hand.getWorldPosition(new Vector3())));
        if (isSupportOff(character)) supportFrames++;
    }
    const end = places.at(-1) ?? new Vector3();
    let last = places.length - 1;
    while (last >= 0 && places[last].distanceTo(end) <= 0.01) last--;
    return { settleSeconds: (last + 1) / 60, supportFrames };
}

for (const gun of ["revolver", "rifle"] as const)
    it(`settles a raised keeper's ${gun} through a turn to his right as soon as to his left, the support hand on its socket`, async () => {
        for (const [left, right] of [
            ["turn-left", "turn-right"],
            ["turn-left-180", "turn-right-180"],
        ]) {
            const toLeft = await turnRaised(gun, left);
            const toRight = await turnRaised(gun, right);
            //  Before the stance counted, a turn to the right settled 0.27
            //  to 0.67 s late.
            expect(toLeft.settleSeconds, left).toBeLessThanOrEqual(0.1);
            expect(toRight.settleSeconds, right).toBeLessThanOrEqual(0.1);
            expect(toRight.settleSeconds, right).toBeLessThanOrEqual(
                toLeft.settleSeconds + 0.1,
            );
            expect(toRight.supportFrames, right).toBeLessThanOrEqual(2);
            expect(toLeft.supportFrames, left).toBeLessThanOrEqual(2);
        }
    });

//  The room's step reads the crouch from its own record and the page from
//  the drawn pose: both read the keeper's crouch idle, which stands 7.8
//  degrees nearer the raised poses' keyed stance than his standing idle.
for (const gun of ["revolver", "rifle"] as const)
    it(`draws a crouched raised keeper's ${gun} lag held at the reach the room steps his feet by, toward each side`, async () => {
        const { character, body, look } = await raiseKeeper(gun, 0, true);
        const leg = body.vrm.humanoid.getRawBoneNode("leftUpperLeg");
        if (!leg) throw new Error("The keeper has no upper leg.");
        body.step(60, 1 / 60);
        const rest = readHeading(leg);
        const reaches = [];
        for (const lag of [60, -60]) {
            look(lag);
            body.step(60, 1 / 60);
            const drawn = lag - off(readHeading(leg), rest, 0);
            const room = measureRaisedReach(character, undefined, {
                side: lag > 0 ? TurnSide.Left : TurnSide.Right,
            });
            expect(Math.abs(drawn), `${lag}`).toBeCloseTo(room / degree, 1);
            reaches.push(room / degree);
        }
        expect(reaches[0]).toBeCloseTo(45, 3);
        expect(reaches[1]).toBeCloseTo(45 + (-0.2325 + 0.0965) / degree, 1);
    });

//  The look crosses the feet within one frame at the reach, each way: the
//  drawn lag swings from one side's reach to the other's.
for (const gun of ["revolver", "rifle"] as const)
    it(`keeps a raised keeper's support hand on its ${gun} socket through a look that reverses at the reach within one frame`, async () => {
        for (const side of [1, -1]) {
            const { character, body, look } = await raiseKeeper(gun, side * 60);
            body.step(60, 1 / 60);
            look(-side * 60);
            let offFrames = 0;
            for (let frame = 0; frame < 60; frame++) {
                body.step(1, 1 / 60);
                if (isSupportOff(character)) offFrames++;
            }
            expect(offFrames, `side ${side}`).toBe(0);
        }
    });
