import {
    Hud,
    InputPrompt,
    InputType,
    isInputTaken,
    Panel,
    PanelVariant,
    Slot,
    Text,
    useCoarsePointer,
    useMenu,
    usePreferredInput,
    useWorld,
    useWorldRead,
    type ButtonInputHandle,
} from "@spawnite/engine";
import type { World } from "@spawnite/engine/core";
import {
    AnimatePresence,
    domAnimation,
    LazyMotion,
    m,
    useIsPresent,
} from "motion/react";
import type { RefObject } from "react";
import { dashCut } from "../combat/dashCut";
import { SkillName } from "../combat/skillHits";
import { tripleSlash } from "../combat/tripleSlash";
import { dashSlotClass, slashSlotClass } from "../combat/views/SkillBar";
import { HudMarker } from "../kits/diorama-village";
import { useIsBagOpen } from "./BagPanel";
import { useBook } from "./bookStore";
import { readFarmSkillGlyph, type FarmSkill } from "./combat";
import { dodgeLesson, isDodgeOn } from "./dodgeLesson";
import { GuideMoment, isMomentWaiting } from "./moments";
import { skillLesson, isSlashOn } from "./skillLesson";
import {
    farmKeyCapClass,
    farmPromptClass,
    GoalColumnCard,
    useGoalColumnPlace,
    useIsTopCrowded,
} from "./prompt";

/** Seconds a card takes to grow in or leave. */
export const lessonCardLeaveSeconds = 0.35;

const grow = {
    type: "spring",
    duration: lessonCardLeaveSeconds,
    bounce: 0.2,
} as const;

/** A tip's call for each input in hand. */
interface TipCalls {
    key: string;
    touch: string;
    pad: string;
}

/** A tip's words: its line, and the call beside the key or the pad's
 *  button, or under the button a finger taps. */
interface TipLesson {
    line: string;
    calls: TipCalls;
}

/** The button on the bar `slotClass` names, as the ring reads it, found
 *  again each frame. */
const readSlotRef = (slotClass: string): RefObject<Element | null> => ({
    get current() {
        return document.querySelector(`.${slotClass}`);
    },
});

/** One fight lesson: its moment, whether its skill can be pressed on the
 *  world, its button on the bar as the ring reads it, its words, and the skill
 *  and the input its call names. */
interface FightTip {
    moment: GuideMoment;
    isOn: (world: World) => boolean;
    slot: RefObject<Element | null>;
    lesson: TipLesson;
    skill: FarmSkill;
    input: ButtonInputHandle;
}

/** The dash's lesson, as the first enemy notices the player: Shift, the
 *  pad's button or a tap, until the first dash. */
const dodgeTip: FightTip = {
    moment: GuideMoment.Dodge,
    isOn: isDodgeOn,
    slot: readSlotRef(dashSlotClass),
    lesson: dodgeLesson,
    skill: SkillName.DashCut,
    input: dashCut.inputs.dash,
};

/** The multi slash's lesson, as the next enemy notices the player once the
 *  dodge is learned: F, the pad's button or a tap, until the first
 *  slash. */
const skillTip: FightTip = {
    moment: GuideMoment.Skills,
    isOn: isSlashOn,
    slot: readSlotRef(slashSlotClass),
    lesson: skillLesson,
    skill: SkillName.TripleSlash,
    input: tripleSlash.inputs.slash,
};

/** The fight lesson whose card is due on `world`, where its skill can be
 *  pressed: the dash's first, then the slash's. The HUD's other rings wait
 *  while one stands. */
export function findDueFightLesson(world: World) {
    for (const tip of [dodgeTip, skillTip])
        if (tip.isOn(world) && isMomentWaiting(world, tip.moment))
            return tip.moment;
    return null;
}

//  The bag's lesson's ring, with no veil: the enemy that set it off stays
//  sharp, since the player dodges by its swing or cuts it down. The line
//  stands at the top, where the arrival card does, so the combo's count
//  over the bar, which a fight raises at the same time, keeps its place in
//  view.
/** The farm's fight lessons: while one waits, and no panel is open and no
 *  field holds the keys, its skill's button on the bar is ringed and its
 *  line stands at the screen's top, until the player's first use of it
 *  ends it for good. The dash's comes first, then the slash's, and one
 *  card shows at a time: the next waits for the last to leave. Its call
 *  follows the input in hand: the key on a keyboard, the pad's button, or
 *  a tap on a touch screen. */
export function FightLessonCoach() {
    const world = useWorld();
    const isBagOpen = useIsBagOpen();
    const isBookOpen = useBook((state) => state.isOpen);
    const isMenuOpen = useMenu((state) => state.open);
    const isPanelOpen = isBagOpen || isBookOpen || isMenuOpen;
    //  Only where the skill can be pressed: the tip stays due on a map
    //  without it, and shows again back on the farm.
    const shownMoment = useWorldRead(() =>
        isPanelOpen || isInputTaken() ? null : findDueFightLesson(world),
    );
    const tip =
        shownMoment === GuideMoment.Dodge
            ? dodgeTip
            : shownMoment === GuideMoment.Skills
              ? skillTip
              : null;
    return (
        <Hud>
            <LazyMotion features={domAnimation}>
                <AnimatePresence mode="wait">
                    {tip && <TipCard key={tip.moment} tip={tip} />}
                </AnimatePresence>
            </LazyMotion>
        </Hud>
    );
}

/** What `TipCard` takes. */
interface TipCardProps {
    tip: FightTip;
}

/** A fight lesson's card: its line, and under it the call for the input
 *  in hand, with the ring on its skill's button while the card stays. */
function TipCard({ tip }: TipCardProps) {
    const { moment, lesson, skill, input } = tip;
    //  The ring goes as the card starts to leave, so the next card's ring
    //  never stands under the last card's words.
    const isPresent = useIsPresent();
    const inputType = usePreferredInput();
    const isPad = inputType === InputType.Gamepad;
    //  The touch words on a coarse pointer alone, as the bag's lesson.
    const isTouch = useCoarsePointer() && inputType === InputType.Touch;
    //  As the arrival card: where the top row has no room for it, the line
    //  stands under the goal plate.
    const isCrowded = useIsTopCrowded();
    const place = useGoalColumnPlace(GoalColumnCard.Lesson);
    //  Across an upright phone's whole row at large text the line takes two
    //  rows, and a third, the call, reached down into the skill bar. There
    //  the ring on the slot is the call: the slot carries its key or its
    //  pad's button, and on a touch screen it is the button to tap.
    const isCallShown = !place.isWholeRow;
    const call = isPad
        ? lesson.calls.pad
        : isTouch
          ? lesson.calls.touch
          : lesson.calls.key;
    return (
        <>
            {isPresent && <HudMarker target={tip.slot} />}
            <Panel
                slot={isCrowded ? place.slot : Slot.Top}
                {...(isCrowded && { order: place.order })}
                variant={PanelVariant.Bare}
                className={`pointer-events-none ${isCrowded ? place.className : ""}`}
            >
                <m.div
                    role="status"
                    data-lesson={moment}
                    className={`${farmPromptClass} flex w-fit flex-col items-center gap-1 px-3 py-2 text-center`}
                    style={{ originY: 0 }}
                    initial={{ scale: 0 }}
                    animate={{ scale: 1 }}
                    exit={{ scale: 0 }}
                    transition={grow}
                >
                    {/* Balanced, so a phone's narrow card leaves no word
                        alone on the line's second row. */}
                    <m.span className="text-[#ffd166] text-balance drop-shadow-[0_2px_0_#1a0f08]">
                        <Text size="xl" className="font-bold text-inherit">
                            {lesson.line}
                        </Text>
                    </m.span>
                    {isCallShown && (
                        <m.span className="flex items-center gap-1.5">
                            {isPad && <InputPrompt input={input} />}
                            {!isPad && !isTouch && (
                                <Text
                                    as="kbd"
                                    size="sm"
                                    className={farmKeyCapClass}
                                >
                                    {readFarmSkillGlyph(skill)}
                                </Text>
                            )}
                            <Text className="text-sm font-bold text-inherit">
                                {call}
                            </Text>
                        </m.span>
                    )}
                </m.div>
            </Panel>
        </>
    );
}
