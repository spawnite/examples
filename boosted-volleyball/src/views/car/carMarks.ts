import {
    Color,
    type ColorRepresentation,
    type MeshStandardMaterial,
    type Object3D,
    type Texture,
} from "three";
import {
    attribute,
    float,
    luminance,
    objectGroup,
    select,
    texture,
    uniform,
    uv,
    vec2,
    vec4,
} from "three/tsl";
import type { Node } from "three/webgpu";
import type { ScalarUniform } from "./carShadow";

//  The rally buggy's marks: the slash's band and the door number's two
//  digits, which the decal sheet draws white and the game tints by the
//  player's paint. The build flags their corners in `_mark`
//  (models/rally-buggy.py, MARK_SLASH, MARK_TENS and MARK_ONES), and lays
//  each digit on digit 0's cell, which the shader moves to its own.

/** The sheet's own cream, the marks' colour where a player chose none. */
export const markCream = "#ecd0a5";

/** The number a car draws where a player chose none. */
export const defaultNumber = 27;

/** The sheet's digit cells: the step from one to the next across and down,
 *  in UV, as models/rally-buggy/livery.json records them in pixels, how
 *  many to a row, and the clear cell a blank tens draws. */
export const digitCells = {
    stepU: 183 / 1024,
    stepV: 167 / 1024,
    cols: 5,
    blank: 10,
} as const;

/** The slash's dark band on the sheet (models/livery-sheet.py, DARK), as
 *  linear luminance. */
const markDark = (() => {
    const c = new Color("#1a1818");
    return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
})();

/** How much of a sheet sample is the white the paint replaces: where its
 *  luminance falls between the dark band and white, in linear light. A far
 *  mip level mixes the two in that proportion, so the share of paint holds
 *  at any distance. */
export function markShare(luminance: number): number {
    return Math.min(1, Math.max(0, (luminance - markDark) / (1 - markDark)));
}

/** One car's marks: its colour and its two digits' cells, which every
 *  mesh `holdMarks` gave them draws. */
export interface CarMarks {
    color: ColorUniform;
    tens: ScalarUniform;
    ones: ScalarUniform;
}

/** A uniform the sheet reads one colour from. */
export interface ColorUniform {
    value: Color;
}

/** A number's two digits as cells, the tens blank under ten. A number past
 *  0 to 99 draws its nearest end, and one that is not a number draws the
 *  default. */
export function readDigits(number: number): { tens: number; ones: number } {
    const whole = Number.isFinite(number)
        ? Math.min(99, Math.max(0, Math.floor(number)))
        : defaultNumber;
    return {
        tens: whole < 10 ? digitCells.blank : Math.floor(whole / 10),
        ones: whole % 10,
    };
}

/** A standard material with the colour node three's types leave out. */
type NodeColour = MeshStandardMaterial & { colorNode?: Node | null };

//  One set of nodes serves every car's sheet, and each draw reads its own
//  car's marks, as carPaint.ts explains.
const heldMarks = new WeakMap<Object3D, CarMarks>();
const defaultMarks: CarMarks = {
    color: { value: new Color(markCream) },
    tens: { value: readDigits(defaultNumber).tens },
    ones: { value: readDigits(defaultNumber).ones },
};

/** The marks `object` draws: its car's, or the default where no car holds
 *  it, as a hidden warm copy. */
function readHeldMarks(object: Object3D | null | undefined): CarMarks {
    return (object && heldMarks.get(object)) ?? defaultMarks;
}

const markColour = uniform(new Color(markCream))
    .setGroup(objectGroup)
    .onObjectUpdate(({ object }) => readHeldMarks(object).color.value);
const markTens = uniform(defaultMarks.tens.value)
    .setGroup(objectGroup)
    .onObjectUpdate(({ object }) => readHeldMarks(object).tens.value);
const markOnes = uniform(defaultMarks.ones.value)
    .setGroup(objectGroup)
    .onObjectUpdate(({ object }) => readHeldMarks(object).ones.value);

/** Each sheet's colour node, one for each map. */
const sheets = new WeakMap<Texture, Node<"vec4">>();

/** The sheet's colour: the mark's colour in place of the sheet's white
 *  where `_mark` flags the slash or a digit, and on a digit the sheet read
 *  one cell along for each step of its digit. */
function markSheet(map: Texture): Node<"vec4"> {
    const mark = attribute<"float">("_mark", "float");
    const digit = select(mark.greaterThan(2.5), markOnes, markTens);
    const onDigit = select(mark.greaterThan(1.5), float(1), float(0));
    const shift = vec2(
        digit.mod(digitCells.cols).mul(digitCells.stepU),
        digit.div(digitCells.cols).floor().mul(digitCells.stepV),
    ).mul(onDigit);
    const own = texture(map, uv().add(shift));
    //  The paint replaces the white's share of the sample and leaves the
    //  dark band's, as markShare reads it.
    const share = luminance(own.rgb)
        .sub(markDark)
        .div(1 - markDark)
        .clamp(0, 1)
        .mul(select(mark.greaterThan(0.5), float(1), float(0)));
    //  A blank tens draws nothing, whatever a far mip level of the cells
    //  beside it leaves in its clear cell.
    const blank = onDigit.mul(
        select(digit.greaterThan(digitCells.blank - 0.5), float(1), float(0)),
    );
    return vec4(
        own.rgb.sub(share).add(markColour.mul(share)),
        own.a.mul(float(1).sub(blank)),
    );
}

/** Gives a car's own copy of the decal sheet its marks: the rest of the
 *  sheet draws its own colour. Returns the car's marks, in the cream and
 *  the default number, which each mesh `holdMarks` gives them draws. A
 *  material with no map is left alone. */
export function markLivery(material: NodeColour): CarMarks | null {
    const map = material.map;
    if (!map) return null;
    let sheet = sheets.get(map);
    if (!sheet) {
        sheet = markSheet(map);
        sheets.set(map, sheet);
    }
    material.colorNode = sheet;
    const digits = readDigits(defaultNumber);
    return {
        color: { value: new Color(markCream) },
        tens: { value: digits.tens },
        ones: { value: digits.ones },
    };
}

/** Draws `marks` on `mesh`, whatever material it draws with, as a faded
 *  copy of the sheet, for as long as the mesh lives. */
export function holdMarks(mesh: Object3D, marks: CarMarks) {
    heldMarks.set(mesh, marks);
}

/** Sets a car's mark colour and number. */
export function setMarks(
    marks: CarMarks,
    color: ColorRepresentation,
    number: number,
) {
    marks.color.value.set(color);
    const { tens, ones } = readDigits(number);
    marks.tens.value = tens;
    marks.ones.value = ones;
}
