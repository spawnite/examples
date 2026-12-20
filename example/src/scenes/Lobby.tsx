import {
    Button,
    ButtonVariant,
    InputPrompt,
    type PageActionHandle,
    readBoundKeys,
    readKeyShortcut,
    useAction,
    Hud,
    Stack,
    Panel,
    PanelVariant,
    Slot,
    Tap,
    Text,
    isAuthoritative,
    useScenes,
    useWorld,
    Views,
    Landscape,
} from "@spawnite/engine";
import { noon } from "@spawnite/engine/looks/noon";
import { LobbyCamera } from "../views/RunCamera";
import { MeadowControls } from "../hud/CameraHint";
import { runs } from "../behaviours/runs.plugin";
import { kicks } from "../behaviours/kicks.plugin";
import { hideStockTallTree, LobbyTrees } from "../views/LobbyTrees";
import { Robot } from "../entities/Robot";
import { StillDay } from "../behaviours/StillDay";

//  A room and `spawnite simulate` load this file alone, so it exports the
//  game's plugins and its save.
export { game } from "../game";

/** A room keeps stepping Run while this page shows the lobby. Both
 *  scenes use the same ground so the page can predict movement. */
export function Lobby() {
    return (
        <Landscape map="meadow" look={noon} scatter={hideStockTallTree}>
            {/*  The day stands still at the look's hour. Take StillDay out to
                let the day run, night included. */}
            <StillDay />
            <Robot position={[2, 0, 0]} />
            <LobbyTrees />
            <Views>
                <LobbyCamera />
                <Hud>
                    <MeadowControls />
                    <LobbyButtons />
                    {/*  No ball here, so no Kick button beside the engine's
                        stick and Jump. */}
                    <Tap input={kicks.inputs.kick} hidden />
                </Hud>
            </Views>
        </Landscape>
    );
}

function readShortcuts(action: PageActionHandle) {
    return (
        readBoundKeys(action).map(readKeyShortcut).filter(Boolean).join(" ") ||
        undefined
    );
}

function LobbyButtons() {
    const scenes = useScenes();
    const isAlone = isAuthoritative(useWorld());
    const play = () => scenes.go("run");
    const climb = () => scenes.go("platforms");
    useAction(runs.actions.play, { onPress: play });
    useAction(runs.actions.platforms, { enabled: isAlone, onPress: climb });

    return (
        <Panel
            slot={Slot.Bottom}
            variant={PanelVariant.Glass}
            className="gap-1 pointer-coarse:landscape:py-1"
        >
            <Text className="text-center">
                Send the ball through all three rings.
            </Text>
            <Stack className="grid w-full grid-flow-col auto-cols-fr gap-2">
                <Button
                    variant={ButtonVariant.Accent}
                    label="Play"
                    keyShortcuts={readShortcuts(runs.actions.play)}
                    onPress={play}
                >
                    Play
                    <InputPrompt
                        input={runs.actions.play}
                        className="ml-2 pointer-coarse:hidden"
                    />
                </Button>
                {isAlone && (
                    <Button
                        label="Platforms"
                        keyShortcuts={readShortcuts(runs.actions.platforms)}
                        onPress={climb}
                    >
                        Platforms
                        <InputPrompt
                            input={runs.actions.platforms}
                            className="ml-2 pointer-coarse:hidden"
                        />
                    </Button>
                )}
            </Stack>
        </Panel>
    );
}
