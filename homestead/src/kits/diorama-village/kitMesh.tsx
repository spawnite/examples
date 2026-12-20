import {
    setMaterialWeather,
    Static,
    useEmissive,
    usePixelTexture,
    WindBendMesh,
    type PixelTexture,
    type PixelTextureMaps,
    type PointLightObject,
    type SeeThroughOptions,
} from "@spawnite/engine";
import { createContext, use, useEffect, useMemo, type RefObject } from "react";
import {
    Color,
    DoubleSide,
    MeshLambertMaterial,
    type BufferGeometry,
    type ColorRepresentation,
} from "three";
import { wellWater } from "./painters/props";

/** How a part's emissive map glows, through `useEmissive`. */
export interface KitGlow {
    color: ColorRepresentation;
    night: number;
    /** Its glow by day, as a lamp lit inside a home.
     *  @defaultValue `0` */
    day?: number;
    /** The lamp it glows and flickers with. */
    light?: RefObject<PointLightObject | null>;
}

/** What `KitMesh` takes: one texture's faces from a builder. */
export interface KitMeshProps {
    texture: PixelTexture;
    geometry: BufferGeometry;
    glow?: KitGlow;
    /** A colour the texture is multiplied by, such as an awning's stripe. */
    tint?: ColorRepresentation;
    /** Cut out where the texture is under half opaque, seen from both
     *  sides, and its shadow cut the same: a flower box's flowers or a
     *  pine's fronds. */
    cutout?: boolean;
    /** Casts into the sun's shadow map. Scenery past the map casts none,
     *  as the reference's does.
     *  @defaultValue `true` */
    castShadow?: boolean;
    /** Bends in the look's wind by its geometry's `windBendAttribute`,
     *  as a tree's trunk bends with its crown, its shadow with it.
     *  @defaultValue `false` */
    windBend?: boolean;
    /** Marks its bend decoration and opens it round the character the
     *  camera follows, as a see-through tree's crown does, so the wood
     *  sways and opens with its crown, by the window's options where it
     *  takes them, such as a wider radius.
     *  @defaultValue `false` */
    seeThrough?: boolean | SeeThroughOptions;
}

//  A well's water lies under its little roof, so no snow settles on it
//  and the rain wets it no further.
const shelteredTextures: ReadonlySet<PixelTexture> = new Set([wellWater]);

/** Whether the kit's parts under it stand still, so the sun's cached
 *  shadow holds them and their draws leave the live cascades while the
 *  cache stands. False under what moves, hides or comes apart, such as a
 *  windmill's rotor, a cleared rock, a felled tree or a site's ghost: the
 *  cache sees a move only some frames late and keeps a removed part's
 *  shadow until its next pass lands, so those cast live.
 *  @defaultValue `true` */
export const KitStillContext = createContext(true);

function createMaterial(
    maps: PixelTextureMaps,
    glowColor: KitGlow["color"] | undefined,
    tint: KitMeshProps["tint"],
    cutout: boolean,
) {
    return new MeshLambertMaterial({
        ...maps,
        vertexColors: true,
        ...(glowColor !== undefined && { emissive: glowColor }),
        ...(tint !== undefined && { color: tint }),
        //  three's shadow pass reads the map and the alpha test, so the
        //  shadow is cut as the surface is.
        ...(cutout && { alphaTest: 0.5, side: DoubleSide }),
    });
}

/** One material for each texture, tint and cutout, so the engine draws
 *  the still parts that wear it as one merged draw a cell. */
const sharedMaterials = new WeakMap<
    PixelTextureMaps,
    Map<string, MeshLambertMaterial>
>();
/** The parts mounted that wear each material, and what forgets a shared
 *  one once its last part goes. */
const wearers = new WeakMap<MeshLambertMaterial, number>();
const forgets = new WeakMap<MeshLambertMaterial, () => void>();

function readSharedMaterial(
    maps: PixelTextureMaps,
    tint: KitMeshProps["tint"],
    cutout: boolean,
    //  A wind bend and a see-through window each dress the material, so
    //  a part with either never shares one with a part without it.
    dressing: string,
) {
    let byLook = sharedMaterials.get(maps);
    if (!byLook) sharedMaterials.set(maps, (byLook = new Map()));
    const looks = byLook;
    const key = `${tint === undefined ? "none" : new Color(tint).getHexString()} ${cutout} ${dressing}`;
    let material = looks.get(key);
    if (!material) {
        material = createMaterial(maps, undefined, tint, cutout);
        looks.set(key, material);
        forgets.set(material, () => looks.delete(key));
    }
    return material;
}

/** Counts a part that wears `material`, and frees it with its last. */
function holdMaterial(material: MeshLambertMaterial) {
    wearers.set(material, (wearers.get(material) ?? 0) + 1);
    return () => {
        const left = (wearers.get(material) ?? 1) - 1;
        wearers.set(material, left);
        if (left > 0) return;
        forgets.get(material)?.();
        material.dispose();
    };
}

/** One texture's merged faces of a builder's object: a Lambert material
 *  over the texture's maps on the geometry's own UVs, shaded by its
 *  vertex colours, casting and taking the sun's shadow. */
export function KitMesh({
    texture,
    geometry,
    glow,
    tint,
    cutout = false,
    castShadow = true,
    windBend = false,
    seeThrough = false,
}: KitMeshProps) {
    const isSheltered = shelteredTextures.has(texture);
    const isStill = use(KitStillContext);
    const maps = usePixelTexture(texture);
    const glowColor = glow?.color;
    const opens = windBend && !!seeThrough;
    //  A part that glows keeps its own, since its lamp edits it.
    const material = useMemo(
        () =>
            glowColor === undefined
                ? readSharedMaterial(maps, tint, cutout, `${windBend} ${opens}`)
                : createMaterial(maps, glowColor, tint, cutout),
        [maps, glowColor, tint, cutout, windBend, opens],
    );
    useEffect(() => {
        if (isSheltered)
            setMaterialWeather(material, { wetness: false, snowCover: false });
    }, [material, isSheltered]);
    useEffect(() => holdMaterial(material), [material]);
    useEffect(() => () => geometry.dispose(), [geometry]);
    const plain = (
        <mesh
            geometry={geometry}
            material={material}
            castShadow={castShadow}
            receiveShadow
        />
    );
    return (
        <>
            {glow && (
                <Glow
                    material={material}
                    day={glow.day ?? 0}
                    night={glow.night}
                    light={glow.light}
                />
            )}
            {windBend && seeThrough ? (
                <WindBendMesh
                    geometry={geometry}
                    material={material}
                    castShadow={castShadow}
                    decoration
                    seeThrough={seeThrough}
                />
            ) : windBend ? (
                <WindBendMesh
                    geometry={geometry}
                    material={material}
                    castShadow={castShadow}
                />
            ) : isStill ? (
                <Static>{plain}</Static>
            ) : (
                plain
            )}
        </>
    );
}

interface GlowProps extends Pick<KitGlow, "night" | "light"> {
    material: MeshLambertMaterial;
    day: number;
}

/** `useEmissive` as a child, so a part that glows registers once. */
function Glow({ material, day, night, light }: GlowProps) {
    useEmissive(material, { day, night, ...(light && { light }) });
    return null;
}
