import {
    AdditiveBlending,
    ClampToEdgeWrapping,
    Color,
    DataTexture,
    LinearFilter,
    type ColorRepresentation,
    DoubleSide,
    type Material,
    MeshBasicMaterial,
    MeshStandardMaterial,
    NoColorSpace,
    RGBAFormat,
    RepeatWrapping,
    SRGBColorSpace,
    type Texture,
    UnsignedByteType,
} from "three";
import {
    attribute,
    dFdx,
    dFdy,
    Fn,
    If,
    int,
    log2,
    max,
    mix,
    positionView,
    round,
    smoothstep,
    texture,
    uniform,
    uv,
    vec2,
    vec4,
} from "three/tsl";
import type { Node } from "three/webgpu";
import {
    definePaintedSurface,
    loadImageTexture,
    type ModelMaterial,
    paintedSurface,
    readWornMaterials,
    setExposureWeight,
    setFixedAnisotropy,
} from "@spawnite/engine";
import { roofColors } from "../home/look";
import { createGunGlowMap, type GunGlow } from "../weapons/gunGlow";
import { holdNightGlow } from "../effects/heldGlow";
import { floorRock } from "./floorMaterials";
import { shareEqualOriginals } from "./shareMaterials";

//  What the props' painted models wear: the engine's painted surface over
//  their corner colours and baked `_OCCLUSION`, the wood a painted grain
//  along its UVs, the stone the boulders' painted map along its UVs, and
//  the glass clear. The models are built to it by `models/lantern_kit.py`,
//  `models/home_kit.py` and `models/marks_kit.py`.

function readGrain(file: string): Texture {
    //  A glTF file's texture coordinates start at the image's top.
    const texture = loadImageTexture(file, { flipY: false });
    texture.wrapS = RepeatWrapping;
    texture.wrapT = RepeatWrapping;
    texture.colorSpace = SRGBColorSpace;
    return texture;
}

/** A tiling relief, a normal map, by its file: loaded the first time a
 *  material asks for it, so a headless world that never draws loads no
 *  image, and shared by every material that names it. */
export function readRelief(file: string): Texture {
    const texture = loadImageTexture(file, { flipY: false });
    texture.wrapS = RepeatWrapping;
    texture.wrapT = RepeatWrapping;
    texture.colorSpace = NoColorSpace;
    return texture;
}

const grainCopies = new WeakMap<Texture, Map<string, Texture>>();

function grainTransformKey(texture: Texture): string {
    return JSON.stringify([
        texture.offset.x,
        texture.offset.y,
        texture.repeat.x,
        texture.repeat.y,
        texture.center.x,
        texture.center.y,
        texture.rotation,
        texture.channel,
    ]);
}

/** One texture per grain and UV transform, so parts that use the same
 *  transform share an upload. */
function copyGrain(file: string, transform: Texture | null): Texture {
    const grain = readGrain(file);
    if (!transform) return grain;
    const key = grainTransformKey(transform);
    if (key === grainTransformKey(grain)) return grain;
    let copies = grainCopies.get(grain);
    if (!copies) {
        copies = new Map();
        grainCopies.set(grain, copies);
    }
    const kept = copies.get(key);
    if (kept) return kept;

    const copy = grain.clone();
    copy.offset.copy(transform.offset);
    copy.repeat.copy(transform.repeat);
    copy.center.copy(transform.center);
    copy.rotation = transform.rotation;
    copy.channel = transform.channel;
    copies.set(key, copy);
    return copy;
}

/** The painted grain the lantern's wood wears, a near-white grey its
 *  corner colours tint. */
const woodGrainFile = "assets/props/painted-wood.webp";

/** The wood's grain: flat in the sun past arm's reach, brushwork at the
 *  feet and full under a lamp. */
const woodSurface = definePaintedSurface({
    grain: { contrast: 0.35, fadeNear: 6, fadeFar: 20 },
});

/** A grained part's material: `file`'s grain laid on a copy, then painted
 *  by `surface`. */
export function createGrainedMaterial(
    surface: ModelMaterial,
    file: string,
): ModelMaterial {
    return (original) => {
        const grained = original.clone();
        if (grained instanceof MeshStandardMaterial)
            grained.map = readGrain(file);
        const painted = surface(grained);
        grained.dispose();
        return painted;
    };
}

/** A wooden part: the grain laid on a copy, then painted. */
const paintWood = createGrainedMaterial(woodSurface, woodGrainFile);

/** The home's logs and planks: weathered timber whose furrows hold in the
 *  sun to the play distance, where the lantern's grain flattens past 6 m,
 *  so a wall reads as painted timber rather than smooth tubes. */
const timberFadeNear = 12;
const timberFadeFar = 30;
const weatheredSurface = definePaintedSurface({
    grain: { contrast: 1, fadeNear: timberFadeNear, fadeFar: timberFadeFar },
});
/** The home's timber: weathered furrows along the grain with a lit ridge
 *  beside each, and broad silvered patches, at the floor's brush scale.
 *  The moss is shells of its own over it, so the grain carries none. */
const timberGrainFile = "assets/props/painted-timber.webp";
/** A home's logs, planks, boards and its chest's oak: the timber's grain
 *  laid on a copy, then painted. */
export const paintWeathered = createGrainedMaterial(
    weatheredSurface,
    timberGrainFile,
);
/** The Pine fort's timber: its bark and its hewn and cut wood in one
 *  grain of two cells, `scripts/props/paint_fort_timber.py`'s, which
 *  `models/pine_fort_kit.py` lays each log and face in, under the home's
 *  weathered surface. */
export const paintFortTimber = createGrainedMaterial(
    weatheredSurface,
    "assets/pine-fort/pine-fort-timber.webp",
);
/** The gable roof's shakes: each shake one cell of a four-shake atlas,
 *  its grain, splits and worn butt, which `models/home_kit.py` draws per
 *  shake so no two neighbours match. */
const shakeGrainFile = "assets/props/painted-shakes.webp";
const paintShakes = createGrainedMaterial(weatheredSurface, shakeGrainFile);
/** The moss's shells over the logs and shakes: a patch atlas whose alpha
 *  cuts each patch's ragged outline, its greens flat past the play
 *  distance as the timber's grain is. */
const mossGrainFile = "assets/props/painted-moss.webp";
const paintMossShell = createGrainedMaterial(weatheredSurface, mossGrainFile);
/** A moss shell, cut at its patch's outline, so it draws in the opaque
 *  pass and its shadow is the patch's and not its square. */
const paintMoss: ModelMaterial = (original) => {
    const painted = paintMossShell(original);
    painted.alphaTest = 0.5;
    painted.transparent = false;
    return painted;
};

/** The boulders' painted stone map, one file every stone prop lays on
 *  along its UVs, a tile every 1.4 m, as the boulders carry it in theirs. */
const stoneGrainFile = "assets/props/painted-stone.webp";
/** A stone prop, the home's dressed stone: the boulders' map and the
 *  boulders' painted surface, so a stone a player builds reads as the
 *  floor's own granite. */
export const stoneProp = createGrainedMaterial(floorRock, stoneGrainFile);

const homePaintSurface = definePaintedSurface({ grain: false });

//  Indices written on each face's corners by models/one_slot.py.
const homePaintLayers = {
    timber: [1, timberGrainFile, timberFadeNear, timberFadeFar],
    shakes: [2, shakeGrainFile, timberFadeNear, timberFadeFar],
    stone: [3, stoneGrainFile, 30, 160],
    moss: [4, mossGrainFile, timberFadeNear, timberFadeFar],
} as const;

type HomePaintLayer = keyof typeof homePaintLayers;

interface HomeStain {
    layer: HomePaintLayer;
    color: Color;
}

/** Shades the original UVs and vertex colors in one draw. Only the moss
 *  faces use the moss atlas's alpha, including in the shadow pass. */
function createHomePaint(
    layers: readonly HomePaintLayer[],
    stain?: HomeStain,
): ModelMaterial {
    return (original) => {
        const material = homePaintSurface(original);
        if (!(material instanceof MeshStandardMaterial)) return material;
        const layerIndex = round(attribute("_home_paint", "float"));
        // Keep the file color for the per-face paint. The gable's material
        // also carries its configured owner stain, as before the merge.
        const materialColor = uniform(material.color.clone());
        const reads = layers.map((layer) => {
            const [index, file, near, far] = homePaintLayers[layer];
            return {
                index,
                near,
                far,
                map: texture(readGrain(file)),
                tint: stain?.layer === layer ? uniform(stain.color) : undefined,
                isMoss: layer === "moss",
            };
        });
        const colorNode = Fn(() => {
            const place = uv();
            const across = dFdx(place).toVar();
            const down = dFdy(place).toVar();
            const distance = positionView.length().toVar();
            const paint = vec4(1).toVar();
            for (const { index, near, far, map, tint, isMoss } of reads) {
                If(layerIndex.equal(index), () => {
                    const sample = map.sample(place);
                    sample.updateMatrix = false;
                    //  Match the painted surface's four-mip grain fade.
                    //  Take derivatives before the per-face branch.
                    const size = vec2(map.size(int(0)) as Node<"ivec2">);
                    const dx = across.mul(size);
                    const dy = down.mul(size);
                    const mip = log2(max(max(dx.dot(dx), dy.dot(dy)), 1)).mul(
                        0.5,
                    );
                    const sharp = sample.grad(across, down);
                    const blur = sample.level(mip.add(4));
                    const grain = mix(
                        sharp.rgb,
                        blur.rgb,
                        smoothstep(near, far, distance),
                    );
                    paint.assign(
                        vec4(
                            tint ? grain.mul(tint) : grain,
                            isMoss ? sharp.a : 1,
                        ),
                    );
                });
            }
            return vec4(paint.rgb.mul(materialColor), paint.a);
        })();
        if (layers.includes("moss")) material.alphaTest = 0.5;
        return Object.assign(material, {
            colorNode,
            // The engine follows textures listed in material uniforms when
            // the player's quality level changes.
            uniforms: {
                homePaintAtlases: { value: reads.map(({ map }) => map.value) },
            },
        });
    };
}

const paintOpening = createHomePaint(["timber", "moss"]);
const paintRoof = createHomePaint(["timber", "shakes", "moss"]);
const paintMixedStone = createHomePaint(["timber", "stone"]);
const paintCart = createHomePaint(["timber"]);

/** The share of a photographed wood part's normal map kept: its bark's
 *  ridges read as painted form under the light, its photograph gone. */
const timberRelief = 0.7;

/** The floor's painted cover, the moss's and the soil's dabs on the
 *  photographed wood's parts. */
const coverFile = "assets/floor/painted-cover.webp";

/** A photographed wood model's parts, painted to the register: each part's
 *  photograph swapped for the home's shared wood grain, or the floor's
 *  painted cover for moss and soil, in a flat colour by the part's
 *  material name, its occlusion and roughness maps dropped and its normal
 *  map kept at `timberRelief` for the bark's ridges and the cut's rings. The
 *  colours are the photographs' means (sampled 2026-10-18), warmed toward
 *  the painted spruces' bark. A part with no colour here draws as its file
 *  has it. A part named in `maps` wears that painted map in place of the
 *  grain and the flat colour, its photograph repainted on its own UVs by
 *  `scripts/wood/paint_wood.py`, so its bark plates and rings stay where
 *  the scan put them. `surface` paints the result, the wood's grain by
 *  default, which flattens past arm's reach. */
export function definePaintedTimber(
    colours: Record<string, ColorRepresentation>,
    maps: Record<string, string> = {},
    surface: ModelMaterial = woodSurface,
): ModelMaterial {
    const tints = Object.fromEntries(
        Object.entries(colours).map(([name, colour]) => [
            name,
            new Color(colour),
        ]),
    );
    return (original) => {
        const tint = tints[original.name];
        if (!tint || !(original instanceof MeshStandardMaterial))
            return original;
        const painted = original.clone();
        const isGround = original.name === "moss" || original.name === "soil";
        //  A copy of the shared image, carrying the photograph's own UV
        //  transform, such as the stump's KHR_texture_transform scale.
        const map = maps[original.name];
        painted.map = copyGrain(
            map ?? (isGround ? coverFile : woodGrainFile),
            original.map,
        );
        //  A painted map carries its own colour.
        painted.color.copy(map ? paintedMapColour : tint);
        //  The bark's ridges and the cut's rings stay as form, softened; the
        //  moss and soil keep none.
        if (isGround) painted.normalMap = null;
        else painted.normalScale.multiplyScalar(timberRelief);
        painted.aoMap = null;
        painted.roughnessMap = null;
        painted.metalnessMap = null;
        painted.roughness = 1;
        painted.metalness = 0;
        const surfaced = surface(painted);
        painted.dispose();
        return surfaced;
    };
}

/** A painted map's colour factor: none. */
const paintedMapColour = new Color(1, 1, 1);

/** The dead wood's painted maps hold their plates, fissures, rings and
 *  checks in the sun to the play distance, where the lantern's grain
 *  flattens past 6 m, so the spawn's stump reads its cracks from the
 *  shoulder camera. */
const deadwoodSurface = definePaintedSurface({
    grain: { contrast: 0.85, fadeNear: 10, fadeFar: 30 },
});
/** The dead wood's parts that wear their scans repainted, each by its
 *  painted map, by the part names its models carry. */
const deadwoodMaps = {
    bark: "assets/forest/deadwood-bark-painted.webp",
    wood: "assets/forest/deadwood-wood-painted.webp",
};
/** The Deep's branch debris: grey-brown bark, pale cut ends, olive moss,
 *  dark soil. The bark and wood wear their scans
 *  repainted, with plates, fissures and bold rings, at those colours'
 *  medians. */
const paintedDeadwood = definePaintedTimber(
    {
        bark: "#6e5644",
        stump: "#6e5846",
        wood: "#a08a68",
        moss: "#6f7a2c",
        soil: "#5b4d3b",
    },
    deadwoodMaps,
    deadwoodSurface,
);

/** The stump and the fallen log built by `models/wood_kit.py`: each part's
 *  own painted map, its bark's plates and fissures or its cut's rings,
 *  under the dead wood's surface, so its grain holds in the sun to the
 *  play distance as the deadfall's does. */
const paintedWood: ModelMaterial = (original) => deadwoodSurface(original);

/** Asks for the painted maps the forest's dead wood wears, through the
 *  readers and orientations its materials use, so the materials later
 *  read the same shared textures. The dead wood mounts once the planting
 *  answers, and its materials ask for these maps only once its model and
 *  the model's own images have loaded: a second fetch the loading screen
 *  would wait on. */
export function preloadDeadwoodMaps() {
    for (const file of [coverFile, ...Object.values(deadwoodMaps)])
        readGrain(file);
}

/** A pane: a faint warm film in its file's colour and opacity, unlit, so
 *  the lamp an inch away does not wash it white and the flame inside
 *  shows through it. A dark pane writes no depth, so the look's height
 *  fog, which reads the depth, fogs the ground seen through it. */
const clearGlass: ModelMaterial = (original) => {
    const source = original as MeshStandardMaterial;
    return new MeshBasicMaterial({
        name: original.name,
        color: source.color,
        opacity: source.opacity,
        transparent: true,
        depthWrite: false,
        side: original.side,
    });
};

/** The lantern post: its timber the home's weathered grain, so the post
 *  reads as the cabin's wood beside it, its iron and glass as every
 *  prop's. */
const lanternPostProp: ModelMaterial = (original: Material) =>
    original.name.endsWith("-wood")
        ? paintWeathered(original)
        : paintedProp(original);

/** Each part of a prop by its material's name: `-wood` grained, `-glass`
 *  clear, every other one the plain painted surface. */
export const paintedProp: ModelMaterial = (original: Material) =>
    original.name.endsWith("-wood")
        ? paintWood(original)
        : original.name.endsWith("-glass")
          ? clearGlass(original)
          : paintedSurface(original);

/** A home piece: its timber weathered, its shakes from the shake atlas,
 *  its moss shells cut from the moss atlas, its dressed stone the
 *  boulders' painted granite, its other parts as every prop's. */
export const homeProp: ModelMaterial = (original: Material) => {
    switch (original.name) {
        case "home-opening-wood":
            return paintOpening(original);
        case "home-gable-shakes":
            return paintRoof(original);
        case "home-mixed-stone":
            return paintMixedStone(original);
        case "home-cart-wood":
            return paintCart(original);
    }
    return original.name === "home-shake-wood"
        ? paintShakes(original)
        : original.name.endsWith("-wood")
          ? paintWeathered(original)
          : original.name === "home-moss"
            ? paintMoss(original)
            : original.name === "home-stone"
              ? stoneProp(original)
              : paintedProp(original);
};

/** The home's blackwood facing: the timber's logs stained a scorched dark
 *  tier, light enough that their logs, seams and end grain still read on
 *  a shaded face. */
const blackwood = new Color("#827870");
const paintBlackwoodOpening = createHomePaint(["timber", "moss"], {
    layer: "timber",
    color: blackwood,
});
export const blackwoodProp: ModelMaterial = (original) => {
    if (original.name === "home-opening-wood")
        return paintBlackwoodOpening(original);
    const worn = homeProp(original);
    if (original.name.endsWith("-wood") && worn instanceof MeshStandardMaterial)
        worn.color.multiply(blackwood);
    return worn;
};

/** A gable roof's material: the home's, its shakes stained `color`, the
 *  roof colour a game sets, multiplied onto their weathered grey. */
function createRoofProp(color: ColorRepresentation): ModelMaterial {
    const stain = new Color(color);
    return (original) => {
        const worn = homeProp(original);
        if (
            (original.name === "home-gable-shakes" ||
                original.name === "home-shake-wood") &&
            worn instanceof MeshStandardMaterial
        ) {
            worn.color.multiply(stain);
        }
        return worn;
    };
}

/** Each roof stain's material, made once, so every roof of one colour
 *  shares one. */
const roofProps = new Map<string, ModelMaterial>();

/** The gable roof's material in `color`, the stain its owner's home
 *  takes. */
export function readRoofProp(color: ColorRepresentation): ModelMaterial {
    const key = new Color(color).getHexString();
    let prop = roofProps.get(key);
    if (!prop) {
        prop = createRoofProp(color);
        roofProps.set(key, prop);
    }
    return prop;
}

/** The home kit's pieces, built by `models/home_kit.py`. */
const homePieces = [
    "home-floor",
    "home-wall",
    "home-wall-b",
    "home-wall-c",
    "home-wall-low",
    "home-wall-low-b",
    "home-wall-low-c",
    "home-gable-end",
    "home-doorway",
    "home-window",
    "home-door-leaf",
    "home-roof",
    "home-fence",
    "home-gate-posts",
    "home-gate-leaf",
    "home-torch",
    "home-chest",
    "home-kiln",
    //  The watchpost's ground props, built in the kit's timber and stone by
    //  `models/watchpost_kit.py`.
    "watchpost-fire",
    "watchpost-hut",
    //  The burnt camp's stores, from the same kit.
    "watchpost-woodpile",
    "watchpost-crate",
    "watchpost-bedroll",
    "watchpost-barrel",
    //  The landmark's chest whose lid opens, from the home chest's parts.
    "landmark-chest-body",
    "landmark-chest-lid",
    //  The burnt camp's tall pieces, built in the same kit's timber by
    //  `models/camp_kit.py`, and the road post's cloth, which the PvP cache
    //  hangs.
    "camp-lean-to",
    "camp-cart",
    "road-post-cloth",
    "working-hoist",
    //  The Pine fort's fire bowl, in the kit's iron by
    //  `models/pine-fort-brazier.py`.
    "pine-fort-brazier",
];

/** The fort kit's one timber, made at the first read and kept for the
 *  page's life, as a registered model's material is. */
let fortTimber: Material | undefined;

/** The fort kit: the watch tower and the palisade, near and far, and the
 *  gate, each in one `home-wood` slot, and the road post in that slot and
 *  its lit glass's, built by `models/one_slot.py`, whose corner colours
 *  carry what their stone, iron, shakes, moss and cloth wore apart. Every
 *  kind and level shares this one weathered timber; the glass is a home
 *  piece's. */
export const fortKitProp: ModelMaterial = (original) =>
    original.name === "home-wood"
        ? (fortTimber ??= paintWeathered(original))
        : homeProp(original);

/** The fort kit's files, built by `models/watchpost_kit.py` and
 *  `models/camp_kit.py`. */
const fortKitPieces = [
    "watchpost",
    "watchpost-far",
    "watchpost-palisade",
    "watchpost-palisade-far",
    "watchpost-gate",
    "road-post",
];

/** The stone's mark: an ember orange, unlit, bright enough to read lit in
 *  the noon sun from the track and to bloom where the level draws bloom,
 *  and held under the tone curve's knee so it stays orange: at three times
 *  the colour it burned to yellow. */
const runeGlow = holdNightGlow(
    new MeshBasicMaterial({
        name: "rune-glow",
        color: new Color("#ff4a10").multiplyScalar(1.7),
    }),
);
/** The glow on the stone round the mark: a ribbon under each stroke,
 *  brightest along the stroke and none at its edges, laid over the stone
 *  additively, so the mark reads as light and not as paint. */
const runeHalo = holdNightGlow(
    new MeshBasicMaterial({
        name: "rune-halo",
        color: new Color("#ff6a20").multiplyScalar(0.9),
        map: createRibbonGlow(),
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
        //  Fog would light the ribbon's black edges and draw its rectangle.
        fog: false,
    }),
);
/** A strip whose u runs across a ribbon: white along its middle, falling
 *  to none at both edges. */
function createRibbonGlow(): DataTexture {
    const size = 64;
    const data = new Uint8Array(size * 4);
    for (let index = 0; index < size; index++) {
        const across = Math.abs((index + 0.5) / size - 0.5) * 2;
        const value = Math.round((1 - across) ** 2 * 255);
        data.set([value, value, value, 255], index * 4);
    }
    const texture = new DataTexture(data, size, 1);
    texture.magFilter = LinearFilter;
    texture.minFilter = LinearFilter;
    texture.needsUpdate = true;
    return texture;
}
/** The lantern stone: the boulders' granite, its mark and its glow. */
const runeStone: ModelMaterial = (original) =>
    original.name === "rune-glow"
        ? runeGlow
        : original.name === "rune-halo"
          ? runeHalo
          : floorRock(original);

/** The wedge's seam of red resin, unlit as the stone's mark is, so the line
 *  of stones reads red by day and glows at night, and held under the tone
 *  curve's knee so it stays red. */
const seamGlow = holdNightGlow(
    new MeshBasicMaterial({
        name: "seam-glow",
        color: new Color("#ff2a12").multiplyScalar(1.5),
    }),
);
/** The seam's glow on the stone round it, laid on additively as the
 *  stone's halo is. */
const seamHalo = holdNightGlow(
    new MeshBasicMaterial({
        name: "seam-halo",
        color: new Color("#ff2a14").multiplyScalar(0.8),
        map: createRibbonGlow(),
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
        fog: false,
    }),
);
/** The wedge's boundary stone: the boulders' granite and its red seam. */
const seamStone: ModelMaterial = (original) =>
    original.name === "seam-glow"
        ? seamGlow
        : original.name === "seam-halo"
          ? seamHalo
          : floorRock(original);

/** The ember coal's checks and core: unlit, in the file's corner colours
 *  from a deep red lip to a yellow orange core, so a check reads as a crack
 *  into fire. Held through the frame's exposure, so the checks show the
 *  same orange on screen at noon as at night: exposed, the noon's exposure
 *  burned them to salmon. The coal's view sets its strength, tuned under
 *  the night's exposure. Two sided, so a check's walls glow from either
 *  side of the slit. One for every coal, which the coal's view breathes. */
export const coalGlow = new MeshBasicMaterial({
    name: "coal-glow",
    //  A tenth of the blue: what burns is drawn pure, so the Deep's night
    //  grade spares it, and the core's 0.014 blue read under its window. In
    //  the wood the checks move by 7 steps of blue at most.
    color: new Color(2, 2, 0.2),
    vertexColors: true,
    side: DoubleSide,
});
setExposureWeight(coalGlow, 0);

/** The char's grain: whole at the feet and under a lamp, flat past a few
 *  metres, since a fissure is a few millimetres across. At 0.9 the grain
 *  read as combed ribs at first glance. */
const charSurface = definePaintedSurface({
    grain: { contrast: 0.6, fadeNear: 3, fadeFar: 12 },
});
/** The coal's char: `scripts/props/paint_char.py`'s fissures and checks
 *  along its grain, a tile every 0.1 m of the model, and their relief. */
const paintChar = createGrainedMaterial(
    charSurface,
    "assets/props/painted-char.webp",
);
/** The share of the char's relief kept: at all of it the fissures read as
 *  ribbed plastic at first glance. */
const charRelief = 0.6;
const charCrust: ModelMaterial = (original) => {
    const painted = paintChar(original);
    if (painted instanceof MeshStandardMaterial) {
        painted.normalMap = readRelief("assets/props/painted-char-normal.webp");
        painted.normalScale.setScalar(charRelief);
    }
    return painted;
};

/** The ember coal: its char grained, its checks and core lit. */
const emberCoal: ModelMaterial = (original) =>
    original.name === "coal-glow" ? coalGlow : charCrust(original);

/** The burlap's weave: whole at the feet and under a lamp, flat in the sun
 *  past a few metres, since a thread is half a centimetre across. At 0.6
 *  the weave was a faint hatching at 1.7 m that read as smooth cloth. */
const burlapSurface = definePaintedSurface({
    grain: { contrast: 1, fadeNear: 3, fadeFar: 10 },
});
/** The sack's burlap: `scripts/props/paint_burlap.py`'s weave along its
 *  UVs, a tile every 0.3 m. */
const paintBurlap = createGrainedMaterial(
    burlapSurface,
    "assets/props/painted-burlap.webp",
);

/** The ember the cargo sack's knot binds: unlit, so a player finds the
 *  bag by it in the dark at every quality level and it reads as fire by
 *  day, held under the tone curve's knee so it stays orange, as the stone's
 *  mark is: at 2.4 times the colour it burned to peach. */
export const sackGlow = holdNightGlow(
    new MeshBasicMaterial({
        name: "sack-glow",
        color: new Color("#ff5a16").multiplyScalar(1.6),
    }),
);

/** The cargo sack: its burlap woven, its cord as every prop's, its ember
 *  lit. */
const cargoSack: ModelMaterial = (original) =>
    original.name === "sack-glow"
        ? sackGlow
        : original.name === "sack-cloth"
          ? paintBurlap(original)
          : paintedProp(original);

/** The canvas's weave: the burlap's tile laid finer, every 12 cm, so a
 *  thread is about 2 mm, whole at arm's reach and flat past a few metres. */
const canvasSurface = definePaintedSurface({
    grain: { contrast: 0.6, fadeNear: 2, fadeFar: 6 },
});
const paintCanvas = createGrainedMaterial(
    canvasSurface,
    "assets/props/painted-burlap.webp",
);

/** Where `models/pack_kit.py` stands each vent's ember along u, its
 *  `glow_u`: this plus the ember's heat, from 0 at a vent's dull ends to 1
 *  at its hot core. Every other face of the rucksack lies within two tiles
 *  of the weave of 0. */
export const packGlowU = 100;

/** The keeper's coal seen through his rucksack's pouch vents, in linear
 *  colour: a yellower fire than the cargo sack's, from a dull red at a
 *  vent's ends to an orange core, as the kit's `ember_dull` and `ember_hot`
 *  under the fire's own colour. The sack's colour under them read salmon in
 *  a cold read. A light on every keeper alike, so it tells nothing of what
 *  he carries. */
const packFire = new Color("#ff8a2a").multiplyScalar(1.5);
const packEmbers = [
    new Color(0.5, 0.16, 0.05).multiply(packFire),
    new Color(1, 0.92, 0.62).multiply(packFire),
];

/** The rucksack's emission: three texels along u, none, then the dull and
 *  the hot ember, read between the two by a vent's heat and clamped at
 *  their edges, so every face short of `packGlowU` reads none. Its
 *  transform lays `packGlowU` on the dull texel's middle and one more on
 *  the hot one's. The bytes hold the embers over the hotter one's
 *  brightest channel, which the material's emission scales back. */
function createPackGlowMap(): { map: DataTexture; strength: number } {
    const strength = Math.max(...packEmbers[1].toArray());
    const data = new Uint8Array(3 * 4);
    for (const [index, ember] of [
        new Color(0, 0, 0),
        ...packEmbers,
    ].entries()) {
        const byte = ember.clone().multiplyScalar(1 / strength);
        byte.convertLinearToSRGB();
        data.set(
            [byte.r, byte.g, byte.b].map((value) => Math.round(value * 255)),
            index * 4,
        );
        data[index * 4 + 3] = 255;
    }
    const map = new DataTexture(data, 3, 1, RGBAFormat, UnsignedByteType);
    map.colorSpace = SRGBColorSpace;
    map.magFilter = LinearFilter;
    map.minFilter = LinearFilter;
    map.generateMipmaps = false;
    map.wrapS = ClampToEdgeWrapping;
    map.wrapT = ClampToEdgeWrapping;
    map.repeat.set(1 / 3, 1);
    map.offset.set(0.5 - packGlowU / 3, 0);
    map.needsUpdate = true;
    //  No mipmaps, so no anisotropy, whatever the quality level's.
    setFixedAnisotropy(map, 1);
    return { map, strength };
}
const packGlowMap = createPackGlowMap();

/** The keeper's rucksack in its one slot: the canvas's weave, which the
 *  leather and iron read flat at one spot, and the vents lit by the
 *  emission ramp, held through the night's exposure as every glow is. One
 *  slot is one draw where the canvas, the leather and the coal were three. */
const paintRucksack: ModelMaterial = (original) => {
    const painted = paintCanvas(original);
    if (!(painted instanceof MeshStandardMaterial)) return painted;
    painted.emissive.setScalar(packGlowMap.strength);
    painted.emissiveMap = packGlowMap.map;
    return holdNightGlow(painted);
};

/** Both chests, shut and searched, and the crafting table's tiers: one
 *  oak slot each, built by `models/one_slot.py`, made once for the files'
 *  equal materials, so every chest and table wears one material. */
const homeOakProp = shareEqualOriginals(homeProp);

/** Home pieces built in one `home-wood` slot: stairs and garden beds share
 *  one weathered timber material instance and compiled program. */
const sharedHomeWoodProp = shareEqualOriginals(homeProp);

/** The rucksack's levels: its one slot, made once for both files' equal
 *  materials, so the near and far packs wear one material. */
const rucksackProp = shareEqualOriginals((original) =>
    original.name === "pack-canvas"
        ? paintRucksack(original)
        : paintedProp(original),
);

/** The first tier's resin: its amber, and how many times it is lit. */
const resinHue = "#ffa040";
const resinBrightness = 1.3;

/** A gun's resin lit from within at `brightness` times its amber, held
 *  through the night's exposure as every gun's seam is. */
function createGunResin(brightness: number, hue = resinHue) {
    return holdNightGlow(
        new MeshBasicMaterial({
            name: "gun-resin",
            color: new Color(hue).multiplyScalar(brightness),
        }),
    );
}

/** A gun's resin seam: amber lit from within, as the design's resin seam
 *  glows on every tier, brighter than white so it reads lit by day. */
const gunResin = createGunResin(resinBrightness);

/** The scope's lenses: dark coated glass, glossy so the sky and a lantern
 *  run across each domed lens as a highlight, unlit itself, and clear
 *  enough that the small lit reticle behind the eyepiece shows through, so
 *  a player reads dark glass rather than a brass disc. */
const gunLens = new MeshStandardMaterial({
    name: "gun-lens",
    color: "#1c2632",
    roughness: 0.04,
    metalness: 0.6,
    transparent: true,
    opacity: 0.65,
    depthWrite: false,
});

/** A gun's baked finish: each part's colour and metal and roughness maps,
 *  which `models/gun_bake.py` bakes into its file, drawn whole under the
 *  painted surface's light, with no grain that flattens their detail in
 *  the sun. */
const paintGunBaked = definePaintedSurface({ grain: false });

/** Each file material's baked finish, made once for every tier that
 *  dresses it, so the tiers of one file share each part that does not
 *  glow, and another player's copies of those parts share an instanced
 *  draw whatever the tier. */
const gunBaked = (original: Material) =>
    readWornMaterials(paintGunBaked, original) as Material;

/** Applies a gun part's glow to its baked material. The emission map
 *  lights only the resin in the strip and holds its glow through exposure.
 *  Each part and glow share one material across drawn copies. */
function createGlowingFinish(glow: GunGlow): ModelMaterial {
    const { map, strength } = createGunGlowMap(glow);
    const refitMap = map.clone();
    refitMap.channel = 1;
    const dress: ModelMaterial = (original) => {
        const material = paintGunBaked(original) as MeshStandardMaterial;
        material.emissive.setScalar(strength);
        material.emissiveMap =
            original.name === "revolver-refit-finish" ? refitMap : map;
        return holdNightGlow(material);
    };
    return (original) => readWornMaterials(dress, original) as Material;
}

/** The first tier's revolver: its bead and the grip's inlay lit as
 *  `gunResin`, its recesses dark. */
const revolverFinish = createGlowingFinish({
    seam: new Color(resinHue).multiplyScalar(resinBrightness),
});

/** A gun part's materials: emissive resin, transparent scope glass, and
 *  baked maps for the rest. */
const gunProp: ModelMaterial = (original: Material) =>
    original.name.endsWith("-finish")
        ? revolverFinish(original)
        : original.name.endsWith("-resin")
          ? gunResin
          : original.name.endsWith("-lens")
            ? gunLens
            : gunBaked(original);

/** How a revolver refit glows: its grip's seam, and the resin set in the
 *  dark recesses of its parts, the break's flank windows and rib slots,
 *  and at the top tier the muzzle block's vents, the flutes, the lug's
 *  line and the frame's screw sockets too. */
interface RevolverTierOptions {
    /** The grip's seam and the front sight's bead, over the first tier's
     *  1.3. */
    seam: number;
    /** The resin set in the break's recesses. */
    inlay: number;
    /** Whether the frame's screw sockets take the inlay too. */
    isFrameInlaid: boolean;
}

/** A revolver refit's look: what its frame and its break wear, its own
 *  parts' files included. */
export interface RevolverTier {
    frame: ModelMaterial;
    break: ModelMaterial;
}

/** The refits' resin, a deeper amber than the first tier's seam, so its
 *  brighter glow stays amber in the sun rather than washing to cream, as
 *  both readers found in the fourth look pass. */
const refitResinHue = "#ff8424";

/** A revolver refit's look from `options`: each part as the first tier's
 *  `gunProp`, but its seam and its inlaid recesses lit. */
function createRevolverTier({
    seam,
    inlay,
    isFrameInlaid,
}: RevolverTierOptions): RevolverTier {
    const seamResin = createGunResin(seam, refitResinHue);
    const inlayResin = createGunResin(inlay, refitResinHue);
    const seamGlow = new Color(refitResinHue).multiplyScalar(seam);
    const inlayGlow = new Color(refitResinHue).multiplyScalar(inlay);
    const createInlaidMaterial = (isInlaid: boolean): ModelMaterial => {
        const finish = createGlowingFinish({
            seam: seamGlow,
            inlay: isInlaid ? inlayGlow : undefined,
        });
        return (original: Material) =>
            original.name.endsWith("-finish")
                ? finish(original)
                : original.name.endsWith("-resin")
                  ? seamResin
                  : isInlaid && original.name.endsWith("-vent-bore")
                    ? inlayResin
                    : gunBaked(original);
    };
    return {
        frame: createInlaidMaterial(isFrameInlaid),
        break: createInlaidMaterial(true),
    };
}

/** The revolver's refits' looks, by the name each refit takes. The steel
 *  and the black polymer grip stay the first tier's, as the art page's
 *  picked language holds, so each reads as the same top-break made
 *  better: its seam and bead brighter each tier, 1.3, 1.9 and 2.6, and
 *  resin set in the recesses the first tier leaves dark, as the picked
 *  sheet's second concept lights its frame's slot. Chosen from the shots,
 *  provisional for the play check. */
export const revolverTiers = {
    blackwood: createRevolverTier({
        seam: 1.9,
        inlay: 1.2,
        isFrameInlaid: false,
    }),
    heartwood: createRevolverTier({
        seam: 2.6,
        inlay: 2,
        isFrameInlaid: true,
    }),
} as const satisfies Record<string, RevolverTier>;

/** The long gun's look at each seam share, made once a share, so every
 *  player's rifle of one tier wears one material and draws in one batch. */
const longGunProps = new Map<number, ModelMaterial>();

/** A long gun tier's part: as `gunProp`, its resin seam lit at `share` of
 *  the resin's glow, so the seam burns brighter up the rifle's path. */
export function readLongGunProp(share: number): ModelMaterial {
    let prop = longGunProps.get(share);
    if (!prop) {
        const finish = createGlowingFinish({
            seam: new Color(resinHue).multiplyScalar(resinBrightness * share),
        });
        prop = (original: Material) =>
            original.name === "rifle-finish"
                ? finish(original)
                : gunProp(original);
        longGunProps.set(share, prop);
    }
    return prop;
}

/** Each prop model's material by its id, which `src/models.ts` registers,
 *  so a map's prop and every view draw it alike. */
export const propMaterials: Record<string, ModelMaterial> = {
    "lantern-post": lanternPostProp,
    "bandage-roll": paintedProp,
    "build-hammer": paintedProp,
    "hand-flare": paintedProp,
    "hand-lamp": paintedProp,
    "hand-lantern": paintedProp,
    "hand-lantern-bail": paintedProp,
    revolver: gunProp,
    "revolver-break": gunProp,
    "revolver-hammer": gunProp,
    "revolver-double-action": gunProp,
    "revolver-double-action-break": gunProp,
    "revolver-blackwood-break": gunProp,
    "revolver-heartwood-break": gunProp,
    "blackwood-rifle": gunProp,
    "blackwood-rifle-bolt": gunProp,
    "rifle-resin-sight": gunProp,
    "rifle-band": gunProp,
    "rifle-charger-bridge": gunProp,
    "rifle-magazine": gunProp,
    "rifle-loading-kit": gunProp,
    "rifle-brace": gunProp,
    "rifle-heavy-barrel": gunProp,
    "pack-rucksack": rucksackProp,
    "pack-rucksack-far": rucksackProp,
    "pack-rucksack-trapper": rucksackProp,
    "pack-rucksack-trapper-far": rucksackProp,
    "pack-rucksack-warden": rucksackProp,
    "pack-rucksack-warden-far": rucksackProp,
    "lantern-hood": paintedProp,
    "tonic-bottle": paintedProp,
    "pack-timber": paintedProp,
    "pack-stone": paintedProp,
    "pack-timber-stone": paintedProp,
    "pack-ember": paintedProp,
    "fence-split-rail": homeProp,
    "fence-split-rail-b": homeProp,
    "fence-split-rail-c": homeProp,
    "fence-post": homeProp,
    "fence-post-b": homeProp,
    "ring-stone": floorRock,
    "rune-stone": runeStone,
    "seam-stone": seamStone,
    "ember-coal": emberCoal,
    "cargo-sack": cargoSack,
    "stump-cut": paintedWood,
    "log-fallen": paintedWood,
    "log-fallen-far": paintedWood,
    "deadfall-a-far": paintedDeadwood,
    ...Object.fromEntries(homePieces.map((id) => [id, homeProp])),
    ...Object.fromEntries(fortKitPieces.map((id) => [id, fortKitProp])),
    "home-roof-gable": readRoofProp(roofColors[0]),
    "home-chest": homeOakProp,
    "home-stairs": sharedHomeWoodProp,
    "home-garden-bed": sharedHomeWoodProp,
    //  The crafting table's three tiers, in the chest's oak slot.
    "home-crafting-table": homeOakProp,
    "home-crafting-table-2": homeOakProp,
    "home-crafting-table-3": homeOakProp,
    "landmark-chest-body": homeOakProp,
    "landmark-chest-lid": homeOakProp,
};

/** The glass's film unlit, and lit warm by its lamp: brighter than white,
 *  so the panes glow where bloom draws and read lit where it does not. */
const darkGlass = new Color("#b8b0a0");
const litGlass = new Color("#ffa448").multiplyScalar(1.5);
const darkOpacity = 0.22;
const litOpacity = 0.62;

/** One lantern's glass, which its view lights with its lamp, and the
 *  material its model wears with it: one per lantern, so each glows by
 *  its own fuel. */
export function createLanternGlass(): {
    glass: MeshBasicMaterial;
    material: ModelMaterial;
} {
    //  In one pass: three draws a clear two-sided material's back faces and
    //  then its front, two draws a lantern, and the panes are too thin and
    //  faint for the order to show.
    const glass = new MeshBasicMaterial({
        name: "lantern-glass",
        transparent: true,
        side: DoubleSide,
        forceSinglePass: true,
    });
    setLanternGlow(glass, 0);
    return {
        glass,
        //  Every other part the one material all lanterns share, so a
        //  lantern that goes leaves nothing of its own but its glass.
        material: (original) =>
            original.name.endsWith("-glass")
                ? glass
                : (readWornMaterials(lanternPostProp, original) as Material),
    };
}

/** The road post's lit glass: the lantern's amber, deeper, linear. */
const roadPostGlass = new Color("#ff8a2a").multiplyScalar(1.2);

/** What the road post wears: its lantern's glass lit whole and held
 *  through the frame's exposure, as a carried lantern's is, so it draws
 *  the lantern's amber at every hour and never a cold white; every other
 *  part the fort kit's. One for every post, since a post's lamp never goes
 *  out. */
export function createRoadPostMaterial(): ModelMaterial {
    const lamp = createLanternGlass();
    setLanternGlow(lamp.glass, 1);
    //  A deeper amber than the home glass's film, which the held glow
    //  carried to a pale cream at the road's distance (pass 1's reads).
    lamp.glass.color.copy(roadPostGlass);
    holdNightGlow(lamp.glass);
    return (original) =>
        original.name.endsWith("-glass")
            ? lamp.glass
            : (readWornMaterials(fortKitProp, original) as Material);
}

/** What a carried lantern wears, lit: one for every hand lantern, so its
 *  look draws as one instanced draw for every character. Made once, at the
 *  first read, and kept for the page's life, as a registered model's
 *  material is. */
let handLantern: ModelMaterial | undefined;

/** The hand lantern's material, the same function for every lantern. */
export function readHandLanternMaterial(): ModelMaterial {
    handLantern ??= createHandLantern();
    return handLantern;
}

/** The carried lantern's panes, three side by side, which
 *  `models/props_kit.py` lays each pane on one of: soot down from the top,
 *  a glint on a slant, dust in the corners, painted by
 *  `scripts/props/paint_lantern_glass.py`. */
const handGlassFile = "assets/props/lantern-glass.webp";

function createHandLantern(): ModelMaterial {
    const lamp = createLanternGlass();
    setLanternGlow(lamp.glass, 1);
    //  The panes' image carries the lit film's opacity on clear glass, so
    //  soot can stand near whole where the film's 0.62 let the lit coat
    //  behind wash it out at night.
    lamp.glass.opacity /= litOpacity;
    //  Held through the frame's exposure, so the panes show at noon as at
    //  night: exposed, the noon's exposure, twice the night's, glowed them
    //  as a cream film in the sun.
    holdNightGlow(lamp.glass);
    //  The panes' image loads when a model first asks for its materials, as
    //  every prop's grain does, so a headless world loads no image. Its
    //  colour multiplies the glass's and its alpha the opacity.
    return (original) => {
        if (!lamp.glass.map) {
            lamp.glass.map = readGrain(handGlassFile);
            lamp.glass.needsUpdate = true;
        }
        return lamp.material(original);
    };
}

/** Lights `glass` by `share` of its lamp's full light, 0 dark to 1 full.
 *  A lit pane writes its depth, so the look's height fog, which reads the
 *  depth, fogs the glow at the pane rather than at the far ground behind
 *  it, which drew it near black at Low; a dark pane writes none, so the
 *  ground seen through its faint film keeps its fog. The flame is opaque
 *  and draws first either way. */
export function setLanternGlow(glass: MeshBasicMaterial, share: number) {
    glass.color.copy(darkGlass).lerp(litGlass, share);
    glass.opacity = darkOpacity + (litOpacity - darkOpacity) * share;
    glass.depthWrite = share > 0;
}
