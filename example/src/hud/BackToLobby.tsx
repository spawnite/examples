import {
    Button,
    engineActions,
    InputPrompt,
    MenuItem,
    Text,
    useCoarsePointer,
    useMessage,
    useScenes,
} from "@spawnite/engine";
import { HintRow } from "./HintPanel";
import { messages } from "../messages";

/** Change only this page. Friends in a room keep playing. */
export function BackToLobby() {
    const scenes = useScenes();
    const label = useMessage(messages["lobby.back"]);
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
    const label = useMessage(messages["lobby.back"]);
    return <Button onPress={() => scenes.go("lobby")}>{label}</Button>;
}

export function LobbyHint() {
    const label = useMessage(messages["lobby.shortcut"]);
    if (useCoarsePointer()) return <Text>{label}</Text>;
    return (
        <HintRow label={label}>
            <InputPrompt input={engineActions.menu} />
        </HintRow>
    );
}
