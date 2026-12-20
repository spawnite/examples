import {
    BufferGeometry,
    Float32BufferAttribute,
    Mesh,
    MeshStandardMaterial,
    type Object3D,
} from "three";
import { CarBody } from "./carBodies";
import { decalMaterial } from "./carFinish";

//  A skin's own file carries no door number: its sheet holds the skin's art
//  where the stock car's holds the digits. Every skin is the stock car's
//  body, so the stock car's own digits lie on the same door, smaller and
//  moved to the paint the art leaves clear.

/** Where the number's middle stands on the door, metres up and back from
 *  the body's origin, and its size against the stock car's. */
interface NumberPlace {
    y: number;
    z: number;
    scale: number;
}

const places: Partial<Record<CarBody, NumberPlace>> = {
    // Over the wave's dip, between the door's rivets.
    [CarBody.NightTide]: { y: 0.1225, z: -0.232, scale: 0.62 },
    // Over the long claw's point, short of the door's seam.
    [CarBody.ApexGt]: { y: 0.11, z: -0.2545, scale: 0.72 },
};

/** The `_mark` values models/rally-buggy.py gives the digits are above the
 *  slash's 1. */
const firstDigitMark = 1.5;

const drawn = new WeakMap<Object3D, Map<CarBody, Mesh | null>>();

/** The door numbers `body` wears on both sides, made from the stock car's
 *  file, or null for a body with a number of its own. One copy serves every
 *  car: its geometry is shared. */
export function copySkinNumber(stock: Object3D, body: CarBody): Mesh | null {
    const place = places[body];
    if (!place) return null;
    const made = drawn.get(stock) ?? new Map<CarBody, Mesh | null>();
    drawn.set(stock, made);
    let number = made.get(body);
    if (number === undefined) {
        number = makeNumber(stock, place);
        made.set(body, number);
    }
    return number?.clone() ?? null;
}

function makeNumber(stock: Object3D, place: NumberPlace): Mesh | null {
    let number: Mesh | null = null;
    stock.traverse((item) => {
        if (
            number ||
            !(item instanceof Mesh) ||
            !(item.material instanceof MeshStandardMaterial) ||
            item.material.name !== decalMaterial
        )
            return;
        const geometry = cutDigits(item.geometry, place);
        if (!geometry) return;
        number = new Mesh(geometry, item.material);
        number.name = "door number";
    });
    return number;
}

/** The digits of `sheet` alone, at `place` on each door. */
function cutDigits(sheet: BufferGeometry, { y, z, scale }: NumberPlace) {
    const mark = sheet.getAttribute("_mark");
    const { index } = sheet;
    if (!mark || !index) return null;
    const faces: number[] = [];
    for (let at = 0; at < index.count; at += 3) {
        const corners = [
            index.getX(at),
            index.getX(at + 1),
            index.getX(at + 2),
        ];
        if (corners.every((corner) => mark.getX(corner) > firstDigitMark))
            faces.push(...corners);
    }
    if (faces.length === 0) return null;
    const corners = [...new Set(faces)];
    const from = sheet.getAttribute("position");
    const mean = (read: (corner: number) => number) =>
        corners.reduce((sum, corner) => sum + read(corner), 0) / corners.length;
    const middle = {
        y: mean((corner) => from.getY(corner)),
        z: mean((corner) => from.getZ(corner)),
    };
    // Each attribute keeps only the digits' own corners.
    const geometry = new BufferGeometry();
    for (const [name, attribute] of Object.entries(sheet.attributes)) {
        const values: number[] = [];
        for (const corner of corners)
            for (let part = 0; part < attribute.itemSize; part++)
                values.push(attribute.getComponent(corner, part));
        geometry.setAttribute(
            name,
            new Float32BufferAttribute(values, attribute.itemSize),
        );
    }
    const laid = geometry.getAttribute("position");
    for (let corner = 0; corner < laid.count; corner++) {
        laid.setY(corner, y + (laid.getY(corner) - middle.y) * scale);
        laid.setZ(corner, z + (laid.getZ(corner) - middle.z) * scale);
    }
    geometry.setIndex(faces.map((corner) => corners.indexOf(corner)));
    return geometry;
}
