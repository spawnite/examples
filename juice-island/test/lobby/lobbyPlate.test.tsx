import { create } from "@react-three/test-renderer";
import type { ReactNode } from "react";
import { MathUtils, PerspectiveCamera, Vector3 } from "three";
import { afterEach, expect, it, vi } from "vitest";
import { requireWorldId } from "@spawnite/engine";
import islandMap from "../../src/maps/island.json";
import { freshIslandPreview } from "../../src/lobby/islandPreview";
import { LobbyRow, type LobbyIsland } from "../../src/lobby/lobbyIslands";
import {
    frameLobby,
    layOutLobby,
    lobbyZoom,
    readHalfSpan,
    type LobbyLayout,
    type LobbySpot,
} from "../../src/lobby/lobbyLayout";
import { useLobby } from "../../src/lobby/lobbyStore";
import { readPlatePlace, readPlateShift } from "../../src/lobby/LobbyPlate";
import { LobbyView } from "../../src/lobby/LobbyView";
import {
    miniatureScale,
    readIslandMiddle,
} from "../../src/lobby/miniatureGround";
import type {
    MiniaturesProps,
    MiniatureSpot,
} from "../../src/lobby/Miniatures";
import type { LobbyIslandsRead } from "../../src/lobby/useLobbyIslands";
import { fullIslandLevel, readIslandOutline } from "../../src/land/shores";

//  Each island's plate stands over the land its miniature draws, which a
//  low level's small island fills a part of its slot with, so the name
//  and Tap to sail read as that island's and not as open sea's.

/** A plate or a banner the view mounted, by where it stands. */
interface Pinned {
    position: [x: number, y: number, z: number];
    className?: string;
}

let pinned: Pinned[] = [];
let miniatures: readonly MiniatureSpot[] = [];
let clickGround: MiniaturesProps["onGroundClick"] = () => undefined;
const tapIsland = vi.hoisted(() => vi.fn());
let level = 1;
const names = ["home", "cove", "reef"];

vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    useWorldDirectory: () => ({}),
    useLoadingHold: () => undefined,
    useInspect: () => undefined,
    Views: ({ children }: { children: ReactNode }) => children,
    WaterContactFoam: ({ children }: { children: ReactNode }) => children,
    Panel: () => null,
}));
vi.mock("@react-three/drei", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@react-three/drei")>()),
    Html: (props: Pinned) => {
        pinned.push(props);
        return null;
    },
}));
vi.mock("../../src/lobby/Miniatures", async (importOriginal) => ({
    ...(await importOriginal<object>()),
    Miniatures: ({ spots, onGroundClick }: MiniaturesProps) => {
        miniatures = spots;
        clickGround = onGroundClick;
        return null;
    },
}));
vi.mock("../../src/lobby/LobbySailboat", () => ({ LobbySailboat: () => null }));
vi.mock("../../src/lobby/Islets", () => ({ Islets: () => null }));
vi.mock("../../src/lobby/SailRoute", async (importOriginal) => ({
    ...(await importOriginal<object>()),
    SailRoute: () => null,
}));
vi.mock("../../src/lobby/RopeBanner", () => ({ RopeBanner: () => null }));
vi.mock("../../src/lobby/useSail", () => ({
    useTapIsland: () => tapIsland,
}));
vi.mock("../../src/lobby/useLobbyIslands", () => ({
    useLobbyIslands: (): LobbyIslandsRead => ({
        islands: readIslands(),
        readPreview: () => ({ ...freshIslandPreview, level }),
        fetched: [],
    }),
}));

/** The player's islands, one for each of `names`. */
function readIslands() {
    return {
        rows: [
            {
                row: LobbyRow.Mine,
                islands: names.map((name): LobbyIsland => ({
                    worldId: requireWorldId(name.replaceAll(/\W/g, "-")),
                    name,
                    ownerPlayerId: null,
                    ownerName: null,
                    playerCount: 1,
                    friendOn: null,
                    isHere: false,
                })),
            },
        ],
        isCreationAllowed: false,
    };
}

/** The lobby's plates as the player meets them, first island first. */
async function mountPlates(isUpright: boolean) {
    pinned = [];
    const renderer = await create(
        <LobbyView />,
        isUpright ? { width: 393, height: 852 } : { width: 1324, height: 1130 },
    );
    //  The last draw's. A plate floats over its island, and a banner lies
    //  near the sea's height.
    const plates = pinned.filter(({ position: [, y] }) => y > 2);
    await renderer.unmount();
    return plates.slice(-names.length);
}

afterEach(() => {
    tapIsland.mockReset();
    useLobby.setState(useLobby.getInitialState());
});

/** How far up the lobby's screen a point of the island draws, in the
 *  island's metres, through a camera looking down at the lobby's pitch. */
function readScreenRise(height: number, z: number, pitchDegrees: number) {
    const pitch = MathUtils.degToRad(pitchDegrees);
    return height * Math.cos(pitch) - z * Math.sin(pitch);
}

it.each(
    Array.from({ length: fullIslandLevel }, (_, index) => index + 1).flatMap(
        (islandLevel) => [
            { islandLevel, isUpright: true },
            { islandLevel, isUpright: false },
        ],
    ),
)(
    "stands every plate at its own level $islandLevel island, upright $isUpright",
    async ({ islandLevel, isUpright }) => {
        level = islandLevel;
        const plates = await mountPlates(isUpright);
        const pitchDegrees = useLobby.getState().camera!.pitchDegrees;
        const outline = readIslandOutline(islandMap, islandLevel);
        const xs = outline.map(([x]) => x);
        const [west, east] = [Math.min(...xs), Math.max(...xs)];
        const farShore = Math.min(...outline.map(([, z]) => z));

        const spots = layOutLobby(readIslands(), isUpright).spots.filter(
            ({ worldId }) => worldId !== null,
        );
        expect(plates).toHaveLength(spots.length);
        expect(miniatures).toHaveLength(spots.length);
        miniatures.forEach((drawn, index) => {
            const [x, y, z] = plates[index].position;
            const across = (x - drawn.x) / drawn.scale;
            const height = y / drawn.scale;
            const fore = (z - drawn.z) / drawn.scale;
            //  Over the middle half of the land's width.
            const quarter = (east - west) / 4;
            expect(across).toBeGreaterThan(west + quarter);
            expect(across).toBeLessThan(east - quarter);
            //  Over the land's far half: never over the sea past its
            //  palms' crowns, about 10 m up, nor over its near half.
            const rise = readScreenRise(height, fore, pitchDegrees);
            const nearShore = Math.max(...outline.map(([, z]) => z));
            expect(rise).toBeLessThan(
                readScreenRise(0, farShore, pitchDegrees) + 10,
            );
            expect(rise).toBeGreaterThan(
                readScreenRise(0, (farShore + nearShore) / 2, pitchDegrees),
            );
            //  The land stands in the middle of its slot, so the slot's
            //  side of the screen never crops a small island.
            const slot = spots[index];
            const offMiddle =
                drawn.x + ((west + east) / 2) * drawn.scale - slot.x;
            expect(Math.abs(offMiddle)).toBeLessThan(readHalfSpan(slot) / 10);
        });
    },
);

//  drei's Html sits inside the canvas's own element, so a press on a plate
//  reaches the scene too, at a point read from the plate's corner: the
//  island at the screen's top left took the pick of every plate.
it("leaves a press on a plate to the plate, and picks an island on a press of the sea, by finger or mouse", async () => {
    await mountPlates(true);
    const clickOn = (target: Element) =>
        clickGround(
            {
                delta: 0,
                stopPropagation: () => undefined,
                nativeEvent: { target },
                // The handler reads these fields alone of a scene's event.
            } as unknown as Parameters<typeof clickGround>[0],
            1,
        );

    const plate = document.createElement("button");
    const lettering = plate.appendChild(document.createElement("span"));
    clickOn(plate);
    clickOn(lettering);
    expect(tapIsland).not.toHaveBeenCalled();

    //  A finger's click names the canvas, and a mouse's the element round
    //  it, which the map camera captures the mouse on.
    for (const target of ["canvas", "div"]) {
        clickOn(document.createElement(target));
        expect(tapIsland).toHaveBeenLastCalledWith(
            expect.objectContaining({ name: names[1] }),
        );
    }
    expect(tapIsland).toHaveBeenCalledTimes(2);
});

//  A one-slot island's plate on the narrowest phone, in pixels read with
//  `spawnite play ui` at 360 by 780: a name of three lines, what Tap to
//  sail and who is on it each add, an em of its lettering, and from the
//  banner's middle down to the foot of its words.
const phone = { width: 360, height: 780 };
const nameHeight = 68;
const sailHeight = 24;
const statusHeight = 10;
const emPixels = 9.2;
const bannerWordsFoot = 13;

/** Pixels down that phone of a point over `spot`'s middle, from the lobby's
 *  own camera at its nearest zoom, panned to the spot. */
function standPhone(layout: LobbyLayout, spot: LobbySpot) {
    const aspect = phone.width / phone.height;
    const stand = frameLobby(layout, aspect);
    const pitch = MathUtils.degToRad(stand.pitchDegrees);
    const distance = stand.distance * lobbyZoom.nearest;
    const camera = new PerspectiveCamera(stand.fovDegrees, aspect, 1, 5000);
    camera.position.set(
        spot.x,
        distance * Math.sin(pitch),
        spot.z + distance * Math.cos(pitch),
    );
    camera.lookAt(spot.x, 0, spot.z);
    camera.updateMatrixWorld();
    return (height: number, z: number) =>
        ((1 - new Vector3(spot.x, height, z).project(camera).y) / 2) *
        phone.height;
}

it.each(
    Array.from(
        { length: fullIslandLevel - 1 },
        (_, index) => index + 1,
    ).flatMap((islandLevel) =>
        [false, true].flatMap((isPicked) =>
            [false, true].map((hasStatus) => ({
                islandLevel,
                isPicked,
                hasStatus,
            })),
        ),
    ),
)(
    "stands a one-slot level $islandLevel island's plate between its banner's words and its land's front on a phone, picked $isPicked, someone on it $hasStatus",
    ({ islandLevel, isPicked, hasStatus }) => {
        const layout = layOutLobby(readIslands(), true);
        const small = layout.spots.find(
            ({ scale }) => scale === miniatureScale,
        )!;
        const banner = layout.banners[0];
        const readPixelsDown = standPhone(layout, small);

        const [, middleZ] = readIslandMiddle(islandLevel);
        const originZ = small.z - middleZ * small.scale;
        const place = readPlatePlace(islandLevel);
        expect(place.isOnFoot).toBe(true);
        const foot =
            readPixelsDown(
                place.height * small.scale,
                originZ + place.z * small.scale,
            ) +
            emPixels *
                readPlateShift({
                    level: islandLevel,
                    isSmall: true,
                    isPicked,
                    hasStatus,
                });
        const top =
            foot -
            nameHeight -
            (isPicked ? sailHeight : 0) -
            (hasStatus ? statusHeight : 0);
        expect(top).toBeGreaterThan(
            readPixelsDown(1.5, banner.z) + bannerWordsFoot,
        );
        const nearShore = Math.max(
            ...readIslandOutline(islandMap, islandLevel).map(([, z]) => z),
        );
        //  At least its front beach and the pick's ring, about 10 px.
        expect(foot).toBeLessThan(
            readPixelsDown(0, originZ + nearShore * small.scale) - 10,
        );
    },
);

it.each(
    [2, 3].flatMap((abreast) =>
        [false, true].flatMap((isPicked) =>
            [false, true].map((hasStatus) => ({
                abreast,
                isPicked,
                hasStatus,
            })),
        ),
    ),
)(
    "keeps a full island's plate off its banner's words with $abreast abreast on a phone, picked $isPicked, someone on it $hasStatus",
    ({ abreast, isPicked, hasStatus }) => {
        const [{ islands }] = readIslands().rows;
        const layout = layOutLobby(
            {
                rows: [
                    {
                        row: LobbyRow.Friends,
                        islands: islands.slice(0, abreast),
                    },
                ],
                isCreationAllowed: false,
            },
            true,
        );
        const [spot] = layout.spots;
        const readPixelsDown = standPhone(layout, spot);
        const place = readPlatePlace(fullIslandLevel);
        const height =
            nameHeight +
            (isPicked ? sailHeight : 0) +
            (hasStatus ? statusHeight : 0);
        const top =
            readPixelsDown(
                place.height * spot.scale,
                spot.z + place.z * spot.scale,
            ) +
            emPixels *
                readPlateShift({
                    level: fullIslandLevel,
                    isSmall: true,
                    isPicked,
                    hasStatus,
                }) -
            height / 2;
        expect(top).toBeGreaterThan(
            readPixelsDown(1.5, layout.banners[0].z) + bannerWordsFoot,
        );
    },
);

it("keeps the full island's plate where its banner leaves it room, by its middle", () => {
    expect(readPlatePlace(fullIslandLevel)).toEqual({
        height: 16,
        z: -34,
        isOnFoot: false,
    });
});

//  drei lays an Html's own box where its point draws, over the land, though
//  the plate inside it moves up off it.
it("lets a press beside a plate or on a banner through to the sea", async () => {
    await mountPlates(true);

    expect(pinned.length).toBeGreaterThan(names.length);
    for (const { className } of pinned)
        expect(className?.split(" ")).toContain("pointer-events-none");
});
