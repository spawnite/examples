import { pineCommons, pineOpening, pineStreamHealth } from "./rules";
import { Quaternion, Vector3 } from "three";
import {
    createQuery,
    defineTrait,
    HealthTrait,
    measureLength,
    readGameSeconds,
    readGameSecondsAfter,
    readSecondsUntil,
    Reach,
    removeTrait,
    setTrait,
    teleport,
    TransformTrait,
    addOrSetTrait,
    type AuthoritativeStep,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import { CastingTrait, hasLineOfSight } from "@spawnite/engine/abilities";
import { pineTrunk } from "../forest/pineShape";
import { addPineStrikeEmbers } from "../night/embers";
import { SpawnCheck } from "../night/ground";
import { readNightKnobs } from "../night/knobs";
import { ShadeKind, ShadeNoticeTrait } from "../night/shades";
import { pineBossSlam } from "../night/claw";
import { endHit, staggerHeld } from "../creatures/flinch";
import { isWeakSpotZone } from "../creatures/shadeHits";
import {
    notePineTreeBlow,
    SiegeShadeTrait,
    SiegeStage,
    SiegeTrait,
    spawnPlacedSiegeCreature,
    type SiegeAnchor,
} from "../night/siege";
import {
    PineArrivalTrait,
    PineBossAtTreeTrait,
    PineBossPlanTrait,
    PineBossTrait,
    PineBossTurnTrait,
    PineEventTrait,
    WardenMeter,
} from "./eventTrait";
import {
    endWardenTurn,
    isWardenTurning,
    measureWardenTurn,
    readFacing,
    stepWardenTurn,
} from "./between";
import { endWardenBrand, stepWardenBrand } from "./brand";
import { readPineFightPlaces } from "./locations";
import {
    isMeterMet,
    pineBossArrivalSeconds,
    pineBossBetween,
    pineBossBite,
    pineBossFloor,
    pineBossScale,
    pineBossStrike,
    pineBossTree,
    pineKneel,
    pineKneelNeed,
    pineStagger,
    pineStaggerSeconds,
    readBossBite,
    readBossHitCap,
    readReturnLead,
    readStrikeEmbers,
} from "./bossRules";

//  The Warden rises beside the Pine as the last round starts, after the
//  third wave, and stays to the end. While a last wave runs it strikes its
//  tree after a telegraphed wind-up, which enough fire at its head stops.
//  In the gap between the last waves enough fire brings it to its knee
//  through the last one. Fire never kills it: the held last wave does.

/** The kind the boss comes out as: the warden, a guardian's rules on the
 *  antlered hollow trunk at its own scale, so it reads apart from the
 *  heavies beside it. The one place that names it. */
export const pineBossKind = ShadeKind.Warden;

export { PineBossPlanTrait };

/** The boss's knobs on the event's siege where a bench case moves them,
 *  each inside its range; their starts where it stands without one. The
 *  room's own. */
export const PineKnobsTrait = defineTrait(
    "pineKnobs",
    {
        biteShare: pineBossBite.share.start,
        staggerFireSeconds: pineStagger.fireSeconds.start,
        kneelFireSeconds: pineKneelNeed.fireSeconds.start,
        openingPerPlayers: pineOpening.perPlayers.start,
        openingMost: pineOpening.most.start,
        streamFireSeconds: pineStreamHealth.fireSeconds.start,
        commonsMost: pineCommons.most.start,
    },
    { reach: Reach.Authority },
);

const bosses = createQuery(PineBossTrait, HealthTrait);

/** The Pine's boss standing now, on the room or a page; undefined for
 *  none. */
export const findPineBoss = (world: World): Entity | undefined =>
    world.queryFirst(bosses);

/** Whether `siege`'s boss is still to come out. */
export const isBossDue = (siege: Entity) =>
    siege.get(PineBossPlanTrait)?.isDue ?? false;

/** Calls the Warden once the third wave has fallen, and notes its
 *  arrival for the pay (N3-22). */
export function callPineBoss(step: AuthoritativeStep, siege: Entity) {
    const pine = siege.get(PineEventTrait);
    if (!pine) return;
    setTrait(step, siege, PineEventTrait, {
        ...pine,
        bossArrivesAtSeconds: readGameSecondsAfter(
            step,
            pineBossArrivalSeconds,
        ),
        spawnEndsAtSeconds: pine.deadlineAtSeconds,
    });
    addOrSetTrait(step, siege, PineArrivalTrait, {
        bossAtSeconds: readGameSeconds(step),
    });
    addOrSetTrait(step, siege, PineBossPlanTrait, {
        isDue: true,
        biteAtSeconds: -1,
        emberCarry: 0,
        meter: WardenMeter.None,
    });
}

const risingFacing = new Quaternion();

/** Raises the Warden in its marked ring once the channel finishes, roaring
 *  and facing the nearest of `defenders` it sees, else out down the road
 *  at `roadBearing`, so its face shows as it rises. */
export function bringOutBoss(
    step: AuthoritativeStep,
    siege: Entity,
    anchor: SiegeAnchor,
    {
        defenders = [],
        roadBearing = 0,
    }: { defenders?: readonly Entity[]; roadBearing?: number } = {},
) {
    const plan = siege.get(PineBossPlanTrait);
    const pine = siege.get(PineEventTrait);
    if (!plan?.isDue || !pine) return undefined;
    if (readSecondsUntil(step, pine.bossArrivesAtSeconds) > 0)
        return SpawnCheck.Spent;
    const place = readPineFightPlaces(step.world).boss;
    const spawned = spawnPlacedSiegeCreature(
        step,
        siege,
        anchor,
        {
            kind: pineBossKind,
            health: pineBossFloor,
            scale: pineBossScale,
            blow: pineBossSlam,
            traits: [
                PineBossTrait,
                PineBossTurnTrait,
                ShadeNoticeTrait({ atSeconds: readGameSeconds(step) }),
            ],
        },
        place,
    );
    if (spawned === SpawnCheck.Clear) {
        const boss = findPineBoss(step.world);
        if (boss) faceRisenWarden(step, boss, defenders, roadBearing);
        setTrait(step, siege, PineBossPlanTrait, {
            ...plan,
            isDue: false,
            biteAtSeconds: -1,
        });
        setTrait(step, siege, PineEventTrait, {
            ...pine,
            bossArrivesAtSeconds: -1,
        });
    }
    return spawned;
}

/** Turns the risen `boss` to the nearest of `defenders` it sees, else out
 *  down the road at `roadBearing`: its first facing, before its roar's
 *  first frame. */
export function faceRisenWarden(
    step: AuthoritativeStep,
    boss: Entity,
    defenders: readonly Entity[],
    roadBearing: number,
) {
    const feet = boss.get(TransformTrait)?.position;
    if (!feet) return;
    let nearest: { x: number; z: number } | null = null;
    let nearestMetres = Infinity;
    for (const defender of defenders) {
        const at = defender.get(TransformTrait)?.position;
        if (!at) continue;
        const metres = measureLength(at.x - feet.x, at.z - feet.z);
        if (metres >= nearestMetres) continue;
        if (!hasLineOfSight(step.world, boss, defender)) continue;
        nearest = at;
        nearestMetres = metres;
    }
    const to = nearest ?? {
        x: feet.x + Math.cos(roadBearing),
        z: feet.z + Math.sin(roadBearing),
    };
    const rotation = readFacing(feet, to, risingFacing);
    if (rotation) teleport(step, boss, { rotation });
}

/** What `stepPineBoss` reads beside the Warden: the strike's bite as a
 *  share of the full flame, and the damage each meter needs, read as it
 *  stands, from the players counted then. */
export interface BossStepOptions {
    biteShare?: number;
    readNeed: (meter: WardenMeter.Strike | WardenMeter.Kneel) => number;
}

/** Whether `boss` winds up a strike on its tree now. */
export function isWindingUp(step: AuthoritativeStep, boss: Entity) {
    const at = boss.get(SiegeShadeTrait)?.wardBlowAtSeconds ?? -1;
    return at >= 0 && readSecondsUntil(step, at) > 0;
}

/** Steps `boss` of `siege` through the last round. In a gap it strikes
 *  nothing, and in the one between the last waves its kneel meter stands;
 *  met, it kneels. While a last wave runs it strikes its tree on its clock,
 *  and a strike meter stands through each wind-up; met, the strike stops. */
export function stepPineBoss(
    step: AuthoritativeStep,
    siege: Entity,
    boss: Entity,
    tree: SiegeAnchor,
    { biteShare = pineBossBite.share.start, readNeed }: BossStepOptions,
) {
    const record = boss.get(PineBossTrait);
    const fight = siege.get(SiegeTrait);
    const plan = siege.get(PineBossPlanTrait);
    if (!record || !fight || !plan) return;
    //  Its brand lands, kneeling or standing, on the room's clock.
    stepWardenBrand(step, boss, plan.biteAtSeconds);
    if (record.kneelEndsAtSeconds >= 0) {
        if (readSecondsUntil(step, record.kneelEndsAtSeconds) === 0)
            raiseKneelingBoss(step, siege, boss);
        return;
    }
    if (fight.stage === SiegeStage.Gap) {
        //  It strikes nothing, and turns and roars at the defenders toward
        //  its first strike of the next wave, an interval into it.
        if (boss.has(PineBossAtTreeTrait)) endTreeStrike(step, boss);
        const due = fight.stageEndAtSeconds + pineBossStrike.intervalSeconds;
        if (plan.biteAtSeconds !== due)
            setPlan(step, siege, { biteAtSeconds: due });
        stepWardenTurn(step, boss);
        const meter = isKneelGap(fight) ? WardenMeter.Kneel : WardenMeter.None;
        if (keepMeter(step, siege, boss, meter, readNeed) === "met")
            kneelPineBoss(step, siege, boss);
        return;
    }
    if (fight.stage !== SiegeStage.Wave) return;
    if (plan.biteAtSeconds < 0)
        setPlan(step, siege, {
            biteAtSeconds: readGameSecondsAfter(
                step,
                pineBossStrike.intervalSeconds,
            ),
        });
    //  The strike's meter stands until the strike lands, so one met by the
    //  shots of the wind-up's last tick still stops it.
    if (plan.meter === WardenMeter.Strike && isBossMeterMet(boss)) {
        staggerPineBoss(step, siege, boss);
        return;
    }
    //  Its turn by quarters steps here, the one place, ahead of the
    //  strike's check and of the chase that reads it.
    stepWardenTurn(step, boss);
    stepTreeStrike(step, siege, boss, tree, biteShare);
    keepMeter(
        step,
        siege,
        boss,
        isWindingUp(step, boss) ? WardenMeter.Strike : WardenMeter.None,
        readNeed,
    );
}

/** Whether `fight`'s gap is the one between the last round's two waves,
 *  the one that offers the kneel. */
const isKneelGap = (fight: { wave: number; waves: number }) =>
    fight.waves > 1 && fight.wave === fight.waves - 1;

/** Whether `boss`'s meter has been met. */
const isBossMeterMet = (boss: Entity) => {
    const health = boss.get(HealthTrait);
    return !!health && isMeterMet(health.current, health.maximum);
};

/** Writes `fields` over `siege`'s plan. */
function setPlan(
    step: AuthoritativeStep,
    siege: Entity,
    fields: Partial<{
        biteAtSeconds: number;
        emberCarry: number;
        meter: WardenMeter;
    }>,
) {
    const plan = siege.get(PineBossPlanTrait);
    if (plan) setTrait(step, siege, PineBossPlanTrait, { ...plan, ...fields });
}

/** Stands `meter` on `boss`: its health the meter's need over the floor,
 *  or the floor alone for none, as the meter changes. Answers "met" where
 *  the meter that stands has been met. */
function keepMeter(
    step: AuthoritativeStep,
    siege: Entity,
    boss: Entity,
    meter: WardenMeter,
    readNeed: BossStepOptions["readNeed"],
) {
    const plan = siege.get(PineBossPlanTrait);
    if (!plan) return null;
    if (plan.meter === meter)
        return meter !== WardenMeter.None && isBossMeterMet(boss)
            ? "met"
            : null;
    const full =
        meter === WardenMeter.None
            ? pineBossFloor
            : pineBossFloor + readNeed(meter);
    setTrait(step, boss, HealthTrait, { current: full, maximum: full });
    setPlan(step, siege, { meter });
    return null;
}

/** Stops the strike `boss` winds up: its blow clock ends, it staggers on
 *  the side its last hit struck, held where it stands, and its next strike
 *  comes a whole interval on. */
export function staggerPineBoss(
    step: AuthoritativeStep,
    siege: Entity,
    boss: Entity,
) {
    endTreeStrike(step, boss);
    endWardenTurn(step, boss);
    staggerHeld(step, boss, pineStaggerSeconds);
    setTrait(step, boss, HealthTrait, {
        current: pineBossFloor,
        maximum: pineBossFloor,
    });
    setPlan(step, siege, {
        meter: WardenMeter.None,
        biteAtSeconds: readGameSecondsAfter(
            step,
            pineBossStrike.intervalSeconds,
        ),
    });
    console.info("The Pine's Warden's strike was stopped.");
}

/** Ends `boss`'s kneel, as the wave it knelt through is held or its
 *  longest kneel runs out: it rises with its roar, which every page plays,
 *  and its next strike comes a whole interval on where a wave runs. */
export function raiseKneelingBoss(
    step: AuthoritativeStep,
    siege: Entity,
    boss: Entity,
) {
    const record = boss.get(PineBossTrait);
    if (!record || record.kneelEndsAtSeconds < 0) return;
    setTrait(step, boss, PineBossTrait, { ...record, kneelEndsAtSeconds: -1 });
    setPlan(step, siege, { biteAtSeconds: -1 });
    addOrSetTrait(step, boss, ShadeNoticeTrait, {
        atSeconds: readGameSeconds(step),
    });
}

const strikeFacing = new Quaternion();
const strikeForward = new Vector3(0, 0, -1);
const towardsTree = new Vector3();

/** The Warden returns to the trunk before its swing. The shared blow
 *  clock plays the wind-up and the strike before it can turn on a player. */
function stepTreeStrike(
    step: AuthoritativeStep,
    siege: Entity,
    boss: Entity,
    tree: SiegeAnchor,
    share: number,
) {
    const creature = boss.get(SiegeShadeTrait);
    const feet = boss.get(TransformTrait)?.position;
    const fight = siege.get(SiegeTrait);
    const plan = siege.get(PineBossPlanTrait);
    if (!creature || !feet || !fight || !plan) return;
    const dueAt = plan.biteAtSeconds;
    const now = readGameSeconds(step);
    //  The whole tell, over which every page plays the blow clip.
    const windUp = pineBossStrike.windUpSeconds;
    const strikesAt = creature.wardBlowAtSeconds;
    if (strikesAt >= 0) {
        if (now < strikesAt) return;
        // Advancing the due time marks the one strike for this wind-up.
        if (dueAt <= strikesAt) {
            const bite = readBossBite(fight.fullFlame, share);
            notePineTreeBlow(step, siege, bite);
            const emberFlame = readNightKnobs(step.world).embers.flame;
            const from = { x: feet.x, y: feet.y + pineBossScale, z: feet.z };
            const owed = plan.emberCarry + readStrikeEmbers(bite, emberFlame);
            const count = Math.floor(owed + 1e-9);
            if (count > 0)
                addPineStrikeEmbers(step, siege, tree, from, {
                    count,
                    reach: pineBossTree.emberReach,
                });
            setPlan(step, siege, {
                emberCarry: owed - count,
                biteAtSeconds: readGameSecondsAfter(
                    step,
                    pineBossBite.intervalSeconds,
                ),
            });
        }
        if (now >= strikesAt + pineBossTree.recoverSeconds)
            endTreeStrike(step, boss);
        return;
    }
    //  A turn by quarters finishes before the wind-up: nothing arms while
    //  it runs.
    if (isWardenTurning(step, boss)) return;
    const fromTree = measureLength(feet.x - tree.x, feet.z - tree.z);
    const isAtTrunk =
        fromTree <= pineTrunk.solidRadius + pineBossTree.strikeReach;
    const toTree = measureWardenTurn(boss, tree);
    if (
        now + readReturnLead(isAtTrunk, toTree) + windUp < dueAt ||
        boss.has(CastingTrait)
    )
        return;
    if (!boss.has(PineBossAtTreeTrait))
        addOrSetTrait(step, boss, PineBossAtTreeTrait);
    //  It turns to the trunk in place before its wind-up, rather than
    //  snapping round as the wind-up starts.
    if (
        !isAtTrunk ||
        now + windUp < dueAt ||
        toTree > pineBossBetween.facedRadians
    )
        return;
    towardsTree.set(tree.x - feet.x, 0, tree.z - feet.z).normalize();
    teleport(step, boss, {
        rotation: strikeFacing.setFromUnitVectors(strikeForward, towardsTree),
    });
    setTrait(step, boss, SiegeShadeTrait, {
        ...creature,
        wardRunAtSeconds: now,
        wardBlowAtSeconds: Math.max(dueAt, readGameSecondsAfter(step, windUp)),
    });
}

/** Clears a returning or swinging Warden at the end of its blow or
 *  when it kneels. */
function endTreeStrike(step: AuthoritativeStep, boss: Entity) {
    if (boss.has(PineBossAtTreeTrait))
        removeTrait(step, boss, PineBossAtTreeTrait);
    const creature = boss.get(SiegeShadeTrait);
    if (creature && creature.wardBlowAtSeconds >= 0)
        setTrait(step, boss, SiegeShadeTrait, {
            ...creature,
            wardBlowAtSeconds: -1,
            wardRunAtSeconds: -1,
        });
}

/** Kneels `boss` through the next wave, its kneel meter met in the gap
 *  before it: it strikes nothing and takes no hit until that wave is held,
 *  and every page plays its kneel from the trait's end less
 *  `pineKneel.seconds`. */
export function kneelPineBoss(
    step: AuthoritativeStep,
    siege: Entity,
    boss: Entity,
) {
    const record = boss.get(PineBossTrait);
    if (!record) return;
    endTreeStrike(step, boss);
    setTrait(step, boss, PineBossTrait, {
        kneelEndsAtSeconds: readGameSecondsAfter(step, pineKneel.seconds),
        kneels: record.kneels + 1,
    });
    //  The kneel takes over from any flinch or turn still playing, on the
    //  room's zones as on every page.
    endHit(step, boss);
    endWardenTurn(step, boss);
    endWardenBrand(step, boss);
    setTrait(step, boss, HealthTrait, {
        current: pineBossFloor,
        maximum: pineBossFloor,
    });
    setPlan(step, siege, { biteAtSeconds: -1, meter: WardenMeter.None });
    console.info("The Pine's Warden kneels through the next wave.");
}

/** Fells the Warden as the last wave is held: at no health, so the engine
 *  reaps it and every page plays its death. */
export function fellPineBoss(step: AuthoritativeStep) {
    const boss = findPineBoss(step.world);
    if (boss) setTrait(step, boss, HealthTrait, { current: 0 });
}

/** `amount` of a hit on `target` whose zone is `zone`, held to what the
 *  Warden's meter takes where `target` is the Pine's Warden: none while it
 *  kneels or no meter stands, only a head hit through a strike's wind-up,
 *  and never past the floor, so fire never kills it. Every other target's
 *  hit as it is. */
export function holdBossHit(
    target: Entity,
    amount: number,
    zone: string | null = null,
) {
    const record = target.get(PineBossTrait);
    if (!record) return amount;
    const health = target.get(HealthTrait);
    if (!health) return amount;
    const stage = target.get(SiegeShadeTrait)?.siege?.get(SiegeTrait)?.stage;
    return Math.min(
        amount,
        readBossHitCap(health.current, {
            isKneeling: record.kneelEndsAtSeconds >= 0,
            isHeadOnly: stage !== SiegeStage.Gap,
            isHead: isWeakSpotZone(pineBossKind, zone),
        }),
    );
}
