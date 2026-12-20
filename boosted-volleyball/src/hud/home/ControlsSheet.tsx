import {
    Heading,
    InputPrompt,
    Modal,
    ModalVariant,
    Text,
    type AxisInputPromptProps,
    type UndirectedInputPromptProps,
} from "@spawnite/engine";
import { useEffect, useRef } from "react";
import { balls } from "../../ball/balls";
import { driving } from "../../car/inputs";
import { drills } from "../../practice/drills";
import { sheetWords } from "../../lobby/homeContent";
import { MainButton } from "../kit/menu";
import { useHoldsPartyAsks } from "../party/partyAsk";
import { useIsPad } from "./HintBar";

//  The controls sheet: Learn to play for a player who cannot take the
//  court for the six-step lesson, such as a member of a lobby of two. It
//  teaches every binding at once, the device in hand first, and points to
//  Free play.

/** One row: the move, the input whose live binding the device in hand
 *  shows, and the other device's default as the copy deck writes it.
 *  ponytail: the engine reads an input's binding for the device in hand
 *  alone (`InputPrompt`), so the other column shows the declared default
 *  and misses a rebind; an `InputPrompt` that takes a device lifts it. */
type SheetRow = {
    move: string;
    keyboard: string;
    controller: string;
} & (
    | {
          input: AxisInputPromptProps["input"];
          /** An axis's two ends in the order the move names them, each
           *  drawn as its own key cap, such as W then S. */
          ends: readonly [AxisEnd, AxisEnd];
      }
    | { input: UndirectedInputPromptProps["input"]; ends?: undefined }
);

/** One end of an axis, as `InputPrompt` names it. */
type AxisEnd = NonNullable<AxisInputPromptProps["direction"]>;

const rows: readonly SheetRow[] = [
    {
        move: "Drive and brake",
        ends: ["positive", "negative"],
        input: driving.inputs.throttle,
        keyboard: "W · S",
        controller: "RT · LT",
    },
    {
        move: "Steer",
        ends: ["negative", "positive"],
        input: driving.inputs.steer,
        keyboard: "A · D",
        controller: "Left stick",
    },
    {
        move: "Jump (again with a direction to flip)",
        input: driving.inputs.jump,
        keyboard: "K or right mouse",
        controller: "A",
    },
    {
        move: "Boost",
        input: driving.inputs.boost,
        keyboard: "J or left mouse",
        controller: "B",
    },
    {
        move: "Lift: fly up",
        input: driving.inputs.lift,
        keyboard: "Space",
        controller: "RB",
    },
    {
        move: "Set the ball",
        input: balls.actions.set,
        keyboard: "F",
        controller: "LB",
    },
    {
        move: "Powerslide · air roll",
        input: driving.inputs.slide,
        keyboard: "Left Shift",
        controller: "X",
    },
    {
        move: "Ball camera",
        input: driving.actions.ballCam,
        keyboard: "C",
        controller: "Y",
    },
    {
        move: "Scoreboard (hold, in a match)",
        input: drills.actions.lessonMenu,
        keyboard: "Tab",
        controller: "View",
    },
    {
        move: sheetWords.reset,
        input: drills.actions.resetDrill,
        keyboard: "↓ or Backspace",
        controller: "D-pad down",
    },
];

/** The controls for the active device and where to practice them. */
export function ControlsSheet({
    isOpen,
    onClose,
}: {
    isOpen: boolean;
    onClose: () => void;
}) {
    const isPad = useIsPad();
    const doneRef = useRef<HTMLButtonElement>(null);
    useHoldsPartyAsks(isOpen);
    useEffect(() => {
        if (!isOpen) return;
        const focusDone = () => doneRef.current?.focus({ preventScroll: true });
        focusDone();
        //  The engine's Modal opens its native dialog in its own effect,
        //  which can run after this one and leave the focus on the page's
        //  body, so Got it takes it again on the next frame.
        const frame = requestAnimationFrame(focusDone);
        return () => cancelAnimationFrame(frame);
    }, [isOpen]);
    const inUse = isPad ? sheetWords.controller : sheetWords.keyboard;
    const other = isPad ? sheetWords.keyboard : sheetWords.controller;
    const body = (
        <Text as="div" className="ss-sheet">
            <Heading level={2} className="ss-prompt-title">
                {sheetWords.title}
            </Heading>
            <Text as="p" className="ss-prompt-line">
                {sheetWords.line}
            </Text>
            <Text as="table" className="ss-sheet-table">
                <Text as="thead">
                    <Text as="tr">
                        <Text as="th">{sheetWords.move}</Text>
                        <Text as="th">{sheetWords.inUse(inUse)}</Text>
                        <Text as="th">{other}</Text>
                    </Text>
                </Text>
                <Text as="tbody">
                    {rows.map((row) => (
                        <Text as="tr" key={row.move}>
                            <Text as="th">{row.move}</Text>
                            <Text as="td" className="ss-sheet-live">
                                {row.ends && !isPad ? (
                                    <>
                                        <InputPrompt
                                            input={row.input}
                                            direction={row.ends[0]}
                                        />
                                        {" · "}
                                        <InputPrompt
                                            input={row.input}
                                            direction={row.ends[1]}
                                        />
                                    </>
                                ) : (
                                    <InputPrompt input={row.input} />
                                )}
                            </Text>
                            <Text as="td">
                                {isPad ? row.keyboard : row.controller}
                            </Text>
                        </Text>
                    ))}
                </Text>
            </Text>
            <Text as="div" className="ss-prompt-actions ss-k">
                <MainButton
                    ref={doneRef}
                    isCompact
                    onPress={onClose}
                    label={sheetWords.done}
                />
                <Text className="ss-prompt-aside">{sheetWords.practice}</Text>
            </Text>
        </Text>
    );
    return (
        <Modal
            open={isOpen}
            variant={ModalVariant.Bare}
            title={sheetWords.title}
            onClose={onClose}
            dialogClassName="ss-dialog"
        >
            {body}
        </Modal>
    );
}
