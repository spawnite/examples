import { WarmCopies } from "@spawnite/engine";
import type { BufferGeometry, Material } from "three";
import { useIsHomeShown } from "../venue/useSceneWhere";

interface CourtGlassProps {
    geometry: BufferGeometry;
    material: Material;
}

export function CourtGlass({ geometry, material }: CourtGlassProps) {
    const isHomeShown = useIsHomeShown();
    const glass = (
        <mesh
            name="court-glass"
            geometry={geometry}
            material={material}
            renderOrder={1}
        />
    );
    return (
        <>
            {!isHomeShown && glass}
            <WarmCopies characterFade={false}>{glass}</WarmCopies>
        </>
    );
}
