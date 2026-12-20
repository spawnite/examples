import {
    Button,
    engineActions,
    InputPrompt,
    MenuItem,
    Text,
    useCoarsePointer,
    useScenes,
} from "@spawnite/engine";
import { HintRow } from "./HintPanel";

const label = "Back to lobby";

/** Change only this page. Friends in a room keep playing. */
export function BackToLobby() {
    const scenes = useScenes();
    return (
        <MenuItem
            placement="top"
            label={label}
            onPress={() => scenes.go("lobby")}
        />
    );
}

export function LobbyButton() {
    const scenes = useScenes();
    return <Button onPress={() => scenes.go("lobby")}>{label}</Button>;
}

export function LobbyHint() {
    if (useCoarsePointer()) return <Text>Menu → Lobby</Text>;
    return (
        <HintRow label="Menu → Lobby">
            <InputPrompt input={engineActions.menu} />
        </HintRow>
    );
}
