import {
    InputPrompt,
    InputType,
    readBoundButtons,
    usePreferredInput,
    type PageActionHandle,
} from "@spawnite/engine";

/** What `BoundPrompt` takes: the page action and the prompt's classes. */
export interface BoundPromptProps {
    input: PageActionHandle;
    className?: string;
}

//  ponytail: `InputPrompt` draws the keyboard key for a pad with no
//  button for the action, a key the player cannot press, and has no way
//  to draw nothing there. An `InputPrompt` option to draw nothing for an
//  unbound device lifts it.
/** An action's prompt for the device in hand, or nothing while a pad is in
 *  hand that has no button for it. */
export function BoundPrompt({ input, className }: BoundPromptProps) {
    const isPad = usePreferredInput() === InputType.Gamepad;
    if (isPad && !readBoundButtons(input).length) return null;
    return <InputPrompt input={input} className={className} />;
}
