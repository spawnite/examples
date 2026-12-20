import { inverseExposure } from "@spawnite/engine/nodes";
import {
    BufferAttribute,
    MathUtils,
    BufferGeometry,
    Color,
    DoubleSide,
    Mesh,
    NormalBlending,
    Vector3,
    type Object3D,
} from "three";
import {
    abs,
    attribute,
    clamp,
    float,
    max,
    min,
    mix,
    pow,
    smoothstep,
    uniform,
    vec3,
} from "three/tsl";
import { MeshBasicNodeMaterial } from "three/webgpu";

//  The lit flight's tail after a hit: one ribbon of a few smooth strands
//  through the drawn ball's last moments, turned to the camera. It starts at
//  the ball's leading side, lies over the ball and trails behind it,
//  about the ball's width at its head and thinning to its tail, in the
//  hitter's side's colour with a white core. Seen end on it fades, and the
//  ball's rim carries the hit. One draw. The ball's own trail draws with
//  the same material, thinner, from behind the ball.
//  ponytail: the game draws its own trail. An engine trail view
//  with a material slot, a restart from a corrected path and a
//  point count by quality would replace it.

/** The most flight points a ribbon lays, beside its head at the ball's
 *  leading side. */
export const flamePointsMost = 12;
const pairsMost = flamePointsMost + 1;

/** The strands across the ribbon, as shares of its half width at the
 *  head, how near the tail draws them together, and their width. */
const strandSpread = 0.62;
const strandGather = 0.55;
const strandWidth = 0.2;
/** The soft fill between the strands, against a strand's brightness. */
const fillShare = 0.3;
/** How much of the tail lying over the ball still shows, so the ball's
 *  face reads through it. */
const overBall = 0.5;
/** The head's width at the ball's leading side, against the ball's. */
const headWidth = 0.45;
/** Seen within these cosines of end on, the hit's tail fades out: a wide
 *  ribbon seen end on smears flat. */
export const flameEndOn = { from: 0.8, to: 0.97 } as const;

/** How white the middle strand runs, against the side's colour. */
const whiteCore = 0.85;

/** What a ribbon's look reads, set each frame: its opacity, its
 *  brightness, the hitter's side's colour, and the share of its length
 *  that lies over the ball; and, set once, how much of the part over the
 *  ball shows and how white its middle runs. */
function createFlameLook() {
    return {
        opacity: { value: 0 },
        brightness: { value: 1 },
        tint: { value: new Color() },
        ballShare: { value: 0 },
        overBall: { value: overBall },
        core: { value: whiteCore },
        endOnFrom: { value: flameEndOn.from as number },
        endOnTo: { value: flameEndOn.to as number },
    };
}

export type FlameLook = ReturnType<typeof createFlameLook>;

/** A ribbon and the look its material reads. */
export interface FlameRibbon {
    mesh: Mesh<BufferGeometry, MeshBasicNodeMaterial>;
    look: FlameLook;
}

const noLook = createFlameLook();

/** The look of the ribbon being drawn, kept on its mesh. */
function readLook(object: Object3D | null | undefined): FlameLook {
    return (object?.userData.flameLook as FlameLook | undefined) ?? noLook;
}

/** The uniforms every ribbon's material shares, each read from the ribbon
 *  drawn. */
const shared = {
    opacity: uniform(0).onObjectUpdate(
        ({ object }) => readLook(object).opacity.value,
    ),
    brightness: uniform(1).onObjectUpdate(
        ({ object }) => readLook(object).brightness.value,
    ),
    tint: uniform(new Color()).onObjectUpdate(
        ({ object }) => readLook(object).tint.value,
    ),
    ballShare: uniform(0).onObjectUpdate(
        ({ object }) => readLook(object).ballShare.value,
    ),
    overBall: uniform(overBall).onObjectUpdate(
        ({ object }) => readLook(object).overBall.value,
    ),
    core: uniform(whiteCore).onObjectUpdate(
        ({ object }) => readLook(object).core.value,
    ),
    endOnFrom: uniform(flameEndOn.from).onObjectUpdate(
        ({ object }) => readLook(object).endOnFrom.value,
    ),
    endOnTo: uniform(flameEndOn.to).onObjectUpdate(
        ({ object }) => readLook(object).endOnTo.value,
    ),
};

/** One material for every ribbon, as a node material builds its program
 *  for itself: the loading screen's copy and the flight's tail then draw
 *  with the one built. */
let material: MeshBasicNodeMaterial | undefined;

/** The tail's material. */
function readFlameMaterial() {
    if (material) return material;
    material = new MeshBasicNodeMaterial({
        transparent: true,
        depthWrite: false,
        side: DoubleSide,
        //  Both faces in one draw: a flat ribbon needs no back pass first.
        forceSinglePass: true,
        blending: NormalBlending,
        toneMapped: false,
        name: "Flight tail",
    });
    //  How far along the tail, 0 at the ball's leading side, which edge,
    //  -1 or 1, and how far from end on it is seen, 1 square on.
    const flame = attribute<"vec3">("flame", "vec3");
    const along = flame.x;
    const across = flame.y;
    const square = flame.z;
    //  Each strand by its distance from its own line: two drawn together
    //  toward the tail either side of a middle one.
    const spread = float(strandSpread).mul(
        float(1).sub(along.mul(strandGather)),
    );
    const middle = float(1).sub(smoothstep(0, strandWidth, abs(across)));
    const sides = float(1).sub(
        smoothstep(
            0,
            strandWidth,
            min(abs(across.sub(spread)), abs(across.add(spread))),
        ),
    );
    const fill = float(1)
        .sub(smoothstep(0.55, 1, abs(across)))
        .mul(fillShare);
    const body = clamp(max(middle, sides.mul(0.85)).add(fill), 0, 1);
    //  In at the leading side, softly, and out toward the tail.
    const head = smoothstep(0, 0.05, along);
    const tail = pow(float(1).sub(along), 1.3);
    const ball = mix(
        shared.overBall,
        float(1),
        smoothstep(shared.ballShare.mul(0.6), shared.ballShare, along),
    );
    const seen = smoothstep(
        float(1).sub(shared.endOnTo),
        float(1).sub(shared.endOnFrom),
        square,
    );
    //  White down the middle strand, the side's colour out from it.
    const colour = mix(shared.tint, vec3(1, 1, 1), middle.mul(shared.core));
    //  Held through the frame's exposure, so it keeps its brightness at
    //  any hour.
    material.colorNode = colour.mul(shared.brightness).mul(inverseExposure);
    material.opacityNode = body
        .mul(head)
        .mul(tail)
        .mul(ball)
        .mul(seen)
        .mul(shared.opacity);
    return material;
}

/** How much of a ribbon seen at `cosine` to the line of sight its
 *  material shows by `look`: the material's own end-on fade, in numbers. */
export function readRibbonSeen(look: FlameLook, cosine: number) {
    const square = 1 - Math.abs(cosine);
    return MathUtils.smoothstep(
        square,
        1 - look.endOnTo.value,
        1 - look.endOnFrom.value,
    );
}

/** A hidden ribbon of up to `flamePointsMost` points and its head, drawn
 *  with the tail's one material. */
export function createFlameRibbon(): FlameRibbon {
    const geometry = new BufferGeometry();
    const vertices = pairsMost * 2;
    geometry.setAttribute(
        "position",
        new BufferAttribute(new Float32Array(vertices * 3), 3),
    );
    geometry.setAttribute(
        "flame",
        new BufferAttribute(new Float32Array(vertices * 3), 3),
    );
    const index: number[] = [];
    for (let pair = 0; pair < pairsMost - 1; pair++) {
        const [a, b, c, d] = [0, 1, 2, 3].map((each) => pair * 2 + each);
        index.push(a ?? 0, b ?? 0, c ?? 0, b ?? 0, d ?? 0, c ?? 0);
    }
    geometry.setIndex(index);
    geometry.setDrawRange(0, 0);
    const look = createFlameLook();
    const mesh = new Mesh(geometry, readFlameMaterial());
    mesh.userData.flameLook = look;
    mesh.renderOrder = 3;
    //  Its points move in world space each frame while its bounds stay
    //  where they were first measured, so culling would hide it.
    mesh.frustumCulled = false;
    mesh.visible = false;
    return { mesh, look };
}

/** Where a ribbon starts and how it lies: `radius`, the ball's, sets how
 *  far its head reaches past the newest point, toward where the ball flies,
 *  and how far every point is lifted toward the eye to lie over the ball;
 *  `halfWidth` is its half width at the ball. */
export interface RibbonShape {
    radius: number;
    halfWidth: number;
}

//  Scratch, written in place.
const tangent = new Vector3();
const toEye = new Vector3();
const across = new Vector3();
const lifted = new Vector3();
const heading = new Vector3();
const up = new Vector3(0, 1, 0);
const laidPoints = Array.from({ length: pairsMost }, () => new Vector3());
const laidAlong = new Float32Array(pairsMost);

/** Lays `ribbon` through the first `count` of `points`, the newest first,
 *  turned to the eye at `eye`: a head at the ball's leading side, then the
 *  points, as `shape` says, narrowing to nothing at the tail. Answers the
 *  share of its length that lies over the ball. Under two points it draws
 *  nothing. */
export function writeFlameRibbon(
    ribbon: FlameRibbon,
    points: readonly Vector3[],
    count: number,
    eye: Vector3,
    { radius, halfWidth }: RibbonShape,
): number {
    const { geometry } = ribbon.mesh;
    const given = Math.min(count, flamePointsMost, points.length);
    const [newest, next] = [points[0], points[1]];
    if (given < 2 || !newest || !next) {
        geometry.setDrawRange(0, 0);
        return 0;
    }
    //  The head, one radius ahead of the ball's centre along its flight.
    heading.subVectors(newest, next);
    if (heading.lengthSq() < 1e-12) heading.set(1, 0, 0);
    heading.setLength(radius);
    laidPoints[0]?.addVectors(newest, heading);
    for (let index = 0; index < given; index++)
        laidPoints[index + 1]?.copy(points[index] ?? newest);
    const laid = given + 1;
    let length = 0;
    laidAlong[0] = 0;
    for (let index = 1; index < laid; index++) {
        const [from, to] = [laidPoints[index - 1], laidPoints[index]];
        length += from && to ? from.distanceTo(to) : 0;
        laidAlong[index] = length;
    }
    const position = geometry.getAttribute("position") as BufferAttribute;
    const flame = geometry.getAttribute("flame") as BufferAttribute;
    for (let index = 0; index < laid; index++) {
        const point = laidPoints[index];
        const before = laidPoints[Math.max(index - 1, 0)];
        const after = laidPoints[Math.min(index + 1, laid - 1)];
        if (!point || !before || !after) continue;
        tangent.subVectors(before, after).normalize();
        toEye.subVectors(eye, point);
        const distance = toEye.length();
        toEye.divideScalar(distance || 1);
        //  Over the ball: as near the eye as the ball's near side.
        lifted.copy(point).addScaledVector(toEye, Math.min(radius, distance));
        across.crossVectors(tangent, toEye);
        //  Seen straight along its flight, the tail lies flat.
        if (across.lengthSq() < 1e-10) across.crossVectors(tangent, up);
        if (across.lengthSq() < 1e-10) across.set(1, 0, 0);
        const share = length > 0 ? (laidAlong[index] ?? 0) / length : 0;
        //  Narrow at the leading side, the ball's width at its centre, then
        //  thinning to nothing at the tail.
        const centre = length > 0 ? (laidAlong[1] ?? 0) / length : 0;
        const width =
            index === 0
                ? headWidth
                : centre < 1
                  ? Math.max((1 - share) / (1 - centre), 0) ** 0.7
                  : 1;
        across.setLength(halfWidth * width);
        position.setXYZ(
            index * 2,
            lifted.x - across.x,
            lifted.y - across.y,
            lifted.z - across.z,
        );
        position.setXYZ(
            index * 2 + 1,
            lifted.x + across.x,
            lifted.y + across.y,
            lifted.z + across.z,
        );
        const square = 1 - Math.abs(tangent.dot(toEye));
        flame.setXYZ(index * 2, share, -1, square);
        flame.setXYZ(index * 2 + 1, share, 1, square);
    }
    position.needsUpdate = true;
    flame.needsUpdate = true;
    geometry.setDrawRange(0, (laid - 1) * 6);
    return length > 0 ? Math.min((radius * 2) / length, 1) : 1;
}
