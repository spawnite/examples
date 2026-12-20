import { Group, Mesh, MeshStandardMaterial, type Object3D } from "three";
import {
    dot,
    float,
    Fn,
    fract,
    objectGroup,
    screenCoordinate,
    uniform,
    vec2,
} from "three/tsl";
import { MeshStandardNodeMaterial, type NodeBuilder } from "three/webgpu";

// Every layer drops the same pixels. Independent hashes on the glass,
// trim and body would fill each other's holes. A shadow keeps every pixel.
const grain = Fn((builder: NodeBuilder) => {
    if (
        (builder.material as { isShadowPassMaterial?: boolean } | null)
            ?.isShadowPassMaterial
    )
        return float(-1);
    return fract(
        fract(dot(screenCoordinate.xy, vec2(0.06711056, 0.00583715))).mul(
            52.982,
        ),
    );
})();

// One node gives every paint sample the same program key. Read the
// passing shell's coverage at draw time so two cars can fade independently.
const covers = new WeakMap<Object3D, { shown: number }>();
const coverage = uniform(1)
    .setGroup(objectGroup)
    .onObjectUpdate(({ object }) => (object && covers.get(object)?.shown) ?? 1);
const maskNode = grain.lessThan(coverage);

type Finish = MeshStandardMaterial | MeshStandardNodeMaterial;

/** ponytail: the engine fades the followed character. A camera could
 *  replace this helper if it could fade another car's shell in its view. */
export function createCarDither() {
    const cover = { shown: 1 };
    const warm = new Group();
    const copies = new Map<Finish, Finish>();
    const draws: { mesh: Mesh; source: Finish; masked: Finish }[] = [];
    let isMasked = false;

    function prepareMesh(mesh: Object3D, isSample: boolean) {
        if (!(mesh instanceof Mesh) || mesh.layers.mask === 0) return;
        const source: unknown = mesh.material;
        if (!(
            source instanceof MeshStandardMaterial ||
            source instanceof MeshStandardNodeMaterial
        ))
            return;
        let masked = copies.get(source);
        if (!masked) {
            masked = source.clone();
            // Standard material clones omit the car's node overrides for
            // its number, glow and reflections. Share those live inputs.
            for (const [key, value] of Object.entries(source))
                if (key.endsWith("Node") || key === "setupEnvironment")
                    Object.assign(masked, { [key]: value });
            Object.assign(masked, { maskNode });
            copies.set(source, masked);
        }
        covers.set(mesh, cover);
        draws.push({ mesh, source, masked });
        // Every finish shares its nodes with the sample's copy, so only
        // the sample warms.
        if (!isSample) return;
        // Warm the actual geometry and skinning variant along with the
        // model. A solid car keeps drawing with its original materials.
        const copy = mesh.clone(false);
        copy.material = masked;
        warm.add(copy);
    }

    function restore() {
        if (!isMasked) return;
        for (const { mesh, source } of draws) mesh.material = source;
        isMasked = false;
    }

    return {
        warm,
        prepare(shell: Object3D, isSample: boolean) {
            shell.traverse((mesh) => prepareMesh(mesh, isSample));
        },
        draw(shown: number) {
            cover.shown = shown;
            for (const [source, masked] of copies) {
                masked.color.copy(source.color);
                masked.emissive.copy(source.emissive);
                masked.emissiveIntensity = source.emissiveIntensity;
            }
            for (const { mesh, masked } of draws) mesh.material = masked;
            isMasked = true;
        },
        restore,
        dispose() {
            restore();
            warm.clear();
            for (const { mesh } of draws) covers.delete(mesh);
            draws.length = 0;
            for (const copy of copies.values()) copy.dispose();
            copies.clear();
        },
    };
}
