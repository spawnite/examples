import {
    Bar,
    Heading,
    Icon,
    Image,
    Row,
    Stack,
    Text,
    useWorldRead,
} from "@spawnite/engine";
import { useEffect, useRef } from "react";
import { BillCost } from "./BillCost";
import {
    bookListClass,
    BookRow,
    lockedInkClass,
    lockedPictureClass,
} from "./BookRow";
import { useBook } from "./bookStore";
import {
    bookBuildings,
    findBookBuilding,
    isBuildingReachable,
    type BuildingEntry,
} from "./buildings";
import { FarmMap, findMapBefore, isMapOpen } from "./maps";
import { routeMapNames } from "./RouteCards";

const pictureClass = "[image-rendering:pixelated]";

/** What `BuildingRow` takes: the entry, and whether the book opened at
 *  it. */
interface BuildingRowProps {
    entry: BuildingEntry;
    isFocused: boolean;
}

//  Anno 1800's construction menu and Stardew Valley's Robin show a
//  building's name and its bill once, on one line each.
/** One building on one line: its picture and name over where it stands
 *  or what it makes, and at the right its next press's bill, "Built", or
 *  the trust its resident waits on. */
function BuildingRow({ entry, isFocused }: BuildingRowProps) {
    const progress = useWorldRead((world) => entry.readProgress(world));
    const isReachable = useWorldRead((world) =>
        isBuildingReachable(world, entry),
    );
    const ref = useRef<HTMLDivElement>(null);
    useEffect(() => {
        if (isFocused) ref.current?.scrollIntoView?.({ block: "nearest" });
    }, [isFocused]);
    const { isBuilt, stage, stages, next, trust } = progress;
    const opener = !isReachable && entry.after && findBookBuilding(entry.after);
    const name = isBuilt ? entry.name : (entry.unbuiltName ?? entry.name);
    const detail = opener ? (
        <Row gap="xs">
            <Icon
                name="lock"
                label="Locked"
                className="size-3.5 shrink-0 text-[#ffe08a]"
            />
            <Text size="sm" className="text-inherit">
                {`Opens with the ${opener.name.toLowerCase()}`}
            </Text>
        </Row>
    ) : (
        <Text size="sm" className="text-inherit opacity-80">
            {!isBuilt && stage !== undefined && stages !== undefined
                ? `Stage ${stage + 1} of ${stages}`
                : entry.makes}
        </Text>
    );
    return (
        <BookRow
            ref={ref}
            role="listitem"
            aria-label={name}
            aria-current={isFocused || undefined}
            className={isFocused ? "-mx-2 rounded-md bg-[#ffe08a]/10 px-2" : ""}
        >
            <Row gap="sm" className={`min-w-0 ${opener ? lockedInkClass : ""}`}>
                <Image
                    src={entry.image}
                    label=""
                    className={`size-8 shrink-0 ${pictureClass} ${opener ? lockedPictureClass : ""}`}
                />
                <Stack gap="none" align="start" className="min-w-0">
                    <Text className="font-bold text-inherit">{name}</Text>
                    {detail}
                </Stack>
            </Row>
            {opener ? null : isBuilt ? (
                (stages !== undefined || entry.whole) && (
                    <Text size="sm" className="shrink-0 text-[#ffe08a]">
                        Built
                    </Text>
                )
            ) : trust ? (
                <Row gap="sm" className="shrink-0">
                    <Bar
                        label="Trust"
                        value={trust.have}
                        maximum={trust.need}
                        color="#ffe08a"
                        hitFeedback={false}
                        className="h-1.5 w-16"
                    />
                    <Text size="sm" tabular className="text-inherit">
                        {`${trust.have}/${trust.need} trust`}
                    </Text>
                </Row>
            ) : (
                next && (
                    <BillCost
                        bill={{
                            coins: next.coins,
                            items: Object.entries(next.items),
                        }}
                    />
                )
            )}
        </BookRow>
    );
}

/** The maps that hold a building, in the route's order. */
const buildingMaps = Object.values(FarmMap).filter((map) =>
    bookBuildings.some((entry) => entry.map === map),
);

/** What `MapBuildings` takes: the map. */
interface MapBuildingsProps {
    map: FarmMap;
}

/** One map's buildings under its name, or while its road stays shut, one
 *  line of the map whose chapter opens it. */
function MapBuildings({ map }: MapBuildingsProps) {
    const isOpen = useWorldRead((world) => isMapOpen(world, map));
    const focused = useBook((state) => state.building);
    const entries = bookBuildings.filter((entry) => entry.map === map);
    const before = findMapBefore(map);
    //  A building a good's page links shows on a shut map too, with its
    //  bill, so the link never ends at a summary that hides it.
    const shown = isOpen
        ? entries
        : entries.filter((entry) => entry.id === focused);
    return (
        <Stack gap="none" align="stretch">
            <Heading
                level={3}
                className="text-sm font-bold tracking-normal text-[#ffe08a]"
            >
                {routeMapNames[map]}
            </Heading>
            {!isOpen && (
                <BookRow justify="start">
                    <Icon
                        name="lock"
                        label="Locked"
                        className="size-4 shrink-0 text-[#ffe08a]"
                    />
                    <Text size="sm" className="text-inherit">
                        {before &&
                            `After the ${routeMapNames[before].toLowerCase()}`}
                    </Text>
                </BookRow>
            )}
            {shown.length > 0 && (
                <Stack
                    role="list"
                    aria-label={routeMapNames[map]}
                    gap="none"
                    align="stretch"
                    className={bookListClass}
                >
                    {shown.map((entry) => (
                        <BuildingRow
                            key={entry.id}
                            entry={entry}
                            isFocused={entry.id === focused}
                        />
                    ))}
                </Stack>
            )}
        </Stack>
    );
}

//  Anno 1800's construction menu and Stardew Valley's Robin list every
//  building with its bill; the book lists each by map, the one the
//  player stands on beside the rest.
/** The Buildings tab: every building and site, by map. */
export function BuildingsTab() {
    return (
        <Stack gap="base" align="stretch" className="w-full">
            {buildingMaps.map((map) => (
                <MapBuildings key={map} map={map} />
            ))}
        </Stack>
    );
}
