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

//  An island owned with friends: every page joins a room, which holds one
//  island and runs its rules; the HUD's invite sheet lists the player's islands.

/** The lanterns' light pool: each light cost about 1.4 ms of GPU a frame
 *  at Low, measured on an M2 Pro at 852 by 393, so a phone lights two and
 *  a desktop six, where the engine's pool
 *  holds 0 at Minimum, 4 at Low and 12 above. */
const quality: QualityOptions = {
    //  Every phone and tablet starts at High, over the engine's Low: an
    //  iPhone 17 Pro holds the island at High at 60 fps, and Safari masks
    //  the renderer that would tell it from a weaker phone. Dynamic resolution, on where the pointer is a
    //  finger, lowers the pixels on a phone that falls behind.
    start: { [DeviceClass.Touch]: QualityLevel.High },
    //  On for a computer too, over the engine's off: High at a laptop's
    //  full pixel density drew 53 frames a second on an M2 Pro and 123 at
    //  half of it, so the scaler lowers the pixels where frames
    //  fall behind, and the player's row still turns it off.
    dynamicResolution: true,
    levels: {
        [QualityLevel.Minimum]: { shadingLights: 2 },
        //  Low draws the sun's shadow from the far map of what stands still
        //  alone, at 2048 over 200 m each side of the camera, texels of 20 cm
        //  at most in place of 59 cm, cached rather than drawn each frame. A
        //  live cascade at Low drew 79 more draws and 260,000 more
        //  triangles, past the phone budget.
        [QualityLevel.Low]: {
            farShadowMapSize: 2048,
            farShadowDistance: 200,
            shadingLights: 2,
        },
        //  The tent's soft edges at Medium too: at Low they cost the base
        //  0.23 to 0.41 ms of an RTX 2070's frame, and Low keeps the
        //  engine's hard edges for a phone.
        [QualityLevel.Medium]: { shadingLights: 6, softShadows: true },
        [QualityLevel.High]: { shadingLights: 6 },
    },
};

export const app = (
    <Game
        game={game}
        products={products}
        //  The More sheet's Outfits and boats row opens the shop: the
        //  HUD's own Shop spends the island's coins, so the engine's menu
        //  carries no second Shop row.
        shop={{ menuEntry: false }}
        devtools={() => import("./devtools")}
        room={{ playerName: "Ada" }}
        quality={quality}
        //  The frame's soft shadow edges, with none of the grain three's
        //  filter shows.
        shadows={ShadowType.Tent}
        //  The engine starts the effects at 100, and the island's chimes,
        //  presses and loops read loud from the map camera, so they start
        //  at half; a volume a player saved on the device stays.
        defaultVolumes={{ effectsVolume: 50 }}
    >
        <Scene name="island" component={IslandScene} />
    </Game>
);
