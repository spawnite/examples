//  The forest's canopy, which a page alone draws, fills the dressing's
//  slot as this entry loads; a room never loads it.
import "./forestCanopy";
import {
    DeviceClass,
    Game,
    QualityLevel,
    type QualityOptions,
    Scene,
    type RoomOptions,
} from "@spawnite/engine";
import { game } from "../game";
import { preloadItemPictures } from "../items/preloadPictures";
import { products } from "../products";
import { DeepHeld } from "../scenes/DeepHeld";
import { ForestEdge } from "../scenes/ForestEdge";
import { ForestEdgeStand } from "../scenes/ForestEdgeStand";
import { ForestEdgeStandNoon } from "../scenes/ForestEdgeStandNoon";
import { Gathering } from "../scenes/Gathering";
import { HundredBench } from "../scenes/HundredBench";
import { KeeperFixture } from "../scenes/KeeperFixture";
import { Night } from "../scenes/Night";
import { NightHeld } from "../scenes/NightHeld";
import { RegisterTest } from "../scenes/RegisterTest";
import { RockPreview } from "../scenes/RockPreview";
import { TwilightHeld } from "../scenes/TwilightHeld";
import { Valley } from "../scenes/Valley";
import {
    gameTitle,
    LastLightLoadingScreen,
} from "../hud/LastLightLoadingScreen";
import { ResultCardWarmHud } from "../hud/ResultCardWarmHud";

//  The item pictures start loading with the page, beside its first frame,
//  so a first open of the bag or the bench draws them at once.
if (typeof document !== "undefined") preloadItemPictures();

//  Last Light opens on the valley, the forest on the 2.4 km map, in the
//  world's room, and on the forest edge, the old slice, with
//  ?gameMap=forest-edge. ForestEdgeStand spawns on the forest edge at the
//  stand the checks read, ForestEdgeStandNoon the same under a held noon,
//  Gathering and Night each play one mechanic on its map, and RegisterTest
//  is the painted register's test. NightBench is no page's: simulate and a
//  room's bench name it. HundredBench is the page a profile joins to the
//  hundred's bench room with. KeeperFixture is the keeper's integration
//  fixture on the engine's animation stages, which its recipe opens.
//  RockPreview stands the mineable rocks' states on the valley.

/** Let the dev server supply the room address. A copy of the game can
 *  start on any free port. Use `?room=` and `?name=` to override it. */
const room: RoomOptions = { playerName: "Ada" };

/** The forest edge's floor is a laptop at Low, which keeps the engine's
 *  own shadow there: the sun's cached shadow of what stands still holds
 *  the pools of sun on the floor with no live cascade. High keeps the
 *  engine's grass reach: the painted register draws the lawn as a colour
 *  mass past the player's feet. */
//  The sun's cached shadow reaches 90 m round the camera at every level,
//  so it hands the trees' shade to the coarser far map over one band, 60 to
//  75 m out, for every player: at the engine's reach, 1.5 times each
//  level's cascades, the hand-off sat at 40 m at Low and 54 m at High, and
//  at Low it changed 3.2% of the forest edge's frame.
const cachedShadowDistance = 90;

const quality: QualityOptions = {
    start: {
        [DeviceClass.GraphicsCard]: QualityLevel.Medium,
        [DeviceClass.Computer]: QualityLevel.Low,
    },
    //  A computer with no recent card starts at Low, which drew ratio 1, so
    //  its 3D resolution starts there: 50% on a 2x screen, where the
    //  engine's 1.5, fitted to its own Medium start, draws 70%.
    startPixelRatio: { [DeviceClass.Computer]: 1 },
    levels: {
        //  Minimum lays its cut leaves' depth first, as Low does: at the
        //  screen's ratio their overdraw cost an RTX 2070 30.7 ms of a 2x
        //  frame without it and 13.2 ms with it, under Low's 14.5.
        [QualityLevel.Minimum]: {
            cachedShadowDistance,
            cutoutDepthPrepassDraws: 32,
        },
        //  Low lays its cut leaf levels' depth first, up to 32 draws on
        //  WebGPU as at Medium, so its card runs no heavier than Medium's.
        //  The separate `impostorDepthPrepass` flag stays off, and an
        //  impostor's cut cards may still take one of the 32 draws. The cap
        //  bounds the draws the pass adds to the main thread.
        [QualityLevel.Low]: {
            cachedShadowDistance,
            cutoutDepthPrepassDraws: 32,
        },
        //  No live sun or moon cascades at High either, as at Medium, a
        //  trial: with 20 players in view, 78% of High's cascade draws were
        //  carried gear, and the cached map already holds the still shade.
        //  Each body stands on the engine's cue shadow. The cascades' reach
        //  stays 40 m for a switch back, where the engine's High reaches 60
        //  and Unity's URP High 50: at 60 a 21:9 view's corner reached past
        //  the cached square.
        //  Set D's field to 40 m at High and 28 m at Medium, where the
        //  engine's reach 70 and 40: past it the covers' far cards carry the
        //  short field in the ground's far colour, which matches the blades
        //  drawn to the horizon. The whole field to 70 m took the
        //  forest edge's GPU frame from 14 to 35 ms at 2560x1440 High on an
        //  RTX 2070.
        //  No depth pre-pass at High or Medium: it cost more than it saved
        //  on a desktop RTX 4070 SUPER and an RTX 2070, as the performance
        //  page says.
        //  No ground detail at High either, as at Medium and Low: the detail
        //  cost 0.2 to 1.5 ms of an RTX 2070's frame at 3440x1440, and a blind
        //  reader saw no difference in the forest or at the Pine.
        //  High lays its cut leaf levels' depth first, as the performance
        //  page prices it.
        [QualityLevel.High]: {
            depthPrepass: false,
            cutoutDepthPrepassDraws: 32,
            shadowDistance: 40,
            cachedShadowDistance,
            shadowMapSize: 0,
            grassNear: 15,
            grassFar: 40,
            grassBunchFar: 6,
            groundDetail: false,
        },
        //  No ground detail at Medium, as at Low: the detail's relief under
        //  the low dusk sun and the moon stood a character out against the
        //  ground behind it, by 10 to 14 steps of 255 at dusk and 9 to 11 at
        //  night at the spawn, where High's longer grass reach
        //  covers that ground. Without it Medium reads within 4 of every
        //  level, so no level shows one player more.
        //  No live sun or moon cascades at Medium, as at Low, a trial: the
        //  cached 90 m map holds the still shade, and a character takes the
        //  engine's direct shadow, the streak Low draws. On the reference
        //  desktop at 3440x1440, with the leaf pre-pass on, dropping them
        //  took 0.6 to 1.0 ms off the main thread's median frame and 0.19 to
        //  0.40 ms off the card's in five scenes. Unreal's
        //  Android_Low and URP's Low cast no dynamic sun shadow either, as
        //  the engine's Low says. The cascades' reach stays 40 m for a switch
        //  back: at the engine's 60 the view's
        //  corner on a 21:9 screen reached past the cached shadow's square,
        //  and the forest drew 20% brighter than High.
        //  No screen-space ambient occlusion at
        //  Medium: its pass cost 2.3 ms of an RTX 2070's frame at 3440x1440,
        //  about 1 ms on a desktop card, and a blind reader saw nothing at
        //  noon; at night the lantern's pool reads about 12% brighter without
        //  it, as at Low. Unreal keeps a cheaper occlusion at Medium and drops
        //  it at Low; URP's template drops it on its Performant renderer (from
        //  memory, not read): Medium here sits at the low end of that range.
        //  Medium also lays its cut leaf levels' depth first at 32, matching
        //  High, whose tree levels it draws, for about 5% more main-thread
        //  instructions alone at night, as the performance page prices it.
        [QualityLevel.Medium]: {
            depthPrepass: false,
            cutoutDepthPrepassDraws: 32,
            shadowDistance: 40,
            ambientOcclusion: false,
            cachedShadowDistance,
            shadowMapSize: 0,
            grassNear: 10,
            grassFar: 28,
            groundDetail: false,
        },
    },
};

export const app = (
    <Game
        game={game}
        //  The first load on a computer, measured 2026-12-18 on a fresh
        //  profile, WebGL on an RTX 3070 Ti, which paces a new player's
        //  loading bar.
        loadingTimes={{ assetsSeconds: 15, shadersSeconds: 16 }}
        products={products}
        room={room}
        quality={quality}
        devtools={() => import("./devtools")}
        loadingScreen={LastLightLoadingScreen}
        //  A screen of the game's own hands the menu no title, and the
        //  store page's name is longer, so the menu takes the short one.
        menu={{ title: gameTitle }}
        //  The deep plugin's HUD shows a knockout's time and its give-up.
        respawnScreen={false}
    >
        <Scene name="deep-held" component={DeepHeld} />
        <Scene name="forest-edge" component={ForestEdge} />
        <Scene name="forest-edge-stand" component={ForestEdgeStand} />
        <Scene name="forest-edge-stand-noon" component={ForestEdgeStandNoon} />
        <Scene name="gathering" component={Gathering} />
        <Scene name="hundred-bench" component={HundredBench} />
        <Scene name="keeper-fixture" component={KeeperFixture} />
        <Scene name="night" component={Night} />
        <Scene name="night-held" component={NightHeld} />
        <Scene name="register-test" component={RegisterTest} />
        <Scene name="rock-preview" component={RockPreview} />
        <Scene name="twilight-held" component={TwilightHeld} />
        <Scene name="valley" component={Valley} />
        {/*  Beside the scenes, so it is ready when the warm-up starts. */}
        <ResultCardWarmHud />
    </Game>
);
