import { loadImageTexture } from "@spawnite/engine";
import { uniform } from "three/tsl";
import {
    BufferAttribute,
    type BufferGeometry,
    InstancedInterleavedBuffer,
    InterleavedBufferAttribute,
    InstancedBufferGeometry,
    type Material,
    Mesh,
    SRGBColorSpace,
    type Texture,
    TextureLoader,
} from "three";
import { ShadeKind } from "../../night/shades";
import { readSceneSetting } from "../../scenes/sceneTime";
import type { ShadeBake } from "../shadeBake";
import {
    ashenGlow,
    createAshenGlowMaterial,
    createGlowGeometry,
} from "../ashenGlow";
import type { BakedKind, CreatureFile } from "../kinds";
import { createAshenCoreMaterial, type AshenCrackMap } from "../ashenMaterials";
import { createWardenFlameMaterial } from "../wardenFlame";
import {
    createShadeCoreMaterial,
    createShadeLightsMaterial,
    createShadeTellOverMaterial,
    createShadeSmokeMaterial,
    shadeRecords,
} from "../shadeMaterials";

/** The most creatures of a kind drawn whole at once: past it the farthest
 *  go. */
export const mostShades = 256;

/** Floats one creature's records take, four a record. */
export const stride = Object.keys(shadeRecords).length * 4;

/** One set of records, for one draw: one interleaved buffer of every
 *  record, since WebGPU binds at most eight vertex buffers a draw and the
 *  skin takes four. */
interface Records {
    geometry: InstancedBufferGeometry;
    buffer: InstancedInterleavedBuffer;
    count: number;
}

function createRecords(source: BufferGeometry): Records {
    const geometry = new InstancedBufferGeometry();
    geometry.index = source.index;
    for (const [name, attribute] of Object.entries(source.attributes))
        geometry.setAttribute(name, attribute);
    geometry.instanceCount = 0;
    const buffer = new InstancedInterleavedBuffer(
        new Float32Array(mostShades * stride),
        stride,
    );
    //  Static: the herd's write marks the rows it filled, which three's node
    //  renderer then uploads once rather than whole at every render call.
    Object.values(shadeRecords).forEach((name, index) =>
        geometry.setAttribute(
            name,
            new InterleavedBufferAttribute(buffer, 4, index * 4),
        ),
    );
    return { geometry, buffer, count: 0 };
}

/** The lights' card: two quads a creature, the eyes' and the spark's,
 *  each corner's z naming which. */
function createLightsGeometry() {
    const corners: number[] = [];
    const index: number[] = [];
    for (const kind of [0, 1]) {
        const first = corners.length / 3;
        corners.push(-1, -1, kind, 1, -1, kind, 1, 1, kind, -1, 1, kind);
        index.push(first, first + 1, first + 2, first, first + 2, first + 3);
    }
    const geometry = new InstancedBufferGeometry();
    geometry.setAttribute(
        "position",
        new BufferAttribute(new Float32Array(corners), 3),
    );
    geometry.setIndex(index);
    return geometry;
}

/** The herd's draws, named for `herd`, so the runner's stand apart from
 *  the common's whose kind it shares. */
export function createDraws(
    bake: ShadeBake,
    spec: CreatureFile,
    herd: BakedKind,
) {
    const near = createRecords(bake.core);
    const far = createRecords(bake.coreFar);
    const smoke = createRecords(bake.smoke);
    const lights = createRecords(createLightsGeometry());
    const over = createRecords(createLightsGeometry());
    const glow = createRecords(createGlowGeometry(bake.sockets));
    const skin = loadSkin(spec);
    const core = spec.hasAshenSkin
        ? createAshenCoreMaterial(
              bake.texture,
              skin?.map ?? bake.map,
              spec,
              loadCrack(spec),
              skin?.ready ?? null,
          )
        : createShadeCoreMaterial(bake.texture, spec, {
              shag: !isShagOff,
          });
    const meshes = [
        place(new Mesh(near.geometry, core), `${herd} core`, true),
        place(new Mesh(far.geometry, core), `${herd} core far`, true),
        place(
            new Mesh(
                smoke.geometry,
                createShadeSmokeMaterial(bake.texture, spec),
            ),
            `${herd} smoke`,
            false,
        ),
        place(
            new Mesh(lights.geometry, createShadeLightsMaterial(spec)),
            `${herd} lights`,
            false,
        ),
        placeOver(
            new Mesh(over.geometry, createShadeTellOverMaterial(spec)),
            `${herd} tell over`,
        ),
        place(
            new Mesh(
                glow.geometry,
                createAshenGlowMaterial(
                    bake.texture,
                    bake.drawScale,
                    spec.glowHue,
                    spec.swell && ashenGlow.card.grow + spec.swell.grow,
                    spec.eyePoint,
                    spec.coal,
                    spec.card,
                ),
            ),
            `${herd} glow`,
            false,
        ),
        //  The warden's flames over its body, one draw for its herd.
        ...(spec.kind === ShadeKind.Warden && spec.hasAshenSkin
            ? [
                  place(
                      new Mesh(
                          near.geometry,
                          createWardenFlameMaterial(bake.texture, spec),
                      ),
                      `${herd} flame`,
                      false,
                  ),
              ]
            : []),
    ];
    return {
        near,
        far,
        smoke,
        lights,
        over,
        glow,
        meshes,
        dispose() {
            for (const mesh of meshes) {
                mesh.geometry.dispose();
                (mesh.material as Material).dispose();
            }
        },
    };
}

/** A kind's skin, from its own file beside its model, loaded once a page:
 *  three draws it as the map lands, and `ready` turns 1 when it has. */
const skins = new Map<
    string,
    { map: Texture; ready: AshenCrackMap["ready"] }
>();
function loadSkin(spec: CreatureFile) {
    //  A page with no document, such as a test's in node, draws no image.
    if (!spec.skin || typeof document === "undefined") return null;
    let skin = skins.get(spec.skin);
    if (!skin) {
        const ready = uniform(0);
        const map = new TextureLoader().load(spec.skin, () => {
            ready.value = 1;
        });
        //  The model's UVs are glTF's, which flip no row.
        map.flipY = false;
        map.colorSpace = SRGBColorSpace;
        skin = { map, ready };
        skins.set(spec.skin, skin);
    }
    return skin;
}

/** A kind's chest crack's map, loaded once a page: data, not colour, its
 *  first row the top of the chest's box (`scripts/creatures/crack.py`),
 *  decoded unpremultiplied, since its alpha is data too. */
const cracks = new Map<string, AshenCrackMap>();
function loadCrack(spec: CreatureFile) {
    if (!spec.crack || typeof document === "undefined") return null;
    let crack = cracks.get(spec.crack);
    if (!crack) {
        const ready = uniform(0);
        crack = {
            map: loadImageTexture(spec.crack, {
                flipY: false,
                onLoad: () => {
                    ready.value = 1;
                },
            }),
            ready,
        };
        cracks.set(spec.crack, crack);
    }
    return crack;
}

/** The tell's over-draw: after every other draw, so it lands over the
 *  player's body. */
function placeOver(mesh: Mesh, name: string) {
    place(mesh, name, false);
    mesh.renderOrder = 10;
    return mesh;
}

function place(mesh: Mesh, name: string, casts: boolean) {
    mesh.name = name;
    //  Its records place every creature; three's bound is the file's.
    mesh.frustumCulled = false;
    mesh.castShadow = casts;
    mesh.receiveShadow = casts;
    return mesh;
}

/** A development page's `?shadeShag=0` draws the shag's strands at no
 *  width, for the timing pair that measures their own cost. */
const isShagOff =
    import.meta.env.DEV &&
    readSceneSetting("shadeShag", "SHADE_SHAG")?.value === "0";
