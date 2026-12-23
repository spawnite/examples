import {
    MapWaypointMarker,
    Minimap,
    useMapImage,
    useWorldRead,
} from "@spawnite/engine";
import { bookBuildings, readWorkshopBuildingId } from "./buildings";
import {
    bakeryOffset,
    bakeryPosition,
    bakeryShape,
    cottagePosition,
    cottageShape,
    millOffset,
    millPosition,
} from "../maps/farmPlaces";
import { villagePlaces } from "../maps/villagePlaces";
import { hillHouseRules } from "./hill";
import { homeRules } from "./home";
import { type HouseRules, houseRules } from "./houses";
import { bakery, mill, villageBakery } from "./workshops";
import { EnemyMarks } from "./EnemyMarks";
import { MapFields, type MapPlot } from "./worldMap/hud/MapFields";
import { MapLandmarks, readProps } from "./worldMap/hud/MapLandmarks";
import { FarmRoof, type Footprint, RoofLook } from "./worldMap/hud/MapRoof";
import { FarmMap, FarmMapTrait } from "./maps";
import type { PlotState } from "./plot";
import { readStandingPlots } from "./save";
import { FarmClock } from "./FarmClock";
import { HudPiece, useIsHudPieceShown } from "./hudPieces";
import { MinimapPanel } from "./MinimapPanel";
import { mapDialClass, MinimapPlate, smallMinimapClass } from "./MinimapPlate";
import { useIsUprightTablet } from "./prompt";
import { openWorldMap } from "./worldMap/hud/worldMapOpen";

//  Stardew Valley and Animal Crossing keep their map a press away, and
//  Genshin and Hay Day's town keep a small one in a corner: Homestead's
//  stands at the top right with the clock in its top right corner, the
//  engine's painted map in the farm's wooden frame.

/** The minimap's side in HUD units, 1/1080 of the screen's height and
 *  never under 0.75 px, so 256 px at 1080p and 192 at 720p. A phone's,
 *  held either way, is `smallMinimapClass`'s 112 px, the most the top
 *  right's column holds beside a goal plate at its widest.
 *  `goalTrackerClass` keeps the goal plate clear of both, so a change here
 *  changes it too. */
const minimapSize = 256;

/** The most of an upright tablet's width the minimap takes, a quarter,
 *  since its side, sized by the tall side, took about a third. The cap
 *  draws only where it is under `minimapSize`'s side: where the width is
 *  under 0.95 of the height, or under 768 px on a screen under 810 px
 *  high, whose side stops at its 0.75 px floor's 192 px. So 768x1024
 *  draws 192 px rather than 243, and 720x740 180 rather than 192. */
const uprightTabletMinimapClass = "max-w-[25vw] max-h-[25vw]";

/** The minimap's classes for the screen it stands on. */
function useMinimapClass() {
    const base = `rounded-sm bg-[#22331d] text-[#fff1cf] ${smallMinimapClass}`;
    return useIsUprightTablet() ? `${base} ${uprightTabletMinimapClass}` : base;
}

/** Metres from the farmer to the minimap's side: about the camera's view
 *  across, so the map shows what lies just past the screen. */
const minimapReach = 18;

/** The gallery's chasm in a deep indigo, so the hole reads apart from
 *  the black rock past the room, whose tops match the chasm's floor. */
const minePaint = { colors: { chasm: "#110b26" } };

/** The paint a map's picture takes, in the minimap and the world map
 *  alike: the mine inside's alone, the one map that lays a chasm, since
 *  a paint naming a block its map's set lacks fails the bake. */
export function readMapPaint(map: FarmMap) {
    return map === FarmMap.MineInside ? minePaint : undefined;
}

/** The minimap's picture: the engine's painted map, its steps lightly
 *  shaded. */
const pictureOptions = { hillshade: 0.35 };
const minePictureOptions = { ...pictureOptions, paint: minePaint };

/** The icons' size in pixels, read on a phone's 112 px minimap. */
const iconSize = 14;

/** Hazel's cottage, which the farm stands from the start: the scene
 *  places it, not the map file. */
const cottageFootprint: Footprint = {
    x: cottagePosition[0],
    z: cottagePosition[2],
    width: cottageShape.width,
    depth: cottageShape.depth,
    yaw: 0,
    look: RoofLook.Thatch,
};

/** The workshops a player builds, where each stands once built: its
 *  centre and its size. The mill's walls are about 4 m square. */
const workshopFootprints: Readonly<
    Record<string, { map: FarmMap; footprint: Footprint }>
> = {
    [readWorkshopBuildingId(mill.name)]: {
        map: FarmMap.Farm,
        footprint: {
            x: millPosition[0] + millOffset[0],
            z: millPosition[2] + millOffset[2],
            width: 4,
            depth: 4,
            yaw: 0,
            look: RoofLook.Mill,
        },
    },
    [readWorkshopBuildingId(bakery.name)]: {
        map: FarmMap.Farm,
        footprint: {
            x: bakeryPosition[0] + bakeryOffset[0],
            z: bakeryPosition[2] + bakeryOffset[2],
            width: bakeryShape.width,
            depth: bakeryShape.depth,
            yaw: 0,
            look: RoofLook.Bakery,
        },
    },
    [readWorkshopBuildingId(villageBakery.name)]: {
        map: FarmMap.Village,
        footprint: {
            x: villagePlaces.bakery[0] + bakeryOffset[0],
            z: villagePlaces.bakery[2] + bakeryOffset[2],
            width: bakeryShape.width,
            depth: bakeryShape.depth,
            yaw: 0,
            look: RoofLook.Bakery,
        },
    },
};

/** Each roof a house's `roof` field names, by its look. */
const houseRoofs: Readonly<Record<string, RoofLook>> = {
    thatch: RoofLook.Thatch,
    slate: RoofLook.Slate,
    planks: RoofLook.Planks,
};

/** The houses and barns a map file stands, as their props place them. */
/** The houses the game stands on `map` from its rules, not its map file:
 *  each stands boarded until repaired, so the map draws it always. */
const ruledHouses: Partial<
    Record<
        FarmMap,
        readonly Pick<HouseRules, "position" | "width" | "depth" | "roof">[]
    >
> = {
    [FarmMap.Village]: [...Object.values(houseRules), homeRules],
    [FarmMap.Harbour]: Object.values(hillHouseRules),
};

function readBuildings(map: FarmMap): Footprint[] {
    const ruled = (ruledHouses[map] ?? []).map(
        ({ position: [x, , z], width, depth, roof }) => ({
            x,
            z,
            width,
            depth,
            yaw: 0,
            look: houseRoofs[roof] ?? RoofLook.Tiles,
        }),
    );
    //  ponytail: read here from the props' fields; an engine reader of
    //  every prop's outline lifts it.
    return ruled.concat(
        readProps(map).flatMap(({ kind, x, z, yaw, fields }) => {
            if (kind !== "house" && kind !== "barn") return [];
            const size = fields as {
                width?: number;
                depth?: number;
                roof?: string;
            };
            return [
                {
                    x,
                    z,
                    width: size.width ?? 6,
                    depth: size.depth ?? 5,
                    yaw,
                    look:
                        kind === "barn"
                            ? RoofLook.Barn
                            : (houseRoofs[size.roof ?? ""] ?? RoofLook.Tiles),
                },
            ];
        }),
    );
}

/** The workshops built on `map` now. */
function useBuiltWorkshops(map: FarmMap) {
    return useWorldRead((world) =>
        bookBuildings
            .filter(
                (entry) =>
                    workshopFootprints[entry.id]?.map === map &&
                    entry.readProgress(world).isBuilt,
            )
            .map((entry) => entry.id)
            .join(" "),
    );
}

/** `map`'s plots as they stand, by place and state. */
function useFieldPlots(map: FarmMap): MapPlot[] {
    const plots = useWorldRead((world) =>
        readStandingPlots(world, map)
            .map(({ at, state }) => `${at}|${state}`)
            .join(" "),
    );
    return plots
        .split(" ")
        .filter(Boolean)
        .map((plot) => {
            const [at, state] = plot.split("|");
            return { at, state: state as PlotState };
        });
}

/** A map's art, in its own metres: its fields' soil, each building's
 *  roof, house, barn and workshop alike, and its landmarks' icons,
 *  `iconSize` pixels a side. The minimap draws them round the farmer,
 *  and the world map on the map's thumbnail and card. */
export function FarmMapMarks({
    map,
    iconSize: size = iconSize,
    isLabelled = false,
}: {
    map: FarmMap;
    iconSize?: number;
    /** Name the one-of-a-kind places, as the opened map does. */
    isLabelled?: boolean;
}) {
    const built = useBuiltWorkshops(map);
    const footprints = [
        ...readBuildings(map),
        ...(map === FarmMap.Farm ? [cottageFootprint] : []),
        ...built
            .split(" ")
            .filter(Boolean)
            .map((id) => workshopFootprints[id].footprint),
    ];
    return (
        <>
            <MapFields plots={useFieldPlots(map)} />
            {footprints.map((footprint) => (
                <FarmRoof
                    key={`${footprint.x},${footprint.z}`}
                    {...footprint}
                />
            ))}
            <MapLandmarks map={map} iconSize={size} isLabelled={isLabelled} />
        </>
    );
}

/** The farm's minimap at the top right, with the clock in its top right
 *  corner, the book's and the outfits' tiles under it and the coins under
 *  them: the map's marks round the farmer, the
 *  enemies' dots and the waypoint's pin. A press on it opens the world
 *  map. */
export function FarmMinimap() {
    const map = useWorldRead((world) => world.get(FarmMapTrait)?.map);
    const image = useMapImage(
        map !== undefined && readMapPaint(map)
            ? minePictureOptions
            : pictureOptions,
    );
    const isClockShown = useIsHudPieceShown(HudPiece.Clock);
    const minimapClass = useMinimapClass();
    if (map === undefined) return null;
    return (
        <MinimapPanel>
            <MinimapPlate
                dial={isClockShown && <FarmClock className={mapDialClass} />}
            >
                <Minimap
                    image={image}
                    size={minimapSize}
                    reach={minimapReach}
                    label="Map"
                    className={minimapClass}
                    onPress={openWorldMap}
                >
                    <FarmMapMarks map={map} />
                    <EnemyMarks />
                    <MapWaypointMarker className="text-[#ffe08a]" />
                </Minimap>
            </MinimapPlate>
        </MinimapPanel>
    );
}
