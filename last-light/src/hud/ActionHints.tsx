import {
    Align,
    formatHudLength,
    InputPrompt,
    Panel,
    Row,
    Slot,
    Text,
    type InputPromptProps,
} from "@spawnite/engine";
import { playType, PlayType } from "./type";

//  The actions a moment offers, as Arc Raiders lists "UNARMED [Z]" over its
//  weapon card: one line each, the label in capitals and the key in a chip
//  on the right, at the bottom right above the equipment bar.

/** One action a hint names and what a press does. */
export interface ActionHint {
    /** What a press does, such as "Light the lamp". */
    label: string;
    /** The input whose key the engine reads, so the chip follows a rebind. */
    input: InputPromptProps["input"];
    /** Shown at half strength: the action stands, but a press now would
     *  be refused, such as a heal at full health. */
    isDimmed?: boolean;
}

export interface ActionHintsProps {
    hints: readonly ActionHint[];
    /** A line over the hints, such as the hammer's piece and its cost. */
    title?: string;
    /** A quieter line under the title, such as what a click does now. */
    detail?: string;
    /** Stays over an open card, as the revive and bandage keys do. Every
     *  other hint hides with the prompts that compete with the card. */
    isKeptOverCard?: boolean;
}

/** The moment's actions over the equipment bar, a Panel that stands in
 *  a Hud. */
export function ActionHints({
    hints,
    title,
    detail,
    isKeptOverCard = false,
}: ActionHintsProps) {
    return (
        <Panel
            slot={Slot.BottomRight}
            order={-3}
            className={isKeptOverCard ? "items-end" : "ll-competes items-end"}
            style={{
                gap: formatHudLength(6),
                margin: `0 ${formatHudLength(16)} ${formatHudLength(10)} 0`,
            }}
        >
            {title && (
                <Text
                    className="font-(family-name:--hud-font) font-medium"
                    style={playType(PlayType.Body)}
                >
                    {title}
                </Text>
            )}
            {detail && (
                <Text
                    className="font-(family-name:--hud-font)"
                    style={playType(PlayType.Fine, "var(--hud-ink-muted)")}
                >
                    {detail}
                </Text>
            )}
            {hints.map((hint) => (
                <Row
                    key={hint.label}
                    align={Align.Center}
                    style={{
                        gap: formatHudLength(8),
                        opacity: hint.isDimmed ? 0.5 : 1,
                    }}
                >
                    <Text className="hud-label" style={playType(PlayType.Fine)}>
                        {hint.label}
                    </Text>
                    <Text style={playType(PlayType.Lead)}>
                        <InputPrompt input={hint.input} />
                    </Text>
                </Row>
            ))}
        </Panel>
    );
}
