import { useState } from "react";
import {
    Button,
    ButtonVariant,
    Counter,
    Hud,
    Panel,
    PanelVariant,
    Slot,
    useMessage,
} from "@spawnite/engine";
import {
    MatchScreen,
    MatchState,
    type MatchStatus,
    useMatch,
} from "@spawnite/engine/matches";
import { LobbyButton } from "./BackToLobby";
import { messages } from "../messages";

/** The score belongs to this run. The wallet keeps coins across runs. */
export function RunScore() {
    const match = useMatch();
    const rings = useMessage(messages["run.rings"]);
    if (!match) return null;
    if (match.state === MatchState.Ended) return <RunResult match={match} />;

    return (
        <Hud>
            <Panel slot={Slot.Top} variant={PanelVariant.Glass}>
                <Counter
                    icon="target"
                    label={rings}
                    value={`${match.score}/${match.scoreToWin}`}
                />
            </Panel>
        </Hud>
    );
}

interface RunResultProps {
    match: MatchStatus;
}

/** Play again keeps the meadow and camera mounted. */
function RunResult({ match }: RunResultProps) {
    const [resetting, setResetting] = useState(false);
    const victory = useMessage(messages["run.victory"]);
    const again = useMessage(messages["run.again"]);
    //  The next step answers the command. If refused, pause again.
    const playAgain = () => {
        setResetting(true);
        void match.reset().then(() => setResetting(false));
    };
    return (
        <MatchScreen
            victoryText={victory}
            pause={!resetting}
            actions={
                <>
                    <Button
                        variant={ButtonVariant.Accent}
                        onPress={playAgain}
                        disabled={resetting}
                    >
                        {again}
                    </Button>
                    <LobbyButton />
                </>
            }
        />
    );
}
