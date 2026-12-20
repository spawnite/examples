import {
    engineActions,
    Hud,
    InputPrompt,
    InputType,
    isInputTaken,
    readGameSeconds,
    Text,
    useAction,
    useCoarsePointer,
    useMenu,
    usePreferredInput,
    useWorld,
    useWorldRead,
} from "@spawnite/engine";
import { sendCommand, type World } from "@spawnite/engine/core";
import { countItem } from "@spawnite/engine/inventory";
import { AnimatePresence, domAnimation, LazyMotion, m } from "motion/react";
import { useEffect, useRef, type RefObject } from "react";
import {
    HudMarker,
    readFlyingAmount,
    usePickups,
} from "../kits/diorama-village";
import { bagButtonRef, findBagTile, useIsBagOpen } from "./BagPanel";
import { bagLesson } from "./bagLesson";
import { useBook } from "./bookStore";
import { CoachBox } from "./CoachBox";
import { farm } from "./farm.plugin";
import { gladeOaksToFell, isOnGlade, readFelledOaks } from "./gladeGoals";
import { findPlayersCharacter } from "./guide";
import { readKeyCap } from "./GuideMoments";
import { FarmItem } from "./items";
import { isPlayerOccupied } from "./lostPlayer";
import { GuideMoment, isMomentDone, isMomentWaiting } from "./moments";
import { OpeningVeil, type VeilHole } from "./OpeningVeil";
import { farmKeyCapClass, farmPromptClass } from "./prompt";

/** Where the lesson stands. */
enum BagPhase {
    /** Not due, or done. */
    Hidden = "hidden",
    /** Due, waiting for the wood to land, its seconds, and a free moment. */
    Waiting = "waiting",
    Shown = "shown",
}

const grow = { type: "spring", duration: 0.35, bounce: 0.2 } as const;

/** The bag's button, which the line stands over. */
const findBag = () => bagButtonRef.current;

/** The veil's hole: the bag's tile, in its own corners. */
function findBagHole(): VeilHole | null {
    const tile = findBagTile();
    return tile ? { element: tile, isRound: false } : null;
}

/** Ends the lesson for good. */
const endLesson = (world: World) =>
    void sendCommand(world, farm.commands.endCue, {
        moment: GuideMoment.FirstWood,
    });

/** What `endLessonAtPress` takes: the world, when the lesson showed in
 *  game seconds, and what was pressed, if a pointer pressed it. */
interface LessonPressOptions {
    world: World;
    shownAtRef: RefObject<number>;
    target?: EventTarget | null;
}

/** Ends the lesson at a press, unless it comes within
 *  `bagLesson.pressGuardSeconds` of the lesson showing, as a chop's click
 *  already on its way does. A press on the bag's own button ends it at
 *  once. */
function endLessonAtPress({ world, shownAtRef, target }: LessonPressOptions) {
    const isOnBag =
        target instanceof Node &&
        (bagButtonRef.current?.contains(target) ?? false);
    const shownSeconds = readGameSeconds(world) - shownAtRef.current;
    if (isOnBag || shownSeconds >= bagLesson.pressGuardSeconds)
        endLesson(world);
}

//  The bag's lesson takes the move coach's veil, so the glade dims and
//  blurs as it did for the first steps, with the bag's tile kept sharp,
//  ringed as a cue rings a corner button, and a line over it.
/** The bag's lesson on the glade: once the second oak's wood has landed and
 *  `bagLesson.delaySeconds` of game time have passed, and the player is
 *  at nothing else, the screen dims round the bag's button with a line
 *  over it. A click, a tap, the interact key or the bag opened ends it for
 *  good, and the press still does what it does. A press in its first
 *  `bagLesson.pressGuardSeconds` leaves it up, unless it lands on the
 *  bag's own button. */
export function BagCoach() {
    const world = useWorld();
    const inputType = usePreferredInput();
    const isPad = inputType === InputType.Gamepad;
    //  The touch words on a coarse pointer alone, as the dummy's call.
    const isTouch = useCoarsePointer() && inputType === InputType.Touch;
    const isBagOpen = useIsBagOpen();
    const isBookOpen = useBook((state) => state.isOpen);
    const isMenuOpen = useMenu((state) => state.open);
    const isPanelOpen = isBagOpen || isBookOpen || isMenuOpen;
    //  Game time, so a paused menu holds the wait with the world.
    const landedRef = useRef<number | null>(null);
    const isShownRef = useRef(false);
    const shownAtRef = useRef(0);
    const phase = useWorldRead(() => {
        if (!isOnGlade(world) || isMomentDone(world, GuideMoment.FirstWood)) {
            landedRef.current = null;
            isShownRef.current = false;
            return BagPhase.Hidden;
        }
        const character = findPlayersCharacter(world);
        if (!character) return BagPhase.Hidden;
        //  The wait counts from the second oak's wood landing, kept while
        //  a thought holds the lesson back, so a thought that outlasts it
        //  adds no second wait. The bag counts a good as its flight
        //  starts, so wood held with none in the air has landed, as it
        //  has on a resumed glade. The fell credits the bag a read before
        //  its wood takes flight, so wood in the air starts the wait over.
        const now = readGameSeconds(world);
        const isWoodFlying =
            readFlyingAmount(usePickups.getState(), {
                name: FarmItem.Wood,
                character,
            }) > 0;
        if (isWoodFlying) landedRef.current = null;
        else if (
            landedRef.current === null &&
            readFelledOaks(world) >= gladeOaksToFell &&
            countItem(character, FarmItem.Wood) > 0
        )
            landedRef.current = now;
        if (!isMomentWaiting(world, GuideMoment.FirstWood))
            return BagPhase.Hidden;
        if (isShownRef.current) return BagPhase.Shown;
        if (
            landedRef.current === null ||
            now - landedRef.current < bagLesson.delaySeconds ||
            isPanelOpen ||
            isInputTaken() ||
            isPlayerOccupied(world, character)
        )
            return BagPhase.Waiting;
        isShownRef.current = true;
        shownAtRef.current = now;
        return BagPhase.Shown;
    });
    const isShown = phase === BagPhase.Shown;
    //  A player who opens the bag before the lesson shows has found it.
    useEffect(() => {
        if (phase !== BagPhase.Hidden && isBagOpen) endLesson(world);
    }, [phase, isBagOpen, world]);
    //  The interact key or the pad's A ends it, as a click does, and the
    //  bag's own key or button opens the bag. A finger's tap already ends
    //  it, and listening then would draw the action's button.
    useAction(engineActions.interact, {
        enabled: isShown && inputType !== InputType.Touch,
        onPress: () => endLessonAtPress({ world, shownAtRef }),
    });
    return (
        <Hud>
            {isShown && <EndOnPress world={world} shownAtRef={shownAtRef} />}
            {isShown && <HudMarker target={bagButtonRef} />}
            <LazyMotion features={domAnimation}>
                <AnimatePresence>
                    {isShown && (
                        <OpeningVeil key="veil" findHole={findBagHole} />
                    )}
                </AnimatePresence>
                <AnimatePresence>
                    {isShown && (
                        <CoachBox key="line" findTarget={findBag}>
                            <BagLine isPad={isPad} isTouch={isTouch} />
                        </CoachBox>
                    )}
                </AnimatePresence>
            </LazyMotion>
        </Hud>
    );
}

/** What `EndOnPress` takes: the world whose lesson a press ends, and
 *  when the lesson showed. */
type EndOnPressProps = Omit<LessonPressOptions, "target">;

/** Ends the lesson at a click or tap anywhere on the page once
 *  `bagLesson.pressGuardSeconds` have passed, and at once on the bag's
 *  button, which still opens the bag. It mounts inside the HUD, which a
 *  room skips, since it reads the page. */
function EndOnPress({ world, shownAtRef }: EndOnPressProps) {
    useEffect(() => {
        const end = (event: PointerEvent) =>
            endLessonAtPress({ world, shownAtRef, target: event.target });
        window.addEventListener("pointerdown", end, { capture: true });
        return () =>
            window.removeEventListener("pointerdown", end, { capture: true });
    }, [world, shownAtRef]);
    return null;
}

/** What `BagLine` takes: whether a pad or a finger is in hand. */
interface BagLineProps {
    isPad: boolean;
    isTouch: boolean;
}

/** The line over the bag's button, right-aligned to it so it stays on a
 *  phone's screen, and the call for the input in hand: the bag's key and
 *  a click, a tap, or the pad's bag button. */
function BagLine({ isPad, isTouch }: BagLineProps) {
    const call = isPad
        ? bagLesson.calls.pad
        : isTouch
          ? bagLesson.calls.touch
          : bagLesson.calls.pointer;
    return (
        //  Read once as it shows, the call's pad glyph by its own label.
        <m.div
            role="status"
            data-bag-lesson
            className={`${farmPromptClass} absolute right-0 bottom-full mb-3 flex w-max flex-col items-end gap-1 px-3 py-2`}
            style={{ originX: 1, originY: 1 }}
            initial={{ scale: 0 }}
            animate={{ scale: 1 }}
            exit={{ scale: 0 }}
            transition={grow}
        >
            <m.span className="text-[#ffd166] drop-shadow-[0_2px_0_#1a0f08]">
                <Text size="xl" className="font-bold text-inherit">
                    {bagLesson.line}
                </Text>
            </m.span>
            <m.span className="flex items-center gap-1.5">
                {isPad && <InputPrompt input={farm.actions.toggleBag} />}
                {!isPad && !isTouch && (
                    <Text as="kbd" size="sm" className={farmKeyCapClass}>
                        {readKeyCap(farm.actions.toggleBag)}
                    </Text>
                )}
                <Text className="text-sm font-bold text-inherit">{call}</Text>
            </m.span>
        </m.div>
    );
}
