import { useFrame, useThree } from "@react-three/fiber";
import { Vector3, type Camera } from "three";
import {
    engineActions,
    Hud,
    Panel,
    PanelVariant,
    readGameSeconds,
    Slot,
    Text,
    useAction,
    useCoarsePointer,
    useWorld,
    useWorldRead,
    type Position,
} from "@spawnite/engine";
import { sendCommand, type World } from "@spawnite/engine/core";
import { AnimatePresence, domAnimation, LazyMotion, m } from "motion/react";
import { useEffect, useRef } from "react";
import { farm } from "./farm.plugin";
import { isOnGlade } from "./gladeGoals";
import { findGuideTarget, readFoot } from "./guide";
import {
    gladeThoughtMoments,
    gladeThoughts,
    thoughtSeconds,
    type GladeThoughtMoment,
} from "./gladeThoughts";
import { GuideMoment, isMomentWaiting } from "./moments";
import { farmPromptClass } from "./prompt";

/** The lessons every thought waits for, whose dim would lie over the
 *  line: the title card, the movement controls and the bag's lesson. */
export const veilingMoments = [
    GuideMoment.Title,
    GuideMoment.Run,
    GuideMoment.FirstWood,
] as const;

/** The last thought waiting, in the steps' order, so a newer one takes
 *  the line from an older one still standing, once the opening is over. */
export function findShownThought(world: World) {
    if (!isOnGlade(world)) return null;
    if (veilingMoments.some((moment) => isMomentWaiting(world, moment)))
        return null;
    for (let index = gladeThoughtMoments.length - 1; index >= 0; index -= 1) {
        const moment = gladeThoughtMoments[index];
        if (moment !== undefined && isMomentWaiting(world, moment))
            return moment;
    }
    return null;
}

/** Ends `moment` for good, as the run's tip ends at its close. */
function endThought(world: World, moment: GladeThoughtMoment) {
    void sendCommand(world, farm.commands.endCue, { moment });
}

/** What `EndOnPress` takes: the thought a press ends. */
interface EndOnPressProps {
    moment: GladeThoughtMoment;
}

/** Ends the thought at any click or tap on the page. The press still
 *  does what it does, so the line never costs the player a press. It
 *  mounts inside the HUD, which a room skips, since it reads the page. */
function EndOnPress({ moment }: EndOnPressProps) {
    const world = useWorld();
    useEffect(() => {
        const end = () => endThought(world, moment);
        window.addEventListener("pointerdown", end, { capture: true });
        return () =>
            window.removeEventListener("pointerdown", end, { capture: true });
    }, [moment, world]);
    return null;
}

/** The share of the frame, up from its bottom edge, the line stands in. */
const lineBandShare = 0.2;

const projected = new Vector3();

/** Whether `position` stands in `camera`'s frame's bottom fifth, or
 *  below it, where the line would stand over it: in front of the camera
 *  and within the frame's sides. */
export function isLowInFrame(camera: Camera, position: Position) {
    const { x, y, z } = projected.set(...position).project(camera);
    return z < 1 && Math.abs(x) <= 1 && y < lineBandShare * 2 - 1;
}

/** Game seconds a new line takes the goal's side before it holds it:
 *  past its grow-in, and past the frame the goal's own step changes on. */
const lineSettleSeconds = 0.5;

/** What `GoalBandWatch` takes: what it calls as the goal moves into or
 *  out of the frame's bottom fifth. */
interface GoalBandWatchProps {
    onChange: (isGoalLow: boolean) => void;
}

//  The dummy the sword lesson asks for stands south of the bench, at the
//  frame's bottom edge from the bench, so the line would lie across it.
/** Watches whether the glade's goal stands in the frame's bottom fifth,
 *  for `GladeThought`'s `isGoalLow`. A view: it reads the camera. */
export function GoalBandWatch({ onChange }: GoalBandWatchProps) {
    const world = useWorld();
    const camera = useThree((state) => state.camera);
    const isLow = useRef(false);
    useFrame(() => {
        const foot = isOnGlade(world) ? readFoot(findGuideTarget(world)) : null;
        const next = !!foot && isLowInFrame(camera, foot);
        if (next === isLow.current) return;
        isLow.current = next;
        onChange(next);
    });
    return null;
}

/** What `GladeThought` takes. */
interface GladeThoughtProps {
    /** Whether the goal stands in the frame's bottom fifth, as
     *  `GoalBandWatch` reads it: a line that grows in then stands at the
     *  top instead, and keeps that side while it stands. */
    isGoalLow?: boolean;
}

//  The glade tells the adventurer's road as
//  their own thought at the bottom, while the goal plate says what to
//  do, and at the top while the goal stands low in the frame.
/** The adventurer's thought at the bottom centre as each glade step
 *  starts, or the top centre over a goal low in the frame: it grows in, stands `thoughtSeconds` of game
 *  time, and leaves early on a click, a tap or the interact key. Each
 *  shows once a farm, as the guide's moments keep it. */
export function GladeThought({ isGoalLow = false }: GladeThoughtProps) {
    const world = useWorld();
    const isCoarse = useCoarsePointer();
    //  Game time, so a paused menu holds the line with the world.
    const shownRef = useRef<{ moment: GladeThoughtMoment; at: number } | null>(
        null,
    );
    const thought = useWorldRead(() => {
        const moment = findShownThought(world);
        if (moment === null) {
            shownRef.current = null;
            return null;
        }
        const now = readGameSeconds(world);
        const shown =
            shownRef.current?.moment === moment
                ? shownRef.current
                : { moment, at: now };
        shownRef.current = shown;
        return {
            moment,
            isOver: now - shown.at >= thoughtSeconds,
            isSettled: now - shown.at >= lineSettleSeconds,
        };
    });
    const moment = thought?.moment ?? null;
    const isOver = thought?.isOver ?? false;
    //  The side follows the goal while the line grows in, then holds, so
    //  a walk toward the goal never moves a line that stands.
    const sideRef = useRef({ moment, isLow: isGoalLow });
    if (sideRef.current.moment !== moment || !thought?.isSettled)
        sideRef.current = { moment, isLow: isGoalLow };
    const isLow = sideRef.current.isLow;
    //  An older thought a newer one took the line from ends with it.
    useEffect(() => {
        if (moment === null) return;
        for (const older of gladeThoughtMoments) {
            if (older === moment) break;
            if (isMomentWaiting(world, older)) endThought(world, older);
        }
        if (isOver) endThought(world, moment);
    }, [moment, isOver, world]);
    //  The interact key on a keyboard alone: a touch screen's tap already
    //  ends it, and listening there would draw the action's button.
    useAction(engineActions.interact, {
        enabled: moment !== null && !isCoarse,
        onPress: () => {
            if (moment !== null) endThought(world, moment);
        },
    });
    return (
        <Hud>
            {moment !== null && <EndOnPress moment={moment} />}
            <Panel
                slot={isLow ? Slot.Top : Slot.Bottom}
                variant={PanelVariant.Bare}
                className="pointer-events-none items-center"
            >
                <LazyMotion features={domAnimation}>
                    <AnimatePresence mode="wait">
                        {moment !== null && (
                            <m.div
                                key={moment}
                                initial={{ scale: 0 }}
                                animate={{ scale: 1 }}
                                exit={{ scale: 0 }}
                                transition={{
                                    type: "spring",
                                    duration: 0.3,
                                    bounce: 0.2,
                                }}
                                className={`${farmPromptClass} ${isLow ? "origin-top" : "origin-bottom max-sm:mb-28"} px-3 py-1.5 text-center max-sm:w-[min(20rem,calc(100vw-2rem))] sm:w-max sm:max-w-[min(36rem,calc(100vw-2rem))]`}
                            >
                                <Text className="text-center text-inherit italic">
                                    {gladeThoughts[moment]}
                                </Text>
                            </m.div>
                        )}
                    </AnimatePresence>
                </LazyMotion>
            </Panel>
        </Hud>
    );
}
