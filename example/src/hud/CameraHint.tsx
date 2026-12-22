import {
    CameraTrait,
    engineActions,
    InputPrompt,
    InputType,
    readBoundKeys,
    Stack,
    Text,
    useCoarsePointer,
    usePreferredInput,
    useWorldRead,
} from "@spawnite/engine";
import { characters } from "@spawnite/engine/characters";
import { kicks } from "../behaviours/kicks.plugin";
import { LobbyHint } from "./BackToLobby";
import { HintPanel, HintRow } from "./HintPanel";

interface MeadowControlsProps {
    run?: boolean;
}

/** The default camera's gestures and lock shortcut. */
export function CameraHint() {
    const isTouch = useCoarsePointer();
    const isGamepad = usePreferredInput() === InputType.Gamepad;
    //  A gamepad has no camera lock, and no zoom until controls({ gamepad })
    //  gives it buttons.
    if (isGamepad) return <HintRow label="Look">Right stick</HintRow>;
    if (isTouch)
        return (
            <>
                <Text>Drag to look</Text>
                <Text>Pinch to zoom</Text>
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

    //  First person also uses mouse movement to look, without
    //  changing the lock the player chose.
    return (
        <>
            <HintRow label="Look">
                {isLocked || isFirstPerson ? "Move mouse" : "Drag right button"}
            </HintRow>
            <ZoomHint />
            {isToggleEnabled && (
                <Text
                    as="div"
                    className="flex items-center gap-2 border-t border-menu-edge pt-2"
                >
                    <Text className="text-menu-ink/75">Camera lock</Text>
                    <Text
                        as="output"
                        size="base"
                        aria-label="Camera lock"
                        className={`mr-auto font-bold ${isLocked ? "text-(--hud-accent)" : "text-menu-ink"}`}
                    >
                        {isLocked ? "On" : "Off"}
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
    if (zoomIn.includes("WheelUp") && zoomOut.includes("WheelDown"))
        return <HintRow label="Zoom">Scroll</HintRow>;
    return (
        <>
            {zoomIn.length > 0 && (
                <HintRow label="Zoom in">
                    <InputPrompt input={engineActions.zoomIn} />
                </HintRow>
            )}
            {zoomOut.length > 0 && (
                <HintRow label="Zoom out">
                    <InputPrompt input={engineActions.zoomOut} />
                </HintRow>
            )}
        </>
    );
}

/** The meadow's shared controls, with the two extra actions in Run. */
export function MeadowControls({ run = false }: MeadowControlsProps) {
    return (
        <HintPanel>
            <Stack
                className={`contents pointer-coarse:grid pointer-coarse:grid-flow-col pointer-coarse:gap-x-3 pointer-coarse:gap-y-1 ${run ? "pointer-coarse:grid-rows-3" : "pointer-coarse:grid-rows-2"}`}
            >
                <HintRow label="Move">
                    <InputPrompt input={characters.inputs.move} />
                </HintRow>
                <HintRow label="Jump">
                    <InputPrompt input={characters.inputs.jump} />
                </HintRow>
                {run && (
                    <HintRow label="Kick">
                        <InputPrompt input={kicks.inputs.kick} />
                    </HintRow>
                )}
                <CameraHint />
                {run && <LobbyHint />}
            </Stack>
        </HintPanel>
    );
}
