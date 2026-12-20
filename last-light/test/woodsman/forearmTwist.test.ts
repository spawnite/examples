// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Vector3, type Object3D, type SkinnedMesh } from "three";
import { ClipSlot, Hand } from "@spawnite/engine";
import {
    ItemInHandTrait,
    playClip,
    PoseTrait,
    requireAuthority,
    stopClip,
} from "@spawnite/engine/core";
import { addTraitForTest, setTraitForTest } from "@spawnite/engine/testing";
import {
    dressKeeper,
    holdKeeperGun,
    requireKeeperBodyMesh,
} from "../keeperPoses";
import { Tool } from "../../src/gathering/tool";
import { keeperToolItemHolds, toolClips } from "../../src/woodsman/toolPose";
import { WeaponId } from "../../src/weapons/arms";
import { keeperRiflePose } from "../../src/weapons/keeperHolds";

//  How wide the keeper's elbow and wrist read where his clips turn the
//  forearm far about its own line or bend the elbow deep: the least width
//  of a ring of skin at each joint, posed by the game's own pose stack,
//  over the same ring at rest. With one rigid bone a forearm, all of a turn
//  lands in the ring two bones blend, which pinches to a starburst; the
//  forearm's twist nodes spread the turn along it
//  (`scripts/woodsman/twist.ts`). With the elbow's ring blended between two
//  bones, a deep bend folds it flat across the joint; the half-bend node
//  takes half the bend (`scripts/woodsman/halfBend.ts`).
//
//  Two measures. "Fore" is the least width across the forearm's line. An
//  elbow's ring that stays round but tilts with half the bend reads
//  cos(bend/2) on it, 0.52 at 118 degrees, so fore cannot tell a round
//  elbow from a flattened one at a deep bend. "Joint" is the least width
//  across the line halfway between the upper arm's and the forearm's, the
//  elbow's own cross-section, which a round elbow keeps whole at any bend.

/** Half a ring's length along the forearm, and how far from its line a
 *  vertex may stand, in metres. */
const ringHalf = 0.01;
const ringRadius = 0.1;
const rate = 30;

type Keeper = Awaited<ReturnType<typeof dressKeeper>>;
type Side = "Left" | "Right";
type Joint = "elbow" | "wrist";
type Measure = "fore" | "joint";
/** A ring and the line its width is read across; "joint" reads an
 *  elbow's alone. */
type Reading = readonly [Side, Joint, Measure];

let keeper: Keeper;
let mesh: SkinnedMesh;
const nodes = new Map<string, Object3D>();
const rings = new Map<string, number[]>();
const restWidths = new Map<string, number>();

const node = (name: string) => {
    const found = nodes.get(name);
    if (!found) throw new Error(`The keeper has no node named ${name}.`);
    return found;
};
const ringKey = (side: Side, joint: Joint) => `${side} ${joint}`;
const jointOf = (side: Side, joint: Joint) =>
    joint === "elbow" ? `${side}ForeArm` : `${side}Hand`;

/** The ring's least width across `line` as posed now, in metres: the
 *  narrowest of its widths at each degree round the line. */
function readWidth(side: Side, joint: Joint, line: Vector3) {
    const across = new Vector3(0, 1, 0).cross(line);
    if (across.length() < 0.1) across.set(1, 0, 0).cross(line);
    across.normalize();
    const other = line.clone().cross(across);
    const at = new Vector3();
    const points = rings.get(ringKey(side, joint))!.map((vertex) => {
        mesh.getVertexPosition(vertex, at).applyMatrix4(mesh.matrixWorld);
        return [at.dot(across), at.dot(other)] as const;
    });
    let least = Infinity;
    for (let degree = 0; degree < 180; degree++) {
        const cos = Math.cos((degree * Math.PI) / 180);
        const sin = Math.sin((degree * Math.PI) / 180);
        let low = Infinity;
        let high = -Infinity;
        for (const [x, y] of points) {
            const along = x * cos + y * sin;
            low = Math.min(low, along);
            high = Math.max(high, along);
        }
        least = Math.min(least, high - low);
    }
    return least;
}

/** The line a measure reads a side's ring across, as posed now. */
function readLine(side: Side, measure: Measure) {
    const place = (name: string) => node(name).getWorldPosition(new Vector3());
    const elbow = place(`${side}ForeArm`);
    const fore = place(`${side}Hand`).sub(elbow).normalize();
    if (measure === "fore") return fore;
    const upper = elbow.sub(place(`${side}Arm`)).normalize();
    return upper.add(fore).normalize();
}

beforeAll(async () => {
    keeper = await dressKeeper();
    mesh = requireKeeperBodyMesh(keeper.body.vrm.scene);
    keeper.body.vrm.scene.updateMatrixWorld(true);
    keeper.body.vrm.scene.traverse((object) => {
        if (object.name && !nodes.has(object.name))
            nodes.set(object.name, object);
    });
    //  Each ring's vertices, picked at rest round its joint.
    const position = mesh.geometry.attributes.position;
    const at = new Vector3();
    for (const side of ["Left", "Right"] as const) {
        const elbow = node(`${side}ForeArm`).getWorldPosition(new Vector3());
        const line = node(`${side}Hand`)
            .getWorldPosition(new Vector3())
            .sub(elbow)
            .normalize();
        for (const joint of ["elbow", "wrist"] as const) {
            const centre = node(jointOf(side, joint)).getWorldPosition(
                new Vector3(),
            );
            const ring: number[] = [];
            for (let vertex = 0; vertex < position.count; vertex++) {
                mesh.getVertexPosition(vertex, at)
                    .applyMatrix4(mesh.matrixWorld)
                    .sub(centre);
                const along = at.dot(line);
                const out = at.addScaledVector(line, -along).length();
                if (Math.abs(along) < ringHalf && out < ringRadius)
                    ring.push(vertex);
            }
            rings.set(ringKey(side, joint), ring);
            restWidths.set(ringKey(side, joint), readWidth(side, joint, line));
        }
    }
}, 180_000);

afterAll(() => {
    keeper.body.undress();
    keeper.world.destroy();
});

/** Each frame's width of the rings `read` names, across the line each
 *  names, over the ring's rest width across the forearm. */
function readShares(read: readonly Reading[]) {
    keeper.body.vrm.scene.updateMatrixWorld(true);
    return read.map(
        ([side, joint, measure]) =>
            readWidth(side, joint, readLine(side, measure)) /
            restWidths.get(ringKey(side, joint))!,
    );
}

/** Each of `read`'s least shares over `clip` played on his upper body from
 *  its first frame to its last, the last held. */
function readLeastOverClip(clip: string, read: readonly Reading[]) {
    const { world, character, body } = keeper;
    const length = body.clips.get(clip)?.duration;
    if (length === undefined)
        throw new Error(`The keeper loads no clip "${clip}".`);
    const authority = requireAuthority(world);
    playClip(authority, character, clip, {
        slot: ClipSlot.UpperBody,
        fadeSeconds: 0,
        hold: true,
    });
    const least = read.map(() => Infinity);
    //  A step draws the clip's time before it, so the first draws 0 and
    //  the last a time at or past the clip's end.
    for (let frame = 0; frame <= Math.ceil(length * rate); frame++) {
        body.step(1, 1 / rate);
        readShares(read).forEach((share, at) => {
            least[at] = Math.min(least[at], share);
        });
    }
    stopClip(authority, character, { slot: ClipSlot.UpperBody });
    return least;
}

/** The least share of each of `read`'s rings over `clip` played on his
 *  upper body with the hatchet in his right hand. */
function readAxeClip(clip: string, read: readonly Reading[]) {
    const { character, body } = keeper;
    const value = { right: Tool.Axe, left: null };
    if (character.has(ItemInHandTrait))
        setTraitForTest(character, ItemInHandTrait, value);
    else addTraitForTest(character, ItemInHandTrait, value);
    body.drawHold(Hand.Right, keeperToolItemHolds[Tool.Axe]);
    body.step(30, 1 / rate);
    const least = readLeastOverClip(clip, read);
    setTraitForTest(character, ItemInHandTrait, { right: null, left: null });
    body.drawHold(Hand.Right, null);
    body.step(30, 1 / rate);
    return least;
}

/** The least share of each of `read`'s rings over `clip` played on his
 *  upper body with `gun` in his hands. */
function readGunClip(
    gun: WeaponId.Rifle | WeaponId.Revolver,
    clip: string,
    read: readonly Reading[],
) {
    holdKeeperGun(keeper, gun);
    keeper.body.step(30, 1 / rate);
    const least = readLeastOverClip(clip, read);
    holdKeeperGun(keeper, null);
    keeper.body.step(30, 1 / rate);
    return least;
}

/** The least share of each of `read`'s rings over two breaths with the
 *  rifle raised at a level aim. */
function readRaisedRifle(read: readonly Reading[]) {
    const state = keeperRiflePose.raisedState ?? "raised";
    const { character, body } = keeper;
    const states = holdKeeperGun(keeper, WeaponId.Rifle);
    setTraitForTest(character, PoseTrait, {
        isRaised: true,
        isAiming: true,
        aimPitchRadians: 0,
        heldPoseState: states.indexOf(state),
    });
    body.step(45);
    const least = read.map(() => Infinity);
    for (let frame = 0; frame < 30; frame++) {
        body.step(15);
        readShares(read).forEach((share, at) => {
            least[at] = Math.min(least[at], share);
        });
    }
    holdKeeperGun(keeper, null);
    setTraitForTest(character, PoseTrait, {
        isRaised: false,
        isAiming: false,
        aimPitchRadians: 0,
        heldPoseState: 0,
    });
    body.step(30);
    return least;
}

describe("the keeper's forearm rings where his clips twist the forearm", () => {
    it("picks a ring round each elbow and wrist", () => {
        for (const [key, ring] of rings) {
            expect(ring.length, key).toBeGreaterThan(20);
            expect(restWidths.get(key), key).toBeGreaterThan(0.04);
        }
    });

    //  The twist nodes alone read the elbows' fore and joint at 0.67 and
    //  0.86 on the axe's equip and stow, 0.24 and 0.54 on the rifle's reload and 0.50
    //  and 0.75 on the revolver's. A wrist's ring keeps its width with or
    //  without the half-bend, so its floor holds the twist nodes from
    //  pinching it. The half-bend reads the axe's elbow at 0.82 and 0.99
    //  and its wrist at 0.80 in the equip and the stow, and 0.99 or more in
    //  the carry.
    it.each([
        ["equip", toolClips[Tool.Axe].equip],
        ["carry", toolClips[Tool.Axe].carry],
        ["stow", toolClips[Tool.Axe].unequip],
    ])(
        "keeps the axe %s's right elbow round and its wrist open",
        (_, clip) => {
            const [fore, joint, wrist] = readAxeClip(clip, [
                ["Right", "elbow", "fore"],
                ["Right", "elbow", "joint"],
                ["Right", "wrist", "fore"],
            ]);
            expect(fore).toBeGreaterThan(0.75);
            expect(joint).toBeGreaterThan(0.93);
            expect(wrist).toBeGreaterThan(0.7);
        },
        120_000,
    );

    it("keeps the raised rifle's left elbow round and its wrist open", () => {
        const [fore, joint, wrist] = readRaisedRifle([
            ["Left", "elbow", "fore"],
            ["Left", "elbow", "joint"],
            ["Left", "wrist", "fore"],
        ]);
        //  The half-bend reads 0.99, 1.00 and 0.99.
        expect(fore).toBeGreaterThan(0.85);
        expect(joint).toBeGreaterThan(0.9);
        expect(wrist).toBeGreaterThan(0.9);
    }, 120_000);

    //  The rifle's reload bends the right elbow to 118 degrees, where fore
    //  can read no more than cos(59°), 0.52, on a round ring.
    it("keeps the rifle reload's right elbow round", () => {
        const [fore, joint] = readGunClip(
            WeaponId.Rifle,
            "blackwood-rifle-reload",
            [
                ["Right", "elbow", "fore"],
                ["Right", "elbow", "joint"],
            ],
        );
        //  The half-bend reads 0.50 and 0.98.
        expect(fore).toBeGreaterThan(0.45);
        expect(joint).toBeGreaterThan(0.9);
    }, 120_000);

    //  The revolver's reload bends the left elbow to 92 degrees, where fore
    //  can read no more than cos(46°), 0.69.
    it("keeps the revolver reload's left elbow round", () => {
        const [fore, joint] = readGunClip(
            WeaponId.Revolver,
            "revolver-reload",
            [
                ["Left", "elbow", "fore"],
                ["Left", "elbow", "joint"],
            ],
        );
        //  The half-bend reads 0.69 and 0.99.
        expect(fore).toBeGreaterThan(0.62);
        expect(joint).toBeGreaterThan(0.9);
    }, 120_000);
});
