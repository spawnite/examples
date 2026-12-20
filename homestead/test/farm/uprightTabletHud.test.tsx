// @vitest-environment jsdom
import { act, render, within } from "@testing-library/react";
import { afterAll, expect, onTestFinished, vi } from "vitest";
import { Views, WorldProvider, type PanelProps } from "@spawnite/engine";
import { InventoryStore } from "@spawnite/engine/inventory";
import { FarmButtons } from "../../src/farm/FarmHud";
import { FarmMinimap } from "../../src/farm/FarmMinimap";
import { it, openFarm } from "./farmyard";

//  The HUD layer lives in the canvas; here a panel draws in place.
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    Panel: ({ children }: Pick<PanelProps, "children">) => (
        <section>{children}</section>
    ),
}));

//  jsdom has no ResizeObserver.
vi.stubGlobal(
    "ResizeObserver",
    class {
        observe = vi.fn();
        disconnect = vi.fn();
    },
);
afterAll(() => vi.unstubAllGlobals());

//  The farm mounted in jsdom takes up to ten seconds on a cold worker.
const timeout = 30_000;

/** Whether a `matchMedia` query holds on a screen `width` by `height` px,
 *  for the width and aspect-ratio features the farm's queries use, joined
 *  by `,` and `and`: jsdom answers none. Any other feature, such as the
 *  engine's pointer query, reads as a mouse's: false. */
function isQueryMet(query: string, width: number, height: number) {
    return query.split(",").some((part) =>
        part.split(" and ").every((feature) => {
            const [name, value] = feature
                .replace(/[()]/g, "")
                .split(":")
                .map((word) => word.trim());
            if (name === "min-width") return width >= parseFloat(value);
            if (name === "max-width") return width <= parseFloat(value);
            if (name === "max-aspect-ratio") {
                const [across, high] = value.split("/").map(Number);
                return width * high <= height * across;
            }
            return false;
        }),
    );
}

/** The tablet step the book's and the outfits' tiles take. */
const tabletTileClass = "[--farm-minor-button:var(--farm-small-button)]";

/** The minimap's cap on an upright tablet. */
const tabletMapClasses = ["max-w-[25vw]", "max-h-[25vw]"];

it(
    "grows the book's and the outfits' tiles and caps the map on an upright tablet alone",
    { timeout },
    async ({ scene }) => {
        const viewport = { width: 768, height: 1024 };
        const changes: (() => void)[] = [];
        vi.stubGlobal("matchMedia", (query: string) => ({
            get matches() {
                return isQueryMet(query, viewport.width, viewport.height);
            },
            addEventListener: (_type: string, onChange: () => void) =>
                changes.push(onChange),
            removeEventListener: () => undefined,
        }));
        onTestFinished(() => void vi.unstubAllGlobals());
        const yard = await openFarm(scene);
        const view = render(
            <WorldProvider world={yard.farm.world}>
                <Views>
                    <InventoryStore>
                        <FarmButtons />
                        <FarmMinimap />
                    </InventoryStore>
                </Views>
            </WorldProvider>,
        );
        onTestFinished(view.unmount);
        const corner = within(view.container);
        const readSizes = (width: number, height: number) => {
            Object.assign(viewport, { width, height });
            act(() => {
                for (const change of changes) change();
            });
            const tiles = ["Book", "Outfits"].map((name) =>
                corner
                    .getByRole("button", { name })
                    .classList.contains(tabletTileClass),
            );
            const map =
                view.container.querySelector<HTMLElement>("[data-minimap]");
            if (!map) throw new Error("No minimap drawn");
            return {
                tiles,
                isMapCapped: tabletMapClasses.every((name) =>
                    map.classList.contains(name),
                ),
                isPhoneMap: map.classList.contains("max-sm:!size-[112px]"),
            };
        };

        expect(readSizes(768, 1024)).toEqual({
            tiles: [true, true],
            isMapCapped: true,
            isPhoneMap: true,
        });
        for (const [width, height] of [
            [390, 844],
            [1366, 643],
        ])
            expect(readSizes(width, height)).toEqual({
                tiles: [false, false],
                isMapCapped: false,
                isPhoneMap: true,
            });
    },
);
