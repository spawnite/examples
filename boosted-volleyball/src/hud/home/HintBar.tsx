import { InputType, usePreferredInput } from "@spawnite/engine";

/** Whether the player plays on a pad, which every glyph follows. */
export function useIsPad(): boolean {
    return usePreferredInput() === InputType.Gamepad;
}
