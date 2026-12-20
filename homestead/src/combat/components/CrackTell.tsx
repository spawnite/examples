import { useEffect, useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import { DataTexture, NearestFilter, type Mesh } from "three";
import { impactDirt1, impactDirt2 } from "@spawnite/assets/sounds";
import {
    cameraShakeSettings,
    CoverGust,
    CoverGustDirection,
    HitAreaShape,
    playSound,
    readGameSeconds,
    shakeCamera,
    TransformTrait,
    useEntity,
    useParticles,
    useViewWriter,
    useWorld,
    type World,
} from "@spawnite/engine";
import { particles } from "../kits/diorama-village";
import {
    burstShare,
    closeSeconds,
    crackBursts,
    openAfterSeconds,
    paintCrackFrame,
    paintCrackSteps,
    readOpenSeconds,
    type CrackClod,
    type CrackMask,
} from "../groundCracks";
import {
    followTellSpan,
    tellTexelsPerMetre,
    type TellReading,
    type TellSpan,
    type TellTiming,
} from "../groundTell";
import { hitEffects, hitFeel } from "../hitFeel";
import { findGroundMaterial } from "../views/groundMaterial";
import { isReduced } from "../views/Rootcleaver";
import { SurfaceMaterial } from "../worldDamage";

/** A cracking ground's wind-up, and what it reads. */
export interface CrackTellProps {
    tellSeconds: number;
    /** Seconds after the wind-up the hit can still land. */
    activeSeconds: number;
    /** The tell this frame, or null while no blow is coming, landing or
     *  just spent. */
    readTell: () => TellReading | null;
}

/** What the ground sounds like as it tears. */
export const crackSounds: readonly string[] = [impactDirt1, impactDirt2];

/** The camera's kick as the weight lands, 0 to 1 of a whole shake: the
 *  kill's, the hardest a hit gives. */
const slamShake = hitFeel.killShake;
/** Metres from the slam the kick fades to none over. */
const shakeRadius = 9;
/** Clods a burst kicks grass or grit up from, and the bits in each. */
const burstClods = 9;
const burstBits = 2;
/** Clods of grit the hit throws out of the crater, and the grains in each. */
const thrownClods = 10;
const thrownGrains = 5;
/** The puffs that stand over the painted dust front on its way to the rim: the seconds after the hit
 *  each rises, its share of the reach, its puffs' places and the puffs in
 *  each. They thin toward the rim, where the front breaks up into grit. */
const dustWaves = [
    { at: 0, out: 0.26, places: 7, puffs: 4 },
    { at: 0.1, out: 0.55, places: 9, puffs: 2 },
    { at: 0.2, out: 0.78, places: 11, puffs: 2 },
    { at: 0.32, out: 0.94, places: 16, puffs: 0 },
];
const dustColours = ["#8c7354", "#75593c", "#a08a68"];
const earthColour = "#6b4628";
const turfColours = ["#6fa33c", "#8fbf4a", "#4f8232"];
const gritColour = "#b89a6a";
/** Metres above the ground the cracks lie, over the painted ground. */
const crackHeight = 0.06;
/** Seconds before its tell the gust that holds the whole circle down is
 *  laid, so its front stands at the rim. */
const pressedLeadSeconds = 60;
/** Seconds into the closing the cover starts to stand, so the cracks are
 *  seen to shut, and takes to stand. */
const pressedSeconds = 0.55 * closeSeconds;
const standSeconds = 0.9;
/** How low the cracked ground's cover lies. */
const crackFlatten = 0.95;
/** Where the rim's own gust holds its front, as a share of its way in: the
 *  front's soft edge, 0.15, and the crease's quarter metre pressed flat at a
 *  3.8 m reach, so the hit's edge shows through the cover from the first
 *  frame. */
const rimHoldShare = 0.22;

/** One tell's cracks and the texture its frames paint into. */
export interface Paint {
    mask: CrackMask;
    /** Walks the rest of its cracks, a crack a frame. */
    steps: Generator<CrackMask, CrackMask>;
    texture: DataTexture;
    area: { shape: HitAreaShape.Sphere; center: Position; radius: number };
}

/** A heavy landing's tell: the ground cracks from the enemy to the edge of
 *  its hit in bursts, cover pressed out as they run, and the hit leaves a
 *  crater, a dust front and a kick of the camera before it all closes. Mount
 *  it in the enemy's `Views`. */
export function CrackTell({
    tellSeconds,
    activeSeconds,
    readTell,
}: CrackTellProps) {
    const world = useWorld();
    const writer = useViewWriter();
    const entity = useEntity();
    const effects = useParticles();
    const meshRef = useRef<Mesh>(null);
    const paintRef = useRef<Paint | null>(null);
    const spanRef = useRef<TellSpan | null>(null);
    const opensRef = useRef<Float32Array | null>(null);
    const [span, setSpan] = useState<TellSpan | null>(null);
    //  The bursts begun, and ended, whose press the cover stands at.
    const [beat, setBeat] = useState(0);
    const beatRef = useRef(0);
    const hitRef = useRef(0);
    //  The waves of dust this slam has raised.
    const dustRef = useRef(0);
    useEffect(() => () => paintRef.current?.texture.dispose(), []);
    useFrame(() => {
        const nowSeconds = readGameSeconds(world);
        const tell = readTell();
        const at = entity.get(TransformTrait)?.position;
        const timing: TellTiming = {
            tellSeconds,
            activeSeconds,
            recoverySeconds:
                openAfterSeconds +
                pressedSeconds +
                standSeconds -
                activeSeconds,
        };
        const held = spanRef.current;
        const next = followTellSpan(held, at ? tell : null, {
            nowSeconds,
            ...timing,
        });
        const isNew = next && at && tell && next.count !== held?.count;
        if (isNew) {
            paintRef.current?.texture.dispose();
            paintRef.current = createCrackPaint(world, {
                reach: tell.reach,
                at,
                count: next.count,
            });
            beatRef.current = 0;
            dustRef.current = 0;
            setBeat(0);
        }
        if (next !== held) {
            spanRef.current = next;
            setSpan(next);
        }
        const mesh = meshRef.current;
        const paint = paintRef.current;
        if (mesh) mesh.visible = !!next;
        if (!next || !paint || !at) return;
        const seconds =
            (next.pausedAtSeconds ?? nowSeconds) - next.startSeconds;
        opensRef.current ??= readOpenSeconds(tellSeconds);
        //  A frame before the first burst draws the pressed ground alone,
        //  so the cracks are walked over the frames after the first.
        let isWalked = !isNew && paint.steps.next().done;
        while (!isWalked && seconds >= opensRef.current[0])
            isWalked = paint.steps.next().done;
        const image = paint.texture.image.data as Uint8Array; // a DataTexture's image holds the array it was made from
        paintCrackFrame(
            paint.mask,
            { seconds, tellSeconds, sinceHit: seconds - tellSeconds },
            opensRef.current,
            image,
        );
        paint.texture.needsUpdate = true;
        playBeats(paint, seconds, at);
    });
    /** Steps the bursts whose moment has come, and the hit. */
    function playBeats(paint: Paint, seconds: number, at: Position) {
        let reached = beatRef.current;
        while (reached < crackBursts.length * 2) {
            const burst = crackBursts[reached >> 1];
            const isEnd = reached % 2 === 1;
            if (seconds < (burst.at + (isEnd ? burstShare : 0)) * tellSeconds)
                break;
            if (!isEnd) {
                kickUp(paint, reached >> 1, at);
                //  Each burst a little higher, so the ear counts down too.
                playSound(crackSounds[(reached >> 1) % crackSounds.length], {
                    pitch: 0.6 + 0.06 * (reached >> 1),
                    volume: 0.5,
                });
            }
            reached++;
        }
        if (reached !== beatRef.current) {
            beatRef.current = reached;
            setBeat(reached);
        }
        for (
            let wave = dustWaves[dustRef.current];
            wave && seconds >= tellSeconds + wave.at;
            wave = dustWaves[dustRef.current]
        ) {
            raiseDust(paint, dustRef.current, at);
            dustRef.current++;
        }
        const { count } = spanRef.current ?? { count: 0 };
        if (seconds < tellSeconds || hitRef.current === count) return;
        hitRef.current = count;
        throwClods(at);
        if (!hitEffects.shake || isReduced()) return;
        cameraShakeSettings.recovery = hitFeel.shakeRecovery;
        shakeCamera(writer, { strength: slamShake, at, radius: shakeRadius });
    }
    /** Blades or grit off the clods a burst lifts, away from the post. */
    function kickUp({ mask }: Paint, burst: number, at: Position) {
        const from = burst === 0 ? 0 : crackBursts[burst - 1].to * 255;
        const to = crackBursts[burst].to * 255;
        const lifted = mask.clods.filter(
            ({ order }) => order > from && order <= to,
        );
        const stride = Math.max(1, Math.ceil(lifted.length / burstClods));
        for (let index = 0; index < lifted.length; index += stride)
            spawnBits(mask, lifted[index], at);
    }
    function spawnBits(mask: CrackMask, clod: CrackClod, at: Position) {
        const x = mask.left + (clod.column + 0.5) / tellTexelsPerMetre;
        const z = mask.top + (clod.row + 0.5) / tellTexelsPerMetre;
        const away = Math.hypot(x, z) || 1;
        effects.spawn(
            clod.isGrass ? particles.gustStreaks : particles.gustGrit,
            {
                at: { x: at.x + x, y: at.y + 0.1, z: at.z + z },
                count: burstBits,
                color: clod.isGrass
                    ? turfColours[clod.column % turfColours.length]
                    : gritColour,
                direction: { x: (0.5 * x) / away, y: 1, z: (0.5 * z) / away },
            },
        );
    }
    /** One wave of the dust front, low over the ground and rolling out. */
    function raiseDust({ area }: Paint, index: number, at: Position) {
        const wave = dustWaves[index];
        for (let place = 0; place < wave.places; place++) {
            //  Uneven, and turned from the wave before it, so it draws no ring.
            const angle =
                ((place + (index % 2) / 2 + 0.6 * Math.random()) /
                    wave.places) *
                Math.PI *
                2;
            const out = area.radius * (wave.out - 0.1 * Math.random());
            const x = Math.cos(angle);
            const z = Math.sin(angle);
            const point = {
                x: at.x + x * out,
                y: at.y + 0.12,
                z: at.z + z * out,
            };
            const color = dustColours[place % dustColours.length];
            if (wave.puffs > 0)
                effects.spawn(particles.dustPuff, {
                    at: point,
                    count: wave.puffs,
                    color,
                    scale: 3,
                });
            if (index > 0 && place % 2 === 0)
                effects.spawn(particles.gustGrit, {
                    at: point,
                    count: 3,
                    color,
                    direction: { x, y: 0.5, z },
                });
        }
    }
    /** Earth out of the crater, up and falling back. */
    function throwClods(at: Position) {
        for (let index = 0; index < thrownClods; index++) {
            const angle = (index / thrownClods) * Math.PI * 2;
            const x = Math.cos(angle);
            const z = Math.sin(angle);
            effects.spawn(particles.gustGrit, {
                at: { x: at.x + x * 0.6, y: at.y + 0.2, z: at.z + z * 0.6 },
                direction: { x: x * 0.5, y: 1, z: z * 0.5 },
                color: earthColour,
                count: thrownGrains,
            });
        }
    }
    const paint = paintRef.current;
    const side = paint ? paint.mask.size / tellTexelsPerMetre : 0;
    //  The rim's gust ends at the hit, its front at the hold as the tell
    //  starts.
    const rimGustSeconds = tellSeconds / (1 - rimHoldShare);
    return (
        <>
            {span && paint && (
                <CoverGust
                    area={paint.area}
                    direction={CoverGustDirection.Outward}
                    {...readPress(span, beat, tellSeconds)}
                    recoverySeconds={standSeconds}
                    lean={1}
                    flatten={crackFlatten}
                    strip
                />
            )}
            {span && paint && (
                //  Held where it stands as the tell starts, and let go as the
                //  last burst lands, so it stands again under the gust that
                //  holds the whole circle down.
                <CoverGust
                    area={paint.area}
                    direction={CoverGustDirection.Inward}
                    startSeconds={
                        span.startSeconds - rimHoldShare * rimGustSeconds
                    }
                    endSeconds={span.startSeconds + tellSeconds}
                    pausedAtSeconds={
                        beat < crackBursts.length * 2
                            ? span.startSeconds
                            : undefined
                    }
                    recoverySeconds={standSeconds}
                    lean={0}
                    flatten={crackFlatten}
                    strip
                />
            )}
            {paint && (
                <mesh
                    ref={meshRef}
                    position={[
                        paint.mask.left + side / 2,
                        crackHeight,
                        paint.mask.top + side / 2,
                    ]}
                    rotation={[-Math.PI / 2, 0, 0]}
                    //  Under the bits thrown up, which draw at 0.
                    renderOrder={-1}
                    visible={false}
                >
                    <planeGeometry args={[side, side]} />
                    <meshBasicMaterial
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

type Position = { x: number; y: number; z: number };

/** What `createCrackPaint` paints round. */
export interface CrackPaintOptions {
    reach: number;
    /** Where the enemy stands. */
    at: Position;
    /** The tell's count, which draws other cracks for each. */
    count: number;
}

/** One tell's cracks round `at`, its first step walked, and the texture
 *  its frames paint into. */
export function createCrackPaint(
    world: World,
    { reach, at, count }: CrackPaintOptions,
): Paint {
    //  Read now: `at` may be a frame's own record, and the cracks walk on
    //  over the frames after.
    const center = { x: at.x, y: at.y, z: at.z };
    const steps = paintCrackSteps({
        reach,
        source: center,
        seed: count,
        isGrass: (x, z) =>
            findGroundMaterial(world, { x: center.x + x, z: center.z + z }) ===
            SurfaceMaterial.Grass,
    });
    const mask = steps.next().value;
    const texture = new DataTexture(
        new Uint8Array(mask.data.length),
        mask.size,
        mask.size,
    );
    texture.magFilter = texture.minFilter = NearestFilter;
    //  Row 0 is the mask's north edge, the plane's far side once laid
    //  down.
    texture.repeat.y = -1;
    texture.offset.y = 1;
    return {
        mask,
        steps,
        texture,
        area: {
            shape: HitAreaShape.Sphere,
            center,
            radius: reach,
        },
    };
}

/** The gust whose front runs with burst `beat` and stands still between
 *  them: each burst is its own stretch of a steady crossing. */
function readPress(span: TellSpan, beat: number, tellSeconds: number) {
    const index = Math.max(0, (beat - 1) >> 1);
    const { at, to } = crackBursts[index];
    const from = index === 0 ? 0 : crackBursts[index - 1].to;
    const burstSeconds = burstShare * tellSeconds;
    const crossSeconds = burstSeconds / (to - from);
    const burstAt = span.startSeconds + at * tellSeconds;
    const startSeconds = burstAt - from * crossSeconds;
    if (beat < crackBursts.length * 2)
        return {
            startSeconds,
            endSeconds: startSeconds + crossSeconds,
            pausedAtSeconds:
                span.pausedAtSeconds ??
                (beat === 0
                    ? burstAt
                    : beat % 2 === 0
                      ? burstAt + burstSeconds
                      : undefined),
        };
    //  Every burst has run: down to the rim until the cracks close, as a
    //  front that set out long ago.
    return {
        startSeconds: span.startSeconds - pressedLeadSeconds,
        endSeconds: span.endSeconds + openAfterSeconds + pressedSeconds,
        pausedAtSeconds: undefined,
    };
}
