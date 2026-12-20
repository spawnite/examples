import {
    CharacterTrait,
    ColliderTrait,
    convexHull,
    createAdded,
    createChanged,
    createQuery,
    measureLength,
    Or,
    readCharacterCapsule,
    readEach,
    readTrait,
    setCollider,
    ShapeType,
    SurfaceType,
    TransformTrait,
    type AuthoritativeStep,
    type Entity,
    type TraitRecord,
    type World,
} from "@spawnite/engine/core";
import {
    isClearedSite,
    isEachHomeClearing,
    readHomeClearings,
    type Clearing,
} from "./clearing";
import type { PlacedSite } from "./forestSites";
import { nodeHealth } from "./kinds";
import {
    isCapsuleNearHull,
    isMineralKind,
    readColliderHull,
    readRockColliderPoints,
    readRockPose,
} from "./rockPoses";
import { GatherNodeTrait } from "./nodes";
import { findSite, readWorldScatter, type NodeScatter } from "./scatter";

//  Each standing ore and sulfur rock's solid as the room holds the rock:
//  the hull of the stage its health stands it in, a trigger once spent,
//  and whole on a home's land, which keeps it as cover and takes no pick.
//  A solid that stands where the one before did not, as a renewal at dawn,
//  a stage that reaches past the last or a home planted round rubble,
//  waits as a trigger while a character's capsule meets it, and stands
//  the step it is clear: it never closes round a body, so nobody is
//  pushed, trapped or left inside it. The rock's picture changes at once.

const rockNodes = createQuery(GatherNodeTrait, ColliderTrait);
const Added = createAdded();
const Changed = createChanged();
//  A node a spawn added or a strike or a dawn set since the last pass: a
//  pass reads these alone, since a rock's stage changes only with its
//  record or a home's land. Reading every standing rock's hull each step
//  took 5 to 7 ms of the room's step at a hundred spread players (569
//  rocks).
const writtenNodes = createQuery(
    Or(Added(GatherNodeTrait), Changed(GatherNodeTrait)),
    GatherNodeTrait,
    ColliderTrait,
);
const characters = createQuery(CharacterTrait, TransformTrait);

/** What a world's settles keep between steps: the rocks whose solid waits
 *  on a character, read again each step, and the home lands the last pass
 *  read, whose change reads every rock again. A world with none, such as a
 *  room's continue in a fresh world, reads every rock on its first pass. */
interface Kept {
    waiting: Set<Entity>;
    clearings: Clearing[];
}
const keptByWorld = new WeakMap<World, Kept>();

//  A full pass drops the writes the query heard.
const dropWrite = () => undefined;

/** The health `site`'s rock stands its stage by, with `health` left: a
 *  rock on a home's land stands whole, whatever its node holds. */
export function readStandingHealth(
    site: Pick<PlacedSite, "x" | "z" | "tree" | "struckFirst">,
    health: number,
    clearings: readonly Clearing[],
) {
    return isClearedSite(site, clearings) ? nodeHealth : health;
}

/** Whether `entity`'s first collider stands the hull of `points`, a
 *  trigger or not as `trigger` says: what a settle leaves be. Read from the
 *  collider itself, so a node a checkpoint brought back is read as it
 *  stands. */
function isHeldSolid(
    entity: Entity,
    points: readonly number[],
    trigger: boolean,
) {
    const held = readTrait(entity, ColliderTrait)?.colliders[0];
    if (!held || held.trigger !== trigger) return false;
    const shape = held.shape;
    if (shape.type !== ShapeType.ConvexHull || !shape.points) return false;
    const kept = shape.points;
    if (kept.length !== points.length) return false;
    for (let index = 0; index < kept.length; index++)
        if (kept[index] !== points[index]) return false;
    return true;
}

//  Scratch for a capsule's axis, about the rock's foot.
const bottom = { x: 0, y: 0, z: 0 };
const top = { x: 0, y: 0, z: 0 };

/** Whether a character's capsule on `world` meets the solid `site`'s rock
 *  stands with `health` left: the whole capsule against the collider's
 *  own hull. Read from where each character stands and its capsule's
 *  size, so it holds on a character that joined this step, whose body the
 *  physics has not built yet. */
export function isRockOccupied(
    world: World,
    site: Pick<PlacedSite, "x" | "y" | "z" | "rock">,
    health: number,
): boolean {
    const { rock } = site;
    if (!rock || health === 0) return false;
    let hull: Float64Array | undefined;
    let isOccupied = false;
    readEach(world, characters, ([, transform], entity) => {
        if (isOccupied) return;
        const feet = transform.position;
        //  Past the widest rock's reach and a body's: no read.
        if (measureLength(feet.x - site.x, feet.z - site.z) > 3) return;
        hull ??= readColliderHull(
            readRockColliderPoints(readRockPose(rock, health), site),
        );
        const { radius, height } = readCharacterCapsule(entity);
        bottom.x = top.x = feet.x - site.x;
        bottom.z = top.z = feet.z - site.z;
        bottom.y = feet.y - site.y + radius;
        top.y = feet.y - site.y + height - radius;
        isOccupied = isCapsuleNearHull(hull, bottom, top, radius);
    });
    return isOccupied;
}

/** Sets each standing rock's solid to its stage, as above: the room's
 *  step, once a step, after the strikes and the dawn. */
export function settleRockSolids(step: AuthoritativeStep) {
    const scatter = readWorldScatter(step.world);
    if (!scatter) return;
    const held = keptByWorld.get(step.world);
    const isLandSame =
        held !== undefined && isEachHomeClearing(step.world, held.clearings);
    const kept: Kept = {
        waiting: held?.waiting ?? new Set(),
        clearings: isLandSame ? held.clearings : readHomeClearings(step.world),
    };
    keptByWorld.set(step.world, kept);
    const settle = (
        [node]: readonly [RockNode, ...unknown[]],
        entity: Entity,
    ) => settleRock(step, scatter, kept, node, entity);
    //  Read each step, so the writes it tracks are this step's alone.
    readEach(step.world, writtenNodes, isLandSame ? settle : dropWrite);
    if (!isLandSame) readEach(step.world, rockNodes, settle);
    for (const entity of [...kept.waiting]) {
        const node = entity.isAlive()
            ? readTrait(entity, GatherNodeTrait)
            : undefined;
        if (node) settleRock(step, scatter, kept, node, entity);
        else kept.waiting.delete(entity);
    }
}

/** What a settle reads of a node's record. */
type RockNode = Pick<
    TraitRecord<typeof GatherNodeTrait>,
    "kind" | "siteId" | "health"
>;

/** Sets the solid of `entity`, the node `node` records, to its stage, and
 *  keeps it in `kept`'s waiting while it waits as a trigger on a
 *  character. */
function settleRock(
    step: AuthoritativeStep,
    scatter: NodeScatter,
    kept: Kept,
    node: RockNode,
    entity: Entity,
) {
    if (!isMineralKind(node.kind)) return;
    const site = findSite(scatter, node.siteId);
    if (!site?.rock) return;
    const health = readStandingHealth(site, node.health, kept.clearings);
    const points = readRockColliderPoints(
        readRockPose(site.rock, health),
        site,
    );
    const isSpent = health === 0;
    //  A solid that is not the one held waits for the character in it.
    const trigger =
        isSpent ||
        (!isHeldSolid(entity, points, false) &&
            isRockOccupied(step.world, site, health));
    if (trigger && !isSpent) kept.waiting.add(entity);
    else kept.waiting.delete(entity);
    //  A world image made before the option holds the hull without it:
    //  the same solid, so the occupancy above reads it as held.
    if (
        isHeldSolid(entity, points, trigger) &&
        readTrait(entity, ColliderTrait)?.colliders[0]?.characterStepUp ===
            false
    )
        return;
    setCollider(step, entity, {
        shape: convexHull({ points }),
        trigger,
        surface: SurfaceType.Rock,
        characterStepUp: false,
    });
}
