import {
    Icon,
    InputType,
    MapCameraMove,
    Panel,
    Slot,
    Text,
    useMapCameraPlayerMove,
    usePlayer,
    usePreferredInput,
    useTrait,
    useLoading,
    useMenu,
    useWorld,
    type World,
} from "@spawnite/engine";
import {
    TutorialsTrait,
    useActiveTutorial,
    useCompleteTutorial,
} from "@spawnite/engine/tutorials";
import { useLiveReducedMotion } from "@spawnite/ui";
import { domAnimation, LazyMotion, m } from "motion/react";
import { useEffect, useState } from "react";
import { useStore } from "zustand";
import { zoomTutorial } from "../controls/tutorials";
import { useIslandSeconds } from "../views/islandSeconds";
import { Sheet, useHud } from "./hudStore";

//  The zoom hint: a pinch on a touch screen, a mouse's wheel with a
//  pointer, beside a magnifier's plus, over the island's lower middle.
//  It takes no tap, so the player plays on under it, and it goes on its
//  own after `zoomHintSeconds`, for the rest of the visit.

/** Seconds the hint stays on screen when the player does not zoom. */
export const zoomHintSeconds = 8;

/** The tutorials run whose hint ended in each world this visit, so the
 *  hint stays gone as the HUD mounts again after the lobby, and comes
 *  back once Show tutorials again starts the next run. */
const endedRuns = new WeakMap<World, number>();

/** Where the hint ended: the world and the player's tutorials run. */
interface HintEnd {
    world: World;
    run: number;
}

/** One loop of a gesture, in seconds. */
const gestureSeconds = 1.6;

export function ZoomHint() {
    const world = useWorld();
    const progress = useTrait(usePlayer(), TutorialsTrait);
    const isTeaching = useActiveTutorial() !== null;
    const complete = useCompleteTutorial(zoomTutorial);
    const run = progress?.run ?? 0;
    const [end, setEnd] = useState<HintEnd | null>(null);
    const isEnded =
        (end?.world === world && end.run === run) ||
        endedRuns.get(world) === run;
    //  The room says the hint is due, which holds a player who skipped the
    //  tutorials or zoomed on an earlier visit out.
    const isDue = !!progress?.eligible.includes(zoomTutorial.name) && !isEnded;
    //  Not under the loading cover, a sheet, a purchase's dialog or the
    //  engine's menu, so the time it shows is time the player can see it.
    //  ponytail: each cover named, since a game cannot read the engine's
    //  stack of open modals; reading that stack would cover every dialog.
    const isCovered = useLoading((state) => state.covered);
    const isSheetOpen = useHud(
        (state) => state.sheet !== Sheet.None || state.isConfirming,
    );
    const isMenuOpen = useStore(useMenu, (state) => state.open);
    const isShown =
        isDue && !isTeaching && !isCovered && !isSheetOpen && !isMenuOpen;
    //  Heard while the hint is due, behind another tutorial's hand too, so
    //  a player who zooms first is never shown it.
    useMapCameraPlayerMove(({ move }) => {
        if (!isDue || move !== MapCameraMove.Zoom) return;
        setEnd({ world, run });
        void complete();
    });
    //  Timed on the room's clock, which a held playtest holds too, from
    //  the second it shows; hidden again, it starts over.
    const now = useIslandSeconds();
    const [shownAt, setShownAt] = useState<number | null>(null);
    if (isShown && shownAt === null) setShownAt(now);
    if (!isShown && shownAt !== null) setShownAt(null);
    const isOver = shownAt !== null && now - shownAt >= zoomHintSeconds;
    if (isOver && !isEnded) setEnd({ world, run });
    useEffect(() => {
        if (end) endedRuns.set(end.world, end.run);
    }, [end]);
    if (!isShown || isOver) return null;
    return <ZoomHintBadge />;
}

/** The badge itself, which grows from its foot as it comes. */
export function ZoomHintBadge() {
    const isTouch = usePreferredInput() === InputType.Touch;
    const isStill = useLiveReducedMotion();
    return (
        <Panel
            slot={Slot.Center}
            className="island-hud pointer-events-none translate-y-[22vh] items-center"
        >
            <LazyMotion features={domAnimation}>
                <m.div
                    data-zoom-hint
                    role="img"
                    aria-label={isTouch ? "Pinch to zoom" : "Scroll to zoom"}
                    initial={{ scale: 0.4 }}
                    animate={{ scale: 1 }}
                    transition={{ type: "spring", stiffness: 520, damping: 22 }}
                    style={{ transformOrigin: "bottom center" }}
                    className="island-parchment flex items-center gap-1.5 rounded-full px-3.5 py-2 text-[1.2em]"
                >
                    {isTouch ? (
                        <PinchGesture isStill={isStill} />
                    ) : (
                        <WheelGesture isStill={isStill} />
                    )}
                    <Magnifier />
                </m.div>
            </LazyMotion>
        </Panel>
    );
}

interface GestureProps {
    /** Whether the gesture holds still, for a player who asks for less
     *  motion. */
    isStill: boolean;
}

const iconClass = "size-[2.6em] shrink-0";
const ink = {
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 3,
    strokeLinecap: "round",
    strokeLinejoin: "round",
} as const;
const loop = {
    duration: gestureSeconds,
    repeat: Infinity,
    ease: "easeInOut",
} as const;

/** How far each hand travels out along its diagonal as the pinch
 *  opens, in ems of the badge. */
const pinchTravel = 0.3;

/** The two hands of a pinch: the bottom left one turned to point up and
 *  right, the top right one to point down and left, by the engine's
 *  tutorial hand. */
const pinchHands = [
    { sign: 1, place: "bottom-0 left-0", rotate: 45 },
    { sign: -1, place: "top-0 right-0", rotate: -135 },
] as const;

/** Two of the tutorial's hands, fingertip to fingertip, opening along a
 *  diagonal. */
function PinchGesture({ isStill }: GestureProps) {
    return (
        <Text as="span" className={`relative ${iconClass}`} aria-hidden>
            {pinchHands.map(({ sign, place, rotate }) => {
                const x = `${-sign * pinchTravel}em`;
                const y = `${sign * pinchTravel}em`;
                return (
                    <m.span
                        key={sign}
                        className={`absolute size-[1.5em] ${place}`}
                        style={{ rotate }}
                        animate={
                            isStill
                                ? { x, y }
                                : {
                                      x: ["0em", x, x, "0em"],
                                      y: ["0em", y, y, "0em"],
                                  }
                        }
                        transition={isStill ? { duration: 0 } : loop}
                    >
                        <Icon name="pointer" className="size-full" />
                    </m.span>
                );
            })}
        </Text>
    );
}

/** A mouse whose wheel rolls up and down. */
function WheelGesture({ isStill }: GestureProps) {
    return (
        <svg viewBox="0 0 48 48" className={iconClass} aria-hidden>
            <rect x={13} y={5} width={22} height={38} rx={11} {...ink} />
            <path d="M13 20 L35 20 M24 5 L24 20" {...ink} />
            <m.rect
                x={21.5}
                y={9}
                width={5}
                height={8}
                rx={2.5}
                fill="var(--island-sun)"
                stroke="currentColor"
                strokeWidth={2}
                animate={isStill ? { y: 0 } : { y: [0, -2, 2, 0] }}
                transition={isStill ? { duration: 0 } : loop}
            />
        </svg>
    );
}

/** A magnifier with a plus: what the gesture does. */
function Magnifier() {
    return (
        <svg viewBox="0 0 48 48" className={iconClass} aria-hidden>
            <circle cx={20} cy={20} r={13} {...ink} />
            <path d="M30 30 L42 42 M14 20 L26 20 M20 14 L20 26" {...ink} />
        </svg>
    );
}
