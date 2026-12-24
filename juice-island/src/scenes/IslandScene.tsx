import { Landscape, Views, type LookPick } from "@spawnite/engine";
import { islandDaylight, islandLook } from "../views/look";
import { MarketBay, marketHour } from "../market/MarketBay";
import { MarketBoats } from "../market/MarketBoats";
import { MarketPlayers } from "../market/controls/MarketPlayers";
import { MarketCamera } from "../market/controls/MarketCamera";
import { MarketCues } from "../market/cues/MarketCues";
import { MarketGrove } from "../market/grove/MarketGrove";
import { MarketStand } from "../market/stand/MarketStand";
import { MarketRecords } from "../market/records";
import { MarketFloor } from "../market/MarketFloor";
import { MarketHud } from "../market/Wallet";
import "../models";

export { game } from "../game";
export { leaderboards } from "../leaderboards";
export { products } from "../products";

const marketDay: LookPick = {
    ...islandLook,
    hour: marketHour,
    daylight: { ...islandDaylight, fillSkyColor: "#e6f3ea" },
    sun: 1.66,
    fill: 1.6,
    exposure: 1.03,
};

export function IslandScene() {
    return (
        <Landscape
            map="island"
            look={marketDay}
            ground={false}
            sea={false}
            sky={false}
            bounceLight={false}
            grass={false}
            shadowDistance={52}
            shadowSplit={22}
        >
            <MarketFloor />
            <MarketPlayers />
            {/* The old scene put the saved stations at child index 2. */}
            <MarketRecords key="2" />
            <MarketCamera />
            <Views>
                <MarketBay />
                <MarketBoats />
                <MarketGrove />
                <MarketStand />
                <MarketCues />
                <MarketHud />
            </Views>
        </Landscape>
    );
}
export default IslandScene;
