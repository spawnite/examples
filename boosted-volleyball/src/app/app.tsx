import {
    Game,
    GameOrientation,
    preloadMap,
    useImageTexture,
    useModel,
    Scene,
    Text,
    type RoomOptions,
} from "@spawnite/engine";
import { game } from "../game";
import { connectionText, railWords } from "../lobby/homeContent";
import { products } from "../products";
import { Court } from "../scenes/Court";
import { SRGBColorSpace } from "three";
import models from "../models.json";
import { sandMapPaths } from "../views/venue/beachSand";
import { bayMapPaths } from "../views/venue/GoldenBay";

/** The room's options, with no address: a dev page joins the room its
 *  own dev server started, and a page in the app's frame the seat the
 *  app took. `?room=` and `?name=` in the address go over both. */
const room: RoomOptions = {
    playerName: "Player",
    connectionText,
};

//  The start scene's map, before the canvas.
preloadMap("court");

// The room chooses placement. Both Home and a direct match use these files.
function preloadCourt(): undefined {
    useImageTexture.preload(sandMapPaths);
    useImageTexture.preload(bayMapPaths, { colorSpace: SRGBColorSpace });
    useModel.preload(models.volleyball.path);
}

export const app = (
    <Game
        game={game}
        products={products}
        shop={false}
        menu={{
            title: <Text className="ss-menu-title">{railWords.title}</Text>,
        }}
        orientation={GameOrientation.Landscape}
        devtools={() => import("./devtools")}
        room={room}
        defaultVolumes={{ musicVolume: 82 }}
    >
        <Scene name="court" component={Court} preload={preloadCourt} />
    </Game>
);
