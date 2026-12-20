import {
    Color,
    NoColorSpace,
    RepeatWrapping,
    SRGBColorSpace,
    Vector2,
    type Texture,
} from "three";
import {
    attribute,
    cameraPosition,
    color,
    exp,
    float,
    luminance,
    max,
    mix,
    pow,
    positionWorld,
    sin,
    smoothstep,
    texture,
    uv,
    vec3,
} from "three/tsl";
import { MeshStandardNodeMaterial, type Node } from "three/webgpu";
import { loadImageTexture, type ModelMaterial } from "@spawnite/engine";
import { gameTime, inverseExposure } from "@spawnite/engine/nodes";

//  The Heart's stump's one material, apart from its family so that only
//  the yard's dynamic import reaches three's WebGPU build, which the page
//  fetches as it makes its renderer, never the first load
//  (`test/build.test.ts`). It takes what it reads of the game from its
//  caller and imports nothing else of the game's, so the build writes it
//  as one chunk.

/** What the material reads of the game: the glow's share, which the yard
 *  eases toward the site's state, and the share a fallen Heart keeps, the
 *  point on the ground under the stump's axis, how far the hour is into
 *  the night, the night's screen exposure, which the glow is held
 *  through, and the smoke the Heart stands in at night. */
export interface HeartStumpGlow {
    share: Node<"float">;
    fallenShare: number;
    foot: Node<"vec3">;
    night: Node<"float">;
    nightExposure: number;
    smoke: HeartSmoke;
}

/** The smoke's fog, from clear at `near` metres to whole at `far`, and its
 *  air, thickening by `density` a metre from `start` to `opacity` at most,
 *  as the Deep's band air lays them. */
export interface HeartSmoke {
    near: number;
    far: number;
    start: number;
    density: number;
    opacity: number;
}

/** The ember the hollow's coals and the roots' veins give off: a coal's
 *  orange, never the forts' cold lamp, so the Heart is told from a fort at
 *  a distance. */
const emberColor = new Color("#ff4a08");

/** The coals' cores, near yellow. */
const coreColor = new Color("#ff9a2a");
/** How much of the frame's exposure the glow is held through: 1 would
 *  draw it as bright on the screen at noon as at night, where the day's
 *  grade washes it pink; at 0.45 it keeps part of the day's exposure and
 *  stays an ember's orange by day (est. from the look rounds' shots). */
const dayHold = 0.45;
/** The glow's strength over the ember's colour at a corner of full paint,
 *  past bloom's knee where the level draws bloom. */
const glowStrength = 2.8;
/** How many times over the glow burns at most to outlast the smoke: the
 *  scene's fog blends a surface's light toward its colour with distance,
 *  a fire's as much as the bark's, and the Deep's fourth band at night
 *  lets about 3% through at 60 m, which drowned the Heart's mouth to a
 *  faint dot. */
const smokeOutburn = 30;
/** How the embers keep their glow with distance: past `near` metres a
 *  corner keeps it in step with its own heat up to `dense`, so the roots'
 *  faint veins and the bark's scattered embers lift no pale shape over
 *  the whole stump through the smoke's outburn, while the mouth's coals
 *  burn on (est. from the look rounds' shots). */
const sparse = { near: 25, far: 55, dense: 0.3 };
/** The char's own smoulder, over the bark, past `smoulder.near` metres
 *  and as the night falls: through the smoke the stump's outline reads as a
 *  dull red shape lit from its mouth, where the embers alone read as
 *  scattered sparks. It fades up the trunk from `smoulder.low` metres to
 *  `smoulder.crown`'s share at `smoulder.high`, so the crown sinks into the
 *  smoke as a shape lit from below rather than one flat card, and a
 *  fallen Heart keeps `smoulder.fallen` of it, a dark stump still marked
 *  (est. from the look rounds' shots). */
const smoulder = {
    color: [0.35, 0.06, 0.02],
    strength: 0.017,
    near: 25,
    far: 55,
    low: 1.5,
    high: 9,
    crown: 0.12,
    fallen: 0.4,
};

/** The family's one material: the char's corner colours, matte, and the
 *  corners' alpha given off as ember light, held through the frame's
 *  exposure as the warden's embers are, breathing slowly, at the site's
 *  share. */
function buildHeartStumpMaterial({
    share,
    fallenShare,
    foot,
    night,
    nightExposure,
    smoke,
}: HeartStumpGlow) {
    const material = new MeshStandardNodeMaterial({
        roughness: 0.95,
        metalness: 0,
    });
    material.name = "heart-stump-char";
    const paint = attribute("color", "vec4") as unknown as Node<"vec4">;
    //  The bark's grain as light and shade over the char's colours: the
    //  map's brightness over its mean, its smallest level, so the char
    //  keeps its colour and the plates and fissures carry the detail.
    const bark = readTile(barkFile, SRGBColorSpace);
    const grain = luminance(texture(bark, uv()).rgb).div(
        max(luminance(texture(bark, uv()).level(float(16)).rgb), float(0.02)),
    );
    material.colorNode = paint.xyz.mul(mix(float(1), grain, grainShare));
    material.normalMap = readTile(barkReliefFile, NoColorSpace);
    material.normalScale = new Vector2(0.9, 0.9);
    //  Embers glow from the bark's fissures, its plates dark over them:
    //  the grain's shade turned round, so a glowing wall keeps its
    //  texture rather than reading as one lit sheet.
    const fissures = float(1.9).sub(grain).clamp(float(0.15), float(1.5));
    const lit = smoothstep(0.02, 1, paint.w).mul(fissures);
    //  The hottest corners, the coals' cores, burn toward yellow.
    const hue = mix(
        color(emberColor),
        color(coreColor),
        smoothstep(0.85, 1, paint.w),
    );
    //  A coal's breath: slow, and out of step across the bed by the
    //  corner's own glow, so the bed never pulses as one.
    const breath = mix(
        float(0.82),
        float(1),
        sin(gameTime.mul(1.3).add(paint.w.mul(17)))
            .mul(0.5)
            .add(0.5),
    );
    //  ponytail: the engine's fog takes a material's emission as it takes
    //  its lit colour, where its glow sprites take theirs as light through
    //  the fog. This outburns the smoke by what it lets through at the
    //  corner's distance, from the band's own numbers, so the embers read
    //  through it as brightly as close by, fading in with the night,
    //  whose smoke it reads. An emission the fog takes as light, as the
    //  sprites' is, lifts it.
    const away = positionWorld.distance(cameraPosition);
    const fogged = away
        .sub(smoke.near)
        .div(smoke.far - smoke.near)
        .clamp(0, 1);
    const air = max(
        exp(away.sub(smoke.start).max(0).mul(-smoke.density)),
        float(1 - smoke.opacity),
    );
    const through = mix(
        float(1),
        float(1)
            .sub(fogged)
            .mul(air)
            .max(1 / smokeOutburn),
        night,
    );
    //  The glow's share from the fallen Heart's to the lit one's, so the
    //  smoulder keeps `smoulder.fallen` of itself once the warden falls.
    const standing = share
        .sub(fallenShare)
        .div(1 - fallenShare)
        .clamp(0, 1);
    const rise = smoothstep(
        smoulder.low,
        smoulder.high,
        positionWorld.y.sub(foot.y),
    );
    const char = vec3(...smoulder.color)
        .mul(smoulder.strength)
        .mul(smoothstep(smoulder.near, smoulder.far, away))
        .mul(mix(float(1), float(smoulder.crown), rise))
        .mul(mix(float(smoulder.fallen), float(1), standing))
        .mul(night);
    const thinned = mix(
        float(1),
        paint.w.div(sparse.dense).min(1),
        smoothstep(sparse.near, sparse.far, away).mul(night),
    );
    material.emissiveNode = hue
        .mul(lit)
        .mul(thinned)
        .mul(breath)
        .mul(share)
        .add(char)
        .mul(glowStrength)
        .div(through)
        .mul(pow(inverseExposure.mul(nightExposure), dayHold));
    return material;
}

/** The dead wood's painted bark, its plates and fissures, and its relief:
 *  the stump's UVs lay one tile over about 1.6 m round and 2.4 m up. */
const barkFile = "assets/forest/deadwood-bark-painted.webp";
const barkReliefFile = "assets/forest/deadwood-bark-normal.webp";
/** How strongly the bark's grain shades the char's colours, from none to
 *  the painted map's whole range (est.). */
const grainShare = 0.85;

function readTile(file: string, colorSpace: string): Texture {
    //  A glTF file's texture coordinates start at the image's top.
    const tile = loadImageTexture(file, { flipY: false });
    tile.wrapS = RepeatWrapping;
    tile.wrapT = RepeatWrapping;
    tile.colorSpace = colorSpace;
    return tile;
}

/** The stump's material on `glow`, made once for both levels. */
export function createHeartStumpMaterial(glow: HeartStumpGlow): ModelMaterial {
    let shared: MeshStandardNodeMaterial | null = null;
    return () => (shared ??= buildHeartStumpMaterial(glow));
}
