import {
    arcCosine,
    castRayAll,
    CharacterTrait,
    cosine,
    sine,
    createQuery,
    dealDamage,
    definePlugin,
    defineSystem,
    defineTrait,
    DownedTrait,
    drawHitArea,
    HitAreaShape,
    measureLength,
    Phase,
    readEach,
    readTrait,
    RigidBodyType,
    setTrait,
    TargetableTrait,
    TransformTrait,
    type ArcHitArea,
    type AuthoritativeStep,
    type Entity,
    type StripHitArea,
} from "@spawnite/engine/core";
import { takeEnemyBlows, type EnemyBlow } from "./enemyBlows";
import { countDown, hitEffects, hitFeel } from "./hitFeel";
import {
    hatRows,
    hatSeconds,
    measureRow,
    railTurnSeconds,
} from "./scarecrowRows";
import {
    hurtCharacter,
    HurtTrait,
    isInSwingArea,
    SwingShape,
    type Attack,
    type HurtOptions,
} from "./swordplay";

//  An enemy rooted in one spot, which strikes a wedge marked before it, or
//  spits peas down a marked line. It never walks; it turns to the player
//  between lashes and holds the way it locked for the tell, so a player who
//  steps aside during the tell or the pause stands where the blow never
//  lands.

/** What a hayknot is doing. */
export enum HayknotAct {
    /** In its seedbed, turning to face the player. */
    Idle = "idle",
    /** Its arm raised, its aim locked, the wedge filling on the ground. */
    Tell = "tell",
    /** The arm's lash: the wedge strikes. */
    Lash = "lash",
    /** The arm on the ground and drawing back: the opening. */
    Recover = "recover",
}

/** What strikes as a hayknot does: the farm's snap pea and scarecrow, and
 *  the glade's training dummy. */
export enum HayknotVariant {
    /** A rooted pea pod that spits three peas down a line. */
    SnapPea = "snap-pea",
    /** A snap pea that spits its three down a fan of lines. */
    PurpleSnapPea = "purple-snap-pea",
    /** The farm's straw scarecrow: the training dummy fighting back. */
    Scarecrow = "scarecrow",
    /** A scarecrow that swings a long rail all the way round its post. */
    LongRail = "long-rail",
    /** The scarecrow boss, which hops and slams the ground round it. */
    ScarecrowBoss = "scarecrow-boss",
    /** The glade's training dummy, which teaches stepping out of a blow. */
    Dummy = "dummy",
}

/** Peas spat one after the other, down one line or a fan of them. */
export interface PeaShot {
    peas: number;
    /** Seconds from one pea to the next. */
    gapSeconds: number;
    metresPerSecond: number;
    /** Metres across the line they strike. */
    width: number;
    /** Radians from each pea's line to the next one's, left to right: 0 for
     *  peas that all fly down one. */
    fanRadians: number;
}

/** What the boss's crow does with its hat. */
export enum HatTheft {
    None = "none",
    /** Off with it, until its wearer's temper brings it back. */
    Stolen = "stolen",
    /** Dropped back as a player comes near. */
    Returned = "returned",
}

/** One hayknot's numbers. */
export interface HayknotKind {
    /** Metres from its middle to its area's far edge, where no wall stands
     *  nearer on a shot's line. */
    reach: number;
    /** The wedge's full width, 0 for one that shoots. */
    arcRadians: number;
    /** The peas it spits down a line, in place of a wedge. */
    shot?: PeaShot;
    /** Seconds from the arm raised to the lash. */
    tellSeconds: number;
    /** Seconds the lash strikes, 0 for one that shoots. */
    activeSeconds: number;
    /** Seconds after the lash before it turns and tells again. */
    pauseSeconds: number;
    health: number;
    /** Health its lash takes. */
    damage: number;
    /** Metres within which it turns to a player. */
    noticeReach: number;
    /** A training dummy: its lash knocks back and takes no health, and no
     *  blow takes its own, so it never falls. */
    isDummy: boolean;
    /** Seconds alone before its crow steals its hat again, none for one
     *  with no hat to lose. */
    hatTheftSeconds?: number;
}

const degrees = Math.PI / 180;

/** The snap pea's volley: slow enough to see each pea come, and near
 *  enough together that one step aside leaves all three. */
const snapPeaShot: PeaShot = {
    peas: 3,
    gapSeconds: 0.15,
    metresPerSecond: 11,
    width: 0.8,
    fanRadians: 0,
};

/** The purple pea's: a step off its middle line stands between two, and a
 *  longer one walks into the next. */
const purplePeaShot: PeaShot = {
    ...snapPeaShot,
    width: 0.5,
    fanRadians: 20 * degrees,
};

//  The lane's lesson is the line: one step aside leaves it, and the droop
//  after the volley is the time to run in and cut.
const snapPea: HayknotKind = {
    reach: 4,
    arcRadians: 0,
    shot: snapPeaShot,
    tellSeconds: 0.75,
    activeSeconds: 0,
    pauseSeconds: 1.2,
    health: 9,
    damage: 15,
    noticeReach: 5,
    isDummy: false,
};

/** Seconds from the boss's first heave at its post to its slam, the
 *  farm's longest wind-up. Its time in the air stretches to fill them. */
export const bossWindUpSeconds = 1.9;

/** Each hayknot's numbers, which a maintainer tunes by feel. */
export const hayknotVariants: Record<HayknotVariant, HayknotKind> = {
    [HayknotVariant.SnapPea]: snapPea,
    //  The same pea, harder to step out of, and one cut tougher: its droop
    //  is the green one's.
    [HayknotVariant.PurpleSnapPea]: {
        ...snapPea,
        shot: purplePeaShot,
        health: 12,
    },
    //  The training dummy's wedge again, at the snap pea's pace and two
    //  cuts tougher: the glade's lesson, now against one that hurts.
    [HayknotVariant.Scarecrow]: {
        reach: 2.2,
        arcRadians: 80 * degrees,
        tellSeconds: 0.75,
        activeSeconds: 0.1,
        pauseSeconds: 1.2,
        health: 15,
        damage: 15,
        noticeReach: 6,
        isDummy: false,
    },
    //  Its kin's blow, all round as far as its drawn rail reaches, and a
    //  cut tougher: nowhere beside it is safe, so the tell is longer, and
    //  so is the opening its own swing spins it into.
    [HayknotVariant.LongRail]: {
        reach: 2.25,
        arcRadians: 2 * Math.PI,
        tellSeconds: 1,
        activeSeconds: railTurnSeconds,
        pauseSeconds: 1.8,
        health: 18,
        damage: 15,
        noticeReach: 6,
        isDummy: false,
    },
    //  The farm's last fight. Fifteen cuts of 3 fell it, about two
    //  openings' worth, and of a player's 100 health two slams leave 30.
    [HayknotVariant.ScarecrowBoss]: {
        reach: 3.8,
        arcRadians: 2 * Math.PI,
        tellSeconds: bossWindUpSeconds,
        activeSeconds: 0.12,
        pauseSeconds: 2.2,
        health: 45,
        damage: 35,
        noticeReach: 7,
        isDummy: false,
        hatTheftSeconds: 12,
    },
    //  A slower tell and a longer opening than the snap pea's, for a player
    //  meeting a tell for the first time: time to see it and step out.
    [HayknotVariant.Dummy]: {
        reach: 2.2,
        arcRadians: 80 * degrees,
        tellSeconds: 0.9,
        activeSeconds: 0.1,
        pauseSeconds: 1.6,
        health: 0,
        damage: 0,
        noticeReach: 6,
        isDummy: true,
    },
};

/** Seconds the training dummy takes to wake before it can tell. */
export const dummyWakeSeconds = 0.8;

/** The numbers every hayknot shares. */
export const hayknotTuning = {
    /** Radians a second it turns to the player between lashes: a quarter
     *  turn in 0.75 s, so a player who circles it outpaces the turn. */
    turnRadiansPerSecond: 120 * degrees,
    /** Radians off its facing a player may stand for it to start a tell. */
    tellSlackRadians: 15 * degrees,
    /** Metres round its middle: a squat one, wider than the adventurer. */
    radius: 0.45,
    /** Metres inside its blow's reach the push of a blow that deals
     *  damage stops at most. It never steps, so a player pushed past the
     *  reach and standing still would stand out of every blow after. */
    pushInsideReach: 0.1,
};

const hayknotDefaults = {
    variant: HayknotVariant.Dummy as HayknotVariant,
    act: HayknotAct.Idle as HayknotAct,
    seconds: 0,
    /** The way it faces on the ground, a unit vector: turned between
     *  lashes, locked from the tell to the end of the pause. */
    facingX: 0,
    facingZ: -1,
    /** Metres this tell's area reaches: its kind's, or up to the wall a
     *  shot's line meets first, a fan's middle one. */
    reach: 0,
    /** Metres the outer lines of a fan reach. */
    leftReach: 0,
    rightReach: 0,
    isStruck: false,
    /** The peas of this volley that struck someone and are gone, a bit
     *  each. */
    spentPeas: 0,
    /** Whether it keeps still and starts no tell, as a training dummy
     *  does until its lesson opens. */
    isResting: false,
    /** Whether a player stood within its notice reach when it last stood
     *  idle: kept through its blow, so its health bar stays up. */
    isNoticing: false,
    pauseSeconds: 0,
    hatTheft: HatTheft.None as HatTheft,
    /** Seconds into that, or alone since the last one. */
    hatSeconds: 0,
    /** Whether it strikes at the lure, a point on the ground, in place of
     *  any player: what a dog that shows the dodge sets. */
    hasLure: false,
    lureX: 0,
    lureZ: 0,
    /** Whether its last swing went at the lure, which strikes nobody. */
    isLureSwing: false,
    //  Counts a view reads to start each sound and flash once.
    hits: 0,
    tells: 0,
    lashes: 0,
    strikes: 0,
};

/** A hayknot's state as `HayknotTrait` holds it. */
export type HayknotState = typeof hayknotDefaults;

/** A hayknot's state: its kind, its act and the seconds in it, and the
 *  way it faces. */
export const HayknotTrait = defineTrait("hayknot", hayknotDefaults);

const knots = createQuery(HayknotTrait, TransformTrait);
const hurtables = createQuery(HurtTrait, TransformTrait);
const state: HayknotState = { ...hayknotDefaults };
const peaLine: PeaLine = { x: 0, z: 0, reach: 0 };
const offset = { x: 0, z: 0 };
const aim = { x: 0, z: 0 };
const struckFrom = { x: 0, z: 0 };
const wedge = {
    shape: SwingShape.Arc,
    reach: 0,
    arcRadians: 0,
    width: 0,
};
const line = {
    shape: SwingShape.Line,
    reach: 0,
    arcRadians: 0,
    width: 0,
};
const rayFrom = { x: 0, y: 0, z: 0 };
const rayWay = { x: 0, y: 0, z: 0 };
const fixedBodies = [RigidBodyType.Fixed];
const areaCenter = { x: 0, y: 0, z: 0 };
const areaAim = { x: 0, y: 0, z: 0 };
const area: ArcHitArea = {
    shape: HitAreaShape.Arc,
    center: areaCenter,
    aim: areaAim,
    reach: 0,
    arcRadians: 0,
};
const strip: StripHitArea = {
    shape: HitAreaShape.Strip,
    center: areaCenter,
    aim: areaAim,
    reach: 0,
    width: 0,
};

/** The shape of the ground a kind's blow strikes, which its tell draws. */
export const readKnotSwing = ({
    arcRadians,
    shot,
}: HayknotKind): Pick<Attack, "shape" | "arcRadians" | "width"> => ({
    shape: shot ? SwingShape.Line : SwingShape.Arc,
    arcRadians,
    width: shot?.width ?? 0,
});

/** Metres down the line pea `index` of a volley has flown `seconds` into
 *  it: below 0 before it leaves the pod. */
export const readPeaAlong = (shot: PeaShot, index: number, seconds: number) =>
    (seconds - index * shot.gapSeconds) * shot.metresPerSecond;

/** A line a pea flies down: its way on the ground and how far it reaches. */
export interface PeaLine {
    x: number;
    z: number;
    reach: number;
}

/** Writes into `line` the one pea `index` of `knot`'s volley flies down,
 *  its fan's leftmost first. */
export function readPeaLine(
    { peas, fanRadians }: PeaShot,
    index: number,
    knot: Pick<
        HayknotState,
        "facingX" | "facingZ" | "reach" | "leftReach" | "rightReach"
    >,
    line: PeaLine,
) {
    const turn = fanRadians * ((peas - 1) / 2 - index);
    line.x = knot.facingX * cosine(turn) + knot.facingZ * sine(turn);
    line.z = knot.facingZ * cosine(turn) - knot.facingX * sine(turn);
    line.reach =
        turn > 0 ? knot.leftReach : turn < 0 ? knot.rightReach : knot.reach;
    return line;
}

/** Seconds into `knot`'s volley pea `index` lands at its line's end. */
export const readPeaLanding = (
    shot: PeaShot,
    index: number,
    knot: HayknotState,
) =>
    index * shot.gapSeconds +
    readPeaLine(shot, index, knot, peaLine).reach / shot.metresPerSecond;

/** Seconds `knot`'s blow strikes: a shot's until its last pea lands. */
export function readStrikeSeconds(
    { shot, activeSeconds }: HayknotKind,
    knot: HayknotState,
) {
    if (!shot) return activeSeconds;
    let seconds = 0;
    for (let index = 0; index < shot.peas; index++)
        seconds = Math.max(seconds, readPeaLanding(shot, index, knot));
    return seconds;
}

/** What the stepped knot strikes at within `reach` of `from`, as its
 *  offset, or none: its lure, or the nearest standing player's
 *  character. */
function findMarkOffset(
    step: AuthoritativeStep,
    from: { x: number; z: number },
    reach: number,
) {
    if (state.hasLure) {
        offset.x = state.lureX - from.x;
        offset.z = state.lureZ - from.z;
        const distance = measureLength(offset.x, offset.z);
        return distance > reach ? undefined : distance;
    }
    let nearest = reach;
    let isFound = false;
    readEach(step.world, hurtables, ([, transform], character) => {
        if (character.has(DownedTrait)) return;
        const x = transform.position.x - from.x;
        const z = transform.position.z - from.z;
        const distance = measureLength(x, z);
        if (distance > nearest) return;
        nearest = distance;
        offset.x = x;
        offset.z = z;
        isFound = true;
    });
    return isFound ? nearest : undefined;
}

/** Turns the facing toward `offset` by at most `radians`, and answers the
 *  radians left between them. */
function turnToward(radians: number) {
    const length = measureLength(offset.x, offset.z);
    if (length === 0) return 0;
    const wantedX = offset.x / length;
    const wantedZ = offset.z / length;
    const { facingX, facingZ } = state;
    const dot = facingX * wantedX + facingZ * wantedZ;
    const gap = arcCosine(Math.min(1, Math.max(-1, dot)));
    if (gap <= radians) {
        state.facingX = wantedX;
        state.facingZ = wantedZ;
        return 0;
    }
    //  Positive where the wanted way lies on the turn that grows the yaw.
    const side = wantedX * facingZ - wantedZ * facingX >= 0 ? 1 : -1;
    const turnSine = side * sine(radians);
    const turnCosine = cosine(radians);
    state.facingX = facingX * turnCosine + facingZ * turnSine;
    state.facingZ = facingZ * turnCosine - facingX * turnSine;
    return gap - radians;
}

const hurtOptions: HurtOptions = {};

/** The push of a blow that reaches `reach`, which leaves the one it struck
 *  inside that reach. */
function pushWithin(reach: number) {
    hurtOptions.pushWithin = reach - hayknotTuning.pushInsideReach;
    return hurtOptions;
}

/** Strikes each standing character in the wedge before it, once a
 *  lash. */
function lash(
    step: AuthoritativeStep,
    knot: Entity,
    kind: HayknotKind,
    from: { x: number; y: number; z: number },
) {
    wedge.reach = kind.reach;
    wedge.arcRadians = kind.arcRadians;
    aim.x = state.facingX;
    aim.z = state.facingZ;
    areaCenter.x = from.x;
    areaCenter.y = from.y;
    areaCenter.z = from.z;
    areaAim.x = state.facingX;
    areaAim.z = state.facingZ;
    area.reach = kind.reach;
    area.arcRadians = kind.arcRadians;
    drawHitArea(step, area);
    if (state.isLureSwing) return;
    readEach(step.world, hurtables, ([, transform], character) => {
        if (state.isStruck || character.has(DownedTrait)) return;
        offset.x = transform.position.x - from.x;
        offset.z = transform.position.z - from.z;
        //  The feet alone, with no body round them: the hit ends at the edge
        //  its ground tell draws.
        if (!isInSwingArea(wedge, aim, offset, 0)) return;
        struckFrom.x = from.x;
        struckFrom.z = from.z;
        //  A training dummy's swipe keeps its whole push, so a player struck
        //  at its edge still sees the blow land.
        const options = kind.isDummy ? undefined : pushWithin(kind.reach);
        if (!hurtCharacter(step, character, struckFrom, options)) return;
        state.isStruck = true;
        state.strikes += 1;
        if (hitEffects.pause) state.pauseSeconds = hitFeel.hurtPauseSeconds;
        if (!kind.isDummy)
            dealDamage(step, character, { amount: kind.damage, source: knot });
    });
}

/** Metres over the ground the peas fly at. */
export const peaHeight = 0.5;
/** Metres from a pea's middle to its skin. */
export const peaRadius = 0.15;

/** Metres down a pea's line to the first wall or fence it meets, or the
 *  line's reach: a prop beside the pea's own path stops none. */
function measureLine(
    step: AuthoritativeStep,
    knot: Entity,
    from: { x: number; y: number; z: number },
    { x, z, reach }: PeaLine,
) {
    let nearest = reach;
    rayWay.x = x;
    rayWay.z = z;
    for (let side = -1; side <= 1; side++) {
        const across = side * peaRadius;
        rayFrom.x = from.x + across * z;
        rayFrom.y = from.y + peaHeight;
        rayFrom.z = from.z - across * x;
        for (const { entity, distance } of castRayAll(step, {
            from: rayFrom,
            direction: rayWay,
            maxDistance: nearest,
            ignore: [knot],
            bodyTypes: fixedBodies,
        })) {
            //  The peas fly past the other enemies.
            if (entity.has(TargetableTrait) || entity.has(CharacterTrait))
                continue;
            nearest = distance;
            break;
        }
    }
    return nearest;
}

/** Writes how far each line of the stepped knot's volley reaches. */
function lockLines(
    step: AuthoritativeStep,
    knot: Entity,
    { reach }: HayknotKind,
    shot: PeaShot,
    from: { x: number; y: number; z: number },
) {
    state.leftReach = state.reach = state.rightReach = reach;
    const measure = (index: number) =>
        measureLine(step, knot, from, readPeaLine(shot, index, state, peaLine));
    const middle = measure((shot.peas - 1) / 2);
    const [left, right] = shot.fanRadians
        ? [measure(0), measure(shot.peas - 1)]
        : [middle, middle];
    state.leftReach = left;
    state.reach = middle;
    state.rightReach = right;
}

/** Flies the volley's peas on by one step, each striking the first
 *  standing character on its stretch of its line and gone then. */
function flyPeas(
    step: AuthoritativeStep,
    knot: Entity,
    kind: HayknotKind,
    from: { x: number; y: number; z: number },
) {
    const { shot } = kind;
    if (!shot) return;
    line.width = strip.width = shot.width;
    areaCenter.x = from.x;
    areaCenter.y = from.y;
    areaCenter.z = from.z;
    struckFrom.x = from.x;
    struckFrom.z = from.z;
    for (let index = 0; index < shot.peas; index++) {
        const { x, z, reach } = readPeaLine(shot, index, state, peaLine);
        line.reach = strip.reach = reach;
        aim.x = areaAim.x = x;
        aim.z = areaAim.z = z;
        if (index === 0 || shot.fanRadians > 0) drawHitArea(step, strip);
        const pea = 1 << index;
        const now = readPeaAlong(shot, index, state.seconds);
        const before = now - shot.metresPerSecond * step.deltaSeconds;
        if (now < 0 || before > reach) continue;
        readEach(step.world, hurtables, ([, transform], character) => {
            if (state.spentPeas & pea || character.has(DownedTrait)) return;
            offset.x = transform.position.x - from.x;
            offset.z = transform.position.z - from.z;
            //  The feet alone, so the hit ends at the edge its tell draws.
            if (!isInSwingArea(line, aim, offset, 0)) return;
            const along = offset.x * aim.x + offset.z * aim.z;
            if (along < before - peaRadius || along > now + peaRadius) return;
            if (!hurtCharacter(step, character, struckFrom, pushWithin(reach)))
                return;
            state.spentPeas |= pea;
            state.isStruck = true;
            state.strikes += 1;
            if (hitEffects.pause) state.pauseSeconds = hitFeel.hurtPauseSeconds;
            dealDamage(step, character, { amount: kind.damage, source: knot });
        });
    }
}

const hatRowSeconds = {
    [HatTheft.Stolen]: measureRow(hatRows.theft),
    [HatTheft.Returned]: measureRow(hatRows.snatch),
};

/** Steps the crow's theft of the stepped knot's hat, and answers whether
 *  one is under way: no tell starts until the hat sits straight again.
 *  One alone for `everySeconds` loses it, and a player who comes near gets
 *  it dropped back at once. */
function stepHatTheft(
    everySeconds: number,
    isNoticing: boolean,
    deltaSeconds: number,
) {
    if (state.hatTheft === HatTheft.None) {
        state.hatSeconds = isNoticing ? 0 : state.hatSeconds + deltaSeconds;
        if (state.hatSeconds < everySeconds) return false;
        state.hatTheft = HatTheft.Stolen;
        state.hatSeconds = 0;
        return true;
    }
    state.hatSeconds += deltaSeconds;
    if (state.hatTheft === HatTheft.Stolen && isNoticing) {
        const isOff =
            state.hatSeconds >= hatSeconds.off &&
            state.hatSeconds < hatSeconds.on;
        state.hatTheft = HatTheft.Returned;
        state.hatSeconds = isOff ? 0 : hatSeconds.straighten;
    }
    if (state.hatSeconds < hatRowSeconds[state.hatTheft]) return true;
    state.hatTheft = HatTheft.None;
    state.hatSeconds = 0;
    return false;
}

/** Steps each standing hayknot through its act. */
function stepKnots(step: AuthoritativeStep) {
    readEach(step.world, knots, ([held, transform], knot) => {
        if (knot.has(DownedTrait)) return;
        Object.assign(state, held);
        if (state.pauseSeconds > 0) {
            state.pauseSeconds = countDown(
                state.pauseSeconds,
                step.deltaSeconds,
            );
            setTrait(step, knot, HayknotTrait, state);
            return;
        }
        const kind = hayknotVariants[state.variant];
        const strike = kind.shot ? flyPeas : lash;
        const from = transform.position;
        state.seconds += step.deltaSeconds;
        switch (state.act) {
            case HayknotAct.Idle: {
                if (state.isResting) break;
                const distance = findMarkOffset(step, from, kind.noticeReach);
                state.isNoticing = distance !== undefined;
                if (
                    kind.hatTheftSeconds !== undefined &&
                    stepHatTheft(
                        kind.hatTheftSeconds,
                        distance !== undefined,
                        step.deltaSeconds,
                    )
                )
                    break;
                if (distance === undefined) break;
                const gap = turnToward(
                    hayknotTuning.turnRadiansPerSecond * step.deltaSeconds,
                );
                if (
                    distance > kind.reach ||
                    //  A blow all round strikes behind it as well.
                    (kind.arcRadians < 2 * Math.PI &&
                        gap > hayknotTuning.tellSlackRadians)
                )
                    break;
                state.reach = kind.reach;
                //  A line is aimed where the player stands, not near it, and
                //  a blow all round, which starts with no turn, winds up
                //  facing the one it saw.
                if (kind.shot || kind.arcRadians >= 2 * Math.PI)
                    turnToward(Math.PI);
                if (kind.shot) lockLines(step, knot, kind, kind.shot, from);
                state.act = HayknotAct.Tell;
                state.seconds = 0;
                state.tells += 1;
                state.isLureSwing = state.hasLure;
                break;
            }
            case HayknotAct.Tell:
                if (state.seconds < kind.tellSeconds) break;
                state.act = HayknotAct.Lash;
                state.seconds = 0;
                state.isStruck = false;
                state.spentPeas = 0;
                state.lashes += 1;
                strike(step, knot, kind, from);
                break;
            case HayknotAct.Lash: {
                const isOver = state.seconds >= readStrikeSeconds(kind, state);
                //  The last pea's last stretch ends inside the step that
                //  ends the volley.
                if (!isOver || kind.shot) strike(step, knot, kind, from);
                if (!isOver) break;
                state.act = HayknotAct.Recover;
                state.seconds = 0;
                break;
            }
            case HayknotAct.Recover:
                if (state.seconds < kind.pauseSeconds) break;
                state.act = HayknotAct.Idle;
                state.seconds = 0;
                break;
        }
        setTrait(step, knot, HayknotTrait, state);
    });
}

/** Takes `blow` on `knot`: its damage, a flash and the hit pause. */
function takeBlow(step: AuthoritativeStep, knot: Entity, blow: EnemyBlow) {
    const held = readTrait(knot, HayknotTrait);
    if (!held || knot.has(DownedTrait)) return;
    if (!hayknotVariants[held.variant].isDummy)
        dealDamage(step, knot, { amount: blow.damage });
    setTrait(step, knot, HayknotTrait, {
        ...held,
        hits: held.hits + 1,
        pauseSeconds: Math.max(held.pauseSeconds, blow.pauseSeconds),
    });
}

/** The farm's hayknots: their blows taken, then their turn,
 *  tell, lash and pause, each in its own seedbed. */
export const hayknots = definePlugin(() => ({
    name: "hayknots",
    systems: [
        defineSystem({
            name: "hits",
            phase: Phase.Rules,
            run: (step) => {
                takeEnemyBlows(step, HayknotTrait, (knot, blow) =>
                    takeBlow(step, knot, blow),
                );
            },
        }),
        defineSystem({ name: "acts", phase: Phase.Rules, run: stepKnots }),
    ],
}));
