import type { Ref } from "react";
import { Button, ButtonVariant, Panel, Slot, Text } from "@spawnite/engine";
import { useLayoutEffect } from "react";
import { useActiveTutorial } from "@spawnite/engine/tutorials";
import { Sheet, useHud } from "./hudStore";
import { useIsRecipesNew } from "./MoreSheet";
import { SunTag } from "./SunTag";

/** The More button on the right, directly above the shop's crate, so both
 *  menu buttons stand in one stack under the thumb, as Hay Day and
 *  Township stack theirs. It opens the sheet of the island's destinations. */
export function MoreButton() {
    const openMore = useHud((state) => state.openMore);
    const setMoreButton = useHud((state) => state.setMoreButton);
    const isNew = useIsRecipesNew();
    const button = useHud((state) => state.moreButton);
    const isClear = useHud(
        (state) => state.sheet === Sheet.None && !state.isConfirming,
    );
    const isTeaching = useActiveTutorial() !== null;
    useLayoutEffect(() => {
        if (!button || !isClear || !isTeaching) return;
        // ponytail: engine 0.2.0 exempts only its menu from the tap block.
        // Remove this when games can name their own controls. Keep the
        // attribute off More in dialogs, where the engine copies its menu.
        button.setAttribute("data-menu-button", "");
        return () => button.removeAttribute("data-menu-button");
    }, [button, isClear, isTeaching]);
    return <MorePlank ref={setMoreButton} isNew={isNew} onPress={openMore} />;
}

export interface MorePlankProps {
    /** Whether a row of the sheet is marked New, which the button marks
     *  too. */
    isNew: boolean;
    onPress: () => void;
    ref?: Ref<HTMLButtonElement>;
}

/** A wooden plank with three parchment dots and the word More under them,
 *  smaller than the shop's crate, which the thumb finds first, in its
 *  place over the crate. */
export function MorePlank({ isNew, onPress, ref }: MorePlankProps) {
    return (
        <Panel slot={Slot.BottomRight} order={2} className="island-hud">
            <Button
                ref={ref}
                variant={ButtonVariant.Plain}
                label={isNew ? "More: new" : "More"}
                onPress={onPress}
                className="island-wood relative p-1.5 text-[1em]"
                classNames={{ icon: "flex-col items-center gap-1" }}
            >
                <Text
                    as="span"
                    aria-hidden
                    className="island-more-dots mx-1.5 mt-1.5"
                >
                    {""}
                </Text>
                <Text
                    as="span"
                    className="island-button island-caption island-button-cream island-outlined text-[0.95em]"
                >
                    More
                </Text>
                {isNew && (
                    <SunTag
                        label="New"
                        className="absolute -top-2 -right-2 text-[1rem]"
                    />
                )}
            </Button>
        </Panel>
    );
}
