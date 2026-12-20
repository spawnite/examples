import { FrontSide, Mesh, MeshStandardMaterial, type Object3D } from "three";

//  The game's own finish on a body's file materials, where the night
//  court's light differs from the light the file was built under.

/** How much of its own colour the sprung hatch's stripe emits, as the
 *  rally hatch's decal does: its half facing away from the floodlights
 *  stays cream rather than tan. */
export const stripeLift = 0.15;

/** How bright the tail lamps glow. The file's 3 passes the tone curve's
 *  shoulder and draws them coral. Judged at the chase camera. A body whose
 *  shape names its own glow takes that instead. */
export const tailLampGlow = 1.5;

/** The rally buggy's decal sheet: its livery and the bolts' heads with
 *  their washers, blended over the paint. */
export const decalMaterial = "livery";

/** Whether a mesh drawn in `material` casts a shadow: every part but the
 *  decal sheet, which lies on the paint and would shade its own sheet. */
export function castsShadow(material: unknown) {
    return !(
        material instanceof MeshStandardMaterial &&
        material.name === decalMaterial
    );
}

/** Sets the finish on a car's materials. The file's materials are cached
 *  and shared by every car, and each value is set, never scaled, so a
 *  second car leaves them as the first did. */
export function finishCarMaterials(car: Object3D) {
    car.traverse((item) => {
        if (
            !(item instanceof Mesh) ||
            !(item.material instanceof MeshStandardMaterial)
        )
            return;
        const material = item.material;
        if (material.name === "stripe") {
            material.emissive.copy(material.color).multiplyScalar(stripeLift);
            material.emissiveIntensity = 1;
        }
        if (material.name === "lampRed")
            material.emissiveIntensity = tailLampGlow;
        if (material.name === decalMaterial) {
            //  The decal floats 0.9 mm off its sheet: the depth bias keeps
            //  it in front at the far end of the chase camera's depth.
            material.polygonOffset = true;
            material.polygonOffsetFactor = -1;
            material.polygonOffsetUnits = -4;
            //  Its faces look out from the paint: one side draws it in one
            //  pass, where a blended double-sided material draws twice.
            material.side = FrontSide;
        }
    });
}
