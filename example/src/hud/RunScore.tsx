import { useState } from "react";
import {
    Button,
    ButtonVariant,
    Counter,
    Hud,
    Panel,
    PanelVariant,
    Slot,
} from "@spawnite/engine";
import {
    MatchScreen,
    MatchState,
    type MatchStatus,
    useMatch,
} from "@spawnite/engine/matches";
import { LobbyButton } from "./BackToLobby";

/** The score belongs to this run. The wallet keeps coins across runs. */
export function RunScore() {
    const match = useMatch();
    if (!match) return null;
    if (match.state === MatchState.Ended) return <RunResult match={match} />;

    return (
        <Hud>
            <Panel slot={Slot.Top} variant={PanelVariant.Glass}>
                <Counter
                    icon="target"
                    label="Rings"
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
    //  The next step answers the command. If refused, pause again.
    const playAgain = () => {
        setResetting(true);
        void match.reset().then(() => setResetting(false));
    };
    return (
        <MatchScreen
            victoryText="All rings cleared!"
            pause={!resetting}
            actions={
                <>
                    <Button
                        variant={ButtonVariant.Accent}
                        onPress={playAgain}
                        disabled={resetting}
                    >
                        Play again
                    </Button>
                    <LobbyButton />
                </>
            }
        />
    );
}
