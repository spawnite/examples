import { gameTime } from "@spawnite/engine/nodes";
import { DoubleSide, type DataTexture } from "three";
import {
    abs,
    cameraPosition,
    cross,
    mod,
    step,
    attribute,
    cameraProjectionMatrix,
    cos,
    float,
    floor,
    fract,
    fwidth,
    Fn,
    If,
    int,
    ivec2,
    length,
    max,
    min,
    mix,
    modelViewMatrix,
    normalGeometry,
    cameraViewMatrix,
    positionGeometry,
    positionViewDirection,
    positionWorld,
    pow,
    screenCoordinate,
    select,
    sin,
    smoothstep,
    textureLoad,
    uniform,
    uv,
    varying,
    varyingProperty,
    vec2,
    vec3,
    vec4,
    viewportSize,
} from "three/tsl";
import {
    MeshBasicNodeMaterial,
    MeshPhysicalNodeMaterial,
    type Node,
} from "three/webgpu";
import { readSmokeFractal } from "../register/noise";
import type { CreatureFile } from "./kinds";
import { ShadeKind } from "../night/shades";
import { flareGoldFull } from "./shadeHits";

//  A creature's three materials, each drawn once for every creature of its
//  kind in view, the same for every kind but its height and its smoke's
//  axis:
//  the solid core, skinned from the baked bone matrices; its smoke cards,
//  skinned the same way, swayed by the wind and eroded by noise; and the
//  eyes and the spark, one card each a shade. The section's values: the
//  albedos `shadeAlbedo` gives, every emissive under the lowest bloom
//  threshold of the night's looks (the dawn's 0.8), the eyes never under
//  1.6% of the screen's height and the spark's halo never under 0.3%.

/** Each part's albedo, linear: a mass of shadow by day, under a lamp and
 *  under the moon. At the mass's 0.035, the rim's 0.1 and the smoke's
 *  0.025, the noon's sun at an exposure of 2.4 drew a body pale
 *  grey-beige, as light as the grass, and the lamp drew it brown (the
 *  creatures' shots, 2026-11-05). Hunt's monsters and Arc Raiders'
 *  machines keep their dark under any light (from memory). */
export const shadeAlbedo = {
    /** The core's solid mass: dark, yet enough for a lantern at 3 m to
     *  show a surface, and dark enough to keep its silhouette at 25 m. */
    mass: 0.025,
    /** Its edge at a grazing view, as velvet and fur turn paler under a
     *  low light: the outline in the moon's shadow, from the light that
     *  falls on it and none of its own. */
    rim: 0.045,
    /** The shag, half the mass. */
    strand: 0.0125,
    /** The smoke where it is thin and where it is thick, under the mass. */
    thinSmoke: 0.009,
    thickSmoke: 0.005,
};

/** The core's mass and shag albedos as the shader reads them, tunable on
 *  a live page as the Ashen's `ashenGlowColours` are. */
export const shadeDarkAlbedo = {
    mass: uniform(shadeAlbedo.mass),
    strand: uniform(shadeAlbedo.strand),
};

/** How gold a struck creature's fire burns, 0 to 1, from its wind
 *  record's w, the lift of its hit's flare, above zero on a weak spot:
 *  full gold from `flareGoldFull`. */
export const readFlareGold = (struck: Node<"float">) =>
    struck.div(flareGoldFull).clamp(0, 1);

/** What each shade hands its draws, one record each a shade. */
export const shadeRecords = {
    /** x, y, z of its feet, and its heading in radians about the upright. */
    place: "shadePlace",
    /** The clip it plays: its first row, its frames (negative for a clip
     *  that holds its last frame rather than loops), the frame it stands
     *  on, and the share of the clip it fades from. */
    clip: "shadeClip",
    /** The clip it fades from, alike, and how hurt it reads, 0 whole to 1
     *  failing. */
    fading: "shadeFading",
    /** The flame-biter's green skin and fire (1 for a biter, 0 otherwise),
     *  the heat of the notice or wind-up, the progress of the death and
     *  a seed. */
    state: "shadeState",
    /** The wind where it stands, along x and z in metres a second, its
     *  gust, 0 to 1, and its hit's lift of the crack, signed: above 0 on a
     *  weak spot's hit, whose gold `readFlareGold` reads from it, below 0
     *  on a body's, 0 with no hit. */
    wind: "shadeWind",
    /** The spark's middle in the chest, and its strength, 1 at rest. */
    spark: "shadeSpark",
    /** The eyes' middle, and how much of them shows, 0 to 1. */
    eyes: "shadeEyes",
    /** The spark's halo, on the aperture facing the eye, and its light:
     *  the spark's strength times how squarely that aperture faces. While
     *  it dies, its light is 0 and its place is where the killing hit
     *  struck, which it unravels from: a record of its own would pass
     *  WebGPU's 16 vertex attributes a draw. In the tell's over-draw,
     *  which draws no halo, its x and y are 1 where the camera's left eye
     *  and its right eye draw, and 0 where cover hides that eye. */
    halo: "shadeHalo",
} as const;

export const record = (name: string) =>
    attribute(name, "vec4") as unknown as Node<"vec4">;

/** The spark's cold blue-white, `#d6e6ff`, linear. */
const sparkColour = vec3(0.672, 0.791, 1);
/** A weak spot's gold, which a hit on it flares the spark to, linear. */
export const goldColour = vec3(1, 0.62, 0.12);
/** The ember a wound's tears and the death's edge glow, linear, its blue
 *  near 0 so the Deep's night grade, which spares only near-pure colour,
 *  keeps it, and their light. The death's edge passes the bloom
 *  threshold, as the hit's own embers do: a death is what a player must
 *  not miss. A tear glows at a sixth of it, under the threshold: at 1.4 a
 *  failing creature in play read as a body of burning holes rather than a
 *  dark predator (2026-11-08). */
const emberColour = vec3(1, 0.32, 0.0015);
export const deathLight = 2.8;
export const tearLight = 0.45;
/** The share of a fragment past the death's edge, and a tear's, that
 *  glows: the death's band is wide enough to read as a burning rim at
 *  15 m, a tear's a thin line round its hole. */
export const deathBand = 0.12;
export const tearBand = 0.035;
/** The tell's red, linear, its blue near 0 as the ember's: what a
 *  creature's head, eyes and spark burn as it notices a player and as it
 *  winds up a blow. The Ashen's chest burns a dimmer ember red at rest
 *  and swells with the tell, on its char and never its eyes. Apart from
 *  the wounds' orange ember, the weak spot's gold and the lamps' amber, as
 *  the night page's table of colours says; the same red as the engine's
 *  hurt flash on the player's own screen, so red on a creature's eyes and
 *  head always means a blow at the player. */
export const tellColour = vec3(1, 0.045, 0.0015);
/** Light per pixel of the eyes at full heat: a luminance of 0.59, three
 *  times the eyes' rest and under the lowest bloom threshold of the
 *  night's looks, the dawn's 0.8, so it reads alike at every quality
 *  level. At 1.6 the red read dim against a lamp's pool (the tell's shots
 *  at every level, 2026-11-05). */
const tellEyesLight = 2.4;
/** Light per pixel the heat gives the head round the eyes, and the share
 *  of it the smoke there takes. */
const tellHeadLight = 1;
const tellSmokeShare = 0.35;
/** The eyes' card, which the shader draws and the tell's over-draw tests
 *  for cover: the metres across its pair, its floors as a share of the
 *  screen's height and in pixels, how much wider and taller it grows at
 *  full heat, its height as a share of its width, each eye's middle and
 *  reach in card units, -1 to 1, and how squashed an eye is upright. */
export const eyesCard = Object.freeze({
    metres: 0.26,
    share: 0.016,
    pixels: 12,
    swell: 0.8,
    tall: 0.42,
    middle: 0.46,
    reach: 0.42,
    squash: 1.7,
});

/** A kind's eyes' card: the metres across its pair, its file's or
 *  `eyesCard`'s, its swell at full heat, `eyesCard`'s, and its floor on
 *  the screen as a share of its height and in buffer pixels, its file's or
 *  `eyesCard`'s. */
export const readEyesSize = (spec: CreatureFile) => ({
    metres: spec.eyesMetres ?? eyesCard.metres,
    share: spec.eyesFloor?.share ?? eyesCard.share,
    pixels: spec.eyesFloor?.pixels ?? eyesCard.pixels,
    swell: eyesCard.swell,
});

/** Metres across the eyes' card at `depth` metres before the camera, as
 *  the shader floors it: `projectionY` the projection's vertical scale,
 *  `rows` the drawing buffer's, `heat` the tell's, 0 to 1, and `size`
 *  the kind's, `readEyesSize`'s. */
export function measureEyesWide(
    depth: number,
    projectionY: number,
    rows: number,
    heat: number,
    size: ReturnType<typeof readEyesSize> = eyesCard,
) {
    const metresPerShare = (Math.max(depth, 0.05) * 2) / projectionY;
    return (
        Math.max(
            size.metres,
            metresPerShare * size.share,
            (metresPerShare / rows) * size.pixels,
        ) *
        (heat * size.swell + 1)
    );
}
/** The eyes' pale green-white, the reference's. */
const eyesColour = vec3(0.72, 0.9, 0.62);
/** Light per pixel of the spark's apertures and its halo's middle, the
 *  brightest thing on a shade: a luminance of 0.39 at rest and 0.62 at its
 *  flare, 1.6 times, under the lowest bloom threshold of the night's looks,
 *  the dawn's 0.8 (the night's, the Deep's and the dusk's are 0.85), by
 *  0.18 at the flare. */
const sparkLight = 0.5;
/** The eyes', under the spark and over the rim: a luminance of 0.19. A
 *  green-white reads brighter on the screen than the spark's blue-white
 *  of the same light, so the eyes sit at under half the spark's. */
const eyesLight = 0.22;
/** A watcher's, which carries no spark to compete with and is found by
 *  its eyes first: a luminance of 0.33, still under the lowest bloom
 *  threshold, the dawn's 0.8. */
const watcherEyesLight = 0.38;
/** Frames a strand's tip trails its root by through a clip. */
const strandLagFrames = 3;
//  Unreal's Groom and Unity's hair keep each strand's length under a
//  constraint (from memory). A trail by time alone grows with its bone's
//  speed: an arm's strands stood 10 to 52 times their length from where
//  they hang at its whip, a comb of lines.
/** How far a strand's point may trail where it would hang, as a share of
 *  its distance along the strand from its root: about 27 degrees of swing
 *  at its tip, whatever the clip's speed. */
export const strandTrailReach = 0.5;
/** A strand's least width, as a share of the screen's height: 1.5 pixels
 *  of Low's 1,080-row buffer, the same share at every level. */
const strandFloorShare = 1.5 / 1080;

/** Whether the skinning parts strands, and the scale it draws the body
 *  at, as a creature's file sets it. */
interface SkinningOptions {
    shag?: boolean;
    drawScale?: number;
    /** Bind-space metres the skin stands off itself along its normal,
     *  `x`, and up, `y`, as a flame's shell over the body does. */
    inflate?: Node<"vec2">;
}

/** Row `k` of `bone`'s matrix at the bake's `row`. */
const loadBoneRow = (
    bones: DataTexture,
    row: Node<"float">,
    bone: Node<"int">,
    k: number,
) => textureLoad(bones, ivec2(bone.mul(3).add(k), int(row)));

/** The two rows and the share between them of a clip's `span` at `lag`
 *  frames behind its frame: looped round its frames, or held at its
 *  ends. */
function readFrames(span: Node<"vec4">, lag: Node<"float">) {
    const isLooped = span.y.greaterThan(0);
    const last = abs(span.y).sub(1);
    const frame = span.z.sub(lag);
    const at = select(isLooped, mod(frame, last), frame.clamp(0, last));
    const whole = floor(at);
    const next = select(
        isLooped,
        mod(whole.add(1), last),
        min(whole.add(1), last),
    );
    return {
        from: span.x.add(whole),
        to: span.x.add(next),
        share: at.sub(whole),
    };
}

/** A bone's row `k` of the shade's clip and the one it fades from,
 *  `lagged` frames behind, blended by the fade: the rows each skinned
 *  point is moved by. */
function createRowReader(bones: DataTexture, lagged: Node<"float">) {
    const clip = record(shadeRecords.clip);
    const a = readFrames(clip, lagged);
    const b = readFrames(record(shadeRecords.fading), lagged);
    return (bone: Node<"int">, k: number) =>
        mix(
            mix(
                loadBoneRow(bones, a.from, bone, k),
                loadBoneRow(bones, a.to, bone, k),
                a.share,
            ),
            mix(
                loadBoneRow(bones, b.from, bone, k),
                loadBoneRow(bones, b.to, bone, k),
                b.share,
            ),
            clip.w,
        );
}

/** `v` turned about the upright to the shade's heading. */
function turnToHeading(v: Node<"vec3">) {
    const heading = record(shadeRecords.place).w;
    const c = cos(heading);
    const s = sin(heading);
    return vec3(
        c.mul(v.x).add(s.mul(v.z)),
        v.y,
        s.negate().mul(v.x).add(c.mul(v.z)),
    );
}

/** `bind`, a point in the bind space on the bones `index` at `weight`,
 *  carried by the shade's clip and stood in the world, as the skinning
 *  carries the body's skin there: a light that rides one point of the
 *  body, such as an eye in its socket. */
export function readCarriedPoint(
    bones: DataTexture,
    bind: Node<"vec3">,
    index: Node<"uvec4">,
    weight: Node<"vec4">,
    drawScale: number,
) {
    return Fn(() => {
        const readRow = createRowReader(bones, float(0));
        const point = vec4(bind, 1);
        const moved = vec3(0).toVar();
        for (const lane of ["x", "y", "z", "w"] as const) {
            const bone = int(index[lane]);
            moved.addAssign(
                vec3(
                    readRow(bone, 0).dot(point),
                    readRow(bone, 1).dot(point),
                    readRow(bone, 2).dot(point),
                ).mul(weight[lane]),
            );
        }
        return turnToHeading(moved.mul(drawScale)).add(
            record(shadeRecords.place).xyz,
        );
    })();
}

/** The shades' skinning: each vertex moved by its four bones' matrices,
 *  blended between two frames of the clip and the clip it fades from,
 *  then turned to the shade's heading and stood at its feet. Writes the
 *  normal as three's own skinning does, and the height over the feet for
 *  the erosion. */
export function createSkinning(
    bones: DataTexture,
    { shag = false, drawScale = 1, inflate }: SkinningOptions = {},
) {
    const place = record(shadeRecords.place);
    const height = varyingProperty("float", "vShadeHeight");
    const local = varyingProperty("vec3", "vShadeLocal");
    const isStrand = varyingProperty("float", "vShadeStrand");
    const turnedNormal = varyingProperty("vec3", "vShadeNormal");
    const skinIndex = attribute(
        "skinIndex",
        "uvec4",
    ) as unknown as Node<"uvec4">;
    const skinWeight = attribute(
        "skinWeight",
        "vec4",
    ) as unknown as Node<"vec4">;
    /** The skin, its strands floored on the screen where `isFloored`:
     *  the camera's pass, never a shadow pass, whose light's far camera
     *  would spread every strand across the shadow map. */
    const createSkin = (isFloored: boolean) =>
        Fn(() => {
            const normal = normalGeometry;
            //  The shag's strands: where a strand lies along itself, 0 at its
            //  root and 1 at its tip, which side of it a vertex stands, and its
            //  direction and width in the bind space. The mass carries none.
            const strandAt = (
                attribute("color", "vec4") as unknown as Node<"vec4">
            ).y;
            const strandSide = (
                attribute("color", "vec4") as unknown as Node<"vec4">
            ).z;
            //  Its direction and width ride two UV maps, which glTF's flip of v
            //  turns over.
            const strandA = attribute("uv", "vec2") as unknown as Node<"vec2">;
            const strandB = attribute("uv1", "vec2") as unknown as Node<"vec2">;
            const ahead = vec3(strandA.x, float(1).sub(strandA.y), strandB.x)
                .mul(2)
                .sub(1);
            const strandWidth = float(1).sub(strandB.y);
            //  Each strand's length, which the colour's alpha carries.
            const strandLength = (
                attribute("color", "vec4") as unknown as Node<"vec4">
            ).w;
            const point = vec4(positionGeometry, 1);
            //  The tip trails the root through the clip, as hair lags a body.
            const lag = shag ? strandAt.mul(strandLagFrames) : float(0);
            const readRowAt = (lagged: Node<"float">) =>
                createRowReader(bones, lagged);
            const readRow = readRowAt(lag);
            const moved = vec3(0).toVar();
            const turned = vec3(0).toVar();
            const along = vec3(0).toVar();
            for (const lane of ["x", "y", "z", "w"] as const) {
                const bone = int(skinIndex[lane]);
                const weight = skinWeight[lane];
                const r0 = readRow(bone, 0).toVar();
                const r1 = readRow(bone, 1).toVar();
                const r2 = readRow(bone, 2).toVar();
                moved.addAssign(
                    vec3(r0.dot(point), r1.dot(point), r2.dot(point)).mul(
                        weight,
                    ),
                );
                turned.addAssign(
                    vec3(
                        r0.xyz.dot(normal),
                        r1.xyz.dot(normal),
                        r2.xyz.dot(normal),
                    ).mul(weight),
                );
                if (shag)
                    along.addAssign(
                        vec3(
                            r0.xyz.dot(ahead),
                            r1.xyz.dot(ahead),
                            r2.xyz.dot(ahead),
                        ).mul(weight),
                    );
            }
            if (shag) {
                //  A strand's point trails where it would hang by at most
                //  `strandTrailReach` of its way from the root.
                If(strandWidth.greaterThan(0.0001), () => {
                    const readHanging = readRowAt(float(0));
                    const hanging = vec3(0).toVar();
                    for (const lane of ["x", "y", "z", "w"] as const) {
                        const bone = int(skinIndex[lane]);
                        hanging.addAssign(
                            vec3(
                                readHanging(bone, 0).dot(point),
                                readHanging(bone, 1).dot(point),
                                readHanging(bone, 2).dot(point),
                            ).mul(skinWeight[lane]),
                        );
                    }
                    const trail = moved.sub(hanging);
                    const reach = strandLength
                        .mul(strandAt)
                        .mul(strandTrailReach);
                    moved.assign(
                        hanging.add(
                            trail.mul(
                                min(
                                    float(1),
                                    reach.div(max(length(trail), 1e-5)),
                                ),
                            ),
                        ),
                    );
                });
            }
            height.assign(moved.y);
            local.assign(moved);
            const heading = turnToHeading;
            //  The lighting's normal is the material's own, in view space:
            //  three builds its view normal ahead of a position node's writes,
            //  so the geometry's unskinned normal would light it.
            turnedNormal.assign(heading(turned).normalize());
            //  Scaled about the feet after the height and the local point
            //  are written, so the erosion and the smoke's wrap read the
            //  baked body's metres at any scale.
            const placed = drawScale === 1 ? moved : moved.mul(drawScale);
            const world = heading(placed).add(place.xyz).toVar();
            if (inflate)
                world.addAssign(
                    heading(turned)
                        .normalize()
                        .mul(inflate.x)
                        .add(vec3(0, inflate.y, 0))
                        .mul(drawScale),
                );
            if (!shag) return world;
            isStrand.assign(step(0.0001, strandWidth));
            //  A strand parts across the view by its width, so it never thins
            //  to nothing edge-on, and never under its floor on the screen.
            const toEye = cameraPosition.sub(world);
            //  This way round, each strip faces the eye, as its winding asks.
            const across = cross(toEye, heading(along)).normalize();
            const metresPerShare = toEye
                .length()
                .mul(2)
                .div(cameraProjectionMatrix.mul(vec4(0, 1, 0, 0)).y);
            const width = (
                isFloored
                    ? max(strandWidth, metresPerShare.mul(strandFloorShare))
                    : strandWidth
            ).mul(step(0.0001, strandWidth));
            return world.add(across.mul(width.mul(strandSide.sub(0.5))));
        });
    //  The mesh stands at the world's origin, so its own space is the
    //  world's.
    const normal = cameraViewMatrix
        .mul(vec4(turnedNormal, 0))
        .xyz.normalize()
        .toVar("shadeViewNormal");
    const skin = createSkin(true);
    const shadowSkin = createSkin(false);
    return { skin, shadowSkin, height, local, normal, isStrand };
}

/** A dither threshold, 0 to 1, fixed to the screen's pixels: Jimenez's
 *  interleaved gradient noise, which Unreal's and Unity's dithered fades
 *  use. */
const readDither = () =>
    fract(
        fract(
            screenCoordinate.x
                .mul(0.06711056)
                .add(screenCoordinate.y.mul(0.00583715)),
        ).mul(52.9829189),
    );

/** Metres a death unravels across, as a share of a body's height: an
 *  upright body's height. */
export const reachOfUpright = 1;

/** How far the death's unravelling has eaten out from `origin`, the point
 *  the killing hit struck, through a body `reach` metres across: slow
 *  through the first third so the body's fall reads, then eating the rest
 *  by the end. At its first pace the body was gone in a quarter second and
 *  the effect obscured the creature's death.
 *  Where `opensAtWound`, a kill burns a hole at the wound on its first
 *  frame, with its ash and its sound, where the curve alone left the wound
 *  whole for 0.2 s after them. The hole's first reach and pace are
 *  estimates for the play check. A fold, which has no wound, and the
 *  warden keep the curve.
 *  Returns how far each fragment stands past the unravelling's edge, 0 at
 *  the edge: a fragment under 0 is gone. Never a fade: each fragment
 *  stands or is gone. */
export function readUnravel(
    origin: Node<"vec3">,
    death: Node<"float">,
    reach: number,
    opensAtWound: boolean,
) {
    const grain = readSmokeFractal(positionWorld.mul(5.5));
    const level = positionWorld
        .distance(origin)
        .div(reach)
        .add(grain.sub(0.5).mul(0.5));
    const eaten = pow(death, 1.3).mul(1.5);
    if (!opensAtWound) return level.sub(eaten.sub(0.25));
    const opening = step(0.0001, death).mul(death.mul(0.3).add(0.33));
    return level.sub(max(eaten, opening).sub(0.25));
}

/** The holes a wound tears in a body, `wound` 0 to 1: how far each
 *  fragment stands past the nearest hole's edge, 0 at the edge, under 0
 *  inside. A whole body has none. */
export function readTears(wound: Node<"float">, seed: Node<"float">) {
    const grain = readSmokeFractal(
        positionWorld.mul(2.6).add(vec3(seed.mul(17), 0, seed.mul(29))),
    );
    //  The upper tail of the noise, wider as it fails, few enough that
    //  the body still reads as one dark mass.
    const cut = float(0.9).sub(wound.mul(0.06));
    return select(wound.greaterThan(0.01), cut.sub(grain), float(1));
}

/** The creatures' solid core, one draw for every creature of `spec`'s
 *  kind at one level of detail. */
export function createShadeCoreMaterial(
    bones: DataTexture,
    spec: CreatureFile,
    { shag = true } = {},
) {
    //  Diffuse alone, as the smoke: with the moon low behind the eye, a
    //  0.04 specular over the 0.012 mass drew a glossy highlight down a
    //  body's chest and a blue sheen over every body (the creatures'
    //  shots, 2026-11-05), and fur and smoke have no shine.
    const material = new MeshPhysicalNodeMaterial({ specularIntensity: 0 });
    material.name = `${spec.kind} core`;
    const { skin, shadowSkin, normal, isStrand } = createSkinning(bones, {
        shag,
        drawScale: spec.drawScale,
    });
    const state = record(shadeRecords.state);
    const eyes = record(shadeRecords.eyes);
    const wound = record(shadeRecords.fading).w;
    const origin = record(shadeRecords.halo).xyz;
    material.positionNode = skin();
    //  The shadow pass parts each strand by its own width alone.
    material.castShadowPositionNode = shadowSkin();
    material.normalNode = normal;
    //  A dark matte mass whose edge turns paler at a grazing view.
    const facing = normal.dot(positionViewDirection).abs().clamp();
    //  Kept low, so the rim, spread over far more pixels, never competes
    //  with the eyes.
    const rim = pow(float(1).sub(facing), 4);
    //  The shag takes no rim, and half the mass's dark: lit by its
    //  root's normal, a rim would draw every strand pale against the sky,
    //  and at the mass's 0.03 a column covered in shag read as lit straw in
    //  a claim's pool (the siege bench at Low, 2026-11-03).
    material.colorNode = mix(
        mix(vec3(shadeDarkAlbedo.mass), vec3(shadeAlbedo.rim), rim),
        vec3(shadeDarkAlbedo.strand),
        isStrand,
    );
    material.roughnessNode = float(0.9);
    material.metalnessNode = float(0);
    const unravel = readUnravel(
        origin,
        state.z,
        spec.height * reachOfUpright * (spec.drawScale ?? 1),
        spec.kind !== ShadeKind.Watcher,
    );
    const tears = readTears(wound, state.w);
    //  The death's edge and a wound's tears glow as embers, in a thin band
    //  of the fragments still standing.
    const deathEdge = float(1)
        .sub(smoothstep(0, deathBand, unravel))
        .mul(step(0.0001, state.z));
    const tearEdge = float(1)
        .sub(smoothstep(0, tearBand, tears))
        .mul(tearLight);
    //  The head round the eyes burns the tell's red with the heat, out to
    //  the kind's head, so the tell shows where the eyes do and wherever
    //  the head stands clear of the player's own body.
    const head = readHeadGlow(eyes.xyz, spec.headReach * (spec.drawScale ?? 1));
    material.emissiveNode = tellColour
        .mul(head.mul(state.y).mul(tellHeadLight))
        .add(emberColour.mul(max(deathEdge.mul(deathLight), tearEdge)));
    material.maskNode = unravel.greaterThan(0).and(tears.greaterThan(0));
    return material;
}

/** How much of the head's glow a point takes: full at the eyes, gone at
 *  `reach` metres from them, squared so it falls off as a light does. */
function readHeadGlow(eyes: Node<"vec3">, reach: number) {
    const near = float(1).sub(
        smoothstep(0.04, reach, positionWorld.distance(eyes)),
    );
    return near.mul(near);
}

/** The shades' smoke cards, one draw for every shade: dithered, out of the
 *  shadow pass, swayed by the wind, drawn in through the wind-up, and eroded
 *  at its edges and its feet. */
export function createShadeSmokeMaterial(
    bones: DataTexture,
    spec: CreatureFile,
) {
    //  Diffuse alone: a card seen near edge-on reflected the night sky at
    //  full Fresnel whatever its albedo, a pale shape through the body
    //  (a black, unlit test of it at 20 m, 2026-11-03), and smoke has no
    //  shine.
    const material = new MeshPhysicalNodeMaterial({ specularIntensity: 0 });
    material.name = `${spec.kind} smoke`;
    material.side = DoubleSide;
    //  The dither alone decides coverage, the same in buffer pixels at
    //  every quality level: alpha to coverage would hide differently where
    //  a level draws MSAA.
    const { skin, height, local, normal } = createSkinning(bones, {
        drawScale: spec.drawScale,
    });
    material.normalNode = normal;
    const state = record(shadeRecords.state);
    const wind = record(shadeRecords.wind);
    const spark = record(shadeRecords.spark);
    const card = uv();
    material.positionNode = Fn(() => {
        const at = skin().toVar();
        //  Higher on a card sways further, its foot held by the body.
        const lift = card.y;
        const sway = sin(
            gameTime.mul(1.7).add(state.w.mul(6.28)).add(card.x.mul(2.1)),
        );
        const blow = vec3(wind.x, 0, wind.y).mul(
            lift
                .mul(0.05)
                .mul(sway.mul(0.5).add(1))
                .add(lift.mul(wind.z).mul(0.04)),
        );
        //  The heat draws the smoke in toward the chest, as at the
        //  wind-up's flare before the tell turned red.
        const drawn = mix(at, spark.xyz, state.y.mul(0.28));
        return drawn.add(blow);
    })();
    const inside = vec2(fract(card.x), card.y);
    const which = floor(card.x);
    //  Each smoothstep runs low to high: WGSL leaves one that runs the
    //  other way undefined.
    const edge = smoothstep(0, 0.32, inside.x)
        .mul(float(1).sub(smoothstep(0.62, 1, inside.x)))
        .mul(smoothstep(0, 0.22, inside.y))
        .mul(float(1).sub(smoothstep(0.5, 1, inside.y)));
    //  Drifting up and back, each card and each shade its own.
    //  Combed back along the body, as the reference's smoke streams off
    //  it: the noise drawn long along the card and fine across it, so it
    //  breaks into strands, drifting back and rising slowly.
    const drift = vec3(
        inside.x.mul(2.6).add(gameTime.mul(0.22)),
        inside.y.mul(8).sub(gameTime.mul(0.12)),
        which.mul(7.3).add(state.w.mul(31)),
    );
    const grain = readSmokeFractal(drift);
    //  A wound thins the smoke.
    const burn = record(shadeRecords.fading).w.mul(0.14);
    const body = smoothstep(burn.add(0.46), burn.add(0.62), grain);
    //  Thinned at the feet, so it stands in the ground's own dark.
    const feet = smoothstep(0.02, 0.22, height);
    //  Wrapping the body and eroding outward from it: thick against the
    //  mass, gone half a metre off its axis, which runs up the body's
    //  middle, so its smoke wraps a little wider than its 0.35 to 0.45 m
    //  column.
    const offAxis = vec2(local.x, local.z).length().mul(0.8);
    const wrap = float(1).sub(smoothstep(0.26, 0.62, offAxis));
    const density = edge
        .mul(body)
        .mul(feet)
        .mul(wrap)
        .mul(float(1).sub(state.z));
    //  The smoke's own noise decides its coverage; the dither only softens
    //  a narrow band at the erosion's edge, so the smoke shows no speckle
    //  against the sky.
    material.maskNode = density.greaterThan(
        float(0.4).add(readDither().sub(0.5).mul(0.3)),
    );
    //  Under the mass's own dark, darker where it is thick, so in the
    //  moon the whole stays darker than the ground round it: smoke paler
    //  than the mass matched the snow behind, holes in the body at 12 to
    //  20 m (the lineup at Low, 2026-11-03).
    material.colorNode = mix(
        vec3(shadeAlbedo.thinSmoke),
        vec3(shadeAlbedo.thickSmoke),
        smoothstep(0.15, 0.5, density),
    );
    const head = readHeadGlow(
        record(shadeRecords.eyes).xyz,
        spec.headReach * 1.3 * (spec.drawScale ?? 1),
    );
    material.emissiveNode = tellColour.mul(
        head.mul(state.y).mul(tellHeadLight * tellSmokeShare),
    );
    return material;
}

/** The eyes and the spark: a card each a shade, facing the eye, floored to
 *  a share of the screen's height at any distance and render scale, under
 *  the scene's fog, hidden by whatever stands in front. */
class ShadeLightsMaterial extends MeshBasicNodeMaterial {
    private readonly view: Node<"vec3">;

    constructor(spec: CreatureFile, overDraw = false) {
        super();
        this.name = "shade eyes and sparks";
        this.transparent = true;
        this.depthWrite = false;
        this.lights = false;
        const eyes = record(shadeRecords.eyes);
        const spark = record(shadeRecords.halo);
        const heat = record(shadeRecords.state).y;
        const corner = positionGeometry;
        const isSpark = corner.z.greaterThan(0.5);
        const centre = select(isSpark, spark.xyz, eyes.xyz);
        const point = modelViewMatrix.mul(vec4(centre, 1)).toVar();
        const depth = max(point.z.negate(), 0.05).toVar();
        //  Metres across a share of the screen's height at this depth.
        const metresPerShare = depth
            .mul(2)
            .div(cameraProjectionMatrix.mul(vec4(0, 1, 0, 0)).y);
        //  The eyes' pair, 0.26 m across, never under 1.6% of the screen's
        //  height, twice the section's 0.8%: on a 540-row buffer, Low under
        //  dynamic resolution's floor, 0.8% draws the pair as one dot past
        //  25 m, and 1.6% keeps two points about 4 pixels apart. The halo's
        //  bright middle 0.12 m, never under 0.3%, its soft edge out to
        //  twice that.
        //  And never under 12 pixels of the level's own drawing buffer, so a
        //  small buffer (Minimum under dynamic resolution's floor, 270 rows)
        //  keeps two points of a pixel or more each, apart.
        //  Read into a value first: Chrome's WebGPU compiler refuses a
        //  swizzle of the uniform's own, as the engine's glow sprites say.
        const viewport = viewportSize.toVar();
        const metresPerPixel = metresPerShare.div(viewport.y);
        //  The heat swells the pair past every floor, so the tell grows on
        //  the screen at any distance and level alike.
        const floor = readEyesSize(spec);
        const eyesWide = max(
            max(float(floor.metres), metresPerShare.mul(floor.share)),
            metresPerPixel.mul(floor.pixels),
        ).mul(heat.mul(floor.swell).add(1));
        const sparkWide = max(float(0.07), metresPerShare.mul(0.003)).mul(2.6);
        const wide = select(isSpark, sparkWide, eyesWide);
        const tall = select(isSpark, sparkWide, eyesWide.mul(eyesCard.tall));
        //  A few centimetres toward the eye, clear of the surface each sits
        //  on: the halo stands on the aperture that faces the eye, so it
        //  never parallaxes off the body; a trunk or a bank in front still
        //  hides both.
        const pull = min(
            select(isSpark, float(0.04), float(0.05)),
            depth.mul(0.5),
        );
        const scale = depth.sub(pull).div(depth);
        const shown = select(isSpark, spark.w, eyes.w);
        this.view = select(
            shown.greaterThan(0.001),
            point.xyz
                .mul(scale)
                .add(
                    vec3(
                        corner.x.mul(wide).mul(0.5),
                        corner.y.mul(tall).mul(0.5),
                        0,
                    ),
                ),
            vec3(0, 0, 1),
        );
        this.positionNode = centre;
        const local = varying(corner.xy, "vShadeCorner");
        const kind = varying(select(isSpark, float(1), float(0)), "vShadeKind");
        const gold = varying(
            readFlareGold(record(shadeRecords.wind).w),
            "vShadeGold",
        );
        const hot = varying(heat, "vShadeHeat");
        const strength = varying(shown, "vShadeShown");
        //  How far past its own size the floor holds the eyes' card: the
        //  points swell into it, so far eyes stay two points, not specks.
        const floored = varying(
            metresPerShare.mul(floor.share).div(floor.metres).sub(1).clamp(),
            "vShadeFloored",
        );
        //  Two soft points 0.12 m apart across the card.
        //  Almond-shaped, wider than tall.
        const aspect = vec2(
            local.x,
            local.y.mul(eyesCard.tall).mul(eyesCard.squash),
        );
        //  The over-draw drops an eye cover hides, pushed past its reach.
        const passes = overDraw
            ? varying(spark.xy, "vShadePasses")
            : vec2(1, 1);
        const eye = min(
            length(aspect.sub(vec2(eyesCard.middle, 0))).add(
                float(1).sub(passes.y).mul(9),
            ),
            length(aspect.add(vec2(eyesCard.middle, 0))).add(
                float(1).sub(passes.x).mul(9),
            ),
        );
        //  Each level's own drawing buffer floors the thin parts, in its
        //  own pixels: a card unit's pixels from the card's derivative, so
        //  a point or a ray never falls under a pixel and drops out at a
        //  level with fewer rows (40 m read 0.49% at Minimum against 1.02%
        //  at Low before).
        const pixel = fwidth(local);
        //  Each point stays inside its own half of the card, so the floor
        //  never merges the pair: the points sit 0.46 out from the middle.
        const eyeCore = min(
            max(mix(0.1, 0.16, floored), pixel.x.mul(1.2)),
            0.2,
        );
        const eyeFalloff = min(
            max(mix(0.14, 0.22, floored), pixel.x.mul(1.5)),
            float(eyesCard.reach).sub(eyeCore),
        );
        const eyeShape = max(
            float(1).sub(smoothstep(eyeCore, eyeCore.add(eyeFalloff), eye)),
            //  A soft halo round each eye, inside its own half of the card.
            float(1)
                .sub(smoothstep(eyeCore, float(eyesCard.reach), eye))
                .mul(spec.eyesHalo ?? 0),
        );
        //  A small bright point with four thin rays, the reference's
        //  starred spark, its rays shorter than the halo's reach.
        const radius = length(local);
        const middle = float(1).sub(smoothstep(0.05, 0.32, radius));
        const rayX = max(float(0.02), pixel.y.mul(0.8));
        const rayY = max(float(0.02), pixel.x.mul(0.8));
        const rays = max(
            float(1).sub(smoothstep(rayX, rayX.add(0.05), abs(local.y))),
            float(1).sub(smoothstep(rayY, rayY.add(0.05), abs(local.x))),
        ).mul(float(1).sub(smoothstep(0.2, 0.95, radius)));
        const sparkShape = max(middle.mul(middle), rays.mul(0.6));
        const shape = select(kind.greaterThan(0.5), sparkShape, eyeShape);
        const colour = select(
            kind.greaterThan(0.5),
            //  A soft halo round the apertures, under their own light.
            mix(mix(sparkColour, tellColour, hot), goldColour, gold)
                .mul(sparkLight * 0.6)
                .mul(strength),
            mix(
                eyesColour.mul(
                    spec.eyesLight ??
                        (spec.hasSpark ? eyesLight : watcherEyesLight),
                ),
                tellColour.mul(tellEyesLight),
                hot,
            ),
        );
        const alpha = shape.mul(
            select(kind.greaterThan(0.5), float(1), strength),
        );
        this.colorNode = vec4(colour, alpha);
        this.maskNode = alpha.greaterThan(0.004);
    }

    override setupPositionView() {
        return this.view as ReturnType<
            MeshBasicNodeMaterial["setupPositionView"]
        >;
    }
}

export const createShadeLightsMaterial = (spec: CreatureFile) =>
    new ShadeLightsMaterial(spec);

/** The eyes of a creature winding up on the page's own player, drawn over
 *  the player's own body: from the shoulder camera a low creature straight ahead
 *  stands at the player's knee, where the player's legs hide its tell (the
 *  tell's shots, 2026-11-05). Its records hold only those creatures, so it
 *  shows the target its own attacker alone, while the cast runs, and each
 *  eye only while the herd finds no cover and no other character over it;
 *  For Honor's and Ghost of Tsushima's attack glints draw over the scene
 *  the same way (from memory). */
export function createShadeTellOverMaterial(spec: CreatureFile) {
    const material = new ShadeLightsMaterial(spec, true);
    material.name = "shade tell over";
    material.depthTest = false;
    return material;
}
