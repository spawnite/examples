import {
    Button,
    Counter,
    MapEntityMarker,
    Row,
    sendCommand,
    Text,
    setWaypoint,
    useAction,
    useViewWriter,
    useWorld,
    useWorldRead,
    WorldMap,
    WorldMapArea,
} from "@spawnite/engine";
import { Footprints } from "lucide-react";
import { readAreaCoins } from "../../areaCoins";
import { readCount } from "../../countLooks";
import { EnemyMarks } from "../../EnemyMarks";
import { farm } from "../../farm.plugin";
import { FarmMapMarks, readMapPaint } from "../../FarmMinimap";
import {
    MapGoodMarks,
    readGoodIcon,
    readGoodName,
    useMapGoods,
} from "./MapGoodMarks";
import { countMapGoods, type MapGoodCount } from "../mapGoods";
import { FarmMap, FarmMapTrait, isMapOpen, isSignpostMap } from "../../maps";
import { coinName } from "../../Pickups";
import { MapTravelRefusal, readMapTravelRefusal } from "../../signposts";
import { mapLabels } from "../../worldLayout";
import { closeWorldMap, toggleWorldMap, useWorldMapOpen } from "./worldMapOpen";

//  Stardew Valley's and Hay Day's maps show each place's goods as their
//  pictures and its takings as a coin, with no text but the place's name:
//  each map's thumbnail carries what it yields and the coins it made
//  today, and its card the coins over the ground and the Travel button that takes
//  there.

/** Why the Travel button stands greyed, as a reader hears it. */
const refusalReasons: Record<MapTravelRefusal, string> = {
    [MapTravelRefusal.Closed]: "Its road is not open yet",
    [MapTravelRefusal.Unvisited]: "Walk there once first",
    [MapTravelRefusal.Here]: "You are here",
    [MapTravelRefusal.Pending]: "On the way",
    [MapTravelRefusal.Sending]: "Your goods are on their way",
};

/** The landmarks' icons on an opened card, in pixels: the goods' 32 px
 *  discs' size, read at a glance on a phone. */
const cardIconSize = 32;

/** Where each card opens while the player stands elsewhere, the place a
 *  player names the area by, and the metres it opens across: the village
 *  between its well, its inn and its barn, the harbour's market square
 *  and the mine's main mouth. The farm, the smallest, opens at the
 *  engine's 24. */
const cardOpenings: Partial<
    Record<
        FarmMap,
        { defaultCenter: { x: number; z: number }; defaultSpan?: number }
    >
> = {
    [FarmMap.Farm]: { defaultCenter: { x: 2, z: -3 } },
    [FarmMap.Village]: { defaultCenter: { x: 13, z: -5 }, defaultSpan: 34 },
    [FarmMap.Harbour]: { defaultCenter: { x: 3, z: 0 }, defaultSpan: 34 },
    [FarmMap.Mine]: { defaultCenter: { x: 5, z: 0 }, defaultSpan: 30 },
};

/** The farm's wooden rim: the frame its cards and prompts share. */
const woodRim = "border-2 border-[#c99a4a] shadow-[0_2px_0_#1a0f08]";

/** One count on a chip: the good's picture and how many stand there. */
function GoodCount({ kind, item, count }: MapGoodCount) {
    const label = readGoodName({ kind, item });
    if (item)
        return (
            <Counter
                image={readCount(item).image}
                label={label}
                value={count}
            />
        );
    return <Counter icon={readGoodIcon(kind)} label={label} value={count} />;
}

/** A chip under a thumbnail: what stands on the map now, each good by its
 *  picture and count, then its coins today once it made some, wrapping
 *  within the thumbnail's width. A map whose road is shut shows none, as
 *  its card shows nothing. */
export function MapChips({ map }: { map: FarmMap }) {
    const isOpen = useWorldRead((world) => isMapOpen(world, map));
    const coins = useWorldRead((world) => readAreaCoins(world, map));
    const counts = countMapGoods(useMapGoods(map));
    if (!isOpen || (counts.length === 0 && coins === 0)) return null;
    return (
        <Row
            gap="sm"
            align="center"
            justify="center"
            className={`max-w-full flex-wrap gap-y-0.5 rounded-md bg-[#2a1a10]/90 px-1.5 py-0.5 text-[#fff1cf] ${woodRim}`}
        >
            {counts.map((counted) => (
                <GoodCount
                    key={`${counted.kind}:${counted.item}`}
                    {...counted}
                />
            ))}
            {coins > 0 && (
                <Counter
                    {...readCount(coinName)}
                    label="Coins made today"
                    value={coins}
                />
            )}
        </Row>
    );
}

/** The card's coins over its ground, as the enlarged map's plate, once
 *  it made some today. */
function MapCoins({ map }: { map: FarmMap }) {
    const coins = useWorldRead((world) => readAreaCoins(world, map));
    if (coins === 0) return null;
    return (
        <Row
            className={`ml-auto rounded-md bg-[#2a1a10] px-2.5 py-0.5 text-[#ffe08a] ${woodRim}`}
        >
            <Counter
                {...readCount(coinName)}
                label="Coins made today"
                value={coins}
                size="base"
            />
        </Row>
    );
}

/** The Travel button that takes the player to `map`'s signpost, greyed
 *  with its reason beside it where the trip is refused. */
export function TravelBoot({ map }: { map: FarmMap }) {
    const world = useWorld();
    const refusal = useWorldRead(() => readMapTravelRefusal(world, map));
    const label = `Travel to ${mapLabels[map]}`;
    const reason = refusal && refusalReasons[refusal];
    return (
        <Row gap="xs" align="center">
            {/* The map the player stands on carries their own marker, so
                its greyed button needs no reason. */}
            {reason && refusal !== MapTravelRefusal.Here && (
                //  The button's name carries it for a reader.
                <Text
                    aria-hidden
                    className={`rounded-md bg-[#2a1a10]/90 px-2 py-0.5 text-sm text-[#fff1cf] ${woodRim}`}
                >
                    {reason}
                </Text>
            )}
            <Button
                label={reason ? `${label}: ${reason.toLowerCase()}` : label}
                disabled={refusal !== null}
                onPress={() => {
                    void sendCommand(world, farm.commands.travelByMap, {
                        to: map,
                    });
                    closeWorldMap();
                }}
                className="h-14 gap-2 rounded-full border-2 border-[#1a0f08] bg-[#ffd24a] pr-5 pl-4 font-display text-lg text-[#5a2e12] shadow-[0_3px_0_#1a0f08] disabled:bg-[#8a7a5a] disabled:text-[#3a2a1a]"
            >
                {/* A word beside the boot, as Breath of the Wild's map names its
                    fast travel: the boot alone does not say what it does. */}
                <Footprints className="size-6" strokeWidth={2.5} />
                Travel
            </Button>
        </Row>
    );
}

/** The farm's world map: every map a thumbnail of its ground in one
 *  wooden panel over the blurred game, its name, goods and coins today
 *  under it, and a press on a card setting the waypoint there. The
 *  minimap's press, M and the pad's View button open it on the card of
 *  the map the player stands on. */
const keptInputs = [farm.actions.toggleMap];

export function FarmWorldMap() {
    const writer = useViewWriter();
    const isOpen = useWorldMapOpen((state) => state.isOpen);
    const here = useWorldRead((world) => world.get(FarmMapTrait)?.map);
    const opened = useWorldRead((world) =>
        Object.values(FarmMap)
            .filter((map) => isMapOpen(world, map))
            .join(" "),
    );
    useAction(farm.actions.toggleMap, { onPress: toggleWorldMap });
    if (here === undefined) return null;
    return (
        <WorldMap
            open={isOpen}
            onClose={closeWorldMap}
            //  M and the pad's View close the map from a card too.
            keepInputs={keptInputs}
            onPress={({ x, z, area }) => setWaypoint(writer, { area, x, z })}
            classNames={{
                sheet: `rounded-lg bg-[#5a3418] ${woodRim} border-[3px]`,
                thumbnail:
                    "rounded-lg border-2 border-[#1a0f08] bg-[#8a5a2b] p-2.5 shadow-[inset_0_0_0_2px_#c99a4a,inset_0_-3px_0_2px_#6b4220,0_3px_0_#1a0f08]",
                locked: "bg-[#1a0f08]/65",
                label: `rounded-md bg-[#2a1a10] text-[#fff1cf] ${woodRim}`,
                current: "stroke-[#ffd24a] [stroke-width:6px]",
                player: "text-[#fff1cf]",
                card: `rounded-lg bg-[#5a3418] p-2.5 ${woodRim} border-[3px]`,
                neighbour: `rounded-md bg-[#2a1a10] text-[#fff1cf] ${woodRim}`,
                close: `rounded-md bg-[#2a1a10] text-[#fff1cf] ${woodRim}`,
                back: `rounded-md bg-[#2a1a10] text-[#fff1cf] ${woodRim}`,
                hint: `rounded-md bg-[#2a1a10] text-[#fff1cf] ${woodRim}`,
                title: `rounded-md bg-[#2a1a10] text-[#fff1cf] ${woodRim}`,
            }}
        >
            {Object.values(FarmMap).map((map) => (
                <WorldMapArea
                    key={map}
                    area={map}
                    locked={!opened.split(" ").includes(map)}
                    paint={readMapPaint(map)}
                    thumbnailMarks={<FarmMapMarks map={map} />}
                    chips={<MapChips map={map} />}
                    header={<MapCoins map={map} />}
                    actions={isSignpostMap(map) && <TravelBoot map={map} />}
                    {...cardOpenings[map]}
                >
                    <FarmMapMarks
                        map={map}
                        iconSize={cardIconSize}
                        isLabelled
                    />
                    <MapGoodMarks map={map} />
                    {map === here && (
                        <>
                            <EnemyMarks isOpened />
                            <MapEntityMarker className="text-[#fff1cf]" />
                        </>
                    )}
                </WorldMapArea>
            ))}
        </WorldMap>
    );
}
