// @vitest-environment jsdom
import {
    act,
    fireEvent,
    render,
    waitFor,
    within,
} from "@testing-library/react";
import { useEffect, useRef, type ReactNode } from "react";
import { Vector3 } from "three";
import {
    afterEach,
    beforeEach,
    describe,
    expect,
    it,
    onTestFinished,
    vi,
} from "vitest";
import {
    isKeyOwnedByUi,
    useMenu,
    WorldProvider,
    type MapImage,
} from "@spawnite/engine";
import {
    DamageTakenEvent,
    addOrSetTrait,
    emitEvent,
    readLocalCharacter,
    readLocalPlayer,
    readUnixSeconds,
    requireAuthority,
    TransformTrait,
    spawn,
    teleport,
    writeCommand,
    type Entity,
} from "@spawnite/engine/core";
import { drainEvents, editTraitForTest } from "@spawnite/engine/testing";
import { Band, readBand, wedgeSetback } from "../../src/gathering/bands";
import { findPlayerGroup } from "../../src/group/group";
import { useGroupCue } from "../../src/group/GroupCue";
import { useGroupPanel } from "../../src/group/GroupPanel";
import { groups } from "../../src/group/groups.plugin";
import { lineRadius, pinePosition } from "../../src/lantern/claims";
import {
    borderStopInset,
    designMapValley,
    forestEdgeValley,
    isOnValleyMap,
} from "../../src/lantern/valley";
import { MapScreen, mostZoom, useMapScreen } from "../../src/map/MapScreen";
import { useMapMarks } from "../../src/map/mapMarks";
import { PingKind } from "../../src/map/pings.plugin";
import { useObjectivePlace } from "../../src/hud/objectivePlaces";
import { StepPlace } from "../../src/hud/stepPlace";
import { joinKeeper } from "../join";
import { openNight } from "../night/scene";
import { spawnTestLantern } from "../group/fixtures";
import { createSiteFight, noteGuardHit } from "../../src/landmarks/credit";
import { GuardianRecordTrait } from "../../src/landmarks/guardian";
import {
    createGuardianRecord,
    readGuardianReturnSeconds,
} from "../../src/landmarks/guardianRule";
import { LandmarkWatchTrait } from "../../src/landmarks/guards";
import { SiteDiscoveriesTrait } from "../../src/landmarks/discovery";
import {
    bandOneFort,
    burntCamps,
    roadPosts,
    sulfurWorkings,
} from "../../src/landmarks/sites";

//  The map's screen on a wide screen: Find you and its C key, where it
//  opens, the marks' looks and cards, the legend, the route, the ground it
//  shows, and the flash over the open map as a blow lands on the reader.

//  The modal and the Escape menu's row live outside jsdom's reach; the
//  map draws in place, and focuses as a native dialog does on opening: its
//  autofocus element, or else its first control.
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    MenuItem: () => null,
    Modal: ({ open, children }: { open: boolean; children?: ReactNode }) =>
        open ? <OpenedDialog>{children}</OpenedDialog> : null,
}));

function OpenedDialog({ children }: { children?: ReactNode }) {
    const ref = useRef<HTMLDivElement>(null);
    useEffect(() => {
        const dialog = ref.current;
        (
            dialog?.querySelector<HTMLElement>("[autofocus]") ??
            dialog?.querySelector<HTMLElement>("button")
        )?.focus();
    }, []);
    return <div ref={ref}>{children}</div>;
}

/** The valley's 2.4 km square, as a blank image the view pans. */
const valleyImage: MapImage = {
    width: 64,
    height: 64,
    data: new Uint8ClampedArray(64 * 64 * 4),
    bounds: { minX: -1200, minZ: -1200, maxX: 1200, maxZ: 1200 },
};

//  The baked ground stands ready, unless a test holds it back. A test may
//  stand it bare of the forest's crowns, and count the bakes again.
const valley = vi.hoisted(() => ({
    isDrawn: true,
    isBare: false,
    hasCrowns: false,
    bakes: 0,
}));
vi.mock("../../src/map/mapGround", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../src/map/mapGround")>()),
    findValleyMap: () => (valley.isDrawn ? valleyImage : undefined),
    bakeValleyMap: () => {
        if (!valley.isDrawn) return undefined;
        valley.bakes++;
        valley.isBare = !valley.hasCrowns;
        return { ...valleyImage };
    },
    isValleyMapBare: () => valley.isBare,
    isValleyMapStale: () => valley.isBare && valley.hasCrowns,
}));

//  The sharper ground round the home stands where a test gives it.
const homeGround = vi.hoisted(() => ({
    image: undefined as object | undefined,
}));
vi.mock("../../src/map/homeGround", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../src/map/homeGround")>()),
    findHomeGround: () => homeGround.image,
    keepHomeGround: () => () => undefined,
}));

//  The edge the map reads is the valley's, whose square it draws, where the
//  rules of this load are the meadow's.
vi.mock("../../src/lantern/claims", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../src/lantern/claims")>()),
    isOnMap: (x: number, z: number) => isOnValleyMap(designMapValley, x, z),
    isInsideStop: (x: number, z: number) =>
        isOnValleyMap(designMapValley, x, z, borderStopInset),
}));

/** A 16:9 screen, where the square valley fits by its height. */
const screen = { width: 1920, height: 1080 };

beforeEach(() => {
    vi.stubGlobal(
        "ResizeObserver",
        class {
            constructor(private callback: () => void) {}
            observe() {
                this.callback();
            }
            disconnect() {
                this.callback = () => undefined;
            }
        },
    );
    for (const [name, value] of [
        ["clientWidth", screen.width],
        ["clientHeight", screen.height],
    ] as const)
        vi.spyOn(HTMLElement.prototype, name, "get").mockReturnValue(value);
});

afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    useMapScreen.setState({ isOpen: false, showsClaims: false });
    useMapMarks.setState({ waypoint: null, pings: [] });
    homeGround.image = undefined;
});

/** The map point in the view's middle, in metres, read off the layer's
 *  transform: translate(tx ty) scale(k) translate(ox oz) scale(fit)
 *  translate(-minX -minZ). */
function readViewCenter() {
    const layer = document.querySelector("[data-map-layer]");
    const [tx, ty, k, ox, oz, fit, minusX, minusZ] =
        (layer?.getAttribute("transform") ?? "")
            .match(/-?[\d.]+(?:e-?\d+)?/g)
            ?.map(Number) ?? [];
    return {
        x: ((screen.width / 2 - tx) / k - ox) / fit - minusX,
        z: ((screen.height / 2 - ty) / k - oz) / fit - minusZ,
    };
}

/** The map on a reader with the fort and workings already discovered,
 *  its view moved off the reader to the whole valley. */
async function openMapOn(x: number, z: number) {
    const night = await openNight({ second: 300 });
    const { player } = joinKeeper(night.world, {
        name: "ada",
        position: new Vector3(x, 0, z),
    });
    addOrSetTrait(requireAuthority(night.world), player, SiteDiscoveriesTrait, {
        ids: [bandOneFort.id, ...sulfurWorkings.map((site) => site.id)],
    });
    const view = render(
        <WorldProvider world={night.world}>
            <MapScreen />
        </WorldProvider>,
    );
    onTestFinished(view.unmount);
    act(() => useMapScreen.setState({ isOpen: true }));
    //  d3's gestures load with the first view, slowly on a loaded machine.
    await waitFor(
        () =>
            expect(
                document
                    .querySelector("[data-map-view]")
                    ?.getAttribute("data-zoom"),
            ).not.toBe("1"),
        { timeout: 10_000 },
    );
    fireEvent.click(view.getByRole("button", { name: /Whole valley/ }));
    return { ...view, night };
}

//  The meadow mounted in jsdom takes seconds on a cold worker.
const timeout = 30_000;

describe("the map's waypoint and pings at the edge", () => {
    it(
        "sets a waypoint inside the stop and none past it, where it offers the pings",
        { timeout },
        async () => {
            const view = await openMapOn(300, 0);
            onTestFinished(() =>
                useMapMarks.setState({ waypoint: null, pings: [] }),
            );
            const at = (x: number, z: number) => {
                const point = readScreenPoint(x, z);
                return { clientX: point.x, clientY: point.z };
            };
            const press = (x: number, z: number) =>
                fireEvent.contextMenu(readMapView(), at(x, z));
            press(1190, 0);
            expect(useMapMarks.getState().waypoint).toBeNull();
            press(1160, 0);
            expect(useMapMarks.getState().waypoint?.x).toBeCloseTo(1160, 0);
            //  A mark's card, where the mark stands past the stop and
            //  inside it.
            const readCard = (x: number) => {
                act(() =>
                    useMapMarks.setState({
                        waypoint: null,
                        pings: [],
                    }),
                );
                act(() =>
                    useMapMarks.getState().addPing(
                        {
                            sender: "bo",
                            senderName: "bo",
                            kind: PingKind.Danger,
                            x,
                            z: 0,
                        },
                        performance.now() / 1000,
                    ),
                );
                fireEvent.click(readMapView(), at(x, 0));
                return [...document.querySelectorAll("[data-map-card] button")]
                    .map(
                        (button) =>
                            button.getAttribute("aria-label") ??
                            button.textContent,
                    )
                    .filter((text) =>
                        /Set a waypoint on this ping$|^Ping /.test(text ?? ""),
                    );
            };
            expect(readCard(1190)).toEqual([
                "Ping Go",
                "Ping Danger",
                "Ping Defend",
            ]);
            expect(useMapMarks.getState().waypoint).toBeNull();
            expect(readCard(1100)).toHaveLength(4);
            fireEvent.click(
                view.getByRole("button", { name: /Set a waypoint/ }),
            );
            expect(useMapMarks.getState().waypoint).toEqual({ x: 1100, z: 0 });
        },
    );
});

describe("the map's Find you", () => {
    it(
        "stands the reader in the view's middle, far east of the Pine",
        { timeout },
        async () => {
            const view = await openMapOn(700, -300);
            fireEvent.click(view.getByRole("button", { name: /Find you/ }));
            const center = readViewCenter();
            expect(center.x).toBeCloseTo(700, 0);
            expect(center.z).toBeCloseTo(-300, 0);
        },
    );

    it("does the same on C", { timeout }, async () => {
        await openMapOn(-650, 900);
        fireEvent.keyDown(window, { code: "KeyC", key: "c" });
        const center = readViewCenter();
        expect(center.x).toBeCloseTo(-650, 0);
        expect(center.z).toBeCloseTo(900, 0);
    });
});

describe("the open map's keys", () => {
    it(
        "keep R and C from the game's own listeners, so neither reloads nor crouches",
        { timeout },
        async () => {
            //  The engine's keyboard listens on the window as it bubbles.
            const heard: string[] = [];
            const listen = (event: KeyboardEvent) => heard.push(event.code);
            window.addEventListener("keydown", listen);
            onTestFinished(() => window.removeEventListener("keydown", listen));
            const view = await openMapOn(120, 80);
            for (const code of ["KeyR", "KeyC", "KeyW"])
                fireEvent.keyDown(window, { code });
            expect(heard).toEqual(["KeyW"]);
            //  The browser's own chords stay the browser's: a reload, a copy.
            for (const modifier of ["ctrlKey", "metaKey", "altKey"])
                for (const code of ["KeyR", "KeyC"])
                    expect(
                        fireEvent.keyDown(window, { code, [modifier]: true }),
                    ).toBe(true);
            heard.length = 0;
            view.unmount();
            for (const code of ["KeyR", "KeyC"])
                fireEvent.keyDown(window, { code });
            expect(heard).toEqual(["KeyR", "KeyC"]);
        },
    );

    it("fits the whole valley on R", { timeout }, async () => {
        await openMapOn(700, -300);
        const fitted = readViewCenter();
        fireEvent.keyDown(window, { code: "KeyC", key: "c" });
        expect(readViewCenter().x).toBeCloseTo(700, 0);
        fireEvent.keyDown(window, { code: "KeyR", key: "r" });
        await waitFor(() =>
            expect(readViewCenter().x).toBeCloseTo(fitted.x, 0),
        );
        expect(fitted.x).not.toBeCloseTo(700, 0);
    });

    it("fits the southern rim above the map keys", { timeout }, async () => {
        await openMapOn(0, 0);
        const panel = document.querySelector("[data-map-panel]")!;
        const keys = document.querySelector(".ll-map-keys")!;
        vi.spyOn(panel, "getBoundingClientRect").mockReturnValue(
            new DOMRect(0, 0, screen.width, screen.height),
        );
        const keysTop = 1000;
        vi.spyOn(keys, "getBoundingClientRect").mockReturnValue(
            new DOMRect(405, keysTop, 1110, 48),
        );

        fireEvent.keyDown(window, { code: "KeyR", key: "r" });

        const fittedBottom = (screen.height / 2) * (1 + readZoom());
        expect(fittedBottom).toBeLessThan(keysTop);
    });
});

/** The view's zoom, as its box writes it. */
function readZoom() {
    return Number(
        document.querySelector("[data-map-view]")?.getAttribute("data-zoom"),
    );
}

/** Waits for the view's gestures to load and set its opening zoom. */
async function waitForOpening() {
    await waitFor(() => expect(readZoom()).not.toBe(1));
}

describe("where the map opens", () => {
    it(
        "opens on the reader each time, wherever the last view was left",
        { timeout },
        async () => {
            await openMapOn(700, -300);
            //  Left on the whole valley, shut and opened again.
            act(() => useMapScreen.setState({ isOpen: false }));
            act(() => useMapScreen.setState({ isOpen: true }));
            await waitForOpening();
            const center = readViewCenter();
            expect(center.x).toBeCloseTo(700, 0);
            expect(center.z).toBeCloseTo(-300, 0);
        },
    );

    it(
        "opens at a span that takes in the reader's home",
        { timeout },
        async () => {
            const night = await openNight({ second: 300 });
            joinKeeper(night.world, {
                name: "ada",
                position: new Vector3(300, 0, 300),
            });
            spawnTestLantern(night.world, {
                position: [300, 0, 640],
                planter: "ada",
            });
            const view = render(
                <WorldProvider world={night.world}>
                    <MapScreen />
                </WorldProvider>,
            );
            onTestFinished(view.unmount);
            act(() => useMapScreen.setState({ isOpen: true }));
            await waitForOpening();
            //  The home 340 m south stands inside the view, clear of its
            //  edge: the view's half reaches past it.
            const halfSpan = 2400 / readZoom() / 2;
            expect(halfSpan).toBeGreaterThan(340);
            expect(halfSpan).toBeLessThan(800);
        },
    );

    it(
        "keeps the reader's home with the other homes off, and its label off the reader's mark up close",
        { timeout },
        async () => {
            window.localStorage.setItem(
                "last-light:map-filters",
                JSON.stringify({ homes: false }),
            );
            onTestFinished(() =>
                window.localStorage.removeItem("last-light:map-filters"),
            );
            const night = await openNight({ second: 300 });
            joinKeeper(night.world, {
                name: "ada",
                position: new Vector3(300, 0, 300),
            });
            spawnTestLantern(night.world, {
                position: [300, 0, 640],
                planter: "ada",
            });
            spawnTestLantern(night.world, {
                position: [200, 0, 300],
                planter: "bo",
                members: ["bo"],
            });
            const view = render(
                <WorldProvider world={night.world}>
                    <MapScreen />
                </WorldProvider>,
            );
            onTestFinished(view.unmount);
            act(() => useMapScreen.setState({ isOpen: true }));
            await waitForOpening();
            const homes = () =>
                [...document.querySelectorAll("[data-map-marker]")].filter(
                    (marker) => marker.textContent?.startsWith("Home"),
                );
            //  Bo's home hides with the filter; the reader's own stays.
            expect(homes()).toHaveLength(1);
            expect(homes()[0].textContent).toBe("Home · 340 m");
            //  Two metres off, the home keeps its mark and drops its words.
            const reader = readLocalCharacter(night.world);
            if (!reader) throw new Error("The reader has no character.");
            act(() => {
                editTraitForTest(reader, TransformTrait)?.position.set(
                    300,
                    0,
                    638,
                );
                night.step(1 / 60);
            });
            const marks = document.querySelectorAll("[data-map-marker]").length;
            await waitFor(() => expect(homes()).toHaveLength(0));
            expect(document.querySelectorAll("[data-map-marker]")).toHaveLength(
                marks,
            );
        },
    );

    it(
        "closes a ring on the reader's mark as it opens and on C",
        { timeout },
        async () => {
            //  jsdom runs no animation: each one asked for is kept.
            const animate = vi.fn<Element["animate"]>();
            Element.prototype.animate = animate;
            onTestFinished(() => {
                delete (Element.prototype as Partial<Element>).animate;
            });
            await openMapOn(120, 80);
            const rings = () =>
                animate.mock.contexts.filter(
                    (element) =>
                        element instanceof Element &&
                        element.hasAttribute("data-map-locate"),
                ).length;
            await waitFor(() => expect(rings()).toBe(1));
            fireEvent.keyDown(window, { code: "KeyC", key: "c" });
            await waitFor(() => expect(rings()).toBe(2));
        },
    );
});

/** Centres the open map on the reader. */
function keepCentred(view: Awaited<ReturnType<typeof openMapOn>>) {
    fireEvent.click(view.getByRole("button", { name: /Find you/ }));
}

describe("the map over the world", () => {
    it(
        "keeps a camp on the player's map after the player leaves it",
        { timeout },
        async () => {
            const camp = { ...burntCamps[0], middle: { x: 42, z: 2 } };
            const night = await openNight({ second: 300, sites: [camp] });
            const { character: reader } = joinKeeper(night.world, {
                name: "ada",
                position: new Vector3(-45, 0, 2),
            });
            const view = render(
                <WorldProvider world={night.world}>
                    <MapScreen />
                </WorldProvider>,
            );
            onTestFinished(view.unmount);
            act(() => useMapScreen.setState({ isOpen: true }));
            await waitForOpening();
            const writer = requireAuthority(night.world);
            const visit = (point: { x: number; z: number }) => {
                act(() => {
                    teleport(writer, reader, { position: { ...point, y: 5 } });
                    night.step(0.1);
                });
            };

            expect(readMarkAt(camp.middle).mark).toBeUndefined();
            visit(camp.middle);
            expect(readMarkAt(camp.middle).mark).toBeDefined();
            visit({ x: -45, z: 2 });
            expect(readMarkAt(camp.middle).mark).toBeDefined();
        },
    );

    it(
        "keeps the boundary strokes and hatch readable at the closest zoom",
        { timeout },
        async () => {
            await openMapOn(0, 0);
            const readBoundaryPaint = () => {
                const depths = Array.from(
                    document.querySelectorAll<SVGElement>(
                        "[data-map-depth-edge]",
                    ),
                );
                const zone = document.querySelector<SVGElement>(
                    "[data-map-pvp-edge]",
                );
                const hatch = document.getElementById("map-pvp");
                const readStroke = (shape: SVGElement) => {
                    const metresToPixels = (readZoom() * screen.height) / 2400;
                    return (
                        Number(shape.style.strokeWidth) *
                        (shape.getAttribute("vector-effect") ===
                        "non-scaling-stroke"
                            ? 1
                            : metresToPixels)
                    );
                };
                return {
                    depthWidths: depths.map(readStroke),
                    zoneWidth: readStroke(zone!),
                    hatchMetres: Number(hatch?.getAttribute("width")),
                };
            };
            const overviewZoom = readZoom();
            const overview = readBoundaryPaint();

            fireEvent.wheel(readMapView(), {
                clientX: screen.width / 2,
                clientY: screen.height / 2,
                deltaY: -2000,
            });
            await waitFor(() => expect(readZoom()).toBe(mostZoom));
            //  The closest view, about 340 m of the valley down the screen,
            //  where the sharper ground round the reader still reads sharp.
            expect(mostZoom).toBe(7);
            const close = readBoundaryPaint();

            expect(overview.depthWidths).toEqual([1.75, 1.75, 1.75]);
            expect(overview.zoneWidth).toBeGreaterThan(overview.depthWidths[0]);
            expect(close.depthWidths).toEqual(overview.depthWidths);
            expect(close.zoneWidth).toBe(overview.zoneWidth);
            expect(close.hatchMetres).toBeCloseTo(
                (overview.hatchMetres * overviewZoom) / mostZoom,
            );
        },
    );

    it(
        "names the local depth when the close view is between compass points",
        { timeout },
        async () => {
            await openMapOn(-175, -145);
            fireEvent.keyDown(window, { code: "KeyC", key: "c" });
            fireEvent.wheel(readMapView(), {
                clientX: screen.width / 2,
                clientY: screen.height / 2,
                deltaY: -2000,
            });
            await waitFor(() => expect(readZoom()).toBe(mostZoom));

            const label = [
                ...document.querySelectorAll("[data-map-name]"),
            ].find((label) => label.textContent === "Deep 2");
            const [x, z, metresPerPixel] =
                label
                    ?.getAttribute("transform")
                    ?.match(/-?[\d.]+/g)
                    ?.map(Number) ?? [];
            const centre = readViewCenter();
            expect(x).toBeLessThan(0);
            expect(z).toBeLessThan(0);
            expect(readBand(x, z)).toBe(Band.Second);
            expect(Math.abs(x - centre.x) / metresPerPixel).toBeLessThan(
                screen.width / 2,
            );
            expect(Math.abs(z - centre.z) / metresPerPixel).toBeLessThan(
                screen.height / 2,
            );
            expect(
                label
                    ?.querySelector("[data-map-label]")
                    ?.hasAttribute("data-hidden"),
            ).toBe(false);
        },
    );

    it(
        "keeps the PvP name clear of a player centred inside the zone",
        { timeout },
        async () => {
            await openMapOn(-235, 100);
            fireEvent.keyDown(window, { code: "KeyC", key: "c" });
            fireEvent.wheel(readMapView(), {
                clientX: screen.width / 2,
                clientY: screen.height / 2,
                deltaY: -2000,
            });
            await waitFor(() => expect(readZoom()).toBe(mostZoom));

            const label = document.querySelector(
                '[data-map-layer-name="pvp"] [data-map-name]',
            );
            const [x, z, metresPerPixel] =
                label
                    ?.getAttribute("transform")
                    ?.match(/-?[\d.]+/g)
                    ?.map(Number) ?? [];
            const center = readViewCenter();
            const distance =
                Math.hypot(x - center.x, z - center.z) / metresPerPixel;
            expect(distance).toBeGreaterThan(80);
        },
    );

    it(
        "paints the PvP shape and name above the depth rings",
        { timeout },
        async () => {
            await openMapOn(0, 0);
            const ring = document.querySelector("[data-map-depth-edge]")!;
            const zone = document.querySelector('[data-map-layer-name="pvp"]')!;
            expect(
                ring.compareDocumentPosition(zone) &
                    Node.DOCUMENT_POSITION_FOLLOWING,
            ).toBeTruthy();
        },
    );

    it(
        "places the Pine name clear of the marker at the Pine",
        { timeout },
        async () => {
            await openMapOn(pinePosition.x, pinePosition.z);
            const label = [
                ...document.querySelectorAll(
                    '[data-map-layer-name="pine"] [data-map-name]',
                ),
            ].find((node) => node.textContent === "The Pine");
            expect(label).toBeDefined();
            const [x, z, metresPerPixel] =
                label
                    ?.getAttribute("transform")
                    ?.match(/-?[\d.]+/g)
                    ?.map(Number) ?? [];
            expect(z).toBeLessThan(pinePosition.z);
            expect(
                Math.hypot(x - pinePosition.x, z - pinePosition.z) /
                    metresPerPixel,
            ).toBeGreaterThan(42);
            expect(
                label
                    ?.querySelector("[data-map-label]")
                    ?.hasAttribute("data-hidden"),
            ).toBe(false);
        },
    );

    it.each([
        [-40, false],
        [5, true],
    ] as const)(
        "keeps the Pine caption with its glyph at screen y=%i",
        { timeout },
        async (target, shouldShow) => {
            await openMapOn(pinePosition.x, pinePosition.z);
            const start = readZoom();
            const at =
                screen.height / 2 +
                ((pinePosition.z - readViewCenter().z) *
                    start *
                    screen.height) /
                    2400;
            const cursorY = 1075;
            const factor = (cursorY - target) / (cursorY - at);
            fireEvent.wheel(readMapView(), {
                clientX: screen.width / 2,
                clientY: cursorY,
                deltaY: -Math.log2(factor) / 0.002,
            });
            await waitFor(() => expect(readZoom()).toBeCloseTo(start * factor));
            const caption = [
                ...document.querySelectorAll(
                    '[data-map-layer-name="pine"] [data-map-label]:not([data-hidden])',
                ),
            ].some((node) => node.textContent === "The Pine");
            expect(caption).toBe(shouldShow);
        },
    );

    it(
        "draws the PvP zone from its setback past the line inside a whole edge, so the strip past the line reads safe",
        { timeout },
        async () => {
            const view = await openMapOn(0, 0);
            const hatch = document.querySelector(
                '[data-map-layer-name="pvp"] path[fill="url(#map-pvp)"]',
            );
            //  Its edge is the hatch's own outline, closed.
            expect(
                document
                    .querySelector("[data-map-pvp-edge]")
                    ?.getAttribute("d"),
            ).toBe(hatch?.getAttribute("d"));
            const path = hatch?.getAttribute("d");
            //  M inner-from L outer-from A outer arc to outer-to L inner-to
            //  A inner arc back to inner-from Z: the wedge's hatch.
            const parts = (path ?? "").split(/\s+/);
            expect(parts.filter((part) => /^[A-Z]$/.test(part))).toEqual([
                "M",
                "L",
                "A",
                "L",
                "A",
                "Z",
            ]);
            const numbers = parts
                .filter((part) => !/^[A-Z]$/.test(part))
                .map(Number);
            const [fromX, fromZ, outFromX, outFromZ] = numbers;
            const [outToX, outToZ, toX, toZ] = numbers.slice(9, 13);
            const innerArc = numbers.slice(13, 20);
            const inner = lineRadius + wedgeSetback;
            //  Past the square's farthest corner, and cut to the square.
            const { halfSize } = forestEdgeValley;
            const outer = Math.hypot(
                halfSize + Math.abs(pinePosition.x),
                halfSize + Math.abs(pinePosition.z),
            );
            const square = document.querySelector(
                '[data-map-layer-name="pvp"] clipPath rect',
            );
            expect(
                ["x", "y", "width", "height"].map((name) =>
                    Number(square?.getAttribute(name)),
                ),
            ).toEqual([-halfSize, -halfSize, 2 * halfSize, 2 * halfSize]);
            //  The square's own side closes the edge where it cuts the
            //  wedge: a red line drawn inside the wedge alone.
            const side = document.querySelector(
                '[data-map-layer-name="pvp"] [data-map-pvp-side]',
            );
            //  Its clip is the wedge's own outline.
            const clipId = /^url\(#(.+)\)$/.exec(
                side?.getAttribute("clip-path") ?? "",
            )?.[1];
            expect(
                document
                    .getElementById(clipId ?? "")
                    ?.querySelector("path")
                    ?.getAttribute("d"),
            ).toBe(hatch?.getAttribute("d"));
            //  The casing, then the red line, along the square's sides, as
            //  the wedge's own edge draws them.
            const paints = (elements: Iterable<Element>) =>
                [...elements].map((each) => {
                    const { style } = each as SVGElement;
                    return {
                        stroke: style.stroke || each.getAttribute("stroke"),
                        width:
                            style.strokeWidth ||
                            each.getAttribute("stroke-width"),
                    };
                });
            const edges = document.querySelectorAll(
                '[data-map-layer-name="pvp"] > g:not([data-map-pvp-side]) > path',
            );
            const edgePaints = paints([...edges].slice(-2));
            expect(
                edgePaints.every(
                    (paint) => paint.stroke && paint.stroke !== "none",
                ),
            ).toBe(true);
            expect(paints(side?.querySelectorAll("rect") ?? [])).toEqual(
                edgePaints,
            );
            //  Both rectangles are the square itself.
            expect(
                [...(side?.querySelectorAll("rect") ?? [])].map((rect) =>
                    ["x", "y", "width", "height"].map((name) =>
                        Number(rect.getAttribute(name)),
                    ),
                ),
            ).toEqual([
                [-halfSize, -halfSize, 2 * halfSize, 2 * halfSize],
                [-halfSize, -halfSize, 2 * halfSize, 2 * halfSize],
            ]);
            const [from, to] = forestEdgeValley.wedgeBearings;
            for (const [x, z, bearing, radius] of [
                [fromX, fromZ, from, inner],
                [outFromX, outFromZ, from, outer],
                [outToX, outToZ, to, outer],
                [toX, toZ, to, inner],
                [innerArc[5], innerArc[6], from, inner],
            ]) {
                expect(x - pinePosition.x).toBeCloseTo(
                    Math.cos(bearing) * radius,
                    3,
                );
                expect(z - pinePosition.z).toBeCloseTo(
                    Math.sin(bearing) * radius,
                    3,
                );
            }
            //  The outer arc the short way round, the inner arc the short
            //  way back at the setback's radius.
            expect(numbers.slice(4, 9)).toEqual([outer, outer, 0, 0, 1]);
            expect(innerArc.slice(0, 5)).toEqual([inner, inner, 0, 0, 0]);
            keepCentred(view);
        },
    );

    it(
        "flashes its edges from full to clear at each blow on the reader, and at none on another",
        { timeout },
        async () => {
            //  jsdom runs no animation: each one asked for is kept.
            const animate = vi.fn<HTMLElement["animate"]>();
            HTMLElement.prototype.animate = animate;
            onTestFinished(() => {
                delete (HTMLElement.prototype as Partial<HTMLElement>).animate;
            });
            const view = await openMapOn(0, 0);
            const { night } = view;
            const blow = (entity: Entity) =>
                act(() => {
                    emitEvent(
                        requireAuthority(night.world),
                        DamageTakenEvent,
                        { share: 0.1 },
                        { entity },
                    );
                    drainEvents(night.world);
                });
            blow(spawn(requireAuthority(night.world), {}));
            expect(animate).not.toHaveBeenCalled();
            const reader = readLocalCharacter(night.world);
            if (!reader) throw new Error("The reader has no character.");
            blow(reader);
            blow(reader);
            expect(animate).toHaveBeenCalledTimes(2);
            const [keyframes] = animate.mock.calls[1];
            expect(keyframes).toEqual([{ opacity: 1 }, { opacity: 0 }]);
            expect(animate.mock.contexts[1]).toBe(
                document.querySelector("[data-map-hit]"),
            );
            keepCentred(view);
        },
    );

    it(
        "draws each guarded site's state on its badge, and the words and countdowns on its card",
        { timeout },
        async () => {
            const view = await openMapOn(0, 0);
            const { world } = view.night;
            const now = readUnixSeconds(world);
            const writer = requireAuthority(world);
            //  The room's own records: a fight joined at one working, a
            //  clear at another with nobody in its yard, and the lookout's
            //  guardian fallen.
            act(() => {
                spawn(writer, {
                    traits: [
                        LandmarkWatchTrait({
                            site: sulfurWorkings[1].id,
                            fallenAtSeconds: [],
                            fight: noteGuardHit(createSiteFight(), {
                                player: "ada",
                                healthTaken: 5,
                            }),
                            clearedAtSeconds: -1,
                            emptiedAtSeconds: -1,
                            announcedReturnAtSeconds: -1,
                            isHeldByBound: false,
                        }),
                    ],
                });
                spawn(writer, {
                    traits: [
                        LandmarkWatchTrait({
                            site: sulfurWorkings[2].id,
                            fallenAtSeconds: [now, now, now, now],
                            fight: createSiteFight(),
                            clearedAtSeconds: now - 18,
                            emptiedAtSeconds: now - 18,
                            announcedReturnAtSeconds: -1,
                            isHeldByBound: false,
                        }),
                    ],
                });
                //  The lookout's watch cleared too, while its guardian is
                //  down: its card carries both countdowns.
                spawn(writer, {
                    traits: [
                        LandmarkWatchTrait({
                            site: bandOneFort.id,
                            fallenAtSeconds: [now, now, now, now],
                            fight: createSiteFight(),
                            clearedAtSeconds: now - 18,
                            emptiedAtSeconds: now - 18,
                            announcedReturnAtSeconds: -1,
                            isHeldByBound: false,
                        }),
                    ],
                });
                spawn(writer, {
                    traits: [
                        GuardianRecordTrait({
                            ...createGuardianRecord(bandOneFort.id),
                            fellAtSeconds:
                                now -
                                readGuardianReturnSeconds(bandOneFort.band) +
                                492,
                        }),
                    ],
                });
            });
            await act(async () => view.night.step(1));
            //  Each mark shows its kind's short name alone, its state on
            //  its badge. A camp has none, standing off the map.
            const shown = readShownLabels();
            expect(shown.join("\n")).not.toMatch(/camp|ready|back in|:/i);
            expect(shown).not.toContain(sulfurWorkings[3].name);
            const looks = [
                sulfurWorkings[1],
                sulfurWorkings[2],
                sulfurWorkings[3],
                bandOneFort,
            ].map((site) => readMarkAt(site.middle).look);
            expect(looks).toEqual(["fight", "away", "ready", "away"]);
            //  The ready working's card reads its whole name and its state
            //  in the ink, amber being the lamp's and the reader's own.
            pickMark(sulfurWorkings[3].middle);
            const ready = readCard();
            expect(ready.textContent).toContain(sulfurWorkings[3].name);
            const readyState =
                ready.querySelector<HTMLElement>("[data-mark-state]");
            expect(readyState?.textContent).toBe("Ready");
            expect(readyState?.style.color).toBe("var(--hud-ink)");
            //  Chosen, it has a ring and its name.
            expect(
                document.querySelectorAll("[data-map-selection-ring]"),
            ).toHaveLength(1);
            expect(readShownLabels()).toContain(sulfurWorkings[3].name);
            //  The fought one asks to be joined, and the lookout's card
            //  reads both countdowns.
            pickMark(sulfurWorkings[1].middle);
            expect(readCard().textContent).toContain("In a fight: join it");
            pickMark(sulfurWorkings[2].middle);
            expect(readCard().textContent).toMatch(/Guards back in 1:1\d/);
            pickMark(bandOneFort.middle);
            expect(readCard().textContent).toMatch(/Guardian back in 8:1\d/);
            expect(readCard().textContent).toMatch(/Guards back in 1:1\d/);
            keepCentred(view);
        },
    );

    it(
        "closes on the engine's cancel, and Escape opens the menu",
        { timeout },
        async () => {
            keepCentred(await openMapOn(0, 0));
            act(() => pressCancelKey());
            expect(useMapScreen.getState().isOpen).toBe(false);
            expect(useMenu.getState().open).toBe(false);
            //  Escape is the menu's.
            act(() => useMenu.getState().pressEscape());
            expect(useMenu.getState().open).toBe(true);
            act(() => useMenu.setState(useMenu.getInitialState(), true));
        },
    );

    it(
        "leaves Space to the jump after a click on one of its buttons",
        { timeout },
        async () => {
            const view = await openMapOn(0, 0);
            const fit = view.getByRole("button", { name: /Whole valley/ });
            fit.focus();
            fireEvent.click(fit, { detail: 1 });
            expect(document.activeElement).not.toBe(fit);
            keepCentred(view);
        },
    );

    it(
        "leaves Space to the jump as it opens, the dialog's focus on its panel",
        { timeout },
        async () => {
            const night = await openNight({ second: 300 });
            joinKeeper(night.world, { name: "ada", position: new Vector3() });
            const view = render(
                <WorldProvider world={night.world}>
                    <MapScreen />
                </WorldProvider>,
            );
            onTestFinished(view.unmount);
            act(() => useMapScreen.setState({ isOpen: true }));
            expect(document.activeElement).toBe(
                document.querySelector("[data-map-panel]"),
            );
            let isOwned: boolean | null = null;
            const listen = (event: KeyboardEvent) => {
                isOwned = isKeyOwnedByUi(event);
            };
            window.addEventListener("keydown", listen);
            onTestFinished(() => window.removeEventListener("keydown", listen));
            fireEvent.keyDown(document.activeElement ?? document.body, {
                key: " ",
                code: "Space",
            });
            expect(isOwned).toBe(false);
        },
    );
});

/** The map's view, where the pointer moves. */
function readMapView() {
    return document.querySelector("[data-map-view]") as HTMLElement;
}

/** The screen point of the metres `x`, `z`, read off the layer's
 *  transform, as `readViewCenter` reads its inverse. */
function readScreenPoint(x: number, z: number) {
    const layer = document.querySelector("[data-map-layer]");
    const [tx, ty, k, ox, oz, fit, minusX, minusZ] =
        (layer?.getAttribute("transform") ?? "")
            .match(/-?[\d.]+(?:e-?\d+)?/g)
            ?.map(Number) ?? [];
    return {
        x: tx + k * (ox + fit * (x + minusX)),
        z: ty + k * (oz + fit * (z + minusZ)),
    };
}

/** The site's mark over the metres `at`: its badge's look. */
function readMarkAt(at: { x: number; z: number }) {
    const mark = [...document.querySelectorAll("[data-map-marker]")].find(
        (each) =>
            each
                .getAttribute("transform")
                ?.startsWith(`translate(${at.x} ${at.z})`),
    );
    return {
        mark,
        look: mark
            ?.querySelector("[data-site-look]")
            ?.getAttribute("data-site-look"),
    };
}

/** Clicks the mark over the metres `at`. */
function pickMark(at: { x: number; z: number }) {
    const point = readScreenPoint(at.x, at.z);
    fireEvent.click(readMapView(), { clientX: point.x, clientY: point.z });
}

/** The chosen mark's card. */
function readCard() {
    return document.querySelector("[data-map-card]") as HTMLElement;
}

/** The labels the view shows, by their text. */
function readShownLabels() {
    return [...document.querySelectorAll("[data-map-label]")]
        .filter((label) => !label.hasAttribute("data-hidden"))
        .map((label) => label.textContent);
}

describe("the map's panels over its view", () => {
    it(
        "hide the labels under each: the valley card, the scale and the keys",
        { timeout },
        async () => {
            //  The panel whose text `words` matches, and no ancestor of the
            //  view, stands over the whole screen; every other has no box.
            let words: RegExp | null = null;
            vi.spyOn(
                Element.prototype,
                "getBoundingClientRect",
            ).mockImplementation(function (this: Element) {
                const isPanel =
                    words?.test(this.textContent ?? "") === true &&
                    !this.querySelector("[data-map-view]") &&
                    !this.hasAttribute("data-map-view");
                const box = isPanel ? screen : { width: 0, height: 0 };
                return {
                    left: 0,
                    top: 0,
                    x: 0,
                    y: 0,
                    right: box.width,
                    bottom: box.height,
                    ...box,
                    toJSON: () => box,
                };
            });
            await openMapOn(700, -300);
            expect(readShownLabels()).toContain("You");
            for (const panel of [
                /Reset/,
                //  The north mark and the scale's length.
                /^N\d/,
                /Whole valley/,
            ]) {
                words = panel;
                act(() => {
                    fireEvent(window, new Event("resize"));
                });
                expect(readShownLabels(), String(panel)).toEqual([]);
                words = null;
                act(() => {
                    fireEvent(window, new Event("resize"));
                });
                expect(readShownLabels(), String(panel)).toContain("You");
            }
        },
    );
});

describe("an invitation over the open map", () => {
    it(
        "shows while the map covers the HUD, and its Accept joins",
        { timeout },
        async () => {
            const view = await openMapOn(700, -300);
            const { world } = view.night;
            const ben = joinKeeper(world, {
                name: "ben",
                position: new Vector3(704, 0, -300),
            }).player;
            const ada = readLocalPlayer(world);
            writeCommand(requireAuthority(world), ben, {
                command: groups.commands.invite,
                payload: { player: ada },
            } as Parameters<typeof writeCommand>[2]);
            await act(async () => view.night.step(1));
            const card = view.getByRole("alertdialog", {
                name: "ben invites you to their group",
            });
            fireEvent.click(
                within(card).getByRole("button", { name: /Accept/ }),
            );
            await act(async () => view.night.step(1));
            expect(findPlayerGroup(world, "ada")).toBe(
                findPlayerGroup(world, "ben"),
            );
            expect(view.queryByRole("alertdialog")).toBeNull();
        },
    );

    it(
        "stands above the chosen mark's card in one column, so neither covers the other and E stays the card's",
        { timeout },
        async () => {
            const view = await openMapOn(0, 0);
            onTestFinished(() => useMapMarks.setState({ waypoint: null }));
            const { world } = view.night;
            const ben = joinKeeper(world, {
                name: "ben",
                position: new Vector3(4, 0, 0),
            }).player;
            pickMark(bandOneFort.middle);
            writeCommand(requireAuthority(world), ben, {
                command: groups.commands.invite,
                payload: { player: readLocalPlayer(world) },
            } as Parameters<typeof writeCommand>[2]);
            await act(async () => view.night.step(1));
            const invitation = view.getByRole("alertdialog", {
                name: "ben invites you to their group",
            });
            const column = readCard().parentElement;
            expect(column?.classList.contains("ll-map-side")).toBe(true);
            expect(invitation.parentElement).toBe(column);
            expect(
                invitation.compareDocumentPosition(readCard()) &
                    Node.DOCUMENT_POSITION_FOLLOWING,
            ).toBeTruthy();
            //  One invitation on the screen, not a second over the HUD's.
            expect(view.getAllByRole("alertdialog")).toHaveLength(1);
            fireEvent.keyDown(document.body, { code: "KeyE", key: "e" });
            expect(useMapMarks.getState().waypoint).toEqual({
                x: bandOneFort.middle.x,
                z: bandOneFort.middle.z,
            });
        },
    );
});

describe("an accept over the open map that asks first", () => {
    it("shuts the map and opens the group's window", { timeout }, async () => {
        const view = await openMapOn(700, -300);
        const { world } = view.night;
        const seat = (name: string, x: number) =>
            joinKeeper(world, {
                name,
                position: new Vector3(x, 0, -300),
            }).player;
        const ben = seat("ben", 704);
        const cy = seat("cy", 706);
        const ada = readLocalPlayer(world);
        const sendAs = (
            player: Parameters<typeof writeCommand>[1],
            command: object,
            payload: object,
        ) =>
            writeCommand(requireAuthority(world), player, {
                command,
                payload,
            } as Parameters<typeof writeCommand>[2]);
        //  Ada and cy form a group, so accepting ben's leaves it.
        sendAs(ada!, groups.commands.invite, { player: cy });
        await act(async () => view.night.step(1));
        sendAs(cy, groups.commands.accept, {
            group: findPlayerGroup(world, "ada"),
        });
        sendAs(ben, groups.commands.invite, { player: ada });
        await act(async () => view.night.step(1));
        onTestFinished(() => useGroupPanel.setState({ isOpen: false }));
        //  The open map covers the group's cue, so I invites nobody.
        expect(useGroupCue.getState().isCovered).toBe(true);
        const card = view.getByRole("alertdialog", {
            name: "ben invites you to their group",
        });
        fireEvent.click(within(card).getByRole("button", { name: /Accept/ }));
        expect(useGroupPanel.getState().isOpen).toBe(true);
        expect(useMapScreen.getState().isOpen).toBe(false);
        //  The shut map no longer covers the group's cue.
        expect(useGroupCue.getState().isCovered).toBe(false);
    });
});

describe("the chosen mark's card", () => {
    it(
        "sets a waypoint on E and the route with it, clears both on E again, and lets no E through to the world",
        { timeout },
        async () => {
            await openMapOn(0, 0);
            const heard = vi.fn();
            window.addEventListener("keydown", heard);
            onTestFinished(() => window.removeEventListener("keydown", heard));
            const pressE = () =>
                fireEvent.keyDown(document.body, { code: "KeyE", key: "e" });
            const readRoute = () => document.querySelector("[data-map-route]");
            //  With nothing chosen, E does nothing under the map.
            pressE();
            expect(useMapMarks.getState().waypoint).toBeNull();
            pickMark(bandOneFort.middle);
            expect(readCard().textContent).toContain(
                "Set a waypoint on the Fort",
            );
            expect(readRoute()).toBeNull();
            pressE();
            expect(useMapMarks.getState().waypoint).toEqual({
                x: bandOneFort.middle.x,
                z: bandOneFort.middle.z,
            });
            expect(readRoute()).not.toBeNull();
            pressE();
            expect(useMapMarks.getState().waypoint).toBeNull();
            expect(readRoute()).toBeNull();
            expect(heard).not.toHaveBeenCalled();
        },
    );

    it(
        "keeps E from the world with free look's Alt held, and lets the browser's chords through",
        { timeout },
        async () => {
            await openMapOn(0, 0);
            onTestFinished(() => useMapMarks.setState({ waypoint: null }));
            const heard = vi.fn();
            window.addEventListener("keydown", heard);
            onTestFinished(() => window.removeEventListener("keydown", heard));
            //  On a tall screen the legend steps aside while a card shows.
            const legend = document.querySelector(".ll-map-legend");
            expect(legend?.hasAttribute("data-card-open")).toBe(false);
            pickMark(bandOneFort.middle);
            expect(legend?.hasAttribute("data-card-open")).toBe(true);
            //  Alt is free look's key, which the engine lets an action
            //  ride: under the map it presses the card, as E alone does.
            fireEvent.keyDown(document.body, {
                code: "KeyE",
                key: "e",
                altKey: true,
            });
            expect(useMapMarks.getState().waypoint).not.toBeNull();
            expect(heard).not.toHaveBeenCalled();
            for (const modifier of ["ctrlKey", "metaKey"])
                expect(
                    fireEvent.keyDown(document.body, {
                        code: "KeyE",
                        [modifier]: true,
                    }),
                ).toBe(true);
        },
    );

    it(
        "bakes a bare valley again once the forest's crowns stand and the map is shut, however long it waited",
        { timeout },
        async () => {
            valley.isBare = true;
            valley.bakes = 0;
            onTestFinished(() => {
                valley.isBare = false;
                valley.hasCrowns = false;
                useMapScreen.setState({ isOpen: false });
                vi.useRealTimers();
            });
            const night = await openNight({ second: 300 });
            joinKeeper(night.world, { name: "ada", position: new Vector3() });
            vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
            const view = render(
                <WorldProvider world={night.world}>
                    <MapScreen />
                </WorldProvider>,
            );
            onTestFinished(view.unmount);
            //  Ten minutes with no crowns: still looking.
            act(() => void vi.advanceTimersByTime(600_000));
            expect(valley.bakes).toBe(0);
            //  The crowns stand while the map is open: the picture holds.
            act(() => useMapScreen.setState({ isOpen: true }));
            valley.hasCrowns = true;
            act(() => void vi.advanceTimersByTime(300_000));
            expect(valley.bakes).toBe(0);
            act(() => useMapScreen.setState({ isOpen: false }));
            act(() => void vi.advanceTimersByTime(5_000));
            expect(valley.bakes).toBe(1);
            act(() => void vi.advanceTimersByTime(60_000));
            expect(valley.bakes).toBe(1);
        },
    );

    it(
        "keeps E from the world while the valley's map is still drawn",
        { timeout },
        async () => {
            valley.isDrawn = false;
            onTestFinished(() => {
                valley.isDrawn = true;
            });
            const night = await openNight({ second: 300 });
            joinKeeper(night.world, { name: "ada", position: new Vector3() });
            const view = render(
                <WorldProvider world={night.world}>
                    <MapScreen />
                </WorldProvider>,
            );
            onTestFinished(view.unmount);
            act(() => useMapScreen.setState({ isOpen: true }));
            view.getByText("Drawing the valley's map");
            const heard = vi.fn();
            window.addEventListener("keydown", heard);
            onTestFinished(() => window.removeEventListener("keydown", heard));
            fireEvent.keyDown(document.body, { code: "KeyE", key: "e" });
            expect(heard).not.toHaveBeenCalled();
            act(() => useMapScreen.setState({ isOpen: false }));
            fireEvent.keyDown(document.body, { code: "KeyE", key: "e" });
            expect(heard).toHaveBeenCalledOnce();
        },
    );

    it(
        "says what each kind holds and why, and no two kinds the same",
        { timeout },
        async () => {
            await openMapOn(0, 0);
            const lines = [bandOneFort, sulfurWorkings[3], roadPosts[0]].map(
                (site) => {
                    pickMark(site.middle);
                    return [...readCard().querySelectorAll(".ll-body")].map(
                        (line) => line.textContent,
                    );
                },
            );
            for (const each of lines) {
                expect(each).toHaveLength(2);
                expect(each.join(" ").length).toBeLessThan(180);
            }
            expect(new Set(lines.map((each) => each[0])).size).toBe(3);
            expect(lines[0].join(" ")).toMatch(/spark/);
            //  A chest pays only a fighter the fight credits.
            expect(lines[0].join(" ")).toMatch(
                /each fighter who earns a share/,
            );
            expect(lines[1].join(" ")).toMatch(/sulfur/);
            expect(lines[2].join(" ")).toMatch(/stash/);
        },
    );

    it(
        "shows a mark's card on a hover where a click shows it, with what it holds and no actions, and its actions on a click",
        { timeout },
        async () => {
            await openMapOn(0, 0);
            const point = readScreenPoint(
                bandOneFort.middle.x,
                bandOneFort.middle.z,
            );
            fireEvent.mouseMove(readMapView(), {
                clientX: point.x,
                clientY: point.z,
            });
            //  In the chosen card's own place at the top right, which fits
            //  every screen, never in a plate beside the mark.
            const peek = await waitFor(() => {
                const found = readCard().querySelector("[data-mark-peek]");
                expect(found).not.toBeNull();
                return found as HTMLElement;
            });
            expect(peek.textContent).toMatch(/A guardian and its watch/);
            expect(peek.textContent).toMatch(/each fighter who earns a share/);
            expect(peek.querySelector("[data-mark-state]")).not.toBeNull();
            expect(peek.querySelectorAll("button")).toHaveLength(0);
            expect(
                document.querySelector("[data-map-popup] [data-mark-peek]"),
            ).toBeNull();
            //  The pointer leaves: the peek goes.
            fireEvent.mouseLeave(readMapView());
            await waitFor(() =>
                expect(readCard().querySelector("[data-mark-peek]")).toBeNull(),
            );
            pickMark(bandOneFort.middle);
            expect(readCard().querySelector("[data-mark-peek]")).toBeNull();
            expect(readCard().querySelector("button")).not.toBeNull();
            expect(readCard().textContent).toMatch(/each fighter/);
        },
    );

    it(
        "gives a group member's grid cell, never how far they stand, and no waypoint or ping on them",
        { timeout },
        async () => {
            const view = await openMapOn(0, 0);
            const { world } = view.night;
            joinKeeper(world, {
                name: "ben",
                position: new Vector3(200, 0, 0),
            });
            spawnTestLantern(world, {
                position: [300, 0, 300],
                planter: "ada",
                members: ["ada", "ben"],
            });
            await act(async () => view.night.step(3));
            pickMark({ x: 200, z: 0 });
            await waitFor(() => expect(readCard().textContent).toMatch(/ben/));
            expect(readCard().textContent).not.toMatch(/\d m\b/);
            //  A pin on a player's place outlives their place in the group,
            //  so the card offers neither a waypoint nor a ping.
            expect(readCard().querySelector(".ll-action")).toBeNull();
            for (const name of [/Go/, /Danger/, /Defend/])
                expect(
                    within(readCard()).queryByRole("button", { name }),
                ).toBeNull();
        },
    );
});

describe("the map's legend", () => {
    it(
        "draws each filter's sample as the mark the map draws, and hides that mark with it",
        { timeout },
        async () => {
            const view = await openMapOn(0, 0);
            //  A fort's badge in the legend is the fort's badge on the map.
            const readBadge = (element: Element | null | undefined) =>
                element?.querySelector("[data-site-look]")?.innerHTML;
            for (const [name, site] of [
                [/^Forts and the Heart/, bandOneFort],
                [/^Sulfur workings/, sulfurWorkings[3]],
                [/^Road posts/, roadPosts[0]],
            ] as const) {
                const button = view.getByRole("button", { name });
                const { mark } = readMarkAt(site.middle);
                expect(readBadge(button)).toBeTruthy();
                expect(readBadge(button)).toBe(readBadge(mark));
                fireEvent.click(button);
                expect(readMarkAt(site.middle).mark).toBeUndefined();
                fireEvent.click(button);
                expect(readMarkAt(site.middle).mark).toBeDefined();
            }
            //  The states stand in the legend, each by its look.
            const states = view.getByRole("group", { name: "A site's state" });
            expect(
                [...states.querySelectorAll("[data-site-look]")].map((badge) =>
                    badge.getAttribute("data-site-look"),
                ),
            ).toEqual(["ready", "fight", "away"]);
            //  Self-evident ground has no line.
            expect(document.body.textContent).not.toMatch(
                /Water|contour|Roads?\b(?! posts)/,
            );
        },
    );

    it(
        "reads the home's level and the bell's one clock",
        { timeout },
        async () => {
            const view = await openMapOn(0, 0);
            spawnTestLantern(view.night.world, {
                position: [50, 0, 0],
                planter: "ada",
            });
            await act(async () => view.night.step(0.5));
            const card = view.getByLabelText("The valley");
            expect(card.textContent).toContain("Level 1, 50 m away");
            //  Ready from 50 m: the map reads the home from anywhere, so
            //  standing outside its ring keeps nothing back.
            expect(card.textContent).toMatch(/Your night\s*Ready/);
        },
    );
});

describe("the map's ground", () => {
    it(
        "shows the home's ground that stood as it opened, and none that lands while it shows",
        { timeout },
        async () => {
            const readDetails = () =>
                document.querySelectorAll("[data-map-detail]").length;
            await openMapOn(0, 0);
            expect(readDetails()).toBe(0);
            homeGround.image = { ...valleyImage };
            act(() => useMapMarks.getState().setWaypoint(40, 40));
            expect(readDetails()).toBe(0);
            act(() => useMapScreen.setState({ isOpen: false }));
            act(() => useMapScreen.setState({ isOpen: true }));
            await waitForOpening();
            expect(readDetails()).toBe(1);
        },
    );
});

describe("the map's objective mark", () => {
    it(
        "marks a burnt camp objective on the map before discovery, while keeping undiscovered forts hidden",
        { timeout },
        async () => {
            const camp = burntCamps[0];
            onTestFinished(() =>
                useObjectivePlace.setState({ shown: null, stand: null }),
            );
            act(() =>
                useObjectivePlace.setState({
                    shown: {
                        place: StepPlace.Camp,
                        x: camp.middle.x,
                        y: 6,
                        z: camp.middle.z,
                    },
                    stand: null,
                }),
            );
            const night = await openNight({ second: 300 });
            joinKeeper(night.world, {
                name: "ada",
                position: new Vector3(0, 0, 0),
            });
            const view = render(
                <WorldProvider world={night.world}>
                    <MapScreen />
                </WorldProvider>,
            );
            onTestFinished(view.unmount);
            act(() => useMapScreen.setState({ isOpen: true }));
            await waitForOpening();
            expect(readMarkAt(camp.middle).mark).toBeDefined();

            //  An undiscovered guardian fort still stays hidden on the map.
            act(() =>
                useObjectivePlace.setState({
                    shown: {
                        place: StepPlace.Fort,
                        x: bandOneFort.middle.x,
                        y: 22,
                        z: bandOneFort.middle.z,
                    },
                    stand: null,
                }),
            );
            await waitFor(() =>
                expect(readMarkAt(bandOneFort.middle).mark).toBeUndefined(),
            );
        },
    );
});

/** The engine's `cancel` on its key, Backspace. */
function pressCancelKey() {
    fireEvent.keyDown(window, { code: "Backspace", key: "Backspace" });
}
