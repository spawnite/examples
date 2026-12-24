import {
    DeviceClass,
    Game,
    QualityLevel,
    Scene,
    ShadowType,
    type QualityOptions,
} from "@spawnite/engine";
import { game } from "../game";
import { products } from "../products";
import { IslandScene } from "../scenes/IslandScene";

// The beach has its own painted shade. On touch, reserve the remaining
// frame for the moving crew and let the resolution recover in quieter views.
const quality: QualityOptions = {
    start: { [DeviceClass.Touch]: QualityLevel.Low },
    startPixelRatio: { [DeviceClass.Touch]: 1.4 },
    dynamicResolution: { minimumScale: 0.5 },
    levels: {
        [QualityLevel.Minimum]: {
            shadingLights: 0,
            farShadowMapSize: 0,
            cachedShadowMapSize: 0,
            multisampling: 0,
        },
        [QualityLevel.Low]: {
            cachedShadowMapSize: 0,
            multisampling: 0,
            farShadowMapSize: 0,
            shadingLights: 0,
        },
        [QualityLevel.Medium]: {
            shadingLights: 0,
            farShadowMapSize: 0,
            cachedShadowMapSize: 0,
            softShadows: true,
        },
        [QualityLevel.High]: {
            shadingLights: 0,
            farShadowMapSize: 0,
            cachedShadowMapSize: 0,
        },
    },
};
export const app = (
    <Game
        game={game}
        products={products}
        devtools={() => import("./devtools")}
        room={{ playerName: "Ada" }}
        quality={quality}
        //  The frame's soft shadow edges, with none of the grain three's
        //  filter shows.
        shadows={ShadowType.Tent}
        //  A point is half a decibel. The effects sit 5 dB under the music
        //  and the mix plays at about -25 LUFS, loud enough for a phone's
        //  speaker. A volume a player saved on the device stays.
        defaultVolumes={{ musicVolume: 96, effectsVolume: 86 }}
    >
        <Scene name="island" component={IslandScene} />
    </Game>
);
