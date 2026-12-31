import { setFixedAnisotropy } from "@spawnite/engine";
import { gameTime } from "@spawnite/engine/nodes";
import {
    ClampToEdgeWrapping,
    DataTexture,
    LinearFilter,
    LinearMipmapLinearFilter,
    type Material,
    type Object3D,
    RepeatWrapping,
    RGBAFormat,
    UnsignedByteType,
    Vector2,
    Vector4,
    type Wrapping,
} from "three";
import {
    clamp,
    float,
    fwidth,
    max,
    mix,
    normalGeometry,
    normalize,
    objectGroup,
    positionWorld,
    sin,
    smoothstep,
    texture,
    transformNormalToView,
    rotate,
    uniform,
    vec2,
    vec3,
} from "three/tsl";
import { MeshStandardNodeMaterial, type Node } from "three/webgpu";
import { fadeKey } from "../home/fadeLook";
import {
    createDetailField,
    createRootField,
    createRootLevels,
    type FieldLevel,
    type GroundLight,
    groundLightSlots,
    rootBandTexels,
    rootFade,
    type GroundLook,
} from "./groundLook";

//  The night's ground as one material, for every home's sweep: dark soil
//  with relief from a tiling detail, damp from its broad read, marks from
//  a third read of it and a fall of value away from the lantern, roots of
//  light read from one baked field round the lantern's foot, and a front
//  of embers just inside the spreading edge. Each mesh that wears it carries its sweep and its
//  beat, so homes under two lanterns share one program.

/** The key under which a ground mesh carries its sweep: the lantern's
 *  foot's x and z, the ground's edge in metres from it, and its front's
 *  glow, 0 to 1. */
export const groundSweepKey = fadeKey;
/** The key under which a ground mesh carries its beat: the roots' glow
 *  and the arena's radius. */
export const groundBeatKey = "nightGroundBeat";

/** What a mesh outside every sweep reads: no edge and no glow. */
const noSweep = new Vector4(0, 0, -1e4, 0);
const noBeat = new Vector2(0, 1);

const readKey = <Value>(object: unknown, key: string, none: Value) =>
    ((object as Object3D | undefined)?.userData[key] as Value | undefined) ??
    none;

const sweep = uniform(new Vector4())
    .setGroup(objectGroup)
    .onObjectUpdate(({ object }) => readKey(object, groundSweepKey, noSweep));
const beat = uniform(new Vector2())
    .setGroup(objectGroup)
    .onObjectUpdate(({ object }) => readKey(object, groundBeatKey, noBeat));

/** The key under which a ground mesh carries the lanterns its ground
 *  falls from, as `writeGroundLights` writes them. */
export const groundLightsKey = "nightGroundLights";
const noLight = new Vector4(0, 0, 1, 0);
const noLights: readonly Vector4[] = [];

/** Each of a mesh's lanterns: its foot's x and z, its light's radius, and
 *  1 while lit. */
const lightSlots = Array.from({ length: groundLightSlots }, (_, index) =>
    uniform(new Vector4())
        .setGroup(objectGroup)
        .onObjectUpdate(
            ({ object }) =>
                readKey(object, groundLightsKey, noLights)[index] ?? noLight,
        ),
);

/** Writes `lit` into `slots`, a mesh's lanterns as its ground reads them,
 *  and empties the slots past them. */
export function writeGroundLights(
    slots: Vector4[],
    lit: readonly GroundLight[],
) {
    for (let index = 0; index < groundLightSlots; index++) {
        const slot = (slots[index] ??= new Vector4());
        const light = lit[index];
        if (light) slot.set(light.x, light.z, light.radius, 1);
        else slot.copy(noLight);
    }
}

/** Texels a side of the root field: about 8 cm a texel at the top
 *  level's 40 m arena. */
const rootTexels = 1024;
/** One texel of the root field in units of the disc's radius. */
const rootTexel = 2 / rootTexels;
/** Texels inside a root's edge its glow rises over to its full, so a
 *  root's middle burns brightest. */
const rootRampTexels = 0.6;
/** Texels either side of a root's edge its channel darkens the soil
 *  over, falling to nothing outside. */
const rootChannelTexels = 1.1;
/** Texels a side of the detail's tile: about 6 mm a texel over its
 *  3 m, so a needle of the marks is two texels across. */
const detailTexels = 512;
/** The broad read's turn against the first, about 37°: no simple ratio of
 *  a right angle, so the two tiles' corners never meet again. */
const broadRotationRadians = 0.65;
/** The marks read's turn, about 63°: apart from the broad read's and no
 *  simple ratio of a right angle. */
const marksRotationRadians = 1.1;

/** A field's texture, filtered across texels and levels; with `levels`,
 *  its own mip chain from the base down, else one three generates. */
function createFieldTexture(
    bytes: Uint8Array,
    size: number,
    wrap: Wrapping,
    levels?: FieldLevel[],
) {
    const map = new DataTexture(
        bytes,
        size,
        size,
        RGBAFormat,
        UnsignedByteType,
    );
    map.wrapS = wrap;
    map.wrapT = wrap;
    map.magFilter = LinearFilter;
    map.minFilter = LinearMipmapLinearFilter;
    if (levels) map.mipmaps = levels;
    map.generateMipmaps = !levels;
    // ponytail: keep the masked soil at 0.2.5's rate until the sweep
    // can mark it as decoration.
    setFixedAnisotropy(map, 8);
    map.needsUpdate = true;
    return map;
}

const vec = (value: readonly number[]) => vec3(value[0], value[1], value[2]);

/** `look`'s ground material, its fields baked once. */
export function createGroundMaterial(look: GroundLook): Material {
    const rootField = createRootField(rootTexels, look.field);
    const roots = texture(
        createFieldTexture(
            rootField,
            rootTexels,
            ClampToEdgeWrapping,
            createRootLevels(rootField, rootTexels),
        ),
    );
    const detail = texture(
        createFieldTexture(
            createDetailField(detailTexels, look.field.seed),
            detailTexels,
            RepeatWrapping,
        ),
    );
    const material = new MeshStandardNodeMaterial({
        roughness: 0.95,
        metalness: 0,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
    });
    material.name = "night ground";
    const offset = positionWorld.xz.sub(sweep.xy);
    const distance = offset.length();
    const radius = max(beat.y, 1);
    const rooted = roots.sample(offset.div(radius.mul(2)).add(0.5));
    const soil = detail.sample(positionWorld.xz.div(look.detailMetres));
    const broad = detail.sample(
        rotate(positionWorld.xz, broadRotationRadians).div(look.broadMetres),
    );
    //  The soil's height, the two reads mixed, so neither's tile shows.
    const height = soil.b.add(broad.b).mul(0.5);
    //  Metres past the ground's edge, roughened by the soil: under 0 is
    //  the night's ground.
    const past = distance
        .sub(sweep.z)
        .add(height.sub(0.5).mul(look.roughness * 2));
    const inside = float(1).sub(smoothstep(-0.05, 0.05, past));
    //  A sweep with no reach, before the ground's beat or once it has
    //  drawn back, paints no soil however the detail roughens its edge.
    material.maskNode = past.lessThan(0).and(sweep.z.greaterThan(0));
    //  A root's edge, from the field's signed distance in units of the
    //  disc's radius: above 0 inside it. The roots fade out short of the
    //  wall.
    const edge = rooted.r.sub(0.5).mul(2 * rootBandTexels * rootTexel);
    const fade = float(1).sub(
        smoothstep(rootFade.from, rootFade.to, distance.div(radius)),
    );
    //  The soil, darker in a root's channel.
    const [dark, light] = look.soil;
    const channel = smoothstep(
        -rootChannelTexels * rootTexel,
        rootChannelTexels * rootTexel,
        edge,
    ).mul(fade);
    //  The marks: a third read of the detail on a tile turned and sized
    //  against both others, its place shifted by the broad read's height,
    //  so each copy of the tile lands a little apart and no group repeats
    //  on a lattice. The soil's height and slopes keep their own places.
    //  They gather where the soil's mixed height rises, so bare earth lies
    //  between groups, and go half as strong in a root's channel, so the
    //  roots stay the clearest line and the soil still shows round them.
    //  Centred on none, so the far levels keep the soil.
    const marks = detail.sample(
        rotate(positionWorld.xz, marksRotationRadians)
            .div(look.marksMetres)
            .add(broad.b.sub(0.5).mul(vec2(...look.marksDrift))),
    ).a;
    const gathered = smoothstep(
        look.marksGather[0],
        look.marksGather[1],
        height,
    );
    const marked = marks
        .sub(0.5)
        .mul(2 * look.marks)
        .mul(mix(float(look.marksFloor), float(1), gathered))
        .mul(float(1).sub(channel.mul(0.5)));
    //  Damp hollows where the broad read sinks: darker and still matte, a
    //  breakup at a stride's scale between the marks.
    const damp = float(1)
        .sub(smoothstep(look.damp.below[0], look.damp.below[1], broad.b))
        .mul(float(1).sub(channel));
    //  The earth brightest at a post, darkening toward its light's line,
    //  so the value falls away from the source under the pool's own fall.
    //  Read from the lit lanterns that reach this ground, the strongest at
    //  the spot, so two overlapping grounds paint the same soil.
    let near: Node<"float"> = float(0);
    for (let index = 0; index < groundLightSlots; index++) {
        const light = lightSlots[index];
        const reach = positionWorld.xz
            .sub(light.xy)
            .length()
            .div(max(light.z, 1));
        const share = float(1)
            .sub(smoothstep(look.falloff.from, look.falloff.to, reach))
            .mul(light.w);
        near = max(near, share);
    }
    //  Leaner soil where the mixed height sinks, darker and less orange,
    //  so the marks sit in a broken surface rather than on a wash.
    const lean = smoothstep(look.lean.below[0], look.lean.below[1], height)
        .oneMinus()
        .mul(float(1).sub(channel));
    material.colorNode = mix(vec(dark), vec(light), height)
        .mul(float(1).sub(channel.mul(look.channel)))
        .mul(float(1).add(marked))
        .mul(float(1).sub(damp.mul(look.damp.shade)))
        .mul(mix(vec(look.lean.tint), vec3(1), lean))
        .mul(mix(vec(look.falloff.far), vec3(1), near));
    //  Relief from the detail's slopes, on the disc's own normal.
    material.normalNode = transformNormalToView(
        normalize(
            normalGeometry.add(
                vec3(
                    soil.r.sub(0.5).mul(-look.relief),
                    0,
                    soil.g.sub(0.5).mul(-look.relief),
                ),
            ),
        ),
    );
    //  The roots glow by the beat's share, a slow pulse running out along
    //  them; the front burns just inside the moving edge.
    const pulse = sin(
        rooted.g
            .mul(look.pulseWaves * Math.PI * 2)
            .sub(gameTime.mul((Math.PI * 2) / look.pulseSeconds)),
    )
        .mul(0.5)
        .add(0.5);
    //  The glow fills the root to an edge as sharp as a pixel, held
    //  across a pixel's step of the edge, and burns hottest along its
    //  middle, so a root reads as a crack of light in a darker channel.
    const pixel = max(fwidth(edge), 1e-6);
    const filled = smoothstep(pixel.negate(), pixel, edge);
    const core = filled
        .mul(
            mix(
                float(0.55),
                float(1),
                clamp(edge.div(rootRampTexels * rootTexel), 0, 1),
            ),
        )
        .mul(fade);
    const rootGlow = core
        .mul(beat.x)
        .mul(mix(float(1), pulse, look.pulse))
        .mul(mix(float(1), float(look.tipGlow), rooted.g))
        .mul(mix(float(look.falloff.roots), float(1), near));
    const front = float(1)
        .sub(smoothstep(0, look.front, past.negate()))
        .mul(sweep.w);
    material.emissiveNode = vec(look.rootColour)
        .mul(rootGlow.mul(look.rootLight))
        .add(vec(look.frontColour).mul(front.mul(look.frontLight)))
        .mul(inside);
    return material;
}
