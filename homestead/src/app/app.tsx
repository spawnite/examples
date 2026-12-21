import {
    monsterScarecrowBoss,
    monsterScarecrowRail,
    monsterSnapPea,
    monsterTrainingDummy,
} from "@spawnite/assets/sprites";
import {
    DeviceClass,
    Game,
    preloadMap,
    preloadSound,
    QualityLevel,
    runAfterLoadingScreen,
    Scene,
    useSpriteTexture,
    type QualityOptions,
} from "@spawnite/engine";
import { game } from "../game";
import { freeSwatches, products } from "../products";
import { isSwordCrafted } from "../farm/benchWeapons";
import { fightSounds } from "../farm/fightSounds";
import { FarmMap, FarmMapTrait, mapFiles } from "../farm/maps";
import { defaultChoice, readOutfitLook } from "../farm/outfits";
import {
    preloadAppearanceSheet,
    type PlayerAppearance,
} from "../kits/diorama-village";
import { farmOpeningLooks } from "../scenes/Farm";
import { FarmOrTown, isNewFarm, opensTown } from "../scenes/FarmOrTown";
import { Glade } from "../scenes/Glade";
import { Harbour, harbourOpeningLooks } from "../scenes/Harbour";
import { Mine } from "../scenes/Mine";
import { MineInside } from "../scenes/MineInside";
import { townMap } from "../scenes/Town";
import { Village, villageOpeningLooks } from "../scenes/Village";
import { FarmRefusalNotice } from "../farm/Refusals";
import { FallScreen } from "../combat/views/FallScreen";

/** The farmer's look, whose face the outfits tile shows on every map but
 *  the glade, and which the town's players wear. */
const farmerLook = readOutfitLook(defaultChoice);

/** Starts a map's file, its physics, the sheets of the looks it opens
 *  with and those of its enemies, as each scene's preload does once the
 *  page has chosen it. */
function startOpening(
    map: string,
    looks: readonly PlayerAppearance[] = [],
    enemySheets: readonly string[] = [],
) {
    preloadMap(map);
    for (const look of looks) preloadAppearanceSheet(look);
    for (const sheet of enemySheets) useSpriteTexture.preload(sheet);
}

/** A phone or tablet starts at Low, the engine's own start. Safari does not
 *  tell a current iPhone Pro, which holds High, from an older iPhone, and
 *  Medium draws the farm in more than twice Low's draws, which the main
 *  thread pays for: a Galaxy S21 already spends 20 ms a frame there at Low.
 *  A player can pick a higher level in Settings. */
const quality: QualityOptions = {
    start: { [DeviceClass.Touch]: QualityLevel.Low },
};

export const app = (
    <Game
        game={game}
        products={products}
        shop={{ freeSwatches }}
        devtools={() => import("./devtools")}
        refusalNotice={FarmRefusalNotice}
        respawnScreen={FallScreen}
        //  How to play lists the keys, and so does Settings.
        menu={{ controls: false }}
        //  A map change's card lifts before the next map's first frame,
        //  and the canvas draws nothing between: black there, as the door's
        //  fade opens on, rather than the page's white.
        transparent={false}
        quality={quality}
    >
        <Scene
            name={FarmMap.Farm}
            component={FarmOrTown}
            preload={({ world }) => {
                //  The farm's scene draws the town in a room, and switches a
                //  new farm to the glade, whose own preload starts its files.
                if (opensTown(world)) startOpening(townMap, [farmerLook]);
                else if (!isNewFarm(world)) {
                    startOpening(
                        mapFiles[FarmMap.Farm],
                        [farmerLook, ...farmOpeningLooks],
                        [
                            monsterSnapPea,
                            monsterTrainingDummy,
                            monsterScarecrowBoss,
                            monsterScarecrowRail,
                        ],
                    );
                    //  The farm has no bench to make the sword at.
                    if (isSwordCrafted(world)) preloadSound(fightSounds);
                }
            }}
        />
        <Scene
            name={FarmMap.Village}
            component={Village}
            preload={() => {
                startOpening(mapFiles[FarmMap.Village], [
                    farmerLook,
                    ...villageOpeningLooks,
                ]);
            }}
        />
        <Scene
            name={FarmMap.Harbour}
            component={Harbour}
            preload={() => {
                startOpening(mapFiles[FarmMap.Harbour], [
                    farmerLook,
                    ...harbourOpeningLooks,
                ]);
            }}
        />
        <Scene
            name={FarmMap.Mine}
            component={Mine}
            preload={() => {
                startOpening(mapFiles[FarmMap.Mine], [farmerLook]);
            }}
        />
        <Scene
            name={FarmMap.Glade}
            component={Glade}
            preload={({ world }) => {
                startOpening(
                    mapFiles[FarmMap.Glade],
                    [],
                    [monsterTrainingDummy],
                );
                //  A save that stood here can swing within seconds, so its
                //  loading screen waits for the fight's sounds. A new farm's
                //  player gathers the sword's wood first.
                const isResumed =
                    world.get(FarmMapTrait)?.map === FarmMap.Glade;
                preloadSound(fightSounds, { afterLoadingScreen: !isResumed });
                //  The farm's, which its road opens onto with no wait: its
                //  map, looks and enemies arrive while the player is on the
                //  glade, after the glade's own load.
                runAfterLoadingScreen(() => {
                    startOpening(
                        mapFiles[FarmMap.Farm],
                        [farmerLook, ...farmOpeningLooks],
                        [
                            monsterSnapPea,
                            monsterScarecrowBoss,
                            monsterScarecrowRail,
                        ],
                    );
                });
            }}
        />
        <Scene
            name={FarmMap.MineInside}
            component={MineInside}
            preload={() => {
                startOpening(mapFiles[FarmMap.MineInside], [farmerLook]);
            }}
        />
    </Game>
);
