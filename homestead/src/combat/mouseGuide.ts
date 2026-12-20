import {
    createQuery,
    definePlugin,
    DownedTrait,
    Faction,
    measureLength,
    readEach,
    readInput,
    TargetableTrait,
    TransformTrait,
    vector2Input,
    type Entity,
    type PredictedStep,
    type World,
} from "@spawnite/engine/core";

//  The mouse guides auto target. Hades
//  turns a mouse attack to the cursor and keeps auto aim for the pad, and
//  Diablo IV and Path of Exile snap a cast to the monster under the
//  cursor (from memory). Here the cursor picks among monsters near it,
//  and a pad's stick or a touch leaves it out.

/** The mouse's guide: how far the cursor's point reaches, how near a
 *  monster stands to it to be picked, and the sword's snap. */
export const mouseGuideTuning = {
    /** Metres of the cursor's point from the character the guide carries;
     *  a cursor farther out guides from this far along its way. */
    reach: 12,
    /** Metres round the cursor's point a staff cast picks a monster in. */
    pickRadius: 2.5,
    /** The sword's guide, chosen by the dispatcher and unconfirmed: a swing
     *  turns to the cursor and snaps to a monster near its line. */
    isSwordGuided: true,
    /** Radians either side of the cursor's way a swing snaps a monster in. */
    swordConeRadians: (35 * Math.PI) / 180,
    /** Metres from the character a swing snaps a monster in: the longest
     *  swing's reach and a little. */
    swordReach: 3,
};

const targets = createQuery(TargetableTrait, TransformTrait);
const cursor = { x: 0, z: 0 };

//  ponytail: the engine carries no ground point in a player's input, and
//  a vector input holds at most 1 in 255 steps, so the cursor's offset
//  rides scaled by `reach`, about 0.1 m a step. An engine point input
//  would lift it.
/** The mouse's guide: the cursor's point on the ground while the mouse is
 *  the pointer in use, as its offset from the character over `reach`, in
 *  world axes, x world +x and y world -z; at rest with none. A view fills
 *  it each frame. */
export const mouseGuide = definePlugin(() => ({
    name: "mouse-guide",
    inputs: {
        point: vector2Input(),
    },
}));

/** Writes the cursor's ground point into `out` and answers whether the
 *  mouse guides `character` now. */
export function readGuidePoint(
    character: Entity,
    out: { x: number; z: number },
) {
    const point = readInput(character, mouseGuide.inputs.point);
    if (point.x === 0 && point.y === 0) return false;
    const at = character.get(TransformTrait)?.position;
    if (!at) return false;
    out.x = at.x + point.x * mouseGuideTuning.reach;
    out.z = at.z - point.y * mouseGuideTuning.reach;
    return true;
}

/** What `findPickedMonster` takes: how far from the character, and a body
 *  to pass over, such as one a chain already struck. */
export interface PickOptions {
    range: number;
    isSkipped?: (entity: Entity) => boolean;
}

/** The standing hostile nearest `from` within `radius` of it, and within
 *  `options.range` of the character at `at`. */
function findNearestTo(
    world: World,
    from: { x: number; z: number },
    radius: number,
    at: { x: number; z: number },
    options: PickOptions,
) {
    let best = radius;
    let found: Entity | undefined;
    readEach(world, targets, ([target, transform], entity) => {
        if (target.faction !== Faction.Hostile || entity.has(DownedTrait))
            return;
        if (options.isSkipped?.(entity)) return;
        const { x, z } = transform.position;
        const reach = measureLength(x - at.x, z - at.z);
        if (reach < 1e-3 || reach > options.range) return;
        const distance = measureLength(x - from.x, z - from.z);
        if (distance > best) return;
        best = distance;
        found = entity;
    });
    return found;
}

/** The monster a staff skill picks within `options.range` of
 *  `character`: while the mouse guides, the one nearest the cursor within
 *  `pickRadius` of it; else, or with none there, the one nearest the
 *  character. */
export function findPickedMonster(
    world: World,
    character: Entity,
    options: PickOptions,
): Entity | undefined {
    const at = character.get(TransformTrait)?.position;
    if (!at) return undefined;
    if (readGuidePoint(character, cursor)) {
        const near = findNearestTo(
            world,
            cursor,
            mouseGuideTuning.pickRadius,
            at,
            options,
        );
        if (near) return near;
    }
    return findNearestTo(world, at, options.range, at, options);
}

/** Writes the unit way on the ground from `character` to the monster a
 *  staff skill picks into `out`, and answers whether one stands there. */
export function aimAtPicked(
    step: PredictedStep,
    character: Entity,
    range: number,
    out: { x: number; z: number },
) {
    const at = character.get(TransformTrait)?.position;
    const body = findPickedMonster(step.world, character, { range })?.get(
        TransformTrait,
    )?.position;
    if (!at || !body) return false;
    const length = measureLength(body.x - at.x, body.z - at.z);
    out.x = (body.x - at.x) / length;
    out.z = (body.z - at.z) / length;
    return true;
}

/** Writes the unit way on the ground from `from`, the character's feet
 *  unless given, to the cursor into `out`, and answers whether the mouse
 *  guides with the cursor off that point. */
export function aimAtCursor(
    character: Entity,
    out: { x: number; z: number },
    from?: { x: number; z: number },
) {
    const at = from ?? character.get(TransformTrait)?.position;
    if (!at || !readGuidePoint(character, cursor)) return false;
    const length = measureLength(cursor.x - at.x, cursor.z - at.z);
    if (length < 0.2) return false;
    out.x = (cursor.x - at.x) / length;
    out.z = (cursor.z - at.z) / length;
    return true;
}

const cursorWay = { x: 0, z: 0 };

/** The monster a sword's press snaps to while the mouse guides: within
 *  `swordReach` of `character`, nearest the cursor's line in
 *  `swordConeRadians` of it; undefined with none, the sword's guide off
 *  or no mouse in use. */
export function findSwordTarget(world: World, character: Entity) {
    if (!mouseGuideTuning.isSwordGuided || !aimAtCursor(character, cursorWay))
        return undefined;
    const at = character.get(TransformTrait)?.position;
    if (!at) return undefined;
    let best = Math.cos(mouseGuideTuning.swordConeRadians);
    let found: Entity | undefined;
    readEach(world, targets, ([target, transform], entity) => {
        if (target.faction !== Faction.Hostile || entity.has(DownedTrait))
            return;
        const x = transform.position.x - at.x;
        const z = transform.position.z - at.z;
        const distance = measureLength(x, z);
        if (distance < 1e-3 || distance > mouseGuideTuning.swordReach) return;
        const alignment = (x * cursorWay.x + z * cursorWay.z) / distance;
        if (alignment < best) return;
        best = alignment;
        found = entity;
    });
    return found;
}

/** Writes the way a sword's press goes while the mouse guides into
 *  `out`: to `findSwordTarget`'s monster, else to the cursor. Answers
 *  false, writing nothing, with the sword's guide off, no mouse in use,
 *  or the cursor over the character. */
export function aimSwordAtGuide(
    step: PredictedStep,
    character: Entity,
    out: { x: number; z: number },
) {
    if (!mouseGuideTuning.isSwordGuided || !aimAtCursor(character, out))
        return false;
    const at = character.get(TransformTrait)?.position;
    const body = findSwordTarget(step.world, character)?.get(
        TransformTrait,
    )?.position;
    if (!at || !body) return true;
    const length = measureLength(body.x - at.x, body.z - at.z);
    out.x = (body.x - at.x) / length;
    out.z = (body.z - at.z) / length;
    return true;
}
