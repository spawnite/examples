import { useFrame } from "@react-three/fiber";
import { useLayoutEffect, useMemo, useRef, type ReactNode } from "react";
import {
    Color,
    DoubleSide,
    Mesh,
    MeshLambertMaterial,
    Texture,
    type ColorRepresentation,
    type Group,
    type Material,
} from "three";
import { step as stepAbove, texture, uniform } from "three/tsl";
import { MeshBasicNodeMaterial, type UniformNode } from "three/webgpu";

//  ponytail: the engine's highlight, which Roblox's Highlight shapes,
//  already traces a cutout's alpha into an outline, but only `ModelView`
//  and `InstancedModel` reach it: no public piece lights any group, such
//  as a kit card. This rims each card from behind with copies of its own
//  cutout, so it follows a card that faces its own z alone, and a part
//  with no texture shows none. An engine `<Highlight>` over its children,
//  on the same mask, would lift it and draw through nothing in front.

/** The rim's width in metres of the card's own frame, from a thin line at
 *  its faintest to a band near a whole kit texel at its peak, and its
 *  seconds a breath, slow enough to read as a calm glow rather than a
 *  blink. At the start camera's 20 m a kit texel draws about 3 px, so a
 *  narrower peak breathed by too few pixels to see. */
const rim = { minWidth: 0.4 / 16, maxWidth: 0.9 / 16, periodSeconds: 2.8 };

/** How bright the rim's tone shows over its breath, and how much it
 *  covers the frame, at its faintest and at its peak: the peak above the
 *  tone itself, so the look's bloom lifts a halo round it. */
const pulse = {
    minBrightness: 0.8,
    maxBrightness: 1.3,
    minCover: 0.45,
    maxCover: 1,
};

/** The eight ways a copy steps out from its card. */
const ways = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
    [0.7, 0.7],
    [-0.7, 0.7],
    [0.7, -0.7],
    [-0.7, -0.7],
] as const;

/** How far behind its card a copy stands, so the card covers it but at
 *  the rim. */
const behind = -0.004;

//  A thing to press is a cue the player must see, and a kit card in a
//  tree's shade draws its colours near black, so only the rim read. The
//  card glows by its own texture's colours at this share over the light
//  that reaches it, so its wood and metal read in shade and in sun alike.
/** The share of its own colours a lit card glows by. */
const cardLift = 0.7;

/** What `SpriteHighlight` takes: the thing to light and the tone. */
export interface SpriteHighlightProps {
    children: ReactNode;
    tone: ColorRepresentation;
}

/** A card's own material and the copy that glows by its colours. */
interface LiftedCard {
    mesh: Mesh;
    own: Material | Material[];
    lifted: MeshLambertMaterial;
}

/** One copy behind a card and the way it steps out. */
interface RimCopy {
    mesh: Mesh;
    way: (typeof ways)[number];
}

/** The texture whose cutout `material` draws, if it draws one. */
const findMap = (material: Material | Material[]) =>
    !Array.isArray(material) &&
    "map" in material &&
    material.map instanceof Texture
        ? material.map
        : null;

/** One flat `tone` through `map`'s cutout, lit by nothing. */
function createRimMaterial(
    map: Texture,
    colour: UniformNode<"color", Color>,
    cover: UniformNode<"float", number>,
) {
    const material = new MeshBasicNodeMaterial({
        transparent: true,
        depthWrite: false,
        side: DoubleSide,
        toneMapped: false,
    });
    material.colorNode = colour;
    material.opacityNode = stepAbove(0.5, texture(map).a).mul(cover);
    return material;
}

/** Lights each textured card under it as one to press: a rim in `tone`
 *  round the card's own cutout that pulses, wider and brighter, and the
 *  card glowing by its own colours so it reads in shade, while it stays
 *  mounted. Unmount it, or the thing under it, to stop it. */
export function SpriteHighlight({ children, tone }: SpriteHighlightProps) {
    const groupRef = useRef<Group>(null);
    const copiesRef = useRef<RimCopy[]>([]);
    const toneColour = useMemo(() => new Color(tone), [tone]);
    const colour = useMemo(() => uniform(new Color(tone)), [tone]);
    const cover = useMemo(() => uniform(1), []);
    useLayoutEffect(() => {
        const group = groupRef.current;
        if (!group) return;
        const sources: Mesh[] = [];
        group.traverse((object) => {
            if (object instanceof Mesh) sources.push(object);
        });
        const materials: MeshBasicNodeMaterial[] = [];
        const copies: RimCopy[] = [];
        const lifts: LiftedCard[] = [];
        for (const source of sources) {
            const map = findMap(source.material);
            if (!map) continue;
            //  A copy, as the kit shares one material among every card of
            //  a texture.
            if (source.material instanceof MeshLambertMaterial) {
                const lifted = source.material.clone();
                lifted.emissiveMap = map;
                lifted.emissive.setScalar(cardLift);
                lifts.push({ mesh: source, own: source.material, lifted });
                source.material = lifted;
            }
            const material = createRimMaterial(map, colour, cover);
            materials.push(material);
            for (const way of ways) {
                const mesh = new Mesh(source.geometry, material);
                mesh.renderOrder = -1;
                source.add(mesh);
                copies.push({ mesh, way });
            }
        }
        copiesRef.current = copies;
        return () => {
            for (const { mesh } of copies) mesh.removeFromParent();
            for (const material of materials) material.dispose();
            for (const { mesh, own, lifted } of lifts) {
                //  The card keeps a material its own view set since.
                if (mesh.material === lifted) mesh.material = own;
                lifted.dispose();
            }
            copiesRef.current = [];
        };
    }, [children, colour, cover]);
    useFrame(({ clock }) => {
        const share =
            0.5 +
            0.5 *
                Math.sin((clock.elapsedTime / rim.periodSeconds) * 2 * Math.PI);
        const width = rim.minWidth + (rim.maxWidth - rim.minWidth) * share;
        for (const { mesh, way } of copiesRef.current)
            mesh.position.set(way[0] * width, way[1] * width, behind);
        colour.value
            .copy(toneColour)
            .multiplyScalar(
                pulse.minBrightness +
                    (pulse.maxBrightness - pulse.minBrightness) * share,
            );
        cover.value =
            pulse.minCover + (pulse.maxCover - pulse.minCover) * share;
    });
    return <group ref={groupRef}>{children}</group>;
}
