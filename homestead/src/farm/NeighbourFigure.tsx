import { useFrame } from "@react-three/fiber";
import { useSpriteTexture } from "@spawnite/engine";
import { useEffect, useMemo, useRef } from "react";
import { CanvasTexture, Color, SRGBColorSpace, type Mesh } from "three";
import {
    CharacterPreset,
    defineCharacterSheet,
    type CharacterSheet,
} from "../kits/diorama-village/characters";
import {
    neighbourSilhouetteColor,
    neighbourSilhouetteGlow,
    paintFrameCanvas,
} from "./neighbourGhost";

/** The seed that draws the townsman rather than Marigold. */
export const handSeed = 8;

//  Declared as the figure first draws, not at module scope, since a
//  sheet's file loads as it is declared; kept here, so a render the
//  image's load suspends declares it once.
let drawnHandSheet: CharacterSheet | undefined;

/** The colour the silhouette gives off: its own. */
const [glowRed, glowGreen, glowBlue] = neighbourSilhouetteColor;
const silhouetteGlow = new Color().setRGB(
    glowRed / 255,
    glowGreen / 255,
    glowBlue / 255,
    SRGBColorSpace,
);

/** Hazel's first frame, facing the camera, as a flat silhouette of her
 *  sheet's own size standing on the ground. */
export function NeighbourFigure() {
    const handSheet = (drawnHandSheet ??= defineCharacterSheet({
        preset: CharacterPreset.Villager,
        seed: handSeed,
    }));
    const image = useSpriteTexture(handSheet.image, {
        filter: handSheet.filter,
    });
    const frame = handSheet.frames[0];
    const map = useMemo(() => {
        if (!frame) return null;
        const canvas = paintFrameCanvas({
            //  A sheet's texture holds its decoded image, which a canvas
            //  draws whatever its kind; the texture's type cannot say so.
            image: image.image as CanvasImageSource & { height: number },
            isBottomRowFirst: !image.flipY,
            frame,
        });
        if (!canvas) return null;
        const texture = new CanvasTexture(canvas);
        texture.colorSpace = image.colorSpace;
        texture.magFilter = image.magFilter;
        texture.minFilter = image.minFilter;
        texture.generateMipmaps = image.generateMipmaps;
        return texture;
    }, [image, frame]);
    useEffect(() => () => map?.dispose(), [map]);
    const meshRef = useRef<Mesh>(null);
    //  Faces the camera as the cast's sprites do, in place.
    useFrame(({ camera }) => {
        meshRef.current?.quaternion.copy(camera.quaternion);
    });
    if (!frame || !map) return null;
    const width = frame.width / handSheet.pixelsPerMetre;
    const height = frame.height / handSheet.pixelsPerMetre;
    return (
        <mesh
            ref={meshRef}
            position={[0, height / 2, 0]}
            scale={[width, height, 1]}
        >
            <planeGeometry />
            {/*  A cut-out: every texel the paint kept draws whole, so
                 nothing in the figure changes as the camera moves. Lit,
                 so she dims at night with the cast beside her. */}
            <meshLambertMaterial
                map={map}
                alphaTest={0.5}
                emissive={silhouetteGlow}
                emissiveIntensity={neighbourSilhouetteGlow}
            />
        </mesh>
    );
}
