import { freezerAxis } from "../grove/anchors";
import { findNextUpgrade, hasUpgradeButton } from "../hut";
import type { Thumb } from "../controls/thumb";
import { noInsets, type MarketInsets, type ScreenMark } from "../screen";
import { cosine, sine, measureLength } from "@spawnite/engine/core";
import { MathUtils, type Vector2Like } from "three";
import {
    buyRadius,
    marketSites,
    marketSpots,
    workRadius,
    type MarketSpot,
} from "../layout";
import {
    MarketProduct,
    MarketAction,
    MarketSite,
    isOrangeTree,
    isHire,
    isBuilt,
    type MarketMove,
} from "../market";
import {
    readPixelsPerMetre,
    paymentStops,
    type Marks,
    type ViewOptions,
} from "./marks";
import { Mark, readSignVariant } from "./pictures";
import { placePicker, PickerHint } from "./placePicker";
import { placePointer, placeTillArrow, tillArrowWidth } from "./pointer";
import { findDestination, type RouteOptions, type readPayment } from "./route";

type Payment = NonNullable<ReturnType<typeof readPayment>> & {
    colour: string;
    scale: number;
};

interface GuidanceOptions extends ViewOptions {
    requests?: readonly ScreenMark[];
    thumb?: Thumb;
    insets?: MarketInsets;
    ground: Marks;
    front: Marks;
    route: RouteOptions;
    /** A spot the player asked to see. It takes the arrow. */
    shown?: MarketSpot;
    x: number;
    z: number;
    isStaffed: boolean;
    payment?: Payment;
    alternate?: Payment;
    plot?: Payment;
    runner?: Payment;
    pulse: number;
    /** The machines that stand tall enough to carry a count. Leave it out
     *  when all of them do. */
    risen?: readonly MarketSite[];
    preview?: string;
    feedback?: Pick<MarketMove, "action" | "site" | "product">;
    feedbackShare: number;
}

interface NumberOptions extends Vector2Like {
    number: number;
    scale: number;
    opacity?: number;
}

function drawNumber(
    front: Marks,
    { x, y, number, scale, opacity }: NumberOptions,
) {
    const spacing = (number >= 100 ? 9 : 10) * scale;
    const width = (number >= 100 ? 12.5 : 16) * scale;
    const units = { x, y, width, height: 19 * scale, opacity };
    if (number >= 100)
        front.draw(Math.floor(number / 100), { ...units, x: x - 2 * spacing });
    if (number >= 10)
        front.draw(Math.floor(number / 10) % 10, { ...units, x: x - spacing });
    front.draw(number % 10, units);
}

function readPicture(spot: MarketSpot) {
    if (spot === marketSpots.pile) return Mark.Coin;
    if (spot === marketSpots.tree) return Mark.Grove;
    if (spot === marketSpots.shelf) return Mark.Bin;
    return Mark.Register;
}

function drawPointer(options: GuidanceOptions, spot: MarketSpot) {
    const { front, size, pulse, payment } = options;
    const target = front.project(spot, options);
    const pointer = placePointer(target, {
        width: size.width,
        height: size.height,
        insets: options.insets,
        hasUpgrade: hasUpgradeButton(options.route.market),
        requests: options.requests,
    });
    const isOffer = payment && spot === marketSites[payment.site];
    if (pointer.isEdge) {
        const { x, y, angleRadians } = pointer;
        if (
            spot === options.shown ||
            (spot === marketSpots.till && !isOffer && !options.route.collect)
        ) {
            front.draw(Mark.Arrow, { x, y, width: 32, angleRadians });
            return;
        }
        front.draw(Mark.Preview, { x, y, width: 36 });
        front.draw(options.route.collect ? Mark.Coin : readPicture(spot), {
            x,
            y,
            width: 26,
        });
        const distance = 21 + pulse * 2;
        front.draw(Mark.Arrow, {
            x: x + cosine(angleRadians) * distance,
            y: y + sine(angleRadians) * distance,
            width: 20,
            angleRadians,
        });
        return;
    }
    const scale = readScale(size);
    if (spot === marketSpots.till && !isOffer) {
        if (!options.route.collect) return;
        const { x, y, west } = placeTillArrow(target, {
            pointerX: pointer.x,
            pulse,
            scale,
            radius: readPixelsPerMetre(options),
            insets: options.insets,
            hasRack: isBuilt(options.route.market, MarketSite.Rack),
        });
        front.draw(Mark.Arrow, {
            x,
            y,
            width: tillArrowWidth * scale,
            angleRadians: west ? 0 : -Math.PI / 2,
        });
        return;
    }
    if (!isOffer && spot === marketSpots.shelf) {
        const [x, y] = spot;
        options.ground.draw(Mark.Lime, {
            x,
            y,
            width: 1,
            height: 1.55,
        });
        const radius = readPixelsPerMetre(options);
        const offset = radius + (18 + 5 * pulse) * scale;
        const right = size.width - (options.insets?.right ?? 0) - 8;
        // Shorten the pulse at the bezel before changing sides.
        const reach = right - target.x - 19 * scale;
        const side = reach < radius + 18 * scale ? -1 : 1;
        front.draw(Mark.Arrow, {
            x: target.x + (side > 0 ? Math.min(offset, reach) : -offset),
            y: target.y,
            width: 37 * scale,
            angleRadians: side > 0 ? Math.PI : 0,
        });
        return;
    }
    const lift =
        spot === marketSpots.pile
            ? 1.2 * readPixelsPerMetre(options) + 23 * scale
            : 37 * scale;
    front.draw(Mark.Arrow, {
        x: pointer.x,
        y: target.y - lift - 5 * pulse * scale,
        width: 37 * scale,
        angleRadians: Math.PI / 2,
    });
}

function readScale(size: ViewOptions["size"]) {
    return MathUtils.clamp(Math.min(size.width, size.height) / 390, 0.9, 1.3);
}

function drawPayment(ground: Marks, payment: Payment) {
    const { site, progress, payer, colour } = payment;
    const [x, y] = marketSites[site];
    const mat = isHire(site)
        ? Mark.Hire
        : site === MarketSite.Basket
          ? Mark.Upgrade
          : Mark.Mat;
    ground.draw(mat, { x, y, width: buyRadius * 2.45 });
    if (progress >= 1) {
        ground.draw(Mark.Frame, {
            x,
            y,
            width: 2.6,
            colour: payer >= 0 ? colour : "#ffcb35",
        });
        return;
    }
    for (let index = 0; index < progress * paymentStops; index++) {
        const angleRadians = (2 * Math.PI * index) / paymentStops;
        const across = sine(angleRadians);
        const along = -cosine(angleRadians);
        // Follow the rounded square: a circle pushed out toward its corners.
        const reach = 1.02 / (across ** 4 + along ** 4) ** 0.25;
        ground.draw(Mark.Tick, {
            x: x + reach * across,
            y: y + reach * along,
            width: 0.4,
            height: 0.24,
            angleRadians: Math.atan2(across ** 3, -(along ** 3)),
        });
    }
}

interface PriceOptions extends GuidanceOptions {
    counts?: readonly ScreenMark[];
}

// The disc is 52 px in radius with its shadow. The sign eases out over the
// next few pixels as the view scrolls it toward the thumb.
const thumbReach = 55;

/** How far a sign slides sideways to clear the steering disc. */
function clearThumb(
    {
        x,
        y,
        half,
        depth,
    }: { x: number; y: number; half: number; depth: number },
    { thumb }: Pick<GuidanceOptions, "thumb">,
) {
    if (!thumb?.share) return 0;
    const over = thumbReach + depth - Math.abs(y - thumb.y);
    const { side, share } = thumb;
    const behind = side * (thumb.x - x);
    const clear = thumbReach + half;
    if (over <= 0 || behind <= -clear) return 0;
    // A sign beyond the disc's far side stays there until the two meet.
    const met = MathUtils.smoothstep(clear - behind, 0, 20);
    return (
        side *
        (behind + clear) *
        share *
        met *
        MathUtils.smoothstep(over, 0, 20)
    );
}

function drawSignPost(options: PriceOptions, payment: Payment) {
    const { front, size } = options;
    const { site } = payment;
    const steady = readScale(size);
    const [left, top] = marketSites[site];
    const target = front.project([left, top], options);
    const radius = readPixelsPerMetre(options);
    const { insets = noInsets } = options;
    const leftEdge = insets.left + 12;
    const rightEdge = size.width - insets.right - 12;
    const portrait = size.width < size.height;
    const cutoff = portrait ? radius * 0.6 : 0;
    const full = steady * payment.scale;
    const picker =
        site === MarketSite.Picker
            ? placePicker({
                  width: size.width,
                  height: size.height,
                  insets,
                  hasUpgrade: hasUpgradeButton(options.route.market),
                  target,
                  full,
                  steady,
                  radius,
                  counts: options.counts ?? [],
                  till: front.project(marketSpots.till, options),
                  hut: front.project(marketSpots.basket, options),
                  collect: !!options.route.collect,
                  hasRack: isBuilt(options.route.market, MarketSite.Rack),
                  requests: options.requests ?? [],
              })
            : undefined;
    const scale = picker?.scale ?? full;
    const half = 56 * scale;
    const depth = 31 * scale;
    if (picker?.arrow) {
        const { hint, x, y, arrow } = picker;
        if (hint !== PickerHint.Hidden)
            front.draw(Mark.Chevron, { ...arrow, angleRadians: Math.PI });
        if (hint !== PickerHint.Price) return;
        return { x, y, half, depth, target, scale, edge: -1, above: false };
    }
    const edge = picker
        ? 0
        : target.x < leftEdge + cutoff
          ? -1
          : target.x > rightEdge - cutoff
            ? 1
            : 0;
    const room = Math.min(target.x - leftEdge, rightEdge - target.x);
    // The first lessons and a price the player asked to see point with the
    // larger arrow.
    const lesson =
        !options.route.market.stocked || options.shown === marketSites[site];
    // The larger lesson arrow gives its space back to the first register.
    // Later signs keep a fixed chevron slot to avoid reversing at the edge.
    const reserve = lesson
        ? 27 * (1 - MathUtils.smoothstep(room, cutoff, cutoff + 55 * steady))
        : 21;
    const inset = half + reserve * steady;
    const across = site === MarketSite.Till ? 43 * steady : 0;
    const above = !portrait && isOrangeTree(site);
    let x =
        picker?.x ??
        MathUtils.clamp(target.x + across, leftEdge + inset, rightEdge - inset);
    // Anchor to the mat even when someone walks between it and the price.
    // The two portrait offers can reach the same edge, so stagger the pair.
    const gap =
        radius * 1.2 +
        (portrait && site === MarketSite.SecondTree ? 10 * steady : 0) +
        // At the edge the tray's price would lie under the press's count.
        (portrait && site === MarketSite.Basket
            ? 1.15 * radius * MathUtils.smoothstep(-room, -1.5 * radius, 0)
            : 0);
    const direction = above ? -1 : 1;
    // A hire at the edge needs space underneath for the other mat.
    let lift = 0;
    if (portrait && site === MarketSite.Cashier)
        lift = (gap + depth) * MathUtils.smoothstep(-room, 0, radius * 2);
    if (portrait && site === MarketSite.Runner)
        lift =
            radius * 0.64 * (1 - MathUtils.smoothstep(room, 0, radius * 1.2));
    const offset = above ? radius * 2.8 : gap - lift;
    const y =
        picker?.y ??
        MathUtils.clamp(
            target.y + direction * (offset + depth),
            depth +
                insets.top +
                (portrait ? (options.route.market.sales ? 120 : 85) : 8),
            size.height - depth - insets.bottom - 8,
        );
    if (!picker)
        x = MathUtils.clamp(
            x +
                clearThumb(
                    { x, y, half: half + (edge ? 21 * steady : 0), depth },
                    options,
                ),
            leftEdge + (edge < 0 ? inset : half),
            rightEdge - (edge > 0 ? inset : half),
        );
    if (edge) {
        front.draw(lesson ? Mark.Arrow : Mark.Chevron, {
            x: x + edge * (half + (lesson ? 14 : 10) * steady),
            y,
            width: (lesson ? 25 : 21) * steady,
            angleRadians: edge < 0 ? Math.PI : 0,
        });
        return { x, y, half, depth, target, scale, edge, above };
    }
    return { x, y, half, depth, target, scale, edge, above };
}

function drawOptional(options: GuidanceOptions, payment: Payment) {
    const [x, z] = marketSites[payment.site];
    if (measureLength(options.x - x, options.z - z) > 3.2) return;
    const at = options.front.project([x, z], options);
    const { left, right } = options.insets ?? noInsets;
    const inset = 12 + readPixelsPerMetre(options) * 0.6;
    if (at.x > left + inset && at.x < options.size.width - right - inset)
        drawPrice(options, payment);
}

function drawPrice(options: PriceOptions, payment: Payment) {
    const { front, ground, route } = options;
    const { site, remaining } = payment;
    const post = drawSignPost(options, payment);
    if (!post) return true;
    const { x, y, half, depth, target, scale, edge, above } = post;
    // Soften only while covering the body. A foot brushing the top
    // of the plate at the previous purchase should leave it legible.
    const feet = front.project([options.x, options.z], options);
    const radius = readPixelsPerMetre(options);
    const clearance = Math.max(
        Math.abs(feet.x - x) - half,
        y - depth - feet.y + 0.45 * radius,
        feet.y - 1.8 * radius - y - depth,
    );
    const opacity =
        0.35 +
        0.65 * MathUtils.smoothstep(clearance, -0.35 * radius, 0.4 * radius);
    drawPayment(ground, payment);
    front.draw(site, {
        x,
        y,
        opacity,
        width: 2 * half,
        height: 2 * depth,
        signVariant: readSignVariant(site, route.market.players),
    });
    drawNumber(front, {
        x: x + (remaining < 10 ? 30 : remaining < 100 ? 36 : 42) * scale,
        y: y - 8 * scale,
        opacity,
        number: remaining,
        scale: scale * 1.14,
    });
    if (edge) return true;
    const [east, south] = marketSites[site];
    const stepOff =
        route.load.needsExit &&
        measureLength(options.x - east, options.z - south) <= buyRadius;
    if (
        stepOff ||
        (site === MarketSite.Till && route.market.started && !payment.progress)
    ) {
        const size = readScale(options.size);
        const centre = MathUtils.clamp(
            target.x,
            51 * size,
            options.size.width - 51 * size,
        );
        const y = target.y + (above ? 38 : -68) * size;
        const width = 51 * size;
        front.draw(stepOff ? Mark.Step : Mark.Stop, {
            x: centre - 24 * size,
            y,
            width,
        });
        front.draw(stepOff ? Mark.Off : Mark.Here, {
            x: centre + 24 * size,
            y,
            width,
        });
    }
    return false;
}

const freezerX = marketSpots.freezerBody[0] + freezerAxis;
const trays = [
    {
        site: MarketSite.Press,
        spot: [marketSpots.hopper[0], marketSpots.pressBody[1] + 1],
        key: "hopper",
    },
    {
        site: MarketSite.Press,
        spot: [marketSpots.spout[0], marketSpots.pressBody[1] + 1],
        key: "spout",
    },
    {
        site: MarketSite.Freezer,
        spot: [freezerX, marketSpots.freezerIn[1] + 0.8],
        key: "freezerFruit",
    },
    {
        site: MarketSite.Freezer,
        spot: [freezerX, marketSpots.freezerOut[1] - 0.6],
        key: "frozenPops",
    },
] as const;

function drawCounts(options: GuidanceOptions, counts?: ScreenMark[]) {
    const {
        front,
        size,
        route: { market },
    } = options;
    if (!isBuilt(market, MarketSite.Press)) return;
    const scale = readScale(size);
    for (const { site, spot, key } of trays) {
        if (!isBuilt(market, site) || options.risen?.includes(site) === false)
            continue;
        const count = market[key];
        // The freezer faces across the aisle. Label the far tray above
        // the lid so players can watch the pop form in the window.
        const above = key === "frozenPops";
        const at = front.project(spot, options, above ? 1.74 : 0);
        const { left, right } = options.insets ?? noInsets;
        if (at.x < left || at.x > size.width - right) continue;
        const x = MathUtils.clamp(
            at.x,
            left + 27 * scale,
            size.width - right - 27 * scale,
        );
        const offset = above ? -14 : key === "freezerFruit" ? 14 : 9;
        const y = Math.min(size.height - 12 * scale, at.y + offset * scale);
        const box = { x, y, width: 53 * scale, height: 21 * scale };
        // A tray keeps what friends filled it with after they leave.
        const room = Math.max(market.capacity, count);
        counts?.push(box);
        front.draw(Mark.Count, box);
        drawNumber(front, {
            x: x - 8 * scale,
            y,
            number: count,
            scale: 0.85 * scale,
        });
        front.draw("/", { x, y, width: 13 * scale, height: 16 * scale });
        drawNumber(front, {
            x: x + (room >= 10 ? 17 : 9) * scale,
            y,
            number: room,
            scale: 0.85 * scale,
        });
    }
}

// The register shows see-through on its plot from the start.
const plots = [MarketSite.Shelf, MarketSite.Tree];

function drawPlots({ ground, route, payment }: GuidanceOptions) {
    for (const site of plots) {
        if (site === payment?.site || isBuilt(route.market, site)) continue;
        const [x, z] = marketSites[site];
        if (site === MarketSite.Tree) {
            ground.draw(Mark.Bed, { x, y: z + 1.2, width: 2, opacity: 0.32 });
        } else {
            ground.draw(Mark.Imprint, {
                x,
                y: z - 0.28,
                width: 2.6,
                height: 1.8,
                opacity: 0.6,
            });
        }
    }
}

export function drawGuidance(options: GuidanceOptions) {
    const { ground, front, route, feedback, feedbackShare, pulse } = options;
    const { market } = route;
    const { x } = options;
    const destination = options.shown ?? findDestination(route);
    if (!isBuilt(market, MarketSite.Tree)) drawPlots(options);
    if (isBuilt(market, MarketSite.Till) && !options.isStaffed) {
        const [left, top] = marketSpots.till;
        ground.draw(Mark.Staff, {
            x: left,
            y: top,
            width: 2.3,
            height: 2,
        });
    }
    if (findNextUpgrade(market)) {
        const [x, y] = marketSpots.basket;
        ground.draw(Mark.Hut, { x, y, width: buyRadius * 2.45 });
    }
    const counts: ScreenMark[] | undefined =
        options.payment?.site === MarketSite.Picker ? [] : undefined;
    if (counts) drawCounts(options, counts);
    const edgePrice =
        options.payment &&
        drawPrice(counts ? { ...options, counts } : options, options.payment);
    const edgeAlternate =
        options.alternate && drawPrice(options, options.alternate);
    // A price held at the edge carries its own arrow.
    const isPinned =
        !!options.shown &&
        ((edgePrice && options.shown === marketSites[options.payment!.site]) ||
            (edgeAlternate &&
                options.shown === marketSites[options.alternate!.site]));
    if (options.plot) drawOptional(options, options.plot);
    if (options.runner) drawOptional(options, options.runner);
    if (!counts) drawCounts(options);
    if (destination) {
        const [left, top] = destination;
        const distance = measureLength(x - left, options.z - top);
        const isOffer =
            options.payment &&
            marketSites[options.payment.site] === destination;
        if (!isOffer && (destination !== marketSpots.till || route.collect))
            ground.draw(Mark.Pulse, {
                x: left,
                y: top,
                width: 2.48 + pulse * 0.21,
                colour: "#ffce00",
                opacity: 0.8 + pulse * 0.2,
            });
        if (
            !isPinned &&
            !(
                isOffer &&
                !options.shown &&
                (edgePrice || route.load.buying === options.payment?.site)
            ) &&
            distance > (isOffer ? buyRadius : workRadius)
        )
            drawPointer(options, destination);
    }

    if (options.preview) {
        const at = front.project(marketSpots.compost, options, 2.2);
        const centre = { x: at.x, y: at.y - 20 };
        front.draw(Mark.Preview, { ...centre, width: 28 });
        front.draw(
            options.preview === "O"
                ? Mark.Orange
                : options.preview === "P"
                  ? Mark.Pop
                  : options.preview === "J"
                    ? Mark.Bottle
                    : Mark.Lime,
            {
                ...centre,
                width: 21,
            },
        );
        front.draw(Mark.Discard, {
            x: centre.x + 10,
            y: centre.y + 9,
            width: 14,
        });
    }
    if (feedback && feedbackShare < 1) {
        const spot =
            feedback.site === MarketSite.Freezer &&
            feedback.action === MarketAction.Wrong
                ? marketSpots.freezerIn
                : feedback.site === MarketSite.Press &&
                    feedback.action === MarketAction.Wrong
                  ? marketSpots.hopper
                  : marketSites[feedback.site];
        const runner = feedback.site === MarketSite.Runner;
        const at = front.project(spot, options, runner ? 1.25 : 2.2);
        const radius = readPixelsPerMetre(options);
        const centre = {
            x: runner ? at.x - radius - 20 : at.x,
            y: runner ? at.y : at.y - 20,
            opacity: Math.min(1, (1 - feedbackShare) * 4),
        };
        front.draw(Mark.Alert, { ...centre, width: 31 });
        front.draw(
            feedback.action === MarketAction.Empty
                ? Mark.Coin
                : feedback.product === MarketProduct.Orange
                  ? Mark.Orange
                  : feedback.product === MarketProduct.Pop
                    ? Mark.Pop
                    : feedback.product === MarketProduct.Bottle
                      ? Mark.Bottle
                      : Mark.Lime,
            { ...centre, width: 22 },
        );
    }
    ground.finish(options);
    front.finish(options);
}
