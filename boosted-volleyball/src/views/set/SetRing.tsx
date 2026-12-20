import {
    readDrawnPose,
    readFlight,
    readGameSeconds,
    useWorld,
    type DrawnPose,
} from "@spawnite/engine";
import {
    measureLength,
    readControlled,
    readLocalPlayer,
    TransformTrait,
    type World,
} from "@spawnite/engine/core";
import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import {
    BufferAttribute,
    BufferGeometry,
    Color,
    Mesh,
    MeshBasicMaterial,
    Quaternion,
    Vector3,
} from "three";
import { BallTrait, findBall } from "../../ball/ball";
import {
    measureDomeShare,
    placeSetBase,
    readSetDome,
} from "../../ball/setDome";
import {
    isClearOfNet,
    readSetPress,
    readSetterSide,
    SetRefusal,
    SetTier,
} from "../../ball/set";
import { readSideSign } from "../../rules/sides";
import { CarTrait } from "../../car/car";
import type { Tuning } from "../../tuning/defaults";
import { readAppliedTuning } from "../../tuning/tuning";
import {
    readPressPulseFor,
    setPress,
    tickSetPress,
    setTierColors,
    useStandingSetBands,
    type SetPresses,
} from "./setCues";

//  The set's reach around the player's own car: two soft bands on the sand
//  under the two dome bases. They show only under
//  the devtools' switch: standing, while a press would set or a slow ball
//  is near and only its reach stands in the way, and through a set press's
//  pulse. A player's press draws the press look instead. The band of the
//  tier a press would make now brightens: the room's own press rule, read
//  on the page.

//  On the night's sand, as the still of the first build showed: thinner or
//  fainter, the bands vanish at a chase camera's grazing view.
const dimOpacity = 0.45;
const brightOpacity = 1;
const base = new Vector3();
/** The rings' height over the sand, as the ball's marks lie. */
const ringLift = 0.02;

//  Scratch, written in place.
const drawn: DrawnPose = {
    position: new Vector3(),
    rotation: new Quaternion(),
};

/** Where the outlines would lie now, around the player's own car, or
 *  null with no car or no ball: the car, the reach's numbers and the
 *  car's attitude. */
function readRingFrame(world: World) {
    const player = readLocalPlayer(world);
    const [car] = player ? readControlled(world, player, CarTrait) : [];
    const ball = findBall(world);
    const state = car?.get(CarTrait);
    const pose = car?.get(TransformTrait);
    if (!car || !ball || !state || !pose) return null;
    const tuning = readAppliedTuning(world);
    const radius = ball.get(BallTrait)?.radius ?? tuning.ballRadius;
    return {
        car,
        ball,
        position: pose.position,
        attitude: state.rotation,
        tuning,
        radius,
    };
}

type RingFrame = NonNullable<ReturnType<typeof readRingFrame>>;

/** Whether the outlines show around `frame`: the tier a press would make
 *  now, null where only the reach stands in the way, and undefined where
 *  they hide. */
export function readRingTier(world: World, frame: RingFrame) {
    const { car, ball, tuning, radius } = frame;
    const now = readGameSeconds(world);
    const press = readSetPress(world, car, ball, { toSeconds: now, tuning });
    if ("tier" in press) return press.tier;
    //  Dim only where the reach alone stands in the way: a slow ball on
    //  the car's own half, clear of the net.
    if (press.refusal !== SetRefusal.OutOfReach) return undefined;
    const flown = readFlight(world, ball, { atSeconds: now });
    if (!flown) return undefined;
    if (!flown.isHeld && flown.velocity.length() > tuning.setFastestBall)
        return undefined;
    const sideSign = readSideSign(readSetterSide(car));
    const { netThickness } = readAppliedTuning(world);
    if (!isClearOfNet(flown.position.x, sideSign, radius, netThickness))
        return undefined;
    placeSetBase(frame.position, frame.attitude, base);
    const offset = base.sub(flown.position);
    return readOutOfReachTier(
        measureLength(offset.x, offset.z),
        -offset.y,
        tuning,
        radius,
    );
}

/** Show the dim guides for a slow ball just outside the dome. Never
 *  suggest a press from below the roof or through the car. */
export function readOutOfReachTier(
    across: number,
    above: number,
    tuning: Readonly<Tuning>,
    radius: number,
) {
    const dome = readSetDome(tuning.setReach, tuning, radius);
    if (measureDomeShare(across, above, dome) <= 1) return undefined;
    const near = {
        radius: dome.radius + tuning.setRingNear,
        height: dome.height + tuning.setRingNear,
    };
    return measureDomeShare(across, above, near) <= 1 ? null : undefined;
}

/** The band each outline lays on the sand, metres across: soft at both
 *  edges, so it reads as a mark on the sand, not a wire. */
const bandWidth = 0.4;
/** Rows of points across a band: its two soft edges and its middle. */
const bandRows = 3;
/** Points along an outline. */
const outlineSteps = 64;
const bandPoints = outlineSteps * bandRows;

/** The radius of a dome at its base, projected onto the sand. */
export interface RingOutline {
    reach: number;
    /** Red, green, blue and opacity. */
    color: readonly [number, number, number, number];
}

/** Writes the soft bands around the common axis of the two domes. */
export function writeRingBands(
    positions: BufferAttribute,
    colors: BufferAttribute,
    outlines: readonly RingOutline[],
) {
    let index = 0;
    for (const { reach, color } of outlines)
        for (let point = 0; point < outlineSteps; point++) {
            const angle = (point / outlineSteps) * 2 * Math.PI;
            const cos = Math.cos(angle);
            const sin = Math.sin(angle);
            for (let row = 0; row < bandRows; row++) {
                const out = reach + (row - 1) * (bandWidth / 2);
                positions.setXYZ(index, out * cos, 0, out * sin);
                colors.setXYZW(
                    index,
                    color[0],
                    color[1],
                    color[2],
                    row === 1 ? color[3] : 0,
                );
                index++;
            }
        }
    positions.needsUpdate = true;
    colors.needsUpdate = true;
}

/** Each band's triangles, closed round its outline. */
function createBandIndex(bands: number) {
    const indices: number[] = [];
    for (let band = 0; band < bands; band++)
        for (let step = 0; step < outlineSteps; step++) {
            const at = band * bandPoints + step * bandRows;
            const next =
                band * bandPoints + ((step + 1) % outlineSteps) * bandRows;
            for (let row = 0; row < bandRows - 1; row++)
                indices.push(
                    at + row,
                    next + row,
                    at + row + 1,
                    at + row + 1,
                    next + row,
                    next + row + 1,
                );
        }
    return new BufferAttribute(new Uint16Array(indices), 1);
}

let ringMaterial: MeshBasicMaterial | null = null;

/** The rings' material, one for the page, so the loading screen's copy
 *  builds the shader the rings draw with. */
function readRingMaterial() {
    return (ringMaterial ??= new MeshBasicMaterial({
        vertexColors: true,
        transparent: true,
        depthWrite: false,
        //  Over the sand it lies on.
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
    }));
}

/** The mesh of the clean and the loose reach's bands. */
export function createSetRingMesh() {
    const geometry = new BufferGeometry();
    geometry.setAttribute(
        "position",
        new BufferAttribute(new Float32Array(2 * bandPoints * 3), 3),
    );
    geometry.setAttribute(
        "color",
        new BufferAttribute(new Float32Array(2 * bandPoints * 4), 4),
    );
    geometry.setIndex(createBandIndex(2));
    const mesh = new Mesh(geometry, readRingMaterial());
    //  A named object, as a tool finds it: spawnite play see "set rings".
    mesh.name = "set rings";
    //  Its points move each frame while its bounds stay where they were
    //  first measured, so culling would hide it.
    mesh.frustumCulled = false;
    mesh.renderOrder = 1;
    return mesh;
}

const tierColors = {
    [SetTier.Clean]: new Color(setTierColors[SetTier.Clean]),
    [SetTier.Loose]: new Color(setTierColors[SetTier.Loose]),
};

/** The clean and the full reach's outlines, `reaches` metres out: the
 *  band of the tier a press would make now, `tier`, bright and the other
 *  dim, and through a press's pulse, `press`, the pressed tier's band
 *  bright and drawn in toward the ball's shadow by the pulse's share of
 *  `setPress.pullIn`. */
export function readRingOutlines(
    reaches: { clean: number; full: number },
    tier: SetTier | null,
    press: { tier: SetTier; pulse: number } | null,
): RingOutline[] {
    const outline = (each: SetTier, reach: number): RingOutline => {
        const isPressed = !!press && press.pulse > 0 && press.tier === each;
        const { r, g, b } = tierColors[each];
        return {
            reach: isPressed ? reach - setPress.pullIn * press.pulse : reach,
            color: [
                r,
                g,
                b,
                isPressed || tier === each ? brightOpacity : dimOpacity,
            ],
        };
    };
    return [
        outline(SetTier.Clean, reaches.clean),
        outline(SetTier.Loose, reaches.full),
    ];
}

/** Whether the bands draw this frame: only under the devtools' standing
 *  bands switch, through a press's pulse or where a set stands in reach.
 *  A player's press draws the press look's one edge alone, so one press
 *  teaches one distance. `tier` is `readRingTier`'s: null where only the
 *  reach stands in the way, and undefined where nothing is in reach. */
export function isRingDrawn(
    tier: SetTier | null | undefined,
    press: { tier: SetTier; pulse: number } | null,
    isStandingShown: boolean,
) {
    return isStandingShown && (!!press || tier !== undefined);
}

/** The set's two reaches on the sand around the player's own car, one
 *  mesh, with a press's pulse from `presses` where that car sets. The pulse draws from
 *  the press whether the outlines showed before it or not, so a set the
 *  press spends, or one the room confirms late, still pulses. */
export function SetRing({ presses }: { presses: SetPresses }) {
    const world = useWorld();
    const mesh = useMemo(() => createSetRingMesh(), []);
    //  `primitive` leaves the mesh to its owner, this view; the material
    //  is the page's.
    useEffect(() => () => mesh.geometry.dispose(), [mesh]);
    useFrame((_, delta) => {
        const frame = readRingFrame(world);
        const press = readPressPulseFor(
            presses.cue,
            frame?.car ?? null,
            tickSetPress(presses, delta),
        );
        const tier = frame ? readRingTier(world, frame) : undefined;
        if (
            !frame ||
            !isRingDrawn(tier, press, useStandingSetBands.getState().isShown) ||
            !readDrawnPose(world, frame.car, drawn)
        ) {
            mesh.visible = false;
            return;
        }
        mesh.visible = true;
        placeSetBase(drawn.position, frame.attitude, mesh.position);
        mesh.position.y = ringLift;
        const { tuning, radius } = frame;
        const { geometry } = mesh;
        writeRingBands(
            geometry.getAttribute("position") as BufferAttribute,
            geometry.getAttribute("color") as BufferAttribute,
            readRingOutlines(
                {
                    clean: readSetDome(tuning.setCleanReach, tuning, radius)
                        .radius,
                    full: readSetDome(tuning.setReach, tuning, radius).radius,
                },
                tier ?? null,
                press,
            ),
        );
    });
    return <primitive object={mesh} visible={false} />;
}
