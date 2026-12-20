import { Button, ButtonVariant, Text } from "@spawnite/engine";
import type { Ref } from "react";
import { farmPanelClass } from "./prompt";

//  Apple's guidelines ask 44 px for a finger. The ✕ keeps its drawn
//  24 px, so it never covers the next card, and a ring of air round it
//  takes the rest of a finger's press. The ring lies under every panel
//  and control, so a press on a card, a card above or a tile is theirs.
const closeReachClass =
    "pointer-coarse:before:absolute pointer-coarse:before:-inset-3 pointer-coarse:before:-z-10 pointer-coarse:before:content-['']";

export interface CornerCloseProps {
    label: string;
    onPress: () => void;
    /** The button, for a panel that moves the focus to it. */
    ref?: Ref<HTMLButtonElement>;
}

/** The ✕ on a panel's top right corner, inside a positioned parent: its
 *  24 px circle, and on a finger a ring of reach round it where nothing
 *  else takes the press. */
export function CornerClose({ label, onPress, ref }: CornerCloseProps) {
    return (
        <Button
            ref={ref}
            variant={ButtonVariant.Plain}
            label={label}
            onPress={onPress}
            className={`${farmPanelClass} ${closeReachClass} absolute -top-2 -right-2 size-6 rounded-full p-0`}
        >
            <Text size="xs" className="text-inherit">
                ✕
            </Text>
        </Button>
    );
}
