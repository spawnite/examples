import { useEffect, useMemo, useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import {
    DataTexture,
    NearestFilter,
    type Mesh,
    type MeshBasicMaterial,
} from "three";
import {
    CoverGust,
    CoverGustDirection,
    HitAreaShape,
    readGameSeconds,
    TransformTrait,
    useEntity,
    useParticles,
    useWorld,
    waitForSpareTime,
    type HitArea,
    type World,
} from "@spawnite/engine";
import { particles } from "../kits/diorama-village";
import {
    findSquareTexel,
    followTellSpan,
    isSameTellMask,
    orderTellTexels,
    paintTellChange,
    paintTellFrame,
    paintTellMask,
    pressTellLane,
    readTellFrame,
    tellTexelsPerMetre,
    TellMaskChannel,
    TellPhase,
    type TellDepthOrder,
    type TellMaskRequest,
    type TellMask,
    type TellReading,
    type TellSpan,
    type TellTiming,
} from "../groundTell";
import { SwingShape, type Attack, type GroundPoint } from "../swordplay";
import { findGroundMaterial } from "../views/groundMaterial";
import { SurfaceMaterial } from "../worldDamage";

/** A ground tell's area, its wind-up, and what it reads and blows out. */
export interface GroundTellProps {
    swing: Pick<Attack, "shape" | "arcRadians" | "width">;
    tellSeconds: number;
    /** Seconds after the wind-up this tell's hit can still land. */
    readActiveSeconds: () => number;
    /** The tell this frame, or null while no blow of the enemy's is coming,
     *  landing or just spent. */
    readTell: () => TellReading | null;
    /** The enemy's own matter the stream carries over grass, such as
     *  seeds or straw, as colours. */
    matter: readonly string[];
    /** Whether the blow is shot down the area: the cover lies flat in a
     *  lane, pale on grass, from the first frame until the last shot
     *  lands, and nothing streams. */
    isShot?: boolean;
    /** Metres the blow reaches, where it is known before the first blow.
     *  A ring's mask is then built in the page's spare time after it
     *  mounts, not in the first blow's first frame. */
    reach?: number;
}

/** Seconds the ground takes to stand again once the hit can land no more. */
const recoverySeconds = 0.4;
/** Bits torn up together. Each spawn is an emitter of its own, which costs
 *  more than its bits. */
const tuftBits = 3;
/** Tufts a second the stream blows out from a square metre, and the most of
 *  them over a whole area. */
const streamRate = 20;
const mostStreamRate = 110;
/** Tufts the hit throws back out. */
const burstTufts = 20;
/** The shares of the tufts over grass that are round petals, and pale
 *  stems; the rest are blades. */
const petalShare = 0.35;
const stemShare = 0.04;
/** The share of an area on grass below which its stream carries no petals,
 *  since a path grows no flowers. */
const meadowShare = 0.6;
/** Metres above the ground a tuft starts, over the pressed cover's tops. */
const streamHeight = 0.2;
/** Muted turns of the meadow's flowers: daisy, gold, bluebell and poppy. */
//  ponytail: one set for every spot; the flowers' zones are the engine's
//  own, so a call that reads the cover at a point would match the spot.
const petalColours = ["#efe6cf", "#efe6cf", "#dcb95c", "#7f8fca", "#c25a45"];
const bladeColours = ["#6fa33c", "#8fbf4a", "#a9cf5c", "#4f8232"];
const stemColour = "#f4efd8";
const gritColour = "#b89a6a";
/** Metres above the ground the crease lies, over the painted ground. */
const creaseHeight = 0.06;

/** A tell's mask, the texture its frames paint into, its aim, the area its
 *  gust crosses, and its size on the ground. */
interface Paint {
    squareMetres: number;
    /** Whether most of it lies on grass, where flowers grow. */
    isMeadow: boolean;
    mask: TellMask;
    order: TellDepthOrder;
    texture: DataTexture;
    /** The front its texture holds, none before its first paint. */
    paintedFront: number | null;
    aim: GroundPoint;
    area: HitArea;
    readMaterial: MaterialRead;
    /** What its mask was painted from, which a later blow may share. */
    request: TellMaskRequest;
}

/** What the ground is made of at an offset from a tell's source, null off
 *  the map. */
type MaterialRead = (x: number, z: number) => SurfaceMaterial | null;

/** How low the cover inside lies: low enough that the crease and the
 *  combed ground show through a meadow from the game's camera. */
const tellFlatten = 0.9;
/** Metres the lane of a shot parts past each side of its hit, so the
 *  flowers beside it, which stand taller than the camera sees over, hide
 *  none of the line. */
const laneMargin = 0.3;
/** Seconds before its tell the gust that parts a shot's lane is laid, so
 *  its front has crossed the line by the tell's first frame. It comes from
 *  the far end, since the last of its way is the pod's own clearing. */
const laneLeadSeconds = 60;

/** An enemy's tell drawn into the map: a `CoverGust` that combs the
 *  cover out from the enemy to the far edge through the wind-up, a dark
 *  crease where the hit test ends, combed ground behind the front, and a
 *  stream of petals and the enemy's matter, or grit on bare ground,
 *  blown out. Mount it in the enemy's `Views`. */
export function GroundTell({
    swing,
    tellSeconds,
    readActiveSeconds,
    readTell,
    matter,
    isShot = false,
    reach,
}: GroundTellProps) {
    const world = useWorld();
    const entity = useEntity();
    const effects = useParticles();
    const [span, setSpan] = useState<TellSpan | null>(null);
    const spanRef = useRef(span);
    const meshRef = useRef<Mesh>(null);
    const materialRef = useRef<MeshBasicMaterial>(null);
    const paintRef = useRef<Paint | null>(null);
    const activeRef = useRef(0);
    const readTiming = (): TellTiming => ({
        tellSeconds,
        activeSeconds: activeRef.current,
        recoverySeconds,
    });
    useEffect(() => () => paintRef.current?.texture.dispose(), []);
    useEffect(() => {
        if (reach === undefined) return;
        const build = () => {
            const at = entity.get(TransformTrait)?.position;
            if (!at || paintRef.current) return;
            const request = {
                swing: { ...swing, reach },
                source: { x: at.x, z: at.z },
                isShot,
            };
            //  Only a ring's mask serves every blow, whatever way it faces.
            if (!isSameTellMask(request, request)) return;
            paintRef.current = createPaint({
                swing: request.swing,
                aim: { x: 0, z: 1 },
                at,
                readMaterial: createMaterialRead(world, at),
                isShot,
            });
        };
        return waitForSpareTime(build);
    }, [entity, isShot, reach, swing, world]);
    const streamRef = useRef(0);
    const burstRef = useRef(0);
    const blades = useMemo(() => [...bladeColours, ...matter], [matter]);
    useFrame((_state, deltaSeconds) => {
        const nowSeconds = readGameSeconds(world);
        const tell = readTell();
        const at = entity.get(TransformTrait)?.position;
        if (tell) activeRef.current = readActiveSeconds();
        const held = spanRef.current;
        const next = followTellSpan(held, at ? tell : null, {
            nowSeconds,
            ...readTiming(),
        });
        if (next && at && tell && next.count !== held?.count) {
            const request = {
                swing: { ...swing, reach: tell.reach },
                source: { x: at.x, z: at.z },
                isShot,
            };
            const kept = paintRef.current;
            //  A post's ring is the same mask every blow, and building it
            //  costs a frame its time at 120 fps.
            //  ponytail: the ground is read once a post, so a ring keeps
            //  the old comb where the ground under it changes between
            //  blows; a revision of the ground's blocks would lift it.
            if (kept && isSameTellMask(kept.request, request))
                kept.paintedFront = null;
            else {
                kept?.texture.dispose();
                paintRef.current = createPaint({
                    swing: request.swing,
                    aim: tell.aim,
                    at,
                    readMaterial: createMaterialRead(world, at),
                    isShot,
                });
            }
        }
        if (next !== held) {
            spanRef.current = next;
            setSpan(next);
        }
        drawFrame(next, nowSeconds, deltaSeconds);
    });
    function drawFrame(
        drawn: TellSpan | null,
        nowSeconds: number,
        deltaSeconds: number,
    ) {
        const mesh = meshRef.current;
        const paint = paintRef.current;
        if (mesh) mesh.visible = !!drawn;
        if (!drawn || !paint) return;
        const frame = readTellFrame(drawn, nowSeconds, readTiming());
        if (materialRef.current) materialRef.current.opacity = frame.fade;
        if (frame.front !== paint.paintedFront) {
            const image = paint.texture.image.data as Uint8Array; // a DataTexture's image holds the array it was made from
            if (paint.paintedFront === null)
                paintTellFrame(paint.mask, frame, image);
            else
                paintTellChange(
                    paint.mask,
                    paint.order,
                    { from: paint.paintedFront, to: frame.front },
                    image,
                );
            paint.paintedFront = frame.front;
            paint.texture.needsUpdate = true;
        }
        //  The shots throw up what they pass.
        if (isShot) return;
        if (drawn.phase !== TellPhase.WindUp) {
            if (burstRef.current === drawn.count) return;
            burstRef.current = drawn.count;
            for (let tuft = 0; tuft < burstTufts; tuft++) blow(paint, 1, true);
            return;
        }
        streamRef.current +=
            Math.min(mostStreamRate, streamRate * paint.squareMetres) *
            deltaSeconds;
        for (; streamRef.current >= 1; streamRef.current--)
            blow(paint, frame.front, false);
    }
    /** Spawns one tuft on ground the front has swept: blown low away from
     *  the enemy, or thrown up and away from it by the hit. */
    function blow(
        { mask, aim, isMeadow, readMaterial }: Paint,
        front: number,
        isThrown: boolean,
    ) {
        const at = entity.get(TransformTrait)?.position;
        if (!at) return;
        const { columns, data } = mask;
        for (let attempt = 0; attempt < 8; attempt++) {
            const texel = findSquareTexel(mask, Math.random(), Math.random());
            if (texel === null) continue;
            const row = Math.floor(texel / 4 / columns);
            const column = texel / 4 - row * columns;
            const depth = data[texel + TellMaskChannel.Depth] / 255;
            if (!data[texel + TellMaskChannel.Inside]) continue;
            if (depth > front) continue;
            const x = mask.left + (column + 0.5) / tellTexelsPerMetre;
            const z = mask.top + (row + 0.5) / tellTexelsPerMetre;
            const way = swing.shape === SwingShape.Line ? aim : { x, z };
            const length = Math.hypot(way.x, way.z) || 1;
            const material = readMaterial(x, z);
            if (!material) continue;
            const isGrass = material === SurfaceMaterial.Grass;
            const draw = Math.random();
            const [effect, colours] = !isGrass
                ? [particles.gustGrit, [gritColour]]
                : draw < stemShare
                  ? [particles.gustStreaks, [stemColour]]
                  : isMeadow && draw < stemShare + petalShare
                    ? [particles.gustPetals, petalColours]
                    : [particles.gustStreaks, blades];
            effects.spawn(effect, {
                at: { x: at.x + x, y: at.y + streamHeight, z: at.z + z },
                count: tuftBits,
                color: colours[Math.floor(Math.random() * colours.length)],
                direction: isThrown
                    ? { x: way.x / length, y: 0.7, z: way.z / length }
                    : { x: way.x / length, y: 0.05, z: way.z / length },
            });
            return;
        }
    }
    const paint = paintRef.current;
    const { activeSeconds } = readTiming();
    return (
        <>
            {span && paint && (
                <CoverGust
                    area={paint.area}
                    direction={
                        isShot
                            ? CoverGustDirection.Inward
                            : CoverGustDirection.Outward
                    }
                    startSeconds={
                        span.startSeconds - (isShot ? laneLeadSeconds : 0)
                    }
                    endSeconds={span.endSeconds + (isShot ? activeSeconds : 0)}
                    pausedAtSeconds={span.pausedAtSeconds}
                    recoverySeconds={
                        (isShot ? 0 : activeSeconds) + recoverySeconds
                    }
                    lean={isShot ? 0 : 1}
                    flatten={isShot ? 1 : tellFlatten}
                    strip
                />
            )}
            {paint && (
                <mesh
                    ref={meshRef}
                    position={[
                        paint.mask.left +
                            paint.mask.columns / tellTexelsPerMetre / 2,
                        creaseHeight,
                        paint.mask.top +
                            paint.mask.rows / tellTexelsPerMetre / 2,
                    ]}
                    rotation={[-Math.PI / 2, 0, 0]}
                    //  Under the stream, which draws at 0.
                    renderOrder={-1}
                    visible={false}
                >
                    <planeGeometry
                        args={[
                            paint.mask.columns / tellTexelsPerMetre,
                            paint.mask.rows / tellTexelsPerMetre,
                        ]}
                    />
                    <meshBasicMaterial
                        ref={materialRef}
                        map={paint.texture}
                        transparent
                        depthWrite={false}
                        //  A path's blocks stand proud of the ground height.
                        polygonOffset
                        polygonOffsetFactor={-8}
                        polygonOffsetUnits={-8}
                    />
                </mesh>
            )}
        </>
    );
}

/** Reads a metre of ground is asked for along each side: a block's sides
 *  lie on them, so one read answers the texels between. */
const groundReadsPerMetre = 4;

/** The ground round `at` as it stands now, each patch looked up once. */
function createMaterialRead(
    world: World,
    { x: atX, z: atZ }: GroundPoint,
): MaterialRead {
    const reads = new Map<number, SurfaceMaterial | null>();
    return (x, z) => {
        const column = Math.floor((atX + x) * groundReadsPerMetre);
        const row = Math.floor((atZ + z) * groundReadsPerMetre);
        //  A number, not a string, since a tell reads every texel: unique
        //  while a map stays under 8 km a side.
        const key = column * 65536 + row;
        const known = reads.get(key);
        if (known !== undefined) return known;
        const material = findGroundMaterial(world, {
            x: atX + x,
            z: atZ + z,
        });
        reads.set(key, material);
        return material;
    };
}

interface PaintOptions
    extends
        Pick<Paint, "aim" | "readMaterial">,
        Pick<GroundTellProps, "isShot"> {
    swing: GroundTellProps["swing"] & Pick<Attack, "reach">;
    at: { x: number; y: number; z: number };
}

/** The swing's mask round `at`, the texture its frames paint into, and
 *  the area its gust crosses. */
function createPaint({
    swing,
    aim,
    at,
    readMaterial,
    isShot,
}: PaintOptions): Paint {
    const isGrass = (x: number, z: number) =>
        readMaterial(x, z) === SurfaceMaterial.Grass;
    const mask = paintTellMask(swing, aim, at, isGrass);
    if (isShot) pressTellLane(mask, aim, isGrass);
    let inside = 0;
    let onGrass = 0;
    for (let row = 0; row < mask.rows; row++)
        for (let column = 0; column < mask.columns; column++) {
            const texel = (row * mask.columns + column) * 4;
            if (!mask.data[texel + TellMaskChannel.Inside]) continue;
            inside++;
            const x = mask.left + (column + 0.5) / tellTexelsPerMetre;
            const z = mask.top + (row + 0.5) / tellTexelsPerMetre;
            if (isGrass(x, z)) onGrass++;
        }
    const texture = new DataTexture(
        new Uint8Array(mask.data.length),
        mask.columns,
        mask.rows,
    );
    texture.magFilter = texture.minFilter = NearestFilter;
    //  Row 0 is the mask's north edge, the plane's far side once laid down.
    texture.repeat.y = -1;
    texture.offset.y = 1;
    const center = { x: at.x, y: at.y, z: at.z };
    const ground = { x: aim.x, y: 0, z: aim.z };
    const area: HitArea =
        swing.shape === SwingShape.Line
            ? {
                  shape: HitAreaShape.Strip,
                  center,
                  aim: ground,
                  reach: swing.reach,
                  width: swing.width + (isShot ? 2 * laneMargin : 0),
              }
            : {
                  shape: HitAreaShape.Arc,
                  center,
                  aim: ground,
                  reach: swing.reach,
                  arcRadians: swing.arcRadians,
              };
    return {
        mask,
        order: orderTellTexels(mask),
        texture,
        paintedFront: null,
        aim,
        area,
        readMaterial,
        request: {
            swing,
            source: { x: at.x, z: at.z },
            isShot: isShot ?? false,
        },
        squareMetres: inside / tellTexelsPerMetre ** 2,
        isMeadow: onGrass >= inside * meadowShare,
    };
}
