import { useMemo } from "react";
import hullFoam from "@spawnite/assets/particles/hull-foam.json";
import fountainJet from "@spawnite/assets/particles/fountain-jet.json";
import leafBurst from "@spawnite/assets/particles/leaf-burst.json";
import meleePuff from "@spawnite/assets/particles/melee-puff.json";
import waterGlints from "@spawnite/assets/particles/water-glints.json";
import waterfallMist from "@spawnite/assets/particles/waterfall-mist.json";
import waterfallSplash from "@spawnite/assets/particles/waterfall-splash.json";
import {
    Particles,
    readUnixSeconds,
    useWorld,
    Views,
    Landscape,
} from "@spawnite/engine";
import { HelperGear } from "../views/HelperGear";
import { ToolRackView } from "../views/ToolRackView";
import { CoinPill } from "../hud/CoinPill";
import { RewardEffects } from "../views/RewardEffects";
import { IslandHud } from "../hud/IslandHud";
import { calculateIslandHour, islandDaySeconds } from "../weather/dayClock";
import { islandSea } from "../views/islandSea";
import { islandLook } from "../views/look";
import { ChainSounds, SocketTrees, useJuicery } from "../views/ChainViews";
import { PressGoods } from "../views/PressGoods";
import { IslandDressing } from "../views/IslandDressing";
import { FarSeaGlow } from "../views/FarSeaGlow";
import { IslandGrade } from "../views/IslandGrade";
import { IslandWeather } from "../views/IslandWeather";
import { IslandBuildings } from "../views/IslandBuildings";
import { LandForSale } from "../views/LandForSale";
import { PressMarks } from "../views/PressMarks";
import { BeachPavilion } from "../views/BeachPavilion";
import { DockDressing } from "../views/DockDressing";
import { IslandStructures } from "../views/IslandStructures";
import { SailingBoat } from "../views/SailingBoat";
import { CounterCrates } from "../views/CounterCrates";
import { ShallowCoral } from "../views/ShallowCoral";
import { IslandRocks } from "../views/IslandRocks";
import { MangroveTrail } from "../views/MangroveTrail";
import { HeldCrates } from "../views/HeldCrates";
import { WarmFirstDraws } from "../views/WarmFirstDraws";
import { IdleMarks } from "../views/IdleMarks";
import { JobMarks } from "../views/JobMarks";
import { PlantMarks } from "../views/PlantMarks";
import { IslandCamera, readShadowDistance } from "../views/IslandCamera";
import { ShoreBurst } from "../views/ShoreBurst";
import { RisingWhenOpen } from "../views/Rising";
import { readIslandLevel } from "../juice/upgrades";
import { LobbyView } from "../lobby/LobbyView";
import { useLobby } from "../lobby/lobbyStore";
import {
    createLobbyLook,
    createLobbySea,
    lobbyWeather,
} from "../lobby/lobbyLook";
import { TapTargets } from "../views/TapTargets";
import { HoverLight } from "../views/HoverLight";
import { IslandChain } from "./IslandChain";
import { DockFloors } from "./DockFloors";
import { TrailFloors } from "./TrailFloors";
import { DockProps } from "./DockProps";
import { Islanders } from "./Islanders";
import { PlayerIslanderSpawn } from "./PlayerIslanderSpawn";
import { PlayerBoats } from "../views/PlayerBoats";
import { Customers } from "./TastingStand";
import { FenceWalls } from "./FenceWalls";
import { ForSaleSigns } from "./ForSaleSigns";
import { LandBoulders } from "./LandBoulders";
import { IslandShore } from "./IslandShore";
import { isOnLevelLand } from "../land/shores";
import { IslandFeature, isFeatureOpenAt } from "../land/levels";
import { pavilion } from "../land/layout";
import "../models";

//  The island: its map, the chain's stations, each player's islander
//  and the workers, the dressing, the HUD and the map camera.
//  The room loads the island's records, board and settings
//  from here.
export { game } from "../tapGame";
export { leaderboards } from "../leaderboards";
export { products } from "../products";

/** The fall's splash and mist, the fountain's drops and glints, the
 *  leaves a shaken tree sheds, the dust a pavilion stage raises and the
 *  white water round the lobby's sailing boat. */
const effects = [
    hullFoam,
    waterfallSplash,
    waterfallMist,
    fountainJet,
    waterGlints,
    leafBurst,
    meleePuff,
];

export function IslandScene() {
    const world = useWorld();
    const isLobbyOpen = useLobby((state) => state.isOpen);
    //  The lobby's light and sea while it shows, so the island's stay its
    //  own; its mist, its glints and its sun go by the camera's stand,
    //  which turns with the phone.
    //  By value, since the lobby sets a fresh stand each time it frames.
    const lobbyDistance = useLobby((state) =>
        state.isOpen ? (state.camera?.distance ?? null) : null,
    );
    const lobbyFov = useLobby((state) => state.camera?.fovDegrees ?? 0);
    const aspect = useLobby((state) => state.aspect);
    const level = readIslandLevel(useJuicery());
    const shadowDistance = readShadowDistance(level);
    const [look, sea] = useMemo(
        () =>
            lobbyDistance === null
                ? [islandLook, islandSea]
                : [
                      createLobbyLook({
                          distance: lobbyDistance,
                          fovDegrees: lobbyFov,
                          aspect,
                      }),
                      createLobbySea(lobbyDistance, aspect),
                  ],
        [lobbyDistance, lobbyFov, aspect],
    );
    return (
        <Landscape
            map="island"
            sea={sea}
            look={look}
            weather={lobbyDistance === null ? undefined : lobbyWeather}
            dayLengthSeconds={islandDaySeconds}
            //  Read once: the Landscape opens on it and ignores it after.
            startHour={calculateIslandHour(readUnixSeconds(world))}
            //  The tycoon camera stands 16 to 34 m off its ground at the full
            //  island, so the near cascade reaches past that and the far one
            //  the island; a smaller island's reach its own farthest zoom,
            //  which spends the shadow map's texels on less ground.
            shadowDistance={shadowDistance}
            shadowSplit={shadowDistance / 3}
        >
            <IslandShore />
            <PlayerIslanderSpawn />
            <IslandChain />
            <DockFloors />
            <FenceWalls />
            <DockProps />
            <LandBoulders />
            <TrailFloors />
            <Islanders />
            <Customers />
            <ForSaleSigns />
            <Views>
                {/*  The lobby lies far out at sea, past the island's
                     camera, so the island's views stay mounted behind it
                     and show at once as it closes. One camera looks at
                     both. */}
                <IslandCamera />
                {isLobbyOpen && <LobbyView />}
                {!isLobbyOpen && <TapTargets />}
                {!isLobbyOpen && <HoverLight />}
                <IslandDressing />
                <IslandGrade />
                {/*  The island's far gold would tint the whole lobby, which
                     lies past its near edge. */}
                {!isLobbyOpen && <FarSeaGlow />}
                {/*  The island's rain and its loops, which follow the
                     camera, wait while it looks over the lobby's sea. */}
                {!isLobbyOpen && <IslandWeather />}
                <ShoreBurst />
                <IslandStructures />
                <IslandBuildings />
                <LandForSale />
                <PressMarks />
                {/*  The pavilion's wreck and its stages stand from the level that
                     opens the pavilion, on land that level holds. */}
                <RisingWhenOpen
                    isOpen={
                        isFeatureOpenAt(level, IslandFeature.Island) &&
                        isOnLevelLand(level, ...pavilion.centre)
                    }
                    foot={[pavilion.centre[0], 0, pavilion.centre[1]]}
                >
                    <BeachPavilion />
                </RisingWhenOpen>
                <DockDressing />
                <SailingBoat />
                <PlayerBoats />
                <CounterCrates />
                <IslandRocks />
                <MangroveTrail />
                <HeldCrates />
                <WarmFirstDraws />
                <HelperGear />
                <ToolRackView />
                <IdleMarks />
                <JobMarks />
                <PlantMarks />
                <ShallowCoral />
                <SocketTrees />
                <PressGoods />
                <ChainSounds />
                {!isLobbyOpen && <RewardEffects />}
                <IslandHud />
                <Particles effects={effects} />
            </Views>
            <CoinPill />
        </Landscape>
    );
}

export default IslandScene;
