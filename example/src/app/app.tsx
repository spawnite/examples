import {
    Game,
    Hud,
    Panel,
    PanelVariant,
    preloadMap,
    Scene,
    Slot,
    Text,
    useMessage,
    useWallet,
} from "@spawnite/engine";
import { game } from "../game";
import { messages } from "../messages";
import { Lobby } from "../scenes/Lobby";
import { Platforms } from "../scenes/Platforms";
import { Run } from "../scenes/Run";
import { preloadRunSounds } from "../views/RunFeedback";
import { RoomScene } from "./RoomScene";

//  The start scene's map and what its Landscape waits on, before the
//  canvas: one call, for the lobby's map, which the run and the platforms
//  stand on too.
preloadMap("meadow");

/** The wallet, at game level, so it reads the same in every scene. */
function Readout() {
    const { coins } = useWallet();
    const balance = useMessage(messages["wallet.coins"], {
        coins: String(coins),
    });

    return (
        <Hud>
            <Panel slot={Slot.TopRight} variant={PanelVariant.Glass}>
                <Text>{balance}</Text>
            </Panel>
        </Hud>
    );
}

export const app = (
    <Game
        game={game}
        defaultVolumes={{ effectsVolume: 80 }}
        devtools={() => import("./devtools")}
    >
        <Scene name="lobby" component={Lobby} />
        <Scene name="run" component={Run} preload={preloadRunSounds} />
        <Scene name="platforms" component={Platforms} />
        <RoomScene />
        <Readout />
    </Game>
);
