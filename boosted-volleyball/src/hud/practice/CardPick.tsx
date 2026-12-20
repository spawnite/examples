import {
    GamepadButton,
    InputType,
    readBoundKeys,
    Text,
    usePreferredInput,
} from "@spawnite/engine";
import { drills } from "../../practice/drills";
import { PressGlyph } from "../kit/glyphs";
import { practiceWords } from "./practiceWords";

//  How a card's presses are moved through and picked, at the card's foot:
//  one line for every press, so no press carries a key of its own for the
//  pick. The keys and the pad's buttons follow the device in hand.

/** The arrows a card's focus moves by: up and down a list, or all four
 *  over a grid of tiles, left to right as the keys sit. */
const moveKeys = {
    list: [
        { code: "ArrowUp", pad: GamepadButton.DpadUp },
        { code: "ArrowDown", pad: GamepadButton.DpadDown },
    ],
    grid: [
        { code: "ArrowLeft", pad: GamepadButton.DpadLeft },
        { code: "ArrowUp", pad: GamepadButton.DpadUp },
        { code: "ArrowDown", pad: GamepadButton.DpadDown },
        { code: "ArrowRight", pad: GamepadButton.DpadRight },
    ],
} as const;

export function CardPick({
    word,
    move,
    className,
}: {
    /** What the pick does to the press in hand. */
    word: string;
    /** How the focus moves, named before the pick, or nothing where the
     *  card has one press. */
    move?: keyof typeof moveKeys;
    className?: string;
}) {
    //  An arrow bound to the Training key leaves for the Training page
    //  before it moves the focus, so the foot leaves it out. The d-pad
    //  keeps all four.
    const taken: readonly string[] =
        usePreferredInput() === InputType.Gamepad
            ? []
            : readBoundKeys(drills.actions.lessonMenu);
    const keys = move
        ? moveKeys[move].filter(({ code }) => !taken.includes(code))
        : [];
    return (
        <Text
            className={`ss-hint ss-card-pick${className ? ` ${className}` : ""}`}
        >
            {keys.length > 0 ? (
                <>
                    <Text className="ss-glyph-run">
                        {keys.map(({ code, pad }) => (
                            <PressGlyph key={code} code={code} pad={pad} />
                        ))}
                    </Text>
                    <Text className="ss-practice-word">
                        {practiceWords.move}
                    </Text>
                </>
            ) : null}
            <Text className="ss-glyph-run">
                <PressGlyph code="Enter" pad={GamepadButton.South} />
            </Text>
            <Text className="ss-practice-word">{word}</Text>
        </Text>
    );
}
