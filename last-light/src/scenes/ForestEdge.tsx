import { useFrame } from "@react-three/fiber";
import {
    useCallback,
    useEffect,
    useMemo,
    useState,
    type ReactNode,
} from "react";
import {
    CameraTarget,
    FloatingText,
    Impacts,
    preloadSky,
    useTrait,
    GroundTrait,
    requireHeightfieldSurface,
    useQueryFirst,
    Landscape,
    Motes,
    Particles,
    type Position,
    createQuery,
    findEntity,
    isAuthoritative,
    useWorld,
    useWorldRead,
    Views,
    GodRays,
    useLookDaylight,
    type GameplayLightMaskOptions,
    type LandscapeNavMeshOptions,
    type SeaOptions,
    type World,
    SunDiscSource,
} from "@spawnite/engine";
import { MathUtils } from "three";
import { DeepAir } from "../deep/DeepAir";
import { DeepBankView } from "../deep/DeepBankView";
import { deepDistanceFog, DeepFogView } from "../deep/DeepFogView";
import { deepDayViewDepth, readDeepViewDepth } from "../deep/deepFog";
import { BorderDark } from "../border/BorderDark";
import { BorderWalls } from "../border/BorderWalls";
import { BorderEmbers } from "../border/BorderEmbers";
import { BurnFloor } from "../deep/BurnFloor";
import { ForestDressing } from "../forest/ForestDressing";
import { SunFill } from "../forest/SunFill";
import { findForestCanopy } from "../forest/forestCanopy";
import { setBarkRimShare } from "../forest/treeLevels";
import { footstepFlecks } from "../effects/Footsteps";
import { gatherChips } from "../gathering/chips";
import { lanternMoths } from "../effects/lanternMoths";
import { coalPop } from "../effects/coalPop";
import { coalSparks } from "../effects/coalSparks";
import { shadeEffects } from "../effects/shadeBursts";
import { shotImpacts } from "../weapons/impactSounds";
import { sunDust } from "../effects/motes";
import { readSiteId, type NodeSite } from "../gathering/bands";
import { GatheringNodes } from "../gathering/GatheringNodes";
import { PinePlaza } from "../pine/PinePlaza";
import { PineTree } from "../forest/PineTree";
import { NodeKind } from "../gathering/resources";
import { FixtureHome } from "../home/FixtureHome";
import {
    pieceShapes,
    readAnchorFor,
    readWallAnchor,
    type PlacedPiece,
} from "../home/layout";
import { HomePiece } from "../home/pieces";
import {
    createNightClockProps,
    dawnSeconds,
    daySeconds,
    duskSeconds,
    forestSunPath,
    forestSunLightDirectionPath,
    readCycleClock,
    readNightClock,
    readNightShare,
    readLampShare,
    nightPhases,
    NightPhase,
} from "../night/clock";
import { FixtureLantern } from "../night/FixtureLantern";
import {
    mixViewClocks,
    readCameraColumnHold,
    readViewClocksAt,
} from "../night/firstDusk";
import { DeepDarkTrait } from "../night/dark";
import { carriedLantern } from "../night/light";
import { Night } from "../night/Night";
import { NightTrait } from "../night/night.plugin";
import { createNightMask } from "../night/NightViews";
import {
    deepNight,
    farMountains,
    farMountainsDawn,
    farMountainsDusk,
    farMountainsNight,
    ForestDark,
    forestMoonPaths,
    noonSecond,
    paintedDawn,
    paintedDusk,
    paintedNight,
    paintedNoon,
    readBarkRimShare,
    readDuskShare,
    readForestDark,
    readForestDayLooks,
    readForestSky,
    readLakeMoonShare,
} from "./forestLooks";
import {
    createDeepSunMap,
    paintDark,
    readDeepMoonShare,
    readPoolExposureHold,
    readViewMoonShare,
} from "./forestDark";
import { readSceneTime, requireRoomHourUnasked, SceneTime } from "./sceneTime";
import { GunLooks } from "../weapons/GunLooks";
import { HitNumbers } from "../hud/HitNumbers";
import {
    campSmoke,
    muzzleFlash,
    revolverFlash,
    revolverSmoke,
} from "../particles/effectFiles";
import spentCase from "../particles/spent-case.json";
import { gunSmoke } from "../weapons/gunSmoke";
import { TouchLayout } from "../hud/TouchLayout";
import { Woodsmen } from "../woodsman/Woodsmen";
import { SpawnProps } from "../forest/SpawnProps";
import { WedgeStones } from "../pvp/WedgeStones";
import { LandmarkYards } from "../landmarks/LandmarkYards";
import { forestEdge } from "../maps/forestEdgeBiome";
import { forestEdgeCamera } from "./forestEdgeCamera";
import { PlayCamera } from "../camera/playLens";
import { playCameraMask } from "../border/border.plugin";
import { createLake, setLakeMoonShare, writeMoonLake } from "./forestLake";
import { forestEdgeSpawn, requireGameMap } from "../lantern/valley";
import { GunCrosshair } from "../weapons/GunCrosshair";

//  A room and `spawnite simulate` load this file alone, so it exports the
//  game's plugins.
export { game } from "../game";

/** Seconds after the scene mounts that the hours' other panoramas start
 *  loading: past the loading screen, and before the cycle's next stretch
 *  of sky on a page opened at the golden hour or the night. */
const laterSkiesSeconds = 20;

/** The Deep's dark trunk in the stand, for its look on `?dark=deep`: the
 *  map has no rim yet, so it stands where the stand's shot looks, 60 m from the spawn's lantern and past its light. */
export const deepSites: NodeSite[] = (
    [[NodeKind.Blackwood, 13, 61]] as const
).map(([kind, x, z]) => ({ id: readSiteId(kind, x, z), kind, x, z }));

/** Where the woodsman starts, and the lantern lit beside him. The lantern
 *  stands in front of the home, where the spawn view meets it by the cabin
 *  as set D's frame draws it, and its first light, 8 m, holds every corner
 *  of the home beside it, the farthest 6.5 m off, as the game
 *  requires of a piece a player builds: the scene shows a home a player
 *  could have built. */
const spawnPosition: Position = forestEdgeSpawn.position;
export const lanternPosition: Position = [4.5, 6.45, 1.5];
/** The lantern's foot in the map, where the spawn's ring of stones marks
 *  its claim. */
const claim = { x: lanternPosition[0], z: lanternPosition[2] };

/** The shafts' area: its middle 14 m ahead of the spot and a little right,
 *  on the slope the spawn view looks down across. */
const [shaftsX, shaftsZ] = forestEdge.fromView(3, 14);
const shaftsAt: Position = [shaftsX, 0, shaftsZ];

/** The level the home's floor stands on: 8 m, the pad the map levels for
 *  it beside the pool, east of the lantern. */
const homeLevel = 16;

/** The roof's anchor over the floor's block, turned a quarter so its
 *  ridge runs along z and its eaves rest on the side walls' tops, a low
 *  wall's 3 levels over the floor. */
const [roofX, roofZ] = readAnchorFor(
    pieceShapes[HomePiece.GableRoof].footprint,
    2,
    -2,
    1,
);

/** A keeper's first home beside the pool: a 4 m plank floor with the
 *  kit's low log walls, 1.5 m, behind it and on both sides, its front open
 *  to the path, under a gable roof whose eaves rest on the side walls and
 *  whose ridge runs from the front to the back, its back gable boarded
 *  over the back wall. The player builds from nothing in the game; the
 *  scene shows the home a first evening ends with. Cells are 2 m: the
 *  floor covers x 4 to 8 and z -4 to 0. */
const homePieces: readonly PlacedPiece[] = [
    { piece: HomePiece.Floor, cell: [2, homeLevel, -2], quarterTurns: 0 },
    {
        piece: HomePiece.LowWall,
        ...readWallAnchor(2, true, -2, 2, homeLevel),
    },
    {
        piece: HomePiece.LowWall,
        ...readWallAnchor(2, false, 2, -2, homeLevel),
    },
    {
        piece: HomePiece.LowWall,
        ...readWallAnchor(2, false, 4, -2, homeLevel),
    },
    {
        piece: HomePiece.GableEnd,
        ...readWallAnchor(2, true, -2, 2, homeLevel + 3),
    },
    {
        piece: HomePiece.GableRoof,
        cell: [roofX, homeLevel + 3, roofZ],
        quarterTurns: 1,
    },
];

/** The lantern stone's face, which looks back up the track to the spawn and
 *  away from the noon sun, so its granite read as a dark slab round the
 *  lit mark from the spawn: the light the sunlit field in front throws
 *  back onto it, a soft warm fill a metre in front of the face that
 *  reaches the stone and little of the ground. Its place matches the
 *  stone's in `forest/SpawnProps.tsx`.
 *  ponytail: a scene light for one stone; the ground's bounce onto
 *  standing objects, an engine term Unity's and Unreal's global
 *  illumination give, lifts it. */
const runeFill = {
    right: 4.6,
    ahead: 3.4,
    reach: 1.1,
    rise: 0.9,
    color: "#f0dcc0",
    intensity: 1.6,
    distance: 2.4,
};
const [runeX, runeZ] = forestEdge.fromView(runeFill.right, runeFill.ahead);
const [spotX, spotZ] = forestEdge.fromView(0, 0);
const runeFace = Math.hypot(spotX - runeX, spotZ - runeZ);
const runeFillAt = {
    x: runeX + ((spotX - runeX) / runeFace) * runeFill.reach,
    z: runeZ + ((spotZ - runeZ) / runeFace) * runeFill.reach,
};

/** The stone's fill, stood on the ground in front of its face. */
function RuneFill() {
    const surface = useTrait(useQueryFirst(GroundTrait), GroundTrait)?.surface;
    if (!surface) return null;
    const ground = requireHeightfieldSurface(surface).readHeightAt(runeFillAt);
    return (
        <SunFill
            name="runeFill"
            position={[runeFillAt.x, ground + runeFill.rise, runeFillAt.z]}
            color={runeFill.color}
            intensity={runeFill.intensity}
            distance={runeFill.distance}
        />
    );
}

/** Seconds into the night's cycle each hour opens at: the day where the
 *  lighting path stands at the noon look's hour; the dusk a minute before
 *  the pour, the golden hour's sun 5.6 degrees up in the spawn's view with
 *  the lantern lit faint, as the dusk frame draws it; and the night three
 *  minutes in, the moon past its crossing, 19 degrees up over the lake in
 *  the spawn's view. A scene
 *  given no hour opens where the wall clock stands. */
const openingSecond = {
    [SceneTime.Day]: noonSecond,
    [SceneTime.Dusk]: dawnSeconds + daySeconds - 60,
    [SceneTime.Night]: dawnSeconds + daySeconds + duskSeconds + 180,
};

/** What the scene draws the Landscape's dark and lake from at one moment:
 *  how far the dark has risen, how far the dusk's dark stands, a claim's
 *  pool of amber, how much of the moon's water the lake draws, and the
 *  Deep's view depth. One record a page writes in place each frame. */
interface ForestMoment {
    rise: number;
    duskShare: number;
    moonShare: number;
    pool: number;
    lakeMoon: number;
    deepViewDepth: number;
}

/** The moment at `second` seconds into the cycle, with no column. */
function readMoment(second: number): ForestMoment {
    const clock = readCycleClock(second);
    return {
        rise: readNightShare(clock),
        duskShare: readDuskShare(second),
        moonShare: readDeepMoonShare(clock),
        pool: readLampShare(clock),
        lakeMoon: readLakeMoonShare(second),
        deepViewDepth: readDeepViewDepth(second),
    };
}

/** The night's light mask as the scene paints it at `moment`. */
const paintMoment = (moment: ForestMoment, dark: ForestDark) =>
    paintDark({ ...moment, mask: nightMask, dark, sunMap: deepSunMap });

/** Follows the cycle where the camera stands, a first bell's column mixed
 *  over the world's by its weight, and writes each frame what it moves
 *  into the records the Landscape reads each frame: the light mask, the
 *  lake and the Deep's view depth, with the bark's rim and the lake's shed
 *  shadow. The engine reads an options object written in place on the
 *  next frame, so nothing renders as the hour moves. */
function FollowCycle({
    dark,
    moment,
    lightMask,
    lake,
}: {
    dark: ForestDark;
    moment: ForestMoment;
    lightMask: GameplayLightMaskOptions;
    lake: SeaOptions;
}) {
    const world = useWorld();
    const daylight = useLookDaylight();
    useFrame(({ camera }) => {
        const clocks = readViewClocksAt(
            world,
            camera.position.x,
            camera.position.z,
            readCameraColumnHold(world),
        );
        if (!clocks) return;
        const lakeMoon = mixViewClocks(clocks, (clock) =>
            readLakeMoonShare(clock.cycleSecond),
        );
        setBarkRimShare(
            mixViewClocks(clocks, (clock) =>
                readBarkRimShare(clock.cycleSecond, dark),
            ),
        );
        setLakeMoonShare(lakeMoon);
        const rise = mixViewClocks(clocks, readNightShare);
        const deepViewDepth =
            dark === ForestDark.Deep
                ? mixViewClocks(clocks, (clock) =>
                      readDeepViewDepth(clock.cycleSecond),
                  )
                : deepDayViewDepth;
        const duskShare = mixViewClocks(clocks, (clock) =>
            readDuskShare(clock.cycleSecond),
        );
        const moonShare = readViewMoonShare(clocks);
        //  Each clock's pool held to its own hour before the mix, so a
        //  column's pool keeps its hold where the world's has none.
        const pool = mixViewClocks(
            clocks,
            (clock) =>
                readLampShare(clock) *
                readPoolExposureHold(clock.cycleSecond, daylight.exposure),
        );
        if (moment.lakeMoon !== lakeMoon) {
            moment.lakeMoon = lakeMoon;
            writeMoonLake(lake, lakeMoon);
        }
        //  By day and through the settled night none of the dark moves, so
        //  the mask is painted only while one does.
        if (
            moment.rise === rise &&
            moment.duskShare === duskShare &&
            moment.moonShare === moonShare &&
            moment.pool === pool &&
            moment.deepViewDepth === deepViewDepth
        )
            return;
        moment.deepViewDepth = deepViewDepth;
        moment.rise = rise;
        moment.duskShare = duskShare;
        moment.moonShare = moonShare;
        moment.pool = pool;
        Object.assign(lightMask, paintMoment(moment, dark));
    });
    return null;
}

/** How far under the horizon the sun's dust is hidden from: past where
 *  the sun gives any light, so the switch shows nothing. */
const dustSetRadians = MathUtils.degToRad(-4);

/** The dust in the sun patches while the sun is up, held hidden past
 *  sunset rather than unmounted: three drops a program no material holds,
 *  so the sun's dust mounted at dawn linked the motes' program again in
 *  that frame, 20 to 650 ms on Direct3D 11. Nothing drifts at
 *  night but the moths round a carried lantern (`PackLantern.tsx`): the
 *  embers and the moths that filled every pool read as fireflies, which
 *  the night's look leaves out. The sun's disc is the painted
 *  sky's own (`forestLooks.ts`). */
function SunViews() {
    const daylight = useLookDaylight();
    const [isSunUp, setSunUp] = useState(true);
    useFrame(() => {
        const isUp = daylight.sunDirection.y > Math.sin(dustSetRadians);
        if (isUp !== isSunUp) setSunUp(isUp);
    });
    return (
        <group visible={isSunUp}>
            <Motes {...sunDust} />
        </group>
    );
}

const nights = createQuery(NightTrait);

/** The night's light mask, which the scene paints at each moment. */
const nightMask = createNightMask();
/** Where each band lies past the line, over the mask's area. */
const deepSunMap = createDeepSunMap(nightMask);

/** The slope's spawn by the pool, facing 200 degrees down the slope. */
const defaultSpawn = {
    position: spawnPosition,
    facing: forestEdgeSpawn.facing,
};

/** The dark a room's night draws, as a page in the room holds it: the
 *  Deep where the night's entity marks it, or null before the room streams
 *  it. */
function readRoomDark(world: World): ForestDark | null {
    const night = findEntity(world, nights);
    if (!night) return null;
    return night.has(DeepDarkTrait) ? ForestDark.Deep : ForestDark.Ordinary;
}

/** The hour the room's clock stands at, as a page in the room loads it:
 *  its sky preloads and its first frame draws from it. Null before the
 *  room streams its clock. */
function readRoomTime(world: World): SceneTime | null {
    const phase = readNightClock(world)?.phase;
    if (phase === undefined) return null;
    return phase === NightPhase.Night
        ? SceneTime.Night
        : phase === NightPhase.Dusk
          ? SceneTime.Dusk
          : SceneTime.Day;
}

/** What the forest edge takes: its map, its spawn, and the hour and the
 *  dark it opens on, the Deep only beside the night. */
type ForestEdgeProps = {
    /** The map the forest stands on: the forest edge, or the 2.4 km
     *  valley, whose rules read the page's `?gameMap=` or the room's
     *  `SCENE_GAME_MAP`, else the map of the scene the load runs. The
     *  forest edge's staged home, lantern and fills stand on the forest
     *  edge alone. */
    map?: "forest-edge" | "valley";
    /** The navmesh the Landscape builds: the whole map's where left out. */
    navMesh?: LandscapeNavMeshOptions;
    /** Where every player's character stands as it spawns, and the way it
     *  faces; the slope's spawn by the pool when left out. */
    spawn?: { position: Position; facing: number };
    /** Drawn inside the scene's Landscape, beside its own parts. */
    children?: ReactNode;
} & (
    | {
          /** The hour the scene's clock opens on, the day where the lighting
           *  path stands at the noon look's hour, over `SCENE_TIME`. Left
           *  out, `SCENE_TIME`'s, or by day the wall clock's. */
          time?: SceneTime;
          /** The dark the scene's night draws, over `SCENE_DARK`. Left out,
           *  `SCENE_DARK`'s, or the ordinary night's. */
          dark?: ForestDark.Ordinary;
      }
    | {
          /** The night, which the Deep alone draws in. */
          time: SceneTime.Night;
          /** The Deep, over `SCENE_DARK`. */
          dark: ForestDark.Deep;
      }
);

/** Last Light's forest edge in its painted register: a sunlit slope at a
 *  forest's edge, the dark wood falling away below it, through the whole
 *  of the night's cycle on every page, opening where the wall clock stands
 *  or at dusk or night on `SCENE_TIME`. The night's own pour, lantern,
 *  shades and siege run at whatever hour it opens on, so a world opened by
 *  day reaches its night. A page in a room mounts the night the room
 *  streams, so the two scenes mount alike. */
export function ForestEdge({
    map = "forest-edge",
    navMesh,
    spawn = defaultSpawn,
    time: pinned,
    dark: pinnedDark,
    children,
}: ForestEdgeProps = {}) {
    const world = useWorld();
    const isRoomPage = !isAuthoritative(world);
    requireGameMap(map);
    const isForestEdge = map === "forest-edge";
    const opened = useMemo(() => {
        if (!isRoomPage) return pinned ?? readSceneTime(map);
        requireRoomHourUnasked();
        return SceneTime.Day;
    }, [isRoomPage, pinned, map]);
    const roomDark = useWorldRead((read) =>
        isRoomPage ? readRoomDark(read) : null,
    );
    const roomTime = useWorldRead((read) =>
        isRoomPage ? readRoomTime(read) : null,
    );
    const time = roomTime ?? opened;
    const dark = useMemo(
        () =>
            isRoomPage
                ? (roomDark ?? ForestDark.Ordinary)
                : (pinnedDark ?? readForestDark(map, opened)),
        [isRoomPage, roomDark, pinnedDark, opened, map],
    );
    //  The noon's panorama and the opening hour's load with the scene, and
    //  the other hours' once the page has played a while, so each hour's
    //  sky is redrawn before the cycle reaches it, without lengthening the
    //  loading screen by two 8192 redraws.
    preloadSky(farMountains);
    preloadSky(readForestSky(openingSecond[time]));
    useEffect(() => {
        const later = setTimeout(() => {
            preloadSky(farMountainsDusk);
            preloadSky(farMountainsNight);
            preloadSky(farMountainsDawn);
        }, laterSkiesSeconds * 1000);
        return () => clearTimeout(later);
    }, []);
    //  Until the first frame reads the clock: a scene given no hour opens
    //  on the wall clock, and stands at the noon till then. The cycle
    //  writes the moment, the mask and the lake in place from then on.
    const [moment] = useState(() => readMoment(openingSecond[time]));
    const [lake] = useState(() => {
        const opening = createLake();
        writeMoonLake(opening, moment.lakeMoon);
        return opening;
    });
    const readDedicatedViewDepth = useCallback(
        () => moment.deepViewDepth,
        [moment],
    );
    //  The day's looks and skies keyed by hour, and the moon's path, by the
    //  dark the night draws.
    const isDeep = dark === ForestDark.Deep;
    const drawsDeepFog = map === "valley" || isDeep;
    const dayLooks = useMemo(
        () =>
            readForestDayLooks(
                dark,
                drawsDeepFog ? deepDistanceFog : undefined,
            ),
        [dark, drawsDeepFog],
    );
    //  A new mask for a new dark, painted at the moment the cycle reached,
    //  since the dark changes what the mask mounts, such as the Deep's
    //  ground fog and curtain.
    const lightMask = useMemo(() => paintMoment(moment, dark), [moment, dark]);
    //  Every look the cycle reaches, its stacks built under the loading
    //  screen, so no change of hour builds its post-processing in the frame
    //  it changes.
    const cycleLooks = useMemo(
        () => [
            paintedDawn,
            paintedNoon,
            paintedDusk,
            dark === ForestDark.Deep ? deepNight : paintedNight,
        ],
        [dark],
    );
    //  Everything but the light, made once, so the hour's look renders the
    //  Landscape alone as it changes.
    const scene = useMemo(
        () => (
            <>
                <Views>
                    <FollowCycle
                        dark={dark}
                        moment={moment}
                        lightMask={lightMask}
                        lake={lake}
                    />
                </Views>
                <Night
                    carried={carriedLantern}
                    deep={dark === ForestDark.Deep}
                />
                {/* The claim's lantern burns by day too, faint against the
                    sun, as set D's spawn frame draws it beside the cabin. */}
                {isForestEdge && (
                    <>
                        <FixtureLantern position={lanternPosition} />
                        <SpawnProps claim={claim} />
                        {/* Gentle shafts through the open pines over the
                            slope below the spawn, as set D's noon draws
                            them. */}
                        <GodRays
                            position={shaftsAt}
                            size={[36, 30]}
                            count={7}
                            seed={3}
                        />
                    </>
                )}
                {/* The burn's air round the player past the line, band by
                    band, by day and by night, by the camera's depth: page
                    only. The Deep's own look already draws its air over the
                    whole frame. */}
                {dark !== ForestDark.Deep && (
                    <Views>
                        <DeepAir />
                    </Views>
                )}
                {/* The dark before a round map's stop. */}
                <BorderDark />
                {/* The burnt bands' floors, their debris and their embers. */}
                <BurnFloor map={map} />
                <TouchLayout />
                {children}
                <Woodsmen spawn={spawn} />
                <ForestDressing />
                {isForestEdge && (
                    <>
                        <FixtureHome pieces={homePieces} />
                        <Views>
                            <RuneFill />
                        </Views>
                    </>
                )}
                <GatheringNodes
                    sites={dark === ForestDark.Deep ? deepSites : undefined}
                />
                <WedgeStones />
                <LandmarkYards />
                <BorderWalls />
                <BorderEmbers />
                <PinePlaza />
                <PineTree />
                <Views>
                    <SunViews />
                    {/* The duff kicked up at each step, an ember coal's
                    sparks and the pop of its take, a creature's hit and
                    death, a gun's muzzle flash and smoke, and the rifle's
                    spent case. */}
                    <Particles
                        effects={[
                            footstepFlecks,
                            lanternMoths,
                            gatherChips,
                            coalSparks,
                            coalPop,
                            ...shadeEffects,
                            muzzleFlash,
                            revolverFlash,
                            gunSmoke,
                            revolverSmoke,
                            spentCase,
                            campSmoke,
                        ]}
                    />
                    {/* The amount a take put in the bag. */}
                    <FloatingText />
                </Views>
                {/* Each shot's impact by the surface it meets: the trees'
                    wood, the rocks', the ground's paint and a creature's
                    own burst. */}
                <Impacts surfaces={shotImpacts} />
                {/* The engine's hit marker and tracers in the guns' look. */}
                <GunLooks />
                {/* The damage of each of the player's own shots at the
                    wound, and the row that turns it off. */}
                <HitNumbers />
                {/* The camera's settings and their reasons are in
                forestEdgeCamera.ts, which the understory's clearance reads;
                the play check's key switches its lens. */}
                <PlayCamera
                    follow={CameraTarget.ViewTarget}
                    {...forestEdgeCamera}
                    collisionMask={playCameraMask}
                    alwaysShouldered
                    crosshair={GunCrosshair}
                    //  The mouse turns him with the camera from the first click,
                    //  as Valheim's and Rust's third person do: the lock is on
                    //  from the start and stays on, where the engine's default,
                    //  Roblox's, orbits the camera alone until Shift locks it.
                    startLocked
                    lockToggle={false}
                />
            </>
        ),
        [dark, children, spawn, isForestEdge, map, moment, lightMask, lake],
    );
    return (
        <Landscape
            map={map}
            {...(navMesh && { navMesh })}
            //  Each hour's look and painted sky, which the rig blends each
            //  frame at the clock's hour, a column's mixed in by the page's
            //  lighting hour.
            dayLooks={dayLooks}
            preloadLooks={cycleLooks}
            sunPath={forestSunPath}
            //  The light's direction stands still all day while the sun
            //  climbs and sets on time, so no shadow moves (night/clock.ts).
            sunLightDirectionPath={forestSunLightDirectionPath}
            //  The disc stands where the held light comes from.
            sunDiscSource={SunDiscSource.LightDirection}
            moonPath={forestMoonPaths[dark]}
            //  The valley's lake, on the map alone: past the map's edge the
            //  painted panorama's own lake and shores carry the view. The
            //  moon's path takes its own glints.
            sea={lake}
            //  The clock the scene opens is the room's; a page in a room
            //  takes it from the room.
            {...((opened !== SceneTime.Day || pinned !== undefined) &&
                !isRoomPage &&
                createNightClockProps(openingSecond[opened]))}
            //  Dawn, Day, Dusk and Night on the Time of day card and for
            //  `spawnite play conditions --phase`.
            dayPhases={nightPhases}
            lightMask={lightMask}
            //  The fill's moss green lights from below; see the look.
            bounceLight={false}
            //  The crowns' cover over the whole map, which only a page's entry
            //  loads: a room has none.
            canopy={findForestCanopy()?.options}
        >
            {scene}
            {drawsDeepFog && (
                <Views>
                    <DeepFogView {...(isDeep && { readDedicatedViewDepth })} />
                    {/* The bank of smoke the valley sees along the line;
                        the Deep's own look stands inside it. */}
                    {map === "valley" && !isDeep && <DeepBankView />}
                </Views>
            )}
        </Landscape>
    );
}
