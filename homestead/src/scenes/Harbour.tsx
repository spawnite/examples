import { Entity } from "@spawnite/engine";
import { FieldAct, Work, type PlayerAppearance } from "../kits/diorama-village";
import { FarmScene } from "../farm/FarmScene";
import { GatherableStand } from "../farm/GatherableStand";
import { giverLooks } from "../farm/givers";
import { FarmMap, requireRoad } from "../farm/maps";
import { HarbourCraftStreet } from "../farm/HarbourCraftStreet";
import { TillTrait } from "../farm/till";
import { HarbourHill } from "../farm/HarbourHill";
import { HarbourQuay } from "../farm/HarbourQuay";
import { Greeter } from "../farm/Greeter";
import { readGreeterLook } from "../farm/greeters";
import { MineRoadGate } from "../farm/RoadGate";
import { HarbourGiver } from "../farm/requests";
import { SellingStall, StallKeeper } from "../farm/SellingStall";
import { VillageBoard } from "../farm/VillageBoard";
import { FarmWorkPlace } from "../farm/workPlaces";
import { harbourMeadowTrees, harbourPlaces } from "../maps/harbourPlaces";
import { FarmVillager } from "../views/Characters";
import { SwordForGrass } from "../farm/SwordForGrass";
import { swordEffects } from "../farm/SwordViews";

//  A room and `spawnite simulate` load this file alone, so it exports the
//  game's plugins.
export { game } from "../game";

/** Where the character stands on the harbour with no road behind it, as
 *  a page opened on the scene by its address: the end of the road from
 *  the village. */
const harbourStart = requireRoad(FarmMap.Harbour, FarmMap.Village).end;

/** The looks the harbour draws as its scene opens, whose sheets the page
 *  starts with the map: the greeter and Perrin at the produce stall. */
export const harbourOpeningLooks: readonly PlayerAppearance[] = [
    readGreeterLook(FarmMap.Harbour),
    giverLooks[HarbourGiver.Perrin],
];

/** The harbour market town, 80 by 64 cells, a road's walk east of the
 *  village. The road from the village comes in at its west edge along the
 *  shore to the market square, which opens south onto the sea. The
 *  square's bread stall buys the player's goods at the farm's prices,
 *  its keeper at its west end, and the board east of it pins the
 *  harbour's special requests, which pay a bonus over those prices. Three
 *  districts stand shut round it, as harbour.json draws them: the quay
 *  east along the water behind its gate, the craft street north of the
 *  square behind its builders' fence, and the hill houses across the
 *  stream in the north-west behind their bridge's fence. The quay's gate
 *  opens as its site is paid for, and a ship a day docks at its pier.
 *  The craft street's opens the same way, onto three shops that sell
 *  upgrades and the smith's forge, and the bridge's fence comes down the
 *  same way too. Each hill house is
 *  then repaired in stages for its villager to move in: the stallkeeper,
 *  who sells the quay's store's goods at the produce stall's till, and
 *  the quay hand, who loads the ships from it. The craft street's lane
 *  runs on north through the trees as the road to the mine, shut by a
 *  gate at the map's edge. The meadow east of the craft street holds
 *  three oaks the player chops for wood, as the farm's stand. */
export function Harbour() {
    return (
        <FarmScene
            map={FarmMap.Harbour}
            start={harbourStart}
            effects={swordEffects}
        >
            <SellingStall position={harbourPlaces.counter} />
            <VillageBoard position={harbourPlaces.board} />
            <HarbourQuay />
            <HarbourCraftStreet />
            <HarbourHill />
            <GatherableStand spots={harbourMeadowTrees} />
            <Entity
                name="the produce stall's till"
                position={harbourPlaces.produceTill}
                traits={[TillTrait()]}
            />
            <MineRoadGate />
            <Greeter map={FarmMap.Harbour} />
            <FarmVillager
                name={HarbourGiver.Perrin}
                {...giverLooks[HarbourGiver.Perrin]}
                position={harbourPlaces.keeper}
                facing={Math.PI}
                wander={0}
            >
                <StallKeeper />
                <Work place={FarmWorkPlace.Stall} act={FieldAct.HandOver} />
            </FarmVillager>
            <SwordForGrass map={FarmMap.Harbour} />
        </FarmScene>
    );
}
