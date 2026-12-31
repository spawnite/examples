import {
    CameraTrait,
    engineActions,
    InputPrompt,
    InputType,
    readBoundKeys,
    Text,
    useCoarsePointer,
    useLocale,
    usePreferredInput,
    useWorldRead,
} from "@spawnite/engine";
import { stockMessages } from "@spawnite/engine/messages";
import { HintRow } from "./HintPanel";
import { hintMessages } from "./messages";

/** The default camera's gestures and lock shortcut. */
export function CameraHint() {
    const { formatMessage } = useLocale();
    const isTouch = useCoarsePointer();
    const isGamepad = usePreferredInput() === InputType.Gamepad;
    //  A gamepad has no camera lock, and no zoom until controls({ gamepad })
    //  gives it buttons.
    if (isGamepad)
        return (
            <HintRow label={formatMessage(hintMessages["hint.look"])}>
                {formatMessage(stockMessages["gamepad.right-stick"])}
            </HintRow>
        );
    if (isTouch)
        return (
            <>
                <Text>{formatMessage(hintMessages["hint.drag-to-look"])}</Text>
                <Text>{formatMessage(hintMessages["hint.pinch-to-zoom"])}</Text>
            </>
        );
    return <MouseCameraHint />;
}

function MouseCameraHint() {
    const { formatMessage } = useLocale();
    const lockLabel = formatMessage(stockMessages["input.action.camera-lock"]);
    const { isLocked, isFirstPerson, isToggleEnabled } = useWorldRead(
        (world) => {
            const camera = world.queryFirst(CameraTrait)?.get(CameraTrait);
            return {
                isLocked: camera?.locked,
                isFirstPerson: camera?.firstPersonView,
                isToggleEnabled: camera?.lockToggle,
            };
        },
    );

    //  First person also uses mouse movement to look, without
    //  changing the lock the player chose.
    return (
        <>
            <HintRow label={formatMessage(hintMessages["hint.look"])}>
                {formatMessage(
                    isLocked || isFirstPerson
                        ? hintMessages["hint.move-mouse"]
                        : hintMessages["hint.drag-right-button"],
                )}
            </HintRow>
            <ZoomHint />
            {isToggleEnabled && (
                <Text
                    as="div"
                    className="flex items-center gap-2 border-t border-menu-edge pt-2"
                >
                    <Text className="text-menu-ink/75">{lockLabel}</Text>
                    <Text
                        as="output"
                        size="base"
                        aria-label={lockLabel}
                        className={`mr-auto font-bold ${isLocked ? "text-(--hud-accent)" : "text-menu-ink"}`}
                    >
                        {formatMessage(
                            isLocked
                                ? hintMessages["hint.on"]
                                : stockMessages["settings.off"],
                        )}
                    </Text>
                    <InputPrompt input={engineActions.cameraLock} />
                </Text>
            )}
        </>
    );
}

/** A wheel takes one gesture. Separate keys need their directions. */
function ZoomHint() {
    const { formatMessage } = useLocale();
    const zoomIn = readBoundKeys(engineActions.zoomIn);
    const zoomOut = readBoundKeys(engineActions.zoomOut);
    if (zoomIn.includes("WheelUp") && zoomOut.includes("WheelDown"))
        return (
            <HintRow label={formatMessage(hintMessages["hint.zoom"])}>
                {formatMessage(hintMessages["hint.scroll"])}
            </HintRow>
        );
    return (
        <>
            {zoomIn.length > 0 && (
                <HintRow
                    label={formatMessage(stockMessages["input.action.zoom-in"])}
                >
                    <InputPrompt input={engineActions.zoomIn} />
                </HintRow>
            )}
            {zoomOut.length > 0 && (
                <HintRow
                    label={formatMessage(
                        stockMessages["input.action.zoom-out"],
                    )}
                >
                    <InputPrompt input={engineActions.zoomOut} />
                </HintRow>
            )}
        </>
    );
}
