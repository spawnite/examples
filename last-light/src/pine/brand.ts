import { Quaternion, Vector3 } from "three";
import {
    addLinearVelocity,
    addOrSetTrait,
    addTrait,
    CharacterTrait,
    createQuery,
    dealDamage,
    defineTrait,
    DownedTrait,
    HealthTrait,
    measureLength,
    Reach,
    readEach,
    readGameSeconds,
    readSecondsSince,
    setTrait,
    teleport,
    TransformTrait,
    type AuthoritativeStep,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import { CastingTrait, hasLineOfSight } from "@spawnite/engine/abilities";
import { WardenClip } from "../creatures/kinds";
import { ShadeHitTrait } from "../creatures/flinch";
import { gameMap } from "../lantern/valley";
import { pineThrowerBrand } from "../night/claw";
import { readGroundHeight } from "../night/ground";
import { ShadeNoticeTrait } from "../night/shades";
import { SiegeShadeTrait } from "../night/siege";
import { blowSeconds, brandFlight } from "../night/table";
import {
    pineBossBetween,
    pineBossScale,
    pineBossStrike,
    readReturnLead,
    readTurnSeconds,
} from "./bossRules";
import {
    isWardenTurning,
    readBearing,
    readFacing,
    readYaw,
    scanSeen,
    turnWardenToward,
} from "./between";
import { isBossKneeling, PineBossAtTreeTrait } from "./eventTrait";
import { pineFortDimensions, pineFortSides } from "./fortLayout";

//  The Warden's brand at the walls: in every third gap between its strikes
//  it turns to one stretch of the fort's wall-walk that holds a defender it
//  sees, plays its throw clip and throws the thrower's brand there. The
//  stretch is marked on its planks from the throw's start
//  (`WardenBrand.tsx`), and a defender still on it when the brand lands is
//  hurt and knocked; nobody off it is. The stretch is read from the fort's
//  own walk data.

/** The brand's numbers. */
export const wardenBrand = {
    /** One throw every this many gaps between two strikes. */
    everyGaps: 3,
    /** Seconds from the Warden's arrival or its rise before a throw. */
    firstSeconds: 5,
    /** The `throw` clip's seconds and its release. */
    clipSeconds: 2.2,
    releaseSeconds: 1.6,
    /** The least seconds from the throw's start in the room to the
     *  landing: the 2.0 s a defender has to step off, and 0.6 s
     *  for the mark to reach the page (up to 350 ms), the defender's step
     *  to reach the room (100 ms), and two ticks: the landing reads feet
     *  in the rules phase, before that tick's movement. */
    warnSeconds: 2.6,
    /** Metres a second the brand flies, the thrower's. */
    speed: brandFlight.speed,
    /** The middle of the right hand at the release, in metres from the
     *  Warden's feet: to its right, up and ahead. */
    hand: {
        right: 1.24 * pineBossScale,
        up: 6.14 * pineBossScale,
        ahead: 1.29 * pineBossScale,
    },
    /** Metres of walk the brand marks, along the wall. */
    stretchMetres: 6,
    /** Health it takes, under any character's full health. */
    damage: 35,
    /** Metres a second it knocks a defender on along the ground, away from
     *  the Warden, toward the parapet, so it stays on the walk. ponytail:
     *  the engine's knock, `addLinearVelocity`, is a room write its dev
     *  prediction check names on a character; a check that knows a counted
     *  knock would quiet it. */
    knockSpeed: 4,
    /** Radians off the stretch the Warden throws from. */
    aimedRadians: (3 * Math.PI) / 180,
    /** Seconds between two picks of a stretch, and the sight rays each. */
    pickSeconds: 0.5,
    mostRays: 4,
    /** Metres under and over the walk's planks a defender's feet still
     *  stand on them. */
    deckBelow: 0.8,
    deckAbove: 1,
} as const;

/** The clip the Warden throws with, played as it is. */
export const wardenThrowClip: WardenClip = WardenClip.Throw;

/** Seconds into `wardenThrowClip` at `seconds` into a throw, null outside
 *  it. */
export const readThrowClipSeconds = (seconds: number) =>
    seconds < 0 || seconds >= wardenBrand.clipSeconds ? null : seconds;

/** A fort's wall-walk, by its sides' frames. */
export interface FortWalk {
    sides: readonly {
        gateway: { x: number; z: number };
        roadBearing: number;
    }[];
    /** Inward metres where the walk's planks start and end. */
    from: number;
    to: number;
    /** Across metres either way of a gateway the walk reaches. */
    end: number;
    /** Metres its planks stand over the ground at the side's gateway, as
     *  the fort's lanterns and ways lay them. */
    height: number;
}

const { walk, wallDistance } = pineFortDimensions;

/** The Pine's fort's walk. */
export const pineFortWalk: FortWalk = {
    sides: pineFortSides,
    from: walk.inset,
    to: walk.inset + walk.depth,
    end: wallDistance - walk.inset,
    height: walk.height,
};

/** `point` in `side`'s wall frame, as `readFortPoint` lays one out. */
export function readWallFrame(
    side: FortWalk["sides"][number],
    point: { x: number; z: number },
) {
    const outwardX = Math.cos(side.roadBearing);
    const outwardZ = Math.sin(side.roadBearing);
    const x = point.x - side.gateway.x;
    const z = point.z - side.gateway.z;
    return {
        across: x * outwardZ - z * outwardX,
        inward: -(x * outwardX + z * outwardZ),
    };
}

/** Where a defender stands on a walk. */
export interface WalkSpot {
    side: number;
    across: number;
}

/** The first side of `fortWalk` whose planks lie under `point` by the
 *  ground plan, and how far across; null off every walk. */
export function findWalkSpot(
    fortWalk: FortWalk,
    point: { x: number; z: number },
): WalkSpot | null {
    for (let side = 0; side < fortWalk.sides.length; side++) {
        const { across, inward } = readWallFrame(fortWalk.sides[side], point);
        if (
            inward >= fortWalk.from &&
            inward <= fortWalk.to &&
            Math.abs(across) <= fortWalk.end
        )
            return { side, across };
    }
    return null;
}

/** A marked stretch of walk: its side, the across metres of its middle
 *  and half its length, the whole of it on the walk, a walk shorter than
 *  the stretch included. */
export function readStretch(fortWalk: FortWalk, { side, across }: WalkSpot) {
    const half = Math.min(wardenBrand.stretchMetres / 2, fortWalk.end);
    const most = fortWalk.end - half;
    return { side, across: Math.min(Math.max(across, -most), most), half };
}

export type Stretch = ReturnType<typeof readStretch>;

/** Whether `point` stands on `stretch` by the ground plan. */
export function isOnStretch(
    fortWalk: FortWalk,
    stretch: Stretch,
    point: { x: number; z: number },
) {
    const side = fortWalk.sides[stretch.side];
    if (!side) return false;
    const { across, inward } = readWallFrame(side, point);
    return (
        inward >= fortWalk.from &&
        inward <= fortWalk.to &&
        Math.abs(across - stretch.across) <= stretch.half
    );
}

/** Whether feet at `y` stand on planks at `deck`, not under them or on
 *  something over them. */
export const isOnDeck = (y: number, deck: number) =>
    y >= deck - wardenBrand.deckBelow && y <= deck + wardenBrand.deckAbove;

/** Seconds from a throw's start to its landing, for a flight of
 *  `metres`: the release and the flight, never under the warning. */
export const readBrandLandsAfter = (metres: number) =>
    Math.max(
        wardenBrand.releaseSeconds + metres / wardenBrand.speed,
        wardenBrand.warnSeconds,
    );

/** Whether the Warden may throw in this gap: `gaps` since its last throw
 *  or since it stood, and past a stage's first seconds. */
export const isBrandGap = ({
    gaps,
    nowSeconds,
    standsAtSeconds,
}: {
    gaps: number;
    nowSeconds: number;
    standsAtSeconds: number;
}) =>
    gaps >= wardenBrand.everyGaps &&
    standsAtSeconds >= 0 &&
    nowSeconds - standsAtSeconds >= wardenBrand.firstSeconds;

/** Whether a throw whose turn takes `turnSeconds` fits before the strike
 *  due at `dueAtSeconds`, with its turn back of `returnSeconds` and the
 *  strike's wind-up. */
export const isBrandFit = ({
    nowSeconds,
    dueAtSeconds,
    turnSeconds,
    returnSeconds,
}: {
    nowSeconds: number;
    dueAtSeconds: number;
    turnSeconds: number;
    returnSeconds: number;
}) =>
    nowSeconds +
        turnSeconds +
        wardenBrand.clipSeconds +
        returnSeconds +
        pineBossStrike.windUpSeconds <=
    dueAtSeconds;

/** The Warden's throw every page draws: when it started, -1 for none,
 *  when the brand lands, where it leaves the hand, and the marked
 *  stretch's middle on its planks, the yaw along it and its length and
 *  depth in metres. */
export const PineBossBrandTrait = defineTrait(
    "pineBossBrand",
    {
        atSeconds: -1,
        landsAtSeconds: -1,
        fromX: 0,
        fromY: 0,
        fromZ: 0,
        x: 0,
        y: 0,
        z: 0,
        yaw: 0,
        length: 0,
        depth: 0,
    },
    { types: { atSeconds: "float64", landsAtSeconds: "float64" } },
);

/** The room's count toward the Warden's next throw, and its aim. */
export const PineBossBrandPlanTrait = defineTrait(
    "pineBossBrandPlan",
    {
        /** Gaps since its last throw or since it stood. */
        gaps: 0,
        gapDueAtSeconds: -1,
        /** When it last stood, -1 while it kneels. */
        standsAtSeconds: -1,
        target: null as Entity | null,
        pickedAtSeconds: -1,
        /** The hidden ones its picks checked since it last saw one. */
        checked: (): Entity[] => [],
        /** The stretch of the throw under way, until it lands. */
        side: -1,
        across: 0,
        isLanded: true,
    },
    {
        reach: Reach.Authority,
        entities: ["target", "checked"],
        types: {
            gapDueAtSeconds: "float64",
            standsAtSeconds: "float64",
            pickedAtSeconds: "float64",
        },
    },
);

/** The walk the room throws at: the Pine's fort's, on the map it
 *  stands on. */
const readWalk = () => (gameMap === "valley" ? pineFortWalk : null);

/** The height of `side`'s planks: over its gateway's ground, as the fort
 *  lays its walk. */
function readDeck(world: World, fortWalk: FortWalk, side: number) {
    const { gateway } = fortWalk.sides[side];
    return readGroundHeight(world, gateway.x, gateway.z) + fortWalk.height;
}

/** Where `defender` stands on the walk's planks, or null. */
function findDefenderSpot(world: World, fortWalk: FortWalk, defender: Entity) {
    const at = defender.get(TransformTrait)?.position;
    if (!at || !defender.isAlive() || defender.has(DownedTrait)) return null;
    const spot = findWalkSpot(fortWalk, at);
    return spot && isOnDeck(at.y, readDeck(world, fortWalk, spot.side))
        ? spot
        : null;
}

/** The middle of `stretch` on its planks. */
function readStretchMiddle(world: World, fortWalk: FortWalk, stretch: Stretch) {
    const { gateway, roadBearing } = fortWalk.sides[stretch.side];
    const inward = (fortWalk.from + fortWalk.to) / 2;
    const outwardX = Math.cos(roadBearing);
    const outwardZ = Math.sin(roadBearing);
    return {
        x: gateway.x + stretch.across * outwardZ - inward * outwardX,
        y: readDeck(world, fortWalk, stretch.side),
        z: gateway.z - stretch.across * outwardX - inward * outwardZ,
    };
}

/** Whether `warden` throws now: from the throw's start to its clip's
 *  end, through which it stands. */
export function isWardenThrowing(step: AuthoritativeStep, warden: Entity) {
    const brand = warden.get(PineBossBrandTrait);
    return (
        !!brand &&
        brand.atSeconds >= 0 &&
        readSecondsSince(step, brand.atSeconds) < wardenBrand.clipSeconds
    );
}

/** The plan `warden` keeps, added where it has none. */
function readPlan(step: AuthoritativeStep, warden: Entity) {
    const kept = warden.get(PineBossBrandPlanTrait);
    if (kept) return kept;
    addTrait(step, warden, PineBossBrandPlanTrait);
    return warden.get(PineBossBrandPlanTrait);
}

/** Ends `warden`'s throw where its brand has not left its hand, as a
 *  kneel does. */
export function endWardenBrand(step: AuthoritativeStep, warden: Entity) {
    const brand = warden.get(PineBossBrandTrait);
    if (!brand || brand.atSeconds < 0) return;
    if (readSecondsSince(step, brand.atSeconds) >= wardenBrand.releaseSeconds)
        return;
    setTrait(step, warden, PineBossBrandTrait, { ...brand, atSeconds: -1 });
    setTrait(step, warden, PineBossBrandPlanTrait, {
        isLanded: true,
        target: null,
    });
}

const landingTargets = createQuery(CharacterTrait, HealthTrait, TransformTrait);
const knocked = new Vector3();
/** The defenders a landing strikes, gathered before any hit lands. */
const struck: { defender: Entity; amount: number }[] = [];

/** Lands `warden`'s brand on its stretch: each defender on its planks
 *  takes it once and is knocked on, away from where it was thrown. */
function landBrand(
    step: AuthoritativeStep,
    warden: Entity,
    fortWalk: FortWalk,
    stretch: Stretch,
) {
    const brand = warden.get(PineBossBrandTrait);
    if (!brand) return;
    const deck = readDeck(step.world, fortWalk, stretch.side);
    knocked.set(brand.x - brand.fromX, 0, brand.z - brand.fromZ);
    if (knocked.lengthSq() > 0) knocked.normalize();
    knocked.multiplyScalar(wardenBrand.knockSpeed);
    struck.length = 0;
    readEach(step.world, landingTargets, ([, health, transform], defender) => {
        const at = transform.position;
        if (defender.has(DownedTrait)) return;
        if (!isOnStretch(fortWalk, stretch, at) || !isOnDeck(at.y, deck))
            return;
        struck.push({ defender, amount: health.maximum - 1 });
    });
    for (const { defender, amount } of struck) {
        const refusal = dealDamage(step, defender, {
            amount: Math.min(wardenBrand.damage, amount),
            source: warden,
            weapon: pineThrowerBrand.name,
        });
        if (refusal === null) addLinearVelocity(step, defender, knocked);
    }
    struck.length = 0;
}

/** Steps `warden`'s brand each step it lives, kneeling or standing, with
 *  its next strike due at `dueAtSeconds`: lands a brand whose time came,
 *  drops one still in its hand at a kneel, and counts the gaps since its
 *  last throw from when it stands. */
export function stepWardenBrand(
    step: AuthoritativeStep,
    warden: Entity,
    dueAtSeconds: number,
) {
    const fortWalk = readWalk();
    const plan = fortWalk ? readPlan(step, warden) : undefined;
    if (!fortWalk || !plan) return;
    const now = readGameSeconds(step);
    const brand = warden.get(PineBossBrandTrait);
    const since =
        brand && brand.atSeconds >= 0
            ? readSecondsSince(step, brand.atSeconds)
            : -1;
    if (
        brand &&
        since >= 0 &&
        !plan.isLanded &&
        since >= brand.landsAtSeconds - brand.atSeconds
    ) {
        landBrand(step, warden, fortWalk, readStretch(fortWalk, plan));
        setTrait(step, warden, PineBossBrandPlanTrait, { isLanded: true });
    }
    if (isBossKneeling(warden)) {
        endWardenBrand(step, warden);
        if (plan.standsAtSeconds >= 0)
            setTrait(step, warden, PineBossBrandPlanTrait, {
                gaps: 0,
                standsAtSeconds: -1,
                target: null,
                checked: [],
            });
        return;
    }
    if (plan.standsAtSeconds < 0)
        setTrait(step, warden, PineBossBrandPlanTrait, {
            gaps: 0,
            gapDueAtSeconds: dueAtSeconds,
            standsAtSeconds: now,
        });
    else if (dueAtSeconds >= 0 && dueAtSeconds !== plan.gapDueAtSeconds)
        setTrait(step, warden, PineBossBrandPlanTrait, {
            gaps: plan.gaps + 1,
            gapDueAtSeconds: dueAtSeconds,
        });
    else holdWardenToTree(step, warden);
}

/** Sends `warden` straight back to its tree for the strike once its
 *  throw's clip ends, in the gap the throw was fit to: the fit spent the
 *  gap's slack on the throw, and a slam started in what is left would
 *  push the strike late. The boss's step and the siege's call it, so it
 *  holds before the siege takes anyone as prey, whichever runs first. */
export function holdWardenToTree(step: AuthoritativeStep, warden: Entity) {
    const brand = warden.get(PineBossBrandTrait);
    const plan = warden.get(PineBossBrandPlanTrait);
    if (
        !brand ||
        !plan ||
        brand.atSeconds < 0 ||
        plan.standsAtSeconds < 0 ||
        brand.atSeconds < plan.standsAtSeconds ||
        plan.gaps !== 0 ||
        warden.has(PineBossAtTreeTrait) ||
        warden.has(CastingTrait) ||
        isBossKneeling(warden) ||
        readSecondsSince(step, brand.atSeconds) < wardenBrand.clipSeconds
    )
        return;
    addOrSetTrait(step, warden, PineBossAtTreeTrait);
}

/** Whether `warden` is busy with something a throw may not start over: a
 *  roar, a hit's flinch, a cast, its strike's swing or a turn. */
function isWardenBusy(step: AuthoritativeStep, warden: Entity) {
    const now = readGameSeconds(step);
    const roaredAt = warden.get(ShadeNoticeTrait)?.atSeconds ?? -1;
    const hitAt = warden.get(ShadeHitTrait)?.atSeconds ?? -1;
    return (
        (roaredAt >= 0 && now - roaredAt < pineBossBetween.roarSeconds) ||
        (hitAt >= 0 && now - hitAt < blowSeconds.heavy.rest) ||
        warden.has(CastingTrait) ||
        (warden.get(SiegeShadeTrait)?.wardBlowAtSeconds ?? -1) >= 0 ||
        isWardenTurning(step, warden)
    );
}

/** What a throw at `defender`'s stretch asks of the Warden: the stretch,
 *  its middle and whether the turn there, the throw and the turn back fit
 *  before the strike. */
function readThrowAt(
    step: AuthoritativeStep,
    warden: Entity,
    fortWalk: FortWalk,
    defender: Entity,
    {
        tree,
        dueAtSeconds,
    }: { tree: { x: number; z: number }; dueAtSeconds: number },
) {
    const spot = findDefenderSpot(step.world, fortWalk, defender);
    const transform = warden.get(TransformTrait);
    if (!spot || !transform) return null;
    const stretch = readStretch(fortWalk, spot);
    const middle = readStretchMiddle(step.world, fortWalk, stretch);
    const feet = transform.position;
    const bearing = readBearing(feet, middle);
    const isFit = isBrandFit({
        nowSeconds: readGameSeconds(step),
        dueAtSeconds,
        turnSeconds: isWardenTurning(step, warden)
            ? pineBossBetween.quarterSeconds * 2
            : readTurnSeconds(bearing - readYaw(transform.rotation)),
        returnSeconds: readReturnLead(true, readBearing(feet, tree) - bearing),
    });
    return { stretch, middle, isFit };
}

/** The defenders a pick ranks, and how far each stands, kept between
 *  picks so a pick builds no arrays of its own. */
const ranked: Entity[] = [];
const rankedAway: number[] = [];

/** `defenders` on the walk's planks whose throw fits, nearest `warden`
 *  first, written into `ranked`. */
function rankWalkDefenders(
    step: AuthoritativeStep,
    warden: Entity,
    fortWalk: FortWalk,
    defenders: readonly Entity[],
    aim: { tree: { x: number; z: number }; dueAtSeconds: number },
) {
    ranked.length = 0;
    rankedAway.length = 0;
    const feet = warden.get(TransformTrait)?.position;
    if (!feet) return ranked;
    for (const defender of defenders) {
        const at = defender.get(TransformTrait)?.position;
        if (!at || !readThrowAt(step, warden, fortWalk, defender, aim)?.isFit)
            continue;
        const away = measureLength(at.x - feet.x, at.z - feet.z);
        let index = ranked.length;
        ranked.push(defender);
        rankedAway.push(away);
        for (; index > 0 && rankedAway[index - 1] > away; index--) {
            ranked[index] = ranked[index - 1];
            rankedAway[index] = rankedAway[index - 1];
        }
        ranked[index] = defender;
        rankedAway[index] = away;
    }
    return ranked;
}

const facing = new Quaternion();
const releasedFrom = new Vector3();
const landsOn = new Vector3();

/** Picks whom `warden` throws at: the nearest defender on the walk whose
 *  throw fits and who it sees, its sight rays bounded a pick and each
 *  pick going on past the hidden ones the last checked. */
function pickTarget(
    step: AuthoritativeStep,
    warden: Entity,
    fortWalk: FortWalk,
    checked: readonly Entity[],
    defenders: readonly Entity[],
    aim: { tree: { x: number; z: number }; dueAtSeconds: number },
) {
    return scanSeen(
        rankWalkDefenders(step, warden, fortWalk, defenders, aim),
        checked,
        (defender) => hasLineOfSight(step.world, warden, defender),
        wardenBrand.mostRays,
    );
}

/** Steps the Warden's brand between its strikes beside `tree`, before
 *  anything else it does there: in a gap the brand's, it picks a stretch
 *  that holds a defender it sees, where the throw fits before its next
 *  strike, turns to it and throws. Answers whether the brand holds it this
 *  step: its turn to the stretch and its throw. */
export function tendWardenBrand(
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
    const fortWalk = readWalk();
    const plan = warden.get(PineBossBrandPlanTrait);
    if (!fortWalk || !plan) return false;
    if (isWardenThrowing(step, warden)) return true;
    const now = readGameSeconds(step);
    if (
        !isBrandGap({
            gaps: plan.gaps,
            nowSeconds: now,
            standsAtSeconds: plan.standsAtSeconds,
        })
    )
        return false;
    const aim = { tree, dueAtSeconds };
    let target = plan.target;
    //  A pick this step has just seen its target, so the throw's start
    //  casts no second ray at it.
    let isSeen = false;
    let throwAt =
        target?.isAlive() && defenders.includes(target)
            ? readThrowAt(step, warden, fortWalk, target, aim)
            : null;
    if (!target || !throwAt?.isFit) {
        if (target)
            setTrait(step, warden, PineBossBrandPlanTrait, { target: null });
        if (isWardenBusy(step, warden)) return false;
        if (now - plan.pickedAtSeconds < wardenBrand.pickSeconds) return false;
        const pick = pickTarget(
            step,
            warden,
            fortWalk,
            plan.checked,
            defenders,
            aim,
        );
        target = pick.seen;
        throwAt = target
            ? readThrowAt(step, warden, fortWalk, target, aim)
            : null;
        setTrait(step, warden, PineBossBrandPlanTrait, {
            target,
            checked: pick.checked,
            pickedAtSeconds: now,
        });
        if (!target || !throwAt) return false;
        isSeen = true;
    }
    if (isWardenTurning(step, warden)) return true;
    //  Nothing else under way, as at the pick, before each turn and at the
    //  throw's start.
    if (isWardenBusy(step, warden)) {
        setTrait(step, warden, PineBossBrandPlanTrait, { target: null });
        return false;
    }
    if (
        turnWardenToward(step, warden, throwAt.middle) >
        wardenBrand.aimedRadians
    )
        return true;
    //  Turned: the one it aims at must still be in sight.
    if (!isSeen && !hasLineOfSight(step.world, warden, target)) {
        setTrait(step, warden, PineBossBrandPlanTrait, { target: null });
        return false;
    }
    const feet = warden.get(TransformTrait)?.position;
    if (!feet || !readFacing(feet, throwAt.middle, facing)) return false;
    teleport(step, warden, { rotation: facing });
    const { stretch, middle } = throwAt;
    const { hand } = wardenBrand;
    releasedFrom
        .set(hand.right, hand.up, -hand.ahead)
        .applyQuaternion(facing)
        .add(feet);
    const side = fortWalk.sides[stretch.side];
    addOrSetTrait(step, warden, PineBossBrandTrait, {
        atSeconds: now,
        landsAtSeconds:
            now +
            readBrandLandsAfter(
                releasedFrom.distanceTo(
                    landsOn.set(middle.x, middle.y, middle.z),
                ),
            ),
        fromX: releasedFrom.x,
        fromY: releasedFrom.y,
        fromZ: releasedFrom.z,
        ...middle,
        yaw: Math.PI / 2 - side.roadBearing,
        length: stretch.half * 2,
        depth: fortWalk.to - fortWalk.from,
    });
    setTrait(step, warden, PineBossBrandPlanTrait, {
        gaps: 0,
        target: null,
        checked: [],
        side: stretch.side,
        across: stretch.across,
        isLanded: false,
    });
    return true;
}

/** The seconds into `warden`'s throw a page draws, by the room's moment
 *  in it, or null while it throws none: the one clock its clip, its mark
 *  and its brand's flight read. */
export function readThrowSeconds(warden: Entity) {
    const brand = warden.get(PineBossBrandTrait);
    if (!brand || brand.atSeconds < 0) return null;
    return readSecondsSince(warden, PineBossBrandTrait, brand.atSeconds);
}

/** The throw clip and the seconds into it the Pine's Warden `entity`
 *  stands at, by the room's moment in its throw; null while it throws
 *  none. */
export function readWardenThrow(entity: Entity): [WardenClip, number] | null {
    const since = readThrowSeconds(entity);
    const clip = since === null ? null : readThrowClipSeconds(since);
    return clip === null ? null : [wardenThrowClip, clip];
}
