import { useEffect, useEffectEvent } from "react";
import { GamepadButton, takeInput, Text } from "@spawnite/engine";
import { MainButton, MainState } from "../kit/menu";
import { GarageActionKind, type GarageAction as Action } from "./garageRows";

/** The selected look's action and any reason it cannot be saved. */
export function GarageAction({
    action,
    line,
    onEquip,
}: {
    action: Action;
    line: string | null;
    onEquip: () => void;
}) {
    // A slider has no press of its own. Keep its horizontal steps and
    // let the pad's confirm button equip the preview.
    const equip = useEffectEvent(onEquip);
    useEffect(() => {
        if (!action.isEnabled) return;
        function confirm() {
            if (
                !document.activeElement?.matches(".ss-garage input[type=range]")
            )
                return false;
            equip();
            return true;
        }
        return takeInput({
            onGamepad: (button) => button === GamepadButton.South && confirm(),
        });
    }, [action.isEnabled]);
    if (action.kind === GarageActionKind.Equipped)
        return (
            <Text
                as="output"
                className="ss-k-plate ss-detail-button is-equipped"
            >
                {action.label}
            </Text>
        );
    return (
        <>
            <MainButton
                className="ss-detail-button"
                label={action.label}
                isCompact
                state={action.isEnabled ? MainState.Ready : MainState.Busy}
                onPress={onEquip}
            />
            {line ? (
                <Text as="output" className="ss-k-plate ss-garage-note">
                    {line}
                </Text>
            ) : null}
        </>
    );
}
