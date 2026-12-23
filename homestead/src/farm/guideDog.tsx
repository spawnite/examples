//  The guide's dog: it leads the player along the way to the goal on
//  every map the guide reaches,
//  sits and waits facing them, shows the dodge at the dummy and says a few
//  words. Every move is a drawn row of its sheet.
import { type RootState, useFrame } from "@react-three/fiber";
import { critterDogGuide } from "@spawnite/assets/sprites";
import dogData from "@spawnite/assets/sprites/critters/critter-dog-guide.json";
import {
    definePixelTexture,
    findNavMeshPoint,
    isInputTaken,
    readTrait,
    useCharacter,
    useHas,
    useInspect,
    useMenu,
    usePixelTexture,
    useWorld,
    type Position,
    type World,
} from "@spawnite/engine";
import {
    createQuery,
    DownedTrait,
    findTimeOfDay,
    HealthTrait,
    Not,
    readEach,
    TransformTrait,
} from "@spawnite/engine/core";
import { EnemyTrait } from "../combat/enemyGroups";
import { HayknotTrait, hayknotVariants } from "../combat/hayknots";
import { useEffect, useMemo, useRef, useState } from "react";
import { type Camera, Group, Mesh, PlaneGeometry, Vector3 } from "three";
import { isNightHour } from "./barn";
import { readPostTraining } from "./postTraining";
import { createGuideCardMaterial, guideCardRenderOrder } from "./GladeCritters";
import type { GroundPoint } from "../combat/swordplay";
import {
    DodgeShowingTrait,
    readShowingPlace,
    ShowingAct,
} from "./dodgeShowing";
import {
    breathe,
    callIn,
    dare,
    DogWay,
    facing,
    handOver,
    hopBack,
    isAirborne,
    isJumpReady,
    isLying,
    isRunOnSide,
    isStrollAct,
    jumpLandsOnStride,
    jumpMetres,
    jumpTuning,
    measureBeats,
    pickAct,
    readArrival,
    readBeat,
    readCowerSide,
    readDeparture,
    readDogWay,
    readDrawn,
    readFromCower,
    readJumpFrame,
    readLyingGreeting,
    readMoodPace,
    readRest,
    readRestAct,
    readRise,
    readScared,
    readSide,
    readStrollAct,
    readWake,
    readWalkFrame,
    restAct,
    seatedActs,
    tremble,
    watchLash,
    type Beat,
    type DogSide,
    type DogAct,
    type StrollAct,
} from "./dogActs";
import { useIsBagOpen } from "./BagPanel";
import { useBook } from "./bookStore";
import {
    DogLine,
    dogLineSeconds,
    sayDogLineAgain,
    type DogLineProps,
} from "./DogLine";
import {
    findFightPlace,
    isFightPlaceKept,
    pickFightPlace,
    type FightEnemy,
    type FightPlaceOptions,
} from "./dogFightPlace";
import {
    isBehindCrown,
    isDogHidden,
    isDogInFrame,
    keepBesidePlayer,
    pullDogCard,
    standBesidePlayer,
} from "./dogSight";
import { DogMood, startMood, updateMood, type MoodState } from "./dogMood";
import { readDogLine } from "./dogLines";
import { DummyTrainingTrait } from "./dummyTraining";
import { farAway, guideDogPlace } from "./gladeBirds";
import { critterPixelsPerMetre } from "./gladeCritterArt";
import { findWalkPoint, readWalk, useGoalWay, type GoalWay } from "./goalWay";
import { GuideStep, readGuideStep } from "./guide";
import { isPlayerOccupied } from "./lostPlayer";
import { SnapButterfly, type SnapFlight } from "./SnapButterfly";
import { faceCamera, setCell, useDisposal } from "./trailCards";
import { findGoalRoute } from "../kits/diorama-village/goalRoute";
import {
    cardPull,
    drawnAcross,
    findSeat,
    isRoomy,
} from "./guide/views/dogSeats";

const scale = 1.3;
/** Texels from a frame's foot to the dog's soles. */
const feetTexels = 2;

/** Metres a frame of the dog spans across, by its name. */
const readDrawnAcross = (name: string) =>
    name.startsWith("jump")
        ? drawnAcross.jump
        : /left|right/.test(name)
          ? drawnAcross.side
          : drawnAcross.facing;

/** Metres ahead it waits at, how near the player comes before it gets up,
 *  how far it then runs on to, how far off it turns back for them, and
 *  how far off it starts over at their side. */
const lead = { first: 5.2, leaveAt: 2.8, next: 7.5, back: 9.5, lost: 15 };
/** Metres ahead along the way the play camera draws it clear over the
 *  player's head, where no spot beside them has room. */
const overFarmerHead = 3.5;
/** Seconds ahead it reads a player who runs at it, the time it takes to
 *  rise and turn, so it is off before they pass. */
const riseAheadSeconds = 0.75;
/** Metres a second at a run, and the metres a second squared it gathers
 *  speed and slows by. */
const pace = { run: 8.5, start: 16, stop: 13, slowest: 1.1 };
/** Metres of ground a frame of a stride covers: the side's eight are one
 *  bound, and the six toward or away are two. */
const metresPerFrame = 0.35;
/** Metres off at which the player's coming sets its tail going. */
const greetReach = 2.8;
/** While a goal with a line stands undone, and the player is neither on
 *  the way nor at something: the seconds before it says the line again,
 *  and before, waiting farther off them than `comeBackFrom` metres, it
 *  runs back to say it `stopAhead` metres ahead of them and leads again. */
const repeat = {
    lineSeconds: 10,
    comeBackSeconds: 10,
    comeBackFrom: 4,
    stopAhead: 1.5,
};
/** Metres off a fallen player's grave it keeps, beside the stone. */
const graveSideMetres = 1;
/** Metres from it at which an enemy scares it, and at which a hurt to the
 *  player does. */
const threatReach = { enemy: 4.5, hurt: 6 };
/** The share of its length a route ahead keeps between its ends to count
 *  as straight for a jump: a navmesh route bends a little even on open
 *  ground. */
const straightShare = 0.9;
/** Enemies standing, which scare it once awake: noticing the player, as
 *  their health bars show. */
//  The guide unmounts the dog for a moment between two goals, so its mood
//  and the step it last saw are kept by the world, past a mount.
const moodMemories = new WeakMap<World, { mood: MoodState; step: GuideStep }>();
function readMoodMemory(world: World) {
    let memory = moodMemories.get(world);
    if (!memory) {
        memory = { mood: startMood(), step: readGuideStep(world) };
        moodMemories.set(world, memory);
    }
    return memory;
}

const standingEnemies = createQuery(
    EnemyTrait,
    HayknotTrait,
    TransformTrait,
    Not(DownedTrait),
);

const dogSheet = definePixelTexture({
    name: "guide-dog",
    map: critterDogGuide,
});
const frames = dogData.frames as Record<
    string,
    { frame: { x: number; y: number; w: number; h: number } }
>;
const cell = frames["down-0"].frame.w;

enum DogMode {
    Run = "run",
    /** Plays the drawn way into its seat, and the drawn way out. */
    Sit = "sit",
    Wait = "wait",
    /** Walks about near its place, then plays an act there. */
    Stroll = "stroll",
    Leave = "leave",
}

const at = new Vector3();
const back = new Vector3();

/** The place the dog keeps at the dummy while the dodge is the goal, and
 *  its act there, or null where it leads along the way. */
function readDummyPlace(world: World) {
    const isLesson =
        readGuideStep(world) === GuideStep.DodgeDummy &&
        !world.get(DummyTrainingTrait)?.isDodgeLanded;
    return isLesson ? readShowingPlace(world) : null;
}

/** Metres left to the goal from which the dog makes for its seat there,
 *  and the seconds between two looks for its own walk. */
const seatFrom = 3;
/** Metres it stops short of a goal with no seat by it. */
const goalClear = 1.2;
const walkSeconds = 0.25;
/** Metres along the way from the post within which a player stands at
 *  it, its bubble down once a cut lands, and past which a player who
 *  stood there has walked off it. */
const postReach = { near: 4, far: 5 };

/** How it passes the time: the seconds it is kept waiting before its long
 *  acts and before it sleeps, by day and by night, the player's speed
 *  toward the goal that holds them back, and its
 *  walk about: metres a second, metres of ground a frame, how far it goes
 *  each time and from its place in all, and how clear it stays of the
 *  player, out of a swing's reach, and of the goal. */
const idle = {
    settleSeconds: 4,
    sleepySeconds: 60,
    nightSleepySeconds: 20,
    closing: 0.6,
    /** Seconds it sleeps by a goal that waits on time before it shifts. */
    restingSleepSeconds: 90,
    strollSpeed: 1.2,
    metresPerFrame: 0.28,
    near: 0.9,
    far: 2.1,
    home: 1.7,
    clearOfPlayer: 1.9,
    clearOfGoal: 1.4,
};

/** Metres over the ground between two points. */
const measureOff = (from: GroundPoint, to: GroundPoint) =>
    Math.hypot(to.x - from.x, to.z - from.z);

/** What a walk about keeps to. */
interface StrollOptions {
    from: Vector3;
    home: Vector3;
    player: GroundPoint;
    goal: GroundPoint;
    /** From what the camera frames toward its eye. */
    back: Vector3;
}

/** A straight walk to a place near `home`, side on since its walk is drawn
 *  so, or null where the three it tries are taken. */
function findStroll(
    world: World,
    { from, home, player, goal, back }: StrollOptions,
) {
    for (let tries = 0; tries < 3; tries += 1) {
        const length = idle.near + Math.random() * (idle.far - idle.near);
        const east = Math.random() < 0.5 ? -length : length;
        const spot = new Vector3(
            from.x + east,
            from.y,
            from.z + (Math.random() - 0.5) * length * 0.7,
        );
        const { point } = findNavMeshPoint(world, spot, { maxDistance: 0.3 });
        if (
            !point ||
            measureOff(point, home) > idle.home ||
            isDogHidden(world, { place: at.copy(point), back }) ||
            !isRoomy(world, at, back)
        )
            continue;
        const walk = readWalk(world, from, [point.x, point.y, point.z]);
        const isStraight =
            findWalkPoint(walk, Infinity, at) < measureOff(from, point) * 1.05;
        const isClear = [0.5, 1].every((share) => {
            at.lerpVectors(from, spot, share);
            return (
                measureOff(player, at) > idle.clearOfPlayer &&
                measureOff(goal, at) > idle.clearOfGoal
            );
        });
        if (isStraight && isClear) return walk;
    }
    return null;
}

/** Where a dog on the way may wait instead of a spot the player cannot see
 *  it at: how near and how far along the way from the player, just inside
 *  where it gets up or turns back for them, and the metres on or back along
 *  the way and off to its side each try moves. An upright phone shows 3.4 m
 *  to each side of the farmer, so a start farther off than `near` would
 *  leave no spot beside them with the whole dog in the frame. */
const seenStand = {
    near: lead.leaveAt + 0.1,
    far: lead.back - 0.5,
    step: 0.75,
    sides: [0, -1.2, 1.2, -2.4, 2.4, -3.6, 3.6, -4.8, 4.8],
};

/** How well a spot on the way shows the dog, worst first. */
enum StandSight {
    /** A tree's crown hides it. */
    BehindCrown,
    /** The frame cuts the dog off, or leaves it out. */
    OutOfFrame,
    /** A solid may cover part of it. */
    BehindSolid,
    Clear,
}

/** How well the dog at `place` shows, from where the camera looks now, and
 *  from where it looks once the player has come up to the dog. */
function readStandSight(world: World, place: Vector3, camera: Camera) {
    const isSeen = (isHidden: typeof isDogHidden) =>
        !isHidden(world, {
            place,
            back: back.subVectors(camera.position, place),
        }) &&
        !isHidden(world, {
            place,
            back: camera.getWorldDirection(back).negate(),
        });
    if (!isSeen(isBehindCrown)) return StandSight.BehindCrown;
    if (!isDogInFrame(place, camera)) return StandSight.OutOfFrame;
    return isSeen(isDogHidden) ? StandSight.Clear : StandSight.BehindSolid;
}

/** What `findSeenStand` takes: the way, the spot the dog makes for, the
 *  metres along the way it stands at and the most the dog may take, the
 *  camera, and the place it took on the last look, or null. */
interface SeenStandOptions {
    way: GoalWay;
    first: Vector3;
    ahead: number;
    most: number;
    camera: Camera;
    last: Vector3 | null;
}

/** Where by the way the dog waits in place of `first`, a spot the player
 *  cannot see it whole at: the nearest clear one, or the last it took while
 *  that serves, else the one that shows it best. Null where no spot shows
 *  it better than `first`. */
function findSeenStand(
    world: World,
    { way, first, ahead, most, camera, last }: SeenStandOptions,
) {
    let bestSight = readStandSight(world, first, camera);
    if (bestSight === StandSight.Clear) return null;
    const far = Math.min(seenStand.far, most);
    //  Read as the waiting dog reads it, so it never gets up at once from
    //  a spot a bend in the way brings nearer.
    const isKept = (place: Vector3) => {
        const own = findOnWay(way, place);
        return own >= seenStand.near && own <= far;
    };
    if (
        last &&
        isKept(last) &&
        readStandSight(world, last, camera) >= StandSight.BehindSolid
    )
        return last;
    const tries: { metres: number; side: number; off: number }[] = [];
    for (let metres = seenStand.near; metres <= far; metres += seenStand.step)
        for (const side of seenStand.sides)
            tries.push({ metres, side, off: Math.hypot(metres - ahead, side) });
    tries.sort((one, other) => one.off - other.off);
    let best: Vector3 | null = null;
    //  Its own, since `findOnWay` writes into `probe`.
    const spot = new Vector3();
    for (const { metres, side } of tries) {
        const heading = way.readAt(metres, spot);
        spot.x += Math.cos(heading) * side;
        spot.z -= Math.sin(heading) * side;
        const { point } = findNavMeshPoint(world, spot, { maxDistance: 0.3 });
        if (!point) continue;
        spot.copy(point);
        //  Before the costlier reads: out of the frame it shows no better.
        if (bestSight >= StandSight.OutOfFrame && !isDogInFrame(spot, camera))
            continue;
        if (!isKept(spot)) continue;
        const sight = readStandSight(world, spot, camera);
        if (sight <= bestSight) continue;
        bestSight = sight;
        best = spot.clone();
        if (sight === StandSight.Clear) break;
    }
    return best;
}

/** The dog that leads the player to the guide's goal `target`, on every
 *  map. */
export function GuideDog({
    target,
    line,
    repeatsLine,
    isPostLesson,
    isResting,
}: GuideDogProps) {
    const world = useWorld();
    const character = useCharacter();
    const readWay = useGoalWay(target);
    const isGrave = useHas(character, DownedTrait);
    const isBagOpen = useIsBagOpen();
    const isBookOpen = useBook((state) => state.isOpen);
    const isMenuOpen = useMenu((state) => state.open);
    const { map } = usePixelTexture(dogSheet);
    const across = (cell / critterPixelsPerMetre) * scale;
    const card = useMemo(
        () =>
            Object.assign(
                new Mesh(
                    new PlaneGeometry(across, across),
                    createGuideCardMaterial(map, 0.6),
                ),
                { renderOrder: guideCardRenderOrder },
            ),
        [map, across],
    );
    useDisposal(card.geometry, card.material);
    useEffect(() => () => void Object.assign(guideDogPlace, farAway), []);
    const shadow = useRef<Mesh>(null);
    const head = useRef<Group>(null);
    const flown = useRef<SnapFlight | null>(null);
    const state = useRef({
        mode: DogMode.Run,
        since: 0,
        /** Where it stands, and metres from the goal it leads to. */
        place: new Vector3(Infinity, 0, 0),
        to: 0,
        speed: 0,
        covered: 0,
        /** The walk it runs, the metres of it gone, and when it was asked. */
        walk: [new Vector3()] as readonly Vector3[],
        gone: 0,
        walkedAt: -Infinity,
        /** Its seat by the goal it was found for. */
        goal: "",
        seat: null as Vector3 | null,
        /** Where it makes for on the way while the player cannot see it whole
         *  at the spot it would wait at. */
        seenStand: null as Vector3 | null,
        /** The canvas its last run chose a stop for. */
        size: null as RootState["size"] | null,
        way: DogWay.Up,
        act: breathe,
        actAt: 0,
        lastAct: null as DogAct | null,
        /** The act it got up for, and the walk to where it plays it. */
        strollAct: null as StrollAct | null,
        departure: breathe,
        /** Where it first sat, and since when. */
        home: new Vector3(),
        settledAt: 0,
        isNear: false,
        isWon: false,
        /** Whether the showing moves it, from its mark to the end. */
        isLed: false,
        /** Metres the player had left, and those a second they close. */
        metresLeft: 0,
        closing: 0,
        /** The frame it drew last. */
        frame: "",
        /** The player's health it last saw. */
        health: Infinity,
        /** Metres a second the player moves off from the goal, eased. */
        opening: 0,
        /** Metres into a running jump, or -1, and when the last began. */
        jump: -1,
        jumpedAt: -Infinity,
        /** The side a jump took off on, which it lands on whatever the
         *  way does meanwhile. */
        jumpSide: firstSide,
        isCowering: false,
        /** The place east of the last enemy that scared it, while the
         *  fear lasts. */
        threatX: null as number | null,
        /** The side it cowers toward, kept through the crouch. */
        cowerSide: firstSide,
        /** The place it keeps while an enemy is awake, or null, and
         *  when it may next look for a better one, where the last look
         *  found none clear. */
        fightPlace: null as Vector3 | null,
        fightLookAt: -Infinity,
        /** Its place beside a fallen player's grave, until they stand. */
        graveSide: null as Vector3 | null,
        /** The step its goal's line was last said or held back for, and
         *  since when; whether it runs back to say it at the player's
         *  side, and when it last did. */
        step: null as GuideStep | null,
        quietSince: -Infinity,
        isComingBack: false,
        toldAt: -Infinity,
        /** Whether the player stands at the post through its lesson,
         *  whether they swing there, and whether it owes them its line for
         *  walking off from it. */
        isAtPost: false,
        isSwinging: false,
        isLineOwed: false,
        /** The step whose line it came back to tell, and whether the player
         *  set off while it told it, which keeps that telling hidden. */
        toldStep: null as GuideStep | null,
        isSetOff: false,
        /** Whether it rested by a goal that waits, as of the last frame. */
        wasResting: false,
    });
    const [isSwinging, setIsSwinging] = useState(false);
    const [isSetOff, setIsSetOff] = useState(false);
    useInspect("guide-dog", () => ({
        mode: state.current.mode,
        frame: state.current.frame,
        mood: readMoodMemory(world).mood.mood,
        place: state.current.place.toArray(),
    }));
    useFrame(({ camera, size }) => {
        const way = readWay();
        const held = state.current;
        const mark = readDummyPlace(world);
        const showing = world.get(DodgeShowingTrait);
        card.visible = !!way;
        if (shadow.current) shadow.current.visible = card.visible;
        if (!way || !showing) return;
        const begin = (mode: DogMode) => {
            held.mode = mode;
            held.since = way.seconds;
            held.jump = -1;
        };
        const playAct = (act: readonly Beat[]) => {
            held.act = act;
            held.actAt = way.seconds;
        };
        /** Into its seat, its place from here on. */
        const settle = () => {
            begin(DogMode.Wait);
            held.home.copy(held.place);
            held.settledAt = way.seconds;
            held.strollAct = null;
            //  Where its walk ended, a little off the place on the navmesh,
            //  but for a grave's side, which a sit begun before the fall
            //  must not move.
            if (held.fightPlace !== held.graveSide)
                held.fightPlace?.copy(held.place);
        };
        const playStrollAct = () => {
            if (!held.strollAct) return;
            begin(DogMode.Wait);
            playAct(readStrollAct(held.strollAct, held.way));
            if (held.strollAct === "snap")
                flown.current = {
                    at: held.place.clone(),
                    side: held.way === DogWay.Left ? -1 : 1,
                    seconds: 0,
                };
            held.strollAct = null;
        };
        const startRun = () => {
            const isBack = findOnWay(way, held.place) > lead.back;
            held.to = Math.max(
                way.length - (isBack ? lead.first : lead.next),
                0,
            );
            held.speed = 0;
            held.walkedAt = -Infinity;
            begin(DogMode.Run);
        };
        const readFrame = () => {
            const since = (way.seconds - held.since) * 1000;
            switch (held.mode) {
                case DogMode.Run:
                    return held.jump >= 0
                        ? readJumpFrame(held.jumpSide, held.jump)
                        : isMoodWalking(mood, held)
                          ? readWalkFrame(
                                mood,
                                held.way,
                                Math.floor(held.covered / idle.metresPerFrame),
                            )
                          : readStride(held.way, held.covered);
                case DogMode.Sit:
                    return readBeat(readArrival(held.way), since);
                case DogMode.Leave:
                    return readBeat(held.departure, since);
                case DogMode.Stroll:
                    return readWalkFrame(
                        mood,
                        held.way,
                        Math.floor(held.covered / idle.metresPerFrame),
                    );
                case DogMode.Wait:
                    return readBeat(
                        held.act,
                        (way.seconds - held.actAt) * 1000,
                    );
            }
        };
        const distance = held.place.distanceTo(way.feet);
        //  A spot it takes by the player keeps beside them on the screen,
        //  never drawn over them.
        const beside = {
            feet: way.feet,
            camera,
            across: drawnAcross.side,
            pull: cardPull,
        };
        //  By its place, since one goal comes as more than one array, and
        //  by the lesson, which moves its seat.
        const goal = `${target.join()} ${!!isPostLesson} ${!!isResting}`;
        if (held.goal !== goal) {
            held.goal = goal;
            held.quietSince = way.seconds;
            held.isComingBack = false;
            held.seat = findSeat(world, {
                goal: target,
                feet: way.feet,
                back: camera.getWorldDirection(back).negate(),
                isPostLesson,
                isResting,
            });
        }
        const { seat } = held;
        //  The goal it slept by gives: up at once, whether it then stays
        //  by the goal or leads on, since a seat it keeps would leave it
        //  asleep through the rest of its long sleep.
        if (held.wasResting && !isResting && held.mode === DogMode.Wait)
            playAct(readWake(held.frame) ?? breathe);
        held.wasResting = !!isResting;
        //  Once a cut lands at the post the dog has said its line, and the
        //  post's own call and count guide the swings: its bubble would
        //  cover them. A player who walks off before the lesson is done
        //  hears it again, once a line may be said, since a thought holds
        //  every line.
        const isAtPostNow =
            !!isPostLesson &&
            way.length < (held.isAtPost ? postReach.far : postReach.near);
        if (isAtPostNow !== held.isAtPost) {
            held.isAtPost = isAtPostNow;
            held.isLineOwed = !isAtPostNow && !!isPostLesson;
        }
        const isSwingingNow =
            isAtPostNow && readPostTraining(world).chainCuts > 0;
        if (isSwingingNow !== held.isSwinging) {
            held.isSwinging = isSwingingNow;
            setIsSwinging(isSwingingNow);
        }
        if (held.isLineOwed && readDogLine(world) !== null) {
            held.isLineOwed = false;
            sayDogLineAgain(world);
        }
        if (way.deltaSeconds > 0) {
            //  Eased, so a route that changes side reads as no run.
            const closed = (held.metresLeft - way.length) / way.deltaSeconds;
            held.closing +=
                (Math.min(Math.max(closed, 0), pace.run) - held.closing) *
                Math.min(way.deltaSeconds * 8, 1);
            held.opening +=
                (Math.min(Math.max(-closed, 0), pace.run) - held.opening) *
                Math.min(way.deltaSeconds * 8, 1);
            held.metresLeft = way.length;
        }
        const step = readGuideStep(world);
        //  Come back and telling its line, it stands on the player's way to
        //  the goal: a player who sets off walks past it, and its bubble
        //  would stand over their character. The line has been said, so
        //  that telling hides for the rest of its seconds, as the dog gets
        //  up to lead on, even where the player stops again. Another step's
        //  line is another telling.
        const isSetOffNow =
            way.seconds - held.toldAt < dogLineSeconds &&
            held.toldStep === step &&
            (held.isSetOff || held.closing > idle.closing);
        if (isSetOffNow !== held.isSetOff) {
            held.isSetOff = isSetOffNow;
            setIsSetOff(isSetOffNow);
        }
        const health = character
            ? (readTrait(character, HealthTrait)?.current ?? Infinity)
            : Infinity;
        //  A hurt counts away from the dummy alone, whose lash the lesson
        //  wants the player to meet.
        let isThreatened =
            !mark && health < held.health && distance < threatReach.hurt;
        let nearestThreat: number = threatReach.enemy;
        readEach(world, standingEnemies, ([, knot, transform]) => {
            const off = measureOff(transform.position, held.place);
            if (!knot.isNoticing || off >= nearestThreat) return;
            nearestThreat = off;
            held.threatX = transform.position.x;
            isThreatened = true;
        });
        const memory = readMoodMemory(world);
        const mood = updateMood(
            memory.mood,
            {
                isStepWon: step !== memory.step,
                awaySpeed: held.opening,
                isThreatened,
            },
            way.seconds,
        );
        if (mood !== DogMood.Scared) held.threatX = null;
        memory.step = step;
        held.health = health;
        const fight = mark ? null : readFight(world, way.feet);
        //  A dog not yet placed, or lost behind, stands for the fight at
        //  the player, which the catch-up below brings it to.
        //  Resting, it keeps its place however far off the player goes.
        const isLost =
            !(distance <= lead.lost) &&
            !(isResting && Number.isFinite(held.place.x));
        const stand = isLost ? way.feet : held.place;
        if (!fight) {
            held.fightPlace = null;
            held.fightLookAt = -Infinity;
        } else if (
            isLost ||
            !isFightPlaceKept(fight, held.fightPlace ?? stand)
        ) {
            if (isLost || way.seconds >= held.fightLookAt) {
                const found = findFightPlace(fight, stand);
                //  Where none is clear, it looks again a little later
                //  rather than reading the navmesh each frame.
                if (!found?.isClear)
                    held.fightLookAt = way.seconds + fightLookSeconds;
                const picked = pickFightPlace(fight, found, held.fightPlace);
                //  Where nothing round the player is free and reachable,
                //  it stays where it stands.
                if (!picked) held.fightPlace = stand.clone();
                else if (picked !== held.fightPlace)
                    held.fightPlace = new Vector3(picked.x, stand.y, picked.z);
            }
        } else held.fightPlace ??= stand.clone();
        //  A fallen player can follow nowhere, so it keeps by their grave
        //  as by a fight, on its own side of it, until they stand.
        if (character?.has(DownedTrait))
            held.fightPlace = held.graveSide ??= findGraveSide(
                world,
                way.feet,
                held.place,
            );
        else held.graveSide = null;
        const { fightPlace } = held;
        //  The goal's line again, while the player has not done it: from
        //  where it waits beside them, or at their side from away. Never
        //  while they are on the way, at something, fallen or in a window.
        const isAgainHeld =
            !repeatsLine ||
            !!isResting ||
            readDogLine(world) === null ||
            !character ||
            !!isGrave ||
            isBagOpen ||
            isBookOpen ||
            isMenuOpen ||
            isInputTaken() ||
            held.closing > idle.closing ||
            isPlayerOccupied(world, character);
        const quiet = way.seconds - held.quietSince;
        //  A player at the post is never away: the dog says its line from
        //  its seat there, never running back across the lesson.
        const isAway =
            !mark &&
            !fightPlace &&
            !held.isAtPost &&
            distance > repeat.comeBackFrom;
        if (held.step !== step || isAgainHeld) {
            held.step = step;
            held.quietSince = way.seconds;
            held.isComingBack = false;
        } else if (!isAway && quiet >= repeat.lineSeconds) {
            held.quietSince = way.seconds;
            sayDogLineAgain(world);
        } else if (
            isAway &&
            quiet >= repeat.comeBackSeconds &&
            (held.mode === DogMode.Wait || held.mode === DogMode.Stroll)
        ) {
            held.quietSince = way.seconds;
            held.isComingBack = true;
        }
        if (isLost) {
            //  In a fight, straight onto its place, never on the way to
            //  the enemy.
            if (fightPlace) held.place.copy(fightPlace);
            else {
                way.readAt(0.9, held.place);
                if (!keepBesidePlayer(world, held.place, beside))
                    way.readAt(overFarmerHead, held.place);
            }
            held.to = Math.max(way.length - lead.first, 0);
            held.speed = 0;
            held.walkedAt = -Infinity;
            begin(DogMode.Run);
        }
        const isShowing = !!mark && showing.act !== ShowingAct.None;
        //  The showing moves it by itself once it stands at its mark.
        held.isLed =
            isShowing && (held.isLed || measureOff(mark, held.place) < 0.4);
        let frame: string;
        if (isShowing && held.isLed) {
            held.place.x = mark.x;
            held.place.z = mark.z;
            const milliseconds = showing.seconds * 1000;
            const isOut = showing.act === ShowingAct.RunOut;
            const isRunning = isOut || showing.act === ShowingAct.RunIn;
            held.way = isOut ? DogWay.Left : DogWay.Right;
            if (isRunning) held.covered += 6 * way.deltaSeconds;
            frame = isRunning
                ? readStride(held.way, held.covered)
                : showing.act === ShowingAct.Call
                  ? readBeat(callIn, milliseconds)
                  : showing.act === ShowingAct.Dare
                    ? readBeat(dare, milliseconds % measureBeats(dare))
                    : showing.act === ShowingAct.HopBack
                      ? readBeat(hopBack, milliseconds)
                      : showing.act === ShowingAct.HandOver
                        ? readBeat(handOver, milliseconds)
                        : readBeat(watchLash, milliseconds);
            //  It goes on sitting where the showing leaves it.
            if (isOut) begin(DogMode.Run);
            else settle();
            playAct(breathe);
        } else {
            const milliseconds = (way.seconds - held.since) * 1000;
            const isWon = !!world.get(DummyTrainingTrait)?.isDodgeLanded;
            if (held.mode === DogMode.Run) {
                held.size = size;
                //  At the dummy its mark, by the goal its seat, and on
                //  the way a point ahead of the player, never far past
                //  them, such as when the goal moves on while it runs.
                //  It runs on while they run, so they never overtake it.
                const isFollowed = held.closing > idle.closing;
                held.to = Math.max(
                    isFollowed ? 0 : held.to,
                    way.length - lead.next,
                    //  Short of a goal with no seat by it.
                    seat ? 0 : goalClear,
                );
                const isLooking = way.seconds - held.walkedAt >= walkSeconds;
                if (fightPlace) ahead.copy(fightPlace);
                else if (mark && way.length < lead.back)
                    ahead.set(mark.x, mark.y, mark.z);
                else if (held.isComingBack) {
                    //  Level with the player, to the goal's side, else a
                    //  step ahead of them on the way.
                    const isBeside = standBesidePlayer(
                        world,
                        ahead.copy(held.place),
                        { ...beside, toward: goalPoint.set(...target) },
                    );
                    if (!isBeside) way.readAt(repeat.stopAhead, ahead);
                    if (!isBeside && !keepBesidePlayer(world, ahead, beside))
                        way.readAt(overFarmerHead, ahead);
                } else {
                    const isSeatDue =
                        seat &&
                        (isResting ||
                            (held.to < seatFrom &&
                                //  Never a seat it would get up from at
                                //  once, as a seated dog does for a player
                                //  this far back.
                                way.length <= lead.back));
                    if (isSeatDue) ahead.copy(seat);
                    else {
                        way.readAt(way.length - held.to, ahead);
                        ahead.y = way.readGround(ahead.x, ahead.z);
                    }
                    if (isSeatDue && (isResting || isDogInFrame(seat, camera)))
                        held.seenStand = null;
                    else if (isLooking)
                        held.seenStand = findSeenStand(world, {
                            way,
                            first: ahead,
                            ahead: way.length - held.to,
                            most: way.length - (seat ? 0 : goalClear),
                            camera,
                            last: held.seenStand,
                        });
                    if (held.seenStand) ahead.copy(held.seenStand);
                }
                if (isLooking) {
                    held.walk = readWalk(world, held.place, ahead.toArray());
                    held.walkedAt = way.seconds;
                    held.gone = 0;
                }
                const left = findWalkPoint(held.walk, Infinity, at) - held.gone;
                //  Slowing into its mood's pace, such as fear met mid-run.
                const top = readMoodPace(mood, held.way) ?? pace.run;
                const gathered =
                    held.speed > top
                        ? Math.max(
                              top,
                              held.speed - pace.stop * way.deltaSeconds,
                          )
                        : Math.min(
                              held.speed + pace.start * way.deltaSeconds,
                              top,
                          );
                held.speed = Math.max(
                    Math.min(
                        gathered,
                        Math.sqrt(2 * pace.stop * Math.max(left, 0)),
                    ),
                    pace.slowest,
                );
                const stride = Math.min(
                    held.speed * way.deltaSeconds,
                    Math.max(left, 0),
                );
                held.gone += stride;
                findWalkPoint(held.walk, held.gone, held.place);
                findWalkPoint(held.walk, held.gone + 0.4, at);
                if (left > 0.3)
                    held.way = readDogWay(
                        at.x - held.place.x,
                        at.z - held.place.z,
                    );
                const strideBefore = readStrideIndex(held.covered);
                held.covered += stride;
                if (held.jump >= 0) {
                    held.jump += stride;
                    if (held.jump >= jumpMetres) {
                        held.jump = -1;
                        held.covered = readLanding(held.covered);
                    }
                } else if (
                    !fightPlace &&
                    readStrideIndex(held.covered) === 0 &&
                    strideBefore !== 0 &&
                    isJumpReady({
                        way: held.way,
                        speed: held.speed,
                        clearMetres: readClearAhead(held, left - stride),
                        sinceJumpSeconds: way.seconds - held.jumpedAt,
                        roll: Math.random(),
                        mood,
                    })
                ) {
                    held.jump = 0;
                    held.jumpedAt = way.seconds;
                    held.jumpSide = readSide(held.way);
                }
                if (left <= 0.02) {
                    if (held.isComingBack) {
                        held.isComingBack = false;
                        held.toldAt = held.quietSince = way.seconds;
                        held.toldStep = step;
                        held.isSetOff = false;
                        setIsSetOff(false);
                        sayDogLineAgain(world);
                    }
                    begin(DogMode.Sit);
                }
            } else if (held.mode === DogMode.Sit) {
                if (milliseconds >= measureBeats(readArrival(held.way))) {
                    settle();
                    playAct(breathe);
                    held.isNear = false;
                }
            } else if (held.mode === DogMode.Leave) {
                if (milliseconds >= measureBeats(held.departure)) startRun();
            } else {
                const isNear = distance < greetReach;
                const own = findOnWay(way, held.place);
                const isSeated = seat
                    ? measureOff(seat, held.home) < 0.6
                    : way.length - own < 1.5;
                if (held.mode === DogMode.Stroll) {
                    const stride = idle.strollSpeed * way.deltaSeconds;
                    const end = findWalkPoint(held.walk, Infinity, at);
                    held.gone = Math.min(held.gone + stride, end);
                    held.covered += stride;
                    findWalkPoint(held.walk, held.gone, held.place);
                    if (held.gone >= end) playStrollAct();
                } else if (held.graveSide) {
                    if (held.act !== graveLie) {
                        //  Already lying down on its own, it goes on from
                        //  where it is rather than sitting up to begin.
                        const into =
                            held.act === seatedActs.lie
                                ? Math.min(
                                      way.seconds - held.actAt,
                                      measureBeats(graveLie) / 1000,
                                  )
                                : 0;
                        playAct(graveLie);
                        held.actAt -= into;
                    }
                } else if (mood === DogMood.Scared && !held.isCowering) {
                    const side = readCowerSide(
                        held.threatX,
                        held.place.x,
                        held.way,
                    );
                    const scared = readScared(held.frame, side);
                    if (scared) {
                        held.isCowering = true;
                        held.cowerSide = side;
                        held.way = side;
                        held.strollAct = null;
                        playAct(scared);
                    }
                } else if (mood !== DogMood.Scared && held.isCowering) {
                    held.isCowering = false;
                    playAct(readFromCower(held.cowerSide));
                } else if (isWon && !held.isWon) playAct(seatedActs.call);
                else if (
                    mood === DogMood.Happy &&
                    held.act === breathe &&
                    (memory.mood.since === way.seconds ||
                        memory.mood.wonAt === way.seconds)
                )
                    playAct(seatedActs.wag);
                else if (isNear && !held.isNear && held.act === breathe)
                    playAct(seatedActs.wag);
                else if (
                    isNear &&
                    !held.isNear &&
                    !isResting &&
                    isLying(held.frame)
                )
                    playAct(
                        readLyingGreeting(held.frame, Math.random) ?? breathe,
                    );
                else if (
                    (way.seconds - held.actAt) * 1000 >=
                    measureBeats(held.act)
                ) {
                    if (held.isCowering)
                        playAct(facing(tremble, held.cowerSide));
                    else if (isResting && isSeated && !fightPlace) {
                        const off = readOffWay(way, held.place, own);
                        held.way =
                            off === DogWay.Right ? DogWay.Right : DogWay.Left;
                        playAct(
                            readRestAct(
                                readRest({
                                    isSleepy: true,
                                    roll: Math.random,
                                    sleepSeconds: idle.restingSleepSeconds,
                                }),
                                held.way,
                            ),
                        );
                    } else if (held.strollAct) {
                        if (held.walk.length > 1) begin(DogMode.Stroll);
                        else playStrollAct();
                    } else if (held.act !== breathe || mood === DogMood.Sad)
                        playAct(breathe);
                    else {
                        const waited = way.seconds - held.settledAt;
                        const isNight = isNightHour(findTimeOfDay(world) ?? 12);
                        const act = pickAct({
                            last: held.lastAct,
                            //  Never at the dummy, whose mark is its own.
                            isSettled:
                                !mark &&
                                !fightPlace &&
                                held.closing < idle.closing &&
                                way.seconds - held.settledAt >
                                    idle.settleSeconds,
                            isFar: !isNear && !mark && !fightPlace,
                            canRest: !!seat && isSeated,
                            roll: Math.random(),
                        });
                        held.lastAct = act;
                        if (isStrollAct(act)) {
                            //  By the post it keeps its seat, whose side
                            //  keeps its bubble off the post's marker.
                            const stroll = isPostLesson
                                ? null
                                : findStroll(world, {
                                      from: held.place,
                                      home: held.home,
                                      player: way.feet,
                                      goal: { x: target[0], z: target[2] },
                                      back: camera
                                          .getWorldDirection(back)
                                          .negate(),
                                  });
                            held.walk = stroll ?? [held.place.clone()];
                            held.gone = 0;
                            const end = held.walk[held.walk.length - 1];
                            held.way =
                                end.x > held.place.x
                                    ? DogWay.Right
                                    : DogWay.Left;
                            held.strollAct = act;
                            playAct(readRise(held.way));
                        } else if (act === restAct) {
                            //  Side on to the way it will run off, so it is
                            //  up and off without a turn.
                            const off = readOffWay(way, held.place, own);
                            held.way =
                                off === DogWay.Right
                                    ? DogWay.Right
                                    : DogWay.Left;
                            const rest = readRest({
                                isSleepy:
                                    waited >
                                    (isNight
                                        ? idle.nightSleepySeconds
                                        : idle.sleepySeconds),
                                roll: Math.random,
                            });
                            playAct(readRestAct(rest, held.way));
                        } else playAct(seatedActs[act]);
                    }
                }
                held.isNear = isNear;
                const isAtMark = mark && measureOff(mark, held.place) < 0.4;
                const isReached =
                    own - held.closing * riseAheadSeconds < lead.leaveAt;
                //  Back at the player's side, it stays while its line does,
                //  unless they set off.
                const isTelling =
                    way.seconds - held.toldAt < dogLineSeconds &&
                    held.closing <= idle.closing;
                //  A phone turned since its run can leave its stop outside the
                //  new frame. The next run takes the new size, so it gets up
                //  once for each turn.
                const isTurnedOut =
                    held.size !== size && !isDogInFrame(held.place, camera);
                //  At once to its mark, where the showing starts.
                const isOff = fightPlace
                    ? measureOff(fightPlace, held.place) > 0.3
                    : isResting
                      ? !isSeated
                      : mark
                        ? !isAtMark && (isReached || way.length < lead.back)
                        : held.isComingBack ||
                          (!isTelling &&
                              (isTurnedOut ||
                                  (isSeated
                                      ? way.length > lead.back
                                      : own > lead.back || isReached)));
                if (isOff) {
                    const off = fightPlace
                        ? readDogWay(
                              fightPlace.x - held.place.x,
                              fightPlace.z - held.place.z,
                          )
                        : held.isComingBack
                          ? readDogWay(
                                way.feet.x - held.place.x,
                                way.feet.z - held.place.z,
                            )
                          : isResting && seat
                            ? readDogWay(
                                  seat.x - held.place.x,
                                  seat.z - held.place.z,
                              )
                            : readOffWay(way, held.place, own);
                    const departure = readDeparture(readFrame(), off);
                    if (departure) {
                        held.isCowering = false;
                        held.way = off;
                        held.departure = departure;
                        held.strollAct = null;
                        if (departure.length > 0) begin(DogMode.Leave);
                        else startRun();
                    }
                }
            }
            held.isWon = isWon;
            frame = readFrame();
        }
        held.frame = frame;
        const { place } = held;
        //  Near its own walk's height, so a deck the player is off still
        //  carries it.
        place.y = way.readGround(place.x, place.z, place.y);
        guideDogPlace.x = place.x;
        guideDogPlace.z = place.z;
        const { name, isMirrored } = readDrawn(frame);
        const { x, y: top, w, h } = frames[name].frame;
        shadow.current?.position.set(place.x, place.y + 0.03, place.z);
        shadow.current?.scale.setScalar(isAirborne(name) ? 0.72 : 1);
        head.current?.position.copy(place);
        const texel = scale / critterPixelsPerMetre;
        card.scale.set(w / cell, h / cell, 1);
        //  Up the card from its paws, which stand on the dog's floor
        //  where the camera's tilt would draw them forward of it.
        card.position
            .set(0, (h / 2 - feetTexels) * texel, 0)
            .applyQuaternion(camera.quaternion)
            .add(place);
        pullDogCard(world, card.position, {
            place,
            eye: camera.position,
            back: camera.getWorldDirection(back).negate(),
            metres: cardPull,
            across: readDrawnAcross(name),
        });
        faceCamera(card, camera);
        setCell(
            card.geometry,
            { width: dogData.meta.size.w, height: dogData.meta.size.h },
            {
                x: isMirrored ? x + w : x,
                y: top,
                width: isMirrored ? -w : w,
                height: h,
            },
        );
    });
    return (
        <>
            <primitive object={card} />
            <mesh ref={shadow} rotation-x={-Math.PI / 2}>
                <circleGeometry args={[0.36, 12]} />
                <meshBasicMaterial
                    color="#1a1410"
                    transparent
                    opacity={0.35}
                    depthWrite={false}
                />
            </mesh>
            <group ref={head}>
                <DogLine
                    line={isGrave || isSwinging || isSetOff ? null : line}
                />
            </group>
            <SnapButterfly flown={flown} />
        </>
    );
}

/** A run's frame for the metres covered, so its paws keep to the ground. */
function readStride(way: DogWay, covered: number) {
    const isSide = way === DogWay.Left || way === DogWay.Right;
    const index = Math.floor(covered / metresPerFrame) % (isSide ? 8 : 6);
    return `run-${way}-${index}`;
}

/** The run's frame index for the metres covered. */
const readStrideIndex = (covered: number) =>
    Math.floor(covered / metresPerFrame) % 8;

/** Metres covered where a running jump lands: the start of the stride it
 *  was in, on to the frame the landing goes on into. */
const readLanding = (covered: number) =>
    Math.floor(covered / (8 * metresPerFrame)) * 8 * metresPerFrame +
    jumpLandsOnStride * metresPerFrame;

/** Metres of straight way ahead of a running dog, or none where its walk
 *  bends before a jump and the clear ground after it, so it never jumps
 *  into a turn. */
function readClearAhead(
    held: {
        walk: readonly Vector3[];
        gone: number;
        place: Vector3;
        way: DogWay;
    },
    left: number,
) {
    const reach = jumpMetres + jumpTuning.clearBeyond;
    if (left < reach) return 0;
    for (const [index, point] of jumpPoints.entries())
        findWalkPoint(
            held.walk,
            held.gone + (reach * index) / (jumpPoints.length - 1),
            point,
        );
    const isStraight =
        measureOff(held.place, jumpPoints[jumpPoints.length - 1]) >=
            reach * straightShare &&
        isRunOnSide(jumpPoints, readSide(held.way));
    return isStraight ? left : 0;
}

/** Points along the walk a jump would cover, each stretch between them
 *  checked for a turn. */
/** The side its jump and its cower start from, before it has run. */
const firstSide: DogSide = DogWay.Left;

const jumpPoints = Array.from({ length: 9 }, () => new Vector3());

/** Times its mood's pace it may still run at with its mood walk showing,
 *  so slowing from a run shows the run until it nears a walk. */
const moodWalkFrom = 1.5;

/** Whether its mood walk shows on its way: in a mood it walks in, side
 *  on, and near that walk's pace. */
function isMoodWalking(mood: DogMood, held: { way: DogWay; speed: number }) {
    const top = readMoodPace(mood, held.way);
    return top !== null && held.speed <= top * moodWalkFrom;
}

/** The way it runs off from `place`, `own` metres along the way: back
 *  toward a player who has fallen far behind, and on ahead otherwise. */
function readOffWay(way: GoalWay, place: Vector3, own: number) {
    way.readAt(own + (own > lead.back ? -0.8 : 0.8), at);
    return readDogWay(at.x - place.x, at.z - place.z);
}

/** Metres along the way from the player to the point of it nearest
 *  `place`. */
function findOnWay(way: GoalWay, place: Vector3) {
    let nearest = 0;
    let least = Infinity;
    const end = Math.min(way.length, lead.lost);
    for (let ahead = 0; ahead <= end; ahead += 0.25) {
        way.readAt(ahead, probe);
        const off = Math.hypot(probe.x - place.x, probe.z - place.z);
        if (off < least) {
            least = off;
            nearest = ahead;
        }
    }
    return nearest;
}
const probe = new Vector3();
const ahead = new Vector3();
/** The goal, where the dog come back stands to the player's side of. */
const goalPoint = new Vector3();

/** Seconds between two looks for a place in a fight where the last
 *  found none clear. */
const fightLookSeconds = 0.5;

/** Down by a fallen player's grave: the lie's way down, its last frame
 *  held until the player stands and it gets up to lead. */
const graveLie = seatedActs.lie.slice(0, 6);

/** A spot beside a fallen player's grave on the dog's side of it, on the
 *  navmesh where one is near. */
function findGraveSide(world: World, grave: Vector3, from: Vector3) {
    const side = from.x < grave.x ? -1 : 1;
    const spot = new Vector3(
        grave.x + side * graveSideMetres,
        grave.y,
        grave.z,
    );
    const found = findNavMeshPoint(world, spot, { maxDistance: 2 }).point;
    return found ? new Vector3(found.x, grave.y, found.z) : spot;
}

const fightEnemies: FightEnemy[] = [];
const fight: FightPlaceOptions = {
    player: { x: 0, z: 0 },
    enemies: fightEnemies,
    isFree: () => false,
    isReachable: () => false,
};

/** Metres past an enemy's notice the player may come before the dog
 *  hangs back, so it never runs on into the enemy's reach to sit by it,
 *  only to walk back past it as it wakes. */
const wakeAhead = 2.5;

/** The fight round the player at `feet`: every enemy awake, noticing the
 *  player as its health bar shows, or about to, or null where none is. */
function readFight(world: World, feet: Vector3) {
    fightEnemies.length = 0;
    readEach(world, standingEnemies, ([, knot, transform]) => {
        const isNear =
            measureOff(transform.position, feet) <
            hayknotVariants[knot.variant].noticeReach + wakeAhead;
        if (!knot.isNoticing && !isNear) return;
        fightEnemies.push({
            x: transform.position.x,
            z: transform.position.z,
            reach: hayknotVariants[knot.variant].reach,
        });
    });
    if (fightEnemies.length === 0) return null;
    fight.player.x = feet.x;
    fight.player.z = feet.z;
    fight.isFree = (point) =>
        !!findNavMeshPoint(world, probe.set(point.x, feet.y, point.z), {
            maxDistance: 0.3,
        }).point;
    //  The dog's own route, which a shut gate cuts, from the player's feet
    //  to the floor at the point: a place past the gate is no place to
    //  wait, though a mount could stand it there.
    fight.isReachable = (point) => {
        const { point: floor } = findNavMeshPoint(
            world,
            probe.set(point.x, feet.y, point.z),
            { maxDistance: 0.3 },
        );
        const route =
            floor &&
            findGoalRoute(world, { feet, goal: [floor.x, floor.y, floor.z] });
        return !!route?.corners && !route.partial;
    };
    return fight;
}

/** What `GuideDog` takes. */
interface GuideDogProps extends DogLineProps {
    /** The point on the ground it leads the player to. */
    target: Position;
    /** Whether it says its goal's line again while the goal waits undone,
     *  coming back for a player who does not follow: the chain's dog,
     *  while it is the one voice. */
    repeatsLine?: boolean;
    /** Whether it leads to the post through the sword lesson, where it
     *  sits clear of the post's count and falls quiet once the player's
     *  cuts land there. */
    isPostLesson?: boolean;
    /** Whether the goal at `target` waits on time, such as the bakery
     *  baking the step's bread: it lies asleep beside it, never leading,
     *  until the goal gives. */
    isResting?: boolean;
}
