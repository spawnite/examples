import { Quaternion, Vector3 } from "three";
import {
    addOrSetTrait,
    addTrait,
    editTrait,
    measureLength,
    measureTurn,
    readGameSeconds,
    setTrait,
    TransformTrait,
    turnTowards,
    type AuthoritativeStep,
    type Entity,
} from "@spawnite/engine/core";
import { hasLineOfSight } from "@spawnite/engine/abilities";
import { isHeavyBodied, ShadeNoticeTrait, ShadeTrait } from "../night/shades";
import { ShadeHitTrait } from "../creatures/flinch";
import { HitSide } from "../creatures/shadeHits";
import {
    hasKindTimeline,
    KindTimeline,
    readKindTimelinePose,
} from "../weapons/cores";
import {
    isWardenRoarDue,
    pineBossBetween,
    pineBossStrike,
    readQuarters,
    readReturnLead,
} from "./bossRules";
import { PineBossFaceTrait, PineBossTurnTrait } from "./eventTrait";

//  The Warden between two strikes on its tree, beside the trunk with no
//  defender inside its leash: it turns in place by whole quarters to the
//  nearest defender it can see, the walls' included, and roars at them
//  once a gap, so it never stands idle while the fight goes on round it.
//  Each quarter is one turn clip played whole while the room turns its
//  body over the clip's seconds, so its feet step round and never slide.
//  `src/pine/boss.ts` turns it back for the strike.

/** Seconds between two picks of whom it faces, each a few sight rays. */
const pickSeconds = 0.5;

/** The way a body faces at rest, as the engine turns a heading from -z. */
const restFacing = new Vector3(0, 0, -1);
const up = new Vector3(0, 1, 0);
const toward = new Vector3();
const facing = new Quaternion();
const turned = new Quaternion();

/** The rotation that faces `from` toward `to` on the ground, written in
 *  `into`; null where the two stand on one spot. */
export function readFacing(
    from: { x: number; z: number },
    to: { x: number; z: number },
    into: Quaternion,
) {
    toward.set(to.x - from.x, 0, to.z - from.z);
    if (toward.lengthSq() === 0) return null;
    return into.setFromUnitVectors(restFacing, toward.normalize());
}

/** The yaw that faces `from` toward `to`, left positive from -z. */
export const readBearing = (
    from: { x: number; z: number },
    to: { x: number; z: number },
) => Math.atan2(-(to.x - from.x), -(to.z - from.z));

/** The yaw `rotation` faces, left positive from -z: -z turned by it. */
export function readYaw({
    x,
    y,
    z,
    w,
}: {
    x: number;
    y: number;
    z: number;
    w: number;
}) {
    return Math.atan2(2 * (x * z + w * y), 1 - 2 * (x * x + y * y));
}

/** Seconds a turn of `quarters` takes. */
const readQuarterSeconds = (quarters: number) =>
    Math.abs(quarters) * pineBossBetween.quarterSeconds;

/** Whether `body` turns in place by quarters now. */
export function isWardenTurning(step: AuthoritativeStep, body: Entity) {
    const turn = body.get(PineBossTurnTrait);
    return (
        !!turn &&
        turn.atSeconds >= 0 &&
        readGameSeconds(step) - turn.atSeconds <
            readQuarterSeconds(turn.quarters)
    );
}

/** The face record a Warden starts with. */
const noFace = {
    target: null as Entity | null,
    roared: null as Entity | null,
    roaredBefore: null as Entity | null,
    hasRepeated: false,
    gapDueAtSeconds: -1,
    checked: [] as Entity[],
    pickedAtSeconds: -1,
    fromYaw: 0,
    toYaw: 0,
};

/** Writes `change` over `body`'s face record, adding one where it has
 *  none. */
function writeFace(
    step: AuthoritativeStep,
    body: Entity,
    change: Partial<typeof noFace>,
) {
    const isNew = !body.has(PineBossFaceTrait);
    if (isNew) addTrait(step, body, PineBossFaceTrait);
    setTrait(
        step,
        body,
        PineBossFaceTrait,
        isNew ? { ...noFace, ...change } : change,
    );
}

/** Starts `body`'s turn by `quarters`, each quarter a turn clip's
 *  seconds. The body turns by exactly the quarters its clips turn, and
 *  the same way, so a half turn's feet step the way it goes; what is left
 *  under a quarter is a small turn after. */
function startQuarters(
    step: AuthoritativeStep,
    body: Entity,
    quarters: number,
) {
    const rotation = body.get(TransformTrait)?.rotation;
    if (!rotation) return;
    const fromYaw = readYaw(rotation);
    addOrSetTrait(step, body, PineBossTurnTrait, {
        atSeconds: readGameSeconds(step),
        quarters,
    });
    writeFace(step, body, {
        fromYaw,
        toYaw: fromYaw + (quarters * Math.PI) / 2,
    });
}

/** Ends `body`'s turn by quarters where it stands, as a kneel does. */
export function endWardenTurn(step: AuthoritativeStep, body: Entity) {
    const turn = body.get(PineBossTurnTrait);
    if (turn && turn.atSeconds >= 0)
        setTrait(step, body, PineBossTurnTrait, { ...turn, atSeconds: -1 });
}

/** Turns `body` on through its turn by quarters: its yaw from where the
 *  turn started to where it ends, evenly over the turn's clips, as each
 *  clip turns its body. Run each step before anything that reads its
 *  facing. */
export function stepWardenTurn(step: AuthoritativeStep, body: Entity) {
    const turn = body.get(PineBossTurnTrait);
    const face = body.get(PineBossFaceTrait);
    if (!turn || !face || turn.atSeconds < 0) return;
    const seconds = readQuarterSeconds(turn.quarters);
    if (seconds <= 0) return;
    const share = Math.min(
        (readGameSeconds(step) - turn.atSeconds) / seconds,
        1,
    );
    if (share < 0) return;
    const yaw = face.fromYaw + (face.toYaw - face.fromYaw) * share;
    //  An edit, not a teleport: the page eases the body between steps as
    //  it does any turn, rather than snapping each step's 7.5 degrees.
    editTrait(step, body, TransformTrait).rotation.copy(
        turned.setFromAxisAngle(up, yaw),
    );
    if (share >= 1)
        setTrait(step, body, PineBossTurnTrait, { ...turn, atSeconds: -1 });
}

/** Turns `body` toward `to`: by whole quarters where it stands a quarter
 *  or more off, else at the Warden's turn rate this step. Answers the
 *  radians still left to turn. */
export function turnWardenToward(
    step: AuthoritativeStep,
    body: Entity,
    to: { x: number; z: number },
) {
    const transform = body.get(TransformTrait);
    if (!transform || !readFacing(transform.position, to, facing)) return 0;
    if (isWardenTurning(step, body))
        return measureTurn(transform.rotation, facing);
    const bearing = readBearing(transform.position, to);
    const quarters = readQuarters(bearing - readYaw(transform.rotation));
    if (quarters !== 0) {
        startQuarters(step, body, quarters);
        return measureTurn(transform.rotation, facing);
    }
    const left = measureTurn(transform.rotation, facing);
    if (left < 1e-4) return 0;
    turnTowards(
        editTrait(step, body, TransformTrait).rotation,
        facing,
        pineBossBetween.turnRadiansPerSecond * step.deltaSeconds,
    );
    return Math.max(
        left - pineBossBetween.turnRadiansPerSecond * step.deltaSeconds,
        0,
    );
}

/** Radians `body` must turn to face `to`. */
export function measureWardenTurn(body: Entity, to: { x: number; z: number }) {
    const transform = body.get(TransformTrait);
    if (!transform || !readFacing(transform.position, to, facing)) return 0;
    return measureTurn(transform.rotation, facing);
}

/** The most sight rays one pick casts. */
const mostRays = 8;

/** `defenders` nearest first from `warden`'s feet. */
function rankDefenders(warden: Entity, defenders: readonly Entity[]) {
    const feet = warden.get(TransformTrait)?.position;
    if (!feet) return [];
    return defenders
        .map((defender) => {
            const at = defender.get(TransformTrait)?.position;
            return {
                defender,
                away: at
                    ? measureLength(at.x - feet.x, at.z - feet.z)
                    : Infinity,
            };
        })
        .filter(({ away }) => away < Infinity)
        .sort((a, b) => a.away - b.away)
        .map(({ defender }) => defender);
}

/** The first of `ranked` that `isSeen`, casting at most `rays` sight rays
 *  at those `checked` leaves out, in order. Answers whom it sees, or null,
 *  and the hidden ones its next pick leaves out: every one checked since
 *  it last saw one, by who they are, so one who moves in the order is
 *  neither checked twice nor skipped. A defender gone from `ranked` drops
 *  out, and the list empties once it sees one or has checked them all,
 *  which `isSwept` says. */
export function scanSeen<T>(
    ranked: readonly T[],
    checked: readonly T[],
    isSeen: (each: T) => boolean,
    rays = mostRays,
): { seen: T | null; checked: T[]; isSwept: boolean } {
    //  It walks `ranked` in place, building a list only for the hidden
    //  ones a later pick leaves out.
    let left = 0;
    for (const each of ranked) {
        if (checked.includes(each)) continue;
        left++;
        if (left <= rays && isSeen(each))
            return { seen: each, checked: [], isSwept: false };
    }
    if (left <= rays) return { seen: null, checked: [], isSwept: true };
    const now: T[] = [];
    for (const each of checked) if (ranked.includes(each)) now.push(each);
    let cast = 0;
    for (const each of ranked) {
        if (cast === rays) break;
        if (checked.includes(each)) continue;
        now.push(each);
        cast++;
    }
    return { seen: null, checked: now, isSwept: false };
}

/** Whom the Warden faces next, of `ranked` nearest first, and the hidden
 *  ones its next pick leaves out. It skips those it roared at this gap
 *  and scans the rest as `scanSeen` does. With nobody else in sight after
 *  a whole sweep in this one pick, it faces the one it roared at once
 *  more, where that one
 *  is the only one it roared at this gap, still in sight, and not yet
 *  roared at twice. The sight ray that checks it counts in the pick's
 *  `mostRays`. */
export function readPick<T>({
    ranked,
    checked,
    gap,
    isSeen,
}: {
    ranked: readonly T[];
    checked: readonly T[];
    gap: RoarGap<T>;
    isSeen: (each: T) => boolean;
}): { target: T | null; checked: T[] } {
    const lone = gap.roared;
    //  Only a sweep this pick casts whole: a ray from an earlier pick may
    //  be stale, a defender since out of cover. ponytail: a lone defender
    //  among eight or more hidden gets no second roar; checking the
    //  earlier picks' hidden ones again would lift it.
    const isOnePick = !checked.some((each) => ranked.includes(each));
    const mayRepeat =
        isOnePick &&
        lone !== null &&
        gap.roaredBefore === null &&
        !gap.hasRepeated &&
        ranked.includes(lone);
    const scan = scanSeen(
        ranked.filter((each) => each !== lone && each !== gap.roaredBefore),
        checked,
        isSeen,
        mayRepeat ? mostRays - 1 : mostRays,
    );
    const again =
        !scan.seen && scan.isSwept && mayRepeat && isSeen(lone) ? lone : null;
    return { target: scan.seen ?? again, checked: scan.checked };
}

/** What the Warden facing `yaw` does next toward a defender at `bearing`,
 *  with its trunk at `trunkYaw` and its next strike due at
 *  `dueAtSeconds`, every yaw left positive. It turns by the whole quarters
 *  nearest the defender from where it faces, where that turn, the roar and
 *  the turn back from the heading the turn ends at fit before the strike's
 *  wind-up. Facing them within `faceRadians`, it roars where the roar and
 *  the turn back fit. Answers the quarters to turn, 0 to roar, or null to
 *  wait. */
export function readWardenAim({
    yaw,
    bearing,
    trunkYaw,
    nowSeconds,
    dueAtSeconds,
}: {
    yaw: number;
    bearing: number;
    trunkYaw: number;
    nowSeconds: number;
    dueAtSeconds: number;
}) {
    const quarters = readQuarters(bearing - yaw);
    const endYaw = yaw + (quarters * Math.PI) / 2;
    const leadSeconds = readReturnLead(true, trunkYaw - endYaw);
    const windUpSeconds = pineBossStrike.windUpSeconds;
    if (quarters !== 0)
        return nowSeconds +
            readQuarterSeconds(quarters) +
            pineBossBetween.roarSeconds +
            leadSeconds +
            windUpSeconds <=
            dueAtSeconds
            ? quarters
            : null;
    return isWardenRoarDue({
        nowSeconds,
        dueAtSeconds,
        roaredAtSeconds: -1,
        leadSeconds,
        windUpSeconds,
    })
        ? 0
        : null;
}

/** What the Warden remembers of whom it roared at, kept for one gap. */
export interface RoarGap<T> {
    roared: T | null;
    roaredBefore: T | null;
    hasRepeated: boolean;
    gapDueAtSeconds: number;
}

/** `kept` as the gap before the strike due at `dueAtSeconds` reads it:
 *  as it stands in the same gap, else emptied for the new one. */
export const readRoarGap = <T>(
    kept: RoarGap<T> | undefined,
    dueAtSeconds: number,
): RoarGap<T> =>
    kept && kept.gapDueAtSeconds === dueAtSeconds
        ? kept
        : {
              roared: null,
              roaredBefore: null,
              hasRepeated: false,
              gapDueAtSeconds: dueAtSeconds,
          };

/** `gap` once the Warden roars at `target`: the last two it roared at,
 *  and whether it has roared at one of them again. */
export function noteRoar<T>(gap: RoarGap<T>, target: T): RoarGap<T> {
    const isRepeat = target === gap.roared || target === gap.roaredBefore;
    return {
        roared: target,
        roaredBefore: isRepeat ? gap.roaredBefore : gap.roared,
        hasRepeated: gap.hasRepeated || isRepeat,
        gapDueAtSeconds: gap.gapDueAtSeconds,
    };
}

/** Whether `body`'s sided flinch clip plays at `nowSeconds`, from its
 *  last hit, as the room's zones and every page play it. */
function isFlinchShown(body: Entity, nowSeconds: number) {
    const hit = body.get(ShadeHitTrait);
    const kind = body.get(ShadeTrait)?.kind;
    if (!hit || hit.atSeconds < 0 || kind === undefined) return false;
    if (!isHeavyBodied(kind) || !hasKindTimeline(kind, KindTimeline.FlinchLeft))
        return false;
    return (
        readKindTimelinePose(
            kind,
            hit.side === HitSide.Left
                ? KindTimeline.FlinchLeft
                : KindTimeline.FlinchRight,
            nowSeconds - hit.atSeconds,
        ) !== null
    );
}

/** Steps the Warden between strikes beside `tree`, its next strike due
 *  at `dueAtSeconds`: picks whom it faces, turns to the quarter nearest
 *  them where the turn, the roar and the turn back fit the gap, and
 *  roars. It roars at each defender it sees once a gap, turning to the
 *  next it sees after each, and at a lone one a second time where the gap
 *  has room. It turns back for the strike in `boss.ts`. */
export function tendWardenBetween(
    step: AuthoritativeStep,
    warden: Entity,
    {
        tree,
        defenders,
        dueAtSeconds,
    }: {
        tree: { x: number; z: number };
        defenders: readonly Entity[];
        dueAtSeconds: number;
    },
) {
    const feet = warden.get(TransformTrait)?.position;
    const now = readGameSeconds(step);
    //  Nothing while it turns, nor while a stopped strike staggers it.
    if (!feet || isWardenTurning(step, warden) || isFlinchShown(warden, now))
        return;
    const roaredAt = warden.get(ShadeNoticeTrait)?.atSeconds ?? -1;
    //  Nothing more while it roars.
    if (roaredAt >= 0 && now - roaredAt < pineBossBetween.roarSeconds) return;
    //  Whom it roared at belongs to the gap before its next strike, and
    //  a new strike clock starts the count again.
    const kept = warden.get(PineBossFaceTrait);
    const gap = readRoarGap(kept, dueAtSeconds);
    const face = gap === kept ? kept : { ...noFace, ...kept, ...gap };
    let target = face.target;
    const isGone = !target?.isAlive() || !defenders.includes(target);
    //  A miss waits out the pick's interval too, so no step repeats it.
    if (
        !kept ||
        now - face.pickedAtSeconds >= pickSeconds ||
        (isGone && target)
    ) {
        const pick = readPick({
            ranked: rankDefenders(warden, defenders),
            checked: face.checked,
            gap,
            isSeen: (defender) => hasLineOfSight(step.world, warden, defender),
        });
        target = pick.target;
        writeFace(step, warden, {
            ...face,
            target,
            checked: pick.checked,
            pickedAtSeconds: now,
        });
    } else if (face !== kept)
        writeFace(step, warden, { ...face, checked: [...face.checked] });
    const at = target?.get(TransformTrait)?.position;
    const rotation = warden.get(TransformTrait)?.rotation;
    if (!target || !at || !rotation) return;
    const aim = readWardenAim({
        yaw: readYaw(rotation),
        bearing: readBearing(feet, at),
        trunkYaw: readBearing(feet, tree),
        nowSeconds: now,
        dueAtSeconds,
    });
    if (aim === null) return;
    if (aim !== 0) {
        startQuarters(step, warden, aim);
        return;
    }
    addOrSetTrait(step, warden, ShadeNoticeTrait, { atSeconds: now });
    //  The next step picks again, past those it roared at this gap.
    writeFace(step, warden, {
        ...noteRoar(face, target),
        pickedAtSeconds: -1,
        checked: [],
    });
}
