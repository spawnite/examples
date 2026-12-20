import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import {
    useLookDistanceFog,
    useWorld,
    Views,
    WarmCopies,
    type LiveDistanceFog,
} from "@spawnite/engine";
import {
    BackSide,
    Color,
    MathUtils,
    Mesh,
    MeshBasicMaterial,
    SphereGeometry,
} from "three";
import { gameValley, readStopRadius } from "../lantern/valley";
import type { HeldStep } from "./darkSteps";
import { emberReach } from "./emberLine";
import { readLightNightShare, readNightClock } from "../night/clock";

//  The edge's smoke over the sky. The look volumes close the air over the
//  ground, and the painted sky past it takes no fog, so a player at the
//  edge would see the painted range over the dark. A shell of the smoke
//  round the camera stands past where the air hides the ground, so it
//  shows only where the sky or the far stand would.
//  ponytail: a shell round the eye, because a look volume reaches no
//  painted sky. Applying volume haze to the sky would replace this shell.

/** The smoke's colour by day and at night: as it closes over the sky, the
 *  air's own the border's dark lies over, and once the dark is whole. */
export interface SmokeColors {
    day: { air: Color; dark: Color };
    night: { air: Color; dark: Color };
}

/** Metres round the camera the shell stands, where the border's air has
 *  hidden most of the ground. */
export const shellReach = 80;

/** Metres the smoke takes to close over the sky. */
export const smokeDepth = 36;

/** Metres from the Pine where the smoke has closed over the sky: where the
 *  embers of the stop start to draw, so no painted range stands behind
 *  them, and before the dark's first step. */
export const readSmokeWhole = (stop: number) => stop - emberReach;

/** How far the smoke has closed over the sky, 0 to 1, for an eye `out`
 *  metres from the Pine. */
export function readSmokeShare(stop: number | undefined, out: number) {
    if (stop === undefined) return 0;
    const whole = readSmokeWhole(stop);
    return MathUtils.smoothstep(out, whole - smokeDepth, whole);
}

/** Metres round an eye `out` metres from the Pine that the shell stands:
 *  never past the circle's `edge`, where the ground ends. */
export const readShellRadius = (edge: number, out: number) =>
    MathUtils.clamp(edge - out, 1, shellReach);

const nightColor = new Color();
const smoke = new Color();

/** The smoke's colour at `dark` share of the border's dark and `night`
 *  share of the night, written to `target`. */
function readSmokeColor(
    colors: SmokeColors,
    dark: number,
    night: number,
    target: Color,
): Color {
    return target
        .copy(colors.day.air)
        .lerp(colors.day.dark, dark)
        .lerp(
            nightColor.copy(colors.night.air).lerp(colors.night.dark, dark),
            night,
        );
}

/** The shell's colour: the smoke's under the share of the closing fog that
 *  already covers the sky, so a shell over a closed sky draws the sky's own
 *  colour, and turns to the smoke's as the closing fog gives way to the
 *  border's dark. */
export function readVeilColor(
    smoke: Color,
    fog: Pick<LiveDistanceFog, "color" | "opacity">,
    target: Color,
): Color {
    return target.copy(smoke).lerp(fog.color, fog.opacity);
}

/** What the shell takes: the step the dark's volumes hold, and its
 *  colours. */
interface BorderSmokeProps {
    held: HeldStep;
    colors: SmokeColors;
}

/** The smoke's shell round the camera. */
export function BorderSmoke(props: BorderSmokeProps) {
    return (
        <Views>
            <SmokeShell {...props} />
        </Views>
    );
}

/** A shell of smoke: a veil as the smoke closes, drawn before every other
 *  transparent draw, so a lamp's glass, an ember and a smoke puff near the
 *  player draw over it; or a wall once it has closed, which hides what is
 *  transparent past it too. Its own colour whole: the fog would read the
 *  light mask at the shell and draw the mask's patches on it as edges. */
function createShell(geometry: SphereGeometry, isVeil: boolean) {
    const made = new Mesh(
        geometry,
        new MeshBasicMaterial({
            name: isVeil ? "border-smoke-veil" : "border-smoke",
            transparent: isVeil,
            depthWrite: !isVeil,
            side: BackSide,
            fog: false,
        }),
    );
    made.name = made.material.name;
    made.frustumCulled = false;
    if (isVeil) made.renderOrder = -1000;
    made.visible = false;
    return made;
}

function SmokeShell({ held, colors }: BorderSmokeProps) {
    const world = useWorld();
    const fog = useLookDistanceFog();
    const camera = useThree((state) => state.camera);
    const { veil, wall } = useMemo(() => {
        const geometry = new SphereGeometry(1, 48, 24);
        return {
            veil: createShell(geometry, true),
            wall: createShell(geometry, false),
        };
    }, []);
    useEffect(
        () => () => {
            veil.geometry.dispose();
            veil.material.dispose();
            wall.material.dispose();
        },
        [veil, wall],
    );
    useFrame(() => {
        const { pine, radius } = gameValley;
        const { x, z } = camera.position;
        const out = Math.hypot(x - pine.x, z - pine.z);
        const share = readSmokeShare(readStopRadius(gameValley), out);
        veil.visible = share > 0 && share < 1;
        wall.visible = share === 1;
        if (share === 0 || radius === undefined) return;
        const clock = readNightClock(world);
        const night = clock ? readLightNightShare(clock) : 0;
        const dark = held.readShare(camera.position);
        readSmokeColor(colors, dark, night, smoke);
        readVeilColor(smoke, fog, veil.material.color);
        wall.material.color.copy(veil.material.color);
        veil.material.opacity = share;
        for (const shell of [veil, wall]) {
            shell.position.copy(camera.position);
            shell.scale.setScalar(readShellRadius(radius, out));
        }
    });
    return (
        <>
            <primitive object={veil} />
            <primitive object={wall} />
            <WarmCopies>
                <mesh geometry={veil.geometry} material={veil.material} />
                <mesh geometry={wall.geometry} material={wall.material} />
            </WarmCopies>
        </>
    );
}
