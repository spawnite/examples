import { MathUtils } from "three";
import { lineRadius, pinePosition } from "../src/lantern/claims";
import { forestEdgeValley } from "../src/lantern/valley";

//  Points on the forest edge by their bearing round the Pine and their
//  depth past the line, for the cases on the wedge and the dark.

/** The point `past` metres past the line, negative inside it, on
 *  `degrees` round the Pine from +x toward +z. */
export function pastLine(degrees: number, past: number) {
    const bearing = MathUtils.degToRad(degrees);
    return {
        x: pinePosition.x + Math.cos(bearing) * (lineRadius + past),
        z: pinePosition.z + Math.sin(bearing) * (lineRadius + past),
    };
}

/** The wedge's two edges, in degrees round the Pine. */
export const [wedgeFromDegrees, wedgeToDegrees] =
    forestEdgeValley.wedgeBearings.map(MathUtils.radToDeg);

/** The bearing down the wedge's middle, in degrees. */
export const wedgeMiddleDegrees = (wedgeFromDegrees + wedgeToDegrees) / 2;
