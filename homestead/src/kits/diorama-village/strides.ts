import {
    arcCosine,
    CharacterTrait,
    createQuery,
    measureLength,
    readEach,
    TransformTrait,
    useClipMark,
    type Entity,
    type World,
} from "@spawnite/engine";
import type {
    SpriteClip,
    SpriteFrameResult,
    SpriteSheet,
} from "@spawnite/engine/2d";
import { useCallback, useEffect } from "react";

//  A drawn character's steps land as its walk's contact frames do, by a
//  `footstep` mark on each, as Unity's animation events and Godot's
//  method tracks time a footstep to the frame. A sheet that marks none has
//  no feet to read, so its steps are read off its walk: a stride every
//  0.55 m, about a walk's step, as Unity's and Godot's footstep samples
//  space their sounds by distance where a rig gives no foot.

/** The mark a sheet's walk carries on each frame a foot lands. */
export const footstepMark = "footstep";
/** Metres a stride lands apart, a walk's step, and a print's metres to the
 *  side of the walk's line, a foot's half stance. */
export const strideShape = { length: 0.55, stance: 0.09 };

/** A stride's landing: where it is, the way the walk ran, and its side,
 *  left or right of the walk's line. */
export interface Stride {
    x: number;
    z: number;
    yawRadians: number;
    isLeft: boolean;
}

/** Where a character stood when last read, which `takeStride` moves, its
 *  last stride's side, the metres walked since that stride, and the unit
 *  way its last read with movement ran. */
export interface StrideFrom {
    x: number;
    z: number;
    isLeft: boolean;
    walked: number;
    wayX: number;
    wayZ: number;
    /** The footsteps it had landed by its last read, undefined before a
     *  read with a count. */
    steps: number | undefined;
    /** Which mount of its view's count `steps` counts, 0 before one. */
    mount: number;
}

/** What `startStride` takes: where the character stands at its first
 *  read, and its footsteps by then, as `readFootsteps` reads them. */
export interface StartStrideOptions {
    x: number;
    z: number;
    footsteps?: Readonly<Footsteps>;
}

/** A character's first read, before any stride: its place, and the count
 *  and the foot its walk had reached. */
export const startStride = ({
    x,
    z,
    footsteps,
}: StartStrideOptions): StrideFrom => ({
    x,
    z,
    isLeft: footsteps?.isLeft ?? false,
    walked: 0,
    wayX: 0,
    wayZ: 1,
    steps: footsteps?.count,
    mount: footsteps?.mount ?? 0,
});

/** What `takeStride` takes: where the character was last read, and where
 *  it stands now. */
export interface TakeStrideOptions {
    from: StrideFrom;
    x: number;
    z: number;
    /** The character's footsteps, as `readFootsteps` reads them; left out
     *  for one whose sheet marks none, which strides by distance. */
    footsteps?: Readonly<Footsteps>;
}

/** The footsteps a drawn character's walk has crossed in all, whether
 *  the clip it shows now marks them, as one that marks none, such as a
 *  carry, strides by distance, and the foot the last one landed. */
export interface Footsteps {
    count: number;
    isMarked: boolean;
    /** Which mount of the view counts them: a view mounted again counts
     *  from 0 under a new one. */
    mount: number;
    /** The left foot is its clip's first contact and the right the
     *  other, so a walk stopped and started again lands the foot it
     *  draws. */
    isLeft: boolean;
}

//  Past this many footsteps owed, as after a hidden tab, the rest drop.
const mostOwedSteps = 2;

//  Sums of sampled steps fall a hair short of a stride's length.
const strideSlack = 1e-9;

/** The stride a character standing at (x, z) lands once the path it walked
 *  since its last stride, turns and reversals included, reaches a stride;
 *  null before. A jump of more than three strides between two reads is a
 *  teleport, and starts the count again from where it lands. */
export function takeStride({
    from,
    x,
    z,
    footsteps,
}: TakeStrideOptions): Stride | null {
    const fromX = from.x;
    const fromZ = from.z;
    const dx = x - fromX;
    const dz = z - fromZ;
    const distance = measureLength(dx, dz);
    from.x = x;
    from.z = z;
    //  A count read first is where the walk stands; past it, each footstep
    //  lands one read at a time, so two a slow frame crossed land on both
    //  feet.
    const count = footsteps?.count;
    //  A count a view mounted again keeps counts from 0; the foot it
    //  lands first is the one it says.
    if (
        footsteps &&
        from.steps !== undefined &&
        footsteps.mount !== from.mount
    ) {
        from.steps = 0;
    }
    if (footsteps) from.mount = footsteps.mount;
    if (count !== undefined && from.steps === undefined) from.steps = count;
    if (
        count !== undefined &&
        from.steps !== undefined &&
        count - from.steps > mostOwedSteps
    )
        from.steps = count - mostOwedSteps;
    const owed = count === undefined ? 0 : count - (from.steps ?? count);
    if (distance > strideShape.length * 3) {
        from.walked = 0;
        from.steps = count;
        return null;
    }
    from.walked += distance;
    //  A read with no movement can still land the stride a long read left
    //  owed, the way the walk last ran.
    if (distance > 0) {
        from.wayX = dx / distance;
        from.wayZ = dz / distance;
    }
    //  The last footstep owed lands the foot drawn, where the walk stands;
    //  each earlier one the other foot in turn, its share along this
    //  read's path.
    let isLeft = !from.isLeft;
    let landX = x;
    let landZ = z;
    if (owed > 0 && from.steps !== undefined) {
        from.steps += 1;
        from.walked = 0;
        if (footsteps)
            isLeft = owed % 2 === 1 ? footsteps.isLeft : !footsteps.isLeft;
        landX = fromX + dx / owed;
        landZ = fromZ + dz / owed;
    } else if (footsteps?.isMarked) {
        //  A clip that marks its steps counts no distance, so one that
        //  marks none counts from the switch.
        from.walked = 0;
        return null;
    } else if (from.walked < strideShape.length - strideSlack) return null;
    //  ponytail: one stride a read; a walk faster than a stride a frame
    //  lands fewer, which a 120 fps page never reaches.
    else
        from.walked =
            Math.max(0, from.walked - strideShape.length) % strideShape.length;
    from.isLeft = isLeft;
    const side = from.isLeft ? 1 : -1;
    //  The way's yaw from +z, `Math.atan2(wayX, wayZ)` on the engine's exact
    //  arc cosine, which a game's lint asks for.
    const { wayX, wayZ } = from;
    const along = Math.min(Math.max(wayZ, -1), 1);
    //  The walker's left, up crossed with the way: (wayZ, -wayX).
    return {
        x: landX + wayZ * strideShape.stance * side,
        z: landZ - wayX * strideShape.stance * side,
        yawRadians: (wayX < 0 ? -1 : 1) * arcCosine(along),
        isLeft: from.isLeft,
    };
}

const characters = /*#__PURE__*/ createQuery(CharacterTrait, TransformTrait);

/** Calls `each` with every character's entity and its place, a player's
 *  or an NPC's, a hen's included, as a page draws them. */
export function readCharacterPlaces(
    world: World,
    each: (entity: Entity, x: number, y: number, z: number) => void,
) {
    readEach(world, characters, ([, transform], entity) => {
        const { x, y, z } = transform.position;
        each(entity, x, y, z);
    });
}

//  Each drawn character's footsteps, counted by its own view as its walk
//  crosses them, and dropped as the view unmounts: an entity is a number,
//  which no WeakMap keys.
const footsteps = new Map<Entity, Footsteps>();
//  The mounts counted so far, so each count is told from the last.
let mounts = 0;

/** `character`'s footsteps, or undefined for one whose sheet marks none. */
export const readFootsteps = (character: Entity) => footsteps.get(character);

/** The seconds into `clip` of its first footstep, the left foot's, or
 *  undefined where it marks none. */
const readFirstFootstep = (clip: SpriteClip) =>
    clip.frames.find(({ marks }) => marks.includes(footstepMark))?.startSeconds;

/** Whether `sheet`'s clip `clip` marks a footstep. */
const isMarkedClip = (sheet: SpriteSheet, clip: string) =>
    Object.hasOwn(sheet.clips, clip) &&
    sheet.clips[clip].frames.some(({ marks }) => marks.includes(footstepMark));

/** Holds `character`'s prints and dust while its view draws no feet of
 *  its own, such as a rider in a saddle: its walk reads as a clip that
 *  marks its footsteps and crosses none. The view that draws it calls it,
 *  in place of `useFootstepCount`. */
export function useFootstepsHeld(character: Entity) {
    useEffect(() => {
        mounts += 1;
        footsteps.set(character, {
            count: 0,
            isMarked: true,
            mount: mounts,
            isLeft: false,
        });
        return () => {
            footsteps.delete(character);
        };
    }, [character]);
}

/** Counts the footsteps `character`'s walk crosses, where `sheet` marks
 *  any, for `readFootsteps`: the view that draws it calls it, and passes
 *  what it returns as its sprite's `onFrameChange`, which says whether the
 *  clip it shows marks them. */
export function useFootstepCount(character: Entity, sheet?: SpriteSheet) {
    const isMarkedSheet =
        !!sheet &&
        Object.keys(sheet.clips).some((clip) => isMarkedClip(sheet, clip));
    useEffect(() => {
        if (!isMarkedSheet) return;
        mounts += 1;
        footsteps.set(character, {
            count: 0,
            isMarked: false,
            mount: mounts,
            isLeft: false,
        });
        return () => {
            footsteps.delete(character);
        };
    }, [character, isMarkedSheet]);
    useClipMark(character, footstepMark, ({ clip, seconds }) => {
        const counted = footsteps.get(character);
        if (!counted) return;
        counted.count += 1;
        const first =
            sheet && Object.hasOwn(sheet.clips, clip)
                ? readFirstFootstep(sheet.clips[clip])
                : undefined;
        counted.isLeft =
            first === undefined ? !counted.isLeft : seconds === first;
    });
    return useCallback(
        ({ clip }: SpriteFrameResult) => {
            const counted = footsteps.get(character);
            if (counted && sheet) counted.isMarked = isMarkedClip(sheet, clip);
        },
        [character, sheet],
    );
}
