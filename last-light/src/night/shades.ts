import {
    addTrait,
    CharacterCapsuleTrait,
    ChaseMode,
    ChaseTrait,
    createQuery,
    defineEvent,
    EventReplication,
    defineSurfaceType,
    defineTrait,
    DownedTrait,
    measureLength,
    ModelTrait,
    PrefabTrait,
    Reach,
    readEach,
    readField,
    readGameSeconds,
    readSecondsUntil,
    setTrait,
    SurfaceTrait,
    TargetableTrait,
    TransformTrait,
    type AuthoritativeStep,
    type CharacterCapsule,
    type Entity,
    type EntityAuthority,
    type World,
} from "@spawnite/engine/core";
import { characters } from "@spawnite/engine/characters";
import {
    ashenSpeeds,
    blowSeconds,
    brandFlight,
    guardianSlam,
    commonPlaces,
    commonPlant,
    readCommonBeat,
    readTierHealth,
    type BlowSeconds,
    type PerAshenKind,
} from "./table";
import { keeperCapsule } from "../movement/keeperBody";
import {
    ashenModelName,
    ashenPrefabName,
    runnerModelName,
    runnerPrefabName,
    throwerModelName,
    throwerPrefabName,
} from "../weapons/ashenNames";
import {
    guardianScale,
    throwerScale,
    wardenBodyRadius,
    wardenScale,
} from "../creatures/kindScales";
import { CastingTrait, hasLineOfSight } from "@spawnite/engine/abilities";
import {
    biteRange,
    clawRange,
    createClawTraits,
    guardianSlamBlow,
    heavyClaw,
    readCommonBite,
    ShadeStrikeTrait,
    ClawAttempt,
    strikeSlack,
    tryClaw,
    throwerBrand,
    type ShadeBlow,
} from "./claw";
import { readNightKnobs } from "./knobs";

//  The shades: the dark's copies, each drawn by its kind's herd in the
//  body `shadeCapsules` cuts to its look.

/** What a shade does. */
export enum ShadeKind {
    /** Gathers at a lantern's edge, past its light, and never crosses
     *  uncalled. */
    Watcher = "watcher",
    /** Comes for a lantern whose bell was rung, in its waves. */
    Shade = "shade",
    /** Stands at the rim and drains a lantern's light. */
    Caster = "caster",
    /** Four metres tall: pushes what stands in its way. */
    Breaker = "breaker",
    /** A watch fort's boss: the heavy's body and rules at a boss's scale,
     *  its blow a slam round it (`src/landmarks/guardian.ts`). */
    Guardian = "guardian",
    /** The Pine's boss and the Heart's guardian: the guardian's rules on a
     *  body of its own, the antlered hollow trunk, at the warden's scale
     *  (`scripts/creatures/ashen.py --kind warden`). */
    Warden = "warden",
}

/** Ember a kill counts toward the economy bench's reference pot, by shade
 *  kind, as `potEmber` in `src/night/table.ts` copies it. A wild coal pays
 *  by ring from `src/lantern/ladder.ts`. */
export const shadeEmber: Readonly<
    Record<Exclude<ShadeKind, ShadeKind.Watcher>, number>
> = {
    [ShadeKind.Shade]: 1,
    [ShadeKind.Caster]: 3,
    [ShadeKind.Breaker]: 5,
    //  A heavy's; a guardian's clear pays through its own rule.
    [ShadeKind.Guardian]: 5,
    [ShadeKind.Warden]: 5,
};

/** The final design's word for each built kind, which the night's table
 *  keys its numbers by: a shade is a common, a caster a thrower and a
 *  breaker a heavy. */
export const ashenKinds: Readonly<
    Record<Exclude<ShadeKind, ShadeKind.Watcher>, keyof PerAshenKind>
> = {
    [ShadeKind.Shade]: "common",
    [ShadeKind.Caster]: "thrower",
    [ShadeKind.Breaker]: "heavy",
    //  The heavy's rules at a boss's scale, its blow the slam.
    [ShadeKind.Guardian]: "heavy",
    [ShadeKind.Warden]: "heavy",
};

/** Whether a creature of `kind` has the heavy's body and rules: the heavy
 *  itself and a guardian, which is the heavy at a boss's scale. Every rule
 *  that reads the heavy reads this, so a guardian never drifts from it. */
export const isHeavyBodied = (
    kind: ShadeKind,
): kind is ShadeKind.Breaker | GuardianKind =>
    kind === ShadeKind.Breaker || isGuardianKind(kind);

/** The kinds a guardian's rules stand: a watch fort's guardian and the
 *  warden, the Pine's boss and the Heart's guardian. */
export type GuardianKind = ShadeKind.Guardian | ShadeKind.Warden;

/** Whether a creature of `kind` stands a guardian's rules, whatever body
 *  it wears. Every rule that reads a guardian reads this, so the warden
 *  never drifts from it. */
export const isGuardianKind = (kind: ShadeKind): kind is GuardianKind =>
    kind === ShadeKind.Guardian || kind === ShadeKind.Warden;

/** A common coming into the forest. A join or a return to view brings
 *  the creature's traits alone, so neither repeats the sound. */
export const CommonArrivalEvent = defineEvent(
    "nightCommonArrival",
    () => ({ x: 0, y: 0, z: 0 }),
    { replication: EventReplication.Cosmetic },
);

/** One shade: its kind and the lantern it came for or gathers at. */
export const ShadeTrait = defineTrait(
    "nightShade",
    {
        kind: ShadeKind.Watcher,
        lantern: null as Entity | null,
    },
    { entities: ["lantern"] },
);

/** A creature of a siege: the siege it came for. */
export const SiegeShadeTrait = defineTrait(
    "nightSiegeShade",
    {
        siege: null as Entity | null,
        /** Whether its death is in its siege's kills. */
        isCounted: false,
        /** Its siege's sealed roster, which a page holds where it holds
         *  no siege. */
        sealedRoster: null as Entity | null,
        /** The lane, from 0, it came down, so a dump shows each kind's
         *  spread over the lanes. */
        lane: 0,
        /** Game seconds a heavy's next blow on the ward lands at, on a
         *  ward night; -1 while it strikes no ward. Every page plays the
         *  blow's wind-up from it (`readWardBlowSeconds`). */
        wardBlowAtSeconds: -1,
        /** Game seconds its run of blows at the ward or the lantern began,
         *  -1 outside one: every page plays a strike on into the next
         *  wind-up only after a blow in the same run. */
        wardRunAtSeconds: -1,
        /** Whether it is a runner, which goes for the lantern alone and
         *  bursts there; every page reads it to draw its glow. */
        isRunner: false,
        /** Whether it is a flame-biter, a common that goes for the lantern
         *  and bites it. Its skin, coat and fire are green. */
        isFlameBiter: false,
        /** Game seconds a planted runner bursts at; -1 while it runs. */
        burstAtSeconds: -1,
    },
    { entities: ["siege", "sealedRoster"] },
);

/** A common sent to bite the lantern, at home or at the Pine. */
export const isFlameBiter = (entity: Entity) =>
    readField(entity, SiegeShadeTrait, "isFlameBiter") === true;

/** On every watcher from its spawn, which never turns one into another
 *  kind, so the watchers' passes visit them alone. The room's own. */
export const WatcherTrait = defineTrait("nightWatcher", undefined, {
    reach: Reach.Authority,
});

/** A Deep shade's spawn band, which sets its run speed in the dark
 *  wherever it chases, and whether it spawned in the PvP zone, which its
 *  coal's yield keys to wherever it dies. The room's own. */
export const ShadeBandTrait = defineTrait(
    "nightShadeBand",
    { band: 1, isZoneSpawn: false },
    { reach: Reach.Authority },
);

/** Game seconds a Deep shade last turned to hunt a player at, -1 for
 *  never: every page that holds it plays its notice once from it, and a
 *  page that first sees it after the notice ran plays none. Only a hunt's
 *  start sets it, so the walk home sets nothing. */
export const ShadeNoticeTrait = defineTrait("nightShadeNotice", {
    atSeconds: -1,
});

/** On a player's character from its spawn: its tell clock, which hands
 *  out the turns to bite that player, whoever hunts it. A common holds a
 *  turn from its pick through its run in, its tell and its release, and
 *  `slots` commons hold one at once, picked `staggerSeconds` apart and
 *  each telling no sooner than that after the last tell began
 *  (`BeatKnobs`). With one slot, a tell starts no sooner than its ring's
 *  spacing after the last began, and never before that one ended, the
 *  design's spacing, "Creatures in the Deep". The room's own. */
export const TellClockTrait = defineTrait(
    "nightTellClock",
    {
        /** Game seconds the last tell began at, -1 before any. */
        startAtSeconds: -1,
        /** Game seconds the last tell ends or ended at, -1 before any. */
        endAtSeconds: -1,
        /** Game seconds the last turn was handed out at, -1 before any. */
        pickAtSeconds: -1,
        /** Seconds from the last tell's start to the next's with one slot,
         *  its ring's. */
        spacingSeconds: 0,
        /** The slots and the stagger the last turn's ring gave. */
        slots: 1,
        staggerSeconds: 0,
        /** The commons holding each slot's turn, null where none, the game
         *  seconds each took it at, and each one's tell's start, -1 while
         *  it runs in. */
        turn: null as Entity | null,
        turn2: null as Entity | null,
        turn3: null as Entity | null,
        turnAtSeconds: -1,
        turn2AtSeconds: -1,
        turn3AtSeconds: -1,
        tellAtSeconds: -1,
        tell2AtSeconds: -1,
        tell3AtSeconds: -1,
    },
    {
        reach: Reach.Authority,
        entities: ["turn", "turn2", "turn3"],
    },
);

/** A tell clock as a step reads it. */
export interface TellClock {
    readonly startAtSeconds: number;
    readonly endAtSeconds: number;
    readonly pickAtSeconds: number;
    readonly spacingSeconds: number;
    readonly slots: number;
    readonly staggerSeconds: number;
    readonly turn: Entity | null;
    readonly turn2: Entity | null;
    readonly turn3: Entity | null;
    readonly turnAtSeconds: number;
    readonly turn2AtSeconds: number;
    readonly turn3AtSeconds: number;
    readonly tellAtSeconds: number;
    readonly tell2AtSeconds: number;
    readonly tell3AtSeconds: number;
}

/** The slots' fields, first to third. */
export const turnSlots = [
    { turn: "turn", at: "turnAtSeconds", tell: "tellAtSeconds" },
    { turn: "turn2", at: "turn2AtSeconds", tell: "tell2AtSeconds" },
    { turn: "turn3", at: "turn3AtSeconds", tell: "tell3AtSeconds" },
] as const;

/** The slot whose turn `common` holds on `clock`, undefined for none. */
export const readTurnSlot = (clock: TellClock, common: Entity) =>
    turnSlots.find(({ turn }) => clock[turn] === common);

/** Whether `common` holds a turn on `clock`. */
export const holdsTurn = (clock: TellClock, common: Entity) =>
    clock.turn === common || clock.turn2 === common || clock.turn3 === common;

/** `holdsTurn` on `quarry`'s tell clock, read field by field, false where
 *  it holds none: a hunter asks it each step. */
export const holdsTurnOn = (quarry: Entity, common: Entity) =>
    readField(quarry, TellClockTrait, "turn") === common ||
    readField(quarry, TellClockTrait, "turn2") === common ||
    readField(quarry, TellClockTrait, "turn3") === common;

/** Game seconds the next tell on `clock` may start at. */
export const readTellOpenAtSeconds = (clock: TellClock) =>
    clock.slots <= 1
        ? Math.max(
              clock.startAtSeconds + clock.spacingSeconds,
              clock.endAtSeconds,
          )
        : clock.startAtSeconds + clock.staggerSeconds;

/** Game seconds the next turn on `clock` may be handed out at, `lead`
 *  seconds before a lone slot's tell may start, else the stagger after
 *  the last turn. */
export const readTurnOpenAtSeconds = (clock: TellClock, lead: number) =>
    clock.slots <= 1
        ? readTellOpenAtSeconds(clock) - lead
        : clock.pickAtSeconds + clock.staggerSeconds;

/** Whether `common` stands `sideRadians` or more round `quarry` from
 *  each other common holding a turn on `clock`, `except` left out, so the
 *  commons on one player come in from different sides. With
 *  `isTellingOnly`, only the turns whose tell has started count. */
export function isOnOpenSide(
    common: Entity,
    quarry: Entity,
    clock: TellClock,
    sideRadians: number,
    { except = null as Entity | null, isTellingOnly = false } = {},
) {
    if (sideRadians <= 0) return true;
    const at = quarry.get(TransformTrait)?.position;
    const from = common.get(TransformTrait)?.position;
    if (!at || !from) return true;
    const bearing = Math.atan2(from.z - at.z, from.x - at.x);
    for (const { turn: field, tell } of turnSlots) {
        const holder = clock[field];
        if (!holder || holder === common || holder === except) continue;
        if (isTellingOnly && clock[tell] < 0) continue;
        const there = holder.get(TransformTrait)?.position;
        if (!there) continue;
        const turn = Math.atan2(there.z - at.z, there.x - at.x) - bearing;
        if (Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))) < sideRadians)
            return false;
    }
    return true;
}

/** Gives `character` its tell clock as it spawns. */
export function addTellClock(writer: EntityAuthority, character: Entity) {
    if (!character.has(TellClockTrait))
        addTrait(writer, character, TellClockTrait);
}

/** A common's ring, the night's tier or the Deep's band it spawned in,
 *  which sets its tell, its rest and its spacing. Every page reads it for
 *  the tell its clip stretches over. */
export const CommonRingTrait = defineTrait("nightCommonRing", { ring: 1 });

/** On a Deep shade through its notice's hold, so the hold's pass visits
 *  those shades alone, and the beat picks none of them next. The room's
 *  own. */
export const DeepNoticeHoldTrait = defineTrait("deepNoticeHold", undefined, {
    reach: Reach.Authority,
});

/** On a common the clock made the next to plant: game seconds its feint
 *  began, -1 for none. Every page draws the feint from it, once, as it
 *  draws a notice. */
export const CommonFeintTrait = defineTrait("nightCommonFeint", {
    atSeconds: -1,
});

/** Whether `common`'s feint runs now, which holds its tell off. */
export function isFeinting(step: AuthoritativeStep, common: Entity) {
    const at = common.get(CommonFeintTrait)?.atSeconds ?? -1;
    return (
        at >= 0 && readSecondsUntil(step, at + commonPlaces.feintSeconds) > 0
    );
}

/** Furthest ground distance from its quarry that a common can start its tell. */
export const commonTellReach = commonPlant.plantAt + 0.2;

const clocks = createQuery(TellClockTrait);

/** Frees each turn whose common is gone, or whose tell is over, by its
 *  release, a cancel or its death, at this step's time where it ended
 *  early: run before any blow. */
export function settleTellClocks(step: AuthoritativeStep) {
    readEach(step.world, clocks, ([clock], character) => {
        for (const slot of turnSlots) {
            const common = clock[slot.turn];
            //  A slot whose common was destroyed keeps its times, which
            //  would hold the last tell's end open.
            if (!common) {
                if (clock[slot.at] >= 0 || clock[slot.tell] >= 0)
                    freeTurn(step, character, slot);
                continue;
            }
            const isAlive = common.isAlive();
            const isTelling =
                isAlive && common.get(CastingTrait)?.target === character;
            if (isAlive && (isTelling || clock[slot.tell] < 0)) continue;
            freeTurn(step, character, slot);
        }
    });
}

/** Frees `slot`'s turn on `quarry`'s clock. Where its tell had begun and
 *  no other runs, the last tell ends now. It reads the clock as it stands,
 *  as a turn freed before it on the same step changed it. */
export function freeTurn(
    step: AuthoritativeStep,
    quarry: Entity,
    { turn, at, tell }: (typeof turnSlots)[number],
) {
    const clock = quarry.get(TellClockTrait);
    if (!clock) return;
    const isLastTell =
        clock[tell] >= 0 &&
        turnSlots.every(
            (other) => other.tell === tell || clock[other.tell] < 0,
        );
    setTrait(step, quarry, TellClockTrait, {
        [turn]: null,
        [at]: -1,
        [tell]: -1,
        ...(isLastTell
            ? {
                  endAtSeconds: Math.min(
                      clock.endAtSeconds,
                      readGameSeconds(step),
                  ),
              }
            : {}),
    });
}

/** What `strikeAt` reads of a tick. */
export interface StrikeOptions {
    /** What it strikes, or null. */
    target: Entity | null;
    /** Whether something of the game's holds its blow, such as a flinch. */
    isHeld?: boolean;
}

/** Steps `shade`'s blow at `target` a tick, from a system before the
 *  engine's cast: the wind-up the engine's melee cast runs, from which the
 *  blow lands on what still stands within its reach. Answers whether a
 *  wind-up started this tick.
 *
 *  A common on a target with a tell clock, a player's character, starts
 *  its tell only as the clock's next, once the clock opens, and from
 *  within its plant. A new target, a hold or no target cancels the
 *  wind-up. */
export function strikeAt(
    step: AuthoritativeStep,
    shade: Entity,
    options: StrikeOptions,
) {
    return tryStrikeAt(step, shade, options) === ClawAttempt.Started;
}

/** Steps the blow and keeps a refusal for a hunt's progress check. */
export function tryStrikeAt(
    step: AuthoritativeStep,
    shade: Entity,
    { target, isHeld = false }: StrikeOptions,
) {
    //  Only a common's blow waits on its player's clock, so no other kind
    //  reads the clock's whole record.
    const isCommon = readField(shade, ShadeTrait, "kind") === ShadeKind.Shade;
    const clock = isCommon ? target?.get(TellClockTrait) : undefined;
    const isClocked = !!target && !!clock;
    const mayStrike =
        !isHeld && (!isClocked || mayTell(step, shade, target, clock));
    const strike = tryClaw(step, shade, { target, mayStrike });
    if (strike === ClawAttempt.Started && isClocked)
        noteTell(step, shade, target);
    return strike;
}

/** Whether `common` may tell on `target` by its clock: its own tell runs
 *  on, and a new one starts on a turn it holds, once the clock opens and
 *  its feint ends, from within the common's plant; none on a knocked-out
 *  player. */
function mayTell(
    step: AuthoritativeStep,
    common: Entity,
    target: Entity,
    clock: TellClock,
) {
    //  A knocked-out player is no target, so a tell on one ends.
    if (target.has(DownedTrait)) return false;
    const slot = readTurnSlot(clock, common);
    if (!slot) return false;
    if (common.has(CastingTrait)) return true;
    if (clock[slot.tell] >= 0) return false;
    if (readSecondsUntil(step, readTellOpenAtSeconds(clock)) > 0) return false;
    if (isFeinting(step, common)) return false;
    //  The side as the tell starts, so a player who turned since the pick
    //  still meets two bites from two sides.
    if (
        clock.slots > 1 &&
        !isOnOpenSide(
            common,
            target,
            clock,
            readNightKnobs(step.world).beat.sideRadians,
            {
                isTellingOnly: true,
            },
        )
    )
        return false;
    const from = common.get(TransformTrait)?.position;
    const to = target.get(TransformTrait)?.position;
    return (
        !!from &&
        !!to &&
        measureLength(to.x - from.x, to.z - from.z) <= commonTellReach
    );
}

/** Writes the tell `common` started on `target` into its turn's slot. */
function noteTell(step: AuthoritativeStep, common: Entity, target: Entity) {
    const clock = target.get(TellClockTrait);
    const slot = clock && readTurnSlot(clock, common);
    if (!clock || !slot) return;
    const now = readGameSeconds(step);
    const ring = readField(common, CommonRingTrait, "ring") ?? 1;
    setTrait(step, target, TellClockTrait, {
        startAtSeconds: now,
        endAtSeconds: Math.max(
            clock.endAtSeconds,
            readField(common, CastingTrait, "releaseAtSeconds") ??
                now + readCommonBeat(ring).tellSeconds,
        ),
        spacingSeconds: readCommonBeat(ring).spacingSeconds,
        [slot.tell]: now,
    });
}

/** A creature's health at `band`, by its built kind, from the night's
 *  table: a home night's tier N and the Deep's band N field the same. */
function readBandHealth(band: number) {
    const { common, thrower, heavy } = readTierHealth(band);
    //  A guardian's own health is its site's, which its rule sets.
    return {
        shade: common,
        caster: thrower,
        breaker: heavy,
        guardian: heavy,
        warden: heavy,
    } as const;
}

/** A creature's health at each band, by its built kind (N9-01, N9-08,
 *  N9-11), as `readBandHealth` reads it. */
export const bandHealth = {
    1: readBandHealth(1),
    2: readBandHealth(2),
    3: readBandHealth(3),
    4: readBandHealth(4),
} as const;

/** The blow a creature of each striking kind holds: a common's bite, a
 *  thrower's brand and a heavy's claw. */
const kindBlows = {
    [ShadeKind.Caster]: throwerBrand,
    [ShadeKind.Breaker]: heavyClaw,
    [ShadeKind.Guardian]: guardianSlamBlow,
    [ShadeKind.Warden]: guardianSlamBlow,
} as const;

/** The wind-up and rest of a creature of `kind`'s blow, which every page
 *  reads, as it holds the kind and not the blow; a common's for a
 *  watcher, which strikes nothing. */
export const readKindBlowSeconds = (kind: ShadeKind) =>
    blowSeconds[kind === ShadeKind.Watcher ? "common" : ashenKinds[kind]];

/** The wind-up and rest of `shade`'s blow, the same on the room and on
 *  every page: a common's from its ring, any other kind's from the
 *  table. */
export function readCreatureBlowSeconds(shade: Entity): BlowSeconds {
    const ring = shade.get(CommonRingTrait)?.ring;
    if (ring === undefined)
        return readKindBlowSeconds(
            shade.get(ShadeTrait)?.kind ?? ShadeKind.Shade,
        );
    const { tellSeconds: windUp, restSeconds: rest } = readCommonBeat(ring);
    return { windUp, rest };
}

/** Metres a second a creature of `kind` moves (N9-07, N9-11). */
export const readKindSpeed = (kind: ShadeKind) =>
    ashenSpeeds[kind === ShadeKind.Watcher ? "common" : ashenKinds[kind]];

/** A wall a home builds, where a night's route stops short. Counts as a
 *  building only on a placed piece (`PieceTrait`). */
export const HomeWallTrait = defineTrait("nightHomeWall");

/** Metres past a lantern's light a watcher stops. */
export const watcherGap = 3.5;

/** Metres the cloaked stand-in stands to its hood's peak, as
 *  `NightViews.tsx` draws it: a watcher's look. */
export const cloakHeight = 1.85;
/** Metres the heavy's capsule stands. */
export const heavyHeight = 2.6;
/** Metres the cloak stands out from its axis at the shoulders, its
 *  outline's 0.3 across its 1.3 breadth. */
const cloakRadius = 0.4;

/** The body a shot meets on a creature, the body it walks
 *  in, and the share of a player's walk it gives way to. */
export type ShadeBody = Pick<
    CharacterCapsule,
    "radius" | "height" | "pushSpeedShare"
>;

/** Each kind's body, cut to its look and the same at every quality level.
 *  The common's radius is the navmesh's 0.35 m walker, so the bulk of a
 *  siege walks the mesh as the default walker does. The parts of a look
 *  past an upright capsule are zones in `src/weapons/cores.ts`.
 *
 *  `pushSpeedShare` is how much of a player's walk a kind gives way to, so
 *  a crowd in reach never pins a player: the common by its weight, the
 *  cloaks less, the heavy barely. Provisional feel values (estimate) for
 *  the play check. */
export const shadeCapsules: Readonly<Record<ShadeKind, ShadeBody>> = {
    [ShadeKind.Shade]: {
        radius: 0.35,
        //  The Ashen stands a keeper's 1.75 m, to the crown of its head.
        height: 1.75,
        pushSpeedShare: 0.5,
    },
    [ShadeKind.Watcher]: {
        radius: cloakRadius,
        height: cloakHeight,
        pushSpeedShare: 0.3,
    },
    //  The thrower on the common's rig stands the common's 1.75 m at its
    //  draw scale, its rest pose's top, which its stooped head never
    //  reaches but its arm held overhead with the brand does, at 2.0 to
    //  2.2 m; its radius, the common's 0.35 m at that scale, is the
    //  cloak's 0.4.
    [ShadeKind.Caster]: {
        radius: cloakRadius,
        height: 1.75 * throwerScale,
        pushSpeedShare: 0.3,
    },
    //  The heavy's capsule: 1.12 m round, which comes
    //  through the night-rim stage's trunks where 1.28 m stuck. It holds the
    //  upright heavy, about 1.8 m across its spread arms and 0.8 m deep as
    //  drawn, with about 0.2 m to spare beside its arms and up to 0.7 m in
    //  front and behind. Its radius also sets the heavy's reach. It gives
    //  way to a tenth of a player's walk, so a player walks round it, and
    //  one it shuts in a doorway still edges past it at half a metre a
    //  second.
    //  ponytail: a holding value, struck as the heavy's whole body; the hit
    //  zones that follow a bone would fit the body and lift it.
    [ShadeKind.Breaker]: {
        radius: 1.12,
        height: heavyHeight,
        pushSpeedShare: 0.1,
    },
    //  The heavy's at the guardian's scale; it gives way to nothing.
    [ShadeKind.Guardian]: {
        radius: 1.12 * guardianScale,
        height: heavyHeight * guardianScale,
        pushSpeedShare: 0,
    },
    //  The heavy's at the warden's scale, about 4.9 m across and 5.7 m
    //  tall; it gives way to nothing.
    [ShadeKind.Warden]: {
        radius: wardenBodyRadius,
        height: heavyHeight * wardenScale,
        pushSpeedShare: 0,
    },
};

/** What each kind's body and its core are made of, as a shot's impact
 *  plays them: the kind's own ember burst, not the flesh the engine gives
 *  a character. Every kind has its own, since a burst grows with the body
 *  it strikes, a heavy's larger than a common's (`effects/shadeBursts.ts`).
 *  The watcher has no head zone, so it has no core. */
export const shadeSurfaces = {
    [ShadeKind.Shade]: {
        body: defineSurfaceType("shade-body"),
        core: defineSurfaceType("shade-core"),
    },
    [ShadeKind.Watcher]: {
        body: defineSurfaceType("watcher-body"),
        core: null,
    },
    [ShadeKind.Caster]: {
        body: defineSurfaceType("caster-body"),
        core: defineSurfaceType("caster-core"),
    },
    [ShadeKind.Breaker]: {
        body: defineSurfaceType("breaker-body"),
        core: defineSurfaceType("breaker-core"),
    },
    //  Its own, so its larger bursts never play on a heavy.
    [ShadeKind.Guardian]: {
        body: defineSurfaceType("guardian-body"),
        core: defineSurfaceType("guardian-core"),
    },
    [ShadeKind.Warden]: {
        body: defineSurfaceType("warden-body"),
        core: defineSurfaceType("warden-core"),
    },
} as const;

/** What every kind's body meets: every layer but the other characters',
 *  so a player's body and a creature's block each other and the player's
 *  walk pushes it aside at its kind's `pushSpeedShare`. A chaser's default
 *  leaves the players out, and they would walk through it. */
const shadeCollisionMask = { except: [characters.collisionLayers.npcs] };

/** What `createShadeTraits` gives a creature beyond its kind's. */
export interface ShadeOptions {
    /** Whether a common wears the runner's model and prefab. */
    isRunner?: boolean;
    /** Its blow, its kind's where left out, as the Pine's boss strikes
     *  with its own. */
    blow?: ShadeBlow;
}

/** A shade's own traits: its kind, the lantern it came for or gathers at,
 *  the body its kind is cut to and what that body is made of and, for
 *  every kind but the watcher, which strikes nothing, its blow, its
 *  kind's or `blow`, with the lever on it at `tier`, so no spawn makes one
 *  without them. A common Ashen and a thrower also wear their model, which
 *  the room poses their hit zones from, and their prefab, whose view is the
 *  herd's anchor; a spawn stands them at `readShadeScale`. A common that
 *  `isRunner` wears the runner's model and prefab in place of the
 *  common's. */
export function createShadeTraits(
    kind: ShadeKind,
    lantern: Entity | null,
    tier = 1,
    { isRunner = false, blow }: ShadeOptions = {},
) {
    return [
        ShadeTrait({ kind, lantern }),
        CharacterCapsuleTrait({
            ...shadeCapsules[kind],
            collisionMask: shadeCollisionMask,
        }),
        SurfaceTrait({ surface: shadeSurfaces[kind].body }),
        ...(kind === ShadeKind.Watcher
            ? []
            : blow
              ? createClawTraits(blow, tier)
              : kind === ShadeKind.Shade
                ? [
                      ...createClawTraits(readCommonBite(tier), tier),
                      CommonRingTrait({ ring: tier }),
                  ]
                : createClawTraits(kindBlows[kind], tier)),
        ...readWornTraits(kind, isRunner),
    ];
}

/** The model a creature of `kind` wears and the prefab whose view is its
 *  herd's anchor, where the room poses its zones from its records: the
 *  common Ashen's, the runner's and the thrower's on the common's rig.
 *  None for a kind judged on its fixed shapes. */
function readWornTraits(kind: ShadeKind, isRunner: boolean) {
    if (kind === ShadeKind.Shade && isRunner)
        return [
            ModelTrait({ name: runnerModelName }),
            PrefabTrait({ name: runnerPrefabName }),
        ];
    if (kind === ShadeKind.Shade)
        return [
            ModelTrait({ name: ashenModelName }),
            PrefabTrait({ name: ashenPrefabName }),
        ];
    if (kind === ShadeKind.Caster)
        return [
            ModelTrait({ name: throwerModelName }),
            PrefabTrait({ name: throwerPrefabName }),
        ];
    return [];
}

/** The scale a creature of `kind` spawns at, on its `TransformTrait`, so
 *  the zones that follow its bones stand where its herd draws it: the
 *  thrower's on the common's rig, and 1 for every other kind, whose draw
 *  scale its herd's file and its zones carry. Every spawn passes it. */
export const readShadeScale = (kind: ShadeKind) =>
    kind === ShadeKind.Caster ? throwerScale : 1;

/** Metres from its quarry's middle a creature of `kind` strikes within, a
 *  player's or a piece's: a common's bite or a heavy's claw from its own
 *  side, past a player's body, or a thrower's brand from its middle. */
export function measureStrikeReach(kind: ShadeKind) {
    if (kind === ShadeKind.Caster) return brandFlight.range;
    if (isGuardianKind(kind)) return guardianSlam.radius;
    const range = kind === ShadeKind.Shade ? biteRange : clawRange;
    return range + shadeCapsules[kind].radius + keeperCapsule.radius;
}

/** Metres from its quarry's middle a creature of `kind` stops its chase
 *  and stands through its tell: a common where it plants, any other kind
 *  inside its strike's reach by the slack. */
export const measureStandOff = (kind: ShadeKind) =>
    kind === ShadeKind.Shade
        ? commonPlant.plantAt
        : measureStrikeReach(kind) - strikeSlack;

/** Metres from a hunted player a thrower that cannot see the player
 *  closes to, by its route, until it can. */
const throwerClosingReach = 2;

/** Metres from `target` a thrower's chase stops at: its stand-off while
 *  it sees the target, as its brand needs sight, else closer, so it comes
 *  round what stands between and never idles out of sight. */
export function readThrowReach(world: World, thrower: Entity, target: Entity) {
    return readSightedThrowReach(hasLineOfSight(world, thrower, target));
}

/** Metres from its target a thrower's chase stops at, as `readThrowReach`
 *  measures it, where the thrower `isSeeing` the target. */
export const readSightedThrowReach = (isSeeing: boolean) =>
    isSeeing ? measureStandOff(ShadeKind.Caster) : throwerClosingReach;

/** Seconds after its brand leaves its hand a thrower stands through its
 *  throw's follow-through, the clip's recovery. */
export const throwRecoverySeconds = 0.9;

/** Whether the creature `entity` of `kind` is a thrower in its throw: its
 *  wind-up and its follow-through, which it stands through, so it never
 *  throws on the run. */
export function isThrowing(
    step: AuthoritativeStep,
    entity: Entity,
    kind: ShadeKind,
) {
    if (kind !== ShadeKind.Caster) return false;
    if (entity.has(CastingTrait)) return true;
    const end = entity.get(ShadeStrikeTrait)?.restEndAtSeconds ?? -1;
    return (
        end >= 0 &&
        readSecondsUntil(step, end) >
            blowSeconds.thrower.rest - throwRecoverySeconds
    );
}

/** A watcher's traits, gathering at `lantern`'s edge. */
export function createWatcherTraits(lantern: Entity, reach: number) {
    return [
        ...createShadeTraits(ShadeKind.Watcher, lantern),
        WatcherTrait,
        //  It follows its lantern round the trunks and stops past the
        //  light's rim.
        ChaseTrait({
            speed: ashenSpeeds.common,
            reach,
            target: lantern,
            mode: ChaseMode.Route,
            orientToMovement: true,
        }),
        //  No health: a shot lands and takes nothing, and the watcher
        //  folds back into the dark, as `night.plugin.ts` folds it.
        TargetableTrait,
    ];
}

const pacedShades = createQuery(ShadeTrait, ChaseTrait);

/** A shade's own speed where it keeps a band, such as a Deep shade's run;
 *  undefined where its kind's stands. */
export type ShadeSpeedReader = (
    entity: Entity,
    band: number,
) => number | undefined;

/** One speed a shade keeps, such as a home night's creature's; undefined
 *  where its kind's or its band's stands. */
export type ShadeSteadyReader = (entity: Entity) => number | undefined;

/** Sets each shade's speed: 0 through its throw, else the one `readSteady`
 *  keeps it at, else its band's by `readSpeed`, else its kind's. */
export function paceShades(
    step: AuthoritativeStep,
    readSpeed?: ShadeSpeedReader,
    readSteady?: ShadeSteadyReader,
) {
    //  A read walk, writing only the few fields that change: a step
    //  changes about 1 in 100 of them, and a writing pass copies and
    //  compares every shade's records whether or not.
    readEach(step.world, pacedShades, ([shade, chase], entity) => {
        const band = readField(entity, ShadeBandTrait, "band");
        const speed = isThrowing(step, entity, shade.kind)
            ? 0
            : (readSteady?.(entity) ??
              (band !== undefined ? readSpeed?.(entity, band) : undefined) ??
              readKindSpeed(shade.kind));
        if (chase.speed !== speed)
            setTrait(step, entity, ChaseTrait, { speed });
    });
}
