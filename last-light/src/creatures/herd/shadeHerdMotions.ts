import { readSecondsSince, type Entity } from "@spawnite/engine";
import { ShadeKind } from "../../night/shades";
import { commonStrikeSeconds, tellSeconds } from "../../night/claw";
import {
    AshenClip,
    creatureFiles,
    HeavyClip,
    ThrowerClip,
    WardenClip,
    WatcherClip,
    runnerKind,
    type BakedKind,
    type CreatureFile,
} from "../kinds";
import { pineBossBetween } from "../../pine/bossRules";
import {
    isBossKneeling,
    PineBossTrait,
    PineBossTurnTrait,
} from "../../pine/eventTrait";
import { readWardenThrow } from "../../pine/brand";
import { readHeavyGait, readStalkGait } from "./herdGaits";
import { clamp } from "./shadeHerdMath";
import type { Drawn } from "./shadeHerdDrawn";

/** What one kind does, read from what the room streams of it. */
export interface Motion {
    death: string;
    /** The clip its wind-up and blow play, the wind-up's seconds, the
     *  room's own `tellSeconds`, so the flare ends as the blow lands, and
     *  how many times its spark flares through it; or null for a kind that
     *  strikes no blow. */
    blow: { clip: string; windUpSeconds: number; flares: 1 | 2 } | null;
    /** The clip its notice plays once, beside the flash, as the room holds
     *  it on its spot turned to its quarry; null for a kind that hunts no
     *  player. */
    notice: string | null;
    hits: readonly [string, string];
    /** Whether a removal with no death unravels it all the same: a
     *  watcher the room folds back into the dark, or sends off at dawn. */
    isRemovalDeath: boolean;
    /** Its clip and rate while it neither dies, strikes nor flinches, or
     *  a clip and the seconds to hold it at. */
    pickMoving(drawn: Drawn): [string, number] | [string, 0, number];
}

/** Seconds of the watcher's head turn clip, `watcher.py`'s 28 frames at
 *  24 a second, and the radians it sweeps each way. */
const turnSeconds = 28 / 24;
export const turnRadians = (70 * Math.PI) / 180;

/** The common's clip and rate while it moves, paced on `file`'s strides:
 *  the common's own, or the runner's, which the runner's herd draws. */
const readCommonPick =
    (file: CreatureFile) =>
    (drawn: Drawn): [string, number] => {
        //  The Ashen stalks at every run, as its records play it.
        return [...readStalkGait(file, drawn.speed)];
    };

/** The thrower on the common's rig: the common's gait and its throw. A
 *  thrower wearing its model draws from its records instead; this draws
 *  one spawned before it wore it. */
const throwerMotion: Motion = {
    death: ThrowerClip.Death,
    blow: { clip: ThrowerClip.Throw, windUpSeconds: tellSeconds, flares: 1 },
    notice: ThrowerClip.Notice,
    hits: [ThrowerClip.HitLeft, ThrowerClip.HitRight],
    isRemovalDeath: false,
    pickMoving(drawn) {
        return [...readStalkGait(creatureFiles[ShadeKind.Caster], drawn.speed)];
    },
};

/** The heavy's motion on the common's rig, for the heavy or a guardian,
 *  `kind`, each at its own file's speeds: it walks or runs as the room
 *  reads its speed, and strikes its blow. */
const readHeavyMotion = (
    kind: ShadeKind.Breaker | ShadeKind.Guardian | ShadeKind.Warden,
): Motion => ({
    death: HeavyClip.Death,
    blow: { clip: HeavyClip.Blow, windUpSeconds: tellSeconds, flares: 2 },
    notice: HeavyClip.Notice,
    hits: [HeavyClip.HitLeft, HeavyClip.HitRight],
    isRemovalDeath: false,
    pickMoving(drawn) {
        return [...readHeavyGait(kind, drawn.speed)];
    },
});

/** The clip the Pine's Warden roars with on each notice: between its
 *  strikes and as it rises from a kneel. A warden elsewhere, the Heart's
 *  guardian, notices with the heavy's short notice its room holds it
 *  for. */
export const wardenRoarClip: WardenClip = WardenClip.Roar;

/** The turn clip and the seconds into it the Pine's boss `entity` stands
 *  at in its turn in place by quarters, each quarter the clip whole, as
 *  the room turns its body; null while it turns none. */
export function readWardenTurn(entity: Entity): [WardenClip, number] | null {
    const turn = entity.get(PineBossTurnTrait);
    if (!turn || turn.atSeconds < 0 || turn.quarters === 0) return null;
    const since = readSecondsSince(entity, PineBossTurnTrait, turn.atSeconds);
    const quarter = pineBossBetween.quarterSeconds;
    if (since < 0 || since >= Math.abs(turn.quarters) * quarter) return null;
    return [
        turn.quarters > 0 ? WardenClip.TurnLeft : WardenClip.TurnRight,
        since % quarter,
    ];
}

/** The warden's motion: the heavy's at its own speeds, its roar, its
 *  kneel, held while the Pine's boss kneels, and its brand's throw and its
 *  turn in place, at the room's moment in each. */
const wardenMotion: Motion = {
    ...readHeavyMotion(ShadeKind.Warden),
    pickMoving(drawn) {
        if (isBossKneeling(drawn.entity)) return [WardenClip.Kneel, 1];
        const thrown = readWardenThrow(drawn.entity);
        if (thrown) return [thrown[0], 0, thrown[1]];
        const turn = readWardenTurn(drawn.entity);
        if (turn) return [turn[0], 0, turn[1]];
        return [...readHeavyGait(ShadeKind.Warden, drawn.speed)];
    },
};

/** Each kind's motion: the thrower's and the heavy's on the common's rig,
 *  and a guardian's as the heavy it is drawn as. */
export const motions: Readonly<Record<ShadeKind, Motion>> = {
    [ShadeKind.Shade]: {
        death: AshenClip.Death,
        //  Its coil ends at the release, short of the clip's cut by the
        //  strike it plays over its lunge.
        blow: {
            clip: AshenClip.Lunge,
            windUpSeconds: tellSeconds - commonStrikeSeconds,
            flares: 1,
        },
        notice: AshenClip.Notice,
        hits: [AshenClip.HitLeft, AshenClip.HitRight],
        isRemovalDeath: false,
        pickMoving: readCommonPick(creatureFiles[ShadeKind.Shade]),
    },
    [ShadeKind.Watcher]: {
        death: WatcherClip.Fold,
        blow: null,
        notice: null,
        hits: [WatcherClip.Flinch, WatcherClip.Flinch],
        isRemovalDeath: true,
        pickMoving(drawn) {
            //  It holds the frame of its head's angle, still, while it
            //  watches; it sways only once its head is home.
            if (drawn.watched || Math.abs(drawn.lookRadians) > 0.03)
                return [
                    WatcherClip.Turn,
                    0,
                    ((clamp(drawn.lookRadians / turnRadians, -1, 1) + 1) / 2) *
                        turnSeconds,
                ];
            return [WatcherClip.Idle, 1];
        },
    },
    [ShadeKind.Caster]: throwerMotion,
    [ShadeKind.Breaker]: readHeavyMotion(ShadeKind.Breaker),
    [ShadeKind.Guardian]: readHeavyMotion(ShadeKind.Guardian),
    [ShadeKind.Warden]: wardenMotion,
};

/** The Pine's Warden's motion: the warden's, roaring on its notice. */
const pineWardenMotion: Motion = { ...wardenMotion, notice: wardenRoarClip };

/** The motion `entity` draws with in a herd that draws with `motion`. */
export const readDrawnMotion = (motion: Motion, entity: Entity) =>
    motion === wardenMotion && entity.isAlive() && entity.has(PineBossTrait)
        ? pineWardenMotion
        : motion;

/** The runner's motion: the common's, paced on the runner's own strides. */
const runnerMotion: Motion = {
    ...motions[ShadeKind.Shade],
    pickMoving: readCommonPick(creatureFiles[runnerKind]),
};

/** The motion a herd of `herdKind` draws its creatures with. */
export const readHerdMotion = (herdKind: BakedKind) =>
    herdKind === runnerKind
        ? runnerMotion
        : motions[creatureFiles[herdKind].kind];
