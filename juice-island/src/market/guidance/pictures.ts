import { CanvasTexture, SRGBColorSpace } from "three";
import { isOrangeTree, MarketSite } from "../market";
import { drawBin, drawCoin, drawTree, drawOffer } from "./offers";
import {
    drawOrange,
    drawBottle,
    drawLime,
    drawPop,
    drawTill,
} from "../stand/pictures";

export enum Mark {
    Coin = "coin",
    Lime = "lime",
    Bottle = "bottle",
    Pop = "pop",
    Orange = "orange",
    Bed = "bed",
    Imprint = "imprint",
    Arrow = "arrow",
    Chevron = "chevron",
    Register = "register",
    Bin = "bin",
    Grove = "grove",
    Hire = "hire",
    Upgrade = "upgrade",
    Hut = "hut",
    Count = "count",
    Preview = "preview",
    Alert = "alert",
    Discard = "discard",
    Mat = "mat",
    Staff = "staff",
    Pulse = "pulse",
    Frame = "frame",
    Tick = "tick",
    Step = "step",
    Off = "off",
    Stop = "stop",
    Here = "here",
}
export type Picture = Mark | MarketSite | number | "/";
type Paint = CanvasRenderingContext2D;
type Painter = (paint: Paint) => void;

const ink = "#4a271b";
const cream = "#fff9df";
const coral = "#fa5845";

function outline(paint: Paint, colour: string) {
    paint.fillStyle = colour;
    paint.fill();
    paint.strokeStyle = ink;
    paint.lineWidth = 5;
    paint.stroke();
}

function drawArrow(paint: Paint) {
    const shape = new Path2D("M12 36H45V15L88 50 45 85V64H12Z");
    paint.lineWidth = 24;
    paint.strokeStyle = cream;
    paint.stroke(shape);
    paint.lineWidth = 15;
    paint.strokeStyle = "#321911";
    paint.stroke(shape);
    paint.fillStyle = "#ff9d00";
    paint.fill(shape);
    paint.fillStyle = "#ffe849";
    paint.fill(new Path2D("M12 36H45V15L88 50H12Z"));
}

function drawWord(paint: Paint, word: string) {
    paint.font = "900 34px system-ui, sans-serif";
    paint.textAlign = "center";
    paint.lineWidth = 11;
    paint.strokeStyle = ink;
    paint.strokeText(word, 50, 62, 87);
    paint.fillStyle = cream;
    paint.fillText(word, 50, 62, 87);
}

function drawMat(paint: Paint) {
    // A square plot never reads as the round ring under a player.
    paint.beginPath();
    paint.roundRect(4, 8, 92, 89, 24);
    paint.fillStyle = "#3a201766";
    paint.fill();
    paint.beginPath();
    paint.roundRect(4, 4, 92, 88, 24);
    paint.fillStyle = cream;
    paint.fill();
    paint.beginPath();
    paint.roundRect(11, 11, 78, 74, 18);
    paint.fillStyle = "#00797e";
    paint.fill();
    paint.beginPath();
    paint.roundRect(11, 14, 78, 71, 18);
    paint.fillStyle = "#0fa5a0";
    paint.fill();
}

function drawStaff(paint: Paint) {
    paint.beginPath();
    paint.roundRect(5, 8, 90, 84, 18);
    outline(paint, "#e85432");
    paint.setLineDash([7, 4]);
    paint.strokeStyle = cream;
    paint.lineWidth = 3;
    paint.stroke();
    paint.fillStyle = cream;
    for (const x of [35, 65]) {
        paint.beginPath();
        paint.ellipse(x, 37, 10, 16, x < 50 ? -0.17 : 0.17, 0, 2 * Math.PI);
        paint.fill();
        paint.beginPath();
        paint.arc(x, 69, 8, 0, Math.PI * 2);
        paint.fill();
    }
}

const pictures: Record<Mark, Painter> = {
    [Mark.Register]: drawTill,
    [Mark.Bin]: drawBin,
    [Mark.Grove]: drawTree,
    [Mark.Hire]: (paint) => {
        drawMat(paint);
        paint.fillStyle = cream;
        paint.beginPath();
        paint.arc(50, 38, 12, 0, Math.PI * 2);
        paint.fill();
        paint.beginPath();
        paint.roundRect(29, 54, 42, 16, [12, 12, 3, 3]);
        paint.fill();
    },
    [Mark.Hut]: (paint) => {
        drawMat(paint);
        paint.fillStyle = "#ffe968";
        paint.fill(new Path2D("M50 17L82 52H64V79H36V52H18Z"));
    },
    [Mark.Upgrade]: (paint) => {
        drawMat(paint);
        paint.strokeStyle = cream;
        paint.lineWidth = 8;
        paint.stroke(
            new Path2D("M23 43L31 68H69L77 43M23 43H77M36 43Q50 10 64 43"),
        );
    },
    [Mark.Coin]: drawCoin,
    [Mark.Lime]: drawLime,
    [Mark.Orange]: drawOrange,
    [Mark.Bottle]: drawBottle,
    [Mark.Pop]: drawPop,
    [Mark.Bed]: (paint) => {
        paint.beginPath();
        paint.arc(50, 50, 44, 0, 2 * Math.PI);
        paint.fillStyle = "#79411373";
        paint.fill();
        paint.lineWidth = 5;
        paint.strokeStyle = "#ffe8a5";
        paint.stroke();
        paint.beginPath();
        paint.arc(50, 46, 44, 0, 2 * Math.PI);
        paint.strokeStyle = "#89461e";
        paint.stroke();
        paint.lineWidth = 3;
        paint.beginPath();
        paint.arc(50, 48, 35, 0, 2 * Math.PI);
        paint.stroke();
    },
    [Mark.Imprint]: (paint) => {
        paint.beginPath();
        paint.roundRect(5, 11, 90, 78, 7);
        paint.fillStyle = "#94471b55";
        paint.fill();
        paint.lineWidth = 4;
        paint.strokeStyle = "#fff7cf";
        paint.stroke();
        paint.beginPath();
        paint.roundRect(5, 7, 90, 78, 7);
        for (const x of [27, 50, 73]) {
            paint.moveTo(x, 8);
            paint.lineTo(x, 85);
        }
        paint.strokeStyle = "#ac6026";
        paint.lineWidth = 2.5;
        paint.stroke();
        for (const x of [7, 93]) {
            for (const y of [13, 84]) {
                paint.beginPath();
                paint.ellipse(x, y, 6, 9, 0, 0, Math.PI * 2);
                paint.fillStyle = "#8b4a19";
                paint.fill();
                paint.beginPath();
                paint.ellipse(x + 0.7, y - 5, 5, 7, 0, 0, Math.PI * 2);
                paint.fillStyle = "#f7d88e";
                paint.fill();
            }
        }
    },
    [Mark.Arrow]: drawArrow,
    [Mark.Chevron]: (paint) => {
        paint.beginPath();
        paint.moveTo(18, 12);
        paint.quadraticCurveTo(14, 1, 28, 8);
        paint.lineTo(88, 42);
        paint.quadraticCurveTo(100, 50, 88, 58);
        paint.lineTo(28, 92);
        paint.quadraticCurveTo(14, 99, 18, 88);
        paint.closePath();
        outline(paint, cream);
        paint.lineWidth = 11;
        paint.stroke();
    },
    [Mark.Step]: (paint) => drawWord(paint, "Step"),
    [Mark.Off]: (paint) => drawWord(paint, "off"),
    [Mark.Stop]: (paint) => drawWord(paint, "Stop"),
    [Mark.Here]: (paint) => drawWord(paint, "here"),
    [Mark.Mat]: (paint) => {
        drawMat(paint);
        paint.translate(50, 50);
        paint.rotate(0.73);
        paint.fillStyle = cream;
        paint.fill(
            new Path2D(
                "M-24 -22H4Q21 -22 25 -7L8 -3H5V25H-6V-3H-14V-6H-18V-3H-24Z",
            ),
        );
    },
    [Mark.Staff]: drawStaff,
    [Mark.Tick]: (paint) => {
        paint.beginPath();
        paint.roundRect(1, 5, 98, 90, 20);
        outline(paint, "#ffcd38");
    },
    [Mark.Frame]: (paint) => {
        paint.beginPath();
        paint.roundRect(7, 7, 86, 86, 24);
        paint.strokeStyle = cream;
        paint.lineWidth = 11;
        paint.stroke();
    },
    [Mark.Pulse]: (paint) => {
        paint.strokeStyle = "#321911";
        paint.lineWidth = 16;
        paint.beginPath();
        paint.arc(50, 50, 42, 0, Math.PI * 2);
        paint.stroke();
        paint.strokeStyle = cream;
        paint.lineWidth = 9;
        paint.stroke();
    },

    [Mark.Count]: (paint) => {
        paint.beginPath();
        paint.roundRect(2, 5, 96, 90, 30);
        paint.fillStyle = ink;
        paint.fill();
    },
    [Mark.Preview]: (paint) => {
        paint.beginPath();
        paint.arc(50, 50, 46, 0, 2 * Math.PI);
        outline(paint, cream);
    },
    [Mark.Discard]: (paint) => {
        paint.beginPath();
        paint.arc(50, 50, 44, 0, Math.PI * 2);
        outline(paint, coral);
        paint.fillStyle = cream;
        paint.fillRect(20, 40, 60, 20);
    },
    [Mark.Alert]: (paint) => {
        paint.beginPath();
        paint.arc(50, 50, 44, 0, 2 * Math.PI);
        paint.fillStyle = cream;
        paint.fill();
        paint.lineWidth = 10;
        paint.strokeStyle = coral;
        paint.stroke();
    },
};

export const columns = 8;
const signs = [
    MarketSite.Tree,
    MarketSite.Press,
    MarketSite.Freezer,
    MarketSite.OrangeTree,
    MarketSite.OrangeBin,
    MarketSite.Picker,
    MarketSite.PopCase,
    MarketSite.Shore,
    MarketSite.Till,
    MarketSite.Shelf,
    MarketSite.Rack,
    MarketSite.Cashier,
    MarketSite.Basket,
    MarketSite.Runner,
];
const glyphs = "0123456789/";
const signCells = signs.reduce(
    (count, site) => count + 2 * (1 + readSignVariant(site, 4)),
    0,
);
export const rows = Math.ceil(
    (signCells + Object.keys(pictures).length + glyphs.length) / columns,
);
// Sharp on a phone that draws two or three pixels for each one.
const cell = 144;
export function readSignVariant(site: MarketSite, players: number) {
    if (
        site === MarketSite.Tree ||
        site === MarketSite.SecondTree ||
        isOrangeTree(site) ||
        site === MarketSite.Press ||
        site === MarketSite.Freezer
    )
        return Math.min(3, Math.max(0, players - 1));
    return 0;
}
export function paintPictures() {
    if (typeof document === "undefined") return null;
    const canvas = document.createElement("canvas");
    canvas.width = columns * cell;
    canvas.height = rows * cell;
    const paint = canvas.getContext("2d");
    if (!paint) return null;
    const cells = new Map<Picture, number>();
    // At four players both production rates reach their ceiling.
    let index = 0;
    for (const site of signs) {
        const sites =
            site === MarketSite.Tree ? [site, MarketSite.SecondTree] : [site];
        if (site === MarketSite.OrangeTree)
            sites.push(MarketSite.SecondOrangeTree, MarketSite.ThirdOrangeTree);
        if (site === MarketSite.Runner) sites.push(MarketSite.SecondRunner);
        for (const key of sites) cells.set(key, index);
        const variants = 1 + readSignVariant(site, 4);
        for (let players = 1; players <= variants; players++) {
            paint.save();
            paint.translate(
                (index % columns) * cell,
                Math.floor(index / columns) * cell,
            );
            paint.scale((cell * 2) / 112, cell / 60);
            paint.lineJoin = "round";
            drawOffer(paint, { site, players });
            paint.restore();
            index += 2;
        }
    }
    const add = (picture: Picture, draw: Painter) => {
        cells.set(picture, index);
        paint.save();
        paint.translate(
            (index % columns) * cell + 4,
            Math.floor(index / columns) * cell + 4,
        );
        paint.scale((cell - 8) / 100, (cell - 8) / 100);
        paint.lineJoin = "round";
        draw(paint);
        paint.restore();
        index++;
    };
    for (const mark of Object.values(Mark)) add(mark, pictures[mark]);
    for (const text of glyphs) {
        add(text === "/" ? text : Number(text), (context) => {
            context.font =
                '900 112px ui-rounded, "Arial Rounded MT Bold", system-ui, sans-serif';
            context.textAlign = "center";
            context.fillStyle = cream;
            context.fillText(text, 50, 90);
        });
    }
    const map = new CanvasTexture(canvas);
    map.colorSpace = SRGBColorSpace;
    return { cells, map };
}
