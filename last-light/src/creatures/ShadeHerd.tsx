import { useFrame } from "@react-three/fiber";
import {
    DamagedEvent,
    CaughtUpTrait,
    createDrawnHitZones,
    DiedEvent,
    findEntityWorld,
    HealthTrait,
    HitZonesTrait,
    isRelevant,
    probeHitZones,
    readDrawnHitZones,
    readField,
    readLocalPlayer,
    readRoomSeconds,
    readSecondsSince,
    readSecondsUntil,
    readTickRate,
    readWindAt,
    TransformTrait,
    useEvent,
    useInspect,
    useLoading,
    useDrawnAnimation,
    readDrawnSeconds,
    useModel,
    useParticles,
    useUnscaledFrame,
    useWorld,
    type FlinchOffset,
    type DamagedRecord,
    type Entity,
    type ParticleSpawner,
    type LoadingState,
    type World,
} from "@spawnite/engine";
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { Color, type Vector3Like, Matrix4, Quaternion, Vector3 } from "three";
import { isHeavyBodied, CommonArrivalEvent, ShadeKind } from "../night/shades";
import { isShadeBlow } from "../night/claw";
import { SiegeShadeTrait } from "../night/siege";
import { BrandLook } from "./BrandLook";
import { SpellLandedEvent } from "@spawnite/engine/abilities";
import { drawnShades, forgetDrawnShade, shadeAnchors } from "./anchors";
import {
    findHitPlace,
    HitSide,
    holdsKillForCue,
    isWeakSpotZone,
    HeavyKnock,
    readFlareStruck,
    readStagger,
    weighKnock,
    readWoundTier,
    shadeDeathSeconds,
    wardenFlareSeconds,
    woundShares,
} from "./shadeHits";
import {
    playDeathBurst,
    playHitBurst,
    playWoundDrip,
    readBurstScale,
} from "../effects/shadeBursts";
import {
    GunSound,
    playGunSound,
    playKillCue,
    readCueSeconds,
    readKillCueSeconds,
} from "../weapons/sounds";
import {
    findShadeVoiceBook,
    hushShadeVoice,
    playArrival,
    readShadeVoiceTally,
    sayShadeVoices,
    ShadeVoice,
} from "./shadeVoices";
import { readSceneSetting } from "../scenes/sceneTime";
import { useHerdSteps } from "../sound/HerdStepSounds";
import { bakeShade, type ShadeBake } from "./shadeBake";
import { ashenGlow } from "./ashenGlow";
import {
    creatureFiles,
    herdWarmSeconds,
    WardenClip,
    type BakedKind,
    type CreatureFile,
} from "./kinds";
import { measureKneelEmbers, readBossKneel } from "../pine/bossGlow";
import { pineKneel } from "../pine/bossRules";
import { isBossKneeling, PineBossTrait } from "../pine/eventTrait";
import { readWardenThrow } from "../pine/brand";
import {
    type Motion,
    wardenRoarClip,
    motions,
    readDrawnMotion,
    readHerdMotion,
} from "./herd/shadeHerdMotions";
import { mostShades, stride, createDraws } from "./herd/shadeHerdDraws";
import { listenAshenEmberKey } from "./ashenTell";
import { shadeRecords } from "./shadeMaterials";
import { KindTimeline } from "../weapons/cores";
import { countHerdWarm, forgetHerdWarm, markHerdStage } from "./herdWarm";
import {
    readLamps,
    watch,
    readFrameLights,
    readEyesReturn,
    toCamera,
} from "./herd/shadeHerdWatch";
import { brandCharge, CasterCues } from "./casterCues";
import { ShadeHitTrait, ThrowHitEvent } from "./flinch";
import { readShove } from "./herd/shadeHerdKnock";
import { RunnerTrails } from "./runnerTrail";
import { readSwell } from "./runnerSwell";
import { playSwellToneStep, readToneStep } from "./runnerSwellTone";
import {
    createDrawnBoneReader,
    findBakedBones,
    isAshenModelled,
    readAshenDraw,
    readBakedKind,
    type DrawnBody,
} from "./ashenDraw";
//  The common's prefab, whose view is this herd's anchor, defined on every
//  page that draws the herd.
import "./ashenPrefab";
import { clamp } from "./herd/shadeHerdMath";
import type { Drawn, Recorded } from "./herd/shadeHerdDrawn";
import {
    raiseVoice,
    breathSeconds,
    breathe,
    asks,
    askVoice,
} from "./herd/shadeHerdVoice";
import {
    stepBlow,
    voiceWindUp,
    voiceWardBlow,
    measureWindUp,
    measureTell,
} from "./herd/shadeHerdBlow";
import {
    noticeSeconds,
    measureNotice,
    measureFeint,
    readFeintSeconds,
    stepNotice,
    stepDrawnNotice,
} from "./herd/shadeHerdNotice";
import {
    isStumbleFollowed,
    isStumbleHeld,
    followStumble,
} from "./herd/shadeHerdStumble";
import {
    findTellTarget,
    type View,
    findEyesPassed,
} from "./herd/shadeHerdTellOver";
import {
    clipRows,
    fadingRows,
    carry,
    readSpan,
    readFrames,
} from "./herd/shadeHerdCarry";
import { readRunnerTrailFrame, readCueRead } from "./herd/shadeHerdCues";

export type { Drawn } from "./herd/shadeHerdDrawn";
export {
    wardenRoarClip,
    readWardenTurn,
    readHerdMotion,
} from "./herd/shadeHerdMotions";
export { measureEyesReturn } from "./herd/shadeHerdWatch";
export type { EyesReturnOptions } from "./herd/shadeHerdWatch";
export {
    isWardBlowLanding,
    measureWindUp,
    measureTell,
} from "./herd/shadeHerdBlow";
export type { WardBlowFrame } from "./herd/shadeHerdBlow";
export {
    noticeSeconds,
    measureNotice,
    measureFeint,
    readFeintSeconds,
} from "./herd/shadeHerdNotice";
export { tellOverReach } from "./herd/shadeHerdTellOver";

//  Every creature of one kind a page draws, as four instanced draws a pass
//  whatever the count: the core at each level of detail, the smoke, and
//  the eyes and the spark. Each creature's own view only marks where the
//  engine places it; this reads those places each frame, picks each one's
//  clip from what the room says of it, and writes one record a creature.
//  Where three skins one mesh a draw, 52 shades would be 52 skinned meshes
//  and their bone uploads.

/** Metres from the camera past which a creature draws its far level, the
 *  same on every quality level. */
const farFrom = 40;

/** Seconds a change of clip cross-fades over. */
const fadeSeconds = 0.2;
/** Seconds a hit's clip takes over in: a recoil peaks in an eighth of a
 *  second, which the stride's blend eased into nothing. A blow keeps the
 *  stride's blend, since its drive comes a whole tell after it starts. */
const snapSeconds = 0.05;
/** Seconds the death unravels over, which the coal's stand reads too. */
const deathSeconds = shadeDeathSeconds;
/** Seconds of `bake`'s kneel, its fall into the held pose, 0 for a kind
 *  with none: the clip's own length, so a longer fall needs no change
 *  here. */
const readKneelClipSeconds = (bake: ShadeBake) =>
    bake.clips[WardenClip.Kneel]?.seconds ?? 0;

/** The share of its spark's strength a creature keeps through the Pine's
 *  boss's kneel: the warden's dulls over its kneel clip's fall and flares
 *  as it kneels and rises, on the kneel's own time (`measureKneelEmbers`),
 *  and any other keeps all of it. */
const readKneelDull = (drawn: Drawn, kneelClipSeconds: number) =>
    kneelClipSeconds > 0
        ? measureKneelEmbers(
              readBossKneel(drawn.entity, drawn),
              kneelClipSeconds,
          )
        : 1;

/** Seconds into `clip` a creature starts it at, as the page first draws
 *  it or as another clip gives way to it, `seconds` where nothing sets
 *  it: a warden's kneel where the room's stands, `kneelLeftSeconds` before
 *  it ends, held at the end of its fall of `kneelClipSeconds`, so a page
 *  that joins during the fall plays the rest of it, and one past it shows
 *  it settled, as the room's zones stand (`readKindStepPose`). */
export const readFirstSeconds = (
    clip: string,
    seconds: number,
    kneelLeftSeconds: number,
    kneelClipSeconds: number,
) =>
    clip === WardenClip.Kneel
        ? clamp(pineKneel.seconds - kneelLeftSeconds, 0, kneelClipSeconds)
        : seconds;

/** Seconds until the Pine's boss's kneel `entity` holds ends, 0 for none. */
const readKneelLeftSeconds = (entity: Entity) => {
    const kneelEnds = entity.get(PineBossTrait)?.kneelEndsAtSeconds ?? -1;
    return kneelEnds >= 0
        ? readSecondsUntil(entity, PineBossTrait, kneelEnds)
        : 0;
};

/** The spark's strength at the wind-up's flare, 1 at rest. */
const sparkFlared = 1.6;

/** Seconds a creature whose view went waits for its death event before
 *  it simply goes. */
const deathHeardSeconds = 0.25;

/** Seconds a hit's flare of the spark lasts, a body hit's and a weak
 *  spot's, and how much it adds to the spark's strength at its start. */
const flareSeconds = 0.3;
const weakSpotFlareSeconds = 0.45;
const flareStrength = 0.8;
const weakSpotFlareStrength = 1.6;
/** Seconds a wound's tier takes to blend in, so a tier never pops. */
const woundSeconds = 0.25;
/** Seconds between a torn creature's drips of embers, and a failing
 *  one's, and the metres from the camera past which none drips. */
const tornDripSeconds = 1.4;
const failingDripSeconds = 0.7;
const dripReach = 40;
/** How unevenly a failing creature's stride runs: its clip's rate swings
 *  this share either way through each cycle, a limp at the same average
 *  pace, so its feet still match its travel. */
const limpShare = 0.35;
/** The limp share of a failing creature drawn from its records, the
 *  largest at which a shot at its drawn head still meets its judged head:
 *  the common's 5.3 cm off at 15%, and at 20% 6.6 cm off with 4 of 60 head
 *  shots lost (ashenHitRead.test.tsx's stalk, 2026-11-14). */
//  ponytail: the room judges the stride at an even pace, so the limp of a
//  creature drawn from its records is capped here; a pace curve on the
//  locomotion record lets the room judge the limp and lifts the
//  cap to limpShare.
const recordedLimpShare = 0.15;
/** How much a failing creature's spark gutters, and how fast. */
const gutterShare = 0.35;
const gutterRate = 9;
/** Seconds after a hit within which a death unravels from where the hit
 *  struck, rather than from the body's middle. */
const struckHeldSeconds = 0.6;

/** Whether the herd of `kind` draws a creature wearing its model from its
 *  records: the common Ashen's and the thrower's. */
const isRecordedKind = (kind: ShadeKind) =>
    kind === ShadeKind.Shade || kind === ShadeKind.Caster;

/** The game's first loading screen as a herd's frames see it, from the
 *  page's load and whether an earlier frame was past it. A frame with no
 *  cover, or with a scene change under way, is past it for good, so a
 *  later cover over a reset `ready` never reopens it. Its empty draws
 *  stand for its compile while it is not ready: a renderer rebuilt under
 *  it starts its load over with `ready` reset.
 *  ponytail: a herd that first mounts under a later cover with `ready`
 *  reset, as a room's loss during a quality switch raises, reads it as the
 *  first screen and stands its empty draws for that cover's compile, which
 *  builds them early; a game-facing read of the first screen's lift lifts
 *  it. */
export function readFirstScreen(
    load: Pick<LoadingState, "covered" | "ready" | "isChanging">,
    wasPast: boolean,
) {
    const isPast = wasPast || !load.covered || load.isChanging;
    return { isPast, isStanding: !isPast && !load.ready };
}

/** The seconds a frame of `delta` counts toward a herd's warm-up: the
 *  wall clock's under the loading screen, whose frames run a few a second,
 *  where play's cap of a tenth of a second would stretch the warm-up, and
 *  the lift that waits on it, threefold. */
export function readWarmStep(delta: number, isCovered: boolean) {
    return isCovered ? delta : Math.min(delta, 0.1);
}

/** Every creature of the herd `kind` on the page, drawn as one crowd: a
 *  kind's, or the runner's, a common wearing its own model. */
export function ShadeHerd({
    kind: herdKind,
    onMounted,
    onFirstDrawn,
    onWarmed,
}: {
    kind: BakedKind;
    /** Told once the herd has mounted with its bake. */
    onMounted?: () => void;
    /** Told at the herd's first drawn frame under the first loading screen,
     *  whose draws then stand shown for the shaders stage's compile. */
    onFirstDrawn?: () => void;
    /** Told once the herd's empty draws have shown for `herdWarmSeconds`. */
    onWarmed?: () => void;
}) {
    const world = useWorld();
    const spec = creatureFiles[herdKind];
    //  What its creatures are to the room's rules, which its motion, its
    //  voices and its hits follow.
    const kind = spec.kind;
    const model = useModel(spec.file);
    const bake = useMemo(
        () => bakeShade(model.scene, model.animations, spec),
        [model, spec],
    );
    const draws = useMemo(
        () => createDraws(bake, spec, herdKind),
        [bake, spec, herdKind],
    );
    const locomotion = useDrawnAnimation();
    //  The common Ashen and the thrower draw from the room's records, as
    //  the engine judges them.
    const recorded = useMemo((): Recorded | null => {
        if (!spec.hasAshenSkin || !isRecordedKind(kind)) return null;
        const body: DrawnBody = {
            bake,
            bones: findBakedBones(model.scene, `${spec.prefix}Core`),
            rows: { clip: clipRows, fading: fadingRows },
            offX: 0,
            offZ: 0,
        };
        return {
            world,
            clock: locomotion,
            body,
            readBone: createDrawnBoneReader(body),
        };
    }, [kind, spec, bake, model, locomotion, world]);
    useEffect(() => () => draws.dispose(), [draws]);
    useEffect(() => () => bake.texture.dispose(), [bake]);
    useEffect(
        () => (spec.hasAshenSkin ? listenAshenEmberKey() : undefined),
        [spec],
    );
    const herd = useMemo(() => new Map<Entity, Drawn>(), []);
    useEffect(
        () => () => {
            for (const drawn of herd.values()) forgetDrawnShade(drawn);
        },
        [herd],
    );
    const particles = useParticles();
    //  A thrower's brand and thread, for a kind whose hand throws and draws.
    const cues = useMemo(
        () => (bake.palm && !isCasterCueOff ? new CasterCues(particles) : null),
        [bake, particles],
    );
    useEffect(() => () => cues?.dispose(), [cues]);
    //  A runner's trail, for a kind that trails fire as it runs.
    const trails = useMemo(
        () => (bake.trail ? new RunnerTrails(particles) : null),
        [bake, particles],
    );
    useEffect(() => () => trails?.dispose(), [trails]);
    //  What the kind said on this page, for a tool's read: a game's test
    //  and a playtest have no audio stand-in to hear it.
    useInspect(`${herdKind} voices`, () =>
        kind === ShadeKind.Watcher
            ? null
            : readShadeVoiceTally(
                  findShadeVoiceBook(world),
                  spec.voices ?? kind,
              ),
    );
    //  The room's death, for one no hit on the page started, which can land
    //  before or after the view goes: it starts on the tick it lands, from
    //  where the last hit struck.
    const arrivals = useRef<Vector3Like[]>([]);
    const lastArrival = useRef(-Infinity);
    useEvent(CommonArrivalEvent, ({ record }) => {
        if (herdKind === ShadeKind.Shade) arrivals.current.push({ ...record });
    });
    useEvent(DiedEvent, (event) => {
        const drawn = event.entity && herd.get(event.entity);
        if (!drawn || drawn.dying >= 0) return;
        drawn.health = 0;
        startDeath(drawn, kind, particles);
    });
    //  Its blow's sound as the room lands it, struck or missed, never from
    //  the page's own clock: a release that fizzles or a cancel lands
    //  nothing.
    useEvent(SpellLandedEvent, (event) => {
        if (!isShadeBlow(event.record.ability) || !event.entity) return;
        const drawn = herd.get(event.entity);
        if (drawn && drawn.dying < 0) raiseVoice(drawn, ShadeVoice.Blow);
    });
    //  Each hit, on every page: its burst where it struck, its stagger, its
    //  spark's flare and its clip. A hit that takes no health, as every
    //  hit on a watcher, which has none, shows all the same.
    //  The room's verdict on a thrower's hit, a step after the hit: its
    //  gasp and its brand's flare where the throw went on, else its cry.
    useEvent(ThrowHitEvent, (event) => {
        const drawn = event.entity && herd.get(event.entity);
        if (drawn && drawn.dying < 0) answerThrowHit(drawn, event.record);
    });
    useEvent(DamagedEvent, (event) => {
        const drawn = event.entity && herd.get(event.entity);
        if (drawn && drawn.dying < 0)
            strike(
                world,
                drawn,
                kind,
                event.record,
                particles,
                readLocalPlayer(world) ?? null,
            );
    });
    const listen = useHerdSteps(herdKind, bake);
    //  Seconds since the herd first drew, -1 before: its empty draws show
    //  from the frame after its bake for `herdWarmSeconds`, so their
    //  shaders build before its kind's first creature, and hide after while
    //  it holds none.
    const warmedSeconds = useRef(-1);
    const isPastFirstScreen = useRef(false);
    const onMountedRef = useRef(onMounted);
    useLayoutEffect(() => {
        onMountedRef.current = onMounted;
    });
    useEffect(() => {
        markHerdStage(herdKind, "mounted");
        onMountedRef.current?.();
        return () => forgetHerdWarm(herdKind);
    }, [herdKind]);
    //  The wall's seconds of the frame, which the warm-up counts: its draws
    //  build shaders on the wall clock, and a held world hands `useFrame`
    //  none, as a tool's page and the devtools' pause hold it. Called
    //  before the herd's `useFrame`, so it runs first in each frame.
    const wallSeconds = useRef(0);
    useUnscaledFrame((_, seconds) => {
        wallSeconds.current = seconds;
    });
    useFrame(({ camera, clock, size, viewport }, delta) => {
        if (arrivals.current.length) {
            lastArrival.current = playArrival(
                arrivals.current,
                camera.position,
                readRoomSeconds(world),
                lastArrival.current,
            );
            arrivals.current.length = 0;
        }
        const seconds = Math.min(delta, 0.1);
        const sinceWarmSeconds = warmedSeconds.current;
        const isWarming =
            sinceWarmSeconds >= 0 && sinceWarmSeconds < herdWarmSeconds;
        //  The first loading screen draws no world, so the warm-up's draws
        //  build nothing under it: they stand shown until it lifts, for the
        //  shaders stage's compile, which builds only what shows.
        const firstScreen = readFirstScreen(
            useLoading.getState(),
            isPastFirstScreen.current,
        );
        isPastFirstScreen.current = firstScreen.isPast;
        const isFirstCover = firstScreen.isStanding;
        if (sinceWarmSeconds < herdWarmSeconds) {
            const warmStep = readWarmStep(
                wallSeconds.current,
                useLoading.getState().covered,
            );
            warmedSeconds.current =
                sinceWarmSeconds < 0 ? 0 : sinceWarmSeconds + warmStep;
            //  Named in the load's timeline, where the screen's warm-up hold
            //  is read against it.
            if (sinceWarmSeconds < 0)
                globalThis.performance?.mark?.(
                    `herd ${herdKind} first drawn frame`,
                );
            //  That screen draws no world, so the count's frames build
            //  nothing under it: its draws stand for the compile instead,
            //  and the first kinds' hold need not wait out the count.
            if (sinceWarmSeconds < 0 && isFirstCover) onFirstDrawn?.();
            countHerdWarm(herdKind, warmedSeconds.current);
            if (warmedSeconds.current >= herdWarmSeconds) onWarmed?.();
        }
        keepHerd(
            world,
            herd,
            herdKind,
            seconds,
            particles,
            clock.elapsedTime,
            recorded,
            readKneelClipSeconds(bake),
        );
        //  A herd with no creature, as every herd by day, reads no light.
        const isAny = herd.size > 0;
        if (isAny && kind === ShadeKind.Watcher) {
            readFrameLights(world);
            readLamps(world);
            for (const drawn of herd.values()) watch(drawn, seconds);
        }
        const cueSeconds = readCueSeconds();
        for (const drawn of herd.values()) {
            awaitKill(drawn, kind, cueSeconds, particles);
            drip(drawn, kind, camera.position, seconds, particles);
        }
        cues?.begin();
        trails?.begin();
        writeRecords(
            world,
            bake,
            draws,
            herd,
            {
                camera,
                rows: size.height * viewport.dpr,
                elapsedSeconds: clock.elapsedTime,
            },
            seconds,
            readHerdMotion(herdKind),
            spec,
            cues,
            trails,
            isWarming || isFirstCover,
            recorded,
        );
        cues?.end();
        trails?.end();
        listen(herd.values(), camera.position);
    });
    return (
        <>
            {draws.meshes
                .filter(
                    (mesh) =>
                        !(
                            (isSmokeOff || spec.hasSmoke === false) &&
                            mesh.name.endsWith(" smoke")
                        ) &&
                        (!drawsOnly || drawsOnly.includes(mesh.name)),
                )
                .map((mesh) => (
                    <primitive key={mesh.name} object={mesh} />
                ))}
            {cues && <primitive object={cues.group} />}
            {trails && <primitive object={trails.group} />}
            {kind === ShadeKind.Caster && <BrandLook />}
        </>
    );
}

const scratchTurn = new Quaternion();
const scratchScale = new Vector3();
const scratchFeet = new Vector3();
const flinchScratch: FlinchOffset = { x: 0, z: 0 };

/** Adds the creatures of `kind` the engine placed since the last frame,
 *  reads where each stands, and turns the ones whose view went into
 *  deaths. */
function keepHerd(
    world: ReturnType<typeof useWorld>,
    herd: Map<Entity, Drawn>,
    herdKind: BakedKind,
    seconds: number,
    particles: ParticleSpawner,
    elapsedSeconds: number,
    recorded: Recorded | null,
    kneelClipSeconds: number,
) {
    const kind = creatureFiles[herdKind].kind;
    for (const [entity, anchor] of shadeAnchors) {
        //  This page's own creatures: two pages in one process, as a test
        //  room's, each keep their anchors in the one map.
        if (findEntityWorld(entity) !== world || !isRelevant(world, entity))
            continue;
        let drawn = herd.get(entity);
        if (drawn?.wasReleased) {
            //  A kill still waiting for its sound plays now, at most the
            //  sound's wait early, rather than leave with the handle.
            if (drawn.killAtSeconds >= 0) releaseDeath(drawn, kind, particles);
            herd.delete(entity);
            forgetDrawnShade(drawn);
            drawn = undefined;
        }
        if (!drawn && readBakedKind(entity) !== herdKind) continue;
        anchor.updateWorldMatrix(true, false);
        anchor.matrixWorld.decompose(scratchFeet, scratchTurn, scratchScale);
        const heading = readHeading(anchor.matrixWorld);
        const isRecorded = recorded !== null && isAshenModelled(entity);
        if (!drawn) {
            drawn = {
                entity,
                seed: Math.random(),
                feet: scratchFeet.clone(),
                roomFeet: scratchFeet.clone(),
                heading,
                speed: 0,
                clip: "",
                clipSeconds: Math.random() * 3,
                fading: "",
                fadingSeconds: 0,
                fade: 0,
                fadeOverSeconds: fadeSeconds,
                lunge: -1,
                tell: -1,
                firstDrawnAtSeconds: readDrawnSeconds(world, entity),
                noticeAtSeconds: -1,
                noticeFlashAtSeconds: -1,
                notice: -1,
                noticePlay: -1,
                noticeClip: -1,
                feintElapsedSeconds: -1,
                hit: -1,
                hitClip: "",
                stumbleAtSeconds: entity.get(ShadeHitTrait)?.atSeconds ?? -1,
                health: entity.get(HealthTrait)?.current ?? 1,
                lanternMark: readLanternMark(entity),
                dying: -1,
                isDyingKnelt: false,
                killAtSeconds: -1,
                isGone: false,
                wasReleased: false,
                gone: -1,
                isHitNew: false,
                lookRadians: 0,
                watched: null,
                watchedSeconds: 0,
                stagger: null,
                isKnockFollowed: isStumbleFollowed(herdKind),
                shoveX: 0,
                shoveZ: 0,
                shovedAtSeconds: -1,
                staggered: -1,
                flare: -1,
                flareSeconds: flareSeconds,
                flareStrength: 0,
                isFlareGold: false,
                shrug: -1,
                shrugRequest: 0,
                wound: 0,
                drip: 0,
                struck: new Vector3(),
                struckSeconds: -1,
                voice: null,
                breath: Math.random() * breathSeconds,
                isRecorded,
                deathColor: readDeathColor(creatureFiles[herdKind]),
                swell: -1,
                untilBurstSeconds: -1,
                toneStep: -1,
            };
            drawn.clip = drawn.fading =
                readHerdMotion(herdKind).pickMoving(drawn)[0];
            drawn.clipSeconds = readFirstSeconds(
                drawn.clip,
                drawn.clipSeconds,
                readKneelLeftSeconds(entity),
                kneelClipSeconds,
            );
            //  One the room holds mid-flinch, whose hit came before this
            //  page drew it, plays the flinch on from the room's hit.
            const hit = entity.get(ShadeHitTrait);
            const flinch =
                hit?.side === HitSide.Left
                    ? KindTimeline.FlinchLeft
                    : KindTimeline.FlinchRight;
            const sinceHit =
                hit && hit.atSeconds >= 0
                    ? readSecondsSince(entity, ShadeHitTrait, hit.atSeconds)
                    : -1;
            if (
                isStumbleFollowed(herdKind) &&
                hit &&
                hit.atSeconds >= 0 &&
                isStumbleHeld(entity, herdKind, flinch, sinceHit)
            ) {
                drawn.hit = Math.max(sinceHit, 0);
                drawn.hitClip =
                    readHerdMotion(herdKind).hits[
                        flinch === KindTimeline.FlinchLeft ? 0 : 1
                    ];
                drawn.clip = drawn.fading = drawn.hitClip;
                drawn.clipSeconds = drawn.hit;
            }
            //  A runner calls as it shows on its run, so it is heard
            //  before it is seen: never one the page caught up on as it
            //  joined or as the runner came into view, nor one already
            //  planted at the lantern.
            if (
                creatureFiles[herdKind].isCalledOnArrival &&
                !entity.has(CaughtUpTrait) &&
                (entity.get(SiegeShadeTrait)?.burstAtSeconds ?? -1) < 0
            )
                raiseVoice(drawn, ShadeVoice.Notice);
            herd.set(entity, drawn);
            drawnShades.set(entity, drawn);
            //  A recorded body takes its flinch offset on its first draw.
            if (!isRecorded) continue;
        } else if (drawn.dying < 0) {
            drawn.lanternMark = readLanternMark(entity);
        }
        drawn.gone = -1;
        followStumble(world, drawn, herdKind);
        //  The room's feet alone: a stagger's knock read as pace played a
        //  struck heavy's gallop at its cap.
        const moved = scratchFeet.distanceTo(drawn.roomFeet);
        const speed = seconds > 0 ? moved / seconds : 0;
        //  Smoothed over about a fifth of a second, as the room's steps
        //  arrive unevenly.
        drawn.speed += (speed - drawn.speed) * Math.min(1, seconds * 5);
        drawn.roomFeet.copy(scratchFeet);
        drawn.feet.copy(scratchFeet);
        drawn.heading = heading;
        drawn.isRecorded = isRecorded;
        //  A hit staggers it away from its shooter, out and home: as the
        //  room's flinch record moves it where the herd draws from one.
        if (recorded && drawn.isRecorded) {
            const isOff = recorded.clock.readFlinch(entity, flinchScratch);
            drawn.shoveX = isOff ? flinchScratch.x : 0;
            drawn.shoveZ = isOff ? flinchScratch.z : 0;
        } else readShove(drawn, seconds);
        drawn.shovedAtSeconds = elapsedSeconds;
        drawn.feet.x += drawn.shoveX;
        drawn.feet.z += drawn.shoveZ;
    }
    const motion = readHerdMotion(herdKind);
    for (const [entity, drawn] of herd) {
        //  A removed replica can still be alive for event readers.
        const isCurrent = !drawn.wasReleased && isRelevant(world, entity);
        if ((isCurrent && shadeAnchors.has(entity)) || drawn.dying >= 0)
            continue;
        //  A live view can reattach. Keep its body during the grace window
        //  without mistaking the missing ref for a fold or a burst.
        const absentFor = drawn.gone < 0 ? 0 : drawn.gone + seconds;
        const graceEnded = absentFor > deathHeardSeconds;
        if (drawn.health <= 0) startDeath(drawn, kind, particles);
        else if (!isCurrent && motion.isRemovalDeath) startFold(drawn);
        else if (graceEnded || (!isCurrent && isBurstAway(drawn))) {
            herd.delete(entity);
            forgetDrawnShade(drawn);
        } else drawn.gone = absentFor;
    }
}

/** Mark a flame-biter on the common's shared material. */
export const readLanternMark = (entity: Entity) =>
    entity.isAlive() && readField(entity, SiegeShadeTrait, "isFlameBiter")
        ? 1
        : 0;

/** Whether `drawn` is a runner whose page last read its burst within
 *  `burstAwaySeconds`: one the room took then burst. The room takes a
 *  runner whole that late only as it bursts, or as the night clears under
 *  another's burst or at dawn, when its body goes with the night. */
function isBurstAway(drawn: Drawn) {
    return (
        drawn.untilBurstSeconds >= 0 &&
        drawn.untilBurstSeconds <= burstAwaySeconds
    );
}

/** Seconds before its burst a runner's last read may stand, a stream's
 *  step and a frame late. */
const burstAwaySeconds = 0.25;

/** The heading a placed view's matrix faces, as the engine turns a
 *  character: radians about the upright from -z. */
function readHeading(matrix: Matrix4) {
    const e = matrix.elements;
    return Math.atan2(e[8], e[0]);
}

/** Seconds a held clip that plays once rests on its last frame before it
 *  plays again. */
const heldBeatSeconds = 0.4;

/** A development page's `?shadeClip=` holds every creature in one clip,
 *  for the clip sheet. */
let heldClip = import.meta.env.DEV
    ? (readSceneSetting("shadeClip", "SHADE_CLIP")?.value ?? null)
    : null;

/** A development page's `?shadeTellAt=` stands every creature `?shadeClip=`
 *  holds in its blow at that many seconds, such as 0.45 for the wind-up's
 *  peak, for a still of the tell. */
let heldTellAt = import.meta.env.DEV
    ? Number(readSceneSetting("shadeTellAt", "SHADE_TELL_AT")?.value ?? NaN)
    : NaN;

/** Stands every held blow at `seconds` on a development page, as
 *  `?shadeTellAt=` does as it loads, so one page shoots several moments of
 *  a wind-up. */
export function holdTellAt(seconds: number) {
    if (import.meta.env.DEV) heldTellAt = seconds;
}

/** Holds every creature in `clip`, or lets them go on null, on a
 *  development page, as `?shadeClip=` does as it loads. */
export function holdClip(clip: string | null) {
    if (import.meta.env.DEV) heldClip = clip;
}

/** A development page's `?shadeNoticeAt=` stands every creature's held
 *  notice at that many seconds, such as 0.15 for the head's snap, for a
 *  still of it. */
let heldNoticeAt = import.meta.env.DEV
    ? Number(readSceneSetting("shadeNoticeAt", "SHADE_NOTICE_AT")?.value ?? NaN)
    : NaN;

/** Stands every held notice at `seconds` on a development page, as
 *  `?shadeNoticeAt=` does as it loads, or lets it play its beat on NaN, so
 *  one page shoots the notice beside the rest. */
export function holdNoticeAt(seconds: number) {
    if (import.meta.env.DEV) heldNoticeAt = seconds;
}

/** A development page's `?shadeNotice=eyes` flashes every creature's
 *  notice on the beat a held notice clip plays on, its eyes alone over the
 *  clip `?shadeClip=` holds, for the shot pair beside `?shadeClip=notice`:
 *  the notice as it read before its clip. */
const isNoticeEyesHeld =
    import.meta.env.DEV &&
    readSceneSetting("shadeNotice", "SHADE_NOTICE")?.value === "eyes";

/** A development page's `?shadeDraws=` names the draws to mount, such as
 *  `shade core,shade lights`, for a timing pair that prices each. */
const drawsOnly = import.meta.env.DEV
    ? (readSceneSetting("shadeDraws", "SHADE_DRAWS")?.value.split(",") ?? null)
    : null;

/** A development page's `?shadeSmoke=0` draws no smoke, for the timing
 *  pair that measures the smoke's own cost. */
const isSmokeOff =
    import.meta.env.DEV &&
    readSceneSetting("shadeSmoke", "SHADE_SMOKE")?.value === "0";

/** A development page's `?casterCues=0` draws no thrower's brand or
 *  thread, for the timing pair that measures their own cost. */
const isCasterCueOff =
    import.meta.env.DEV &&
    readSceneSetting("casterCues", "CASTER_CUES")?.value === "0";

/** Its clip, its rate, and the seconds to hold a clip at where it holds
 *  one: the section's precedence, dying, winding up, a hit, its notice,
 *  then what it does. */
function pickClip(
    drawn: Drawn,
    motion: Motion,
    bake: ShadeBake,
): [string, number] | [string, 0, number] {
    if (heldClip && heldClip in bake.clips) return [heldClip, 1];
    if (drawn.dying >= 0)
        return [drawn.isDyingKnelt ? WardenClip.Kneel : motion.death, 1];
    if (drawn.lunge >= 0 && motion.blow) return [motion.blow.clip, 1];
    //  A kneel outranks a flinch still playing, so its fall plays whole,
    //  and so does a throw, as the room notes no flinch through either.
    if (isBossKneeling(drawn.entity) || readWardenThrow(drawn.entity))
        return motion.pickMoving(drawn);
    if (drawn.hit >= 0) return [drawn.hitClip, 1];
    if (drawn.noticeClip >= 0 && motion.notice) return [motion.notice, 1];
    return motion.pickMoving(drawn);
}

const placeScratch = new Vector3();
//  A struck creature's zones where the page draws it, written in place.
const struckZones = createDrawnHitZones();

/** A hit as `strike` reads it from `DamagedEvent`'s record. */
interface StruckHit extends Pick<
    DamagedRecord,
    "source" | "zone" | "healthTaken" | "instigatorPlayer" | "weapon"
> {
    /** Where a shot touched the creature; null for a blow with no point. */
    point: Vector3Like | null;
}

/** A hit as every page draws it: its burst where it struck, gold on a weak
 *  spot, the spark's flare, the stagger away from its shooter and the
 *  clip for the side struck. A shot's burst is the scene's `<Impacts>`',
 *  which plays it where the shot touched, at once for its shooter, so
 *  only a hit with no point plays its burst here. */
function strike(
    world: World,
    drawn: Drawn,
    kind: ShadeKind,
    hit: StruckHit,
    particles: ParticleSpawner,
    localPlayer: Entity | null,
) {
    const source = hit.source?.isAlive()
        ? hit.source.get(TransformTrait)?.position
        : undefined;
    const from = source ?? null;
    const isWeakSpot = isWeakSpotZone(kind, hit.zone);
    const isAlive = drawn.entity.isAlive();
    //  A creature judged on its bones bursts where the page draws the zone;
    //  one on fixed shapes, the heavy's, where its kind stands them.
    const read =
        isAlive && !hit.point && isAshenModelled(drawn.entity)
            ? readDrawnHitZones(world, drawn.entity, struckZones)
            : null;
    const place = findHitPlace(
        {
            kind,
            feet: drawn.feet,
            heading: drawn.heading,
            zone: hit.zone,
            from,
            contact: hit.point,
            zones: isAlive ? drawn.entity.get(HitZonesTrait) : undefined,
            drawnZones: read?.zones,
        },
        placeScratch,
    );
    if (!hit.point)
        playHitBurst(particles, place, {
            kind,
            isWeakSpot,
            scale: readBurstScale(kind),
        });
    //  The health it took: the killing hit starts the death on its own
    //  tick, ahead of the room's reap, and a creature the room removes in
    //  the same delivery still dies. The Pine's Warden's health is a meter
    //  no hit empties past its floor, and one can rise and drain between
    //  two frames, so its death waits for the room's.
    const isMetered = isAlive && drawn.entity.has(PineBossTrait);
    const wasStanding = drawn.health > 0;
    if (!isMetered) drawn.health = Math.max(0, drawn.health - hit.healthTaken);
    //  Its death unravels from the last hit that took health, so a later
    //  shot at a creature already at zero moves no origin.
    if (hit.healthTaken > 0) {
        drawn.struck.copy(place);
        drawn.struckSeconds = 0;
    }
    drawn.flare = 0;
    //  A weak spot's gold says the hit told, so a shot the Pine's Warden
    //  takes nothing from, on its knee or with no meter standing, flares
    //  as a plain hit.
    drawn.isFlareGold = isWeakSpot && !(hit.healthTaken <= 0 && isMetered);
    drawn.flareSeconds = isWeakSpot
        ? weakSpotFlareSeconds
        : kind === ShadeKind.Warden
          ? wardenFlareSeconds
          : flareSeconds;
    drawn.flareStrength = isWeakSpot ? weakSpotFlareStrength : flareStrength;
    //  The killing hit throws no stagger: its death's clip carries the
    //  knock, and a stagger slid the dying body 0.75 m off where it fell.
    if (wasStanding && drawn.health <= 0 && hit.healthTaken > 0) {
        //  The kill's sound, once, for the player whose hit it was: the
        //  hit's own credit, never any death, after a shot's own hit. Its
        //  ash, its collapse and its sound wait for that moment and play on
        //  one frame, as one beat. The warden's death starts at once, as
        //  its own tuning has it, under a sound on the audio's clock.
        const isOwn = localPlayer && hit.instigatorPlayer === localPlayer;
        const isHeld = holdsKillForCue(kind);
        if (isOwn && !isHeld) playKillCue(hit.weapon);
        startDeath(
            drawn,
            kind,
            particles,
            isOwn && isHeld ? readKillCueSeconds(hit.weapon) : -1,
        );
        return;
    }
    //  The Pine's Warden answers each hit through its kneel or its throw
    //  with the burst and the flare alone: never a stagger or a flinch, as
    //  the room notes none (`flinch.ts`), so its hand stays where the brand
    //  leaves it.
    if (
        drawn.entity.isAlive() &&
        (isBossKneeling(drawn.entity) || readWardenThrow(drawn.entity))
    )
        return;
    const maximum = drawn.entity.isAlive()
        ? (drawn.entity.get(HealthTrait)?.maximum ?? 0)
        : 0;
    const stagger = readStagger({
        feet: drawn.feet,
        heading: drawn.heading,
        from,
        taken: hit.healthTaken,
        maximum,
        isWeakSpot,
    });
    //  The heavy and a guardian take a glance's knock on every hit, and
    //  the stumble's beyond it from the room's note (`readKnockTarget`).
    drawn.stagger = isStumbleFollowed(kind)
        ? weighKnock(stagger, HeavyKnock.Glance)
        : stagger;
    drawn.staggered = 0;
    //  A thrower's answer comes with the room's verdict on its throw.
    if (hit.healthTaken > 0 && kind !== ShadeKind.Caster)
        raiseVoice(drawn, ShadeVoice.Hurt);
    const motion = motions[kind];
    if (drawn.lunge >= 0) return;
    //  A heavy-bodied creature stumbles only where the room notes it,
    //  once a window, and the Warden as its strike is stopped
    //  (`followStumble`): a hit answers with its knock, burst, flare and
    //  voice alone.
    if (isHeavyBodied(kind)) return;
    //  The common's voice book cuts off a lighter sound and lets an
    //  earlier cry finish when it turns away a second hit.
    if (readBakedKind(drawn.entity) !== ShadeKind.Shade)
        hushShadeVoice(world, drawn.entity);
    drawn.hit = 0;
    //  The room ends the notice's hold on a hit, so its clip ends too.
    drawn.noticeClip = -1;
    drawn.isHitNew = true;
    drawn.hitClip = motion.hits[drawn.stagger.side === HitSide.Left ? 0 : 1];
}

/** Answers the room's verdict on a thrower's hit: a throw that went on
 *  flares its brand and gasps the wind-up again, and a break, which
 *  outranks a shrug in the same frame, puts the flare out and cries. */
function answerThrowHit(
    drawn: Drawn,
    { isShrugged, request }: { isShrugged: boolean; request: number },
) {
    drawn.shrug = isShrugged ? 0 : -1;
    drawn.shrugRequest = request;
    raiseVoice(drawn, isShrugged ? ShadeVoice.Shrug : ShadeVoice.Hurt);
}

/** Starts its death: its burst at the point the killing hit struck, from
 *  which it unravels, or the body's middle where no hit struck lately.
 *  The local player's kill passes `killAtSeconds`, when its sound plays on
 *  `readCueSeconds`' clock: its burst, its voice, its unravel and its
 *  sound wait for that moment together, holding the pose it last drew. */
function startDeath(
    drawn: Drawn,
    kind: ShadeKind,
    particles: ParticleSpawner,
    killAtSeconds = -1,
) {
    if (drawn.dying >= 0) return;
    drawn.dying = 0;
    drawn.isDyingKnelt =
        kind === ShadeKind.Warden && drawn.clip === WardenClip.Kneel;
    if (drawn.struckSeconds < 0 || drawn.struckSeconds > struckHeldSeconds)
        placeAtMiddle(drawn, kind);
    drawn.killAtSeconds = killAtSeconds;
    if (killAtSeconds <= readCueSeconds()) releaseDeath(drawn, kind, particles);
}

/** Lets its death go: its voice, its burst where it unravels from, and
 *  the local player's kill's sound where it waited for one. */
function releaseDeath(
    drawn: Drawn,
    kind: ShadeKind,
    particles: ParticleSpawner,
) {
    if (drawn.killAtSeconds >= 0) playGunSound(GunSound.Kill);
    drawn.killAtSeconds = -1;
    raiseVoice(drawn, ShadeVoice.Death);
    playDeathBurst(particles, drawn.struck, {
        kind,
        scale: readBurstScale(kind),
        color: drawn.deathColor ?? undefined,
    });
}

/** Lets a death that waits for its kill's sound go on the first frame at
 *  or past its sound's moment, `cueSeconds` now on the cue's clock, so a
 *  hitch or a dropped sound never holds it longer. */
function awaitKill(
    drawn: Drawn,
    kind: ShadeKind,
    cueSeconds: number,
    particles: ParticleSpawner,
) {
    if (drawn.killAtSeconds < 0 || cueSeconds < drawn.killAtSeconds) return;
    releaseDeath(drawn, kind, particles);
}

/** The colour a kind's death burns in where its fire is not the ember's:
 *  its hue at the death embers' light, past the bloom's threshold as
 *  theirs are. */
function readDeathColor({ glowHue }: CreatureFile) {
    return glowHue ? new Color(...glowHue).multiplyScalar(2.8) : null;
}

/** Stands its death's origin at its body's middle. */
function placeAtMiddle(drawn: Drawn, kind: ShadeKind) {
    findHitPlace(
        {
            kind,
            feet: drawn.feet,
            heading: drawn.heading,
            zone: null,
            from: null,
        },
        drawn.struck,
    );
}

/** Starts a watcher's fold back into the dark: no kill, so no burst, and
 *  it unravels up from its feet. */
function startFold(drawn: Drawn) {
    drawn.dying = 0;
    drawn.struck.copy(drawn.feet);
}

/** Drips a few embers from a torn creature's wound now and then, faster
 *  as it fails, near the camera alone. */
function drip(
    drawn: Drawn,
    kind: ShadeKind,
    eye: Vector3,
    seconds: number,
    particles: ParticleSpawner,
) {
    if (drawn.dying >= 0 || drawn.gone >= 0 || drawn.wound < 0.25) return;
    drawn.drip -= seconds;
    if (drawn.drip > 0) return;
    drawn.drip = drawn.wound > 0.75 ? failingDripSeconds : tornDripSeconds;
    drawn.drip *= 0.7 + drawn.seed * 0.6;
    if (drawn.feet.distanceTo(eye) > dripReach) return;
    const at = findHitPlace(
        {
            kind,
            feet: drawn.feet,
            heading: drawn.heading,
            zone: null,
            from: null,
        },
        placeScratch,
    );
    playWoundDrip(particles, at, { scale: readBurstScale(kind) });
}

/** The room's clock as a frame reads it once: its ticks a second, and
 *  the seconds it stands at now. */
interface RoomClock {
    rate: number;
    now: number;
}

/** Steps each creature's state from what the room says of it. */
function stepShade(
    world: World,
    drawn: Drawn,
    bake: ShadeBake,
    seconds: number,
    motion: Motion,
    clock: RoomClock,
    kind: ShadeKind,
    recorded: Recorded | null,
) {
    const { entity } = drawn;
    const blow = motion.blow;
    //  A held clip's wind-up and death run again and again, for the sheet.
    if (
        heldClip === motion.death &&
        (drawn.dying < 0 || drawn.dying > deathSeconds + 0.6)
    ) {
        //  As the real one starts: a fold from its feet, a death from its
        //  body's middle.
        if (motion.isRemovalDeath) startFold(drawn);
        else {
            drawn.dying = 0;
            placeAtMiddle(drawn, kind);
        }
    }
    if (blow && heldClip === blow.clip && drawn.lunge < 0) drawn.lunge = 0;
    if (drawn.dying >= 0) {
        if (drawn.killAtSeconds < 0) drawn.dying += seconds;
        if (drawn.dying > deathSeconds + 0.2 && !heldClip) drawn.isGone = true;
    } else if (drawn.gone < 0 && entity.isAlive()) {
        //  Its entity stands: read what the room says of it. Once its view
        //  went, the handle may name a new entity in a reused slot, so it
        //  keeps the state it last read while it waits for its death.
        if (blow && heldClip !== blow.clip) {
            const before = drawn.tell;
            stepBlow(drawn, bake.clips[blow.clip].seconds);
            voiceWindUp(drawn, before, blow.windUpSeconds);
            voiceWardBlow(drawn, before, blow.windUpSeconds);
        } else if (blow && drawn.lunge >= 0) {
            drawn.lunge += seconds;
            if (drawn.lunge >= bake.clips[blow.clip].seconds) drawn.lunge = -1;
            drawn.tell = drawn.lunge;
        }
        //  A notice warns of no deadline, so a common the records draw
        //  flashes and calls with its drawn notice clip.
        if (recorded && drawn.isRecorded && !heldClip)
            stepDrawnNotice(drawn, recorded);
        else {
            stepNotice(
                world,
                drawn,
                motion.notice ? bake.clips[motion.notice].seconds : null,
                kind,
                motion.notice === wardenRoarClip,
            );
            drawn.feintElapsedSeconds = readFeintSeconds(entity);
        }
        breathe(drawn, seconds);
        const health = entity.get(HealthTrait);
        if (health) {
            drawn.health = health.current;
            //  The Pine's Warden's health is a meter, never its hurt.
            const share = entity.has(PineBossTrait)
                ? 0
                : woundShares[readWoundTier(health.current, health.maximum)];
            const step = seconds / woundSeconds;
            drawn.wound = clamp(
                drawn.wound + clamp(share - drawn.wound, -step, step),
                0,
                1,
            );
        }
    }
    //  A stagger in flight as the death starts holds where it stands.
    if (drawn.staggered >= 0 && drawn.dying < 0) drawn.staggered += seconds;
    if (drawn.struckSeconds >= 0) drawn.struckSeconds += seconds;
    if (drawn.flare >= 0 && (drawn.flare += seconds) > drawn.flareSeconds)
        drawn.flare = -1;
    if (drawn.shrug >= 0 && (drawn.shrug += seconds) > brandCharge.shrugSeconds)
        drawn.shrug = -1;
    //  A heavy-bodied creature's stumble runs on the room's clock
    //  (`followStumble`), the others' hits on the page's.
    if (drawn.hit >= 0 && !isStumbleFollowed(kind)) {
        drawn.hit += seconds;
        if (drawn.hit >= bake.clips[drawn.hitClip].seconds) drawn.hit = -1;
    }
    //  One the room took whole holds the pose it last drew while it waits
    //  to go, as its records went with it: never stood up out of a crouch
    //  under a burst's flash, however long before it the page last drew.
    if (drawn.dying < 0 && (drawn.gone >= 0 || !entity.isAlive())) return;
    //  A kill that waits for its sound holds the pose it last drew, so its
    //  collapse starts with its ash.
    if (drawn.killAtSeconds >= 0) return;
    //  A creature drawn from its records plays what they say, till it dies.
    if (
        recorded &&
        drawn.isRecorded &&
        drawn.dying < 0 &&
        !heldClip &&
        readAshenDraw(recorded.clock, entity, {
            bake,
            limp: readLimpShare(drawn, recordedLimpShare),
            into: drawn,
        })
    )
        return;
    const [clip, rate, holdAt] = pickClip(drawn, motion, bake);
    if (clip !== drawn.clip || drawn.isHitNew) {
        drawn.isHitNew = false;
        drawn.fading = drawn.clip;
        drawn.fadingSeconds = drawn.clipSeconds;
        //  The Warden's fixed notice and roar zones switch between keyed
        //  poses.
        const isWardenNoticeChange =
            kind === ShadeKind.Warden &&
            [clip, drawn.clip].some(
                (each) => each === WardenClip.Notice || each === wardenRoarClip,
            );
        drawn.fade = isWardenNoticeChange ? 0 : 1;
        drawn.fadeOverSeconds =
            clip === drawn.hitClip && drawn.hit >= 0
                ? snapSeconds
                : fadeSeconds;
        drawn.clip = clip;
        drawn.clipSeconds =
            blow && clip === blow.clip
                ? drawn.lunge
                : clip === motion.death
                  ? drawn.dying
                  : clip === drawn.hitClip && drawn.hit >= 0
                    ? drawn.hit
                    : clip === motion.notice && drawn.noticeClip >= 0
                      ? drawn.noticeClip
                      : readFirstSeconds(
                            clip,
                            0,
                            readKneelLeftSeconds(entity),
                            readKneelClipSeconds(bake),
                        );
    } else drawn.clipSeconds += seconds * rate * readLimp(drawn, bake);
    if (holdAt !== undefined) drawn.clipSeconds = holdAt;
    //  A blow stands at the room's moment every frame, whatever a hitch or
    //  a missed send did to the page's own frames; a notice at its own, so
    //  a second hunt inside the first one's clip plays it from its start.
    if (blow && clip === blow.clip && heldClip !== blow.clip)
        drawn.clipSeconds = drawn.lunge;
    if (clip === motion.notice && drawn.noticeClip >= 0)
        drawn.clipSeconds = drawn.noticeClip;
    let fadingStep = seconds;
    if (clip === drawn.hitClip && drawn.hit >= 0 && drawn.isKnockFollowed) {
        drawn.clipSeconds = drawn.hit;
        //  A strike can stop anywhere in its lift. Keep the last pose
        //  the page drew while the stagger takes over, or the outgoing
        //  blow runs on into its downswing at the clip's full speed.
        if (
            kind === ShadeKind.Warden &&
            drawn.fading === WardenClip.Blow &&
            drawn.fade > 0
        ) {
            drawn.fadeOverSeconds = fadeSeconds;
            fadingStep = 0;
        }
    }
    //  A held clip that plays once plays again after a beat, for the sheet.
    if (
        heldClip === clip &&
        drawn.clipSeconds > bake.clips[clip].seconds + heldBeatSeconds
    )
        drawn.clipSeconds = 0;
    drawn.fadingSeconds += fadingStep;
    drawn.fade = Math.max(0, drawn.fade - seconds / drawn.fadeOverSeconds);
    if (heldClip === motion.death) drawn.clipSeconds = drawn.dying;
    if (blow && heldClip === blow.clip && heldTellAt >= 0)
        drawn.lunge = drawn.tell = heldTellAt;
    if (blow && heldClip === blow.clip) drawn.clipSeconds = drawn.lunge;
    //  A held notice flashes with its clip each time it plays, for the
    //  sheet, and the eyes alone on the same beat, on the room's clock, so
    //  a held session's step stands it on one moment for a shot.
    if (motion.notice && (heldClip === motion.notice || isNoticeEyesHeld)) {
        const beat = bake.clips[motion.notice].seconds + heldBeatSeconds;
        const into = heldNoticeAt >= 0 ? heldNoticeAt : clock.now % beat;
        if (heldClip === motion.notice) drawn.clipSeconds = into;
        drawn.notice = into < noticeSeconds ? into : -1;
    }
}

/** How much faster or slower than its pace a failing creature's looped
 *  stride runs at this point of its cycle: 1 for one whole or torn, and
 *  one that neither gallops, stalks, walks nor glides. */
function readLimp(drawn: Drawn, bake: ShadeBake) {
    const limp = readLimpShare(drawn);
    if (limp <= 0 || drawn.hit >= 0 || drawn.lunge >= 0) return 1;
    const length = bake.clips[drawn.clip].seconds;
    if (length <= 0) return 1;
    return 1 - limp * Math.cos((2 * Math.PI * drawn.clipSeconds) / length);
}

/** The share either way a failing creature's stride swings its rate by,
 *  `share` at its most: none for one whole or torn. */
const readLimpShare = (drawn: Drawn, share = limpShare) =>
    share * clamp(drawn.wound * 2 - 1, 0, 1);

/** The spark's strength over its rest a hit's flare adds, fading over the
 *  flare, and its lift of the crack, `readHitLift`'s, above zero on a weak
 *  spot and below on the body, so the one record carries the crack's
 *  pulse and the gold the shader reads from it. */
function readFlare(drawn: Drawn, kind: ShadeKind) {
    if (drawn.flare < 0) return { strength: 0, struck: 0 };
    const left = 1 - drawn.flare / drawn.flareSeconds;
    return {
        strength: drawn.flareStrength * left * left,
        struck: readFlareStruck(left, drawn.isFlareGold, kind),
    };
}

const pointScratch = new Vector3();
const chestScratch = new Vector3();
const order: Drawn[] = [];

/** Hands the hit zones probe where the herd draws `drawn`'s bones this
 *  frame, its rows already read into `clipRows` and `fadingRows`, and its
 *  flinch turned into its own frame. */
function probeRecorded(world: World, recorded: Recorded, drawn: Drawn) {
    const c = Math.cos(drawn.heading);
    const s = Math.sin(drawn.heading);
    recorded.body.offX = c * drawn.shoveX - s * drawn.shoveZ;
    recorded.body.offZ = s * drawn.shoveX + c * drawn.shoveZ;
    probeHitZones(world, drawn.entity, recorded.readBone);
}

function writeRecords(
    world: ReturnType<typeof useWorld>,
    bake: ShadeBake,
    draws: ReturnType<typeof createDraws>,
    herd: Map<Entity, Drawn>,
    view: View,
    seconds: number,
    motion: Motion,
    spec: CreatureFile,
    cues: CasterCues | null,
    trails: RunnerTrails | null,
    isShownEmpty: boolean,
    recorded: Recorded | null,
) {
    const eye = view.camera.position;
    order.length = 0;
    asks.length = 0;
    const clock = { rate: readTickRate(world), now: readRoomSeconds(world) };
    for (const [entity, drawn] of herd) {
        stepShade(
            world,
            drawn,
            bake,
            seconds,
            readDrawnMotion(motion, entity),
            clock,
            spec.kind,
            recorded,
        );
        askVoice(drawn, spec);
        if (drawn.isGone) {
            herd.delete(entity);
            forgetDrawnShade(drawn);
        } else order.push(drawn);
    }
    sayShadeVoices(world, asks, eye);
    order.sort(
        (a, b) => a.feet.distanceToSquared(eye) - b.feet.distanceToSquared(eye),
    );
    if (order.length > mostShades) order.length = mostShades;
    const sets = [
        draws.near,
        draws.far,
        draws.smoke,
        draws.lights,
        draws.over,
        draws.glow,
    ];
    for (const set of sets) set.count = 0;
    const looped = spec.looped;
    for (const drawn of order) {
        readFrames(
            bake.clips[drawn.clip],
            looped.includes(drawn.clip),
            drawn.clipSeconds,
            clipRows,
        );
        clipRows[3] = drawn.fade;
        readFrames(
            bake.clips[drawn.fading],
            looped.includes(drawn.fading),
            drawn.fadingSeconds,
            fadingRows,
        );
        const death =
            drawn.dying >= 0 ? Math.min(1, drawn.dying / deathSeconds) : 0;
        //  A runner planted at the lantern gathers its fire over its fuse,
        //  read on the room's clock as the engine counts a trait's end on
        //  a page, so its heat, its rising tone and its trail's end keep
        //  time with the burst, and stop when the room stops. The tone
        //  takes the place of a wind-up's voice. Once the room took it, it
        //  keeps the fuse it last read.
        const fuse = spec.swell?.seconds ?? 1;
        if (
            spec.swell &&
            death === 0 &&
            drawn.gone < 0 &&
            drawn.entity.isAlive()
        ) {
            const burstAt =
                drawn.entity.get(SiegeShadeTrait)?.burstAtSeconds ?? -1;
            drawn.untilBurstSeconds =
                burstAt < 0
                    ? -1
                    : readSecondsUntil(drawn.entity, SiegeShadeTrait, burstAt);
        }
        const swell = readSwell(
            death === 0 ? drawn.untilBurstSeconds : -1,
            fuse,
        );
        drawn.swell = swell.swell;
        if (swell.swell < 0) drawn.toneStep = -1;
        else if (drawn.gone < 0) {
            const step = readToneStep(swell.swell, fuse);
            if (step > drawn.toneStep) {
                playSwellToneStep(drawn.entity, step);
                drawn.toneStep = step;
            }
        }
        if (recorded && drawn.isRecorded && drawn.dying < 0)
            probeRecorded(world, recorded, drawn);
        if (cues && bake.palm)
            cues.step(
                drawn.entity,
                readCueRead(world, drawn, bake, bake.palm, eye),
                seconds,
            );
        if (trails && bake.trail)
            trails.step(
                drawn.entity,
                readRunnerTrailFrame(drawn, bake, bake.trail),
            );
        const windUp = motion.blow ? measureWindUp(drawn.tell, motion.blow) : 0;
        //  The red of its head and eyes: its notice's flash, then its
        //  wind-up's rise to the blow; none once it dies.
        const heat =
            death > 0
                ? 0
                : Math.max(
                      motion.blow ? measureTell(drawn.tell, motion.blow) : 0,
                      measureNotice(drawn.notice),
                      measureFeint(drawn.feintElapsedSeconds),
                      swell.heat,
                  );
        //  The precedence of the section: dying, winding up, idle.
        const flare = readFlare(drawn, spec.kind);
        //  A failing creature's spark gutters, each on its own beat.
        const gutter =
            gutterShare *
            clamp(drawn.wound * 2 - 1, 0, 1) *
            (0.5 +
                0.5 *
                    Math.sin(drawn.clipSeconds * gutterRate + drawn.seed * 40));
        const kneelLight = readKneelDull(drawn, readKneelClipSeconds(bake));
        const sparkStrength = !spec.hasSpark
            ? 0
            : death > 0
              ? 0
              : ((windUp > 0 ? 1 + (sparkFlared - 1) * windUp : 1) *
                    (1 - gutter) +
                    flare.strength) *
                kneelLight;
        const wind = readWindAt(world, { x: drawn.feet.x, z: drawn.feet.z });
        //  The halo stands on the aperture that faces the eye most; from
        //  behind none does, and the smoke lit from within at its root
        //  carries the spark. The spark's middle, for its light on its own
        //  body, is the apertures' middle; a kind with none keeps it at its
        //  feet, where it lights nothing.
        let halo = 0;
        let haloX = 0;
        let haloY = 0;
        let haloZ = 0;
        const chest = chestScratch.copy(drawn.feet);
        if (bake.apertures.length > 0) chest.set(0, 0, 0);
        for (const aperture of bake.apertures) {
            const at = carry(bake, aperture, drawn, pointScratch);
            chest.addScaledVector(at, 1 / bake.apertures.length);
            const outX = at.x - drawn.feet.x;
            const outZ = at.z - drawn.feet.z;
            const toEyeX = eye.x - at.x;
            const toEyeZ = eye.z - at.z;
            const facing =
                (outX * toEyeX + outZ * toEyeZ) /
                ((Math.hypot(outX, outZ) || 1) *
                    (Math.hypot(toEyeX, toEyeZ) || 1));
            const shown = clamp((facing + 0.1) / 0.4, 0, 1);
            if (shown >= halo) {
                halo = shown;
                haloX = at.x;
                haloY = at.y;
                haloZ = at.z;
            }
        }
        const eyes = carry(bake, bake.eyes, drawn, pointScratch);
        let eyesShown: number;
        if (spec.kind === ShadeKind.Watcher)
            eyesShown = readEyesReturn(drawn, eyes, eye) * (1 - death);
        else {
            //  The eyes show to a camera in front of it, and go as it
            //  unravels.
            toCamera.subVectors(eye, eyes).setY(0).normalize();
            const facing =
                -Math.sin(drawn.heading) * toCamera.x -
                Math.cos(drawn.heading) * toCamera.z;
            eyesShown = clamp((facing + 0.15) / 0.45, 0, 1);
        }
        //  The eyes go out on the killing tick.
        if (drawn.dying >= 0) eyesShown = 0;
        //  The chest's card dulls with the warden's kneel, as its body's
        //  embers do.
        const glowShown = bake.glow
            ? readGlowShown(bake, drawn, eye) * kneelLight
            : 0;
        const values: Record<keyof typeof shadeRecords, readonly number[]> = {
            place: [drawn.feet.x, drawn.feet.y, drawn.feet.z, drawn.heading],
            clip: [
                ...readSpan(
                    bake.clips[drawn.clip],
                    looped.includes(drawn.clip),
                    drawn.clipSeconds,
                ),
                drawn.fade,
            ],
            fading: [
                ...readSpan(
                    bake.clips[drawn.fading],
                    looped.includes(drawn.fading),
                    drawn.fadingSeconds,
                ),
                drawn.wound,
            ],
            state: [drawn.lanternMark, heat, death, drawn.seed],
            wind: [
                wind.velocity.x,
                wind.velocity.z,
                wind.gustStrength,
                flare.struck,
            ],
            spark: [chest.x, chest.y, chest.z, sparkStrength],
            //  While it dies its halo is out, and the record carries the
            //  point it unravels from.
            halo:
                drawn.dying >= 0
                    ? [drawn.struck.x, drawn.struck.y, drawn.struck.z, 0]
                    : [haloX, haloY, haloZ, sparkStrength * halo],
            eyes: [eyes.x, eyes.y, eyes.z, eyesShown],
        };
        const isFar = drawn.feet.distanceTo(eye) > farFrom;
        //  A tell aimed at this page's own player, in strike reach, draws
        //  its eyes again over the player's body, each eye that no cover
        //  and no other character hides; its halo stays out.
        const aimedAt =
            heat > 0 && (spec.hasTellOver ?? spec.hasEyes !== false)
                ? findTellTarget(drawn)
                : null;
        const passed = aimedAt
            ? findEyesPassed(world, drawn, aimedAt, view, eyes, heat, spec)
            : null;
        for (const set of [
            isFar ? draws.far : draws.near,
            ...(spec.hasSmoke === false ? [] : [draws.smoke]),
            ...(spec.hasEyes === false ? [] : [draws.lights]),
            ...(passed ? [draws.over] : []),
            //  Its eyes ride the glow's draw at any distance it shows them.
            ...(glowShown > 0 || (bake.sockets.length > 0 && eyesShown > 0)
                ? [draws.glow]
                : []),
        ]) {
            const array = set.buffer.array as Float32Array;
            const first = set.count * stride;
            let at = first;
            for (const key of recordKeys) {
                array.set(values[key], at);
                at += 4;
            }
            if (passed && set === draws.over) {
                array[first + haloAt] = passed[0];
                array[first + haloAt + 1] = passed[1];
                array[first + haloAt + 3] = 0;
            }
            if (set === draws.glow) {
                array.set(glowScratch.toArray(glowValues), first + haloAt);
                array[first + haloAt + 3] = glowShown;
            }
            set.count += 1;
        }
    }
    for (const [index, set] of sets.entries()) {
        set.geometry.instanceCount = set.count;
        //  An empty draw hides once warm, so three walks none of its
        //  passes.
        draws.meshes[index].visible = set.count > 0 || isShownEmpty;
        if (set.count === 0) continue;
        set.buffer.clearUpdateRanges();
        set.buffer.addUpdateRange(0, Math.max(set.count, 1) * stride);
        set.buffer.needsUpdate = true;
    }
}

const recordKeys = Object.keys(shadeRecords) as (keyof typeof shadeRecords)[];
/** Where the halo's record starts in a creature's records. */
const haloAt = recordKeys.indexOf("halo") * 4;

const glowScratch = new Vector3();
const glowValues: [number, number, number] = [0, 0, 0];
const glowToCamera = new Vector3();

/** How much of the chest's glow card `drawn` shows to the camera at
 *  `eye`, 0 to 1, writing its sternum into `glowScratch`. It shows none
 *  while it dies or from behind, and none past the card's reach, fading
 *  out from `fadeFrom`, so it shows no creature the body does not. */
function readGlowShown(bake: ShadeBake, drawn: Drawn, eye: Vector3) {
    const { reach, fadeFrom } = ashenGlow.card;
    if (!bake.glow || drawn.dying >= 0) return 0;
    //  A creature past the card's reach by more than its height carries
    //  no point: most of a crowd stands there.
    if (drawn.feet.distanceTo(eye) > reach + 2) return 0;
    const at = carry(bake, bake.glow, drawn, glowScratch);
    const near = clamp((reach - at.distanceTo(eye)) / (reach - fadeFrom), 0, 1);
    if (near <= 0) return 0;
    glowToCamera.subVectors(eye, at).setY(0).normalize();
    const facing =
        -Math.sin(drawn.heading) * glowToCamera.x -
        Math.cos(drawn.heading) * glowToCamera.z;
    return near * clamp((facing + 0.35) / 0.55, 0, 1);
}
