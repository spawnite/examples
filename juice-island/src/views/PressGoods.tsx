import {
    ModelView,
    useQuery,
    useTrait,
    useWorld,
    type Entity,
} from "@spawnite/engine";
import { CargoStoreTrait, findCargo } from "@spawnite/engine/carrying";
import {
    EastHopperTrait,
    HandleTrait,
    PressTrait,
    SpoutTrait,
} from "../juice/stations";
import { trainedCapacity } from "../workers/helpers";
import {
    counterCentre,
    counterTop,
    eastHopperSpot,
    westHopperSpot,
    plateau,
    presses,
} from "../land/layout";

/** Where a press's goods stand: fruit heaped on each hopper's crate from
 *  its centre, five a layer. */
const fruitSpots: [number, number, number][] = [
    [-0.2, 0.69, -0.15],
    [0.15, 0.69, 0.15],
    [-0.15, 0.69, 0.25],
    [0.2, 0.69, -0.25],
    [0, 0.69, 0],
];
const fruitLayer = 0.17;
/** Metres between the bottles' columns and rows on the counter, a bottle
 *  at the counter's scale and a hair. */
const counterGap = [0.22, 0.22] as const;
/** How far toward the counter's front its middle row stands, clear of
 *  the vat's stand. */
const rowsForward = 0.1;
/** The counter's six columns west to east in the order they fill: the
 *  second, under the spout, first, and a pack frame's last six in the two
 *  east ones. */
const counterColumns = [1, 0, 2, 3, 4, 5];
/** Every bottle spot of a spout, from the press's centre: three deep on
 *  the counter in each column, the middle row first. */
export const spoutBottleSpots: [number, number, number][] = Array.from(
    { length: trainedCapacity },
    (_, index) => {
        const column = counterColumns[Math.floor(index / 3)];
        const row = [0, -1, 1][index % 3];
        return [
            counterCentre[0] + (column - 2.5) * counterGap[0],
            counterTop,
            counterCentre[1] + rowsForward + row * counterGap[1],
        ];
    },
);

interface StoreGoodsProps {
    store: Entity;
    centre: [x: number, z: number];
    scale: number;
    spots: [number, number, number][];
    /** Each full set of spots moves on by this, the next layer or row. */
    step: [number, number, number];
}

/** The goods a store holds, each its own kind's model, on the spots in
 *  turn. */
function StoreGoods({ store, centre, scale, spots, step }: StoreGoodsProps) {
    const world = useWorld();
    const items = useTrait(store, CargoStoreTrait)?.items ?? [];
    return items.map((item, index) => {
        //  A store holds only installed kinds. A bottle draws in its dress.
        const kind = findCargo(world, item.cargo);
        const model = kind?.settings.look?.(item) ?? kind?.settings.model;
        if (!model) return null;
        const [x, y, z] = spots[index % spots.length];
        const set = Math.floor(index / spots.length);
        return (
            <group
                key={index}
                position={[
                    centre[0] + x + step[0] * set,
                    plateau + y + step[1] * set,
                    centre[1] + z + step[2] * set,
                ]}
                rotation={[0, index * 1.3, 0]}
                scale={scale}
            >
                <ModelView name={model} />
            </group>
        );
    });
}

/** Press `press`'s west hopper, east hopper, spout crate or handle. */
function usePressPart(
    trait:
        | typeof PressTrait
        | typeof EastHopperTrait
        | typeof SpoutTrait
        | typeof HandleTrait,
    press: number,
) {
    return useQuery(trait).find((entity) => entity.get(trait)?.press === press);
}

interface PressGoodsAtProps {
    press: number;
}

/** Each hopper's fruit on its own crate, and the spout crate's bottles,
 *  at press `press`. */
function PressGoodsAt({ press }: PressGoodsAtProps) {
    const hoppers = [
        { store: usePressPart(PressTrait, press), spot: westHopperSpot(press) },
        {
            store: usePressPart(EastHopperTrait, press),
            spot: eastHopperSpot(press),
        },
    ];
    const spout = usePressPart(SpoutTrait, press);
    const { centre } = presses[press];
    return (
        <>
            {hoppers.map(
                ({ store, spot: [x, , z] }, index) =>
                    store && (
                        <StoreGoods
                            key={index}
                            store={store}
                            centre={[x, z]}
                            scale={1.8}
                            spots={fruitSpots}
                            step={[0, fruitLayer, 0]}
                        />
                    ),
            )}
            {spout && (
                <StoreGoods
                    store={spout}
                    centre={centre}
                    scale={1.05}
                    spots={spoutBottleSpots}
                    step={[0, 0, 0]}
                />
            )}
        </>
    );
}

/** The goods at each press. */
export function PressGoods() {
    return presses.map((_, press) => (
        <PressGoodsAt key={press} press={press} />
    ));
}

/** Whether press `press` is pressing, and whether a player holds its
 *  handle, for the handle's turn. */
export function usePressState(press: number) {
    const startedAtSeconds =
        useTrait(usePressPart(PressTrait, press), PressTrait)
            ?.startedAtSeconds ?? 0;
    const holder =
        useTrait(usePressPart(HandleTrait, press), HandleTrait)?.holder ?? null;
    return { isPressing: startedAtSeconds !== 0, isHeld: holder !== null };
}
