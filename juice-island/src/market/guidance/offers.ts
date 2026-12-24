import {
    isOrangeTree,
    isHire,
    MarketSite,
    marketFactor,
    pressSeconds,
    freezerSeconds,
} from "../market";
import {
    drawOrange,
    drawBottle,
    drawLime,
    drawTill,
    drawPop,
} from "../stand/pictures";

type Paint = CanvasRenderingContext2D;
type Painter = (paint: Paint) => void;
const ink = "#47281c";
const cream = "#fff1ce";
const cane = "#ffbf56";
const lagoon = "#008b8c";
const coral = "#ef5538";

function fill(paint: Paint, colour: string) {
    paint.fillStyle = colour;
    paint.fill();
    paint.lineWidth = 5;
    paint.strokeStyle = ink;
    paint.stroke();
}

interface InsetOptions {
    picture: Painter;
    x: number;
    y: number;
    size: number;
}

function inset(paint: Paint, { picture, x, y, size }: InsetOptions) {
    paint.save();
    paint.translate(x, y);
    paint.scale(size / 100, size / 100);
    picture(paint);
    paint.restore();
}

export function drawCoin(paint: Paint) {
    paint.beginPath();
    paint.arc(50, 50, 46, 0, Math.PI * 2);
    fill(paint, "#de7b0a");
    paint.beginPath();
    paint.arc(50, 45, 38, 0, Math.PI * 2);
    paint.fillStyle = "#ffcb35";
    paint.fill();
    paint.fillStyle = "#a65c29";
    paint.fill(
        new Path2D(
            "M50 15L60 34 82 37 66 53 70 75 50 65 30 75 34 53 18 37 40 34Z",
        ),
    );
    paint.fillStyle = cream;
    paint.beginPath();
    paint.ellipse(29, 23, 12, 5, -0.7, 0, Math.PI * 2);
    paint.fill();
}

export function drawTree(paint: Paint, colour = "#d3f537") {
    paint.beginPath();
    paint.roundRect(42, 48, 16, 45, 5);
    fill(paint, cane);
    paint.beginPath();
    paint.moveTo(51, 69);
    paint.bezierCurveTo(-3, 87, -4, 29, 25, 24);
    paint.bezierCurveTo(34, -2, 69, 0, 75, 25);
    paint.bezierCurveTo(106, 32, 96, 87, 51, 69);
    fill(paint, "#217449");
    paint.fillStyle = "#5cbc39";
    paint.beginPath();
    paint.ellipse(42, 32, 27, 17, -0.45, 0, Math.PI * 2);
    paint.fill();
    for (const [x, y] of [
        [30, 49],
        [57, 28],
        [68, 56],
    ]) {
        paint.beginPath();
        paint.arc(x, y, 11, 0, Math.PI * 2);
        fill(paint, colour);
    }
}

function drawShore(paint: Paint) {
    paint.beginPath();
    paint.ellipse(50, 70, 47, 20, 0, 0, Math.PI * 2);
    fill(paint, lagoon);
    paint.beginPath();
    paint.ellipse(50, 61, 38, 19, 0, 0, Math.PI * 2);
    fill(paint, cane);
    paint.fill(new Path2D("M47 60L52 27H41L33 60Z"));
    paint.fillStyle = "#188451";
    paint.fill(
        new Path2D(
            "M46 26Q19 10 6 40L34 32Q25 40 29 52L48 33Q66 31 78 48Q81 34 66 28L94 32Q78 10 55 20Q49 4 27 7Z",
        ),
    );
}

function drawDisplay(paint: Paint, picture: Painter) {
    const bottles = picture !== drawLime;
    paint.beginPath();
    paint.roundRect(11, 36, 78, 56, 6);
    fill(paint, cane);
    paint.fillStyle = ink;
    paint.fillRect(12, 76, 76, 5);
    for (const x of [1, 35]) {
        inset(paint, {
            picture,
            x: x + (bottles ? 3 : 7),
            y: bottles ? 0 : 8,
            size: bottles ? 60 : 51,
        });
    }
    paint.beginPath();
    paint.roundRect(4, 49, 92, 19, 5);
    fill(paint, bottles ? lagoon : "#8acc2d");
    paint.fillStyle = cream;
    paint.fillRect(13, 54, 74, 4);
}

export function drawBin(paint: Paint) {
    drawDisplay(paint, drawLime);
}

function drawPress(paint: Paint) {
    paint.beginPath();
    paint.roundRect(6, 66, 88, 24, 7);
    fill(paint, lagoon);
    paint.beginPath();
    paint.moveTo(39, 28);
    paint.bezierCurveTo(39, -4, 83, 1, 83, 26);
    paint.lineTo(70, 26);
    paint.bezierCurveTo(69, 17, 54, 15, 54, 28);
    paint.closePath();
    fill(paint, cane);
    paint.beginPath();
    paint.roundRect(14, 26, 40, 50, 8);
    fill(paint, lagoon);
    paint.beginPath();
    paint.roundRect(7, 12, 53, 17, 6);
    fill(paint, cane);
    inset(paint, { picture: drawLime, x: 13, y: 31, size: 43 });
    inset(paint, { picture: drawBottle, x: 46, y: 23, size: 60 });
}

function drawBasket(paint: Paint) {
    paint.beginPath();
    paint.moveTo(9, 39);
    paint.lineTo(91, 39);
    paint.lineTo(81, 86);
    paint.lineTo(19, 86);
    paint.closePath();
    fill(paint, lagoon);
    paint.beginPath();
    paint.roundRect(4, 30, 92, 17, 6);
    fill(paint, cane);
    paint.fillStyle = "#72ede0";
    for (const x of [30, 47, 64]) paint.fillRect(x, 55, 6, 20);
}

function drawWorker(paint: Paint, site: MarketSite) {
    const upgrade = site === MarketSite.Basket;
    const runner = site === MarketSite.Runner;
    const cap = runner || upgrade ? "#ffc42d" : coral;
    const skin = runner ? "#b96936" : "#ffbc7d";
    if (runner) {
        paint.fillStyle = ink;
        paint.fillRect(2, 40, 18, 6);
        paint.fillRect(9, 54, 14, 6);
        paint.fill(new Path2D("M36 76L12 83 9 73 3 74 7 95 47 89Z"));
    }
    paint.beginPath();
    paint.roundRect(20, 53, 57, 39, 16);
    fill(paint, upgrade ? cream : lagoon);
    paint.beginPath();
    paint.roundRect(19, 12, 58, 49, 22);
    fill(paint, skin);
    paint.fillStyle = ink;
    for (const x of [39, 60]) {
        paint.beginPath();
        paint.ellipse(x, 41, 3.5, 5, 0, 0, Math.PI * 2);
        paint.fill();
    }
    paint.beginPath();
    paint.moveTo(18, 29);
    paint.bezierCurveTo(16, -4, 71, -6, 76, 27);
    paint.closePath();
    fill(paint, cap);
    paint.beginPath();
    paint.roundRect(upgrade ? 5 : 17, 21, upgrade ? 86 : 73, 11, 5);
    fill(paint, upgrade ? "#53b8e7" : cap);
    paint.fillStyle = cream;
    paint.fillRect(36, 11, 18, 5);
    if (upgrade) {
        inset(paint, { picture: drawBasket, x: 9, y: 30, size: 82 });
    } else if (site === MarketSite.Picker) {
        inset(paint, { picture: drawTree, x: 42, y: 43, size: 59 });
    } else if (runner) {
        inset(paint, { picture: drawBin, x: 43, y: 47, size: 55 });
    } else {
        inset(paint, { picture: drawTill, x: 44, y: 46, size: 54 });
    }
}

/** What a sign and the upgrade board call each place for sale. */
export const siteNames = {
    [MarketSite.OrangeBin]: "Orange stand",
    [MarketSite.Picker]: "Fruit picker",
    [MarketSite.SecondRunner]: "Shelf stocker",
    [MarketSite.Shore]: "East shore",
    [MarketSite.PopCase]: "Ice pop stand",
    [MarketSite.Till]: "Checkout",
    [MarketSite.Shelf]: "Lime stand",
    [MarketSite.SecondTree]: "Lime tree",
    [MarketSite.Press]: "Juice press",
    [MarketSite.Cashier]: "Cashier",
    [MarketSite.Rack]: "Juice stand",
    [MarketSite.Basket]: "Bigger tray",
    [MarketSite.Runner]: "Shelf stocker",
};
const illustrations: Record<MarketSite, Painter> = {
    [MarketSite.OrangeBin]: (paint) => drawDisplay(paint, drawOrange),
    [MarketSite.OrangeTree]: (paint) => drawTree(paint, "#ff9221"),
    [MarketSite.SecondOrangeTree]: (paint) => drawTree(paint, "#ff9221"),
    [MarketSite.ThirdOrangeTree]: (paint) => drawTree(paint, "#ff9221"),
    [MarketSite.Picker]: (paint) => drawWorker(paint, MarketSite.Picker),
    [MarketSite.SecondRunner]: (paint) => drawWorker(paint, MarketSite.Runner),
    [MarketSite.Shore]: drawShore,
    [MarketSite.PopCase]: (paint) => drawDisplay(paint, drawPop),
    [MarketSite.Freezer]: drawPop,
    [MarketSite.Till]: drawTill,
    [MarketSite.Shelf]: drawBin,
    [MarketSite.Tree]: drawTree,
    [MarketSite.SecondTree]: drawTree,
    [MarketSite.Rack]: (paint) => drawDisplay(paint, drawBottle),
    [MarketSite.Press]: drawPress,
    [MarketSite.Runner]: (paint) => drawWorker(paint, MarketSite.Runner),
    [MarketSite.Cashier]: (paint) => drawWorker(paint, MarketSite.Cashier),
    [MarketSite.Basket]: (paint) => drawWorker(paint, MarketSite.Basket),
};

const format = new Intl.NumberFormat("en", { maximumFractionDigits: 2 });
interface OfferOptions {
    site: MarketSite;
    players: number;
}

export function drawOffer(paint: Paint, { site, players }: OfferOptions) {
    paint.beginPath();
    paint.roundRect(2, 5, 108, 53, 11);
    paint.lineWidth = 2.4;
    paint.strokeStyle = ink;
    paint.fillStyle = "#a65c29";
    paint.fill();
    paint.stroke();
    paint.beginPath();
    paint.roundRect(4, 6, 104, 48, 9);
    paint.fillStyle = cream;
    paint.fill();
    paint.beginPath();
    paint.roundRect(6, 8, 100, 27, 9);
    paint.fillStyle = "#00585b";
    paint.fill();
    paint.beginPath();
    paint.arc(26, 19.3, 18.4, 0, Math.PI * 2);
    paint.fillStyle = isHire(site)
        ? "#ffac84"
        : site === MarketSite.Basket
          ? "#ffda6a"
          : "#9aede2";
    paint.fill();
    paint.lineWidth = 1.7;
    paint.strokeStyle = ink;
    paint.stroke();
    inset(paint, { picture: illustrations[site], x: 8, y: 1, size: 36 });
    inset(paint, { picture: drawCoin, x: 49, y: 10, size: 23 });
    paint.font =
        '900 14.5px "Baloo 2",ui-rounded,"SF Pro Rounded",Nunito,"Arial Rounded MT Bold",Arial,sans-serif';
    paint.textAlign = "center";
    paint.fillStyle = ink;
    paint.lineWidth = 0.38;
    paint.strokeStyle = ink;
    const caption = (text: string, width: number) => {
        const x = 7 + width / 2;
        paint.strokeText(text, x, 50, width);
        paint.fillText(text, x, 50, width);
    };
    if (
        isOrangeTree(site) ||
        site === MarketSite.Tree ||
        site === MarketSite.SecondTree ||
        site === MarketSite.Press ||
        site === MarketSite.Freezer
    ) {
        const press = site === MarketSite.Press;
        const freezer = site === MarketSite.Freezer;
        const rate =
            (press ? 60 / pressSeconds : freezer ? 60 / freezerSeconds : 16) *
            marketFactor(players);
        caption("Up to " + format.format(rate) + "/min", 81);
        inset(paint, {
            picture: press
                ? drawBottle
                : freezer
                  ? drawPop
                  : site === MarketSite.Tree || site === MarketSite.SecondTree
                    ? drawLime
                    : drawOrange,
            x: 89,
            y: 36,
            size: 18,
        });
    } else {
        caption(siteNames[site], 98);
    }
}
