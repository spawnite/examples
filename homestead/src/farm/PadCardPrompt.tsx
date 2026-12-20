import {
    engineActions,
    InputPrompt,
    PromptBindings,
    Row,
    Text,
} from "@spawnite/engine";
import { farm } from "./farm.plugin";

/** Each step of a card row on a pad: the action whose glyphs it draws,
 *  every binding where there are several, and what it does. */
const steps = [
    {
        input: farm.actions.chooseCard,
        bindings: PromptBindings.All,
        words: "to a card",
    },
    { input: engineActions.interact, words: "to choose" },
    { input: engineActions.cancel, words: "to leave" },
] as const;

/** How a pad walks a row of cards, in the glyphs of the pad in hand: the
 *  d-pad steps onto a card, one button chooses it and another leaves,
 *  which a Nintendo pad lays out the other way round from an Xbox one. */
export function PadCardPrompt() {
    return (
        //  A phone's narrow card wraps the line between steps, and each
        //  glyph stays with what it does.
        <Row gap="xs" align="center" className="flex-wrap justify-end">
            {steps.map(({ input, words, ...rest }) => (
                <Row
                    key={words}
                    gap="xs"
                    align="center"
                    className="whitespace-nowrap"
                >
                    <InputPrompt input={input} {...rest} />
                    <Text size="sm" className="text-[#ffe08a]">
                        {words}
                    </Text>
                </Row>
            ))}
        </Row>
    );
}
