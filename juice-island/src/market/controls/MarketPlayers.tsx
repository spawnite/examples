import { CharacterSpawn, GroundMark, Views } from "@spawnite/engine";
import { plateau } from "../../land/layout";
import { playerModel } from "../../models";
import { marketSpots } from "../layout";
import { MarketCrates } from "./MarketCrates";
import { MarketPlate, plateHeight } from "./MarketPlate";

// The engine hangs a plate from the top of the file's body.
const bodyHeight = playerModel.bounds.max[1];

export function MarketPlayers() {
    const [x, z] = marketSpots.spawn;
    return (
        <>
            <CharacterSpawn
                position={[x, plateau, z]}
                model="player"
                nameplate={{
                    fade: [48, 60],
                    offset: [0, plateHeight - bodyHeight, 0],
                    component: MarketPlate,
                }}
                marker={GroundMark.None}
            />
            <Views>
                <MarketCrates />
            </Views>
        </>
    );
}
