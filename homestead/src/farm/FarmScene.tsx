import { FarmItem } from "./items";
import {
    CharacterSpawn,
    Landscape,
    Particles,
    Views,
    type LookPick,
    type ParticlesProps,
    type Position,
} from "@spawnite/engine";
import type { ReactNode } from "react";
import {
    GroundMarks,
    OuterScenery,
    particleEffects,
    SleepFade,
    waterfallEffects,
    type OuterSceneryProps,
} from "../kits/diorama-village";
import { farmerCapsule } from "./farmer";
import { ArrivalReport } from "./ArrivalReport";
import { FarmCamera, farmLook } from "./FarmCamera";
import { farmMoonPath } from "./farmNight";
import { FarmHud } from "./FarmHud";
import { FarmMenu } from "./FarmMenu";
import { FarmSounds } from "./FarmSounds";
import { FirstGuide } from "./FirstGuide";
import { KeptHour } from "./KeptHour";
import { SeasonDecor } from "../christmas/SeasonDecor";
import { isCarryingWater } from "./jobs";
import { FarmMap, mapFiles, mapShownHours, type RoadEnd } from "./maps";
import { farmWoods } from "../maps/farmWoods";
import { gladeWoods } from "../maps/gladeWoods";
import { Pickups } from "./Pickups";
import { Roads, useArrival } from "./Road";
import { SleepingCoaches } from "./SleepingCoaches";
import { TravelArches } from "./TravelArches";
import { StillHere } from "./StillHere";
import { WalkLatch } from "./WalkLatch";
import { ShownHour } from "./ShownHour";
import { WalkedWaypoint } from "./WalkedWaypoint";
import { WaypointArrow } from "./WaypointArrow";

//  One list, made once: the scene's one Particles holds the air's effects
//  and the falls' of a map that has a stream, and a new list each render
//  would restart them.
/** The particle effects every map and the town draw. */
export const farmEffects = [...particleEffects, ...waterfallEffects];

/** What a map's scene gives its frame: the map, which names its file and
 *  its scene, where the character starts with no road behind it, the hour
 *  the scene opens on where its file sets none, and the map's own land
 *  and people. */
//  Stardew Valley's backpack starts at 12 slots and grows to 36; here
//  every good stacks in one slot, and the mine's design grows the bag by
//  a slot with each good a release adds, so a new good never finds it
//  full. A save of fewer slots loads into the larger bag.
/** The slots of the farmer's bag: one for each good. */
export const farmBagSlots = Object.values(FarmItem).length;

export interface FarmSceneProps {
    map: FarmMap;
    start: RoadEnd;
    startHour?: number;
    /** The map's look, which a cave sets for its own light.
     *  @defaultValue the farm's diorama look */
    look?: LookPick;
    /** Whether the sun lights the map, which a cave's rock shuts out.
     *  @defaultValue `true` */
    sun?: boolean;
    /** The forest past the map's edges.
     *  @defaultValue the kit's */
    forest?: OuterSceneryProps["forest"];
    /** The particle effects the map draws, which hold the farm's own.
     *  @defaultValue `farmEffects` */
    effects?: ParticlesProps["effects"];
    children?: ReactNode;
}

/** Each map's trees placed by hand where no one walks, which merge into
 *  the draws of the forest past its edges. */
const mapWoods: Partial<Record<FarmMap, OuterSceneryProps["trees"]>> = {
    [FarmMap.Farm]: farmWoods,
    [FarmMap.Glade]: gladeWoods,
};

//  A scene's effects run child by child in order, so `Roads`, the first
//  child, claims the map before any of its land entities spawn and
//  restore. Every map's scene is this frame, so the order stands in one
//  place.
/** One of the farm's maps: its file's ground under the farm's look, its
 *  roads, its land, the character arriving by the road it came or at
 *  `start`, and the farm's HUD, guide, menu and camera. */
export function FarmScene({
    map,
    start,
    startHour,
    look = farmLook,
    sun = true,
    forest,
    effects = farmEffects,
    children,
}: FarmSceneProps) {
    const arrival = useArrival(map);
    //  Read from the scene's own map, not the map's trait, which a road
    //  moves on before the page switches scenes.
    const shownHour = mapShownHours[map];
    const at: Position = arrival?.position ?? start.position;
    return (
        <Landscape
            map={mapFiles[map]}
            look={look}
            sun={sun}
            moonPath={farmMoonPath}
            bounceLight={false}
            startHour={startHour}
        >
            <KeptHour />
            <Roads map={map} />
            <TravelArches map={map} />
            <OuterScenery forest={forest} trees={mapWoods[map]} />
            <SleepingCoaches map={map} />
            <SeasonDecor map={map} />
            <Particles effects={effects} />
            {children}
            <CharacterSpawn
                position={at}
                facing={arrival?.facing ?? start.facing}
                shape="capsule"
                radius={farmerCapsule.radius}
                height={farmerCapsule.height}
                color="#e43b44"
                bagSlots={farmBagSlots}
            />
            <Views>
                <ShownHour hour={shownHour} />
                <Pickups />
                <FarmSounds hour={shownHour} />
                <GroundMarks
                    map={mapFiles[map]}
                    isCarryingWater={isCarryingWater}
                />
                <WalkedWaypoint map={map} />
                <WaypointArrow />
            </Views>
            <StillHere />
            <FarmHud />
            <FirstGuide />
            <ArrivalReport />
            <FarmMenu />
            <WalkLatch />
            <SleepFade />
            <FarmCamera />
        </Landscape>
    );
}
