import { useFrame } from "@react-three/fiber";
import meleePuff from "@spawnite/assets/particles/melee-puff.json";
import { useParticles } from "@spawnite/engine";
import {
    createContext,
    useContext,
    useEffect,
    useId,
    useRef,
    useState,
    type ReactNode,
} from "react";
import { Vector3, type Group } from "three";
import { readIslandLevel } from "../juice/upgrades";
import { useJuicery } from "./ChainViews";
import { useIsSquashShown } from "./tapSquash";

//  A purchase's moment: what it builds rises out of the ground with a
//  small overshoot and settles, as a tycoon's bought piece pops up in
//  place, rather than appearing whole. An island level's pieces wait for
//  its land, then rise one after another from the nearest, each with a
//  puff of dust, as Township and Hay Day build an expansion's pieces in
//  turn rather than at once.

/** Seconds the rise takes, and how far past its height it overshoots. */
export const riseSeconds = 0.6;
const overshoot = 1.7;

/** Seconds after a level's land lands before its first piece rises, so
 *  the land reads first; the longest the pieces wait for one another,
 *  however many the level opens; and the most between two. With the
 *  rise, the last piece settles about 1.5 s after the land, so a player
 *  who upgrades often is not kept waiting. */
const landSeconds = 0.3;
const queueSeconds = 0.6;
const gapSeconds = 0.2;

/** How far up a rise stands at `share` of its time: a back-out ease. */
export function easeRise(share: number) {
    const late = share - 1;
    return 1 + (overshoot + 1) * late ** 3 + overshoot * late ** 2;
}

/** How a grown piece scales in: whole, about its group's origin, or
 *  only upward, from its group's floor. */
export enum GrowAxes {
    All = "all",
    Up = "up",
}

/** A ref for the group of an upgrade's newest piece, which grows in with
 *  the rise's ease when `key` changes from one the page already drew,
 *  and draws whole while motion is reduced. `key` is undefined until the
 *  island's record arrives, so a page that opens grows nothing. The
 *  caller stays mounted while the piece comes and goes, so it sees each
 *  change. */
export function useGrowIn(key: string | undefined, axes = GrowAxes.All) {
    const grown = useRef<Group>(null);
    const shown = useRef(key);
    const growSeconds = useRef(riseSeconds);
    const isMotionShown = useIsSquashShown();
    useFrame((_, deltaSeconds) => {
        if (key !== shown.current) {
            const was = shown.current;
            shown.current = key;
            if (isMotionShown && was !== undefined) growSeconds.current = 0;
        }
        if (!grown.current || growSeconds.current >= riseSeconds) return;
        growSeconds.current += deltaSeconds;
        const size = Math.max(
            easeRise(Math.min(1, growSeconds.current / riseSeconds)),
            0.001,
        );
        if (axes === GrowAxes.Up) grown.current.scale.set(1, size, 1);
        else grown.current.scale.setScalar(size);
    });
    return grown;
}

/** Why a piece opens on this page. */
export enum RiseCause {
    /** It stood when the island's record arrived, and draws standing. */
    Standing = "standing",
    /** A purchase opened it: it rises at once. */
    Purchase = "purchase",
    /** An island level opened it: it waits for the land, with dust. */
    Level = "level",
}

/** Why a piece opens, read from the island's `level` as `isOpen` turns
 *  true, so a purchase just after a level rises as a purchase. */
export function useRiseCause(
    level: number | undefined,
    isOpen: boolean,
): RiseCause {
    const [closedLevel, setClosedLevel] = useState<number>();
    if (level !== undefined && !isOpen && closedLevel !== level)
        setClosedLevel(level);
    if (!isOpen || closedLevel === undefined || level === undefined)
        return RiseCause.Standing;
    return level > closedLevel ? RiseCause.Level : RiseCause.Purchase;
}

/** A rise waiting for its turn, from the frame it first drew. */
export interface QueuedRise {
    group: string;
    /** Metres from the camera, which sets its turn. */
    distance: number;
    queuedAt: number;
    isLevels: boolean;
    /** The clock's second it starts at, once its turn is set. */
    startsAt?: number;
}

/** A group's turn: when it starts, and whether its puff of dust has
 *  been thrown, once for the whole group. */
interface GroupTurn {
    startsAt: number;
    isPuffed: boolean;
}

/** One canvas's rises, on its own clock. */
export interface Schedule {
    queue: Set<QueuedRise>;
    /** The clock's second a level's next piece may start at, past the
     *  last one set. */
    nextFreeAt: number;
    /** Each group's turn, which a part that mounts later joins. */
    turns: Map<string, GroupTurn>;
}

/** Each canvas's schedule, by its clock, so a canvas made again starts a
 *  fresh one. */
const schedules = new WeakMap<object, Schedule>();

function readSchedule(clock: object) {
    let schedule = schedules.get(clock);
    if (!schedule) {
        schedule = { queue: new Set(), nextFreeAt: 0, turns: new Map() };
        schedules.set(clock, schedule);
    }
    return schedule;
}

/** What `planRises` sets turns from. */
export interface RisePlanOptions {
    /** Each group's metres from the camera, its nearest piece's. */
    distances: ReadonlyMap<string, number>;
    /** The clock's second the turns are set at. */
    now: number;
    /** The clock's second the queue's next piece may start at. */
    nextFreeAt: number;
    /** Whether an island level opened them, so they wait for its land. */
    isLevels: boolean;
}

/** The second each group starts at, and the queue's next free second. */
export interface RisePlanResult {
    startsAt: Map<string, number>;
    nextFreeAt: number;
}

/** Sets each group's turn: a level's nearest the camera first, one after
 *  another after its land, and purchases all at once. */
export function planRises({
    distances,
    now,
    nextFreeAt,
    isLevels,
}: RisePlanOptions): RisePlanResult {
    const order = [...distances.keys()].sort(
        (first, second) => distances.get(first)! - distances.get(second)!,
    );
    const start = Math.max(now + (isLevels ? landSeconds : 0), nextFreeAt);
    const gap =
        isLevels && order.length > 1
            ? Math.min(gapSeconds, queueSeconds / (order.length - 1))
            : 0;
    return {
        startsAt: new Map(
            order.map((group, index) => [group, start + index * gap]),
        ),
        nextFreeAt: start + order.length * gap,
    };
}

/** Sets the turn of every rise queued before `now`. A level's pieces
 *  take turns after its land and after the level before; a purchase
 *  starts at once, whatever a level has queued. */
export function setTurns(schedule: Schedule, now: number) {
    const due = [...schedule.queue].filter((rise) => rise.queuedAt < now);
    //  A part that mounts after its group took its turn, such as a prop
    //  whose entity arrived late, joins that turn: while the group rises it
    //  rises with it, and once the group settled it draws at full height.
    //  A group opens once on a page.
    for (const rise of due) {
        const turn = schedule.turns.get(rise.group);
        if (!turn) continue;
        rise.startsAt = turn.startsAt;
        schedule.queue.delete(rise);
    }
    const unset = due.filter((rise) => rise.startsAt === undefined);
    for (const isLevels of [true, false]) {
        const rises = unset.filter((rise) => rise.isLevels === isLevels);
        if (rises.length === 0) continue;
        const distances = new Map<string, number>();
        for (const { group, distance } of rises)
            distances.set(
                group,
                Math.min(distances.get(group) ?? distance, distance),
            );
        const plan = planRises({
            distances,
            now,
            nextFreeAt: isLevels ? schedule.nextFreeAt : now,
            isLevels,
        });
        for (const rise of rises) {
            rise.startsAt = plan.startsAt.get(rise.group);
            schedule.queue.delete(rise);
        }
        for (const [group, startsAt] of plan.startsAt)
            schedule.turns.set(group, { startsAt, isPuffed: false });
        if (isLevels) schedule.nextFreeAt = plan.nextFreeAt;
    }
}

/** Whether the rise its view stands in has begun: true outside a rise. */
const RiseStartedContext = createContext(true);

/** Whether the rise this view stands in has begun, so a view that plays,
 *  such as an emitter, starts with it rather than while it waits. */
export function useIsRiseStarted() {
    return useContext(RiseStartedContext);
}

const worldFoot = new Vector3();

interface RisingProps {
    cause: RiseCause;
    /** The spot on the ground its children rise from, the middle of what
     *  they draw. */
    foot: [x: number, y: number, z: number];
    /** Pieces of one group rise together, such as a press's hut and its
     *  vat. Left out, its own. */
    group?: string;
    children: ReactNode;
}

/** Its children, standing on the ground at `foot`, risen from it as they
 *  mount unless `cause` is standing, in their turn among the pieces
 *  rising with them. */
export function Rising({ cause, foot, group, children }: RisingProps) {
    const ref = useRef<Group>(null);
    const rise = useRef<QueuedRise>(null);
    const schedule = useRef<Schedule>(null);
    const ownGroup = useId();
    const [isStarted, setStarted] = useState(cause === RiseCause.Standing);
    const [isDone, setDone] = useState(cause === RiseCause.Standing);
    const particles = useParticles();
    //  A piece gone before its turn leaves the queue.
    useEffect(
        () => () => {
            if (rise.current) schedule.current?.queue.delete(rise.current);
        },
        [],
    );
    useFrame(({ clock, camera }) => {
        const node = ref.current;
        if (isDone || !node) return;
        const now = clock.elapsedTime;
        if (!rise.current) {
            schedule.current = readSchedule(clock);
            node.getWorldPosition(worldFoot);
            rise.current = {
                group: group ?? ownGroup,
                distance: worldFoot.distanceTo(camera.position),
                queuedAt: now,
                isLevels: cause === RiseCause.Level,
            };
            schedule.current.queue.add(rise.current);
            return;
        }
        //  Set a frame after the first, once every piece mounted with it
        //  has queued.
        if (rise.current.startsAt === undefined)
            setTurns(schedule.current!, now);
        //  Unset on a frame the clock did not advance, such as a replay's
        //  reseat: the next frame sets it.
        const { startsAt } = rise.current;
        if (startsAt === undefined || now < startsAt) return;
        if (!isStarted) {
            //  Hidden while it waits: flat at the foot it would draw as a
            //  dark sheet on the ground.
            node.visible = true;
            setStarted(true);
            const turn = schedule.current!.turns.get(rise.current.group);
            if (rise.current.isLevels && turn && !turn.isPuffed) {
                turn.isPuffed = true;
                node.getWorldPosition(worldFoot);
                particles.spawn(meleePuff, { at: worldFoot });
            }
        }
        const share = Math.min(1, (now - startsAt) / riseSeconds);
        const height = easeRise(share);
        //  Squashed wide while low, as it pushes out of the ground.
        const width = 1 + (1 - Math.min(1, height)) * 0.15;
        node.scale.set(width, height, width);
        if (share === 1) setDone(true);
    });
    return (
        <group
            ref={ref}
            position={foot}
            scale={isDone ? 1 : [1, 0, 1]}
            visible={isStarted}
        >
            <group position={[-foot[0], -foot[1], -foot[2]]}>
                <RiseStartedContext value={isStarted}>
                    {children}
                </RiseStartedContext>
            </group>
        </group>
    );
}

interface RisingWhenOpenProps extends Omit<RisingProps, "cause"> {
    /** Whether the island holds it, as its record says. */
    isOpen: boolean;
}

/** Its children while `isOpen`, risen as it turns open while the page
 *  watches, and drawn standing when it stood as the island's record
 *  arrived. */
export function RisingWhenOpen({ isOpen, ...rising }: RisingWhenOpenProps) {
    const juicery = useJuicery();
    const cause = useRiseCause(
        juicery ? readIslandLevel(juicery) : undefined,
        isOpen,
    );
    if (!isOpen) return null;
    return <Rising cause={cause} {...rising} />;
}
