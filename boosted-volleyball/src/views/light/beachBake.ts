import { BufferAttribute, type BufferGeometry } from "three";
import { lobbyLight } from "./lobbyLight";

// Match the direct sun baked into the lookout and pier. Open shade,
// the car and the sand keep their original sky and ground response.
export const uprightSun = lobbyLight.sun.uprightGain;

interface Lamp {
    x: number;
    y: number;
    z: number;
}

/** Bake the same two hemispheres and sun as the models onto the
 * procedural scenery. Positions and normals are already in world space.
 * A stand's base color includes the court's face gain, so cancel that
 * gain for this stream while retaining the dark seams at the joints. */
export function bakeBeachLight(
    geometry: BufferGeometry,
    lamps: readonly Lamp[],
    courtGains?: readonly number[],
) {
    const { sun, sky, sand, lamp } = lobbyLight;
    const [sx, sy, sz] = sun.direction;
    const at = geometry.getAttribute("position");
    const facing = geometry.getAttribute("normal");
    const light = new Float32Array(3 * at.count);
    for (let i = 0; i < at.count; ++i) {
        const x = at.getX(i);
        const y = at.getY(i);
        const z = at.getZ(i);
        const nx = facing.getX(i);
        const ny = facing.getY(i);
        const nz = facing.getZ(i);
        const direct =
            Math.max(0, sx * nx + sy * ny + sz * nz) *
            (1 + (uprightSun - 1) * (1 - Math.abs(ny)));
        const up = 0.5 + 0.5 * ny;
        const height = Math.max(y, 0);
        const bounce = (1 - up) * 2 ** (-height / sand.halfHeight);
        const contact = 0.7 + 0.3 * Math.min(1, height / 0.2);
        let spill = 0;
        for (const source of lamps) {
            const dx = source.x - x;
            const dy = source.y - y;
            const dz = source.z - z;
            const d2 = dx * dx + dy * dy + dz * dz;
            if (d2 >= 100) continue;
            const cosine =
                Math.max(0, nx * dx + ny * dy + nz * dz) /
                Math.sqrt(Math.max(0.25, d2));
            spill += (cosine * (1 - d2 / 100) ** 2) / (1 + d2 * 0.26);
        }
        const gain = contact / (courtGains?.[i] ?? 1);
        for (const c of [0, 1, 2] as const) {
            const fill = up * sky.linear[c] + bounce * sand.linear[c];
            light[3 * i + c] =
                gain *
                (direct * sun.linear[c] +
                    Math.max(fill, 0.085) +
                    spill * lamp.linear[c]);
        }
    }
    geometry.setAttribute("beachLight", new BufferAttribute(light, 3));
    return geometry;
}

/** Thin cloth scatters light through its back. Shade the actual folds
 * from both sides, including the sky above a canopy seen from below.
 * The ink and the turned hems share this light and stay below bloom. */
export function shadeCloth(
    geometry: BufferGeometry,
    first: number,
    end: number,
    cloth: "banner" | "canopy",
) {
    const { sun, sky, sand } = lobbyLight;
    const [sx, sy, sz] = sun.direction;
    geometry.computeVertexNormals();
    const normal = geometry.getAttribute("normal");
    const at = geometry.getAttribute("position");
    const color = geometry.getAttribute("color");
    for (let i = first; i < end; ++i) {
        const ny = normal.getY(i);
        const facing = normal.getX(i) * sx + ny * sy + normal.getZ(i) * sz;
        // A fold seen almost edge-on presents more weave to the light.
        // The thin canopy lets light through a much wider range of
        // angles than the heavy printed banners below it.
        const sunThrough =
            Math.abs(facing) *
            (cloth === "canopy"
                ? 0.68
                : uprightSun * (0.08 + 0.5 * facing * facing));
        const skyThrough = 0.5 + 0.27 * Math.abs(ny);
        const bounce = 0.5 * 2 ** (-Math.max(0, at.getY(i)) / sand.halfHeight);
        for (const c of [0, 1, 2] as const) {
            const light =
                sunThrough * sun.linear[c] +
                skyThrough * sky.linear[c] +
                bounce * sand.linear[c];
            color.setComponent(
                i,
                c,
                Math.min(1.21, light * color.getComponent(i, c)),
            );
        }
    }
    geometry.deleteAttribute("normal");
}
