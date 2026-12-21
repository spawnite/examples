import { useThree } from "@react-three/fiber";
import { useLayoutEffect, useMemo, useState } from "react";
import {
    MathUtils,
    PerspectiveCamera,
    Plane,
    Raycaster,
    Vector2,
    Vector3,
} from "three";
import {
    CameraTarget,
    CameraTrait,
    easeMapCamera,
    MapCamera,
    type MapCameraBounds,
    type MapCameraStart,
    SettingKind,
    SettingRow,
    SettingsTab,
    useQueryFirst,
    useCharacter,
    useTrait,
    useViewWriter,
    readMap,
    requireHeightfieldMap,
    Views,
} from "@spawnite/engine";
import { useHud } from "../hud/hudStore";
import { lobbyZoom } from "../lobby/lobbyLayout";
import { useLobby } from "../lobby/lobbyStore";
import {
    boardwalkDeck,
    boardwalkLegs,
    calculateDockPoint,
    dockFoot,
    dockLength,
    mooring,
    plateau,
} from "../land/layout";
import {
    IslandFeature,
    islandLevels,
    isFeatureOpenAt,
    LevelView,
    topLevel,
} from "../land/levels";
import { useJuicery } from "./ChainViews";
import { isSocketPlanted, readTapSpot, TapKind } from "../controls/tap";
import { useCameraSettings } from "./cameraSettings";
import { LevelPullBack } from "./LevelPullBack";
import { readIslandOutline } from "../land/shores";

//  The island's camera: the map camera held at one angle,
//  panned by a drag and zoomed by a pinch or the wheel, kept over the
//  island, and moving after the player's islander as it walks out of the
//  screen's middle, while the movement keys walk it rather than pan. The
//  Settings panel's row holds the view until the islander reaches the
//  screen's edge instead, as League of Legends' camera lock is a toggle.
//
//  The tap games publish no numbers. Clash of Clans, Boom Beach, Hay Day
//  and Township show a flat diamond at one fixed angle in landscape; Cat
//  Snack Bar and Eatventure ship upright; only SimCity BuildIt turns. Hay
//  Day's help icons move the view to the boat or a tree on a tap.
//
//  This camera keeps one perspective, a 40° lens, 40° down,
//  facing north up the main path and never turning, rather than their
//  diamond, since the square plots and the sea's horizon are
//  built for it. MapCamera's pitch holds the angle at every zoom, where
//  the map camera on its own tilts toward top-down. It moves only to bring a tap's selection
//  into view, the boat card's tap among them, and to frame the island an
//  upgrade grew, as Township and Hay Day pull back at an expansion; it
//  never recentres otherwise, since the bounds keep the island in view.
//
//  A phone held upright cannot hold the orchards and the moored boat at
//  once, so it is shown the boat by its marker at the screen's edge, whose
//  tap brings the trade in.

/** Degrees the view looks down from the horizon, and the lens's height in
 *  degrees. */
const pitchDegrees = 40;
const fovDegrees = 40;
/** Metres from the eye to the ground point at the nearest: a press
 *  filling the screen. */
const minDistance = 30;

/** The camera at one island level: where the opening view looks, on the
 *  main path's plateau, and from how far; the farthest it zooms out; and
 *  how far its ground point may pan, in metres east and south. A drag
 *  grabs the ground at the view's height, so a point grabbed on the
 *  plateau stays under the finger until the bounds stop the view. */
interface LevelCamera {
    start: MapCameraStart;
    maxDistance: number;
    bounds: MapCameraBounds;
    /** The island's working places at their outer edges, x then z, which
     *  the opening view holds on a narrow screen, such as a phone held
     *  upright: its start centres on them across and draws back until
     *  each stands on screen. None on an island too wide for a phone to
     *  hold, as the full island is. */
    workPoints?: readonly (readonly [x: number, z: number])[];
}

/** Each level's camera, by the view its row in the level table names,
 *  sized to its island: the opening view holds the whole island with
 *  the sea round it, and the bounds keep some island in view. The full
 *  island's is the opening view of the orchards, the presses and the
 *  dock, and its bounds the plots' far edges and the dock's end. Each
 *  is framed by eye on the level's working
 *  places rather than worked out from its shore, since the shore's box
 *  takes in beach and rocks no view needs, and the views a level adds,
 *  such as the dock's and the boardwalk's, come from the table through
 *  `listFramedPoints`. */
export const levelCameras: Readonly<Record<LevelView, LevelCamera>> = {
    [LevelView.FruitStand]: {
        start: { x: -13.5, y: plateau, z: 2, distance: 46 },
        maxDistance: 56,
        //  The lime plot's west fence, the fruit stand and the arrival.
        workPoints: [
            [-24, -4],
            [-24, 4],
            [-2.9, 7.3],
            [-2.4, 2.4],
        ],
        bounds: { minX: -27, maxX: 0, minZ: -7, maxZ: 10 },
    },
    [LevelView.Press]: {
        start: { x: -11, y: plateau, z: 2, distance: 50 },
        maxDistance: 60,
        //  The lime plot's middle, the counter and the arrival: a phone
        //  held upright holds the new land and leaves the plot's far side
        //  to a pan, as levels 3 and 4 do.
        workPoints: [
            [-16, -4],
            [-16, 4],
            [-2.9, 7.3],
            [4, 2],
        ],
        bounds: { minX: -27, maxX: 6, minZ: -7, maxZ: 11 },
    },
    [LevelView.Dock]: {
        start: { x: -7, y: plateau, z: 9, distance: 62 },
        maxDistance: 72,
        //  The lime plot's near fence, the counter, the arrival and the
        //  dock's foot: a phone held upright holds the trade and leaves
        //  the plot's far side to a pan, as the full island's leaves its
        //  orchards.
        workPoints: [
            [-8, -4],
            [-8, 4],
            [-2.9, 7.3],
            [4, 19],
            [-1, 23.5],
        ],
        bounds: { minX: -27, maxX: 8, minZ: -7, maxZ: 36 },
    },
    [LevelView.WestSide]: {
        start: { x: -8, y: plateau, z: 5, distance: 68 },
        maxDistance: 78,
        //  The west plots' near fences, the tool rack, the arrival and the
        //  dock's foot, as level 3 holds them.
        workPoints: [
            [-8, -15],
            [-8, 15],
            [-2.9, 9.2],
            [4, 19],
            [-1, 23.5],
        ],
        bounds: { minX: -28, maxX: 8, minZ: -17, maxZ: 36 },
    },
    [LevelView.EastSide]: {
        start: { x: 0, y: plateau, z: 5, distance: 76 },
        maxDistance: 84,
        bounds: { minX: -29, maxX: 27, minZ: -18, maxZ: 36 },
    },
    [LevelView.FullIsland]: {
        start: { x: 1, y: plateau, z: 7, distance: 80 },
        maxDistance: 86,
        bounds: { minX: -32, maxX: 32, minZ: -30, maxZ: 38 },
    },
};

/** The camera at `level`, the full island's past the table, drawn back
 *  on a screen `aspect` wide for each unit high until its opening view
 *  holds its working places across. Its zoom-out limit is never nearer
 *  than a lower level's, so an upgrade never pulls a view in at a cut. */
export function readLevelCamera(level: number, aspect = 1): LevelCamera {
    const camera = fitLevelCamera(level, aspect);
    if (level <= 1) return camera;
    const below = readLevelCamera(level - 1, aspect).maxDistance;
    return below <= camera.maxDistance
        ? camera
        : { ...camera, maxDistance: below };
}

/** Metres the shadows reach past the camera's farthest zoom, and the
 *  screen shape whose farthest zoom they cover: a phone held upright,
 *  which zooms out the farthest on a small island. The scene's shadows
 *  are set once for every screen. */
const shadowReach = 4;
const portraitAspect = 390 / 844;

/** How far the scene's shadows reach at `level`: past the farthest the
 *  camera zooms out there on screens from a phone held upright, 360 by
 *  800, to a 16:9 desktop, so a smaller island spends the shadow map's
 *  texels on less ground. */
//  ponytail: a fixed portrait shape, so a narrower phone, such as 320 by
//  812 at level 1, zooms past the shadows' reach; reading the page's own
//  aspect would lift it, at the cost of shadows that change on a turn.
export function readShadowDistance(level: number) {
    return readLevelCamera(level, portraitAspect).maxDistance + shadowReach;
}

/** The camera framed for `level`'s view, the full island's past the
 *  table, before it is fitted to a screen. */
export function readLevelFraming(level: number): LevelCamera {
    return levelCameras[islandLevels[Math.min(level, topLevel) - 1].view];
}

/** The level's own camera, its opening view fitted to the screen. */
function fitLevelCamera(level: number, aspect: number): LevelCamera {
    const camera = readLevelFraming(level);
    const points = camera.workPoints;
    if (points === undefined) return camera;
    const start = fitView({
        start: camera.start,
        aspect,
        points,
        farthest: farthestFit,
    });
    if (start === camera.start) return camera;
    return {
        ...camera,
        start,
        maxDistance: Math.max(camera.maxDistance, start.distance + fitZoomOut),
    };
}

/** What `frameIsland` reads. */
export interface FrameIslandOptions {
    level: number;
    /** The screen's width for each unit of its height. */
    aspect: number;
    /** The farthest the mounted camera zooms out, where the page keeps a
     *  farther limit than the level's own. */
    maxDistance?: number;
}

/** The view an upgrade to `level` eases to: the level's opening view where
 *  it holds the whole island, as a wide screen's does, and otherwise the
 *  island centred on the screen and drawn back until it holds the island.
 *  At the zoom-out limit it takes the nearest ground point north or south
 *  of centre that holds the whole island, and the centred view where none
 *  does, which shows as much as the limit allows. */
export function frameIsland({
    level,
    aspect,
    maxDistance = 0,
}: FrameIslandOptions): MapCameraStart {
    const camera = readLevelCamera(level, aspect);
    const farthest = Math.max(maxDistance, camera.maxDistance);
    const points = listFramedPoints(level);
    const { bounds } = camera;
    const holds = (view: MapCameraStart) =>
        points.every((point) => isOnScreen({ start: view, aspect, point }));
    if (holds(camera.start)) return camera.start;
    let view = camera.start;
    for (
        let distance = camera.start.distance;
        distance < farthest;
        distance += fitStep
    ) {
        view = centreView({
            start: { ...view, distance },
            aspect,
            points,
            bounds,
        });
        if (holds(view)) return view;
    }
    const centred = centreView({
        start: { ...view, distance: farthest },
        aspect,
        points,
        bounds,
    });
    return (
        findHoldingView({ start: centred, aspect, points, bounds }) ?? centred
    );
}

/** Passes of the golden-section search `findHoldingView` makes over the
 *  pan bounds north to south: each keeps 62% of the range, so 40 pass
 *  narrow 100 m to under a millimetre. */
const holdSearchPasses = 40;
const goldenShare = (Math.sqrt(5) - 1) / 2;

/** The view at `start`'s distance, centred across, that holds every point
 *  inside the screen's edges, or none: `start` itself where it holds, and
 *  otherwise the ground point north or south that leaves the least off the
 *  screen. A view drawn south narrows the island across as it lifts it up
 *  the screen, so a screen that clips the sides when centred can hold the
 *  island off centre. The sides' spill only falls as the view moves south
 *  and the top's and bottom's falls then rises, so the larger of them has
 *  one least point, which the search finds. At the limit the margin
 *  `isOnScreen` keeps gives way to the whole island. */
function findHoldingView({ start, aspect, points, bounds }: CentreOptions) {
    const measureSpill = (view: MapCameraStart) => {
        const box = measureOnScreen({ start: view, aspect, points });
        return Math.max(-box.left, box.right, -box.bottom, box.top);
    };
    if (measureSpill(start) <= 1) return start;
    const viewAt = (z: number) =>
        centreAcross({ start: { ...start, z }, aspect, points, bounds });
    let [north, south] = [bounds.minZ, bounds.maxZ];
    for (let pass = 0; pass < holdSearchPasses; pass++) {
        const nearNorth = south - goldenShare * (south - north);
        const nearSouth = north + goldenShare * (south - north);
        if (measureSpill(viewAt(nearNorth)) <= measureSpill(viewAt(nearSouth)))
            south = nearSouth;
        else north = nearNorth;
    }
    const best = viewAt((north + south) / 2);
    return measureSpill(best) <= 1 ? best : null;
}

/** What an upgrade's view holds at `level`, x then z: the island's land,
 *  the dock out to its end and the boat's mooring once the island trades
 *  there, and the mangrove trail's boardwalk once the island holds it,
 *  which stand over the water the land leaves out. */
export function listFramedPoints(level: number) {
    const points: ScreenPoint[] = [
        ...readIslandOutline(
            requireHeightfieldMap(readMap("island"), "island"),
            level,
        ),
    ];
    if (isFeatureOpenAt(level, IslandFeature.Dock)) {
        const [x, , z] = calculateDockPoint({
            along: dockLength,
            across: 0,
            height: 0,
        });
        points.push([x, z, 0], [...mooring.centre, 0]);
    }
    if (isFeatureOpenAt(level, IslandFeature.Island))
        points.push(
            ...boardwalkLegs
                .flat()
                .map(([x, z]): ScreenPoint => [x, z, boardwalkDeck]),
        );
    return points;
}

/** What `centreView` reads: the view to move, the screen's shape, the
 *  points to centre, and the box its ground point keeps to. */
interface CentreOptions {
    start: MapCameraStart;
    aspect: number;
    points: readonly ScreenPoint[];
    bounds: MapCameraBounds;
}

/** Passes `centreView` makes: each moves the ground point by what the last
 *  left off centre, and the near shore's larger share of the screen leaves
 *  less each pass. */
const centringPasses = 4;

//  Written in place by each pass.
const middle = new Vector2();
const caster = new Raycaster();
const plateauPlane = new Plane(new Vector3(0, 1, 0));
const under = new Vector3();

/** `start` moved across the ground until the points' box on the screen
 *  stands centred, as the camera draws them: the near shore takes more of
 *  the screen than the far, so the ground's own middle stands off centre.
 *  The ground point stays inside `bounds`, as the map camera keeps it. */
export function centreView({ start, aspect, points, bounds }: CentreOptions) {
    let view = start;
    for (let pass = 0; pass < centringPasses; pass++) {
        const box = measureOnScreen({ start: view, aspect, points });
        const at = readGroundAt(view, aspect, {
            x: (box.left + box.right) / 2,
            y: (box.bottom + box.top) / 2,
        });
        if (!at) break;
        view = {
            ...view,
            x: MathUtils.clamp(at.x, bounds.minX, bounds.maxX),
            z: MathUtils.clamp(at.z, bounds.minZ, bounds.maxZ),
        };
    }
    return view;
}

/** `start` moved east or west until the points' box stands centred across
 *  the screen, its ground point's z kept. */
function centreAcross({ start, aspect, points, bounds }: CentreOptions) {
    let view = start;
    for (let pass = 0; pass < centringPasses; pass++) {
        const box = measureOnScreen({ start: view, aspect, points });
        const at = readGroundAt(view, aspect, {
            x: (box.left + box.right) / 2,
            y: 0,
        });
        if (!at) break;
        view = { ...view, x: MathUtils.clamp(at.x, bounds.minX, bounds.maxX) };
    }
    return view;
}

/** A point on the screen, in its -1 to 1 across and up. */
interface ScreenSpot {
    x: number;
    y: number;
}

/** The ground at the view's height under `spot` from `view`, or null where
 *  the spot looks past it. Written into scratch the next call reuses. */
function readGroundAt(view: MapCameraStart, aspect: number, spot: ScreenSpot) {
    placeLens(view, aspect);
    caster.setFromCamera(middle.set(spot.x, spot.y), lens);
    plateauPlane.constant = -(view.y ?? plateau);
    return caster.ray.intersectPlane(plateauPlane, under);
}

/** What `measureOnScreen` reads: `CentreOptions` with no bounds. */
type MeasureOptions = Omit<CentreOptions, "bounds">;

/** The box the points take on the screen from `start`, in the screen's -1
 *  to 1 across and up. */
export function measureOnScreen({ start, aspect, points }: MeasureOptions) {
    placeLens(start, aspect);
    const box = {
        left: Infinity,
        right: -Infinity,
        bottom: Infinity,
        top: -Infinity,
    };
    for (const [x, z, y = plateau] of points) {
        seen.set(x, y, z).project(lens);
        box.left = Math.min(box.left, seen.x);
        box.right = Math.max(box.right, seen.x);
        box.bottom = Math.min(box.bottom, seen.y);
        box.top = Math.max(box.top, seen.y);
    }
    return box;
}

/** What `fitView` reads: the view to keep where it holds the points, the
 *  screen's shape, the points on the plateau, x then z, and the farthest
 *  it draws back. */
interface FitOptions {
    start: MapCameraStart;
    aspect: number;
    points: readonly (readonly [x: number, z: number])[];
    farthest: number;
}

/** `start` where every point shows from it; otherwise aimed at the
 *  points' middle and drawn back until they all show, or as far as
 *  `farthest`. */
function fitView({ start, aspect, points, farthest }: FitOptions) {
    const holds = (view: MapCameraStart) =>
        points.every((point) => isOnScreen({ start: view, aspect, point }));
    if (holds(start)) return start;
    const xs = points.map(([x]) => x);
    const zs = points.map(([, z]) => z);
    const aim = {
        ...start,
        x: (Math.min(...xs) + Math.max(...xs)) / 2,
        z: (Math.min(...zs) + Math.max(...zs)) / 2,
    };
    let distance = start.distance;
    while (distance < farthest && !holds({ ...aim, distance }))
        distance += fitStep;
    return { ...aim, distance: Math.min(distance, farthest) };
}

/** The share of the screen from its middle out to its edge a working
 *  place may stand at, so a character beside it shows too; the farthest
 *  a narrow screen's opening view draws back, the step it draws back by,
 *  and how much farther the zoom may go from there. */
const screenShare = 0.9;
const farthestFit = 96;
const fitStep = 0.5;
const fitZoomOut = 6;

/** A point in metres, x then z, and its height, the plateau's where left
 *  out. */
type ScreenPoint = readonly [x: number, z: number, y?: number];

/** What `isOnScreen` reads: the opening view, the screen's shape, and the
 *  point. */
interface ScreenCheck {
    start: MapCameraStart;
    aspect: number;
    point: ScreenPoint;
}

//  Written in place by each check.
const lens = new PerspectiveCamera();
const seen = new Vector3();

/** Whether `point` stands within `screenShare` of the screen's middle
 *  from `start`, which looks north at the map camera's pitch: where a
 *  point lands on screen, as the camera draws it. */
export function isOnScreen({
    start,
    aspect,
    point: [x, z, y = plateau],
}: ScreenCheck) {
    placeLens(start, aspect);
    seen.set(x, y, z).project(lens);
    return Math.abs(seen.x) <= screenShare && Math.abs(seen.y) <= screenShare;
}

/** Stands the shared lens where the map camera stands for `start`. */
function placeLens(start: MapCameraStart, aspect: number) {
    aimIslandLens(lens, { start, aspect });
}

/** What `aimIslandLens` reads: the view and the screen's shape. */
export interface IslandLensOptions {
    start: MapCameraStart;
    aspect: number;
}

/** Stands `camera` where the map camera stands for `start`, looking north
 *  at its pitch through its lens, as a player's screen draws the island. */
export function aimIslandLens(
    camera: PerspectiveCamera,
    { start, aspect }: IslandLensOptions,
) {
    const pitch = (pitchDegrees * Math.PI) / 180;
    const y = start.y ?? plateau;
    camera.fov = fovDegrees;
    camera.aspect = aspect;
    camera.updateProjectionMatrix();
    camera.position.set(
        start.x,
        y + start.distance * Math.sin(pitch),
        start.z + start.distance * Math.cos(pitch),
    );
    camera.lookAt(start.x, y, start.z);
    camera.updateMatrixWorld();
}

/** The ground point a way to the boat brings the view to, its marker or
 *  the boat card: the trade's middle, between the dock's foot and the
 *  boat, which a phone held upright shows whole. */
const tradeTarget = new Vector3(
    (dockFoot[0] + mooring.centre[0]) / 2,
    plateau,
    (dockFoot[1] + mooring.centre[1]) / 2,
);
/** Where a selected thing may stand on the screen and keep its bubble in
 *  view, in the screen's -1 to 1: clear of the HUD's columns at the sides,
 *  and low enough for the bubble over it to clear the boat card at the
 *  top of a phone. */
const bubbleBox = { halfWidth: 0.45, bottom: -0.55, top: 0 };

/** Leave space for the price row above the soil and the hand below.
 *  The row spans about 220 CSS pixels on a phone. Its panel also avoids
 *  the HUD, including the menu at the lower right. */
export function fitsPlantBubble(
    seen: Pick<Vector3, "x" | "y">,
    { width, height }: Pick<DOMRect, "width" | "height">,
) {
    const x = ((seen.x + 1) * width) / 2;
    const y = ((1 - seen.y) * height) / 2;
    const halfRow = 136;
    return (
        x >= halfRow &&
        x <= width - halfRow &&
        y >= 164 &&
        y <= height - 70 &&
        (x + halfRow <= width - 120 || y <= height - 196)
    );
}

//  Written in place on a selection.
const spot = new Vector3();

/** The share of the screen from its middle the player's islander walks
 *  before the camera moves after it: the middle half, so a walk across a
 *  plot leaves the view still, as Godot's drag margins hold a follow. */
const followDeadZone = 0.5;
/** The same share with the Settings row's follow off: the view holds
 *  until the islander walks to the screen's edge, and the movement keys
 *  still walk it. */
const heldDeadZone = 0.95;

export function IslandCamera() {
    const islander = useCharacter();
    const isFollowing = useCameraSettings((state) => state.isFollowing);
    const setFollowing = useCameraSettings((state) => state.setFollowing);
    //  While the lobby shows, the same camera looks over its sea, so its
    //  rig lives on through the lobby and the island's camera takes over
    //  with no new rig.
    const lobby = useLobby((state) => (state.isOpen ? state.camera : null));
    //  The start latched from the island's level as the island first shows,
    //  once the room's record has come, since a new start cuts
    //  the view: an upgrade eases to its framing instead, through
    //  `LevelPullBack`, and its zoom and pan grow with the island.
    const level = useJuicery()?.level;
    const aspect = useThree((state) => state.size.width / state.size.height);
    //  Latched whole, not by its level, so a screen turned on its side or
    //  a window resized later keeps the player's view rather than cutting
    //  back to the opening one.
    const [opening, setOpening] = useState<MapCameraStart | null>(null);
    if (opening === null && !lobby && level !== undefined)
        setOpening(readLevelCamera(level, aspect).start);
    const camera = readLevelCamera(level ?? 1, aspect);
    const start = opening ?? camera.start;
    //  The farthest zoom this page has given, kept as the screen changes
    //  shape, so a phone turned on its side never cuts the view inward:
    //  the map camera clamps the eye to a nearer stop at once.
    const [farthest, setFarthest] = useState(0);
    if (camera.maxDistance > farthest) setFarthest(camera.maxDistance);
    const framing = useMemo(
        () =>
            level === undefined
                ? undefined
                : frameIsland({ level, aspect, maxDistance: farthest }),
        [level, aspect, farthest],
    );
    return (
        <Views>
            <MapCamera
                pitch={lobby ? lobby.pitchDegrees : pitchDegrees}
                yawRadians={0}
                fov={lobby ? lobby.fovDegrees : fovDegrees}
                start={
                    lobby
                        ? {
                              x: lobby.start.x,
                              z: lobby.start.z,
                              distance: lobby.distance * lobbyZoom.nearest,
                          }
                        : start
                }
                minDistance={
                    lobby ? lobby.distance * lobbyZoom.nearest : minDistance
                }
                maxDistance={
                    lobby
                        ? lobby.distance * lobbyZoom.farthest
                        : Math.max(farthest, camera.maxDistance)
                }
                bounds={lobby?.bounds ?? camera.bounds}
                follow={!lobby && islander ? CameraTarget.ViewTarget : null}
                deadZone={isFollowing ? followDeadZone : heldDeadZone}
            />
            {islander && (
                <SettingRow
                    kind={SettingKind.Toggle}
                    tab={SettingsTab.Controls}
                    label="Camera follows your islander"
                    description="Off: the view holds still until your islander reaches the edge of the screen."
                    value={isFollowing}
                    defaultValue
                    onChange={setFollowing}
                />
            )}
            <SelectionView />
            <LevelPullBack level={lobby ? undefined : level} view={framing} />
        </Views>
    );
}

/** Brings a tap's selection into view, a move of the game's that the
 *  player's input wins over, as `easeMapCamera` sends it. */
function SelectionView() {
    const size = useThree((state) => state.size);
    const rig = useQueryFirst(CameraTrait);
    const orbit = useTrait(rig, CameraTrait)?.orbit;
    const writer = useViewWriter();
    //  A tap's selection outside the screen's middle brings it in, so
    //  its bubble shows: Hay Day's help icons move the view the same way.
    const selection = useHud((state) => state.selection);
    const isTradeView = useHud((state) => state.isTradeView);
    useLayoutEffect(() => {
        if (!orbit || !selection) return;
        //  A way to the boat, its marker or the boat card, brings the
        //  trade's middle in wherever the boat stands; a tap on the boat
        //  itself moves as any tap does.
        if (isTradeView) {
            void easeMapCamera(writer, { x: tradeTarget.x, z: tradeTarget.z });
            return;
        }
        const [x, y, z] = readTapSpot(selection);
        const seen = spot.set(x, y, z).project(orbit.camera);
        if (
            selection.kind === TapKind.Socket &&
            !isSocketPlanted(writer.world, selection.index)
        ) {
            if (fitsPlantBubble(seen, size)) return;
            // Keep the hand on the plot until its price stops moving.
            let current = true;
            useHud.setState({ isFramingPlant: true });
            void easeMapCamera(writer, { x, z }).then(() => {
                if (current) useHud.setState({ isFramingPlant: false });
            });
            return () => {
                current = false;
                useHud.setState({ isFramingPlant: false });
            };
        }
        if (
            Math.abs(seen.x) <= bubbleBox.halfWidth &&
            seen.y >= bubbleBox.bottom &&
            seen.y <= bubbleBox.top
        )
            return;
        void easeMapCamera(writer, { x, z });
        return undefined;
    }, [orbit, writer, selection, isTradeView, size]);
    return null;
}
