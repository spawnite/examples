import { BufferAttribute, BufferGeometry, Vector3 } from "three";
import {
    empowerSwing,
    findSwing,
    SwingName,
    swings,
    swordBlade,
    type Swing,
} from "../swordplay";

/** Points along each slash's length. */
export const ribbonPoints = 24;

/** Places a slash's middle at `t`, 0 at its tail to 1 at its leading
 *  edge, and the way across it toward its bright outer edge. */
type PlaceRibbon = (t: number, middle: Vector3, out: Vector3) => void;

const middle = new Vector3();
const out = new Vector3();

/** A slash as a ribbon `thickness` across at its widest: a crescent
 *  pointed at both ends, widest near its leading edge, bright along its
 *  outer edge there and fading toward its tail, as Hades draws its
 *  blade's arcs. Its colours are its brightness, for additive blending.
 *  Several places draw a crescent each, in the order they grow. */
export function drawRibbon(
    place: PlaceRibbon | readonly PlaceRibbon[],
    thickness: number,
) {
    const places = Array.isArray(place) ? place : [place];
    const positions = new Float32Array(places.length * ribbonPoints * 6);
    const colors = new Float32Array(places.length * ribbonPoints * 6);
    //  A drawn strip lies along it: u from its tail to its leading edge,
    //  v from its inner edge to its outer, kept off the strip's own edge
    //  rows so a strip above or below never shows.
    const uvs = new Float32Array(places.length * ribbonPoints * 4);
    const indices: number[] = [];
    for (let index = 0; index < places.length * ribbonPoints; index += 1) {
        const point = index % ribbonPoints;
        const t = point / (ribbonPoints - 1);
        places[Math.floor(index / ribbonPoints)](t, middle, out);
        const half = (thickness * Math.sin(Math.PI * t ** 1.8)) / 2;
        const bright = t ** 1.4;
        middle
            .clone()
            .addScaledVector(out, half)
            .toArray(positions, index * 6);
        middle
            .clone()
            .addScaledVector(out, -half)
            .toArray(positions, index * 6 + 3);
        colors.fill(bright, index * 6, index * 6 + 3);
        colors.fill(bright * 0.15, index * 6 + 3, index * 6 + 6);
        uvs.set([t, 0.97, t, 0.03], index * 4);
        if (point > 0) {
            const at = index * 2;
            indices.push(at - 2, at - 1, at, at - 1, at + 1, at);
        }
    }
    return new BufferGeometry()
        .setAttribute("position", new BufferAttribute(positions, 3))
        .setAttribute("color", new BufferAttribute(colors, 3))
        .setAttribute("uv", new BufferAttribute(uvs, 2))
        .setIndex(indices);
}

/** The diagonal's tilt off the ground, from the right shoulder down
 *  to the left hip, and how high its middle rides: its low end grazes the
 *  ground and its high end stands over the head. */
const diagonalTilt = 35 * (Math.PI / 180);
const diagonalLift = 0.45;
/** The way across the diagonal's crescent, the swinger's right and up. */
const diagonalSide = new Vector3(
    Math.cos(diagonalTilt),
    0,
    Math.sin(diagonalTilt),
);

/** The diagonal's middle at `t`, from its high end at 0 to its low end at
 *  1, and the way out from its middle, into `out`. It passes in front of
 *  the swinger at `ahead`, `radius` metres out. */
export function placeDiagonal(
    t: number,
    at: Vector3,
    across: Vector3,
    ahead: number,
    radius: number,
) {
    const swing = findSwing(SwingName.Diagonal) ?? swings[0];
    const angle = Math.PI / 2 + (t - ahead) * swing.arcRadians;
    across.copy(diagonalSide).multiplyScalar(Math.cos(angle));
    across.y += Math.sin(angle);
    at.copy(across).multiplyScalar(radius);
    at.z += diagonalLift;
}

/** The rising diagonal's middle at `t`, from its low end on the sword
 *  side to its high end on the other: the diagonal's path mirrored and
 *  run backward, so the two cross. */
function placeRisingDiagonal(
    t: number,
    at: Vector3,
    across: Vector3,
    ahead: number,
    radius: number,
) {
    placeDiagonal(1 - t, at, across, 1 - ahead, radius);
    at.x = -at.x;
    across.x = -across.x;
}

/** Where the cross cut's two crescents pass in front, near their widest,
 *  so they cross in an X rather than meet at their ends. */
const crossAhead = 0.65;

/** -1 to mirror the diagonal's crescent across its aim, so its high end
 *  lies on the side away from the camera: tilted up toward the camera, at
 *  about the camera's own pitch, it shows edge on as a thin line. */
export function readDiagonalSide(aimX: number) {
    //  The swinger's right, (-aimZ, aimX), faces the camera when aimX > 0.
    return aimX > 0 ? -1 : 1;
}

/** The rising diagonal's mirror: its high end lies on the swinger's left,
 *  so side on it keeps away from the camera as the diagonal's does, and
 *  facing up or down it crosses the diagonal's. */
export const readRisingSide = (aimX: number, aimZ: number) =>
    Math.abs(aimX) >= Math.abs(aimZ) ? -readDiagonalSide(aimX) : 1;

//  Each swing's slash, made once, pointing along local +y, which the view
//  turns to the aim, with local +x the swinger's right and +z up: the
//  sweep a wide crescent on the ground from left to right, the chop one
//  standing over the head down to the ground ahead, and the diagonal a
//  wider one tilted from high on the right to low on the left, the rising
//  diagonal's from low on the right to high on the left, and the cross
//  cut's both, crossing. The running cut's, the spin's and the plunge's
//  lie on the ground across their arcs, the spin's and the plunge's a
//  whole ring.
/** A slash's width and its middle's radius, as shares of the blade's. */
export interface SlashShape {
    thickness: number;
    radius: number;
}

const reached = { ...swings[0] };

/** One swing's slash in `shape` at combo `level`, in metres: at its
 *  widest it spans the sword's guard to its tip, past the tip by the reach
 *  an empowered move adds, so the arc lies on the blade. */
export function drawSlash(
    swing: Swing,
    { thickness, radius }: SlashShape,
    level = 0,
) {
    const reach =
        swordBlade.tipMetres +
        empowerSwing(swing, swing.isHeavy ? level : 0, reached).reach -
        swing.reach;
    const guard = swordBlade.guardMetres;
    const middle = ((guard + reach) / 2) * radius;
    const width = (reach - guard) * thickness;
    if (swing.name === SwingName.Diagonal)
        return drawRibbon(
            (t, at, across) => placeDiagonal(t, at, across, 0.5, middle),
            width,
        );
    if (swing.name === SwingName.RisingDiagonal)
        return drawRibbon(
            (t, at, across) => placeRisingDiagonal(t, at, across, 0.5, middle),
            width,
        );
    if (swing.name === SwingName.CrossCut)
        return drawRibbon(
            [
                (t, at, across) =>
                    placeDiagonal(t, at, across, crossAhead, middle),
                (t, at, across) =>
                    placeRisingDiagonal(t, at, across, crossAhead, middle),
            ],
            width,
        );
    //  A thrust draws a thin straight streak along the blade, guard to tip.
    if (swing.name === SwingName.Thrust)
        return drawRibbon((t, at, across) => {
            across.set(1, 0, 0);
            at.set(0, guard + (reach - guard) * t, 0);
        }, 0.14 * thickness);
    if (swing.name === SwingName.Chop)
        return drawRibbon((t, at, across) => {
            const angle = (110 - t * 130) * (Math.PI / 180);
            across.set(0, Math.cos(angle), Math.sin(angle));
            at.copy(across).multiplyScalar(middle);
        }, width);
    return drawRibbon((t, at, across) => {
        const angle = Math.PI / 2 + swing.arcRadians / 2 - t * swing.arcRadians;
        across.set(Math.cos(angle), Math.sin(angle), 0);
        at.copy(across).multiplyScalar(middle);
    }, width);
}

export const slashGeometries = swings.map((swing) =>
    drawSlash(swing, { thickness: 1, radius: 1 }),
);

//  The slash's looks, one for each strip of slash-strips.png in order,
//  which the swing count takes in turn: a blade, thin speed lines out
//  wide, and a thick feathered edge drawn in close.
export const slashShapes: readonly SlashShape[] = [
    { thickness: 0.8, radius: 1 },
    { thickness: 0.6, radius: 1.06 },
    { thickness: 0.95, radius: 0.92 },
];
