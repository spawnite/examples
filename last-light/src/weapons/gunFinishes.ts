import { Color, MeshStandardMaterial, type Material } from "three";
import {
    abs,
    clamp,
    color,
    dot,
    float,
    fwidth,
    length,
    max,
    min,
    mix,
    mx_noise_float,
    normalGeometry,
    positionGeometry,
    smoothstep,
    step,
    texture,
    uv,
    vec2,
    vec3,
    vec4,
} from "three/tsl";
import type { Node } from "three/webgpu";
import { markInstanceSafe, type ModelMaterial } from "@spawnite/engine";
import { GunFamily } from "./gunFamily";
import {
    bonePanels,
    emberLines,
    emberSideLines,
    GunFinish,
    type BonePanel,
    type PartLining,
    type SidePoint,
} from "./gunFinish";
import type { Triple } from "./gunKeys";

//  A finish drawn over a gun part's own baked maps in its shader, with no
//  map of its own, so a finish loads no bytes: the steel and the wood
//  recoloured from the bake's colour and metal, and the Ember Line's
//  copper line and the Bone's antler laid as shapes in the gun's own
//  axes, so they run on across every part a tier adds: the line down the
//  middle of the gun's top and back, the antler through the wood of its
//  grip or comb.
//  Nothing in it glows: a part's lit resin keeps its tier's glow, and the
//  copper only reflects, on steel the finish darkens, so a finished gun
//  reads darker than its plain tier at night.

/** Where a part stands on its gun, which its finish reads its shapes by,
 *  and where it carries the Ember Line's line: no part that moves against
 *  its neighbour does. */
export interface GunFinishPart extends PartLining {
    family: GunFamily;
    /** Where the part's file origin stands in the gun's axes. */
    at: Triple;
}

/** The finishes' colours, sRGB as painted, each a dark and a light end
 *  the bake's own shading runs between. */
const tones = {
    [GunFinish.EmberLine]: {
        steel: ["#1b1c1f", "#5b5e64"],
        brass: ["#1f180c", "#6e5a34"],
        wood: ["#050404", "#1c1611"],
        canvas: 0.2,
    },
    [GunFinish.Bone]: {
        steel: ["#1c2430", "#66778a"],
        brass: ["#2a140b", "#7a4326"],
        wood: ["#1c130d", "#56392a"],
        canvas: 0.55,
    },
} as const;

/** The revolver's own steel, which carries its finish where a line or a
 *  pin cannot at 15 to 40 pixels: a matte black that takes no sky under
 *  the Ember Line, and a dark steel under the Bone's pale plates. */
const revolverSteel: Partial<
    Record<
        GunFinish,
        {
            steel: readonly [string, string];
            matte?: { metalness: number; roughness: number };
        }
    >
> = {
    [GunFinish.EmberLine]: {
        steel: ["#0b0c0d", "#232427"],
        matte: { metalness: 0.2, roughness: 0.74 },
    },
    [GunFinish.Bone]: { steel: ["#0f1318", "#333b45"] },
};

/** The pins' copper. */
const copper = new Color("#cf8448");
/** The inlay's copper, deep and satin, so a lamp's highlight on it spreads
 *  rather than burns and it darkens with the steel at night. */
const inlayCopper = new Color("#b0623f");
/** The revolver's copper, a deep red copper with no glow, set apart by
 *  its darker value from the orange of a tier's lit resin seams, and
 *  metal enough to shine but not to take the noon sky's colour. */
const bandCopper = new Color("#bf6a48");
/** The antler's pale and its darker streaks, and the pine carved in it.
 *  Dark enough that, from 5 m at night, the first-tier revolver's whole
 *  gun averages 0.98 of the plain gun's light, lit or not. */
const antlerPale = new Color("#a8946f");
const antlerStreak = new Color("#846e4f");
const carved = new Color("#4b3727");
/** The dark seam an inlay is set in. */
const setting = new Color("#120c09");

const linear = (hex: string) => color(new Color(hex));

/** The distance from `point` to the nearest of `runs`, in metres. */
function readOutlineDistance(
    point: Node<"vec2">,
    runs: readonly (readonly SidePoint[])[],
) {
    let nearest: Node<"float"> = float(1);
    for (const run of runs)
        for (let index = 1; index < run.length; index++) {
            const a = vec2(...run[index - 1]);
            const b = vec2(...run[index]);
            const pa = point.sub(a);
            const ba = b.sub(a);
            const share = clamp(dot(pa, ba).div(dot(ba, ba)), 0, 1);
            nearest = min(nearest, length(pa.sub(ba.mul(share))));
        }
    return nearest;
}

/** `point` on axes along `along` and across it, from `origin`. */
function toAxes(
    point: Node<"vec2">,
    origin: SidePoint,
    along: SidePoint,
): Node<"vec2"> {
    const q = point.sub(vec2(...origin));
    return vec2(dot(q, vec2(...along)), dot(q, vec2(-along[1], along[0])));
}

/** A rounded box's signed distance, `half` its half sizes. */
function readBoxDistance(q: Node<"vec2">, half: SidePoint, corner: number) {
    const d = abs(q).sub(vec2(half[0] - corner, half[1] - corner));
    return length(max(d, vec2(0, 0)))
        .add(min(max(d.x, d.y), 0))
        .sub(corner);
}

/** A pine's signed distance, nearly: a trunk and three tiers, its tip
 *  along +y of `q` and its middle at q's origin, `height` tall. */
function readPineDistance(q: Node<"vec2">, height: number) {
    const u = abs(q.x);
    const v = q.y;
    const tiers: [base: number, tip: number, half: number][] = [
        [-0.36, 0.02, 0.36],
        [-0.14, 0.26, 0.28],
        [0.08, 0.5, 0.2],
    ];
    let shape: Node<"float"> = max(
        u.sub(0.06 * height),
        max(v.sub(-0.3 * height), float(-0.5 * height).sub(v)),
    );
    for (const [base, tip, half] of tiers) {
        const b = base * height;
        const t = tip * height;
        const edge = u.sub(
            float(t)
                .sub(v)
                .mul((half * height) / (t - b)),
        );
        shape = min(shape, max(edge, max(float(b).sub(v), v.sub(t))));
    }
    return shape;
}

/** A one-pixel soft edge at a distance's zero, 1 inside. */
const insideOf = (distance: Node<"float">) => {
    const soft = max(fwidth(distance), float(1e-5));
    return float(1).sub(smoothstep(soft.negate(), soft, distance));
};

/** One antler panel's shapes on a part, before the part's own faces
 *  choose where it lies: the panel, the dark rim it is set in, its pale
 *  colour, and the carved pine and copper pins on its sides. */
function dressAntler(
    panel: BonePanel,
    at: {
        side: Node<"vec2">;
        gun: Node<"vec3">;
        tone: Node<"float">;
        onSide: Node<"float">;
    },
) {
    const { side, gun, tone, onSide } = at;
    const axes = toAxes(side, panel.middle, panel.along);
    const box = readBoxDistance(axes, panel.half, panel.corner);
    const pores = smoothstep(
        0.55,
        0.75,
        mx_noise_float(vec3(axes.mul(1400), gun.x.mul(1400))),
    );
    const fibre = mx_noise_float(
        vec3(axes.x.mul(60), axes.y.mul(700), gun.x.mul(700)),
    )
        .mul(0.5)
        .add(0.5);
    const bone = mix(color(antlerPale), color(antlerStreak), fibre.mul(0.6))
        .mul(float(1).sub(pores.mul(0.25)))
        .mul(tone.mul(0.25).add(0.8));
    const pine = panel.pine
        ? insideOf(
              readPineDistance(
                  toAxes(side, panel.pine.at, panel.pine.up).yx,
                  panel.pine.height,
              ),
          ).mul(onSide)
        : float(0);
    let pins: Node<"float"> = float(0);
    for (const pin of panel.pins.at)
        pins = max(
            pins,
            insideOf(length(side.sub(vec2(...pin))).sub(panel.pins.radius)),
        );
    return {
        antler: insideOf(box),
        rim: insideOf(box.sub(0.0006)),
        bone,
        pine,
        pins: pins.mul(onSide),
    };
}

/** Dresses `material`, a gun part's baked material as its tier wears it,
 *  in `finish`, its shapes placed by `part`. */
function dressFinish(
    material: MeshStandardMaterial,
    finish: GunFinish.EmberLine | GunFinish.Bone,
    part: GunFinishPart,
) {
    const finished = material.clone();
    const { map } = material;
    const packed = material.metalnessMap ?? material.roughnessMap;
    if (!map || !packed) return material;
    const place = uv(map.channel);
    const baked = texture(map, place).rgb.mul(color(material.color));
    const bakedMR = texture(packed, uv(packed.channel));
    const bakedMetal = bakedMR.b.mul(material.metalness);
    const bakedRough = bakedMR.g.mul(material.roughness);
    //  The part's points in the gun's axes: its file is built turned
    //  about y, the muzzle toward its +z.
    const gun = positionGeometry.mul(vec3(-1, 1, -1)).add(vec3(...part.at));
    const side = vec2(gun.z, gun.y);
    const onSide = smoothstep(0.35, 0.6, abs(normalGeometry.x));
    //  Facing up or back toward the shooter, in the gun's axes.
    const onTopOrBack = smoothstep(
        0.3,
        0.6,
        max(normalGeometry.y, normalGeometry.z.negate()),
    );
    const shade = dot(baked, vec3(0.2126, 0.7152, 0.0722));
    const tone = clamp(shade.sqrt().mul(1.5), 0, 1);
    const metal = smoothstep(0.3, 0.6, bakedMetal);
    const warm = clamp(baked.r.sub(baked.b).div(max(baked.r, 0.02)), 0, 1);
    const brass = metal.mul(smoothstep(0.3, 0.5, warm));
    const canvas = float(1)
        .sub(metal)
        .mul(smoothstep(0.012, 0.03, baked.g.sub(baked.b)));
    const wood = float(1).sub(metal).sub(canvas).max(0);
    //  The lit resin's faces on the bake's strip keep the tier's look.
    const resin = step(31 / 32, place.x);

    //  The oak's grain, along the stock or the grip.
    const isRevolver = part.family === GunFamily.Revolver;
    const grainWay: SidePoint = isRevolver
        ? bonePanels[GunFamily.Revolver][0].along
        : [1, 0];
    const grainAxes = toAxes(side, [0, 0], grainWay);
    const streak = mx_noise_float(
        vec3(grainAxes.x.mul(25), grainAxes.y.mul(520), gun.x.mul(520)),
    )
        .mul(0.5)
        .add(0.5);
    const char = mx_noise_float(gun.mul(140)).mul(0.5).add(0.5);
    const grain = smoothstep(
        0.25,
        0.85,
        streak.mul(0.85).add(char.mul(0.2)).add(tone.mul(0.15)),
    );

    const look = tones[finish];
    const ownSteel = isRevolver ? revolverSteel[finish] : undefined;
    const steelEnds = ownSteel?.steel ?? look.steel;
    const steel = mix(linear(steelEnds[0]), linear(steelEnds[1]), tone);
    const brassTone = mix(linear(look.brass[0]), linear(look.brass[1]), tone);
    const oak = mix(linear(look.wood[0]), linear(look.wood[1]), grain);
    const cloth = baked.mul(look.canvas);
    let paint: Node<"vec3"> = steel
        .mul(metal.sub(brass))
        .add(brassTone.mul(brass))
        .add(oak.mul(wood))
        .add(cloth.mul(canvas));
    let metalness: Node<"float"> = bakedMetal;
    let roughness: Node<"float"> = mix(
        bakedRough.mul(0.9).add(0.08),
        float(0.78),
        wood,
    );
    if (ownSteel?.matte) {
        const bare = metal.sub(brass);
        metalness = mix(metalness, float(ownSteel.matte.metalness), bare);
        roughness = mix(roughness, float(ownSteel.matte.roughness), bare);
    }

    if (finish === GunFinish.EmberLine && (part.isLined || part.isCapped)) {
        const line = emberLines[part.family];
        const bare = float(1).sub(canvas);
        //  A capped part wears it on every face up or back.
        let inlay: Node<"float"> = onTopOrBack.mul(bare);
        let channel: Node<"float"> = float(0);
        if (part.isLined) {
            let reach = onTopOrBack
                .mul(
                    insideOf(
                        readOutlineDistance(side, line.runs).sub(line.reach),
                    ),
                )
                .mul(bare);
            const sideLine = emberSideLines[part.family];
            let along = sideLine
                ? onSide
                      .mul(
                          insideOf(
                              readOutlineDistance(side, [
                                  [sideLine.from, sideLine.to],
                              ]).sub(sideLine.halfWidth),
                          ),
                      )
                      .mul(bare)
                : float(0);
            const { keepsOff } = part;
            if (keepsOff) {
                const off = float(1).sub(
                    step(keepsOff.front, gun.z).mul(step(gun.y, keepsOff.top)),
                );
                reach = reach.mul(off);
                along = along.mul(off);
            }
            const across = abs(gun.x);
            const band = insideOf(across.sub(line.halfWidth)).mul(reach);
            channel = insideOf(across.sub(line.halfWidth * 1.35))
                .mul(reach)
                .sub(band);
            inlay = max(band, along);
        }
        paint = mix(paint, color(setting), channel.mul(0.8));
        const polish = mx_noise_float(gun.mul(900)).mul(0.08).add(0.92);
        const inlayLook = isRevolver
            ? { tint: bandCopper, metalness: 0.75, roughness: 0.3 }
            : { tint: inlayCopper, metalness: 0.82, roughness: 0.48 };
        paint = mix(paint, color(inlayLook.tint).mul(polish), inlay);
        metalness = mix(metalness, float(inlayLook.metalness), inlay);
        roughness = mix(roughness, float(inlayLook.roughness), inlay);
    }

    if (finish === GunFinish.Bone)
        for (const panel of bonePanels[part.family]) {
            const dressed = dressAntler(panel, { side, gun, tone, onSide });
            const host = max(
                float(1).sub(metal),
                panel.overSteelBelow === undefined
                    ? float(0)
                    : step(gun.y, panel.overSteelBelow),
            )
                .mul(float(1).sub(canvas))
                .mul(panel.upOrBackOnly ? onTopOrBack : float(1));
            const antler = dressed.antler.mul(host);
            const rim = dressed.rim.mul(host).sub(antler);
            const pine = dressed.pine.mul(antler);
            const pins = dressed.pins.mul(antler);
            paint = mix(paint, color(setting), rim.mul(0.6));
            paint = mix(paint, dressed.bone, antler);
            paint = mix(paint, color(carved), pine);
            paint = mix(paint, color(copper), pins);
            roughness = mix(roughness, float(0.82), antler);
            roughness = mix(roughness, float(0.85), pine);
            roughness = mix(roughness, float(0.35), pins);
            metalness = mix(metalness, float(0), antler.sub(pins));
            metalness = mix(metalness, float(1), pins);
        }

    paint = mix(paint, baked, resin);
    metalness = mix(metalness, bakedMetal, resin);
    roughness = mix(roughness, bakedRough, resin);
    //  Every node reads the part's own attributes and maps, so each copy of
    //  one look draws in one batch.
    return markInstanceSafe(
        Object.assign(finished, {
            colorNode: vec4(paint, 1),
            metalnessNode: metalness,
            roughnessNode: roughness,
        }),
    );
}

/** Each base material's finished materials, by finish and part. */
const finished = new WeakMap<ModelMaterial, Map<string, ModelMaterial>>();

/** What a gun part wears in `finish`: `base`, the material its tier gives
 *  it, itself when plain, else made once for each base, finish and part,
 *  so every copy of one look shares one material and one batch. A lit
 *  resin part and the scope's glass stay as the base dresses them. */
export function readFinishedGunProp(
    base: ModelMaterial,
    finish: GunFinish,
    part: GunFinishPart,
): ModelMaterial {
    if (finish === GunFinish.Plain) return base;
    let byKey = finished.get(base);
    if (!byKey) finished.set(base, (byKey = new Map()));
    const key = [
        finish,
        part.family,
        part.at.join(","),
        part.isLined,
        part.isCapped,
        part.keepsOff?.front,
        part.keepsOff?.top,
    ].join("|");
    let dress = byKey.get(key);
    if (!dress) {
        const worn = new WeakMap<Material, Material>();
        dress = (original) => {
            let result = worn.get(original);
            if (!result) {
                const tier = base(original);
                result =
                    tier instanceof MeshStandardMaterial &&
                    !original.name.endsWith("-lens") &&
                    !original.name.endsWith("-resin")
                        ? dressFinish(tier, finish, part)
                        : tier;
                worn.set(original, result);
            }
            return result;
        };
        byKey.set(key, dress);
    }
    return dress;
}
