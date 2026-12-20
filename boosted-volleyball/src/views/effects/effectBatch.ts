import { inverseExposure } from "@spawnite/engine/nodes";
import {
    AdditiveBlending,
    BufferAttribute,
    BufferGeometry,
    Color,
    DoubleSide,
    MathUtils,
    Mesh,
    Vector3,
    type Blending,
    type Camera,
} from "three";
import {
    attribute,
    cameraPosition,
    float,
    mix,
    positionWorld,
    smoothstep,
    step,
    vec2,
    vec3,
    vec4,
} from "three/tsl";
import { MeshBasicNodeMaterial, type Node } from "three/webgpu";
import { courtBallClear, readBallClearNode } from "../ball/ballClear";
import { readBallRingShape } from "../ball/ballRingShape";
import { ballAt, ballRadius, ballRing } from "../court/courtTuning";
import { atlasTiles, sampleSkinAtlas } from "../carEffects/skinAtlas";

//  A mesh of effect quads and ribbons written afresh each frame, one draw
//  for whatever it holds, and its material: each vertex's colour and
//  cover worn through the skins' atlas (`skinAtlas.ts`), painted over
//  what lies under it or added to it.

/** One mesh's vertices and triangles, written afresh each frame. */
export class EffectBatch {
    readonly mesh: Mesh<BufferGeometry, MeshBasicNodeMaterial>;
    private place = new Float32Array(0);
    private color = new Float32Array(0);
    private sprite = new Float32Array(0);
    private glint = new Float32Array(0);
    private index = new Uint32Array(0);
    private attributes: BufferAttribute[] = [];
    vertices = 0;
    indices = 0;

    constructor(name: string, material: MeshBasicNodeMaterial) {
        this.mesh = new Mesh(new BufferGeometry(), material);
        this.mesh.name = name;
        this.mesh.frustumCulled = false;
        this.mesh.visible = false;
        this.mesh.renderOrder = 1;
        this.hold(2048, 4096);
    }

    private hold(vertices: number, indices: number) {
        const grow = <T extends Float32Array | Uint32Array>(
            old: T,
            size: number,
            make: (size: number) => T,
        ) => {
            const made = make(size);
            made.set(old.subarray(0, Math.min(old.length, size)));
            return made;
        };
        this.place = grow(this.place, vertices * 3, (n) => new Float32Array(n));
        this.color = grow(this.color, vertices * 4, (n) => new Float32Array(n));
        this.sprite = grow(
            this.sprite,
            vertices * 4,
            (n) => new Float32Array(n),
        );
        this.glint = grow(this.glint, vertices * 3, (n) => new Float32Array(n));
        this.index = grow(this.index, indices, (n) => new Uint32Array(n));
        const { geometry } = this.mesh;
        geometry.dispose();
        this.attributes = [
            new BufferAttribute(this.place, 3),
            new BufferAttribute(this.color, 4),
            new BufferAttribute(this.sprite, 4),
            new BufferAttribute(this.glint, 3),
            new BufferAttribute(this.index, 1),
        ];
        const [place, color, sprite, glint, index] = this.attributes;
        if (!place || !color || !sprite || !glint || !index) return;
        geometry.setAttribute("position", place);
        geometry.setAttribute("color", color);
        geometry.setAttribute("sprite", sprite);
        geometry.setAttribute("glint", glint);
        geometry.setIndex(index);
        geometry.setDrawRange(0, 0);
    }

    /** Makes room for `vertices` and `indices` more. */
    room(vertices: number, indices: number) {
        const needs = this.vertices + vertices;
        const needsIndex = this.indices + indices;
        if (needs * 3 <= this.place.length && needsIndex <= this.index.length)
            return;
        this.hold(
            Math.max(needs, (this.place.length / 3) * 2),
            Math.max(needsIndex, this.index.length * 2),
        );
    }

    /** Adds one vertex; answers its number. */
    vertex(
        at: Readonly<Vector3>,
        ink: Readonly<Color>,
        alpha: number,
        u: number,
        v: number,
        tile: number,
        wear = 0,
        glint: readonly [number, number, number] = noGlint,
    ) {
        const number = this.vertices++;
        const triple = number * 3;
        const quadruple = number * 4;
        at.toArray(this.place, triple);
        ink.toArray(this.color, quadruple);
        this.color[quadruple + 3] = alpha;
        this.sprite[quadruple] = u;
        this.sprite[quadruple + 1] = v;
        this.sprite[quadruple + 2] = tile;
        this.sprite[quadruple + 3] = wear;
        this.glint[triple] = glint[0];
        this.glint[triple + 1] = glint[1];
        this.glint[triple + 2] = glint[2];
        return number;
    }

    /** Two triangles over a quad whose corners run round `a`, `b`, `d`,
     *  `c`: `a` and `b` one edge, `c` and `d` the next. */
    quad(a: number, b: number, c: number, d: number) {
        this.index[this.indices++] = a;
        this.index[this.indices++] = b;
        this.index[this.indices++] = c;
        this.index[this.indices++] = b;
        this.index[this.indices++] = d;
        this.index[this.indices++] = c;
    }

    begin() {
        this.vertices = 0;
        this.indices = 0;
    }

    finish() {
        const { mesh } = this;
        mesh.visible = this.indices > 0;
        mesh.geometry.setDrawRange(0, this.indices);
        if (!mesh.visible) return;
        for (const made of this.attributes) made.needsUpdate = true;
    }
}

const noGlint = [0, 0, 0] as const;

/** Fade the effect over the shadow and its optional ring.
 *  Project the fragment onto the sand along the eye ray, so even spray
 *  between the camera and the mark fades where the player sees the mark. */
function readFloorClearNode(wear: Node<"float">) {
    const ray = positionWorld.sub(cameraPosition);
    const drop = ray.y.negate();
    const floor = cameraPosition.xz.add(
        ray.xz.mul(cameraPosition.y.div(drop.max(0.001))),
    );
    const { fromBall, ringRadius, keyline, feather } = readBallRingShape(floor);
    //  Only the ring stretches at a grazing angle. With it off, clear
    //  just the round shadow.
    const off = mix(floor.sub(ballAt.xz).length(), fromBall, ballRing);
    const reach = mix(
        ballRadius,
        ringRadius.add(keyline).add(feather),
        ballRing,
    );
    const outside = smoothstep(reach, reach.mul(1.25), off);
    const shown = step(-100, ballAt.y).mul(step(0.001, drop));
    // Water leaves a little sheen. A solid jet must disappear
    // completely, including its dark edges over the near keyline.
    const strength = wear.lessThan(0).select(1, 0.9);
    return mix(float(1), outside, shown.mul(strength));
}

/** A batch's material: its colour and cover from each vertex, worn
 *  through the atlas's breakup grey by the vertex's wear, and for water
 *  painted over the sand, a sheen where the vertex asks for one; clear of
 *  the drawn ball and its mark. */
export function createEffectMaterial(name: string, blending: Blending) {
    const material = new MeshBasicNodeMaterial({
        transparent: true,
        blending,
        depthWrite: false,
        side: DoubleSide,
        toneMapped: false,
        forceSinglePass: true,
        name,
    });
    const color = attribute<"vec4">("color", "vec4");
    const sprite = attribute<"vec4">("sprite", "vec4");
    const texel = sampleSkinAtlas(sprite.xy, sprite.z);
    const wear = sprite.w.max(0).mul(0.6);
    const kept = smoothstep(wear.sub(0.1), wear.add(0.12), texel.r);
    const visible = readBallClearNode(courtBallClear).mul(
        readFloorClearNode(sprite.w),
    );
    const cover = color.a.mul(texel.a).mul(kept);
    if (blending === AdditiveBlending) {
        material.colorNode = vec4(
            color.rgb.mul(cover).mul(visible).mul(inverseExposure),
            1,
        );
        return material;
    }
    const glint = attribute<"vec3">("glint", "vec3");
    const sheen = sampleSkinAtlas(
        sprite.xy.mul(vec2(1.7, 2.3)).add(glint.yz),
        sprite.z,
    ).r;
    const shine = smoothstep(0.6, 0.82, sheen).mul(glint.x);
    material.colorNode = mix(color.rgb, vec3(0.82, 0.93, 0.98), shine).mul(
        inverseExposure,
    );
    material.opacityNode = cover
        .add(shine.mul(0.5).mul(color.a))
        .min(1)
        .mul(visible);
    return material;
}

//  Scratch, written in place.
const place = new Vector3();
const corner = new Vector3();
const across = new Vector3();
const toEye = new Vector3();
const along = new Vector3();
const upward = new Vector3(0, 1, 0);

/** Writes a streak from `from` to `to`, `width` wide, facing `camera`,
 *  its head at `to`. */
export function writeStreak(
    batch: EffectBatch,
    camera: Camera,
    {
        from,
        to,
        width,
        color,
        alpha,
        tile = atlasTiles.streak,
    }: {
        from: Readonly<Vector3>;
        to: Readonly<Vector3>;
        width: number;
        color: Readonly<Color>;
        alpha: number;
        tile?: number;
    },
) {
    along.subVectors(to, from);
    toEye.subVectors(camera.position, to);
    across.crossVectors(along, toEye);
    if (across.lengthSq() < 1e-12) return;
    across.setLength(width / 2);
    batch.room(4, 6);
    const first = batch.vertices;
    for (let end = 0; end < 2; end++) {
        const at = end === 0 ? from : to;
        const u = end * 0.999;
        batch.vertex(corner.copy(at).sub(across), color, alpha, u, 0, tile);
        batch.vertex(corner.copy(at).add(across), color, alpha, u, 0.999, tile);
    }
    batch.quad(first, first + 1, first + 2, first + 3);
}

/** One point of a ribbon: where it stands, its width, colour, cover, how
 *  far along its pattern and how worn. */
export interface RibbonPoint {
    at: Readonly<Vector3>;
    width: number;
    color: Readonly<Color>;
    alpha: number;
    u: number;
    wear: number;
    glint?: readonly [number, number, number];
}

/** Writes a ribbon through `points`, facing `camera`, or flat on the sand
 *  where `camera` is null, its pattern laid across by `columns`: each a
 *  share of the half width from -1 to 1, a cover and a wear added to the
 *  point's. Where `isWorld`, the pattern lies still on the sand by the
 *  ribbon's place rather than by `u`. */
export function writeRibbon(
    batch: EffectBatch,
    camera: Camera | null,
    points: readonly RibbonPoint[],
    {
        tile,
        columns,
        patternTile = 1,
        vScale = 1,
        clearRing = false,
        alphaScale = 1,
        color,
    }: {
        tile: number;
        columns: readonly {
            at: number;
            cover: number;
            wear: number;
            color?: Readonly<Color>;
        }[];
        patternTile?: number;
        vScale?: number;
        clearRing?: boolean;
        alphaScale?: number;
        color?: Readonly<Color>;
    },
) {
    if (points.length < 2) return;
    batch.room(
        points.length * columns.length,
        (points.length - 1) * (columns.length - 1) * 6,
    );
    const first = batch.vertices;
    const isWorld = camera === null && patternTile > 0;
    for (let index = 0; index < points.length; index++) {
        const point = points[index];
        if (!point) continue;
        const ahead = points[Math.max(index - 1, 0)]?.at ?? point.at;
        const behind =
            points[Math.min(index + 1, points.length - 1)]?.at ?? point.at;
        along.subVectors(ahead, behind);
        if (camera) {
            toEye.subVectors(camera.position, point.at);
            across.crossVectors(along, toEye);
        } else across.crossVectors(along, upward).setY(0);
        if (across.lengthSq() < 1e-12) across.set(1, 0, 0);
        across.setLength(point.width / 2);
        for (let column = 0; column < columns.length; column++) {
            const strip = columns[column];
            if (!strip) continue;
            const { at, cover, wear } = strip;
            place.copy(point.at).addScaledVector(across, at);
            const u = isWorld ? place.x / patternTile : point.u;
            const v = isWorld
                ? place.z / patternTile
                : (column / (columns.length - 1)) * vScale;
            batch.vertex(
                place,
                strip.color ?? color ?? point.color,
                point.alpha * alphaScale * cover,
                u,
                v,
                tile,
                // Negative wear marks an unworn ribbon that clears
                // the whole floor ring, without another attribute.
                clearRing ? -1 : MathUtils.clamp(point.wear + wear, 0, 1),
                point.glint,
            );
        }
    }
    for (let index = 0; index < points.length - 1; index++)
        for (let column = 0; column < columns.length - 1; column++) {
            const near = first + index * columns.length + column;
            const far = near + columns.length;
            batch.quad(near, near + 1, far, far + 1);
        }
}
