import {
    ChaseRouteTrait,
    ChaseTrait,
    createQuery,
    defineTrait,
    editTrait,
    addTrait,
    measureLength,
    Reach,
    readEach,
    readGameSeconds,
    readSecondsSince,
    ReadOnly,
    teleportActor,
    TransformTrait,
    type AuthoritativeStep,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import {
    findNearestUnlit,
    readClaimLights,
    type ClaimLight,
} from "../pvp/light";

import { isHomeLead, SiegeShadeTrait, SiegeTrait } from "./siege";
import { creatureWalkShare } from "./table";

//  The ward on a ward night: no creature of a ward night's siege stands
//  inside any claim's light, a lit lantern's, its own or a neighbour's, or
//  a road post's. The room
//  notes where each stood before the creatures' move and, after it, stands
//  one that crossed a rim back outside: it walks round the rim toward
//  where it was going, or stops at the rim where that lies inside. One a
//  light lit round walks out along the radius.
//  ponytail: a hold after the move, as the marked player's in
//  `src/pvp/mark.ts`, since the chase's routes have no keep-out area that
//  follows a light going lit and dark. Route keep-out areas
//  would replace both holds.

/** Metres past a ward's rim a creature's middle stands at the least. */
export const wardMargin = 0.4;
/** Metres a second a creature a light lit round walks out at. */
const walkOutSpeed = 2 * creatureWalkShare;
/** Metres inside a rim a creature the crowd shoved over it stands, at the
 *  most, and is stood back on the rim at once; one deeper walks out. */
const shoveDepth = 0.5;
/** Seconds a creature walking round a rim may move less than
 *  `leastProgress` before it turns the other way round, as in the notch
 *  where two rims meet. */
const stallSeconds = 2;
const leastProgress = 0.5;
/** Seconds between two route plans a creature walking round asks for, so
 *  its route stops leading across the light once it is round. */
const replanSeconds = 1;
/** Metres on a side of the grid the wards are filed in each step: wider
 *  than the widest light, so a creature reads its own square's alone. */
const cellSize = 64;

/** A creature's walk round a rim, the room's own: the way it turns, and
 *  where and when it last made progress. */
export const WardHoldTrait = defineTrait(
    "nightWardHold",
    {
        /** 1 turns from +x toward +z round the ward's middle, -1 back. */
        turn: 1,
        progressX: 0,
        progressZ: 0,
        progressAtSeconds: -1,
        replanAtSeconds: -1,
        /** Game seconds its last held step ran at: a hold after a gap of
         *  `replanSeconds` is a new walk, which picks its turn again. */
        heldAtSeconds: -1,
    },
    { reach: Reach.Authority },
);

const creatures = createQuery(
    ReadOnly(SiegeShadeTrait),
    ReadOnly(ChaseTrait),
    TransformTrait,
);

const sieges = createQuery(ReadOnly(SiegeTrait));

//  Where each ward night's creature stood as the move began, by world,
//  its points pooled, and the ward sieges of the step.
const starts = new WeakMap<World, Map<Entity, { x: number; z: number }>>();
const pool: { x: number; z: number }[] = [];
const wardSieges: Entity[] = [];

/** Notes where each ward night's creature stands before the creatures'
 *  move. */
export function noteWardStarts(step: AuthoritativeStep) {
    let noted = starts.get(step.world);
    if (!noted) {
        noted = new Map();
        starts.set(step.world, noted);
    }
    for (const point of noted.values()) pool.push(point);
    noted.clear();
    wardSieges.length = 0;
    //  Only a home night's bell lead holds its creatures at the rim.
    readEach(step.world, sieges, (_record, siege) => {
        if (isHomeLead(siege)) wardSieges.push(siege);
    });
    //  A night with no ward siege notes nothing.
    if (wardSieges.length === 0) return;
    const into = noted;
    readEach(step.world, creatures, ([creature, , { position }], entity) => {
        if (!creature.siege || !wardSieges.includes(creature.siege)) return;
        const point = pool.pop() ?? { x: 0, z: 0 };
        point.x = position.x;
        point.z = position.z;
        into.set(entity, point);
    });
}

//  The claims' lights, the lit wards near the noted creatures, the box
//  round them, and the wards by grid square, written in place each step.
const bounds = { fromX: 0, toX: 0, fromZ: 0, toZ: 0 };
const claimLights: ClaimLight[] = [];
const wards: ClaimLight[] = [];
const cells = new Map<number, ClaimLight[]>();
const spareCells: ClaimLight[][] = [];
const near: ClaimLight[] = [];

const readCell = (column: number, row: number) =>
    (column + 32768) * 65536 + (row + 32768);

/** Files each claim's light near the noted creatures, within `bounds`,
 *  in each grid square its grown circle touches: a burning lantern's or a
 *  road post's, as the ward's hit rule reads them. */
function fileWards(step: AuthoritativeStep) {
    for (const list of cells.values()) {
        list.length = 0;
        spareCells.push(list);
    }
    cells.clear();
    wards.length = 0;
    for (const light of readClaimLights(step, claimLights)) {
        const reach = light.radius + wardMargin + 2;
        if (
            light.x + reach < bounds.fromX ||
            light.x - reach > bounds.toX ||
            light.z + reach < bounds.fromZ ||
            light.z - reach > bounds.toZ
        )
            continue;
        wards.push(light);
    }
    for (const ward of wards) {
        const reach = ward.radius + wardMargin + 2;
        const fromColumn = Math.floor((ward.x - reach) / cellSize);
        const toColumn = Math.floor((ward.x + reach) / cellSize);
        const fromRow = Math.floor((ward.z - reach) / cellSize);
        const toRow = Math.floor((ward.z + reach) / cellSize);
        for (let column = fromColumn; column <= toColumn; column++)
            for (let row = fromRow; row <= toRow; row++) {
                const key = readCell(column, row);
                let list = cells.get(key);
                if (!list) {
                    list = spareCells.pop() ?? [];
                    cells.set(key, list);
                }
                list.push(ward);
            }
    }
}

/** The wards whose grown circles may hold `x`, `z`, into `near`. */
function gatherNear(x: number, z: number) {
    near.length = 0;
    const list = cells.get(
        readCell(Math.floor(x / cellSize), Math.floor(z / cellSize)),
    );
    if (list) for (const ward of list) near.push(ward);
    return near;
}

/** The ward of `list` whose circle grown by `margin` holds `x`, `z`. */
function findWardAt(
    list: readonly ClaimLight[],
    x: number,
    z: number,
    margin: number,
) {
    for (const ward of list)
        if (measureLength(x - ward.x, z - ward.z) < ward.radius + margin)
            return ward;
    return undefined;
}

/** Stands each ward night's creature that crossed a lit ward's rim this
 *  step back outside it, and walks out one a light lit round: every
 *  claim's light, as the ward's hit rule reads them. */
export function holdOutsideWards(step: AuthoritativeStep) {
    const noted = starts.get(step.world);
    if (!noted || noted.size === 0) return;
    bounds.fromX = bounds.fromZ = Infinity;
    bounds.toX = bounds.toZ = -Infinity;
    for (const from of noted.values()) {
        bounds.fromX = Math.min(bounds.fromX, from.x - 2);
        bounds.toX = Math.max(bounds.toX, from.x + 2);
        bounds.fromZ = Math.min(bounds.fromZ, from.z - 2);
        bounds.toZ = Math.max(bounds.toZ, from.z + 2);
    }
    fileWards(step);
    if (wards.length === 0) return;
    for (const [entity, from] of noted) {
        const position = entity.get(TransformTrait)?.position;
        if (!position || !entity.isAlive()) continue;
        const list = gatherNear(position.x, position.z);
        if (list.length === 0) continue;
        const inside = findWardAt(list, from.x, from.z, -shoveDepth);
        const out = inside
            ? walkOut(step, list, from)
            : holdAtRim(step, entity, list, from, position);
        if (!out) continue;
        //  As the flare moves a creature: its route and its walk keep on,
        //  where a teleport would drop the corners it follows.
        editTrait(step, entity, TransformTrait).position.set(
            out.x,
            position.y,
            out.z,
        );
        teleportActor(step, entity);
    }
}

const point = { x: 0, z: 0 };

/** Where a creature a light lit round stands this step: a step's walk
 *  along the radius toward the nearest ground clear of every ward. */
function walkOut(
    step: AuthoritativeStep,
    list: readonly ClaimLight[],
    from: { x: number; z: number },
) {
    const clear = findNearestUnlit(list, from.x, from.z, wardMargin);
    if (!clear) return null;
    const away = measureLength(clear.x - from.x, clear.z - from.z);
    const walk = Math.min(walkOutSpeed * step.deltaSeconds, away);
    if (away === 0) return clear;
    point.x = from.x + ((clear.x - from.x) / away) * walk;
    point.z = from.z + ((clear.z - from.z) / away) * walk;
    return point;
}

/** Where a creature that crossed into a ward this step stands: round the
 *  rim toward its chase's target, or at the rim where the target stands
 *  inside the ward; `standClear` where the rim's way is shut by another
 *  ward. Null for one that crossed none. */
function holdAtRim(
    step: AuthoritativeStep,
    creature: Entity,
    list: readonly ClaimLight[],
    from: { x: number; z: number },
    to: { x: number; z: number },
) {
    const ward = findWardAt(list, to.x, to.z, wardMargin);
    if (!ward) return null;
    const grown = ward.radius + wardMargin;
    const goal = creature
        .get(ChaseTrait)
        ?.target?.get(TransformTrait)?.position;
    //  Its target inside the ward, such as its own lantern: it stops at
    //  the rim, where its move met it.
    if (
        !goal ||
        measureLength(goal.x - ward.x, goal.z - ward.z) < grown + 0.01
    ) {
        placeOnRim(ward, grown, to.x - ward.x, to.z - ward.z);
        return isClear(list, point) ? point : standClear(list, from);
    }
    //  Round the rim from where it stood, a move's length along it.
    const outX = from.x - ward.x;
    const outZ = from.z - ward.z;
    const away = measureLength(outX, outZ) || 1;
    const hold = keepHold(step, creature, {
        from,
        goal: { x: goal.x - ward.x, z: goal.z - ward.z },
        out: { x: outX / away, z: outZ / away },
    });
    const move = measureLength(to.x - from.x, to.z - from.z);
    const sideX = (-outZ / away) * hold.turn;
    const sideZ = (outX / away) * hold.turn;
    placeOnRim(
        ward,
        grown,
        (outX / away) * grown + sideX * move,
        (outZ / away) * grown + sideZ * move,
    );
    return isClear(list, point) ? point : standClear(list, from);
}

/** Writes into `point` the place on `ward`'s rim grown to `grown` along
 *  `x`, `z` from its middle; east for none. */
function placeOnRim(ward: ClaimLight, grown: number, x: number, z: number) {
    const away = measureLength(x, z);
    point.x = ward.x + (away > 0 ? (x / away) * grown : grown);
    point.z = ward.z + (away > 0 ? (z / away) * grown : 0);
}

//  The wards near a creature grown by the margin, written in place.
const grownWards: ClaimLight[] = [];

/** Where a creature whose way round is shut stands, such as in the notch
 *  where two rims meet: where it was, or the nearest ground past every
 *  ward's margin where it stands inside one, from which one way round is
 *  open. */
function standClear(
    list: readonly ClaimLight[],
    from: { x: number; z: number },
) {
    grownWards.length = 0;
    for (const ward of list)
        grownWards.push({ ...ward, radius: ward.radius + wardMargin });
    return findNearestUnlit(grownWards, from.x, from.z, 1e-3) ?? from;
}

/** Whether no ward of `list` holds `at` inside its grown circle, but for
 *  the rounding that put it on a rim. */
const isClear = (list: readonly ClaimLight[], at: { x: number; z: number }) =>
    findWardAt(list, at.x, at.z, wardMargin - 1e-6) === undefined;

/** Where a held creature stands and goes, round its ward's middle. */
interface HoldWay {
    from: { x: number; z: number };
    /** Its target from the ward's middle. */
    goal: { x: number; z: number };
    /** The way out from the ward's middle to it, of length 1. */
    out: { x: number; z: number };
}

/** `creature`'s walk round a rim: its turn the shorter way toward its
 *  goal's bearing when it starts, turned the other way round after
 *  `stallSeconds` with too little progress; it asks for a new route each
 *  `replanSeconds`, so one that is round stops crossing the light. */
function keepHold(
    step: AuthoritativeStep,
    creature: Entity,
    { from, goal, out }: HoldWay,
) {
    if (!creature.has(WardHoldTrait)) addTrait(step, creature, WardHoldTrait);
    const hold = editTrait(step, creature, WardHoldTrait);
    //  A new walk, round another rim or toward a target that moved, turns
    //  the shorter way toward its goal: +1 where the goal lies on the +z
    //  side of the way out.
    if (readSecondsSince(step, hold.heldAtSeconds) >= replanSeconds) {
        hold.turn = out.x * goal.z - out.z * goal.x >= 0 ? 1 : -1;
        hold.progressX = from.x;
        hold.progressZ = from.z;
        hold.progressAtSeconds = readGameSeconds(step);
    }
    hold.heldAtSeconds = readGameSeconds(step);
    if (readSecondsSince(step, hold.progressAtSeconds) >= stallSeconds) {
        const moved = measureLength(
            from.x - hold.progressX,
            from.z - hold.progressZ,
        );
        if (moved < leastProgress) hold.turn = -hold.turn;
        hold.progressX = from.x;
        hold.progressZ = from.z;
        hold.progressAtSeconds = readGameSeconds(step);
    }
    const route = creature.get(ChaseRouteTrait);
    if (
        route &&
        route.requestedAtSeconds === null &&
        readSecondsSince(step, hold.replanAtSeconds) >= replanSeconds
    ) {
        editTrait(step, creature, ChaseRouteTrait).requestedAtSeconds =
            readGameSeconds(step);
        hold.replanAtSeconds = readGameSeconds(step);
    }
    return hold;
}
