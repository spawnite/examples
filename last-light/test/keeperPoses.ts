import { join } from "node:path";
import { Vector3, type Object3D, type SkinnedMesh } from "three";
import {
    ClipSlot,
    createGameWorld,
    Hand,
    HoldPlacement,
} from "@spawnite/engine";
import {
    HealthTrait,
    InputTrait,
    ItemInHandTrait,
    playClip,
    PoseTrait,
    requireAuthority,
    stopClip,
} from "@spawnite/engine/core";
import {
    addTraitForTest,
    dressAvatarForTest,
    measurePoseStrain,
    removeTraitForTest,
    setTraitForTest,
    spawnBareCharacter,
    type PosedAvatarForTest,
    type PoseStrain,
} from "@spawnite/engine/testing";
import type { TickRate } from "@spawnite/schema";
import { game } from "../src/game";
import { lanternKeeperAvatar } from "../src/woodsman/forestAvatars";
import { GunFamily } from "../src/weapons/gunFamily";
import {
    keeperRevolverPose,
    keeperRiflePose,
    readGunSockets,
    readGunSway,
} from "../src/weapons/keeperHolds";
import { WeaponId } from "../src/weapons/arms";
import "../src/weapons/arms.plugin";
import { Tool } from "../src/gathering/tool";
import {
    keeperToolItemHolds,
    toolClips,
    toolEquipSeconds,
    toolLetGoSeconds,
    toolTakenSeconds,
} from "../src/woodsman/toolPose";

//  The keeper posed through the game's own pose stack in Node, every clip
//  he loads, every held state of each gun at three aims, each gun's
//  actions and a shot's kick, each frame read by the engine's pose check:
//  what `keeperPoses.test.ts` holds to its margins. No game view runs
//  here, so where a view's own reach overrides the arms on a page, as
//  `weapons/gunActions.ts` does through each gun action, the action's
//  rows read the clip's arms rather than the drawn ones.

/** One frame of the sweep and what the check read of it. */
export interface SweptFrame {
    /** What the keeper did, such as `clip keeper-jog` or `revolver raised
     *  aim 60`. */
    case: string;
    seconds: number;
    strain: PoseStrain;
}

const frameSeconds = 1 / 60;
/** Clips are read at every page frame, 60 a second, which lands on every
 *  key of a clip keyed at 30 or 60 and between them. */
const clipFrames = 1;
/** A held state is read every half second over its idle's whole cycle,
 *  the keeper's 7.5 s breath. */
const heldReads = 16;

/** The guns the sweep holds, one of each family that draws a hold, with
 *  the held pose it resolves to and its action clips. */
const guns = [
    {
        id: WeaponId.Revolver,
        family: GunFamily.Revolver,
        pose: keeperRevolverPose,
        actions: ["revolver-draw", "revolver-stow", "revolver-reload"],
    },
    {
        id: WeaponId.Rifle,
        family: GunFamily.Rifle,
        pose: keeperRiflePose,
        actions: [
            "blackwood-rifle-draw",
            "blackwood-rifle-stow",
            "blackwood-rifle-reload",
            "blackwood-rifle-top-up",
            "blackwood-rifle-rechamber",
        ],
    },
] as const;

/** The pitches a raised gun is read at, in degrees. */
const aimPitches = [-60, 0, 60];

/** The keeper's body, dressed on a fresh world of the game's plugins, at
 *  the game's tick rate or `tickRate`. */
export async function dressKeeper({ tickRate }: { tickRate?: TickRate } = {}) {
    const world = createGameWorld(game, { tickRate });
    const character = spawnBareCharacter(world, {
        position: new Vector3(0, 0, 0),
        facing: 0,
        health: HealthTrait.schema,
    });
    //  A failed dressing releases its world, since no caller holds it yet.
    const body = await dressAvatarForTest(world, character, {
        avatar: lanternKeeperAvatar,
        project: join(import.meta.dirname, ".."),
    }).catch((error: unknown) => {
        world.destroy();
        throw error;
    });
    //  ponytail: the aim offset reads a character's input in place of its
    //  pose's pitch, so a body nobody steers draws every pitch level;
    //  with no input it draws the pose's aim, as the player's
    //  own does from the camera. Lifted when the stage falls back.
    removeTraitForTest(character, InputTrait);
    return { world, character, body };
}

type Keeper = Awaited<ReturnType<typeof dressKeeper>>;

/** Puts the gun `id` in the keeper's right hand, drawn in its held pose
 *  as a page draws it, or empties the hand for null; the gun's held
 *  states, in the order `PoseTrait.heldPoseState` numbers them. */
export function holdKeeperGun(
    keeper: Keeper,
    id: (typeof guns)[number]["id"] | null,
): readonly string[] {
    const gun = guns.find((held) => held.id === id) ?? null;
    hold(keeper, gun);
    return gun?.pose.states ?? [];
}

function hold({ character, body }: Keeper, gun: (typeof guns)[number] | null) {
    const value = { right: gun?.id ?? null, left: null };
    if (character.has(ItemInHandTrait))
        setTraitForTest(character, ItemInHandTrait, value);
    else addTraitForTest(character, ItemInHandTrait, value);
    body.drawHold(
        Hand.Right,
        gun && {
            placement: HoldPlacement.Pose,
            handSockets: readGunSockets(gun.family) ?? undefined,
            sway: readGunSway(gun.family),
        },
    );
}

function pose(
    { character }: Keeper,
    fields: Partial<{
        isRaised: boolean;
        isAiming: boolean;
        aimPitchRadians: number;
        heldPoseState: number;
    }>,
) {
    setTraitForTest(character, PoseTrait, {
        isRaised: false,
        isAiming: false,
        aimPitchRadians: 0,
        heldPoseState: 0,
        ...fields,
    });
}

/** Called on each frame the sweep reads, with the body posed as read. */
export type OnSweptFrame = (
    frame: SweptFrame,
    body: PosedAvatarForTest,
) => void;

/** Called on every frame the sweep poses, read for strain or not: `run`
 *  names a stretch whose frames follow each other at 60 a second as a
 *  page draws them, and `at` the frame within it. */
export type OnPosedFrame = (
    run: string,
    at: string,
    body: PosedAvatarForTest,
) => void;

/** Poses `body` `count` frames of a 60th, handing each to `onPosed`. */
function stepPosed(
    body: PosedAvatarForTest,
    count: number,
    run: string,
    label: string,
    onPosed?: OnPosedFrame,
) {
    for (let frame = 1; frame <= count; frame++) {
        body.step(1, frameSeconds);
        onPosed?.(run, `${label}, frame ${frame}`, body);
    }
}

/** Plays `clip` on `slot` from its start and reads it at 60 frames a
 *  second to its end, the skin at 30. */
function readClip(
    keeper: Keeper,
    clip: string,
    slot: ClipSlot,
    label: string,
    frames: SweptFrame[],
    onFrame?: OnSweptFrame,
    onPosed?: OnPosedFrame,
) {
    const { world, character, body } = keeper;
    const authority = requireAuthority(world);
    const length = body.clips.get(clip)?.duration ?? 0;
    playClip(authority, character, clip, { slot, fadeSeconds: 0 });
    for (let seconds = 0, frame = 0; seconds <= length + 1e-6; frame++) {
        body.step(clipFrames, frameSeconds);
        seconds += clipFrames * frameSeconds;
        frames.push({
            case: label,
            seconds,
            //  The skin, the costliest read, at 30 a second.
            strain: measurePoseStrain(body.rest, { skin: frame % 2 === 0 }),
        });
        onFrame?.(frames.at(-1)!, body);
        onPosed?.(label, `${label} at ${seconds.toFixed(3)} s`, body);
    }
    stopClip(authority, character, { slot });
    body.step(1);
}

/** The hatchet's equip, a carry and its stow, as `toolCarry.ts` plays
 *  them on his upper body with the default fade: his hand empty until the
 *  equip takes the haft, the hold drawn from there, as `WoodsmanTool`
 *  mounts it; the equip stopped at its end to fade into the carry; the
 *  stow stopped at its let-go, the hold gone with it, to fade to his empty
 *  hands. Posed for `onPosed` alone, since the strain rows are the axe
 *  clips' own. */
function poseAxeCarry(keeper: Keeper, onPosed?: OnPosedFrame) {
    const { world, character, body } = keeper;
    const authority = requireAuthority(world);
    const run = "hatchet equip, carry and stow";
    const { equip, unequip } = toolClips[Tool.Axe];
    /** Frames each fade is read past its clip's stop. */
    const fadeFrames = 45;
    const play = (
        clip: string,
        held: boolean,
        changeSeconds: number,
        stopSeconds: number,
    ) => {
        playClip(authority, character, clip, {
            slot: ClipSlot.UpperBody,
            hold: true,
        });
        const stop = Math.ceil(stopSeconds * 60);
        for (let frame = 1; frame <= stop + fadeFrames; frame++) {
            if (frame === Math.ceil(changeSeconds * 60)) {
                setTraitForTest(character, ItemInHandTrait, {
                    right: held ? Tool.Axe : null,
                    left: null,
                });
                body.drawHold(
                    Hand.Right,
                    held ? keeperToolItemHolds[Tool.Axe] : null,
                );
            }
            if (frame === stop)
                stopClip(authority, character, { slot: ClipSlot.UpperBody });
            body.step(1, frameSeconds);
            onPosed?.(
                run,
                `${clip} at ${(frame * frameSeconds).toFixed(3)} s`,
                body,
            );
        }
    };
    play(equip, true, toolTakenSeconds[Tool.Axe], toolEquipSeconds[Tool.Axe]);
    const letGo = toolLetGoSeconds[Tool.Axe];
    play(unequip, false, letGo, letGo);
}

/** Every frame the sweep reads, in order: each clip alone, each gun's
 *  held states, its actions and a shot's kick, each handed to `onFrame`
 *  as it is read. Every frame it poses, the hatchet's carry among them,
 *  goes to `onPosed`. */
export function sweepKeeper(
    keeper: Keeper,
    onFrame?: OnSweptFrame,
    onPosed?: OnPosedFrame,
): SweptFrame[] {
    const { body } = keeper;
    const frames: SweptFrame[] = [];
    //  Each clip alone over the whole body, nothing in hand.
    hold(keeper, null);
    pose(keeper, {});
    body.step(10);
    for (const clip of body.clips.keys())
        readClip(
            keeper,
            clip,
            ClipSlot.FullBody,
            `clip ${clip}`,
            frames,
            onFrame,
            onPosed,
        );
    for (const gun of guns) {
        hold(keeper, gun);
        //  Each held state follows the last, as a player moves between
        //  them, so its settle is one stretch of frames.
        const held = `${gun.id} held`;
        gun.pose.states.forEach((state, index) => {
            const isRaised = state === gun.pose.raisedState;
            for (const degrees of isRaised ? aimPitches : [0]) {
                pose(keeper, {
                    isRaised,
                    isAiming: isRaised,
                    aimPitchRadians: (degrees * Math.PI) / 180,
                    heldPoseState: index,
                });
                const label = isRaised
                    ? `${gun.id} ${state} aim ${degrees}`
                    : `${gun.id} ${state}`;
                stepPosed(body, 45, held, `${label} settling`, onPosed);
                for (let frame = 0; frame < heldReads; frame++) {
                    stepPosed(
                        body,
                        30,
                        held,
                        `${label} at ${(frame + 1) * 0.5} s`,
                        onPosed,
                    );
                    frames.push({
                        case: label,
                        seconds: (frame + 1) * 0.5,
                        strain: measurePoseStrain(body.rest),
                    });
                    onFrame?.(frames.at(-1)!, body);
                }
            }
        });
        pose(keeper, {});
        stepPosed(body, 30, held, `${gun.id} lowered settling`, onPosed);
        for (const action of gun.actions)
            readClip(
                keeper,
                action,
                ClipSlot.UpperBody,
                `${gun.id} ${action}`,
                frames,
                onFrame,
                onPosed,
            );
        //  A shot's kick, raised at a level aim.
        pose(keeper, {
            isRaised: true,
            isAiming: true,
            heldPoseState: (gun.pose.states as readonly string[]).indexOf(
                gun.pose.raisedState ?? "raised",
            ),
        });
        const shot = `${gun.id} shot`;
        stepPosed(body, 45, shot, `${gun.id} raising`, onPosed);
        body.kickShot();
        for (let frame = 1; frame <= 30; frame++) {
            body.step(1);
            frames.push({
                case: shot,
                seconds: frame * frameSeconds,
                strain: measurePoseStrain(body.rest),
            });
            onFrame?.(frames.at(-1)!, body);
            onPosed?.(
                shot,
                `${shot} at ${(frame * frameSeconds).toFixed(3)} s`,
                body,
            );
        }
    }
    hold(keeper, null);
    pose(keeper, {});
    body.step(30);
    poseAxeCarry(keeper, onPosed);
    return frames;
}

export type { PosedAvatarForTest };

/** The largest skinned mesh under `root`: the keeper's body. */
export function requireKeeperBodyMesh(root: Object3D): SkinnedMesh {
    let found: SkinnedMesh | null = null;
    root.traverse((object: Object3D) => {
        if (!("isSkinnedMesh" in object)) return;
        const mesh = object as SkinnedMesh;
        if (
            !found ||
            mesh.geometry.attributes.position.count >
                found.geometry.attributes.position.count
        )
            found = mesh;
    });
    if (!found) throw new Error("The keeper's body has no skinned mesh.");
    return found;
}
