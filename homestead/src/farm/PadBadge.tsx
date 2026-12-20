import {
    InputKind,
    InputPrompt,
    InputType,
    readBoundButtons,
    usePreferredInput,
    type InputHandle,
    type PageActionHandle,
} from "@spawnite/engine";

/** What `PadBadge` takes: the page action or the input whose button it
 *  names. */
export interface PadBadgeProps {
    input: PageActionHandle | InputHandle;
}

/** The pad buttons `input` takes: a page action's as the page binds them,
 *  a button input's as the game declares them, and none for any other. */
const readPadButtons = (input: PadBadgeProps["input"]) =>
    !("kind" in input)
        ? readBoundButtons(input)
        : input.kind === InputKind.Button
          ? (input.gamepad ?? [])
          : [];

//  A console game's HUD tile carries its button's glyph on its corner, as
//  Stardew Valley's and Animal Crossing's do on a pad (from memory), so
//  the tile names the button that does what a click on it does.
/** `input`'s pad button on the top right corner of the tile it stands
 *  in, while a pad that has a button for it is in hand, else nothing. */
export function PadBadge({ input }: PadBadgeProps) {
    const isPad = usePreferredInput() === InputType.Gamepad;
    if (!isPad || readPadButtons(input).length === 0) return null;
    return (
        <InputPrompt
            input={input}
            className="pointer-events-none absolute -top-2 -right-2"
        />
    );
}
