import { useLiveReducedMotion } from "@spawnite/ui";
import {
    WarmCopies,
    QualityLevel,
    useActiveQualityLevel,
    useModel,
} from "@spawnite/engine";
import { Suspense, useEffect, useLayoutEffect, useMemo } from "react";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { Object3D } from "three";
import type { ArenaNumbers } from "../../arena/dimensions";
import { ranges } from "../../arena/coast";
import { keepBuilt } from "../court/keepBuilt";
import { useBeachSandMaps } from "./beachSand";
import { buildLand, buildSea, buildWoods, placeRange } from "./shoreGeometry";
import { pickSceneDetail, SceneWhere } from "./sceneDetail";
import { useSceneWhere } from "./useSceneWhere";
import { useAppliedArena } from "../court/useAppliedArena";
import {
    readMeshes,
    readPiecePath,
    readPlacementMatrix,
} from "./venueGeometry";
import { useGarageView } from "../../hud/carPreview/showroomState";
import { garageView, lobbyDetail } from "./shoreSurf";
import { createLandMaterial } from "./landMaterial";
import {
    createBayWater,
    createSeaMaterial,
    createWaterMotion,
} from "./seaMaterial";

//  The ground and the sea, one land that runs to a horizon in every
//  direction: the fair's flat sand and paving, a road along the coast past
//  both ends, hills inland and low headlands that close the bay, and a sea
//  that comes in along the beach. Two meshes, each one unlit program that
//  reads the light the rest of the world outside the court reads.

/** The land and the sea, from the arena's record. */
export function Shore() {
    const numbers = useAppliedArena();
    const low = useIsLowQuality();
    const paths = useMemo(
        () => [
            ...new Set(ranges.map(({ piece }) => readPiecePath(piece, low))),
        ],
        [low],
    );
    // Both views use these ranges. Only their placement needs the arena.
    useEffect(() => {
        if (!numbers) useModel.preload(paths);
    }, [numbers, paths]);
    if (!numbers) return null;
    return (
        <Suspense fallback={null}>
            <SceneDetailSwitch />
            <ShoreGround
                paths={paths}
                key={low ? "low" : "full"}
                numbers={numbers}
                low={low}
            />
        </Suspense>
    );
}

/** Turns the shore's lobby detail on and off as the page moves. */
function SceneDetailSwitch() {
    const where = useSceneWhere();
    const isLow = useIsLowQuality();
    const { surf } = pickSceneDetail({ isLow, where });
    const garage = useGarageView();
    useLayoutEffect(() => {
        lobbyDetail.value = surf ? 1 : 0;
        garageView.value = surf && garage ? 1 : 0;
        return () => {
            garageView.value = 0;
        };
    }, [surf, garage]);
    return null;
}

/** Whether the player's setting is Low or Minimum. */
function useIsLowQuality() {
    const level = useActiveQualityLevel();
    return level === QualityLevel.Low || level === QualityLevel.Minimum;
}

/** The ground, its woods and the ranges, from the loaded files. One mesh, so
 *  the ranges and the woods cost no draw of their own. */
function composeLand(
    scenes: ReadonlyMap<string, Object3D | undefined>,
    numbers: ArenaNumbers,
    low: boolean,
) {
    const { landCells } = pickSceneDetail({
        isLow: low,
        where: SceneWhere.Match,
    });
    const attempts = low ? 1400 : 5200;
    const woods = buildWoods(numbers, attempts);
    const parts = ranges.flatMap(({ piece, scale, ...place }) => {
        const scene = scenes.get(readPiecePath(piece, low));
        const matrix = readPlacementMatrix(place, 0, scale);
        return (scene ? readMeshes(scene) : []).map(({ mesh, matrix: local }) =>
            placeRange(mesh.geometry, matrix.clone().multiply(local)),
        );
    });
    const merge = (surf: boolean) => {
        const distant = low && !surf;
        const grid = buildLand(numbers, landCells, surf);
        const trees = distant ? buildWoods(numbers, attempts, true) : woods;
        const land = mergeGeometries([grid, trees, ...parts]);
        if (trees !== woods) trees.dispose();
        grid.dispose();
        return land;
    };
    const play = merge(false);
    const home = merge(true);
    woods.dispose();
    for (const part of parts) part.dispose();
    return { play, home };
}

const keepLand = keepBuilt<ReturnType<typeof composeLand>>();

/** Build both grids and their woods and ranges during loading. A
 * screen change picks a grid without evicting the other from the cache. */
export function readLands(
    numbers: ArenaNumbers,
    low: boolean,
    paths: readonly string[],
    loaded: readonly { scene: Object3D }[],
) {
    return keepLand(numbers, low, loaded, () =>
        composeLand(
            new Map(paths.map((path, index) => [path, loaded[index]?.scene])),
            numbers,
            low,
        ),
    );
}

function ShoreGround({
    paths,
    numbers,
    low,
}: {
    numbers: ArenaNumbers;
    paths: string[];
    low: boolean;
}) {
    const loaded = useModel(paths);
    const where = useSceneWhere();
    const { surf, photographedSand } = pickSceneDetail({ isLow: low, where });
    const { play, home } = useMemo(
        () => readLands(numbers, low, paths, loaded),
        [numbers, low, paths, loaded],
    );
    const still = useLiveReducedMotion();
    const sand = useBeachSandMaps();
    const { material: ground, showBeach } = useMemo(
        () => createLandMaterial(numbers, sand, { still }),
        [numbers, sand, still],
    );
    useEffect(() => () => play.dispose(), [play]);
    useEffect(() => () => home.dispose(), [home]);
    useEffect(() => () => ground.dispose(), [ground]);
    showBeach(photographedSand);
    return (
        <group name="shore">
            <mesh geometry={surf ? home : play} material={ground} />
            <WarmCopies characterFade={false}>
                <mesh geometry={surf ? play : home} material={ground} />
            </WarmCopies>
            <Water numbers={numbers} low={low} surf={surf} still={still} />
        </group>
    );
}

/** Keep both grids and programs across visits. Warm both behind the
 *  loading screen so starting a rally needs no new water shader. */
function Water({
    numbers,
    low,
    surf,
    still,
}: {
    numbers: ArenaNumbers;
    low: boolean;
    surf: boolean;
    still: boolean;
}) {
    const sea = useMemo(
        () => buildSea(numbers, low ? 60 : 96, false),
        [numbers, low],
    );
    const bay = useMemo(
        () => buildSea(numbers, low ? 60 : 96, true),
        [numbers, low],
    );
    const water = useMemo(() => createWaterMotion(), []);
    useLayoutEffect(
        () => water.update(numbers, still),
        [water, numbers, still],
    );
    const waves = useMemo(() => createSeaMaterial(water), [water]);
    const breakers = useMemo(() => createBayWater(water), [water]);
    useEffect(() => () => sea.dispose(), [sea]);
    useEffect(() => () => bay.dispose(), [bay]);
    useEffect(() => () => waves.dispose(), [waves]);
    useEffect(() => () => breakers.dispose(), [breakers]);
    // Swapping the warm copies asks the renderer to compile the departing
    // beach at the first beat of the count-in. Keep both here from load.
    const play = <mesh geometry={sea} material={waves} />;
    const beach = <mesh geometry={bay} material={breakers} />;
    return (
        <>
            {surf ? beach : play}
            <WarmCopies characterFade={false}>
                {play}
                {beach}
            </WarmCopies>
        </>
    );
}
