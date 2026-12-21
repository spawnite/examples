import { Color, Vector3 } from "three";
import type { ArenaNumbers } from "../../arena/dimensions";
import { readCurveRadius, readFlatWallTop } from "../../arena/surface";
import { readBoardRunShape, readBoardTop } from "./boardRun";
import { courtColors } from "./courtMaterials";
import { bakeBeachLight } from "../light/beachBake";
import { placePavilion, placeSign } from "../venue/FestivalRig";
import {
    measureEndStands,
    rows,
    outerRows,
    rowDepth,
    rowRise,
    aisleWidth,
    backReach,
    cheekFrame,
    cheekThickness,
} from "./standLayout";
import {
    type Point,
    surfaceMottle,
    timberGrain,
    type BoxFinish,
    palette,
    hash,
    BoxBatch,
    createEndBuilder,
} from "./standBatch";
import { addPavilion } from "./standPavilion";

/** Width of the sunlit shoulder at each exposed end of the deck. */
export const shoulderWidth = 3.5;
/** The tier lights: a warm strip along each row's front, this tall, this
 *  far under the seat, and how bright it glows. The first row's front is
 *  above the deck, whose own strip runs under the rail. */
const tierLightHeight = 0.08;
const tierLightUnder = 0.16;
const tierLightGlow = 0.33;
/** The cage's uprights, short posts that end in a low clamp on the
 *  board's rail, as the car games end theirs: metres across, and how far
 *  each reaches into the wall it stands against, so it meets the shell and their faces never
 *  fight in the depth buffer. */
const uprightWidth = 0.28;
const uprightOverlap = 0.01;
/** The bracket where an upright meets the board's top: a plate on that
 *  top, metres tall and how far it reaches past the upright on each side
 *  but the court's, then a collar over it up to `collarHeight` metres
 *  above the board, and how far it stands past. */
const plateHeight = 0.1;
const platePast = 0.13;
/** Metres the plate reaches down over the board's rail, so it grips the
 *  cap as a saddle rather than resting on its round top. */
const plateGrip = 0.12;
const collarHeight = 0.16;
const collarPast = 0.05;
/** The cap that ends each upright over its collar: metres tall and how
 *  far it stands past the upright. Kept low, since a taller block over
 *  the rail, with no glass seen above it, reads as a stub left there. */
const capHeight = 0.04;
const capPast = 0.07;
/** Metres a fitting stops short of the middle of the stretch it stands
 *  on and of the next wall's upright, so it never meets either at a
 *  narrow end or a tight corner. */
const fittingGap = 0.005;
/** How far the cheek rises past the tiers. */
const cheekRise = 0.5;
/** Metres between two seats along a row. */
const seatSpacing = 0.54;
/** The cage's steel: a painted upright and collar, and the plate and cap
 *  smoother, so each part reads apart from the board's rail beside it,
 *  and the plate darker at its foot, where it sits on the rail. */
const steel = {
    upright: { roughness: 0.6 },
    plate: { roughness: 0.32, footShade: 0.55 },
    collar: { roughness: 0.5 },
    cap: { roughness: 0.35 },
} as const satisfies Record<string, BoxFinish>;

/** A stand's back, as the world outside sees it: its panel's own glow,
 *  as the boardwalk lights it, metres between its steel columns, their
 *  width and the girts' height, and the band in the end's colour under
 *  the cap: metres under the cap's foot, tall, and its glow. */
const backGlow = 0.5;
/** Metres past the inner face of the back wall that the back's lit panel
 *  stands, and that its steel columns reach: the stand's furthest reach
 *  from the court. */
export const backPanel = 0.4;
const backColumnSpacing = 3.2;
const backColumn = 0.3;
const backGirt = 0.16;
const backBandTop = 0.25;
const backBandHeight = 0.3;
const backBandGlow = 1.2;
/** The back's bays between its columns: every other one lit this much
 *  more, so from the air the back reads in bays rather than as one slab. */
const backBayLift = 1.35;
/** The sign across the middle of each block's back, between its girts:
 *  its share of the block's width, its pale frame's width in metres, and
 *  its glow, in the end's colour, so the backs read as the arena's from
 *  the grand lap. */
const backSignShare = 0.55;
const backSignFrame = 0.12;
const backSignGlow = 0.35;
/** A small warm lamp on each column under the band, metres wide and tall,
 *  and its glow, and the metres under it that its light washes the panels
 *  this much brighter. */
const backLampSize = 0.22;
const backLampGlow = 1.6;
const backWashReach = 1.6;
const backWashLift = 1.5;
/** A pale stripe across each sign's middle, a share of its height. */
const backSignStripe = 0.16;
/** The sign's face, its end's colour mixed this far toward the panel's,
 *  so it reads as a muted sign rather than a bright plate. */
const backSignMute = 0.72;
/** Depth in the back, so it has scale from the air: metres that every
 *  other bay stands proud of the rest, short of the columns' faces, the plinth's height along its
 *  foot, and how far the cap reaches past the columns' faces, as far as
 *  their lamps. */
const backBayProud = 0.25;
const backPlinthHeight = 1.3;
const backCapPast = 0.06;
/** A stair tower where each outer block meets the middle one: metres
 *  across at most and its share of the outer block's width, the lit door
 *  at its foot, metres wide and tall, and the slit over it, metres wide,
 *  and each one's glow. */
const towerWidth = 2.6;
const towerShare = 0.4;
const towerDoorWidth = 1.1;
const towerDoorHeight = 2.3;
const towerDoorGlow = 1.1;
const towerSlitWidth = 0.3;
const towerSlitGlow = 0.7;

const shirts = ["#d5764c", "#4baad1", "#dbb571", "#466692"];
const jerseys = ["#b65364", "#d4bc9d", "#bc8959", "#47888e"];

// Friends sit together across three rows. Stagger the next group to
// avoid vertical stripes and repeat the whole pattern at both ends.
function festivalShirt(block: number, row: number, seat: number) {
    const tier = Math.floor(row / 3);
    const group = Math.floor((seat + (tier % 2) * 3) / 6);
    const colors = (block + group + tier) % 2 ? shirts : jerseys;
    return (
        colors[Math.floor(hash(block * 17 + tier, group) * colors.length)] ??
        "#92878a"
    );
}

const skins = ["#e0b896", "#c99a74", "#a8774f", "#7a5236"];

/** A seat: where a spectator's feet stand, and which way they face. */
export interface Seat {
    at: Vector3;
    facing: number;
    /** Depth beneath the canopy, from the front rail to the back wall. */
    depth: number;
    /** How early the seat fills as the density rises, 0..1: seats in a
     *  group share a low rank, so a thin crowd sits in groups. */
    rank: number;
    skin: string;
    shirt: string;
}

/** One of the cage's uprights: where it stands, and the height of the
 *  wall's flat face it stands against, which caps its fittings. */
export interface Upright {
    x: number;
    z: number;
    height: number;
}

/** The cage's uprights, each overlapping a wall's flat face by a hair, so
 *  it meets the drawn shell, beside a flat stretch that runs up to where
 *  it ends under the roof. The stretches are the shell's own, from its core:
 *  a corner cut or a top edge the curve absorbs leaves none of its own. One
 *  stands beside each end of every flat end and side stretch at a corner,
 *  none on a stretch narrower than an upright, and one on a sharp square
 *  corner. */
function placeUprights(numbers: ArenaNumbers): Upright[] {
    const { length, width, cornerCut } = numbers;
    const radius = readCurveRadius(numbers);
    const half = uprightWidth / 2;
    const out = half - uprightOverlap;
    const height = readFlatWallTop(numbers);
    if (cornerCut <= 0 && radius <= 0)
        return [-1, 1].flatMap((sx) =>
            [-1, 1].map((sz) => ({
                x: sx * (length / 2 + out),
                z: sz * (width / 2 + out),
                height,
            })),
        );
    //  The core's straight runs end where the shell's flat faces do.
    const { sideEnd, endStart } = readBoardRunShape(
        { length, width, cornerCut },
        radius,
        1,
    );
    return [-1, 1].flatMap((sx) =>
        [-1, 1].flatMap((sz) => [
            ...(endStart[1] >= uprightWidth
                ? [
                      {
                          x: sx * (length / 2 + out),
                          z: sz * (endStart[1] - half),
                          height,
                      },
                  ]
                : []),
            ...(sideEnd[0] >= uprightWidth
                ? [
                      {
                          x: sx * (sideEnd[0] - half),
                          z: sz * (width / 2 + out),
                          height,
                      },
                  ]
                : []),
        ]),
    );
}

/** Both stands' build and every seat, for `numbers`. A box's x runs
 *  from the court outward, mirrored for the other end. */
export function buildEndStands(numbers: ArenaNumbers) {
    const { length, width } = numbers;
    const batch = new BoxBatch();
    //  The uprights and their steel fittings, drawn apart from the stand
    //  without the floods' shadow map, whose soft edge breaks into a
    //  pattern on faces this small. The fittings stay darker than the
    //  cap, where the crease's shading would show its grain.
    const fittings = new BoxBatch();
    const seats: Seat[] = [];
    const stand = measureEndStands(numbers);
    const { front, total, quietTop: firstSeat } = stand;
    const blockWidth = (total - 2 * aisleWidth) / 3;
    const { wall: arcadeWall, seatsStart } = placePavilion(stand);
    const uprights = placeUprights(numbers);
    const boardTop = readBoardTop(numbers);
    for (const { x, z, height } of uprights) {
        const half = uprightWidth / 2;
        //  An axis faces the court where the upright stands past the
        //  court's edge along it, as on an end wall for x, and on a sharp
        //  square corner for both. A fitting stays flush with the upright
        //  on the court's side of such an axis, so nothing stands into
        //  the court. Along the other it grows both ways: short of the
        //  middle, where the mirrored upright's fitting grows to meet it,
        //  and short of the court's edge, where the corner's other upright
        //  stands against the next wall.
        const grow = (
            at: number,
            edge: number,
            past: number,
        ): [number, number] => {
            const out = Math.sign(at);
            const room = (gap: number) =>
                Math.max(Math.min(past, gap - fittingGap), 0);
            const facesCourt = Math.abs(at) > edge;
            const inward = facesCourt ? 0 : room(Math.abs(at) - half);
            const outward = facesCourt
                ? past
                : room(edge - uprightOverlap - Math.abs(at) - half);
            const ends = [
                at - out * (half + inward),
                at + out * (half + outward),
            ];
            return [Math.min(...ends), Math.max(...ends)];
        };
        //  Steel from the sand up, darker than the ball's white so a low
        //  ball at a far corner never sits on the palest thing behind it,
        //  under a lighter plate and cap. At the board's top a plate, then a collar clamp it,
        //  and a cap ends it, so nothing stands bare in the air above the
        //  board. Each is a section of its own in place of the upright, so
        //  no two boxes share a face to fight over in the depth buffer.
        const plateTop = Math.min(boardTop + plateHeight, height);
        const collarTop = Math.min(boardTop + collarHeight, height);
        const capTop = Math.min(collarTop + capHeight, height);
        for (const [from, to, past, hex, finish] of [
            [-0.2, boardTop - plateGrip, 0, palette.upright, steel.upright],
            [
                boardTop - plateGrip,
                plateTop,
                platePast,
                palette.plate,
                steel.plate,
            ],
            [plateTop, collarTop, collarPast, palette.collar, steel.collar],
            [collarTop, capTop, capPast, palette.plate, steel.cap],
        ] as const) {
            if (to <= from) continue;
            const [x0, x1] = grow(x, length / 2, past);
            const [z0, z1] = grow(z, width / 2, past);
            fittings.add(
                new Vector3(x0, from, z0),
                new Vector3(x1, to, z1),
                hex,
                0,
                undefined,
                finish,
            );
        }
    }
    for (const sx of [-1, 1]) {
        const end = createEndBuilder(batch, sx);
        const { box } = end;
        // Carry the beach's warm timber up to the base of each stand.
        box(
            length / 2 + 0.05,
            arcadeWall + 0.3,
            -0.2,
            0.03,
            -total / 2,
            total / 2,
            palette.walkway,
            0,
            undefined,
            { mottle: surfaceMottle },
        );
        addPavilion(stand, createEndBuilder(batch, sx, timberGrain));
        // Trade the first two rows for the concourse. The last
        // tread stays against the same back wall at the same height.
        const tread = (count: number) =>
            (front + 0.3 + count * rowDepth - seatsStart) / (count - 2);
        const rise = (count: number) => ((count - 2) * rowRise) / (count - 3);
        for (let block = 0; block < 3; block++) {
            const z0 = -total / 2 + block * (blockWidth + aisleWidth);
            const z1 = z0 + blockWidth;
            const blockRows = block === 1 ? rows : outerRows;
            for (let row = 0; row < blockRows - 2; row++) {
                const near = seatsStart + row * tread(blockRows);
                const seatY = firstSeat + rowRise + row * rise(blockRows);
                if (row > 0)
                    box(
                        near - 0.02,
                        near + 0.01,
                        seatY - tierLightUnder - tierLightHeight,
                        seatY - tierLightUnder,
                        z0 + 0.1,
                        z1 - 0.1,
                        palette.riserLight,
                        tierLightGlow,
                    );
                box(
                    near,
                    near + tread(blockRows),
                    firstSeat,
                    seatY - 0.08,
                    z0,
                    z1,
                    palette.riser,
                    0,
                    {
                        step: (y) =>
                            (y - (seatY - 0.08)) / rise(blockRows) + 0.64,
                    },
                );
                box(
                    near + 0.05,
                    near + 0.45,
                    seatY - 0.08,
                    seatY,
                    z0,
                    z1,
                    block === 1 ? palette.plank : palette.outerPlank,
                );
                const count = Math.floor(blockWidth / seatSpacing);
                const depth = row / (blockRows - 3);
                // Stagger neighbouring rows by nearly half a seat. Vary how
                // far each group spreads out towards the side rail.
                const pitch = blockWidth / Math.max(1, count);
                const shift = row % 2 ? 0.22 : -0.22;
                const margin = Math.min(
                    blockWidth * 0.34,
                    0.65 + 2.45 * hash(row + 11, block + 2),
                );
                const offset = Math.floor(hash(row, block + 8) * 7);
                for (let seat = 0; seat < count; seat++) {
                    const z = z0 + (seat + 0.5 + shift) * pitch;
                    if (Math.abs(z) > total / 2 - margin) continue;
                    const id = block * 97 + row * 29 + seat;
                    const group = Math.floor((seat + offset) / 7);
                    // Leave one or two places between groups. On a small
                    // court a short row is one group in its own right.
                    const gap =
                        count >= 6 &&
                        (seat + offset) % 7 <
                            1 + Math.floor(1.5 * hash(group, row + block)) &&
                        hash(group + 7, row + block) <
                            (block === 1 ? 0.52 : 0.7) + depth * 0.23;
                    const rank = gap
                        ? 0.62 + 0.37 * hash(id, 2)
                        : 0.02 +
                          0.35 * hash(31 + block * 7 + row, group) +
                          0.08 * hash(id, 1) +
                          0.08 * depth +
                          (block === 1 ? 0 : 0.065);
                    seats.push({
                        at: new Vector3(sx * (near + 0.3), seatY, z),
                        facing: sx,
                        depth,
                        rank,
                        shirt: festivalShirt(block, row, seat),
                        skin:
                            skins[Math.floor(hash(id, 5) * skins.length)] ??
                            "#c99a74",
                    });
                }
            }
            // The next step hides all but the top of the riser. Give that
            // face a deep shade and leave the tread in warm skylight.
            if (block < 2)
                for (let step = 0; step < (rows - 2) * 3; step++) {
                    const near = seatsStart + step * (tread(rows) / 3);
                    const height = ((rows - 1) * rowRise) / ((rows - 2) * 3);
                    const y = firstSeat + (step + 1) * height;
                    box(
                        near,
                        near + tread(rows) / 3,
                        firstSeat,
                        y,
                        z1,
                        z1 + aisleWidth,
                        palette.aisle,
                        0,
                        { step: (at) => (at - y) / height + 0.45 },
                    );
                }
        }
        //  A cheek closes each end of the stand, stepped up with the
        //  outer block's tiers, each step a cheek's rise over its row, to
        //  a pier past its back wall's cap, framed in the trim along its
        //  front. A continuous timber board and handrail follow the pitch.
        {
            const wall = front + 0.3 + outerRows * rowDepth;
            const capTop = firstSeat + (outerRows - 1) * rowRise + 0.85;
            const stepTop = (row: number) =>
                firstSeat + rowRise + row * rise(outerRows) + cheekRise;
            for (const side of [-1, 1]) {
                const inner = (side * total) / 2;
                const outer = inner + side * cheekThickness;
                const z = (inner + outer) / 2;
                const last = outerRows - 3;
                const joint = (row: number, lift: number): Point => [
                    seatsStart + row * tread(outerRows),
                    stepTop(row) + lift,
                    z,
                ];
                // Cover the noses of the steps, then carry the rail on
                // short uprights from the front pier to the back cap.
                end.beam({
                    from: joint(0, 0.02),
                    to: joint(last, 0.02),
                    width: 0.55,
                    thickness: cheekThickness + 0.06,
                    color: palette.trim,
                });
                for (let row = 0; row <= last; row += 2)
                    end.beam({
                        from: joint(row, 0.12),
                        to: joint(row, 0.74),
                        width: 0.11,
                        color: palette.back,
                    });
                end.beam({
                    from: joint(0, 0.74),
                    to: joint(last, 0.74),
                    width: 0.15,
                    color: palette.plank,
                });
                const z0 = Math.min(inner, outer);
                const z1 = Math.max(inner, outer);
                for (let row = 0; row < outerRows - 2; row++)
                    box(
                        seatsStart + row * tread(outerRows),
                        row === outerRows - 3
                            ? wall - 0.1
                            : seatsStart + (row + 1) * tread(outerRows),
                        firstSeat,
                        stepTop(row),
                        z0,
                        z1,
                        palette.cheek,
                        0,
                        {
                            step: (y) => (y - stepTop(row)) / rowRise + 1,
                        },
                    );
                box(
                    wall - 0.1,
                    wall + 0.5,
                    -0.2,
                    capTop + cheekFrame,
                    z0,
                    z1,
                    palette.cheek,
                );
                box(
                    seatsStart - 0.02,
                    seatsStart + cheekFrame,
                    firstSeat,
                    stepTop(0) + cheekFrame,
                    z0 - 0.02,
                    z1 + 0.02,
                    palette.trim,
                );
            }
        }
        //  Each block's back wall behind its last row, highest behind the
        //  middle block, with a timber cap.
        const middleWall = front + 0.3 + rows * rowDepth;
        for (let block = 0; block < 3; block++) {
            const blockRows = block === 1 ? rows : outerRows;
            const z0 = -total / 2 + block * (blockWidth + aisleWidth);
            const z1 = z0 + blockWidth;
            //  The middle block's wall closes both aisles, whose stairs
            //  climb beside it to its last row.
            const aisles = block === 1 ? aisleWidth : 0;
            const wall = front + 0.3 + blockRows * rowDepth;
            const height = firstSeat + (blockRows - 1) * rowRise + 0.52;
            // The raised centre carries the painted board. Leave sky
            // behind the groups at either side of it.
            if (block === 1) {
                const sign = placeSign(stand);
                const half = sign.width / 2;
                const sill = height + 0.15;
                const eave = sign.y - sign.height / 2;
                // A shaded commentary booth under the sign. Its canopy
                // projects over the glazing, leaving a dark brow above it.
                const ceiling = eave - 0.22;
                box(wall, wall + 0.4, sill, ceiling, -half, half, palette.back);
                box(
                    wall - 0.62,
                    wall + 0.42,
                    ceiling,
                    eave,
                    -half - 0.24,
                    half + 0.24,
                    palette.trim,
                    0,
                    { under: true },
                );
                for (const pane of [-1, 0, 1]) {
                    const center = (pane * half * 2) / 3;
                    const span = half * 0.29;
                    box(
                        wall - 0.05,
                        wall,
                        sill + 0.13,
                        ceiling - 0.13,
                        center - span,
                        center + span,
                        pane === 0 ? "#544341" : "#aa7451",
                        pane === 0 ? 0 : 0.46,
                        {},
                        { footShade: 0.35 },
                    );
                }
            }
            box(
                wall,
                wall + 0.4,
                -0.2,
                height,
                z0 - aisles,
                z1 + aisles,
                palette.back,
            );
            //  The cap, out past the columns' faces, so from the air its
            //  lit top and the shade under it outline the back.
            box(
                wall - 0.1,
                wall + backReach + backCapPast,
                height,
                height + 0.15,
                z0 - aisles,
                z1 + aisles,
                palette.cap,
            );
            //  Its back, as the world outside sees it: bays between steel
            //  columns, every other bay lit a step more and standing proud
            //  of the rest, two girts across the bays set back, a plinth
            //  along its foot, a muted sign in the end's colour, a small
            //  lamp on each column and a band in the end's colour lit under
            //  the cap. Each outer block gives its inner end to a stair
            //  tower against the middle block.
            const back = wall + backPanel;
            const tower =
                block === 1 ? 0 : Math.min(towerWidth, blockWidth * towerShare);
            const from = z0 - aisles + (block === 2 ? tower : 0);
            const to = z1 + aisles - (block === 0 ? tower : 0);
            const endColor = sx > 0 ? courtColors.blue : courtColors.orange;
            const signColor = `#${new Color(endColor)
                .lerp(new Color(palette.back), backSignMute)
                .getHexString()}`;
            const columns = Math.max(
                2,
                Math.round((to - from) / backColumnSpacing) + 1,
            );
            const columnAt = (column: number) =>
                from +
                backColumn / 2 +
                ((to - from - backColumn) * column) / (columns - 1);
            const lampTop = height - backBandTop - backBandHeight - 0.15;
            const washFrom = Math.max(lampTop - backWashReach, 0);
            for (let bay = 0; bay + 1 < columns; bay++) {
                const isProud = bay % 2 === 1;
                const glow = isProud ? backGlow * backBayLift : backGlow;
                const face = back + (isProud ? backBayProud : 0.02);
                const bay0 = Math.max(columnAt(bay), from + 0.1);
                const bay1 = Math.min(columnAt(bay + 1), to - 0.1);
                box(back, face, 0, washFrom, bay0, bay1, palette.back, glow);
                box(
                    back,
                    face,
                    washFrom,
                    height - 0.1,
                    bay0,
                    bay1,
                    palette.back,
                    glow * backWashLift,
                );
            }
            for (const share of [1 / 3, 2 / 3])
                box(
                    back + 0.02,
                    back + 0.14,
                    height * share - backGirt / 2,
                    height * share + backGirt / 2,
                    from,
                    to,
                    palette.kick,
                );
            const signMiddle = (from + to) / 2;
            const signHalf = ((to - from) * backSignShare) / 2;
            const signBottom = height / 3 + backGirt;
            const signTop = (height * 2) / 3 - backGirt;
            //  Hung on the columns' outer faces where it spans one, so no
            //  column cuts it, and on its bay's face where it spans none.
            const spansColumn = Array.from({ length: columns }, (_, column) =>
                columnAt(column),
            ).some(
                (zc) =>
                    zc + backColumn / 2 > signMiddle - signHalf &&
                    zc - backColumn / 2 < signMiddle + signHalf,
            );
            let signBay = 0;
            while (signBay + 2 < columns && columnAt(signBay + 1) <= signMiddle)
                signBay++;
            const sign = spansColumn
                ? wall + backReach
                : back + (signBay % 2 === 1 ? backBayProud : 0.02);
            box(
                sign,
                sign + 0.03,
                signBottom,
                signTop,
                signMiddle - signHalf,
                signMiddle + signHalf,
                palette.kick,
            );
            box(
                sign + 0.03,
                sign + 0.05,
                signBottom + backSignFrame,
                signTop - backSignFrame,
                signMiddle - signHalf + backSignFrame,
                signMiddle + signHalf - backSignFrame,
                signColor,
                backSignGlow,
            );
            const stripeHalf =
                ((signTop - signBottom - backSignFrame * 2) * backSignStripe) /
                2;
            box(
                sign + 0.05,
                sign + 0.06,
                (signBottom + signTop) / 2 - stripeHalf,
                (signBottom + signTop) / 2 + stripeHalf,
                signMiddle - signHalf + backSignFrame,
                signMiddle + signHalf - backSignFrame,
                palette.cap,
                backSignGlow,
            );
            for (let column = 0; column < columns; column++) {
                const zc = columnAt(column);
                box(
                    back + 0.02,
                    wall + backReach,
                    -0.2,
                    height,
                    zc - backColumn / 2,
                    zc + backColumn / 2,
                    palette.upright,
                    0,
                    {},
                    steel.upright,
                );
                box(
                    wall + backReach,
                    wall + backReach + 0.06,
                    lampTop - backLampSize,
                    lampTop,
                    zc - backLampSize / 2,
                    zc + backLampSize / 2,
                    palette.tierLight,
                    backLampGlow,
                );
            }
            //  The plinth, a little past the columns' faces so it covers
            //  their feet.
            box(
                back,
                wall + backReach + 0.04,
                -0.2,
                backPlinthHeight,
                from,
                to,
                palette.kick,
                backGlow,
            );
            box(
                back + 0.14,
                back + 0.18,
                height - backBandTop - backBandHeight,
                height - backBandTop,
                from + backColumn,
                to - backColumn,
                endColor,
                backBandGlow,
            );
            if (tower === 0) continue;
            //  The stair tower: from the outer block's back out to the
            //  middle block's columns, as high as the outer block, with a
            //  lit door at its foot and a lit slit over it.
            const towerStart = block === 0 ? z1 - tower : z0;
            const towerEnd = towerStart + tower;
            const towerFace = middleWall + backReach;
            box(
                wall + 0.4,
                towerFace,
                -0.2,
                height,
                towerStart,
                towerEnd,
                palette.back,
                backGlow,
            );
            box(
                wall + 0.3,
                towerFace + backCapPast,
                height,
                height + 0.15,
                towerStart - 0.1,
                towerEnd + 0.1,
                palette.cap,
            );
            const towerMiddle = (towerStart + towerEnd) / 2;
            //  Fitted to a narrow tower, a little in from its edges.
            const doorHalf =
                Math.max(Math.min(towerDoorWidth, tower - 0.3), 0.1) / 2;
            const slitHalf =
                Math.max(Math.min(towerSlitWidth, tower - 0.3), 0.1) / 2;
            box(
                towerFace,
                towerFace + 0.03,
                0,
                towerDoorHeight,
                towerMiddle - doorHalf,
                towerMiddle + doorHalf,
                palette.tierLight,
                towerDoorGlow,
            );
            box(
                towerFace,
                towerFace + 0.03,
                towerDoorHeight + 0.8,
                height - 0.8,
                towerMiddle - slitHalf,
                towerMiddle + slitHalf,
                palette.tierLight,
                towerSlitGlow,
            );
        }
    }
    return {
        geometry: bakeBeachLight(batch.build(), [], batch.gains),
        fittings: bakeBeachLight(fittings.build(), [], fittings.gains),
        seats,
        uprights,
    };
}
