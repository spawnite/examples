import type { WaterOptions } from "@spawnite/engine";
import { createWaterRipples, stylizedWater } from "@spawnite/engine/nodes";
import { MeshBasicMaterial, type Texture } from "three";
import {
    abs,
    attribute,
    cameraWorldMatrix,
    color,
    float,
    floor,
    fract,
    fwidth,
    max,
    min,
    mix,
    positionViewDirection,
    positionWorld,
    reflect,
    sin,
    smoothstep,
    step,
    texture,
    uniform,
    vec2,
    vec3,
    vec4,
} from "three/tsl";
import type { Node } from "three/webgpu";
import { ferryHull } from "../layout";

/** A material with a colour node slot, which three copies onto the node
 * material it draws the material with. */
type PaintedMaterial = MeshBasicMaterial & { colorNode?: Node | null };

type Scalar = Node<"float">;

/** 1 where `value` is above zero, over about a pixel either side. */
function edge(value: Scalar) {
    const soft = max(fwidth(value), 0.0001);
    return smoothstep(soft.negate(), soft, value);
}

// Slabs a stride long, square to the tilted lens, laid in courses. A step across one is easy to see,
// so the ground tells the player how fast they are running.
const paver = { width: 1.72, depth: 2.05, joint: 0.035, corner: 0.2 };
/** How far a slab at the rim of the court reaches past it or stops short. */
const rimReach = 0.95;

/** The same value from 0 to 1 for every point with the same two numbers. */
function roll(a: Scalar, b: Scalar) {
    return fract(sin(a.mul(12.99).add(b.mul(78.2))).mul(437.5));
}

interface PavingOptions {
    flat: Node<"vec2">;
    /** The broad and the fine clouds of the pattern. */
    cloud: Scalar;
    grain: Scalar;
    /** How far inside the court a point is, in metres. */
    court: Scalar;
    sand: Node<"vec3">;
}

/** Flagstones laid by hand. Each course starts at its own place, some slabs
 * are cut in two, and the ones at the rim end where they end. */
function pave({ flat, cloud, grain, court, sand }: PavingOptions) {
    const down = flat.y.div(paver.depth);
    const course = floor(down);
    const shifted = flat.x.div(paver.width).add(roll(course, float(3)));
    const column = floor(shifted);
    const parts = step(0.6, roll(column, course.add(31))).add(1);
    const within = fract(down).mul(parts);
    const own = roll(column.add(floor(within).mul(17)), course);
    const depth = float(paver.depth).div(parts);
    const from = vec2(
        fract(shifted).sub(0.5).mul(paver.width),
        fract(within).sub(0.5).mul(depth),
    );
    const reach = vec2(
        abs(from.x).sub(paver.width / 2 - paver.joint - paver.corner),
        abs(from.y).sub(depth.div(2).sub(paver.joint + paver.corner)),
    );
    const chipped = grain.sub(0.5).mul(0.07);
    const inside = min(
        float(paver.corner)
            .sub(max(reach, vec2(0)).length())
            .sub(min(max(reach.x, reach.y), 0)),
        court.add(own.sub(0.5).mul(rimReach)),
    ).add(chipped);
    const stone = mix(
        mix(color("#f2d29a"), color("#fbe6bb"), smoothstep(0.3, 0.8, own)),
        color("#eabd84"),
        step(own, 0.22).mul(0.8),
    ).mul(cloud.mul(0.1).add(0.95));
    // Light catches the far edge of a paver and leaves its near one.
    const bevel = float(1).sub(smoothstep(0.02, 0.09, inside));
    const lit = stone.mul(bevel.mul(from.y.div(depth).mul(-0.24)).add(1));
    // Grass takes some of the seams.
    const seam = mix(
        color("#ddb27a"),
        color("#8cba4a"),
        smoothstep(0.55, 0.63, cloud),
    );
    const bed = mix(
        mix(sand, seam, smoothstep(-0.25, 0.3, court)),
        color("#cf9f66"),
        smoothstep(-0.1, -0.03, inside).mul(
            float(1).sub(smoothstep(0.2, 0.75, court)),
        ),
    );
    const shade = smoothstep(-0.16, 0, inside).mul(0.26);
    // The slabs jump at each seam, so the soft pixel comes from the ground.
    const soft = max(fwidth(flat.x), fwidth(flat.y));
    return mix(
        bed.mul(float(1).sub(shade)),
        lit,
        smoothstep(soft.negate(), soft, inside),
    );
}

/** The beach. Each vertex holds how far inside the grass it is, its light,
 * and how far inside the paved court it is, in metres. The edges are drawn
 * between vertices, so they stay sharp at any size. */
export function createGroundMaterial(pattern: Texture) {
    const material: PaintedMaterial = new MeshBasicMaterial();
    const field = attribute<"vec3">("color", "vec3");
    const flat = positionWorld.xz;
    const near = texture(pattern, flat.mul(1 / 4.6));
    const far = texture(pattern, flat.mul(1 / 15.5).add(0.37));

    const pebbles = near.z;
    const ripple = sin(flat.y.mul(4.6).add(far.x.mul(17)).add(flat.x.mul(0.7)));
    const dry = mix(
        color("#f6d693"),
        color("#fbe2a8"),
        smoothstep(-0.35, 0.75, ripple.add(far.x.sub(0.5).mul(1.8))),
    );
    const grains = mix(
        dry,
        mix(color("#fff3d2"), color("#c9925a"), step(0.5, far.x)),
        pebbles.mul(0.62),
    );
    const damp = edge(float(0.27).sub(positionWorld.y).add(far.x.mul(0.1)));
    const sand = mix(grains, grains.mul(vec3(0.85, 0.74, 0.66)), damp);

    const paved = pave({
        flat,
        cloud: far.x,
        grain: near.x,
        court: field.z.add(far.x.sub(0.5).mul(0.3)),
        sand,
    });

    const meadow = field.x
        .add(far.x.sub(0.5).mul(0.95))
        .add(near.x.sub(0.5).mul(0.55));
    const patch = far.x.mul(0.66).add(near.x.mul(0.34));
    const mown = mix(
        color("#6fb934"),
        color("#93d143"),
        smoothstep(0.47, 0.53, patch),
    );
    // Smaller drifts of deeper grass keep a wide lawn from lying flat.
    const drift = float(1).sub(smoothstep(0.36, 0.41, near.x));
    const lawn = mix(mown, color("#5dab33"), drift.mul(0.62));
    const blades = mix(lawn, color("#4c9a2c"), near.y.mul(0.62));
    const daisies = mix(
        blades,
        color("#fffbe6"),
        near.z.mul(smoothstep(0.56, 0.62, far.x)).mul(0.95),
    );
    // Turf stands a little proud of the sand, with light along its brow.
    const brow = edge(meadow).mul(float(1).sub(edge(meadow.sub(0.13))));
    const turf = mix(daisies, color("#c2ea62"), brow.mul(0.8));
    const bank = smoothstep(-0.3, -0.02, meadow);
    const face = edge(meadow.add(0.09));
    const beside = mix(
        paved.mul(float(1).sub(bank.mul(0.24))),
        color("#4d8a2c"),
        face,
    );
    const ground = mix(beside, turf, edge(meadow));

    // Shade on a bright morning is cool, not black.
    const light = smoothstep(0.12, 0.88, field.y);
    material.colorNode = ground.mul(
        mix(vec3(0.47, 0.48, 0.66), vec3(1), light),
    );
    return material;
}

// Start at full strength. Lower either share to soften the paint
// without slowing the waves or changing the ferry's displacement.
const bayWater = {
    causticsIntensity: 1,
    foamIntensity: 1,
} satisfies WaterOptions;

/** The bay's rings move with the east shore. Each carries its distance
 * from the beach in metres and the colour under the pier's shadow. */
export function createSeaMaterial(coarse: boolean, reduced: boolean) {
    const ripples =
        coarse || reduced
            ? undefined
            : createWaterRipples({ x: ferryHull[0], z: ferryHull[1] });
    const material: PaintedMaterial = new MeshBasicMaterial();
    const seconds = uniform(0);
    const paint = attribute<"vec3">("color", "vec3");
    const reach = attribute<"float">("reach", "float");
    const flat = positionWorld.xz;
    const depth = reach.mul(0.16).sub(positionWorld.y);
    const paintAt = (position: Node<"vec2">) =>
        stylizedWater({
            position: position.mul(0.33),
            time: seconds.mul(0.85),
            ripples,
            depth,
        });
    const water = paintAt(flat);
    const offshore = smoothstep(1, 13, reach);
    const strength = mix(0.62, 0.095, offshore).mul(bayWater.causticsIntensity);
    const lines = water.caustics.mul(strength);
    const base = paint.mul(mix(vec3(0.8, 1, 1), vec3(0.65, 0.78, 1), offshore));
    let surface = mix(base, color("#c3fff7"), lines);
    if (!coarse) {
        // The market uses an orthographic lens. A perspective shot sees
        // the same sun reflected in a different part of the bay.
        const view = cameraWorldMatrix.mul(vec4(positionViewDirection, 0)).xyz;
        // Trace the same pattern just beneath the surface. As the lens
        // moves, the bright threads slide across their blue shadows.
        const offset = view.xz.mul(depth.clamp(0, 0.48)).div(view.y.max(0.3));
        const under = paintAt(flat.sub(offset));
        const shadow = base.mul(vec3(0.32, 0.58, 0.87));
        const bed = mix(base, shadow, under.caustics.mul(strength));
        surface = mix(bed, color("#e5fffc"), lines);
        const mirror = reflect(view.negate(), water.normal);
        const sun = mirror.dot(vec3(-0.13, 0.69, -0.71).normalize()).clamp();
        const flash = sun.pow(210).mul(0.09).add(sun.pow(2700).mul(1.1));
        const glint = smoothstep(0.048, 0.08, water.normal.z).mul(0.042);
        surface = surface.add(color("#fff7cb").mul(flash.add(glint)));
    }

    // A narrow waterline hugs the hull even between rolls.
    const hull = flat.sub(vec2(...ferryHull));
    const distance = vec2(hull.x, abs(hull.y).sub(0.96).max(0)).length();
    const ring = smoothstep(0.04, 0.09, abs(distance.sub(0.88))).oneMinus();
    const foam = max(water.foam, ring.mul(0.62)).mul(bayWater.foamIntensity);
    material.colorNode = mix(surface, color("#fbfff6"), foam);
    return { material, seconds, ripples };
}
