import { memo } from "react";
import type { World } from "@spawnite/engine/core";
import {
    Entity,
    useAuthorityEffect,
    useEntity,
    useTrait,
    useWorldRead,
} from "@spawnite/engine";
import {
    addCargoStore,
    CargoDirection,
    CargoStation,
    CargoStoreTrait,
} from "@spawnite/engine/carrying";
import { readJuicery } from "../juice/stations";
import { countOpenPresses } from "../juice/hoppers";
import { boardIndex, findTrailIndex } from "../workers/trailStops";
import { trailTargets } from "../workers/orderState";
import { TapBubbleAt } from "../hud/TapBubble";
import { TapKind } from "../controls/tap";
import {
    hidingPlaceSpots,
    pageSlotSpot,
    trailBoardCentre,
    trailheadZone,
    wildTreeSpots,
    type Spot,
} from "../land/layout";
import {
    HidingPlace,
    HidingPlaceTrait,
    PageSlotTrait,
    readTrail,
    TrailBoardTrait,
    TrailTrait,
    WildTree,
    WildTreeTrait,
} from "../trail/trail";
import type { PressProps } from "./IslandChain";

//  The mangrove trail's stations: its record at the trailhead, the
//  board beside it, a store at each hiding place and wild tree, and a
//  page's slot at each press. A worker a tap sends searches a hiding place
//  once a tide is laid, and its store gives the worker the find.

/** Metres from a hiding place or a wild tree a body searches or takes
 *  its find, from the boardwalk or the sandbar. */
const findReach = 1.6;

const at = ([x, z]: readonly [number, number], height = 0.3): Spot => [
    x,
    height,
    z,
];

/** A store a station can give from once it shows. */
function useStore() {
    const entity = useEntity();
    useAuthorityEffect(
        (authority) => {
            addCargoStore(authority, entity);
        },
        [entity],
    );
    return entity;
}

/** A hiding place's state, read once for every hiding place. */
enum PlaceState {
    /** No tide laid yet: nothing to search. */
    Closed = "closed",
    Unsearched = "unsearched",
    Searched = "searched",
}

interface HidingPlaceProps {
    state: PlaceState;
}

const HidingPlaceStation = memo(function HidingPlaceStation({
    state,
}: HidingPlaceProps) {
    const entity = useStore();
    const isHolding =
        (useTrait(entity, CargoStoreTrait)?.items.length ?? 0) > 0;
    if (state !== PlaceState.Searched || !isHolding) return null;
    return (
        <CargoStation
            direction={CargoDirection.ToCarrier}
            radius={findReach}
            targets={trailTargets}
        />
    );
});

/** Each hiding place's state. */
function readPlaceStates(world: World) {
    const trail = readTrail(world);
    return Object.values(HidingPlace).map((place) =>
        !trail || trail.tides.length === 0
            ? PlaceState.Closed
            : trail.searched.includes(place)
              ? PlaceState.Searched
              : PlaceState.Unsearched,
    );
}

function WildTreeStation() {
    const entity = useStore();
    const isHolding =
        (useTrait(entity, CargoStoreTrait)?.items.length ?? 0) > 0;
    return (
        isHolding && (
            <CargoStation
                direction={CargoDirection.ToCarrier}
                radius={findReach}
                targets={trailTargets}
            />
        )
    );
}

/** The board's store, which keeps the finds that left a carrier's hands
 *  any other way, and a filed cutting no socket could take. */
function BoardStore() {
    useStore();
    return null;
}

/** A press's page slot, while its press stands. */
function PageSlot({ press }: PressProps) {
    const isOpen = useWorldRead(
        (world) => press < countOpenPresses(readJuicery(world)),
    );
    if (!isOpen) return null;
    return (
        <CargoStation
            direction={CargoDirection.ToStore}
            accepts={{ tags: ["page"] }}
            radius={1}
            targets={trailTargets}
        />
    );
}

export function TrailStations() {
    const states = useWorldRead(readPlaceStates);
    return (
        <>
            <Entity
                key="trail"
                position={at(trailheadZone.centre)}
                traits={[TrailTrait()]}
            />
            <Entity
                key="trail-board"
                position={at(trailBoardCentre)}
                traits={[TrailBoardTrait()]}
            >
                <BoardStore />
                <TapBubbleAt kind={TapKind.Trail} index={boardIndex} />
            </Entity>
            {Object.values(HidingPlace).map((place, index) => (
                <Entity
                    key={`trail-${place}`}
                    position={at(hidingPlaceSpots[place])}
                    traits={[HidingPlaceTrait({ place })]}
                >
                    <HidingPlaceStation state={states[index]} />
                    <TapBubbleAt
                        kind={TapKind.Trail}
                        index={findTrailIndex(place)}
                    />
                </Entity>
            ))}
            {Object.values(WildTree).map((tree) => (
                <Entity
                    key={`trail-${tree}`}
                    position={at(
                        wildTreeSpots[
                            tree === WildTree.Lime ? "lime" : "orange"
                        ],
                    )}
                    traits={[WildTreeTrait({ tree })]}
                >
                    <WildTreeStation />
                    <TapBubbleAt
                        kind={TapKind.Trail}
                        index={findTrailIndex(tree)}
                    />
                </Entity>
            ))}
            {[0, 1, 2].map((press) => (
                <Entity
                    key={`page-slot-${press}`}
                    position={pageSlotSpot(press)}
                    traits={[PageSlotTrait({ press })]}
                >
                    <PageSlot press={press} />
                </Entity>
            ))}
        </>
    );
}
