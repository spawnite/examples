import { InputType, Text, usePreferredInput } from "@spawnite/engine";
import type { Ref } from "react";
import { stripWords } from "../../../lobby/homeContent";
import type { StripView } from "../../../lobby/searchStrip";
import { QuietButton } from "./buttons";
import { MenuPress } from "./press";

/** The queue owns the only Cancel. Pages place the strip and route the
 * shortcut. In open practice the pad's West button still powerslides. */
export function SearchStrip({
    strip,
    onCancel,
    isPadShortcutShown = true,
    isPending = false,
    isParked = false,
    ref,
}: {
    strip: Omit<StripView, "nextMode">;
    onCancel: () => void;
    isPadShortcutShown?: boolean;
    isPending?: boolean;
    isParked?: boolean;
    ref?: Ref<HTMLButtonElement>;
}) {
    const isPad = usePreferredInput() === InputType.Gamepad;
    return (
        <Text
            as="output"
            className={`ss-k ss-strip${strip.isWorking ? "" : " is-found"}`}
        >
            {strip.isWorking ? (
                <Text className="ss-spinner">{null}</Text>
            ) : null}
            <Text className="ss-strip-text">
                <Text className="ss-strip-head">
                    <Text className="ss-strip-title">{strip.title}</Text>
                    {strip.clock ? (
                        <>
                            {" "}
                            <Text className="ss-strip-clock">
                                {strip.clock}
                            </Text>
                        </>
                    ) : null}
                </Text>
                {strip.line ? (
                    <Text className="ss-strip-line">{strip.line}</Text>
                ) : null}
            </Text>
            {strip.canCancel || isPending ? (
                <QuietButton
                    ref={ref}
                    onPress={onCancel}
                    isBusy={isPending}
                    className={`ss-strip-button${isParked ? " is-parked" : ""}`}
                    label={stripWords.cancel}
                    shortcut={
                        isPad && !isPadShortcutShown
                            ? undefined
                            : MenuPress.CancelSearch
                    }
                />
            ) : null}
        </Text>
    );
}
