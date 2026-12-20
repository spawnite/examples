import { gameTime } from "@spawnite/engine/nodes";
import { useLiveReducedMotion } from "@spawnite/ui";
import { useEffect, useMemo } from "react";
import {
    BufferGeometry,
    CanvasTexture,
    DoubleSide,
    Float32BufferAttribute,
    SRGBColorSpace,
} from "three";
import {
    attribute,
    dFdx,
    dFdy,
    float,
    frontFacing,
    mix,
    positionGeometry,
    select,
    sin,
    texture,
    uv,
    vec2,
    vertexStage,
} from "three/tsl";
import { MeshBasicNodeMaterial, type Node } from "three/webgpu";
import { flagPoles } from "../lobby/lobbyStage";
import { shadeCloth } from "../light/beachBake";

const cloth = ["#f4521b", "#008e99", "#1955b0", "#f4521b"];

/** Four feather banners in one draw. The pole bends into the leading
 * edge, and a shorter trailing edge pulls the hem up from the sand. */
function buildCloth(lifted: 0 | 1, distant: boolean) {
    const points: number[] = [];
    const uv: number[] = [];
    const indices: number[] = [];
    const rows = distant ? 10 : 24;
    const columns = distant ? 6 : 16;
    const stride = columns + 1;
    for (const [index, { x: poleX, z: base }] of flagPoles.entries()) {
        const start = points.length / 3;
        for (let row = 0; row <= rows; row++) {
            const v = row / rows;
            const bend =
                (0.11 + 0.037 * Math.sin(index * 4)) * v * v + 0.11 * v ** 10;
            for (let column = 0; column <= columns; column++) {
                const u = column / columns;
                const z = base + bend + u * (0.271 - 0.232 * v ** 10);
                const free = Math.max(0, u - 1 / columns) * (1 - v ** 4);
                const lift = lifted * free;
                const fold = 13 * u + 5 * v + index * 1.7 + 1.3 * lifted;
                const y =
                    0.14 +
                    (1.23 + 0.095 * Math.sin(index * 2)) * v +
                    0.08 * (1 - v) ** 3 * Math.sqrt(u) +
                    lift * 0.033 +
                    0.007 * free * Math.sin(9 * u + 9 * v + index + lifted) -
                    0.014 * v ** 10 * (2 * u - 1) ** 2;
                // A long billow pulls away from the pole. Two smaller
                // folds turn the printed face away from the low sun.
                const ripple =
                    0.041 * free * Math.sin(v * 6 + index + u * 2 + lifted) +
                    (0.011 + 0.012 * free) *
                        Math.sin(fold + 1.2 * Math.sin(8 * v + index)) *
                        Math.sqrt(free);
                points.push(poleX + ripple + lift * 0.063, y, z - lift * 0.02);
                uv.push((index + 0.01 + u * 0.98) / cloth.length, v);
                if (column && row) {
                    const i = points.length / 3 - 1;
                    indices.push(
                        i - stride - 1,
                        i - stride,
                        i,
                        i - stride - 1,
                        i,
                        i - 1,
                    );
                }
            }
        }
        // Continue the dark stitched edge down into the sand.
        const foot = points.length / 3;
        points.push(poleX, -0.035, base - 0.004, poleX, -0.035, base + 0.024);
        uv.push(
            (index + 0.01) / cloth.length,
            0.1,
            (index + 0.067) / cloth.length,
            0.1,
        );
        indices.push(foot, foot + 1, start + 1, foot, start + 1, start);
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute(points, 3));
    geometry.setAttribute("uv", new Float32BufferAttribute(uv, 2));
    geometry.setIndex(indices);
    geometry.setAttribute(
        "color",
        new Float32BufferAttribute(new Float32Array(points.length).fill(1), 3),
    );
    shadeCloth(geometry, 0, points.length / 3, "banner");
    return {
        geometry,
        points,
        indices,
    };
}

/** Two shapes of each sail, lit on their own folds. The wind only
 * moves the loose hem. Keep the sleeve and the bent tip on their pole. */
export function buildFlags(distant = false) {
    const { geometry, indices, points } = buildCloth(0, distant);
    const raised = buildCloth(1, distant).geometry;
    geometry.setAttribute("gustPosition", raised.getAttribute("position"));
    geometry.setAttribute("gustLight", raised.getAttribute("color"));
    return {
        geometry,
        feet: indices.flatMap((i) => points.slice(i * 3, i * 3 + 3)),
    };
}

const flags = buildFlags();
const distantFlags = buildFlags(true);
/** The same triangles in world space for the beach shadow bake. */
export const flagFeet = flags.feet;

/** The volleyball mark on both the banners and the stand screen. */
export function paintVolleyball(pen: CanvasRenderingContext2D) {
    pen.lineWidth = 0.95;
    pen.strokeStyle = "#08265b";
    pen.fillStyle = "#fff9df";
    pen.beginPath();
    pen.arc(0, 0, 10, 0, 2 * Math.PI);
    pen.fill();
    pen.stroke();
    for (let i = 0; i < 3; i++) {
        pen.beginPath();
        pen.moveTo(0, 0);
        pen.quadraticCurveTo(4, -4, 1, -9.95);
        pen.moveTo(-4.6, -8.88);
        pen.quadraticCurveTo(-2.6, -5.2, -4.8, -0.3);
        pen.stroke();
        pen.rotate((2 * Math.PI) / 3);
    }
}

function paintFlags() {
    const canvas = document.createElement("canvas");
    canvas.width = 128 * cloth.length;
    canvas.height = 640;
    const pen = canvas.getContext("2d");
    if (!pen) throw new Error("The beach flags need a 2D canvas.");
    for (const [index, color] of cloth.entries()) {
        pen.save();
        pen.translate(128 * index, 0);
        pen.fillStyle = color;
        pen.fillRect(0, 0, 128, 640);
        const tint = pen.createLinearGradient(0, 0, 0, 640);
        tint.addColorStop(0, "#ffd57522");
        tint.addColorStop(0.36, "#ffffff00");
        tint.addColorStop(0.95, "#100b4445");
        pen.fillStyle = tint;
        pen.fillRect(0, 0, 128, 640);
        // The turned hem doubles the cloth below the team stripes.
        pen.beginPath();
        pen.moveTo(0, 576);
        pen.lineTo(128, 514);
        pen.lineTo(128, 640);
        pen.lineTo(0, 640);
        pen.fillStyle = "#111a4685";
        pen.fill();
        const folds = pen.createLinearGradient(0, 0, 128, 0);
        folds.addColorStop(0, "#11112b");
        folds.addColorStop(0.028, "#7c6657");
        folds.addColorStop(0.06, "#101730");
        folds.addColorStop(0.08, "#101730");
        folds.addColorStop(0.095, "#ffecc7b0");
        folds.addColorStop(0.108, "#3b1a124d");
        folds.addColorStop(0.15, "#00000000");
        folds.addColorStop(0.91, "#00000000");
        folds.addColorStop(0.964, "#2d062740");
        folds.addColorStop(0.975, "#ffeacdb3");
        folds.addColorStop(1, "#ffd4a180");
        pen.fillStyle = folds;
        pen.fillRect(0, 0, 128, 640);
        // A flash of the car's two stripes just above the free hem.
        for (const [at, width] of [
            [572, 14],
            [601, 38],
        ] as const) {
            pen.beginPath();
            pen.moveTo(12, at);
            pen.lineTo(128, at - 56);
            pen.lineTo(128, at - 56 + width);
            pen.lineTo(12, at + width);
            pen.fillStyle = "#fff2cf";
            pen.fill();
        }
        pen.fillStyle = "#130f4061";
        pen.fillRect(10, 627, 118, 8);
        pen.fillStyle = "#fff6cf77";
        pen.fillRect(10, 635, 118, 5);
        pen.fillRect(123, 0, 3, 640);
        // The bottom of the sleeve shares its trim with the pole.
        pen.fillStyle = "#836955";
        pen.fillRect(1, 602, 8, 5);
        pen.save();
        pen.translate(67, 112);
        pen.scale(3.95, 3.95);
        paintVolleyball(pen);
        pen.restore();
        pen.translate(68, 338);
        pen.rotate(-Math.PI / 2);
        pen.textAlign = "center";
        pen.textBaseline = "middle";
        pen.fillStyle = "#fffcf7";
        pen.shadowColor = "#120f32";
        pen.shadowOffsetY = 3;
        pen.font = "italic 900 50px Arial, sans-serif";
        pen.fillText("BOOSTED", 0, -18, 294);
        pen.font = "900 40px Arial, sans-serif";
        pen.fillText("VOLLEYBALL", 0, 23, 303);
        pen.restore();
    }
    const map = new CanvasTexture(canvas);
    map.colorSpace = SRGBColorSpace;
    map.anisotropy = 4;
    return map;
}

/** The same breeze reaches each banner a little later. A quicker
 * ripple travels down to the free corner. Both run only at vertices. */
function createFlagMaterial(map: CanvasTexture, still: boolean) {
    const material = new MeshBasicNodeMaterial({
        side: DoubleSide,
        fog: false,
        toneMapped: false,
    });
    const read = (key: string) =>
        attribute(key, "vec3") as unknown as Node<"vec3">;
    const at = positionGeometry;
    const gust = still
        ? float(0)
        : sin(gameTime.mul(1.5).sub(at.z.mul(1.8)))
              .mul(0.34)
              .add(
                  sin(gameTime.mul(5.3).add(at.y.mul(5)).sub(at.z.mul(9))).mul(
                      0.16,
                  ),
              )
              .add(0.5);
    material.positionNode = mix(at, read("gustPosition"), gust);
    // Print the reverse face for someone looking back toward the
    // stage. Mirror only the lettering, leaving the sleeve on its pole.
    const face = uv();
    const across = face.x.mul(cloth.length);
    const strip = across.fract();
    const label = face.y
        .greaterThan(0.19)
        .and(face.y.lessThan(0.74))
        .and(strip.greaterThan(0.17))
        .and(strip.lessThan(0.89));
    const back = across.floor().add(float(1.06).sub(strip)).div(cloth.length);
    const u = select(frontFacing.or(label.not()), face.x, back);
    // The mirrored print jumps across the atlas at its margins.
    // Filter at the cloth's scale to avoid a line of blurred texels.
    material.colorNode = texture(map, vec2(u, face.y))
        .grad(dFdx(face), dFdy(face))
        .rgb.mul(vertexStage(mix(read("color"), read("gustLight"), gust)));
    material.name = "Beach banners";
    return material;
}

export function FestivalFlags({ distant }: { distant: boolean }) {
    const still = useLiveReducedMotion();
    const map = useMemo(() => paintFlags(), []);
    useEffect(() => () => map.dispose(), [map]);
    const material = useMemo(
        () => createFlagMaterial(map, still),
        [map, still],
    );
    useEffect(() => () => material.dispose(), [material]);
    return (
        <mesh
            geometry={distant ? distantFlags.geometry : flags.geometry}
            material={material}
        />
    );
}
