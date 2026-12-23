import {
    MapMarker,
    setWaypoint,
    useViewWriter,
    useWorldRead,
} from "@spawnite/engine";
import { Gem, Ship, User, type LucideIcon } from "lucide-react";
import { createElement } from "react";
import { readCount } from "../../countLooks";
import { type FarmMap } from "../../maps";
import {
    MapGoodKind,
    readGoodWaypoint,
    readMapGoods,
    type MapGood,
} from "../mapGoods";

/** The goods on `map` as they stand, which its chips count and its card
 *  marks. */
export const useMapGoods = (map: FarmMap) =>
    useWorldRead((world) => readMapGoods(world, map));

/** The mark's box in pixels: a crop's or a stone's picture on a
 *  parchment disc in the farm's gold rim, as the HUD's plates draw them. */
const markSize = 32;

/** The name a reader hears for `good`, and the overlap list shows. */
export const readGoodName = ({ kind, item }: Pick<MapGood, "kind" | "item">) =>
    kind === MapGoodKind.Geode
        ? "Geode"
        : item
          ? readCount(item).label
          : kind === MapGoodKind.Ship
            ? "Ship"
            : "Worker";

/** The outline that pictures a good with no item: a worker, the ship or a
 *  geode, on its card's mark and its chip's count. */
export const readGoodIcon = (kind: MapGoodKind): LucideIcon =>
    kind === MapGoodKind.Ship ? Ship : kind === MapGoodKind.Geode ? Gem : User;

/** `good`'s picture inside its disc: the item's, or its outline. */
function GoodPicture({ kind, item }: Pick<MapGood, "kind" | "item">) {
    const inset = 3;
    const side = markSize - inset * 2;
    if (item)
        return (
            <image
                href={readCount(item).image}
                x={inset}
                y={inset}
                width={side}
                height={side}
                className="[image-rendering:pixelated]"
            />
        );
    return createElement(readGoodIcon(kind), {
        x: inset,
        y: inset,
        width: side,
        height: side,
    });
}

/** `map`'s goods where they stand on its card: plots by their crop,
 *  trees, rocks, seams and the day's geode, the workers at their homes
 *  and the berthed ship, like marks
 *  drawn as one with their count where they crowd. A growing crop shows
 *  faint. A press on one sets the waypoint at it, within its kind's
 *  radius. */
export function MapGoodMarks({ map }: { map: FarmMap }) {
    const writer = useViewWriter();
    const goods = useMapGoods(map);
    return goods.map((good, index) => (
        <MapMarker
            key={`${good.kind}:${good.item}:${good.x},${good.z}:${index}`}
            x={good.x}
            z={good.z}
            size={markSize}
            name={readGoodName(good)}
            cluster={`${good.kind}:${good.item}`}
            onPress={() => setWaypoint(writer, readGoodWaypoint(map, good))}
            className={`text-[#5a2e12] ${good.isReady ? "" : "opacity-60"}`}
        >
            <circle
                cx={markSize / 2}
                cy={markSize / 2}
                r={markSize / 2 - 1}
                className="fill-[#fff1cf] stroke-[#c99a4a] [stroke-width:2.5]"
            />
            <GoodPicture kind={good.kind} item={good.item} />
        </MapMarker>
    ));
}
