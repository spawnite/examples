import {
    CharacterSpawn,
    Entity,
    Hud,
    Landscape,
    Particles,
    Trigger,
    Views,
    type NameplateOptions,
} from "@spawnite/engine";
import { OuterScenery } from "../kits/diorama-village";
import { SeasonDecor } from "../christmas/SeasonDecor";
import { FarmCamera, farmLook } from "../farm/FarmCamera";
import { farmMoonPath } from "../farm/farmNight";
import { farmBagSlots, farmEffects } from "../farm/FarmScene";
import { RoadHomeTrait } from "../town/town.plugin";
import { TownMenu } from "../town/TownMenu";
import { FetchPicker } from "../town/FetchPicker";
import { SendHomePicker } from "../town/SendHomePicker";
import { TownBagPlate } from "../town/TownBagPlate";
import { TownTrade } from "../town/TownTrade";
import { TradeTaps } from "../town/TradeButton";
import { townPlaces } from "../maps/townPlaces";
import { FarmCornerButtons } from "../farm/FarmCornerButtons";

/** The town's map file under src/maps, and the scene's name. */
export const townMap = "town";

//  The engine's plates fade out from 20 m of the camera, as a chase
//  camera stands; the farm's camera stands 20 m off and zooms out
//  further, so every player on the town's screen keeps a name.
//  ponytail: the engine stands a plate over the sprite's frame, 2.17 m
//  tall with empty sheet above the hat, so the plate is pulled down to
//  just over the tallest drawn hat, the Scarecrow's at about 1.97 m.
//  Delete the offset once the engine measures a sheet's drawn top.
/** The other players' names over their heads, at any distance the
 *  camera shows the town from, just clear of the tallest hat. */
const townNameplates: NameplateOptions = {
    distance: 60,
    offset: [0, -0.12, 0],
};

/** The town every player shares, 44 by 34 cells, a road's walk from each
 *  player's own farm: a cobbled square round a well, the town hall on
 *  its north side and houses on its east and west, two market stalls on
 *  its south edge, and the dirt road home running south from the square
 *  to the map's edge. The players meet here: each sees the others walk,
 *  with their names over their heads, and talks to them in the chat.
 *  Nobody farms, sleeps or works here: the town keeps no land, and the
 *  road home sends the player back to their farm. */
export function Town() {
    const { position, facing } = townPlaces.roadArrival;
    return (
        <Landscape
            map={townMap}
            look={farmLook}
            moonPath={farmMoonPath}
            bounceLight={false}
        >
            <OuterScenery />
            <SeasonDecor map={townMap} isShared />
            <Particles effects={farmEffects} />
            <CharacterSpawn
                position={position}
                facing={facing}
                shape="capsule"
                radius={0.3}
                height={1.8}
                color="#e43b44"
                bagSlots={farmBagSlots}
                nameplate={townNameplates}
            />
            <Views>
                <TownMenu />
                <TradeTaps />
            </Views>
            <Hud>
                <FarmCornerButtons />
                <TownBagPlate />
                <TownTrade />
                <SendHomePicker />
                <FetchPicker />
            </Hud>
            <Entity
                name="road home"
                position={townPlaces.road}
                traits={[RoadHomeTrait()]}
            >
                <Trigger radius={townPlaces.roadRadius} />
            </Entity>
            <FarmCamera />
        </Landscape>
    );
}
