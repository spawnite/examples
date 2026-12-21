// @vitest-environment node
import { beforeAll, expect, it } from "vitest";
import {
    createGroundSurface,
    loadMap,
    readMap,
    requireHeightfieldMap,
} from "@spawnite/engine";
//  Registers the island's maps.
import "../../src/game";
import {
    boardwalkDeck,
    boardwalkLegs,
    dockFoot,
    dockHeading,
    dockLength,
    mooring,
    plateau,
} from "../../src/land/layout";
import {
    findOpeningLevel,
    IslandFeature,
    islandLevels,
    isFeatureOpenAt,
    LevelView,
    topLevel,
} from "../../src/land/levels";
import { readArrival, readLevelTerrain } from "../../src/land/shores";
import {
    fitsPlantBubble,
    frameIsland,
    isOnScreen,
    listFramedPoints,
    measureOnScreen,
    readLevelCamera,
    readLevelFraming,
    readShadowDistance,
} from "../../src/views/IslandCamera";

it.each([
    { width: 390, height: 844, x: 173, y: 386 },
    { width: 1440, height: 900, x: 808, y: 385 },
])("holds the view for the opening soil and price at $width px", (screen) => {
    const { width, height, x, y } = screen;
    expect(
        fitsPlantBubble(
            { x: (2 * x) / width - 1, y: 1 - (2 * y) / height },
            screen,
        ),
    ).toBe(true);
    for (const edge of [
        { x: -0.96, y: 0 },
        { x: 0.96, y: 0 },
        { x: 0, y: 0.95 },
        { x: 0, y: -0.96 },
    ]) {
        expect(fitsPlantBubble(edge, screen)).toBe(false);
    }
});

//  Each level's opening view holds its working places on a phone held
//  upright, each where it stands on the island, and on a wide screen
//  keeps the start its table names.

/** Phones held upright: 390 by 844 pixels, and a narrower 360 by 800. */
const portraits = [390 / 844, 360 / 800];
/** The full island's opening distance, which no smaller island's passes
 *  on a phone, so a smaller island never reads smaller than the full. */
const fullStart = readLevelFraming(topLevel).start.distance;
const levels = islandLevels.map((_row, index) => index + 1);

it.each(levels.filter((level) => readLevelFraming(level).workPoints))(
    "holds level %i's working places on a phone held upright",
    (level) => {
        for (const aspect of portraits) {
            const fitted = readLevelCamera(level, aspect);
            for (const point of readLevelFraming(level).workPoints!)
                expect(
                    isOnScreen({ start: fitted.start, aspect, point }),
                    `${point.join(", ")} at ${aspect.toFixed(3)}`,
                ).toBe(true);
            expect(fitted.start.distance).toBeLessThanOrEqual(fullStart);
            expect(fitted.maxDistance).toBeGreaterThanOrEqual(
                fitted.start.distance,
            );
        }
    },
);

it("keeps each level's start on a wide screen", () => {
    for (const level of levels)
        expect(readLevelCamera(level, 16 / 9)).toBe(readLevelFraming(level));
});

/** A desktop, an older 4:3 screen, windows 1100 and 1057 by 1000, and
 *  the two phones held upright. */
const wides = [16 / 9, 4 / 3, 1100 / 1000, 1057 / 1000];
const screens = [...wides, ...portraits];

beforeAll(() => loadMap("island"));

it("names each view at one level of the level table", () => {
    expect(islandLevels.map(({ view }) => view).sort()).toEqual(
        Object.values(LevelView).sort(),
    );
});

/** Each level's ground, as its terrain stands. */
function readLevelGround(level: number) {
    const map = requireHeightfieldMap(readMap("island"), "island");
    return createGroundSurface(map, readLevelTerrain(map, level));
}

//  Each row is framed by eye for its level: its working places and its
//  opening view's ground point stand on that level's land, which the
//  level table's places draw, so a level moved in the table fails here
//  until its camera is framed again.
it.each(levels)("frames level %i's camera on its own island", (level) => {
    const ground = readLevelGround(level);
    const { start, workPoints = [] } = readLevelFraming(level);
    for (const [x, z] of [[start.x, start.z] as const, ...workPoints])
        expect(ground.readHeightAt({ x, z }), `${x}, ${z}`).toBeGreaterThan(0);
});

/** The places a level's opening view holds, read from what the level
 *  opens rather than from the camera's own list: where a player arrives,
 *  and the dock's foot once the dock opens. */
function listRequiredPlaces(level: number): [x: number, z: number][] {
    const places = [readArrival(level)];
    if (isFeatureOpenAt(level, IslandFeature.Dock)) places.push([...dockFoot]);
    return places;
}

it.each(levels.flatMap((level) => screens.map((aspect) => [level, aspect])))(
    "opens level %i's view on what the level opens, on a screen %f wide",
    (level, aspect) => {
        const { start } = readLevelCamera(level, aspect);
        for (const [x, z] of listRequiredPlaces(level))
            expect(
                isOnScreen({ start, aspect, point: [x, z, plateau] }),
                `${x}, ${z}`,
            ).toBe(true);
    },
);

it.each(levels)(
    "reaches level %i's shadows past its farthest zoom from a 360 by 800 phone to 16:9",
    (level) => {
        for (const aspect of screens)
            expect(readShadowDistance(level)).toBeGreaterThan(
                readLevelCamera(level, aspect).maxDistance,
            );
    },
);

it("never draws the shadows in with a level, and a fresh island's reach less ground", () => {
    const reaches = levels.map(readShadowDistance);
    reaches
        .slice(1)
        .forEach((reach, index) =>
            expect(reach).toBeGreaterThanOrEqual(reaches[index]),
        );
    expect(reaches[0]).toBeLessThan(reaches[topLevel - 1]);
});

it.each(screens)(
    "never draws the zoom-out limit in with a level on a screen %f wide",
    (aspect) => {
        const limits = levels.map(
            (level) => readLevelCamera(level, aspect).maxDistance,
        );
        limits
            .slice(1)
            .forEach((limit, index) =>
                expect(limit).toBeGreaterThanOrEqual(limits[index]),
            );
    },
);

//  After an upgrade the view holds the whole island, or, where the zoom
//  stops it short, stands at the limit with the island centred across the
//  screen as the camera draws it, its ground point inside the bounds.
it.each(levels.flatMap((level) => screens.map((aspect) => [level, aspect])))(
    "frames level %i's island on a screen %f wide",
    (level, aspect) => {
        const camera = readLevelCamera(level, aspect);
        const view = frameIsland({ level, aspect });
        const points = listFramedPoints(level);
        const { bounds } = camera;
        expect(view.x).toBeGreaterThanOrEqual(bounds.minX);
        expect(view.x).toBeLessThanOrEqual(bounds.maxX);
        expect(view.z).toBeGreaterThanOrEqual(bounds.minZ);
        expect(view.z).toBeLessThanOrEqual(bounds.maxZ);
        expect(view.distance).toBeLessThanOrEqual(camera.maxDistance);
        if (points.every((point) => isOnScreen({ start: view, aspect, point })))
            return;
        expect(view.distance).toBeCloseTo(camera.maxDistance, 6);
        const box = measureOnScreen({ start: view, aspect, points });
        const onEdgeX = view.x === bounds.minX || view.x === bounds.maxX;
        if (!onEdgeX) expect(box.left + box.right).toBeCloseTo(0, 2);
    },
);

it("frames level 6 within the farther limit a page kept, as a phone turned on its side keeps it", () => {
    const aspect = 1100 / 1000;
    const view = frameIsland({ level: 6, aspect, maxDistance: 102 });
    expect(view.distance).toBeLessThanOrEqual(102);
    for (const point of listFramedPoints(6))
        expect(isOnScreen({ start: view, aspect, point })).toBe(true);
});

/** Every height point of the level's land above the sea, and what stands
 *  over the water once it opens, the dock's end, the mooring and the
 *  boardwalk, read from the map and the layout apart from the camera's
 *  own list. */
function listIslandVertices(level: number) {
    const map = requireHeightfieldMap(readMap("island"), "island");
    const { size, cell, height } = readLevelTerrain(map, level);
    const vertices: [x: number, z: number, y: number][] = [];
    height?.forEach((row, rowIndex) =>
        row.split(" ").forEach((value, column) => {
            if (Number(value) > 0)
                vertices.push([
                    column * cell - size / 2,
                    rowIndex * cell - size / 2,
                    Number(value),
                ]);
        }),
    );
    if (level >= findOpeningLevel(IslandFeature.Dock))
        vertices.push(
            [
                dockFoot[0] + dockHeading[0] * dockLength,
                dockFoot[1] + dockHeading[1] * dockLength,
                0,
            ],
            [...mooring.centre, 0],
        );
    if (level >= findOpeningLevel(IslandFeature.Island))
        for (const [x, z] of boardwalkLegs.flat())
            vertices.push([x, z, boardwalkDeck]);
    return vertices;
}

//  On a wide screen every level's whole island fits, so the frame holds
//  all of it, the hill's top included, inside the screen's edges.
it.each(levels.flatMap((level) => wides.map((aspect) => [level, aspect])))(
    "shows every part of level %i's island on a screen %f wide",
    (level, aspect) => {
        const box = measureOnScreen({
            start: frameIsland({ level, aspect }),
            aspect,
            points: listIslandVertices(level),
        });
        expect(box.left).toBeGreaterThanOrEqual(-1);
        expect(box.right).toBeLessThanOrEqual(1);
        expect(box.bottom).toBeGreaterThanOrEqual(-1);
        expect(box.top).toBeLessThanOrEqual(1);
    },
);
