import { useFrame } from "@react-three/fiber";
import {
    useActiveQualityLevel,
    useEvent,
    useParticles,
    useWorld,
    type SoundInstance,
} from "@spawnite/engine";
import {
    readFlight,
    readGameSeconds,
    readTickRate,
    type World,
} from "@spawnite/engine/core";
import { useEffect, useMemo, type ComponentType } from "react";
import { Color, Vector3 } from "three";
import { BallTrait, findBall } from "../../ball/ball";
import { readPrivateLeave } from "../../lobby/privateLeave";
import { PracticeRepResolvedEvent } from "../../practice/activity";
import { readPointEffectSeconds } from "../../rules/celebration";
import { readMatch } from "../../rules/matchState";
import { PointScoredEvent } from "../../rules/match";
import { readIncoming } from "../../rules/deadBall";
import { Side } from "../../rules/sides";
import { playPointCrowd, playPointCue } from "../../sound/courtSounds";
import { tuningDefaults } from "../../tuning/defaults";
import { readAppliedTuning } from "../../tuning/tuning";
import {
    findLessonLanding,
    findPracticeLanding,
    isLessonBurstActive,
    isNewLanding,
    isPracticePoint,
    findOpenDrill,
    isPracticeBurstActive,
    type LessonLanding,
    type PracticeBurst,
    readScoringSide,
} from "./freePlayPoint";
import {
    readAirStreaks,
    readFanDust,
    readFanGrit,
    readFanStreaks,
    readRippleGrains,
} from "./courtEffects";
import { isLowQuality, writeSideGlow } from "./effectLook";
import { PearlBloomView } from "./PearlBloomView";
import { createEffectCardMeshes, writeEffectCardMeshes } from "./pointCards";
import {
    isHeardPointShown,
    PointEffectName,
    pointEffects,
    readPointEffectName,
    type HeardPoint,
    type PlayedPoint,
} from "./pointEffectDefinitions";
import {
    findMatchLanding,
    isLandingScored,
    isMatchLandingActive,
    readKnownPointEffect,
    type EarlyLanding,
    type MatchLanding,
} from "./matchLanding";
import {
    confirmBallHide,
    dropBallHide,
    hideBallAfterLanding,
    hideBallAfterPoint,
    hideBallAfterPractice,
    readPointAtSeconds,
} from "./pointBall";
import {
    createEffectClock,
    isPointPlaying,
    stopPointPlay,
    takeBallOnCue,
    tickEffectClock,
    type PointEffectViewProps,
    type PointPlay,
} from "./pointPlay";
import {
    createSandFanCards,
    fanCounts,
    isAirPoint,
    sandFanCards,
    writeSandFanCards,
} from "./sandFan";

//  The point's effect: the host hears the point, picks its effect by name,
//  sounds it and notes when it takes the ball, and the view filed under
//  that name draws it. Every view stays mounted, so its cards are built
//  under the loading screen and not on the point's frame.

/** The point's effect, played where the ball came down. */
export function PointEffects() {
    const world = useWorld();
    const play = useMemo<PointPlay>(
        () => ({
            serial: 0,
            name: PointEffectName.SandFan,
            point: {
                side: Side.Orange,
                x: 0,
                y: 0,
                z: 0,
                speed: 0,
                ballRadius: tuningDefaults.ballRadius,
                pauseSeconds: tuningDefaults.betweenPointsSeconds,
            },
            hide: { atSeconds: -Infinity, isTaken: true },
            isStopped: false,
        }),
        [],
    );
    const burst = useMemo<PointBurst>(
        () => ({
            serial: -1,
            practice: null,
            lesson: null,
            early: null,
            seenLanding: null,
            cue: null,
            crowd: null,
        }),
        [],
    );
    useEvent(PointScoredEvent, ({ record, tick }) => {
        if (readPrivateLeave(world).hasLeft) return;
        //  The point by its own step, so a page that caught up past it
        //  plays nothing for it, and never takes a later point's moment.
        const heard: HeardPoint = {
            atSeconds: readGameSeconds({ world, tick }),
            shownAtSeconds: readPointAtSeconds(world),
        };
        if (!isHeardPointShown(heard)) return;
        //  The key the room resolved at scoring, so every page plays the
        //  same effect, never the scorer's live equipped item.
        const name = readPointEffectName(record.effectKey);
        const { early } = burst;
        if (early && burst.serial === play.serial) {
            //  The burst the page played as it drew the ball down: the
            //  room's word keeps its clock and adds what waits on it.
            if (
                isLandingScored(early, {
                    ...record,
                    atSeconds: heard.atSeconds,
                    name,
                })
            ) {
                confirmLanding(early, record, heard.atSeconds);
                return;
            }
            dropBallHide(world, early.landing.atSeconds);
            burst.cue?.stop();
        }
        burst.early = null;
        burst.practice = null;
        burst.lesson = null;
        burst.cue = startPoint(world, play, {
            name,
            point: record,
            atSeconds: heard.atSeconds,
        });
        burst.crowd = playPointCrowd();
        burst.serial = play.serial;
    });
    //  The room sends one terminal result per rep. The default fan
    //  takes the ball until the next hold or feed, without the crowd.
    useEvent(PracticeRepResolvedEvent, ({ record, tick }) => {
        if (!isPracticePoint(record)) return;
        const current = findOpenDrill(world);
        if (
            !current ||
            current.drill !== record.drillId ||
            current.repEpoch !== record.repEpoch
        )
            return;
        const judgedAt = readGameSeconds({ world, tick });
        const at = findPracticeLanding(world, judgedAt);
        if (!at) return;
        burst.early = null;
        burst.practice = {
            drill: current.drill,
            repEpoch: current.repEpoch,
            resetAtSeconds: current.resetAtSeconds,
        };
        burst.lesson = null;
        burst.crowd = null;
        burst.cue = startPoint(world, play, {
            name: PointEffectName.SandFan,
            point: {
                side: readScoringSide(at.x),
                x: at.x,
                y: at.y,
                z: at.z,
                speed: 0,
            },
            atSeconds: judgedAt,
            kind: PointKind.Practice,
        });
        burst.serial = play.serial;
    });
    //  A lesson's ball bursts wherever it comes down, once a launch, as
    //  practice's does. The step's own verdict never waits on it.
    const playLessonLanding = (landing: LessonLanding) => {
        const at = readFlight(world, landing.ball, {
            atSeconds: landing.atSeconds,
        })?.position;
        if (!at) return;
        burst.early = null;
        burst.practice = null;
        burst.lesson = landing;
        burst.crowd = null;
        burst.cue = startPoint(world, play, {
            name: PointEffectName.SandFan,
            point: {
                side: readScoringSide(at.x),
                x: at.x,
                y: at.y,
                z: at.z,
                speed: 0,
            },
            atSeconds: landing.atSeconds,
            kind: PointKind.Lesson,
        });
        burst.serial = play.serial;
    };
    //  A match ball bursts on the frame the page draws it down, before the
    //  room's point, where the page knows the effect the room will pick.
    const playMatchLanding = (landing: MatchLanding) => {
        burst.seenLanding = landing;
        const name = readKnownPointEffect(world);
        const at = readFlight(world, landing.ball, {
            atSeconds: landing.atSeconds,
        })?.position;
        if (name === null || !at) return;
        const speed = readIncoming(world, landing.ball, {
            landedAtSeconds: landing.atSeconds,
            tickSeconds: 1 / readTickRate(world),
            into: incoming,
        }).length();
        burst.practice = null;
        burst.lesson = null;
        burst.crowd = null;
        burst.early = { landing, x: at.x, z: at.z, name };
        burst.cue = startPoint(world, play, {
            name,
            point: {
                side: readScoringSide(at.x),
                x: at.x,
                y: at.y,
                z: at.z,
                speed,
            },
            atSeconds: landing.atSeconds,
            kind: PointKind.Landing,
        });
        burst.serial = play.serial;
    };
    //  The room scored the landing the page burst for: the stands, the
    //  point's numbers and the ball's hide move to its point.
    const confirmLanding = (
        early: EarlyLanding,
        record: { speed: number },
        pointAtSeconds: number,
    ) => {
        burst.early = null;
        burst.crowd = playPointCrowd();
        play.point.speed = record.speed;
        play.point.pauseSeconds = readPointEffectSeconds(
            readMatch(world)?.winner ?? null,
            readAppliedTuning(world),
        );
        confirmBallHide(world, {
            landedAtSeconds: early.landing.atSeconds,
            pointAtSeconds,
        });
        play.hide.atSeconds = pointAtSeconds;
    };
    //  Stop the point and its sounds on the first frame out of the drill,
    //  the lesson or a custom match, or once the room corrects a lesson's
    //  landing back into the air, which shows the ball again. Particles already in the air fade on their own.
    //  Run after the frame loop steps the world, at -0.25, and before the
    //  effects' views draw, at 0, so that frame draws none of the cards.
    useFrame(() => {
        const landing = findLessonLanding(world);
        if (landing && isNewLanding(landing, burst.lesson))
            playLessonLanding(landing);
        const matchLanding = findMatchLanding(world);
        if (matchLanding && isNewLanding(matchLanding, burst.seenLanding))
            playMatchLanding(matchLanding);
        if (burst.serial !== play.serial || isBurstActive(world, burst)) return;
        burst.lesson = null;
        burst.early = null;
        dropBallHide(world, play.hide.atSeconds);
        stopPointPlay(play);
        burst.cue?.stop();
        burst.crowd?.stop();
        burst.cue = null;
        burst.crowd = null;
    }, -0.1);
    return (
        <>
            {Object.values(PointEffectName).map((name) => {
                const View = pointEffectViews[name];
                return <View key={name} play={play} />;
            })}
        </>
    );
}

/** The last point that leaving can stop, identified by its play serial. */
interface PointBurst {
    serial: number;
    /** Null for a match point or a lesson's. */
    practice: PracticeBurst | null;
    /** The lesson's landing it plays for, null for any other point. */
    lesson: LessonLanding | null;
    /** The match ball's landing it plays for before the room's point,
     *  null once the room scored it, and for any other point. */
    early: EarlyLanding | null;
    /** The last match landing the page drew, burst or not, so a landing
     *  bursts once and never late. */
    seenLanding: MatchLanding | null;
    cue: SoundInstance | null;
    crowd: SoundInstance | null;
}

function isBurstActive(world: World, { practice, lesson, early }: PointBurst) {
    if (early) return isMatchLandingActive(world, early.landing);
    if (practice) return isPracticeBurstActive(world, practice);
    if (lesson) return isLessonBurstActive(world, lesson);
    return !readPrivateLeave(world).hasLeft;
}

/** Whose point an effect plays for, which says until when it takes the
 *  ball: a match's until the next serve, a drill's until the next try, a
 *  lesson's until the page draws the next try, and a match ball's the page
 *  drew down until the room's point takes it over. */
enum PointKind {
    Match = "match",
    Landing = "landing",
    Practice = "practice",
    Lesson = "lesson",
}

/** Starts `name`'s effect for `scored` on `play`, and sounds it. The cue's
 *  sound. */
function startPoint(
    world: World,
    play: PointPlay,
    {
        name,
        point: scored,
        atSeconds,
        kind = PointKind.Match,
    }: {
        name: PointEffectName;
        point: Omit<PlayedPoint, "ballRadius" | "pauseSeconds">;
        atSeconds: number;
        kind?: PointKind;
    },
) {
    const effect = pointEffects[name];
    const { point } = play;
    point.side = scored.side;
    point.x = scored.x;
    point.y = scored.y;
    point.z = scored.z;
    point.speed = scored.speed;
    point.ballRadius =
        findBall(world)?.get(BallTrait)?.radius || tuningDefaults.ballRadius;
    point.pauseSeconds = readPointEffectSeconds(
        kind === PointKind.Match ? (readMatch(world)?.winner ?? null) : null,
        readAppliedTuning(world),
    );
    play.name = name;
    play.isStopped = false;
    play.serial += 1;
    //  Noted now, while the match shows the point, and taken by its
    //  view as it draws, by the effect's own age.
    play.hide.atSeconds = atSeconds;
    play.hide.isTaken = effect.ballHideSeconds === null;
    if (!play.hide.isTaken) {
        if (kind === PointKind.Match)
            hideBallAfterPoint(world, atSeconds, Infinity);
        else if (kind === PointKind.Landing)
            hideBallAfterLanding(world, atSeconds);
        else
            hideBallAfterPractice(world, atSeconds, {
                waitsForDraw: kind === PointKind.Lesson,
            });
    }
    return playPointCue(effect.sound, point);
}

/** Each effect's view, by the effect's name: what a point plays, and what
 *  `PointEffectPreview` plays on demand. */
export const pointEffectViews: Record<
    PointEffectName,
    ComponentType<PointEffectViewProps>
> = {
    [PointEffectName.SandFan]: SandFanView,
    [PointEffectName.PearlBloom]: PearlBloomView,
};

/** Written in place by each early landing's speed read. */
const incoming = new Vector3();

/** When the sand fan takes the ball, seconds into its life. */
const fanHideSeconds =
    pointEffects[PointEffectName.SandFan].ballHideSeconds ?? Infinity;
/** The streaks' brightness and how far lifted toward white, and the
 *  grit's gold. */
const streakGlow = 2.4;
const streakHeat = 0;
const gritGold = new Color(0.98, 0.72, 0.34);
/** The gold streaks' light, as bright as the side's. */
const goldGlow = new Color(1, 0.72, 0.3).multiplyScalar(2.4);

/** A copy of each of the fan's cards, for the loading screen to draw once
 *  so a point's first frame builds no pipeline and uploads no sprite. */
export function createSandFanCopies() {
    return createEffectCardMeshes(sandFanCards);
}

/** The sand fan: its cards each frame by `sandFan.ts`'s timeline, and its
 *  particles as it starts. */
function SandFanView({ play }: PointEffectViewProps) {
    const world = useWorld();
    const particles = useParticles();
    const isLow = isLowQuality(useActiveQualityLevel());
    const fan = useMemo(() => {
        return {
            meshes: createEffectCardMeshes(sandFanCards),
            drawn: createSandFanCards(),
            clock: createEffectClock(play),
            //  Each card is built hidden.
            isHidden: true,
            streakColor: new Color(),
        };
    }, [play]);
    useEffect(
        () => () => {
            for (const mesh of fan.meshes) {
                mesh.geometry.dispose();
                mesh.material.dispose();
            }
        },
        [fan],
    );
    useFrame((_state, delta) => {
        const { clock } = fan;
        const name = PointEffectName.SandFan;
        if (tickEffectClock(clock, { play, name, delta }))
            startSandFan(play.point);
        const age = clock.elapsed - clock.startedAt;
        const isCue =
            isPointPlaying(play, name) && takeBallOnCue(world, play, age);
        //  Past its seconds the fan draws nothing, so once its cards are
        //  hidden, an idle frame writes none.
        const isOver = age >= pointEffects[PointEffectName.SandFan].seconds;
        if (isOver && fan.isHidden) return;
        //  A long frame can take the ball after the fan's seconds, and still
        //  draws the flash over it, so the next frame hides the cards.
        fan.isHidden = isOver && !isCue;
        const { point } = play;
        writeSandFanCards(fan.drawn, {
            age,
            point,
            flashAgeLimit: isCue ? fanHideSeconds : Infinity,
        });
        writeEffectCardMeshes(sandFanCards, fan.meshes, {
            drawn: fan.drawn,
            side: point.side,
        });
    });

    function startSandFan(point: Readonly<PlayedPoint>) {
        const count = (counts: { full: number; low: number }) =>
            isLow ? counts.low : counts.full;
        const color = writeSideGlow(
            fan.streakColor,
            point.side,
            streakGlow,
            streakHeat,
        );
        const isAir = isAirPoint(point);
        const at = { x: point.x, y: isAir ? point.y : 0.1, z: point.z };
        const ground = { x: point.x, y: 0.08, z: point.z };
        const streaks = isAir ? readAirStreaks() : readFanStreaks();
        particles.spawn(streaks, {
            at,
            color,
            count: count(fanCounts.streaks),
        });
        particles.spawn(streaks, {
            at,
            color: goldGlow,
            count: count(fanCounts.goldStreaks),
        });
        if (!isAir) {
            particles.spawn(readFanGrit(), {
                at,
                color: gritGold,
                count: count(fanCounts.grit),
            });
            particles.spawn(readFanDust(), {
                at: ground,
                count: count(fanCounts.dust),
            });
        }
        particles.spawn(readRippleGrains(), {
            at: ground,
            count: count(fanCounts.ripple),
        });
    }

    return (
        <>
            {fan.meshes.map((mesh) => (
                <primitive key={mesh.uuid} object={mesh} />
            ))}
        </>
    );
}
