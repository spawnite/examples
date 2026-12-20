import { useFrame } from "@react-three/fiber";
import {
    type RefObject,
    useEffect,
    useLayoutEffect,
    useMemo,
    useRef,
    useState,
} from "react";
import { type Material, type Mesh, Vector4 } from "three";
import { uniform } from "three/tsl";
import {
    GroundTrait,
    useQueryFirst,
    useTrait,
    WarmCopies,
} from "@spawnite/engine";
import {
    ColumnPart,
    createColumnGeometry,
    createColumnMaterial,
    createPuffGeometry,
    createPuffMaterial,
    createSkirtGeometry,
    createSkirtMaterial,
    createColumnSize,
    readGroundKey,
    readGroundSample,
    writeColumnSize,
    type ColumnSize,
    type GroundSample,
    type ReadGround,
} from "./columnLook";

//  The renderer code of a first bell's column, out of the page's first
//  load, since it needs three's WebGPU build: every page fetches it as the
//  night's views mount, and the page's load holds until it lands.

/** The foot a column stands on, in the world. */
export interface Foot {
    x: number;
    y: number;
    z: number;
}

/** What the wall's glow reads this frame, written by the column's view:
 *  the climb, 0 to 1, the metres the wall still stands under the ground,
 *  the lanes' glow, 0 to 1, and up to four lanes' bearings as x and z
 *  pairs. */
export interface ColumnGlow {
    climb: number;
    sunk: number;
    /** The puffs' share shown, 0 to 1: none while its head is low. */
    puffs: number;
    lane: number;
    lanes: [number, number, number, number, number, number, number, number];
    /** The seam at its foot, 0 to 1. */
    seam: number;
}

/** A column's wall, head and skirt at `radius`, on the ground round
 *  `foot`, its billows moving by `readSeconds`, the seconds since its
 *  dusk on the room's clock, which every page reads alike: a billow that
 *  stands past the reach hides the same at the same moment on every page. */
export function ColumnBody({
    foot,
    radius,
    readSeconds,
    glow,
}: {
    foot: Foot;
    radius: number;
    readSeconds: () => number;
    /** The wall's glow, read each frame; none for a column that never
     *  glows, as the Pine's. */
    glow?: ColumnGlow;
}) {
    const surface = useTrait(useQueryFirst(GroundTrait), GroundTrait)?.surface;
    //  The last ground seen, so a record written again without one keeps
    //  the column on the ground it stood on.
    const lastSurfaceRef = useRef(surface);
    if (surface) lastSurfaceRef.current = surface;
    const ground = surface ?? lastSurfaceRef.current;
    const look = useColumnLook(glow !== undefined, radius, readSeconds);
    const puffsRef = useRef<Mesh>(null);
    useFrame(() => {
        if (!look) return;
        const { clock, glow: glowNodes } = look;
        clock.value = readSeconds();
        if (!glow) return;
        glowNodes.climb.value = glow.climb;
        glowNodes.sunk.value = glow.sunk;
        glowNodes.puffs.value = glow.puffs;
        if (puffsRef.current) puffsRef.current.visible = glow.puffs > 0;
        glowNodes.lane.value = glow.lane;
        glowNodes.seam.value = glow.seam;
        const [a, b, c, d, e, f, g, h] = glow.lanes;
        glowNodes.lanes[0].value.set(a, b, c, d);
        glowNodes.lanes[1].value.set(e, f, g, h);
    });
    const readGround = useMemo<ReadGround>(
        () =>
            ground
                ? (x, z) =>
                      ground.readHeightAt({ x: foot.x + x, z: foot.z + z }) -
                      foot.y
                : () => 0,
        [ground, foot],
    );
    //  The ground's record is written again as the land changes: a write
    //  that moves the ground under the column stands a new shape on the
    //  same materials, and one that does not stands nothing new. The key
    //  and the shape read the same sample, so the ground is read once.
    const sample = useMemo(
        () => readGroundSample(readGround, radius),
        [readGround, radius],
    );
    const groundKey = useMemo(() => readGroundKey(sample), [sample]);
    if (!look) return null;
    return (
        <ColumnShape
            key={groundKey}
            sample={sample}
            materials={look.materials}
            clock={look.clock}
            glow={look.glow}
            puffsRef={puffsRef}
        />
    );
}

const makeClock = () => uniform(0);

const makeGlowNodes = () => ({
    climb: uniform(0),
    sunk: uniform(0),
    puffs: uniform(1),
    lane: uniform(0),
    lanes: [uniform(new Vector4()), uniform(new Vector4())] as const,
    seam: uniform(1),
});

/** The uniforms a column's materials read, which the column that holds
 *  them writes, and the materials. */
interface ColumnLook {
    size: ColumnSize;
    clock: ReturnType<typeof makeClock>;
    glow: ReturnType<typeof makeGlowNodes>;
    materials: { wall: Material[]; skirt: Material; puffs: Material };
}

/** A column's look, glowing as a home's wall does or plain as the Pine's,
 *  at any radius. */
function createColumnLook(glows: boolean): ColumnLook {
    const size = createColumnSize(0);
    const clock = makeClock();
    const glow = makeGlowNodes();
    return {
        size,
        clock,
        glow,
        materials: {
            wall: [
                createColumnMaterial(
                    ColumnPart.Wall,
                    size,
                    clock,
                    glows ? glow : undefined,
                ),
                createColumnMaterial(ColumnPart.Cap, size, clock),
            ],
            skirt: createSkirtMaterial(clock),
            puffs: createPuffMaterial(size, clock, glow.puffs),
        },
    };
}

/** The looks no column holds, glowing and plain, kept for the page's life:
 *  a material's node graph builds on the CPU the first time it draws, 83
 *  to 150 ms frames on Last Light's dev page as each new column's built
 *  after its bell, and a kept one builds once. */
const freeLooks = { glowing: [] as ColumnLook[], plain: [] as ColumnLook[] };

/** The free looks of a kind. */
function readFree(glows: boolean) {
    return glows ? freeLooks.glowing : freeLooks.plain;
}

/** A look no column holds, made where none is free; left free. */
function readFreeLook(glows: boolean) {
    const free = readFree(glows);
    if (free.length === 0) free.push(createColumnLook(glows));
    return free[0];
}

/** The look a column at `radius` holds while it stands, taken from the
 *  free ones and given back as it goes, its clock set by `readSeconds`;
 *  none on the render before it is taken. */
function useColumnLook(
    glows: boolean,
    radius: number,
    readSeconds: () => number,
) {
    const [look, setLook] = useState<ColumnLook>();
    useLayoutEffect(() => {
        const taken = readFreeLook(glows);
        const free = readFree(glows);
        free.splice(free.indexOf(taken), 1);
        writeColumnSize(taken.size, radius);
        taken.clock.value = readSeconds();
        setLook(taken);
        return () => {
            free.push(taken);
        };
        //  The clock is read each frame; its first read is the take's.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [glows, radius]);
    return look;
}

/** The shape the warm copies draw: flat ground at a small radius, with
 *  every attribute a column's shape carries. */
const warmRadius = 4;

/** A hidden copy of a free look of each kind, on a flat shape, held from
 *  the page's load: the loading screen builds their programs, so no bell
 *  builds a shader. */
export function WarmColumnLooks() {
    const warmed = useMemo(() => {
        const flat = readGroundSample(() => 0, warmRadius);
        const geometry = {
            wall: createColumnGeometry(flat),
            skirt: createSkirtGeometry(flat),
            puffs: createPuffGeometry(flat),
        };
        return [true, false].map((glows) => ({
            look: readFreeLook(glows),
            geometry,
        }));
    }, []);
    useEffect(
        () => () => {
            const [{ geometry }] = warmed;
            geometry.wall.dispose();
            geometry.skirt.dispose();
            geometry.puffs.dispose();
        },
        [warmed],
    );
    return (
        <WarmCopies>
            {warmed.map(({ look, geometry }, at) => (
                <group key={at}>
                    <mesh
                        geometry={geometry.wall}
                        material={look.materials.wall}
                    />
                    <mesh
                        geometry={geometry.skirt}
                        material={look.materials.skirt}
                    />
                    <mesh
                        geometry={geometry.puffs}
                        material={look.materials.puffs}
                    />
                </group>
            ))}
        </WarmCopies>
    );
}

/** A column's wall, head and skirt, built once on the ground it stands on. */
function ColumnShape({
    sample,
    materials,
    clock,
    glow,
    puffsRef,
}: {
    sample: GroundSample;
    materials: { wall: Material[]; skirt: Material; puffs: Material };
    clock: unknown;
    glow: unknown;
    puffsRef: RefObject<Mesh | null>;
}) {
    //  Built once: a parent that keys this by its ground stands a new one
    //  when the ground moves.
    const geometry = useMemo(
        () => ({
            wall: createColumnGeometry(sample),
            skirt: createSkirtGeometry(sample),
            puffs: createPuffGeometry(sample),
        }),
        // eslint-disable-next-line react-hooks/exhaustive-deps -- the key stands a new shape
        [],
    );
    useEffect(
        () => () => {
            geometry.wall.dispose();
            geometry.skirt.dispose();
            geometry.puffs.dispose();
        },
        [geometry],
    );
    //  ponytail: the ground is read under the column at its full reach, so
    //  over its dawn, as it draws back to the light, its foot's haze
    //  and its skirt follow the ground at the full reach, not its own.
    return (
        <>
            <mesh
                name="first-dusk-column"
                geometry={geometry.wall}
                material={materials.wall}
                userData={{ clock, glow }}
            />
            <mesh
                name="first-dusk-skirt"
                geometry={geometry.skirt}
                material={materials.skirt}
            />
            <mesh
                ref={puffsRef}
                name="first-dusk-puffs"
                geometry={geometry.puffs}
                material={materials.puffs}
            />
            {/*  A column stands hidden under the ground from its bell, and
                 its wall and puffs first draw seconds later, mid-arrival:
                 a hidden copy of each part builds their programs off the
                 frame as the column mounts, so neither stalls a frame. */}
            <WarmCopies>
                <mesh geometry={geometry.wall} material={materials.wall} />
                <mesh geometry={geometry.skirt} material={materials.skirt} />
                <mesh geometry={geometry.puffs} material={materials.puffs} />
            </WarmCopies>
        </>
    );
}
