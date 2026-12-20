import {
    addOrSetTrait,
    addTrait,
    ChaseTrait,
    ClipSlot,
    playClip,
    TransformTrait,
    createQuery,
    DamagedEvent,
    defineEvent,
    editTrait,
    defineTrait,
    emitEvent,
    EventReplication,
    HealthTrait,
    ModelTrait,
    OneShotClipTrait,
    stopClip,
    Reach,
    readEach,
    readEvents,
    readField,
    readGameSeconds,
    readGameSecondsAfter,
    readSecondsSince,
    removeTrait,
    readSecondsUntil,
    readTickRate,
    setTrait,
    updateEach,
    type AuthoritativeStep,
    type Entity,
} from "@spawnite/engine/core";
import { cancelCast, CastingTrait } from "@spawnite/engine/abilities";
import { Vector3 } from "three";
import {
    type GuardianKind,
    isFlameBiter,
    isHeavyBodied,
    ShadeKind,
    ShadeNoticeTrait,
    ShadeTrait,
} from "../night/shades";
import { shoveCreature } from "../night/claw";
import { PineBossTrait } from "../pine/eventTrait";
import {
    hasKindTimeline,
    KindTimeline,
    readKindNoticePose,
} from "../weapons/cores";
import { AshenClip, RunnerClip, ThrowerClip } from "./kinds";
import { runnerModelName } from "../weapons/ashenNames";
import { commonPlant } from "../night/table";
import {
    flinchRestSeconds,
    flinchHeavyShare,
    flinchSeconds,
    readCommonPace,
    recoilRestSeconds,
    heavyFlinchSeconds,
    HeavyKnock,
    heavyKnocks,
    heavyStumbleSeconds,
    HitSide,
    recordedHitClipSeconds,
    isWeakSpotZone,
    readHeading,
    readHitchShare,
    readHitReaction,
    readStagger,
    weighKnock,
} from "./shadeHits";

//  A hit's reaction on the room, by the one rule `readHitReaction` gives:
//  a heavy hit checks a creature's advance a moment, as Division's
//  flinches interrupt a rush, with a rest after it so a fast gun never pins
//  it. Any hit in a common's tell cancels its bite and pushes it back, so
//  the planted common is the close answer. A head hit or a heavy one breaks
//  a thrower's throw once, and its next throw comes through. The page draws
//  the stagger on its own; this is the rule every page sees the result of.
//  A walking common slows through a body hit. A standing recoil holds it,
//  a runner or a thrower in place (`holdStruck`). The heavy
//  and a guardian flinch and keep coming: a hit slows them a moment and
//  never stands them (`hitchHeavies`).

/** Game seconds a creature's flinch ends at, and those it may flinch
 *  again at. The room's own. */
export const ShadeFlinchTrait = defineTrait(
    "nightShadeFlinch",
    { untilAtSeconds: -1, restAtSeconds: -1, slowedAtSeconds: -1 },
    { reach: Reach.Authority },
);

/** When a heavy-bodied Ashen last staggered, and the side struck: the
 *  heavy and the guardian on a hit outside their blow, and the Pine's
 *  Warden as a strike of its is stopped (`staggerHeld`). The room judges its
 *  head on the hit clip's timeline from it, a page that first draws it
 *  mid-hit plays the clip on from it, and a page that missed the hit's
 *  event skips the notice the hit cut. */
export const ShadeHitTrait = defineTrait("nightShadeHit", {
    atSeconds: -1,
    side: HitSide.Right,
});

/** Where a thrower's brace stands: armed by a broken throw, or on the
 *  wind-up after it, whose end ends the brace however it ends. */
export enum ThrowBraceStage {
    Armed = "armed",
    Winding = "winding",
}

/** A thrower's brace, while a hit broke its last throw and the next has
 *  not ended: the braced wind-up's cast request names that cast, so one
 *  that starts in its place takes no brace. The room's own. */
export const ThrowBraceTrait = defineTrait(
    "nightThrowBrace",
    { stage: ThrowBraceStage.Armed, request: 0 },
    { reach: Reach.Authority },
);

/** The room's verdict on a hit that took a thrower's health and left it
 *  standing: whether its throw went on through it, and that cast's
 *  request, 0 for none. The room breaks a throw a step after it judges
 *  the shot, so every page plays the thrower's answer, its gasp or its
 *  cry, from this and never from the cast it draws, and flares the brand
 *  of the named cast alone. Emitted on the thrower. */
export const ThrowHitEvent = defineEvent(
    "nightThrowHit",
    () => ({ isShrugged: false, request: 0 }),
    { replication: EventReplication.Cosmetic },
);

/** How a hit slows the heavy or a guardian: when its last stumble's
 *  window opened, and the game seconds its stumble's and a glance's
 *  slowing end at, as `heavyKnocks` sets them. Every page reads the slow,
 *  so a knock comes home no faster than the pace the slow takes off. */
export const HeavyHitchTrait = defineTrait("nightHeavyHitch", {
    stumbledAtSeconds: -1,
    stumbleUntilAtSeconds: -1,
    glanceUntilAtSeconds: -1,
    /** The last stumble's knock beyond the glance its hit throws on every
     *  page, from `stumbledAtSeconds`: the way away from its shooter, and
     *  its metres. Every page draws it from here, so it plays once, for
     *  the hit the room stumbled the creature on. */
    knockAwayX: 0,
    knockAwayZ: 0,
    knockMetres: 0,
});

/** Whether `kind` flinches on and keeps coming, as the heavy and a
 *  guardian do, where a recorded creature stands for its hit clip. */
export const isHitched = (kind: ShadeKind) =>
    kind === ShadeKind.Breaker || kind === ShadeKind.Guardian;

const flinching = createQuery(ShadeFlinchTrait, ChaseTrait);
const braced = createQuery(ThrowBraceTrait);
const bracesEnded: Entity[] = [];
const brokenThisStep: Entity[] = [];

/** Whether `shade` flinches this tick: its blow waits until it ends. */
export function isFlinching(step: AuthoritativeStep, shade: Entity) {
    return (
        readSecondsUntil(
            step,
            readField(shade, ShadeFlinchTrait, "untilAtSeconds") ?? -1,
        ) > 0
    );
}

/** Whether a hit broke `shade`'s last throw and the throw after it has
 *  not ended: the next wind-up goes through every hit but a kill. */
export function isBraced(shade: Entity) {
    const brace = shade.get(ThrowBraceTrait);
    if (!brace) return false;
    return (
        brace.stage === ThrowBraceStage.Armed ||
        shade.get(CastingTrait)?.request === brace.request
    );
}

/** What a hit's record tells its stagger. */
interface StaggerHit {
    source: Entity | null;
    zone: string | null;
    healthTaken: number;
}

/** How a hit on `entity` staggers it, as the page reads it: away from its
 *  shooter, against its heading. */
function readHitStagger(entity: Entity, record: StaggerHit, maximum: number) {
    const transform = entity.get(TransformTrait);
    const kind = entity.get(ShadeTrait)?.kind;
    if (!transform || kind === undefined) return undefined;
    const from = record.source?.isAlive()
        ? record.source.get(TransformTrait)?.position
        : undefined;
    return readStagger({
        feet: transform.position,
        heading: readHeading(transform.rotation),
        from: from ?? null,
        taken: record.healthTaken,
        maximum,
        isWeakSpot: isWeakSpotZone(kind, record.zone),
    });
}

/** Staggers `entity` from now for `seconds`, its hit clip's length, on the
 *  side its last hit struck: noted for its zones and every page, and held
 *  where it stands while it plays. The room calls it for what no hit does
 *  alone, such as a strike the Pine's Warden was stopped in. */
export function staggerHeld(
    step: AuthoritativeStep,
    entity: Entity,
    seconds: number,
) {
    const maximum = entity.get(HealthTrait)?.maximum ?? 0;
    const last = readEvents(step, DamagedEvent)
        .filter((hit) => hit.entity === entity && hit.record.healthTaken > 0)
        .at(-1);
    const side =
        (last && readHitStagger(entity, last.record, maximum)?.side) ??
        HitSide.Left;
    addOrSetTrait(step, entity, ShadeHitTrait, {
        atSeconds: readGameSeconds(step),
        side,
    });
    if (!entity.has(ShadeFlinchTrait)) addTrait(step, entity, ShadeFlinchTrait);
    setTrait(step, entity, ShadeFlinchTrait, {
        untilAtSeconds: readGameSecondsAfter(step, seconds),
    });
}

/** Notes a hit on a heavy `entity` and the side it struck. The note
 *  stands at `hitAtSeconds`, the tick the hit was dealt on, so each page
 *  ties it to that hit's own event. */
function noteHit(
    step: AuthoritativeStep,
    entity: Entity,
    hitAtSeconds: number,
    record: StaggerHit,
    maximum: number,
) {
    const stagger = readHitStagger(entity, record, maximum);
    if (!stagger) return;
    if (!entity.has(ShadeHitTrait)) addTrait(step, entity, ShadeHitTrait);
    setTrait(step, entity, ShadeHitTrait, {
        atSeconds: hitAtSeconds,
        side: stagger.side,
    });
    hitch(step, entity, HeavyKnock.Stumble, hitAtSeconds);
    setTrait(step, entity, HeavyHitchTrait, {
        knockAwayX: stagger.awayX,
        knockAwayZ: stagger.awayZ,
        knockMetres:
            weighKnock(stagger, HeavyKnock.Stumble).metres -
            weighKnock(stagger, HeavyKnock.Glance).metres,
    });
}

/** Slows heavy-bodied `entity` for `knock`'s hitch from now, or for
 *  `holdSeconds` where a checked hit holds it longer; a stumble's opens
 *  its window at `stumbledAtSeconds`, -1 to keep the last. */
function hitch(
    step: AuthoritativeStep,
    entity: Entity,
    knock: HeavyKnock,
    stumbledAtSeconds: number,
    holdSeconds = 0,
) {
    if (!entity.has(HeavyHitchTrait)) addTrait(step, entity, HeavyHitchTrait);
    const last = entity.get(HeavyHitchTrait)!;
    const until = readGameSecondsAfter(
        step,
        Math.max(heavyKnocks[knock].hitchSeconds, holdSeconds),
    );
    setTrait(
        step,
        entity,
        HeavyHitchTrait,
        knock === HeavyKnock.Stumble
            ? {
                  stumbledAtSeconds:
                      stumbledAtSeconds >= 0
                          ? stumbledAtSeconds
                          : last.stumbledAtSeconds,
                  stumbleUntilAtSeconds: Math.max(
                      last.stumbleUntilAtSeconds,
                      until,
                  ),
              }
            : {
                  glanceUntilAtSeconds: Math.max(
                      last.glanceUntilAtSeconds,
                      until,
                  ),
              },
    );
}

/** Ends the flinch `entity`'s last hit plays, where one does. */
export function endHit(step: AuthoritativeStep, entity: Entity) {
    const hit = entity.get(ShadeHitTrait);
    if (hit && hit.atSeconds >= 0)
        setTrait(step, entity, ShadeHitTrait, { ...hit, atSeconds: -1 });
}

/** Runners and flame-biters share the common's kind and stand on a hit. */
function isWalkingCommon(entity: Entity, kind: ShadeKind | undefined) {
    return (
        kind === ShadeKind.Shade &&
        entity.has(ChaseTrait) &&
        !isFlameBiter(entity) &&
        readField(entity, ModelTrait, "name") !== runnerModelName
    );
}

/** Answers each hit this step by `readHitReaction`: a hit that breaks a
 *  wind-up or checks an advance cancels the cast, as a stagger interrupts
 *  a blow, and holds the creature where it stands; one that pushes a
 *  common back shoves it out of its tell. The Pine's Warden answers none:
 *  its health is a meter, so a hit's share of it says nothing of how hard
 *  it struck, and only its stopped strike staggers it (`staggerHeld`).
 *  Then ends each brace whose wind-up ended, and holds every flinching
 *  creature: run after the step sets the creatures' speeds, before the
 *  engine's cast. A hit on a heavy whose zones follow a sided flinch is
 *  noted for them wherever `isBlowShown` finds its blow's clip not
 *  playing, as each page plays the flinch. The same record marks a cut
 *  notice for a page that missed the hit. */
export function flinchShades(
    step: AuthoritativeStep,
    isBlowShown: (
        step: AuthoritativeStep,
        entity: Entity,
        kind: ShadeKind.Breaker | GuardianKind,
    ) => boolean,
) {
    for (const { entity, record, tick } of readEvents(step, DamagedEvent)) {
        const kind = entity?.get(ShadeTrait)?.kind;
        const maximum = entity?.get(HealthTrait)?.maximum;
        if (!entity || kind === undefined || !maximum) continue;
        if (entity.has(PineBossTrait)) continue;
        const flinch = entity.get(ShadeFlinchTrait);
        //  A throw a hit broke earlier in the step takes no later one.
        const isWindingUp =
            entity.has(CastingTrait) && !brokenThisStep.includes(entity);
        const isWeakSpot = isWeakSpotZone(kind, record.zone);
        const isCommon = isWalkingCommon(entity, kind);
        const isHeavyHit = record.healthTaken >= maximum * flinchHeavyShare;
        if (isCommon && (entity.get(HealthTrait)?.current ?? 0) <= 0) continue;
        if (isCommon && !isWindingUp && !isWeakSpot && !isHeavyHit) {
            const last = flinch?.slowedAtSeconds ?? -1;
            if (
                record.healthTaken > 0 &&
                !isFlinching(step, entity) &&
                (last < 0 ||
                    readSecondsSince(step, last) >= recoilRestSeconds - 1e-6)
            ) {
                if (!flinch) addTrait(step, entity, ShadeFlinchTrait);
                setTrait(step, entity, ShadeFlinchTrait, {
                    slowedAtSeconds: readGameSeconds(step),
                });
            }
            continue;
        }
        const reaction = readHitReaction({
            kind,
            taken: record.healthTaken,
            maximum,
            isWeakSpot,
            isWindingUp,
            //  The rest after a stop cannot turn a later blow worth
            //  half full health into an ordinary hit.
            isResting:
                !(isCommon && isHeavyHit) &&
                readSecondsUntil(step, flinch?.restAtSeconds ?? -1) > 0,
            isBraced: isBraced(entity),
        });
        if (isHeavyBodied(kind)) {
            const noticeAt = entity.get(ShadeNoticeTrait)?.atSeconds ?? -1;
            const isNoticing =
                noticeAt >= 0 &&
                readKindNoticePose(kind, readGameSeconds(step) - noticeAt) !==
                    null;
            if (
                (isNoticing ||
                    hasKindTimeline(kind, KindTimeline.FlinchLeft)) &&
                !isBlowShown(step, entity, kind)
            ) {
                if (isStumbled(step, entity, kind, reaction.isBroken))
                    noteHit(
                        step,
                        entity,
                        readGameSeconds({ world: step.world, tick }),
                        record,
                        maximum,
                    );
                else if (isHitched(kind) && record.healthTaken > 0)
                    hitch(step, entity, HeavyKnock.Glance, -1);
            }
        }
        //  A kill's answer is its death.
        if (
            kind === ShadeKind.Caster &&
            record.healthTaken > 0 &&
            (entity.get(HealthTrait)?.current ?? 0) > 0
        ) {
            const isShrugged = isWindingUp && !reaction.isBroken;
            emitEvent(
                step,
                ThrowHitEvent,
                {
                    isShrugged,
                    request: isShrugged
                        ? (entity.get(CastingTrait)?.request ?? 0)
                        : 0,
                },
                { entity },
            );
        }
        //  Even a light head hit checks a common when its recorded
        //  recoil is still resting from an earlier body hit.
        const checksHead =
            isCommon &&
            isWeakSpot &&
            record.healthTaken > 0 &&
            !isFlinching(step, entity);
        if (!reaction.isBroken && !checksHead) continue;
        if (isWindingUp) brokenThisStep.push(entity);
        cancelCast(step, entity);
        if (reaction.isPushedBack) pushBack(step, entity, record.source);
        //  The heavy and a guardian keep coming through a checked hit:
        //  slowed for its hold, as its stumble slows them.
        if (isHitched(kind))
            hitch(step, entity, HeavyKnock.Stumble, -1, reaction.holdSeconds);
        if (!entity.has(ShadeFlinchTrait))
            addTrait(step, entity, ShadeFlinchTrait);
        setTrait(step, entity, ShadeFlinchTrait, {
            untilAtSeconds: readGameSecondsAfter(
                step,
                reaction.isBroken ? reaction.holdSeconds : flinchSeconds,
            ),
            ...(reaction.startsRest
                ? {
                      restAtSeconds: readGameSecondsAfter(
                          step,
                          flinchRestSeconds,
                      ),
                  }
                : {}),
        });
        if (reaction.isBraced) {
            if (!entity.has(ThrowBraceTrait))
                addTrait(step, entity, ThrowBraceTrait);
            setTrait(step, entity, ThrowBraceTrait, {
                stage: ThrowBraceStage.Armed,
                request: 0,
            });
        }
    }
    brokenThisStep.length = 0;
    readEach(step.world, braced, ([brace], entity) => {
        const cast = entity.get(CastingTrait);
        if (brace.stage === ThrowBraceStage.Armed && cast)
            setTrait(step, entity, ThrowBraceTrait, {
                stage: ThrowBraceStage.Winding,
                request: cast.request,
            });
        //  Its wind-up ended, whether another started in its place or not.
        else if (
            brace.stage === ThrowBraceStage.Winding &&
            cast?.request !== brace.request
        )
            bracesEnded.push(entity);
    });
    //  Out of the query's walk, which a removal would reorder.
    for (const entity of bracesEnded)
        removeTrait(step, entity, ThrowBraceTrait);
    bracesEnded.length = 0;
    updateEach(step, flinching, ([flinch, chase], entity) => {
        if (readSecondsUntil(step, flinch.untilAtSeconds) <= 0) return;
        //  A hitch that outlasts the flinch slows it instead.
        const slowUntil =
            readField(entity, HeavyHitchTrait, "stumbleUntilAtSeconds") ?? -1;
        if (slowUntil < flinch.untilAtSeconds) chase.speed = 0;
    });
    holdStruck(step);
    hitchHeavies(step);
}

/** Take the slow off the gait the beat chose, once, after all holds. */
export function slowCommons(step: AuthoritativeStep) {
    readEach(step.world, flinching, ([flinch, chase], entity) => {
        if (flinch.slowedAtSeconds < 0 || chase.speed === 0) return;
        const share = readCommonPace(
            readSecondsSince(step, flinch.slowedAtSeconds),
            step.deltaSeconds,
        );
        if (share < 1) editTrait(step, entity, ChaseTrait).speed *= share;
    });
}

/** The records give every hit a knock and may start a standing recoil.
 *  Move just that new play to the upper body when a common
 *  walks through it. A stronger hit in the same step wins. */
export function keepCommonStride(step: AuthoritativeStep) {
    for (const { entity, record } of readEvents(step, DamagedEvent)) {
        if (
            !entity?.isAlive() ||
            !isWalkingCommon(entity, readField(entity, ShadeTrait, "kind")) ||
            record.healthTaken >=
                (readField(entity, HealthTrait, "maximum") ?? 0) *
                    flinchHeavyShare ||
            isWeakSpotZone(ShadeKind.Shade, record.zone) ||
            isFlinching(step, entity)
        )
            continue;
        const play = entity.get(OneShotClipTrait);
        if (
            play &&
            play.atSeconds > readGameSeconds(step) &&
            recordedHitClips.has(play.name)
        ) {
            const { name, fadeSeconds } = play;
            stopClip(step, entity, { play: play.plays });
            playClip(step, entity, name, {
                slot: ClipSlot.UpperBody,
                fadeSeconds,
            });
        }
    }
}

const hitched = createQuery(HeavyHitchTrait, ChaseTrait);
const flinchesShown: Entity[] = [];

/** Slows each heavy and guardian a hit hitched by its knock's share of
 *  its pace, the stumble's over a glance's, and ends each stumble's note
 *  once its flinch has shown, so its zones and every page walk it on. */
function hitchHeavies(step: AuthoritativeStep) {
    updateEach(step, hitched, ([hitch, chase], entity) => {
        const hit = entity.get(ShadeHitTrait);
        if (
            hit &&
            hit.atSeconds >= 0 &&
            readSecondsSince(step, hit.atSeconds) >=
                heavyFlinchSeconds - 0.5 / readTickRate(step)
        )
            flinchesShown.push(entity);
        const share = readHitchShare(
            readSecondsUntil(step, hitch.stumbleUntilAtSeconds),
            readSecondsUntil(step, hitch.glanceUntilAtSeconds),
        );
        if (share < 1) chase.speed *= share;
    });
    //  Out of the query's walk.
    for (const entity of flinchesShown) endHit(step, entity);
    flinchesShown.length = 0;
}

/** Whether a hit stumbles heavy-bodied `entity` of `kind`, so the room
 *  notes it and every page plays its clip: never the Warden, which staggers
 *  only as a strike of its is stopped (`staggerHeld`), and the heavy and
 *  a guardian once a window, or on a hit the flinch rule checks it for,
 *  which starts the window again. The window is the creature's, so a crowd
 *  of shooters slows it as one does. */
function isStumbled(
    step: AuthoritativeStep,
    entity: Entity,
    kind: ShadeKind,
    isChecked: boolean,
) {
    if (kind === ShadeKind.Warden) return false;
    if (isChecked) return true;
    const last = readField(entity, HeavyHitchTrait, "stumbledAtSeconds") ?? -1;
    //  Less half a tick for the clock's rounding, so a gun whose cycle
    //  divides the window stumbles it on the hit that lands as it ends.
    return (
        last < 0 ||
        readSecondsSince(step, last) >=
            heavyStumbleSeconds - 0.5 / readTickRate(step)
    );
}

/** The hit clips the room's records play, by name: the same on the
 *  common, the runner and the thrower. */
const recordedHitClips: ReadonlySet<string> = new Set([
    AshenClip.HitLeft,
    AshenClip.HitRight,
    RunnerClip.HitLeft,
    RunnerClip.HitRight,
    ThrowerClip.HitLeft,
    ThrowerClip.HitRight,
]);

/** Whether the hit clip the records play on a common, a runner or a
 *  thrower plays this tick, which stands it still: its beat sways and
 *  walks none of it while one does. */
export function isRecordedHitShown(step: AuthoritativeStep, entity: Entity) {
    const play = entity.get(OneShotClipTrait);
    if (!play || !recordedHitClips.has(play.name)) return false;
    const into =
        play.start + readSecondsSince(step, play.atSeconds) * play.speed;
    return into < (play.end > 0 ? play.end : recordedHitClipSeconds);
}

const walkers = createQuery(ShadeTrait, ChaseTrait);
const struck: Entity[] = [];

/** Stands each common, runner and thrower still while its full-body hit clip
 *  plays, which recoils on still feet, so none walks on under it. */
function holdStruck(step: AuthoritativeStep) {
    readEach(step.world, walkers, ([, chase], entity) => {
        if (chase.speed !== 0 && isRecordedHitShown(step, entity))
            struck.push(entity);
    });
    for (const entity of struck) editTrait(step, entity, ChaseTrait).speed = 0;
    struck.length = 0;
}

const restFacing = new Vector3(0, 0, -1);
const away = new Vector3();

/** Pushes `common` `commonPlant.pushBack` metres away from `source`, the
 *  hit's shooter, or back from where it faces, a real move on the room. */
function pushBack(
    step: AuthoritativeStep,
    common: Entity,
    source: Entity | null,
) {
    const at = common.get(TransformTrait);
    if (!at) return;
    const from = source?.get(TransformTrait)?.position;
    if (from) away.set(at.position.x - from.x, 0, at.position.z - from.z);
    else away.copy(restFacing).applyQuaternion(at.rotation).negate();
    shoveCreature(step, common, away.x, away.z, commonPlant.pushBack);
}
