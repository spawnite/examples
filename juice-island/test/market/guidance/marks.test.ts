// @vitest-environment jsdom
import { expect, it, onTestFinished, vi } from "vitest";
import {
    CanvasTexture,
    Mesh,
    MeshBasicMaterial,
    OrthographicCamera,
    PlaneGeometry,
    Raycaster,
    Vector2,
    Vector3,
    Texture,
} from "three";
import {
    createFraming,
    readFrameHeight,
} from "../../../src/market/controls/framing";
import { OfferSlot, readPayment } from "../../../src/market/guidance/route";
import type { Thumb } from "../../../src/market/controls/thumb";
import { readShownSpot, showSpot } from "../../../src/market/guidance/shown";
import { drawGuidance } from "../../../src/market/guidance/drawGuidance";
import {
    MarketProduct,
    MarketLoadTrait,
    MarketTrait,
    MarketAction,
    MarketSite,
} from "../../../src/market/market";
import {
    marketSpots,
    marketSites,
    type MarketSpot,
} from "../../../src/market/layout";
import { findNextUpgrade, hasUpgradeButton } from "../../../src/market/hut";
import { noInsets, overlaps } from "../../../src/market/screen";
import { createOrders } from "../../../src/market/stand/orders";
import { createMarks } from "../../../src/market/guidance/marks";
import { Mark, type Picture } from "../../../src/market/guidance/pictures";

it("lets a button take a press through the picture in front of it", () => {
    const camera = new OrthographicCamera(-195, 195, 422, -422, 0.1, 100);
    const map = new CanvasTexture(document.createElement("canvas"));
    const marks = createMarks({ map, cells: new Map([[Mark.Coin, 0]]) }, false);
    const button = new Mesh(new PlaneGeometry(42, 42), new MeshBasicMaterial());
    try {
        marks.draw(Mark.Coin, { x: 195, y: 422, width: 36 });
        marks.finish({ camera, size: { width: 390, height: 844 } });
        marks.mesh.updateMatrixWorld();
        button.position.z = -90;
        button.updateMatrixWorld();
        const ray = new Raycaster();
        ray.setFromCamera(new Vector2(0.01, 0.01), camera);
        const hits = ray.intersectObjects([marks.mesh, button]);
        expect(hits.map((hit) => hit.object.id)).toEqual([button.id]);
    } finally {
        map.dispose();
        marks.dispose();
        button.material.dispose();
        button.geometry.dispose();
    }
});

function screenSize(width: number, height: number) {
    const aspect = width / height;
    return { width, height, span: readFrameHeight(aspect) * aspect };
}
const phone = screenSize(390, 844);
const landscape = screenSize(852, 393);
const desktop = screenSize(1280, 720);

function createView({ span, width, height }: typeof phone) {
    const rise = (span * height) / width;
    const camera = new OrthographicCamera(
        -span / 2,
        span / 2,
        rise / 2,
        -rise / 2,
        0.1,
        100,
    );
    const map = new CanvasTexture(document.createElement("canvas"));
    const pictures = {
        map,
        cells: new Map<Picture, number>(
            [
                ...Object.values(Mark),
                ...Object.values(MarketSite),
                ...Array.from({ length: 10 }, (_, index) => index),
                "/" as const,
            ].map((mark, index) => [mark, index]),
        ),
    };
    const front = createMarks(pictures, false);
    const ground = createMarks(pictures, true);
    const draw = vi.spyOn(front, "draw");

    onTestFinished(() => {
        map.dispose();
        front.dispose();
        ground.dispose();
    });
    return { camera, size: { width, height }, front, ground, draw };
}

it.each([phone, desktop])(
    "keeps the delivery cue off a carrier south of the bin at $width px",
    (screen) => {
        const view = createView(screen);
        const { camera, front, draw } = view;
        const { width, span } = screen;
        camera.position.set(-14.4, 13.66, 16.32);
        camera.lookAt(-14.4, 0.8, 1);
        camera.updateMatrixWorld();
        const [x, z] = marketSpots.shelf;
        const feet = front.project([x, z + 2.8], view);
        const head = front.project([x, z + 2.8], view, 2.2);
        const scale = width / span;

        drawGuidance({
            ...view,
            x,
            isStaffed: false,
            z: z + 2.8,
            pulse: 0.5,
            feedbackShare: 0,
            route: {
                market: {
                    ...MarketTrait.schema,
                    started: true,
                    built: 3,
                    coins: 10,
                },
                load: {
                    ...MarketLoadTrait.schema,
                    goods: "LL",
                    fruit: 2,
                    buying: "",
                },
            },
        });
        const arrows = draw.mock.calls.filter(([mark]) => mark === Mark.Arrow);
        expect(arrows).toHaveLength(1);
        expect(arrows[0][1].opacity ?? 1).toBeGreaterThan(0.9);
        for (const [, picture] of draw.mock.calls) {
            if ((picture.opacity ?? 1) < 0.1) continue;
            const radius = picture.width / 2;
            expect(
                Math.abs(picture.x - feet.x) > scale * 0.85 + radius ||
                    picture.y + radius < head.y ||
                    picture.y - radius > feet.y,
            ).toBe(true);
        }
    },
);

it.each([phone, landscape, desktop])(
    "keeps the purchase picture clear of the payer and screen edges at $width px",
    (screen) => {
        const view = createView(screen);
        const { camera, front, draw } = view;
        const { width, height, span } = screen;
        for (const site of Object.values(MarketSite)) {
            const [x, z] = marketSites[site];
            const market = {
                ...MarketTrait.schema,
                started: true,
                coins: 100,
                built: Object.values(MarketSite).indexOf(site),
                sales: site === MarketSite.Till ? 0 : 1,
            };
            for (const [east, south] of [
                [-14.4, -1],
                [-14, 1],
            ]) {
                camera.position.set(east, 13.66, south + 15.32);
                camera.lookAt(east, 0.8, south);
                camera.updateMatrixWorld();
                const feet = front.project([x, z], view);
                const hat = front.project([x, z], view, 2.2);
                draw.mockClear();
                drawGuidance({
                    ...view,
                    z,
                    pulse: 0,
                    feedbackShare: 0,
                    payment: {
                        site,
                        payer: 0,
                        scale: 1,
                        progress: 1,
                        remaining: 5,
                        colour: "#fe4b68",
                    },
                    x,
                    isStaffed: false,
                    route: {
                        market,
                        load: {
                            ...MarketLoadTrait.schema,
                            buying: site,
                            paying: true,
                        },
                    },
                });
                const picture = draw.mock.calls.find(
                    ([name]) => name === site,
                )?.[1];

                if (!picture)
                    throw new Error("Missing purchase picture for " + site);
                const half = picture.width / 2;
                const depth = (picture.height ?? picture.width) / 2;
                expect(picture.x - half, site).toBeGreaterThan(0);
                expect(picture.x + half, site).toBeLessThan(width);
                expect(picture.y - depth, site).toBeGreaterThan(0);
                expect(picture.y + depth, site).toBeLessThan(height);
                expect(
                    Math.abs(picture.x - feet.x) >
                        half + (width / span) * 0.8 ||
                        picture.y - depth > feet.y + (width / span) * 0.55 ||
                        picture.y + depth < hat.y,
                    site,
                ).toBe(true);
            }
        }
    },
);

it.each([phone, landscape, desktop])(
    "hangs each price beside the mat that buys it at $width px",
    (screen) => {
        const view = createView(screen);
        const metre = screen.width / screen.span;
        for (const [built, site] of Object.values(MarketSite).entries()) {
            // On a sideways screen an orange tree's price stands over its
            // payer, because the plot lies at the bottom edge.
            if (screen !== phone && site.includes("orange-tree")) continue;
            const at = marketSites[site];
            drawMarket(view, {
                at,
                built: Math.min(15, built),
                orangeTrees:
                    site === MarketSite.ThirdOrangeTree ? 2 : undefined,
                stocked: built >= 3,
            });
            const sign = readPicture(view, site);
            const mat = view.front.project(at, view);
            const gap = Math.max(
                Math.abs(sign.x - mat.x) - sign.width / 2,
                Math.abs(sign.y - mat.y) - (sign.height ?? sign.width) / 2,
            );
            expect(gap / metre, site).toBeLessThan(1.6);
        }
    },
);

it("points at the place the player asked to see until they reach it", () => {
    const view = createView(phone);
    const [x, z] = marketSpots.basket;
    showSpot(marketSpots.basket);
    const far = { x: x + 9, y: z - 6 };
    const shown = readShownSpot(far, 1);
    expect(shown).toBe(marketSpots.basket);
    drawMarket(view, { built: 9, at: [far.x, far.y], east: -3, shown });
    const target = view.front.project(marketSpots.basket, view);
    const arrow = readPicture(view, Mark.Arrow);
    expect(
        Math.sign(target.x - arrow.x) * Math.cos(arrow.angleRadians ?? 0),
    ).toBeGreaterThan(0);
    expect(readShownSpot({ x: x + 0.5, y: z }, 0.1)).toBeUndefined();
    expect(readShownSpot(far, 0.1)).toBeUndefined();
    showSpot(marketSpots.basket);
    expect(readShownSpot(far, 13)).toBeUndefined();
});

it.each([phone, screenSize(430, 932)])(
    "keeps the tray's price clear of the press's count at $width px",
    (screen) => {
        const view = createView(screen);
        for (const x of [-13.4, -11, -10, -9, -8, -7.4, -6.7]) {
            for (const z of [1.4, 3, 4.5]) {
                const marks = drawMarket(view, { built: 7, at: [x, z] });
                const sign = readPicture(view, MarketSite.Basket);
                for (const [picture, count] of marks) {
                    if (picture !== Mark.Count) continue;
                    expect(
                        overlaps(
                            { ...sign, height: sign.height ?? sign.width },
                            { ...count, height: count.height ?? count.width },
                        ),
                        `${x}, ${z}`,
                    ).toBe(false);
                }
            }
        }
    },
);

it.each([phone, landscape, desktop])(
    "keeps the arrow to a place for sale off its price at $width px",
    (screen) => {
        const view = createView(screen);
        for (const [built, site] of [
            [3, MarketSite.SecondTree],
            [3, MarketSite.Cashier],
            [4, MarketSite.Cashier],
            [5, MarketSite.Rack],
            [6, MarketSite.Press],
            [7, MarketSite.Basket],
            [7, MarketSite.Runner],
            [8, MarketSite.Runner],
        ] as const) {
            for (const x of [-21, -17, -13.5, -10, -6.7]) {
                const marks = drawMarket(view, {
                    built,
                    at: [x, 2.7],
                    stocked: true,
                    shown: marketSites[site],
                });
                const sign = readPicture(view, site);
                const arrows = marks.filter(([mark]) => mark === Mark.Arrow);
                expect(arrows, `${site} from ${x}`).toHaveLength(1);
                const [, arrow] = arrows[0];
                expect(
                    Math.abs(arrow.x - sign.x) >=
                        sign.width / 2 + arrow.width * 0.35 ||
                        Math.abs(arrow.y - sign.y) >=
                            (sign.height ?? sign.width) / 2 +
                                arrow.width * 0.35,
                    `${site} from ${x}`,
                ).toBe(true);
            }
        }
    },
);

it("keeps the empty-wallet hint off the runner's price", () => {
    const view = createView(phone);
    const { camera, draw } = view;
    camera.position.set(-18.6, 13.66, 16.32);
    camera.lookAt(-18.6, 0.8, 1);
    camera.updateMatrixWorld();
    const site = MarketSite.Runner;
    const [x, z] = marketSites[site];
    drawGuidance({
        ...view,
        x,
        z,
        pulse: 0,
        feedbackShare: 0,
        payment: {
            site,
            payer: -1,
            scale: 1,
            progress: 0,
            remaining: 96,
            colour: "#ffcf45",
        },
        feedback: {
            site,
            action: MarketAction.Empty,
            product: MarketProduct.Lime,
        },
        isStaffed: true,
        route: {
            market: {
                ...MarketTrait.schema,
                started: true,
                stocked: true,
                built: 8,
            },
            load: { ...MarketLoadTrait.schema, buying: site },
        },
    });
    const price = draw.mock.calls.find(([picture]) => picture === site)?.[1];
    const hint = draw.mock.calls.find(
        ([picture]) => picture === Mark.Alert,
    )?.[1];
    if (!price || !hint) throw new Error("Missing price or empty-wallet hint");
    expect(Math.abs(hint.y - price.y)).toBeGreaterThan(
        (hint.width + (price.height ?? price.width)) / 2,
    );
});

it.each([
    MarketSite.Till,
    MarketSite.SecondTree,
    MarketSite.Cashier,
    MarketSite.Runner,
])("shows a step-off cue only for the local blocked buyer at %s", (site) => {
    const view = createView(phone);
    const { camera, draw } = view;
    const focus = marketSites[site][0];
    camera.position.set(focus, 13.66, 16.32);
    camera.lookAt(focus, 0.8, 1);
    camera.updateMatrixWorld();
    const [x, z] = marketSites[site];
    const first = site === MarketSite.Till;
    for (const needsExit of [true, false]) {
        draw.mockClear();
        drawGuidance({
            ...view,
            x,
            z,
            pulse: 0,
            feedbackShare: 0,
            isStaffed: false,
            payment: {
                site,
                payer: first ? -1 : 1,
                scale: 1,
                progress: first ? 0 : 1,
                remaining: 5,
                colour: "#fe4b68",
            },
            route: {
                market: {
                    ...MarketTrait.schema,
                    started: true,
                    stocked: !first,
                    built: Object.values(MarketSite).indexOf(site),
                    coins: 16,
                },
                load: { ...MarketLoadTrait.schema, buying: "", needsExit },
            },
        });
        const marks = draw.mock.calls.map(([mark]) => mark);
        expect(marks.includes(Mark.Stop)).toBe(first && !needsExit);
        expect(marks.includes(Mark.Step)).toBe(needsExit);
        expect(marks.includes(Mark.Off)).toBe(needsExit);
        expect(marks).toContain(site);
    }
});

const insets = { left: 26, right: 19, top: 47, bottom: 34 };

const topLevels = {
    treeLevel: 4,
    displayLevel: 4,
    pressLevel: 4,
    cashierLevel: 4,
};

interface ViewSample {
    frame?: ReturnType<typeof createFraming>;
    orders?: ReturnType<typeof createOrders>;
    built: number;
    orangeTrees?: number;
    remaining?: number;
    at?: MarketSpot;
    east?: number;
    scale?: number;
    pulse?: number;
    safe?: boolean;
    started?: boolean;
    stocked?: boolean;
    buying?: MarketSite | "";
    waitingAtTill?: boolean;
    collect?: boolean;
    shown?: MarketSpot;
    upgraded?: boolean;
}

function drawMarket(
    view: ReturnType<typeof createView>,
    {
        east,
        at = marketSpots.spawn,
        frame = createFraming(),
        orders,
        built,
        orangeTrees = built >= 14 ? 1 : 0,
        remaining,
        scale = 1,
        safe = false,
        started = true,
        stocked = built > 3,
        buying = MarketLoadTrait.schema.buying(),
        waitingAtTill,
        collect,
        shown,
        upgraded,
        pulse = 1,
    }: ViewSample,
) {
    const { camera, draw, size } = view;
    const [x, z] = at;
    frame.follow({
        x,
        z,
        aspect: size.width / size.height,
        isShoreOpen: built >= 10,
        isMoving: true,
        deltaSeconds: 2,
    });
    const focus = east ?? frame.focus.x;
    camera.position.set(focus, 13.66, 15.32 - frame.focus.y);
    camera.lookAt(focus, 0.8, -frame.focus.y);
    camera.updateMatrixWorld();
    const market = {
        ...MarketTrait.schema,
        started,
        built,
        orangeTrees,
        stocked,
        sales: stocked && !waitingAtTill ? 1 : 0,
        hopper: 1,
        spout: 2,
        runnerPaid: built >= 15 ? 1 : 0,
    };
    if (upgraded) Object.assign(market, topLevels);
    if (orders) {
        for (const [product, x, z] of [
            [MarketProduct.Bottle, -7.52, -2.45],
            [MarketProduct.Orange, 0, -3.58],
            [MarketProduct.Lime, -14.92, -3.05],
            [MarketProduct.Pop, -21, -3.35],
        ] as const) {
            orders.add(camera, {
                x,
                y: 3.99,
                z,
                size: 1.83,
                order: { product, missing: 1 },
            });
        }
        orders.finish({
            ...size,
            insets: safe ? insets : undefined,
            hasUpgrade: hasUpgradeButton(market),
        });
    }
    draw.mockClear();
    const load = {
        ...MarketLoadTrait.schema,
        buying,
    };
    if (built === 3 && !stocked) {
        load.fruit = 2;
        load.goods = "LL";
    }
    const payment = (slot: OfferSlot) => {
        const offer = readPayment({
            market,
            loads: [],
            nowSeconds: 0,
            slot,
        });
        return (
            offer && {
                ...offer,
                remaining: remaining ?? offer.remaining,
                scale,
                colour: "#ffcf45",
            }
        );
    };
    drawGuidance({
        ...view,
        shown,
        x,
        z,
        requests: orders?.requests,
        isStaffed: built >= 5,
        feedbackShare: 0,
        pulse,
        insets: safe ? insets : undefined,
        payment: payment(OfferSlot.Main),
        alternate: payment(OfferSlot.Alternate),
        plot: payment(OfferSlot.Plot),
        runner: payment(OfferSlot.Runner),
        route: { market, load, waitingAtTill, collect },
    });
    return draw.mock.calls;
}

function readPicture(view: ReturnType<typeof createView>, picture: Picture) {
    const mark = view.draw.mock.calls.find(([name]) => name === picture)?.[1];
    if (!mark) throw new Error("Missing " + picture);
    return mark;
}

it.each([phone, landscape, desktop])(
    "anchors Sell juice to its mat when the player crosses the aisle at $width px",
    (screen) => {
        const view = createView(screen);
        const [x, z] = marketSpots.rack;
        const offset = (at: MarketSpot) => {
            drawMarket(view, { at, built: 5 });
            const sign = readPicture(view, MarketSite.Rack);
            const mat = view.front.project(marketSpots.rack, view);
            return sign.y - mat.y;
        };
        const paying = offset([x, z]);
        for (const east of [x - 4, x - 2.3, x]) {
            expect(offset([east, 3.85])).toBeCloseTo(paying);
        }
        expect(offset([x, z + 0.85])).toBeCloseTo(paying);
    },
);

it("lets a carrier show through the price until they reach the mat", () => {
    const view = createView(phone);
    const [x, z] = marketSpots.rack;
    for (const south of [3.85, z + 0.85]) {
        const marks = drawMarket(view, { at: [x, south], built: 5 });
        const sign = readPicture(view, MarketSite.Rack);
        const opacity = sign.opacity ?? 1;
        if (south === 3.85) expect(opacity).toBeLessThan(0.4);
        else expect(opacity).toBe(1);
        for (const [picture, mark] of marks) {
            if (typeof picture === "number")
                expect(mark.opacity ?? 1).toBe(opacity);
        }
    }
});

it("keeps the carrier visible through the change from edge picture to post", () => {
    const view = createView(phone);
    const at: MarketSpot = [-10.6, 3.85];
    const opacity = (east: number) => {
        drawMarket(view, { at, built: 5, east });
        return readPicture(view, MarketSite.Rack).opacity ?? 1;
    };
    const edge = opacity(-12.8);
    expect(readPicture(view, Mark.Chevron).width).toBeGreaterThan(0);
    expect(opacity(-12.7)).toBeCloseTo(edge);
    expect(edge).toBeLessThan(0.4);
});

it("shows the next price at full strength from the previous purchase", () => {
    const view = createView(phone);
    for (const [at, built, site] of [
        [marketSpots.pile, 0, MarketSite.Till],
        [marketSpots.cashier, 5, MarketSite.Rack],
    ] as const) {
        drawMarket(view, { at, built });
        expect(readPicture(view, site).opacity ?? 1, site).toBe(1);
    }
});

it("fits a three-digit balance beside the coin without widening the sign", () => {
    const view = createView(phone);
    drawMarket(view, { built: 5 });
    const sign = readPicture(view, MarketSite.Rack);
    const marks = drawMarket(view, { built: 5, remaining: 208 });
    const digits = marks.filter(([picture]) => typeof picture === "number");
    expect(digits.map(([picture]) => picture)).toEqual([2, 0, 8]);
    expect(readPicture(view, MarketSite.Rack).width).toBe(sign.width);
    // The coin ends at 72 of 112. The coloured field ends at 106.
    let right = sign.x + 16;
    for (const [, digit] of digits) {
        const halfInk = digit.width * 0.32;
        expect(digit.x - halfInk).toBeGreaterThan(right);
        right = digit.x + halfInk;
    }
    expect(right).toBeLessThan(sign.x + 50);
});

it.each([true, false])(
    "clears the goal and the lime order on a short landscape phone with insets %s",
    (safe) => {
        const view = createView(screenSize(740, 360));
        drawMarket(view, { at: marketSpots.spout, built: 7, safe });
        const sign = readPicture(view, MarketSite.Runner);
        const top = sign.y - (sign.height ?? sign.width) / 2;
        const shelf = view.front.project(marketSpots.shelf, view);
        expect(
            sign.x - sign.width / 2 >= (safe ? insets.left : 0) + 200 ||
                top >= (safe ? insets.top : 0) + 112,
        ).toBe(true);
        expect(sign.x + sign.width / 2 < shelf.x - 45 || top > shelf.y).toBe(
            true,
        );
    },
);

it.each([phone, landscape, desktop])(
    "keeps the balance legible at both rims of every payment mat at $width px",
    (screen) => {
        const view = createView(screen);
        for (const [built, site] of Object.values(MarketSite).entries()) {
            const [x, z] = marketSites[site];
            for (const step of [-0.85, 0.85]) {
                drawMarket(view, {
                    built: Math.min(15, built),
                    orangeTrees:
                        site === MarketSite.ThirdOrangeTree ? 2 : undefined,
                    at: [x, z + step],
                    stocked: built >= 3,
                });
                expect(readPicture(view, site).opacity ?? 1, site).toBe(1);
            }
        }
    },
);

it.each([
    { site: MarketSite.Tree, east: -13.15, built: 2, direction: -1 },
    { site: MarketSite.Cashier, east: -18.8, built: 4, direction: 1 },
    { site: MarketSite.Runner, east: -10, built: 8, direction: -1 },
])(
    "points out to the $site from its price alone inside the safe area",
    ({ site, east, built, direction }) => {
        const view = createView(phone);
        const marks = drawMarket(view, {
            east,
            built,
            scale: 1.08,
            safe: true,
        });
        const sign = readPicture(view, site);
        const arrows = marks.filter(
            ([picture]) =>
                picture === (built === 2 ? Mark.Arrow : Mark.Chevron),
        );
        expect(arrows).toHaveLength(1);
        expect(marks.some(([picture]) => picture === Mark.Preview)).toBe(false);
        const arrow = arrows[0][1];
        expect(Math.cos(arrow.angleRadians ?? 0)).toBeCloseTo(direction);
        expect((arrow.x - sign.x) * direction).toBeGreaterThan(sign.width / 2);
        expect(Math.abs(arrow.y - sign.y)).toBeLessThan(8);
        for (const picture of [arrow, sign]) {
            expect(picture.x - picture.width / 2).toBeGreaterThanOrEqual(
                insets.left + 8,
            );
            expect(picture.x + picture.width / 2).toBeLessThanOrEqual(
                phone.width - insets.right - 8,
            );
        }
    },
);

it("shows counts only for trays in view as the press leaves the phone", () => {
    const view = createView(phone);
    for (const [east, expected] of [
        [-10, 2],
        [-14, 1],
        [-18.8, 0],
    ]) {
        const marks = drawMarket(view, { east, built: 7 });
        expect(
            marks.filter(([picture]) => picture === Mark.Count),
        ).toHaveLength(expected);
    }
});

it("brings the runner's price into view without reversing or jumping across its pointer", () => {
    const view = createView(phone);
    let previous = 0;
    for (let pixel = 0; pixel < 135; pixel++) {
        const east =
            marketSpots.runner[0] + phone.span * (0.5 - pixel / phone.width);
        drawMarket(view, { east, built: 8, at: [east, 2] });
        const sign = readPicture(view, MarketSite.Runner);
        if (pixel) {
            expect(sign.x).toBeGreaterThanOrEqual(previous);
            expect(sign.x - previous).toBeLessThan(1.1);
        }
        previous = sign.x;
    }
});

it("keeps the arrow off a tall stack of starter coins", () => {
    const view = createView(phone);
    drawMarket(view, { built: 0, started: false, pulse: 0 });
    const arrow = readPicture(view, Mark.Arrow);
    const top = view.front.project(marketSpots.pile, view, 1.15);
    expect(arrow.y + arrow.width / 2).toBeLessThan(top.y - 4);
});

it("points to the lime display from its clear side when the right bezel cuts in", () => {
    const view = createView(phone);
    drawMarket(view, {
        built: 3,
        at: marketSpots.tree,
        east: -18.8,
        safe: true,
    });
    const arrow = readPicture(view, Mark.Arrow);
    const target = view.front.project(marketSpots.shelf, view);
    expect(arrow.x + arrow.width / 2).toBeLessThan(
        phone.width - insets.right - 8,
    );
    expect(
        (target.x - arrow.x) * Math.cos(arrow.angleRadians ?? 0),
    ).toBeGreaterThan(40);
});

it("keeps the delivery arrow on the same side through its pulse as the carrier leaves the tree", () => {
    const view = createView(phone);
    const [start, end] = [0, 1].map((pulse) => {
        drawMarket(view, { at: marketSpots.tree, built: 3, pulse });
        return readPicture(view, Mark.Arrow);
    });
    expect(Math.abs(start.x - end.x)).toBeLessThan(6);
});

it("trades one impression at a time for the real site without another prompt", () => {
    const view = createView(desktop);
    const ground = vi.spyOn(view.ground, "draw");
    for (const [built, started, stalls, beds] of [
        [0, false, 1, 1],
        [0, true, 1, 1],
        [1, true, 0, 1],
        [2, true, 0, 0],
    ] as const) {
        ground.mockClear();
        drawMarket(view, { started, built });
        const impressions = ground.mock.calls.filter(
            ([picture]) => picture === Mark.Imprint,
        );
        expect(impressions).toHaveLength(stalls);
        expect(
            ground.mock.calls.filter(([picture]) => picture === Mark.Bed),
        ).toHaveLength(beds);
        expect(
            ground.mock.calls.filter(([picture]) => picture === Mark.Mat),
        ).toHaveLength(started ? 1 : 0);
        const mat = ground.mock.calls.find(
            ([picture]) => picture === Mark.Mat,
        )?.[1];
        if (mat)
            expect(impressions.some(([, mark]) => mark.x === mat.x)).toBe(
                false,
            );
    }
});

it.each([phone, screenSize(320, 568)])(
    "keeps the cashier's edge sign above the second tree pad at $width px",
    (screen) => {
        const view = createView(screen);
        drawMarket(view, {
            at: marketSpots.tree,
            built: 3,
            stocked: true,
            scale: 1.06,
        });
        const sign = readPicture(view, MarketSite.Cashier);
        const pad = view.front.project(marketSpots.secondTree, view);
        const rim = (screen.width / screen.span) * 0.65;
        expect(sign.y + (sign.height ?? sign.width) / 2).toBeLessThan(
            pad.y - rim - 4,
        );
    },
);

it("leaves the ferry lane and both shoppers clear of a distant runner price", () => {
    const view = createView(phone);
    const { front } = view;
    for (const east of [-12.8, -11.9, -10.6, -9.5]) {
        drawMarket(view, { east, built: 8, at: [east, 0] });
        const sign = readPicture(view, MarketSite.Runner);
        const shelf = front.project(marketSpots.shelf, view);
        expect(sign.y - (sign.height ?? sign.width) / 2).toBeGreaterThan(
            shelf.y,
        );
        const firstTree = front.project(marketSpots.tree, view);
        expect(sign.y + (sign.height ?? sign.width) / 2).toBeLessThan(
            firstTree.y,
        );
    }
});

it.each([screenSize(320, 568), phone])(
    "keeps the distant runner price above the basket mat at $width px",
    (screen) => {
        const view = createView(screen);
        drawMarket(view, { at: marketSpots.press, built: 7, scale: 1.06 });
        const sign = readPicture(view, MarketSite.Runner);
        const basket = view.front.project(marketSpots.basket, view);
        const rim = (screen.width / screen.span) * 0.71;
        expect(sign.y + (sign.height ?? sign.width) / 2).toBeLessThan(
            basket.y - rim - 4,
        );
    },
);

it.each([
    { built: 3, one: MarketSite.Cashier, two: MarketSite.SecondTree },
    { built: 7, one: MarketSite.Runner, two: MarketSite.Basket },
])(
    "separates $one and $two prices across the short phone's whole aisle",
    ({ built, one, two }) => {
        const view = createView(screenSize(320, 568));
        for (const x of [-21, -19, -17, -15, -13.4, -11, -9, -6.7]) {
            drawMarket(view, {
                at: [x, 4.5],
                built,
                stocked: true,
                scale: 1.06,
            });
            const near = readPicture(view, one);
            const far = readPicture(view, two);
            expect(
                Math.max(
                    Math.abs(near.x - far.x) - (near.width + far.width) / 2,
                    Math.abs(near.y - far.y) -
                        ((near.height ?? near.width) +
                            (far.height ?? far.width)) /
                            2,
                ),
                "at x = " + x,
            ).toBeGreaterThan(6);
        }
    },
);

it.each([
    { site: marketSpots.tree, built: 3, east: -12.8, direction: -1 },
    { site: marketSpots.pile, built: 0, east: -18.45, direction: 1 },
])(
    "keeps the full arrow inside the safe area when a friend leaves a job at $site",
    ({ site, built, east, direction }) => {
        const view = createView(phone);
        const { camera } = view;
        const drawAt = (focus: number) => {
            camera.position.set(focus, 13.66, 15.32);
            camera.lookAt(focus, 0.8, 0);
            camera.updateMatrixWorld();
            view.draw.mockClear();
            drawGuidance({
                ...view,
                insets,
                x: focus,
                z: 1,
                isStaffed: false,
                feedbackShare: 0,
                pulse: 1,
                route: {
                    market: {
                        ...MarketTrait.schema,
                        built,
                        started: built === 3,
                        firstFruit: 2,
                    },
                    load: { ...MarketLoadTrait.schema, buying: "" },
                },
            });
            return readPicture(view, Mark.Arrow);
        };
        for (const focus of [
            east,
            site[0] - direction * (phone.span / 2 - 0.25),
        ]) {
            const arrow = drawAt(focus);
            expect(Math.cos(arrow.angleRadians ?? 0)).toBeCloseTo(direction);
            expect(arrow.x - arrow.width / 2).toBeGreaterThanOrEqual(
                insets.left + 8,
            );
            expect(arrow.x + arrow.width / 2).toBeLessThanOrEqual(
                phone.width - insets.right - 8,
            );
        }
        expect(drawAt(site[0]).angleRadians).toBeCloseTo(Math.PI / 2);
    },
);

it("leaves a matching upgrade arrow on the hut floor when the ninth price clears", () => {
    const view = createView(phone);
    const ground = vi.spyOn(view.ground, "draw");
    drawMarket(view, { built: 8 });
    expect(ground.mock.calls.some(([picture]) => picture === Mark.Hut)).toBe(
        false,
    );
    ground.mockClear();
    drawMarket(view, { built: 9 });
    const [x, y] = marketSpots.basket;
    expect(
        ground.mock.calls.find(([picture]) => picture === Mark.Hut)?.[1],
    ).toMatchObject({ x, y });
});

it.each([MarketSite.Till, MarketSite.Shelf, MarketSite.Tree])(
    "points back to %s only after the local payment ends",
    (site) => {
        const view = createView(desktop);
        const [x, z] = marketSites[site];
        const sample = {
            built: Object.values(MarketSite).indexOf(site),
            at: [x, z + 0.93] as const,
        };
        const marks = drawMarket(view, { ...sample, buying: site });
        expect(marks.map(([picture]) => picture)).not.toContain(Mark.Arrow);
        const departed = drawMarket(view, { ...sample, at: [x, z + 1.5] });
        expect(departed.map(([picture]) => picture)).toContain(Mark.Arrow);
    },
);

it("lets the shopper lead to a visible register until the first coins land", () => {
    const view = createView(phone);
    const ground = vi.spyOn(view.ground, "draw");
    const waiting = { built: 3, stocked: true, waitingAtTill: true, east: -10 };
    const pictures = drawMarket(view, waiting).map(([mark]) => mark);
    expect(pictures).not.toContain(Mark.Arrow);
    expect(ground.mock.calls.map(([mark]) => mark)).not.toContain(Mark.Pulse);
    const edge = drawMarket(view, { ...waiting, east: -20 });
    expect(edge.map(([mark]) => mark)).toContain(Mark.Arrow);
    const paid = drawMarket(view, {
        ...waiting,
        waitingAtTill: false,
        collect: true,
    });
    expect(paid.map(([mark]) => mark)).toContain(Mark.Arrow);
    expect(ground.mock.calls.map(([mark]) => mark)).toContain(Mark.Pulse);
});

it.each([phone, landscape, desktop])(
    "keeps the till's arrow clear of bottles flying to the rack at $width px",
    (size) => {
        const view = createView(size);
        const [x, z] = marketSpots.rack;
        const marks = drawMarket(view, {
            at: marketSpots.rack,
            built: 8,
            collect: true,
        });
        const arrow = marks.find(
            ([mark, { angleRadians }]) =>
                mark === Mark.Arrow && angleRadians === 0,
        )?.[1];
        if (!arrow) throw new Error("Missing the till's arrow");
        const till = view.front.project(marketSpots.till, view);
        expect(arrow.x).toBeLessThan(till.x);
        expect(arrow.x).toBeGreaterThan(20);
        // A flight fans 0.95 m to the west of the slot it leaves.
        const flight = view.front.project([x - 1.8, z], view, 1.5);
        expect(arrow.x + arrow.width / 2).toBeLessThan(flight.x);
    },
);

it.each([phone, landscape, desktop])(
    "keeps the freezer counts outside the machine and clear of its dial at $width px",
    (size) => {
        const view = createView(size);
        const at = marketSpots.freezer;
        const marks = drawMarket(view, {
            at,
            // An upright view leans to the freezer by itself.
            east: size === phone ? undefined : -13,
            built: 12,
        });
        const labels = marks
            .filter(([picture]) => picture === Mark.Count)
            .map(([, mark]) => mark);
        expect(labels).toHaveLength(size === phone ? 2 : 4);
        const [input, output] = labels.slice(-2);
        const rim = view.front.project([-25.32, 3.7], view);
        const lid = view.front.project([-25.32, -0.18], view, 1.6);
        expect(output.y + output.height! / 2).toBeLessThan(lid.y);
        expect(input.y - input.height! / 2).toBeGreaterThan(rim.y);
        for (const mark of [input, output]) {
            expect(Math.abs(mark.x - rim.x)).toBeLessThan(3);
            expect(mark.x - mark.width / 2).toBeGreaterThanOrEqual(0);
        }
    },
);

it.each([phone, landscape, desktop])(
    "keeps optional prices by their own mats at $width px",
    (screen) => {
        const view = createView(screen);
        const plot = MarketSite.SecondOrangeTree;
        const runner = MarketSite.SecondRunner;
        const near = (at: MarketSpot) =>
            drawMarket(view, { at, built: 15 }).map(([name]) => name);
        expect(near(marketSpots.till)).not.toContain(plot);
        expect(near(marketSpots.till)).not.toContain(runner);
        expect(near(marketSpots.secondOrangeTree)).toContain(plot);
        expect(near(marketSpots.secondRunner)).toContain(runner);
        expect(near(marketSpots.secondRunner)).not.toContain(Mark.Chevron);
        drawMarket(view, { at: marketSpots.secondOrangeTree, built: 14 });
        expect(readPicture(view, MarketSite.Picker).width).toBeGreaterThan(0);
        expect(readPicture(view, plot).width).toBeGreaterThan(0);
    },
);
it("shows an orange on the compost preview and the empty orange bin request", () => {
    const view = createView(phone);
    drawGuidance({
        ...view,
        x: -21.4,
        z: 1.5,
        isStaffed: true,
        pulse: 0,
        feedbackShare: 0,
        preview: "O",
        feedback: {
            site: MarketSite.OrangeBin,
            action: MarketAction.Wrong,
            product: MarketProduct.Orange,
        },
        route: {
            market: {
                ...MarketTrait.schema,
                built: 14,
                started: true,
                stocked: true,
                orangeTrees: 1,
            },
            load: { ...MarketLoadTrait.schema, buying: "" },
        },
    });
    expect(
        view.draw.mock.calls.filter(([name]) => name === Mark.Orange),
    ).toHaveLength(2);
});

it.each([screenSize(320, 568), phone, landscape, desktop])(
    "leaves the first orange harvest and nearby machinery clear of the picker's edge price at $width px",
    (screen) => {
        const view = createView(screen);
        drawMarket(view, {
            at: marketSpots.orangeTree,
            built: 14,
            scale: 1.06,
        });
        const price = readPicture(view, MarketSite.Picker);
        const bottom = price.y + price.height! / 2;
        expect(bottom).toBeLessThan(
            view.front.project(marketSpots.orangeTree, view, 2.2).y,
        );
        expect(bottom).toBeLessThan(
            view.front.project(marketSpots.basket, view).y -
                (0.7 * screen.width) / screen.span,
        );
        expect(price.opacity).toBe(1);
    },
);

it.each([landscape, desktop])(
    "shows just the nearer optional price between the second runner and plot at $width px",
    (screen) => {
        const view = createView(screen);
        for (const [south, near, far] of [
            [3, MarketSite.SecondOrangeTree, MarketSite.SecondRunner],
            [2, MarketSite.SecondRunner, MarketSite.SecondOrangeTree],
        ] as const) {
            const marks = drawMarket(view, { at: [2.8, south], built: 15 }).map(
                ([name]) => name,
            );
            expect(marks).toContain(near);
            expect(marks).not.toContain(far);
        }
    },
);

it.each([marketSpots.orangeTree, marketSpots.orangeBin])(
    "keeps the picker's price below the upgrade button and the till arrow at %j",
    (east, south) => {
        const view = createView(landscape);
        drawMarket(view, {
            at: [east, south],
            built: 14,
            collect: true,
            scale: 1.06,
        });
        const price = readPicture(view, MarketSite.Picker);
        const arrow = readPicture(view, Mark.Arrow);
        const top = price.y - price.height! / 2;
        expect(top).toBeGreaterThan(175);
        expect(top).toBeGreaterThan(arrow.y + arrow.width / 2);
    },
);

it.each([
    screenSize(667, 375),
    screenSize(360, 640),
    screenSize(432, 360),
    screenSize(480, 320),
    screenSize(640, 280),
    screenSize(740, 360),
    screenSize(800, 360),
    screenSize(844, 390),
    screenSize(360, 800),
    phone,
])(
    "keeps the picker legible without covering orders on the walk out and back at $width × $height",
    (screen) => {
        const view = createView(screen);
        const { width, height, span } = screen;
        const orders = createOrders(new Texture());
        onTestFinished(() => orders.dispose());
        const path: MarketSpot[] = [
            marketSpots.picker,
            ...[-3, 1.6, 5.8].flatMap((south) =>
                Array.from({ length: 37 }, (_, index): MarketSpot => [
                    -18 + index / 2,
                    south,
                ]),
            ),
            marketSpots.orangeBin,
            marketSpots.orangeTree,
            ...[-1, 0, 1, 2, 3, 5, 7].map((east): MarketSpot => [east, 5.8]),
        ];
        for (const safe of [false, true]) {
            const frame = createFraming();
            const { left, top, right } = safe ? insets : noInsets;
            for (const at of [...path, ...path.slice().reverse()]) {
                const marks = drawMarket(view, {
                    at,
                    frame,
                    orders,
                    built: 14,
                    safe,
                    scale: 1.06,
                    collect: true,
                });
                const mat = view.front.project(marketSpots.picker, view);
                const visible = mat.x >= left && mat.x <= width - right;
                const label = JSON.stringify({
                    at,
                    safe,
                    mat: Math.round(mat.x),
                });
                const price = marks.find(
                    ([name]) => name === MarketSite.Picker,
                )?.[1];
                const arrow = marks.find(
                    ([name]) => name === Mark.Chevron,
                )?.[1];
                if (visible || width < height) {
                    expect(price, label).toBeDefined();
                    expect(
                        marks
                            .slice(
                                marks.findIndex(
                                    ([name]) => name === MarketSite.Picker,
                                ) + 1,
                            )
                            .slice(0, 3)
                            .map(([name]) => name),
                        label,
                    ).toEqual([2, 1, 0]);
                }
                if (arrow)
                    expect(Math.cos(arrow.angleRadians!), label).toBeCloseTo(
                        -1,
                    );
                const geometry = orders.mesh.geometry;
                // The upgrade button covers whatever is drawn behind it.
                for (const mark of [
                    ...orders.requests,
                    ...marks.flatMap(([name, mark]) =>
                        name === Mark.Preview || name === Mark.Arrow
                            ? [mark]
                            : [],
                    ),
                ]) {
                    const across = mark.x - mark.width / 2 - left - 160;
                    const down =
                        mark.y - (mark.height ?? mark.width) / 2 - top - 175;
                    expect(
                        Math.max(across, down),
                        label + " upgrade button",
                    ).toBeGreaterThanOrEqual(0);
                }
                for (const sign of [price, arrow]) {
                    if (!sign) continue;
                    const clear = (
                        mark: Parameters<typeof view.front.draw>[1],
                    ) =>
                        Math.abs(sign.x - mark.x) >
                            (sign.width + mark.width) / 2 ||
                        Math.abs(sign.y - mark.y) >
                            ((sign.height ?? sign.width) +
                                (mark.height ?? mark.width)) /
                                2;
                    if (visible && width > height && width < 667) {
                        if (sign.y - sign.height! / 2 <= top + 175)
                            expect(sign.x, label).toBeCloseTo(mat.x);
                    } else {
                        expect(
                            sign.x - sign.width / 2,
                            label,
                        ).toBeGreaterThanOrEqual(left);
                        expect(
                            clear({
                                x: left + 80,
                                y: top + 87.5,
                                width: 160,
                                height: 175,
                            }),
                            label + " controls",
                        ).toBe(true);
                    }
                    expect(
                        clear({
                            x: width - right - 95,
                            y: top + 55,
                            width: 190,
                            height: 110,
                        }),
                        label + " wallet",
                    ).toBe(true);
                    for (
                        let index = 0;
                        index < geometry.drawRange.count / 6;
                        index++
                    ) {
                        const corner = (offset: number) =>
                            new Vector3()
                                .fromBufferAttribute(
                                    geometry.getAttribute("position"),
                                    4 * index + offset,
                                )
                                .project(view.camera);
                        const lower = corner(0);
                        const upper = corner(2);
                        expect(
                            clear({
                                x: ((2 + lower.x + upper.x) * width) / 4,
                                y: ((2 - lower.y - upper.y) * height) / 4,
                                width: ((upper.x - lower.x) * width) / 2,
                                height: ((upper.y - lower.y) * height) / 2,
                            }),
                            label + " order",
                        ).toBe(true);
                    }
                    for (const [name, mark] of marks)
                        if (
                            name === Mark.Count ||
                            name === Mark.Arrow ||
                            name === Mark.Preview
                        )
                            expect(clear(mark), label + " " + name).toBe(true);
                    expect(
                        clear({
                            ...view.front.project(marketSpots.basket, view),
                            width: (2.2 * width) / span,
                            height: (1.4 * width) / span,
                        }),
                        label + " hut",
                    ).toBe(true);
                }
            }
        }
    },
);

it("keeps the arrow and requests off the upgrade button once every upgrade is bought", () => {
    expect(
        findNextUpgrade({ ...MarketTrait.schema, ...topLevels, built: 16 }),
    ).toBeUndefined();
    const arrows: number[] = [];
    for (const screen of [
        phone,
        screenSize(360, 640),
        screenSize(667, 375),
        screenSize(740, 360),
        screenSize(800, 360),
        landscape,
    ]) {
        const view = createView(screen);
        const orders = createOrders(new Texture());
        onTestFinished(() => orders.dispose());
        const frame = createFraming();
        for (let east = -24; east <= 11; east += 0.5) {
            const marks = drawMarket(view, {
                at: [east, 3],
                frame,
                orders,
                built: 16,
                upgraded: true,
                collect: true,
            });
            const shown = marks.flatMap(([name, mark]) =>
                name === Mark.Preview || name === Mark.Arrow ? [mark] : [],
            );
            arrows.push(shown.length);
            for (const mark of shown)
                for (const request of orders.requests)
                    expect(
                        overlaps(
                            { ...mark, height: mark.height ?? mark.width },
                            request,
                        ),
                        `${screen.width}x${screen.height} from ${east}, arrow on a request`,
                    ).toBe(false);
            for (const mark of [...orders.requests, ...shown]) {
                const across = mark.x - mark.width / 2 - 160;
                const down = mark.y - (mark.height ?? mark.width) / 2 - 175;
                expect(
                    Math.max(across, down),
                    `${screen.width}x${screen.height} from ${east}`,
                ).toBeGreaterThanOrEqual(0);
            }
        }
    }
    expect(Math.max(...arrows)).toBeGreaterThan(0);
});

it.each([
    screenSize(667, 375),
    screenSize(740, 360),
    screenSize(800, 360),
    screenSize(844, 390),
    landscape,
    screenSize(360, 640),
    phone,
])(
    "keeps every waiting buyer's request readable beside the upgrade button at $width × $height",
    (screen) => {
        const view = createView(screen);
        const orders = createOrders(new Texture());
        onTestFinished(() => orders.dispose());
        const read = (east: number, built: number) => {
            drawMarket(view, { east, built, orders, waitingAtTill: !built });
            return orders.requests.map(({ width }) => width);
        };
        for (let east = -19.5; east <= 1; east += 0.1) {
            const covered = read(east, 0);
            const stepped = read(east, 16);
            const label = `camera at ${east.toFixed(1)}`;
            expect(stepped.length, label).toBe(covered.length);
            for (const width of stepped)
                expect(width, label).toBeGreaterThan(
                    0.8 * Math.max(...covered),
                );
        }
    },
);

interface ThumbedPrice {
    screen: ReturnType<typeof screenSize>;
    site: MarketSite;
    at: readonly [x: number, z: number];
}

/** Draws one price for a player who stands still, with and without a thumb. */
function holdPrice({ screen, site, at: [x, z] }: ThumbedPrice) {
    const view = createView(screen);
    const { camera, draw } = view;
    const framing = createFraming();
    framing.follow({
        x,
        z,
        aspect: screen.width / screen.height,
        deltaSeconds: 9,
        isMoving: true,
    });
    camera.position.set(framing.focus.x, 13.66, 15.32 - framing.focus.y);
    camera.lookAt(framing.focus.x, 0.8, -framing.focus.y);
    camera.updateMatrixWorld();
    return (thumb?: Thumb) => {
        draw.mockClear();
        drawGuidance({
            ...view,
            x,
            z,
            thumb,
            isStaffed: false,
            pulse: 0,
            feedbackShare: 0,
            payment: {
                site,
                payer: -1,
                scale: 1,
                progress: 0,
                remaining: 8,
                colour: "#ffcb35",
            },
            route: {
                market: {
                    ...MarketTrait.schema,
                    started: true,
                    stocked: true,
                    coins: 18,
                    built: 2,
                },
                load: { ...MarketLoadTrait.schema, buying: "" },
            },
        });
        const read = (wanted: Mark | MarketSite) =>
            draw.mock.calls.find(([name]) => name === wanted)?.[1];
        const sign = read(site);
        if (!sign) throw new Error("No price for " + site);
        return { sign, arrow: read(Mark.Chevron) };
    };
}

const byShelf = marketSpots.shelf;

it.each([
    { site: MarketSite.Tree, thumbX: 105, side: 1, screen: phone },
    { site: MarketSite.Cashier, thumbX: 285, side: -1, screen: phone },
    {
        site: MarketSite.Tree,
        thumbX: 90,
        side: 1,
        screen: screenSize(360, 640),
    },
] as const)(
    "slides price $site out from under a thumb at $thumbX of $screen.width px",
    ({ site, thumbX, side, screen }) => {
        const read = holdPrice({ screen, site, at: byShelf });
        const still = read().sign;
        const thumb = { x: thumbX, y: still.y, side, share: 1 };
        const disc = { ...thumb, width: 104, height: 104 };
        const box = (mark: {
            x: number;
            y: number;
            width: number;
            height?: number;
        }) => ({
            ...mark,
            height: mark.height ?? mark.width,
        });
        expect(overlaps(box(still), disc)).toBe(true);
        const { sign: moved } = read(thumb);
        expect(overlaps(box(moved), disc)).toBe(false);
        expect(moved.x - moved.width / 2).toBeGreaterThan(0);
        expect(moved.x + moved.width / 2).toBeLessThan(screen.width);
        // It slides as the disc appears, and a thumb above moves nothing.
        const half = read({ ...thumb, share: 0.5 }).sign;
        expect(Math.abs(half.x - still.x)).toBeLessThan(
            Math.abs(moved.x - still.x),
        );
        expect(read({ ...thumb, y: still.y - 200 }).sign.x).toBe(still.x);
    },
);

it.each([
    { site: MarketSite.Cashier, thumbX: 250, side: 1 },
    { site: MarketSite.Tree, thumbX: 140, side: -1 },
] as const)(
    "keeps price $site and its arrow on screen as the thumb sweeps into it",
    ({ site, thumbX, side }) => {
        const read = holdPrice({ screen: phone, site, at: byShelf });
        const { y } = read().sign;
        const { sign, arrow } = read({ x: thumbX, y, side, share: 1 });
        if (!arrow) throw new Error("No arrow beside price " + site);
        for (const mark of [sign, arrow]) {
            expect(mark.x - mark.width / 2).toBeGreaterThan(0);
            expect(mark.x + mark.width / 2).toBeLessThan(phone.width);
        }
    },
);

it.each([
    { site: MarketSite.Cashier, at: [-13, -1], thumbX: 740, side: -1 },
    { site: MarketSite.Shore, at: [-12, 1], thumbX: 730, side: -1 },
    { site: MarketSite.Tree, at: [-15.5, 1], thumbX: 700, side: 1 },
] as const)(
    "leaves price $site on its mat when the thumb is beside it on a wide screen",
    ({ site, at, thumbX, side }) => {
        const read = holdPrice({ screen: screenSize(1440, 900), site, at });
        const { x, y } = read().sign;
        expect(Math.abs(x - thumbX)).toBeGreaterThan(150);
        expect(read({ x: thumbX, y, side, share: 1 }).sign.x).toBe(x);
    },
);
