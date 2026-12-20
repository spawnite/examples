// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MathUtils, Quaternion, Vector3, type SkinnedMesh } from "three";
import { ClipSlot } from "@spawnite/engine";
import { playClip, requireAuthority } from "@spawnite/engine/core";
import { dressKeeper, requireKeeperBodyMesh } from "../keeperPoses";

//  How wide the keeper's waist reads from straight in front through his
//  side steps: the width across him of two bands of his skin, picked at
//  rest at the hips joint's height (the belt) and 10 cm over it (the
//  navel), posed by the game's own pose stack. The auto-rig's weights let
//  the thighs carry the waist's sides, so a side step's thigh, swinging 29
//  degrees across and 47 out, drew his middle 33 cm wide and then 47.

/** Half the height of a band, in metres. */
const bandHalf = 0.012;
/** The navel band's height over the hips joint, in metres. */
const navelRise = 0.1;
/** Poses read a second, from the clip's start through its whole length. */
const rate = 30;
/** Degrees each thigh must swing to the side against the pelvis for a
 *  clip to count as a side step: a clip that drives no side swing reads
 *  its waist as 1. */
const leastSideSwing = 20;

type Keeper = Awaited<ReturnType<typeof dressKeeper>>;

let keeper: Keeper;
let mesh: SkinnedMesh;
let bands: { belt: number[]; navel: number[] };
/** Each band's vertices' places across him from the hips joint as picked,
 *  in metres. */
let across: { belt: number[]; navel: number[] };
/** His right and his down at rest, in the hips bone's own axes. */
let pelvisRight: Vector3;
let pelvisDown: Vector3;

beforeAll(async () => {
    keeper = await dressKeeper();
    const { vrm } = keeper.body;
    mesh = requireKeeperBodyMesh(vrm.scene);
    vrm.scene.updateMatrixWorld(true);
    const hipsAt = vrm.humanoid
        .getRawBoneNode("hips")!
        .getWorldPosition(new Vector3());
    const hips = hipsAt.y;
    const toPelvis = vrm.humanoid
        .getRawBoneNode("hips")!
        .getWorldQuaternion(new Quaternion())
        .invert();
    pelvisRight = new Vector3(1, 0, 0).applyQuaternion(toPelvis);
    pelvisDown = new Vector3(0, -1, 0).applyQuaternion(toPelvis);
    const at = new Vector3();
    bands = { belt: [], navel: [] };
    across = { belt: [], navel: [] };
    for (
        let vertex = 0;
        vertex < mesh.geometry.attributes.position.count;
        vertex++
    ) {
        mesh.getVertexPosition(vertex, at).applyMatrix4(mesh.matrixWorld);
        if (Math.abs(at.y - hips) < bandHalf) {
            bands.belt.push(vertex);
            across.belt.push(at.x - hipsAt.x);
        }
        if (Math.abs(at.y - hips - navelRise) < bandHalf) {
            bands.navel.push(vertex);
            across.navel.push(at.x - hipsAt.x);
        }
    }
});

afterAll(() => {
    keeper.body.undress();
    keeper.world.destroy();
});

/** The band's width across him, in metres, as posed now. */
function readWidth(band: readonly number[]) {
    mesh.updateMatrixWorld(true);
    const at = new Vector3();
    let least = Infinity;
    let most = -Infinity;
    for (const vertex of band) {
        mesh.getVertexPosition(vertex, at).applyMatrix4(mesh.matrixWorld);
        least = Math.min(least, at.x);
        most = Math.max(most, at.x);
    }
    return most - least;
}

/** A thigh's swing out to his side against his pelvis as posed now, in
 *  degrees: a roll of the pelvis that carries both thighs reads none. */
function readSideSwing(side: "left" | "right") {
    const { humanoid } = keeper.body.vrm;
    const hip = humanoid
        .getRawBoneNode(`${side}UpperLeg`)!
        .getWorldPosition(new Vector3());
    const knee = humanoid
        .getRawBoneNode(`${side}LowerLeg`)!
        .getWorldPosition(new Vector3());
    const toPelvis = humanoid
        .getRawBoneNode("hips")!
        .getWorldQuaternion(new Quaternion())
        .invert();
    const down = knee.sub(hip).applyQuaternion(toPelvis);
    return MathUtils.radToDeg(
        Math.atan2(down.dot(pelvisRight), down.dot(pelvisDown)),
    );
}

/** Each band's widest over its thinnest through one loop of `clip`, and
 *  how far each thigh swings to the side against the pelvis. */
function readRatios(clip: string) {
    const loaded = keeper.body.clips.get(clip);
    //  A name the body does not load would play nothing and read 1.
    if (!loaded) throw new Error(`The keeper loads no clip "${clip}".`);
    playClip(requireAuthority(keeper.world), keeper.character, clip, {
        slot: ClipSlot.FullBody,
        fadeSeconds: 0,
    });
    const widths = { belt: [] as number[], navel: [] as number[] };
    const swings = { left: [] as number[], right: [] as number[] };
    const frames = Math.ceil(loaded.duration * rate);
    for (let frame = 0; frame < frames; frame++) {
        keeper.body.step(1, 1 / rate);
        widths.belt.push(readWidth(bands.belt));
        widths.navel.push(readWidth(bands.navel));
        swings.left.push(readSideSwing("left"));
        swings.right.push(readSideSwing("right"));
    }
    const ratio = (all: number[]) => Math.max(...all) / Math.min(...all);
    const range = (all: number[]) => Math.max(...all) - Math.min(...all);
    return {
        belt: ratio(widths.belt),
        navel: ratio(widths.navel),
        sideSwing: Math.min(range(swings.left), range(swings.right)),
    };
}

describe("the keeper's waist through a side step", () => {
    it("picks both bands round his whole waist", () => {
        //  Each band reaches 10 cm out on both sides of the hips joint.
        for (const band of [across.belt, across.navel]) {
            expect(Math.min(...band)).toBeLessThan(-0.1);
            expect(Math.max(...band)).toBeGreaterThan(0.1);
        }
    });

    //  The navel's line holds every side gait. The belt, at the hips joint
    //  itself, keeps his hips' and thighs' own shape, so each gait has its
    //  own line a little above what the fix reaches.
    for (const { clip, belt: beltLine } of [
        { clip: "strafe-left", belt: 1.22 },
        { clip: "strafe-right", belt: 1.22 },
        { clip: "walk-strafe-left", belt: 1.12 },
        { clip: "walk-strafe-right", belt: 1.12 },
    ])
        it(`holds ${clip}'s navel within 1.08 of its width and the belt within ${beltLine}`, () => {
            //  With the thighs' weight faded out above the hips joint the
            //  side jogs read 1.01 at the navel, where the thighs'
            //  weight drew 1.41 to 1.42; the belt 1.16 to 1.17 where it
            //  read 1.32 to 1.35, and 1.08 in the aimed walks where it read
            //  1.18.
            const { belt, navel, sideSwing } = readRatios(clip);
            console.log(clip, {
                belt: belt.toFixed(3),
                navel: navel.toFixed(3),
                sideSwing: sideSwing.toFixed(1),
            });
            expect(sideSwing).toBeGreaterThan(leastSideSwing);
            expect(navel).toBeLessThan(1.08);
            expect(belt).toBeLessThan(beltLine);
        });
});
