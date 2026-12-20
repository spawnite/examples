import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import {
    GroundTrait,
    requireHeightfieldSurface,
    useDevtools,
    useLookDaylight,
    useQueryFirst,
    useTrait,
    useWorld,
    WarmCopies,
} from "@spawnite/engine";
import { gameTime } from "@spawnite/engine/nodes";
import type { Entity } from "@spawnite/engine/core";
import { Color, DoubleSide, Mesh, PerspectiveCamera, Vector3 } from "three";
import {
    attribute,
    cameraPosition,
    min,
    mix,
    positionWorld,
    smoothstep,
    uniform,
    vec3,
} from "three/tsl";
import { MeshBasicNodeMaterial, type Node } from "three/webgpu";
import { readDepthPastLine } from "../gathering/bands";
import { readCycleSecond } from "../night/clock";
import { readDeepFogNightShare } from "./deepFog";
import { readSmokeFractal } from "../register/noise";
import {
    createBankGeometry,
    readBankColorAt,
    readBankEyeShare,
    readBankFarShare,
    readBankHomeShare,
    readBankSeen,
} from "./deepBank";
import { stepHomeFogs, type TrackedHome } from "./DeepFogView";

/** Metres from the camera over which a layer comes in, so a camera walking
 *  through one passes it with no step. */
const nearFade = { from: 3, to: 18 } as const;

/** Metres across one swirl of the bank's noise, along the ground and up. */
const swirl = { across: 40, up: 20 } as const;

/** How far the noise thins and thickens each layer, either way of its own
 *  opacity, so the bank reads as drifting smoke rather than a sheet. */
const swirlRange = { thin: 0.45, thick: 1.55 } as const;

/** Metres a second the swirls drift. */
const drift = [0.4, 0.15, 0.25] as const;

/** The bank's material: its colour and share as uniforms a frame writes,
 *  each layer's opacity thinned at its top, near the camera and by a slow
 *  noise. Unlit and unfogged: the scene's fog reads the light mask at the
 *  layer and would draw the mask's patches on it, as the border's smoke
 *  found. */
function createBankMaterial() {
    const tone = uniform(new Color());
    const share = uniform(0);
    const bank = attribute("bank", "vec2") as unknown as Node<"vec2">;
    const top = smoothstep(0.35, 1, bank.y).oneMinus();
    const near = smoothstep(
        nearFade.from,
        nearFade.to,
        positionWorld.distance(cameraPosition),
    );
    const swirls = readSmokeFractal(
        positionWorld.div(vec3(swirl.across, swirl.up, swirl.across)).add(
            vec3(...drift)
                .mul(gameTime)
                .div(swirl.across),
        ),
    );
    const thickness = mix(swirlRange.thin, swirlRange.thick, swirls);
    const material = new MeshBasicNodeMaterial({
        name: "deep-bank",
        transparent: true,
        depthWrite: false,
        side: DoubleSide,
        //  Every layer blends the same colour, so face order changes
        //  nothing: one draw of both sides, where a transparent double-sided
        //  material draws each side apart.
        forceSinglePass: true,
        fog: false,
    });
    material.colorNode = tone;
    material.opacityNode = min(
        bank.x.mul(thickness).mul(top).mul(near).mul(share),
        1,
    );
    return { material, tone, share };
}

/** The bank of the burn's smoke along the Deep's line, as a camera in the
 *  valley sees it, gone as the camera enters the Deep's own air or a
 *  running home's arena. */
export function DeepBankDraw() {
    const world = useWorld();
    const daylight = useLookDaylight();
    const surface = useTrait(useQueryFirst(GroundTrait), GroundTrait)?.surface;
    const heightfield = surface && requireHeightfieldSurface(surface);
    const { material, tone, share } = useMemo(() => createBankMaterial(), []);
    const mesh = useMemo(() => {
        if (!heightfield) return null;
        const made = new Mesh(
            createBankGeometry((x, z) => heightfield.readHeightAt({ x, z })),
            material,
        );
        made.name = "deep-bank-layers";
        made.visible = false;
        return made;
    }, [heightfield, material]);
    useEffect(() => () => mesh?.geometry.dispose(), [mesh]);
    useEffect(() => () => material.dispose(), [material]);
    const scene = useThree((state) => state.scene);
    const seenRecord = useMemo(() => readBankSeen(scene), [scene]);
    useEffect(
        () => () => {
            seenRecord.share = 0;
        },
        [seenRecord],
    );
    const homes = useMemo(() => new Map<Entity, TrackedHome>(), []);
    const frameIndexRef = useRef(0);
    const isFreshRef = useRef(true);
    const eye = useMemo(() => new Vector3(), []);
    useFrame(({ camera }, deltaSeconds) => {
        if (!mesh) {
            seenRecord.share = 0;
            return;
        }
        const { freeCamera, mapCamera } = useDevtools.getState();
        if (!(camera instanceof PerspectiveCamera) || freeCamera || mapCamera) {
            mesh.visible = false;
            seenRecord.share = 0;
            homes.clear();
            isFreshRef.current = true;
            return;
        }
        camera.getWorldPosition(eye);
        stepHomeFogs(
            world,
            homes,
            ++frameIndexRef.current,
            isFreshRef.current ? undefined : deltaSeconds,
        );
        isFreshRef.current = false;
        const depthPastLine = readDepthPastLine(eye.x, eye.z);
        const seen =
            readBankEyeShare(depthPastLine) *
            readBankHomeShare(eye, homes.values());
        mesh.visible = seen > 0;
        share.value = seen;
        const nightShare = readDeepFogNightShare(
            readCycleSecond(daylight.hour),
        );
        const farShare = readBankFarShare(depthPastLine);
        readBankColorAt(nightShare, farShare, tone.value);
        seenRecord.share = seen;
        seenRecord.nightShare = nightShare;
        seenRecord.farShare = farShare;
    });
    if (!mesh) return null;
    return (
        <>
            {/* The frame shows and hides the layers, so a profile hides the
                group by its name to weigh the bank. */}
            <group name="deep-bank">
                <primitive object={mesh} />
            </group>
            <WarmCopies>
                <mesh geometry={mesh.geometry} material={material} />
            </WarmCopies>
        </>
    );
}
