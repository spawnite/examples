import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState } from "react";
import {
    AdditiveBlending,
    BufferAttribute,
    BufferGeometry,
    CircleGeometry,
    Color,
    DoubleSide,
    MeshBasicMaterial,
    SphereGeometry,
    Vector3,
    type Group,
    type Mesh,
} from "three";
import { Emitter, useParticles, useQuery, useTrait } from "@spawnite/engine";
import { type Entity } from "@spawnite/engine/core";
import {
    brandAsh,
    brandCore,
    brandEmbers,
    brandFlash,
    brandHalo,
    brandSmoke,
    brandWake,
} from "../effects/effectFiles";
import { PineBossBrandTrait, readThrowSeconds, wardenBrand } from "./brand";

//  The Warden's brand at the walls as every page draws it, on the clock
//  its throw clip plays by: from the throw's start to its landing, one
//  plain shape on the marked stretch, a glow on its planks inside a
//  bright border, so a defender on it sees underfoot where it ends, and a
//  low wall of light at its edges for one across the yard to see over the
//  walk; from the release, the thrower's brand flown from the Warden's
//  hand to the stretch's middle in an arc, round a burning core that
//  reads against the night; at the landing, the mark gone, a flash of the
//  brand's fire where it bursts. Provisional UI, in the slam tell's red.

/** The slam tell's red (`PineBossTell.tsx`). */
const markColor = new Color("#e2483d");
/** The landing's flash, the brand's fire. */
const fireColor = new Color("#ffb877");
/** The burning core's colour, deeper than the flash so it reads as fire,
 *  not a pale ball, against the night. */
const coreColor = new Color("#ff7a2a");
/** Metres the mark's walls rise over the planks, past the parapet. */
const markHeight = 1.4;
/** Metres of the bright border round the mark's floor. */
const borderMetres = 0.35;
/** Metres from the mark within which its walls fade out, and beyond
 *  which they show whole: a camera on or beside the stretch would see
 *  them as a red wash over its whole view, with no edge to step past. */
const wallFade = { from: 5, to: 10 } as const;
/** Metres the mark stands over the planks, so they never hide it. */
const lift = 0.05;
/** The mark's brightness at the throw's start and at the landing. */
const markOpacity = { from: 0.45, to: 1 } as const;
/** Seconds the landing's flash fades over, and metres across it. */
const flash = { seconds: 0.4, radius: 0.8 } as const;
/** Metres the brand's arc rises over the line from hand to stretch. */
const arcMetres = 3;
/** The brand at the Warden's size: the thrower's, larger. */
const brandScale = 1.6;
/** Metres across the brand's burning core. */
const coreRadius = 0.28;
/** Seconds the page's clock of a throw runs past the room's last tick:
 *  one tick at the room's 20 a second. */
const tickSlack = 0.05;

/** What the page draws of a throw now. */
enum Shown {
    None,
    Mark,
    Flight,
    Landed,
}

/** Every Warden's throw. */
export function WardenBrand() {
    const throwers = useQuery(PineBossBrandTrait);
    return (
        <>
            {throwers.map((warden) => (
                <Throw key={warden} warden={warden} />
            ))}
        </>
    );
}

/** The corners of a `length` by `depth` rectangle inset by `inset`. */
const readCorners = (length: number, depth: number, inset: number) => {
    const x = Math.max(length / 2 - inset, 0);
    const z = Math.max(depth / 2 - inset, 0);
    return [
        [-x, -z],
        [x, -z],
        [x, z],
        [-x, z],
    ] as const;
};

/** Writes `positions` and their grey `glow` into a geometry. */
function toGeometry(positions: number[], glows: number[]) {
    const geometry = new BufferGeometry();
    geometry.setAttribute(
        "position",
        new BufferAttribute(new Float32Array(positions), 3),
    );
    const colors = glows.flatMap((glow) => [glow, glow, glow]);
    geometry.setAttribute(
        "color",
        new BufferAttribute(new Float32Array(colors), 3),
    );
    return geometry;
}

/** The mark's floor, `length` by `depth`, facing up: dim inside a bright
 *  border. */
function buildFloor(length: number, depth: number) {
    const outer = readCorners(length, depth, 0);
    const inner = readCorners(length, depth, borderMetres);
    const positions: number[] = [];
    const glows: number[] = [];
    const push = ([x, z]: readonly [number, number], glow: number) => {
        positions.push(x, 0, z);
        glows.push(glow);
    };
    for (const index of [0, 2, 1, 0, 3, 2]) push(inner[index], 0.75);
    for (let side = 0; side < 4; side++) {
        const next = (side + 1) % 4;
        push(outer[side], 1);
        push(inner[next], 1);
        push(outer[next], 1);
        push(outer[side], 1);
        push(inner[side], 1);
        push(inner[next], 1);
    }
    return toGeometry(positions, glows);
}

/** The mark's four walls round `length` by `depth`, `height` high, bright
 *  at their foot and black at the top, which the additive mark draws as a
 *  glow fading upward. */
function buildWalls(length: number, depth: number, height: number) {
    const corners = readCorners(length, depth, 0);
    const positions: number[] = [];
    const glows: number[] = [];
    const push = (x: number, y: number, z: number, glow: number) => {
        positions.push(x, y, z);
        glows.push(glow);
    };
    for (let side = 0; side < 4; side++) {
        const [ax, az] = corners[side];
        const [bx, bz] = corners[(side + 1) % 4];
        push(ax, 0, az, 1);
        push(bx, 0, bz, 1);
        push(bx, height, bz, 0);
        push(ax, 0, az, 1);
        push(bx, height, bz, 0);
        push(ax, height, az, 0);
    }
    return toGeometry(positions, glows);
}

/** An additive red material for the mark, its brightness set each frame. */
export const createBrandMarkMaterial = () =>
    new MeshBasicMaterial({
        color: markColor,
        vertexColors: true,
        transparent: true,
        blending: AdditiveBlending,
        depthWrite: false,
        side: DoubleSide,
        toneMapped: false,
        //  Fog would light the mark's black edges and draw its outline.
        fog: false,
    });

/** The additive flash where the brand lands, its opacity set each frame. */
export const createBrandFlashMaterial = () =>
    new MeshBasicMaterial({
        color: fireColor,
        transparent: true,
        blending: AdditiveBlending,
        depthWrite: false,
        side: DoubleSide,
        toneMapped: false,
        fog: false,
    });

const toMark = new Vector3();
const up = new Vector3(0, 1, 0);

/** One Warden's throw: its mark until the landing, its brand in flight,
 *  and the flash where it lands, all on the clock its clip plays by. What
 *  shows is set each frame from one sample of that clock, and React only
 *  mounts and releases the parts. */
function Throw({ warden }: { warden: Entity }) {
    const brand = useTrait(warden, PineBossBrandTrait);
    const { spawn } = useParticles();
    const [shown, setShown] = useState(Shown.None);
    const markRef = useRef<Group>(null);
    const wallsRef = useRef<Mesh>(null);
    const flownRef = useRef<Group>(null);
    const flashRef = useRef<Mesh>(null);
    const landedRef = useRef(-1);
    //  The room's moment in the throw steps by its ticks: the frames
    //  between run on from the last, never past the next tick.
    const clockRef = useRef({ at: -1, since: 0 });
    const length = brand?.length ?? 0;
    const depth = brand?.depth ?? 0;
    const floor = useMemo(() => buildFloor(length, depth), [length, depth]);
    const walls = useMemo(
        () => buildWalls(length, depth, markHeight),
        [length, depth],
    );
    const floorMaterial = useMemo(() => createBrandMarkMaterial(), []);
    const wallMaterial = useMemo(() => createBrandMarkMaterial(), []);
    const core = useMemo(() => new SphereGeometry(coreRadius, 12, 8), []);
    const coreMaterial = useMemo(
        () => new MeshBasicMaterial({ color: coreColor, toneMapped: false }),
        [],
    );
    const flashDisc = useMemo(() => new CircleGeometry(flash.radius, 24), []);
    const flashMaterial = useMemo(() => createBrandFlashMaterial(), []);
    useEffect(() => () => floor.dispose(), [floor]);
    useEffect(() => () => walls.dispose(), [walls]);
    useEffect(
        () => () => {
            floorMaterial.dispose();
            wallMaterial.dispose();
            core.dispose();
            coreMaterial.dispose();
            flashDisc.dispose();
            flashMaterial.dispose();
        },
        [
            floorMaterial,
            wallMaterial,
            core,
            coreMaterial,
            flashDisc,
            flashMaterial,
        ],
    );
    useFrame(({ camera }, delta) => {
        const ticked = readThrowSeconds(warden);
        const lands = brand ? brand.landsAtSeconds - brand.atSeconds : 0;
        //  The release and the landing fall on the room's ticks, as the
        //  Warden's pose and the hit do: only the motion within a phase
        //  runs on between them.
        const next =
            !brand || ticked === null || ticked >= lands + flash.seconds
                ? Shown.None
                : ticked >= lands
                  ? Shown.Landed
                  : ticked < wardenBrand.releaseSeconds
                    ? Shown.Mark
                    : Shown.Flight;
        if (next !== shown) setShown(next);
        const mark = markRef.current;
        const flown = flownRef.current;
        const flashed = flashRef.current;
        if (mark) mark.visible = next === Shown.Mark || next === Shown.Flight;
        if (flown) flown.visible = next === Shown.Flight;
        if (flashed) flashed.visible = next === Shown.Landed;
        //  The burst plays once a throw, from its landing tick, whatever
        //  frame first sees it, the flash's last included.
        if (
            brand &&
            ticked !== null &&
            ticked >= lands &&
            ticked < lands + 1 &&
            landedRef.current !== brand.atSeconds
        ) {
            landedRef.current = brand.atSeconds;
            const at = { x: brand.x, y: brand.y + lift, z: brand.z };
            for (const effect of [brandFlash, brandEmbers, brandAsh])
                spawn(effect, { at });
        }
        if (!brand || ticked === null || next === Shown.None) return;
        const kept = clockRef.current;
        const since =
            kept.at === brand.atSeconds
                ? Math.min(
                      Math.max(ticked, kept.since + delta),
                      ticked + tickSlack,
                  )
                : ticked;
        kept.at = brand.atSeconds;
        kept.since = since;
        if (next === Shown.Landed) {
            flashMaterial.opacity =
                1 - Math.min(Math.max(since - lands, 0) / flash.seconds, 1);
            return;
        }
        //  The camera's distance from the mark, along the walk and across
        //  it, in the mark's own frame.
        toMark.set(camera.position.x - brand.x, 0, camera.position.z - brand.z);
        toMark.applyAxisAngle(up, -brand.yaw);
        const away = Math.hypot(
            Math.max(Math.abs(toMark.x) - length / 2, 0),
            Math.max(Math.abs(toMark.z) - depth / 2, 0),
        );
        const wallShare = Math.min(
            Math.max((away - wallFade.from) / (wallFade.to - wallFade.from), 0),
            1,
        );
        const opacity =
            markOpacity.from +
            (markOpacity.to - markOpacity.from) * Math.min(since / lands, 1);
        floorMaterial.opacity = opacity;
        wallMaterial.opacity = opacity * wallShare;
        if (wallsRef.current) wallsRef.current.visible = wallShare > 0;
        if (next !== Shown.Flight || !flown) return;
        const flight = Math.min(
            (since - wardenBrand.releaseSeconds) /
                (lands - wardenBrand.releaseSeconds),
            1,
        );
        flown.position.set(
            brand.fromX + (brand.x - brand.fromX) * flight,
            brand.fromY +
                (brand.y - brand.fromY) * flight +
                4 * arcMetres * flight * (1 - flight),
            brand.fromZ + (brand.z - brand.fromZ) * flight,
        );
    });
    if (!brand || shown === Shown.None) return null;
    return (
        <>
            {shown !== Shown.Landed && (
                <group
                    ref={markRef}
                    position={[brand.x, brand.y + lift, brand.z]}
                    rotation={[0, brand.yaw, 0]}
                >
                    <mesh
                        geometry={floor}
                        material={floorMaterial}
                        frustumCulled={false}
                    />
                    <mesh
                        ref={wallsRef}
                        geometry={walls}
                        material={wallMaterial}
                        frustumCulled={false}
                    />
                </group>
            )}
            {/* The core and the flash mount with the mark, hidden, so the
                frame that reaches the release or the landing shows them; the
                emitters mount with the flight alone, as they emit once
                mounted. */}
            <group
                ref={flownRef}
                visible={false}
                position={[brand.fromX, brand.fromY, brand.fromZ]}
            >
                <mesh geometry={core} material={coreMaterial} />
                {shown === Shown.Flight &&
                    [brandSmoke, brandCore, brandHalo, brandWake].map(
                        (effect) => (
                            <Emitter
                                key={effect.object.uuid}
                                effect={effect}
                                scale={brandScale}
                            />
                        ),
                    )}
            </group>
            <mesh
                ref={flashRef}
                visible={false}
                geometry={flashDisc}
                material={flashMaterial}
                position={[brand.x, brand.y + lift * 2, brand.z]}
                rotation={[-Math.PI / 2, 0, 0]}
            />
        </>
    );
}
