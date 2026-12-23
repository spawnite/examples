// @vitest-environment jsdom
import { render } from "@testing-library/react";
import {
    loadMap,
    Views,
    WorldProvider,
    type MapMarkerProps,
} from "@spawnite/engine";
import { expect, vi } from "vitest";
import { FarmMapMarks } from "../../src/farm/FarmMinimap";
import { MapFields } from "../../src/farm/worldMap/hud/MapFields";
import { FarmMap, mapFiles } from "../../src/farm/maps";
import { plotColumns, plotRows } from "../../src/farm/plot";
import { it, loadFarmWorld } from "./farmyard";

//  The map's own art: each building a roof seen from above in its own
//  metres, by what it is, each landmark a named mark, and each field its
//  soil.

//  The map view lays its markers on a measured view, which jsdom lays
//  out at no size, so a named image stands in for each.
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    MapMarker: ({
        name,
        x,
        z,
        clampToEdge,
        cluster,
    }: Pick<
        MapMarkerProps,
        "name" | "x" | "z" | "clampToEdge" | "cluster"
    >) => (
        <svg
            role="img"
            aria-label={name}
            data-at={`${x},${z}`}
            data-edge={clampToEdge ? "" : undefined}
            data-cluster={cluster}
        />
    ),
}));

interface Marks {
    roofs: () => (string | null)[];
    roofAt: (look: string, x: number, z: number) => boolean;
    count: (name: string) => number;
    places: (name: string) => (string | null)[];
    held: () => (string | null)[];
    gathered: (cluster: string) => number;
}

async function withMarks(map: FarmMap, check: (marks: Marks) => void) {
    //  The world map draws an area's marks once its file has loaded.
    await loadMap(mapFiles[map]);
    const { world } = loadFarmWorld(null);
    const view = render(
        <WorldProvider world={world}>
            <Views>
                <svg>
                    <FarmMapMarks map={map} />
                </svg>
            </Views>
        </WorldProvider>,
    );
    const roofs = () =>
        [...document.querySelectorAll("[data-map-roof]")].map((roof) =>
            roof.getAttribute("data-map-roof"),
        );
    const count = (name: string) =>
        document.querySelectorAll(`[aria-label="${name}"]`).length;
    const places = (name: string) =>
        [...document.querySelectorAll(`[aria-label="${name}"]`)].map((mark) =>
            mark.getAttribute("data-at"),
        );
    const held = () =>
        [...document.querySelectorAll("[data-edge]")].map((mark) =>
            mark.getAttribute("data-at"),
        );
    const gathered = (cluster: string) =>
        document.querySelectorAll(`[data-cluster="${cluster}"]`).length;
    const roofAt = (look: string, x: number, z: number) =>
        [...document.querySelectorAll(`[data-map-roof="${look}"]`)].some(
            (roof) =>
                roof.querySelector(`g[transform^="translate(${x} ${z})"]`) !==
                null,
        );
    check({ roofs, count, places, held, gathered, roofAt });
    view.unmount();
    world.destroy();
}

it("draws each building as its roof, by what it is, and each landmark a player steers by as a named mark", async () => {
    await withMarks(FarmMap.Village, (village) => {
        expect(
            village.roofs().sort((a, b) => String(a).localeCompare(String(b))),
        ).toEqual([
            //  The map file's barn and inn, then the four village houses
            //  and the player's own, which stand boarded until repaired.
            "barn",
            "roof-tiles",
            "slate",
            "slate",
            "thatch",
            "thatch",
            "thatch",
        ]);
        //  The player's own house, thatched, on its lot south of the inn.
        expect(village.roofAt("thatch", 16.6, 7.2)).toBe(true);
        expect(village.count("Inn")).toBe(1);
        expect(village.count("Well")).toBe(1);
        expect(village.count("Notice board")).toBe(1);
        //  Each bridge's mark stands over its middle, between its ends.
        expect(village.places("Bridge")).toEqual(["0,-17", "-8,-10", "-15,11"]);
        expect(village.count("Signpost")).toBe(3);
    });
    await withMarks(FarmMap.Farm, (farm) => {
        //  The farmhouse and Hazel's cottage.
        expect(farm.roofs()).toEqual(["thatch", "thatch"]);
        expect(farm.count("Market stall")).toBe(1);
        expect(farm.held()).toHaveLength(1);
    });
    await withMarks(FarmMap.Mine, (mine) => {
        expect(mine.count("Mine entrance")).toBe(3);
        expect(mine.count("Bridge")).toBe(1);
    });
    await withMarks(FarmMap.Harbour, (harbour) => {
        //  The dock on the pier, clear of the berthed ship at its head.
        expect(harbour.places("Dock")).toEqual(["19.2,23"]);
        expect(harbour.count("Market stall")).toBe(8);
        //  Only the stall that buys holds the rim; the rest gather.
        expect(harbour.held()).toEqual(["-2,-3.5"]);
        expect(harbour.gathered("market-stall")).toBe(7);
        expect(harbour.count("Inn")).toBe(1);
        //  The town's six houses, then the hill's three.
        expect(
            harbour.roofs().sort((a, b) => String(a).localeCompare(String(b))),
        ).toEqual(
            [
                ...["roof-tiles", "roof-tiles", "roof-tiles", "roof-tiles"],
                ...["slate", "slate"],
                ...["roof-tiles", "slate", "thatch"],
            ].sort((a, b) => a.localeCompare(b)),
        );
    });
});

it("draws a field as its soil, tilled with furrows once worked, and nothing for a patch still wild", () => {
    render(
        <svg>
            <MapFields
                plots={[
                    { at: "2,3", state: "wild" },
                    { at: "10,0", state: "fallow" },
                    { at: "-5,4", state: "growing" },
                ]}
            />
        </svg>,
    );
    const fields = [...document.querySelectorAll("[data-map-field]")];
    expect(fields.map((field) => field.getAttribute("data-map-field"))).toEqual(
        ["fallow", "tilled"],
    );
    const soil = fields[1].querySelector("rect") as SVGRectElement;
    //  The plot's cells, a metre each, about its middle.
    expect(Number(soil.getAttribute("width"))).toBe(plotColumns);
    expect(Number(soil.getAttribute("height"))).toBe(plotRows);
    expect(fields[1].getAttribute("transform")).toBe("translate(-5 4)");
    expect(fields[1].querySelectorAll("line")).toHaveLength(plotRows - 1);
    expect(fields[0].querySelectorAll("line")).toHaveLength(0);
});
