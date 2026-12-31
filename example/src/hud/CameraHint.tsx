import {
    CameraTrait,
    engineActions,
    InputPrompt,
    InputType,
    readBoundKeys,
    Stack,
    Text,
    useCoarsePointer,
    useMessage,
    usePreferredInput,
    useWorldRead,
} from "@spawnite/engine";
import { characters } from "@spawnite/engine/characters";
import { kicks } from "../behaviours/kicks.plugin";
import { LobbyHint } from "./BackToLobby";
import { HintPanel, HintRow } from "./HintPanel";
import { messages } from "../messages";

interface MeadowControlsProps {
    run?: boolean;
}

/** The default camera's gestures and lock shortcut. */
export function CameraHint() {
    const isTouch = useCoarsePointer();
    const isGamepad = usePreferredInput() === InputType.Gamepad;
    const look = useMessage(messages["controls.look"]);
    const stick = useMessage(messages["controls.rightStick"]);
    const drag = useMessage(messages["controls.dragToLook"]);
    const pinch = useMessage(messages["controls.pinchToZoom"]);
    //  A gamepad has no camera lock, and no zoom until controls({ gamepad })
    //  gives it buttons.
    if (isGamepad) return <HintRow label={look}>{stick}</HintRow>;
    if (isTouch)
        return (
            <>
                <Text>{drag}</Text>
                <Text>{pinch}</Text>
            </>
        );
    return <MouseCameraHint />;
}

function MouseCameraHint() {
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
    const look = useMessage(messages["controls.look"]);
    const gesture = useMessage(
        messages[
            isLocked || isFirstPerson
                ? "controls.moveMouse"
                : "controls.dragRightButton"
        ],
    );
    const lock = useMessage(messages["controls.cameraLock"]);
    const lockState = useMessage(
        messages[isLocked ? "controls.on" : "controls.off"],
    );

    //  First person also uses mouse movement to look, without
    //  changing the lock the player chose.
    return (
        <>
            <HintRow label={look}>{gesture}</HintRow>
            <ZoomHint />
            {isToggleEnabled && (
                <Text
                    as="div"
                    className="flex items-center gap-2 border-t border-menu-edge pt-2"
                >
                    <Text className="text-menu-ink/75">{lock}</Text>
                    <Text
                        as="output"
                        size="base"
                        aria-label={lock}
                        className={`mr-auto font-bold ${isLocked ? "text-(--hud-accent)" : "text-menu-ink"}`}
                    >
                        {lockState}
                    </Text>
                    <InputPrompt input={engineActions.cameraLock} />
                </Text>
            )}
        </>
    );
}

/** A wheel takes one gesture. Separate keys need their directions. */
function ZoomHint() {
    const zoomIn = readBoundKeys(engineActions.zoomIn);
    const zoomOut = readBoundKeys(engineActions.zoomOut);
    const zoom = useMessage(messages["controls.zoom"]);
    const scroll = useMessage(messages["controls.scroll"]);
    const zoomInLabel = useMessage(messages["controls.zoomIn"]);
    const zoomOutLabel = useMessage(messages["controls.zoomOut"]);
    if (zoomIn.includes("WheelUp") && zoomOut.includes("WheelDown"))
        return <HintRow label={zoom}>{scroll}</HintRow>;
    return (
        <>
            {zoomIn.length > 0 && (
                <HintRow label={zoomInLabel}>
                    <InputPrompt input={engineActions.zoomIn} />
                </HintRow>
            )}
            {zoomOut.length > 0 && (
                <HintRow label={zoomOutLabel}>
                    <InputPrompt input={engineActions.zoomOut} />
                </HintRow>
            )}
        </>
    );
}

/** The meadow's shared controls, with the two extra actions in Run. */
export function MeadowControls({ run = false }: MeadowControlsProps) {
    const move = useMessage(messages["controls.move"]);
    const jump = useMessage(messages["controls.jump"]);
    const kick = useMessage(messages["controls.kick"]);
    return (
        <HintPanel>
            <Stack
                className={`contents pointer-coarse:grid pointer-coarse:grid-flow-col pointer-coarse:gap-x-3 pointer-coarse:gap-y-1 ${run ? "pointer-coarse:grid-rows-3" : "pointer-coarse:grid-rows-2"}`}
            >
                <HintRow label={move}>
                    <InputPrompt input={characters.inputs.move} />
                </HintRow>
                <HintRow label={jump}>
                    <InputPrompt input={characters.inputs.jump} />
                </HintRow>
                {run && (
                    <HintRow label={kick}>
                        <InputPrompt input={kicks.inputs.kick} />
                    </HintRow>
                )}
                <CameraHint />
                {run && <LobbyHint />}
            </Stack>
        </HintPanel>
    );
}
