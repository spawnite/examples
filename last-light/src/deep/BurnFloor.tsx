import { useFrame, useThree } from "@react-three/fiber";
import { useMemo, useRef, useState } from "react";
import {
    GroundPaint,
    GroundTrait,
    InstancedModel,
    requireHeightfieldSurface,
    useInspect,
    useLoading,
    useQueryFirst,
    useTrait,
    Views,
    type InstancePlacement,
} from "@spawnite/engine";
import { mapValleys } from "../lantern/valley";
import { scenicStub } from "./scenicStub";
import { deadWoodTint, walkBurnFloor, type BurnFloorCells } from "./burn";
import { BurnCharPools, poolReach, writePoolMatrix } from "./BurnCharPools";
import { BurnDebris, placeDebris, type DebrisTile } from "./BurnDebris";
import { BurnEmbers, glintReach, writeGlint } from "./BurnEmbers";
import {
    createScatterSlices,
    Debris,
    runScatterSlice,
    type ScatterCounts,
    type ScatterTile,
} from "./burnScatter";
import { addNearChunk, createNearSet } from "./nearInstances";
import type { Valley } from "../lantern/valley";
import type { GroundHeightReader } from "./burnScatter";

/** The maps the burn's floors paint: the valley, the game's map, which
 *  resolves three materials before them. The forest edge's ground already
 *  resolves all sixteen the ground draws, so a floor laid there stops its
 *  page. */
//  ponytail: a map's resolved count is read nowhere public, so no test
//  guards the cap; a terrain paint that brings the valley more than five
//  more materials would stop it the same way. The textures have one
//  sampler to spare. An engine read of a ground's free slots
//  lifts it.
const burntMaps = new Set(["valley"]);

/** A number for each object, the same while it lives. */
const identities = new WeakMap<object, number>();
let lastIdentity = 0;
const readIdentity = (object: object | null) => {
    if (!object) return 0;
    let identity = identities.get(object);
    if (identity === undefined)
        identities.set(object, (identity = ++lastIdentity));
    return identity;
};

/** The burnt bands' floors on `map`'s ground, painted over the map's own
 *  once the ground stands, so the floor follows the line as the bands do.
 *  Band 1's burnt litter, band 2's grey ash and the heart's ash past it
 *  each break into char, baked earth and unburnt litter. The charred
 *  debris lies on them and the embers glow in the char. A map the floors
 *  do not paint takes none. */
export function BurnFloor({ map }: { map: string }) {
    const surface = useTrait(useQueryFirst(GroundTrait), GroundTrait)?.surface;
    const heightfield = surface && requireHeightfieldSurface(surface);
    const cell = heightfield?.cell;
    const burnt = useMemo(() => {
        const valley =
            burntMaps.has(map) && Object.hasOwn(mapValleys, map)
                ? mapValleys[map]
                : null;
        if (!valley || !cell) return null;
        return { valley, cell, ...walkBurnFloor(valley, cell) };
    }, [map, cell]);
    const readHeight = useMemo(
        () =>
            heightfield
                ? (x: number, z: number) => heightfield.readHeightAt({ x, z })
                : null,
        [heightfield],
    );
    //  A new ground, such as an editor's stroke, or a new map lays the
    //  scatter again from its first tile: its pieces stood on the old
    //  heights.
    const scatterKey = `${readIdentity(burnt)} ${readIdentity(readHeight)}`;
    const stub = useMemo((): InstancePlacement[] => {
        if (!readHeight || !burnt) return [];
        const { x, z, scale } = scenicStub;
        return [
            { position: [x, readHeight(x, z), z], scale, tint: deadWoodTint },
        ];
    }, [readHeight, burnt]);
    if (!burnt || !readHeight) return null;
    return (
        <>
            {burnt.paints.map((paint) => (
                <GroundPaint key={paint.material} {...paint} />
            ))}
            {/* The debris, the char pools and the embers are the page's
                alone: a room neither collides with nor draws them, so it
                lays none. */}
            <Views>
                <InstancedModel
                    model="stump-cut"
                    instances={stub}
                    collider={false}
                    decoration
                />
                <BurnScatter
                    key={scatterKey}
                    valley={burnt.valley}
                    cell={burnt.cell}
                    floors={burnt.floors}
                    readHeight={readHeight}
                />
            </Views>
        </>
    );
}

/** What `<BurnScatter>` takes: the valley, its ground cell, each cell's
 *  floor as the paint walk read it, and the ground's height. */
export interface BurnScatterProps {
    valley: Valley;
    cell: number;
    floors: BurnFloorCells;
    readHeight: GroundHeightReader;
}

/** Milliseconds of each frame the scatter's cells may take once the
 *  loading screen lifts: the whole valley in about 15 s at 60 frames a
 *  second, against the debris's 70 m reach (estimates from the issue's
 *  measure of 1.6 s a walk). */
const sliceMilliseconds = 2;

/** Metres from the camera within which a tile is laid: the farthest any
 *  of its pieces draws, a pool's or a glint's, and 70 m more, the walk a
 *  tile's few frames of laying need, so a player meets no tile unlaid and
 *  a page far from the Deep, as at the spawn, lays none. */
const layReach = Math.max(poolReach, glintReach) + 70;

/** The debris, the char pools and the embers `layBurnCell` lays on
 *  `valley`, a slice of cells each frame from the first playable frame,
 *  nearest the camera first and only within `layReach` of it, so none is
 *  walked under the loading screen and none far from the player.
 *  A room draws none, so it walks none. A game with no loading screen
 *  reads no first playable frame, so it lays none: Last Light always
 *  shows one. */
export function BurnScatter({
    valley,
    cell,
    floors,
    readHeight,
}: BurnScatterProps) {
    const camera = useThree((state) => state.camera);
    //  `BurnFloor` mounts a new one for a new ground, so these hold.
    const { slices, sets, seated } = useMemo(
        () => ({
            slices: createScatterSlices({ valley, cell, floors }),
            sets: {
                pools: createNearSet(nearCellSize),
                glints: createNearSet(nearCellSize),
            },
            //  Each tile's pieces seated as they are laid, in the slice.
            seated: new Map<ScatterTile, SeatedTile>(),
        }),
        [valley, cell, floors],
    );
    const [tiles, setTiles] = useState<readonly DebrisTile[]>([]);
    const countsRef = useRef(createSliceCounts());
    useInspect("burn scatter", () => ({
        ...countsRef.current,
        tilesLeft: slices.left,
    }));
    const hasLiftedRef = useRef(false);
    useFrame(() => {
        hasLiftedRef.current ||= useLoading.getState().ready;
        if (!hasLiftedRef.current || slices.left === 0) return;
        const { cells, burntCells, finished } = runScatterSlice(slices, {
            at: camera.position,
            budgetMilliseconds: sliceMilliseconds,
            now: () => performance.now(),
            reach: layReach,
            afterCell: (tile, from) =>
                seatCell({ seated, tile, from, readHeight }),
        });
        const count = countsRef.current;
        //  Under a later loading screen, such as a quality switch's.
        if (!useLoading.getState().ready) count.cellsUnderScreen += cells;
        count.cells += cells;
        count.frames++;
        count.burntCells += burntCells;
        count.mostCellsInAFrame = Math.max(count.mostCellsInAFrame, cells);
        count.mostBurntCellsInAFrame = Math.max(
            count.mostBurntCellsInAFrame,
            burntCells,
        );
        if (finished.length === 0) return;
        count.tilesLaid += finished.length;
        const laid: DebrisTile[] = [];
        for (const tile of finished) {
            const seatedTile = seated.get(tile);
            seated.delete(tile);
            const { pools, glints } = tile.result;
            //  Laid and seated, its pieces are kept only as the sets hold
            //  them.
            tile.result = { debris: [], pools: [], glints: [] };
            //  A tile inside the line lays nothing.
            if (!seatedTile) continue;
            if (pools.length > 0)
                addNearChunk(sets.pools, {
                    places: pools,
                    matrices: new Float32Array(seatedTile.pools),
                });
            if (glints.length > 0)
                addNearChunk(sets.glints, {
                    places: glints,
                    matrices: new Float32Array(seatedTile.glints),
                    colours: new Float32Array(seatedTile.colours),
                });
            if (
                Object.values(seatedTile.debris).some((list) => list.length > 0)
            )
                laid.push({
                    key: `${tile.column} ${tile.row}`,
                    minX: tile.minX,
                    maxX: tile.maxX,
                    minZ: tile.minZ,
                    maxZ: tile.maxZ,
                    byKind: seatedTile.debris,
                });
        }
        if (laid.length === 0) return;
        setTiles((before) => [...before, ...laid]);
    });
    return (
        <>
            <BurnCharPools set={sets.pools} />
            <BurnDebris tiles={tiles} />
            <BurnEmbers set={sets.glints} />
        </>
    );
}

/** Metres a side of the near sets' grid cells. */
const nearCellSize = 30;

/** What a page has laid of the scatter, read by `spawnite play eval`
 *  through `views`: cells walked in a frame a loading screen covered,
 *  cells and frames walked in all, the most one frame walked, and tiles
 *  laid. A cell inside the line costs a read of its floor, so the burnt
 *  cells past it, which lay pieces, are counted apart. */
interface SliceCounts {
    cellsUnderScreen: number;
    cells: number;
    burntCells: number;
    frames: number;
    mostCellsInAFrame: number;
    mostBurntCellsInAFrame: number;
    tilesLaid: number;
}

const createSliceCounts = (): SliceCounts => ({
    cellsUnderScreen: 0,
    cells: 0,
    burntCells: 0,
    frames: 0,
    mostCellsInAFrame: 0,
    mostBurntCellsInAFrame: 0,
    tilesLaid: 0,
});

/** A tile's pieces as its sets draw them: the debris's placements by
 *  kind, and the pools' and glints' matrices and colours, in the order the
 *  tile lists them. */
interface SeatedTile {
    debris: Record<Debris, InstancePlacement[]>;
    pools: number[];
    glints: number[];
    colours: number[];
}

const createSeatedTile = (): SeatedTile => ({
    debris: { [Debris.Limb]: [], [Debris.Branch]: [], [Debris.Stone]: [] },
    pools: [],
    glints: [],
    colours: [],
});

/** Scratch for one piece's matrix and colour. */
const matrixScratch = new Float32Array(16);
const colourScratch = new Float32Array(3);

/** What `seatCell` takes: the tiles' seated pieces, the tile a cell was
 *  laid in, its lists' lengths before the cell, and the ground. */
interface SeatCellOptions {
    seated: Map<ScatterTile, SeatedTile>;
    tile: ScatterTile;
    from: ScatterCounts;
    readHeight: GroundHeightReader;
}

/** Seats the pieces a tile's last cell laid, those past `from` in its
 *  lists, on the ground `readHeight` reads. */
function seatCell({ seated, tile, from, readHeight }: SeatCellOptions) {
    let seatedTile = seated.get(tile);
    if (!seatedTile) seated.set(tile, (seatedTile = createSeatedTile()));
    const { debris, pools, glints } = tile.result;
    for (let at = from.debris; at < debris.length; at++)
        seatedTile.debris[debris[at].kind].push(
            placeDebris(debris[at], readHeight),
        );
    for (let at = from.pools; at < pools.length; at++) {
        writePoolMatrix({
            pool: pools[at],
            readHeight,
            matrix: matrixScratch,
        });
        pushAll(seatedTile.pools, matrixScratch);
    }
    for (let at = from.glints; at < glints.length; at++) {
        writeGlint({
            glint: glints[at],
            readHeight,
            matrix: matrixScratch,
            colour: colourScratch,
        });
        pushAll(seatedTile.glints, matrixScratch);
        pushAll(seatedTile.colours, colourScratch);
    }
}

/** Adds each of `values` to `list`, one by one: a spread of a typed array
 *  makes an iterator and an argument list a piece. */
function pushAll(list: number[], values: Float32Array) {
    for (let index = 0; index < values.length; index++)
        list.push(values[index]);
}
