import {
    type LookDistanceFog,
    useDevtools,
    useLookDaylight,
    useLookDistanceFog,
    useWorld,
} from "@spawnite/engine";
import {
    createQuery,
    readEach,
    TransformTrait,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import { useFrame } from "@react-three/fiber";
import { useLayoutEffect, useMemo, useRef } from "react";
import { MathUtils, PerspectiveCamera, Vector3 } from "three";
import { readSmokeWhole } from "../border/BorderSmoke";
import { holdPlayCameraReach } from "../camera/playCameraReach";
import { Band, readDepthPastLine } from "../gathering/bands";
import {
    LanternTrait,
    readLightRadius,
    readLanternLevel,
} from "../lantern/lantern";
import { lineRadius } from "../lantern/land";
import { gameValley, readStopRadius } from "../lantern/valley";
import { readCycleSecond } from "../night/clock";
import { isRunning, SiegeTrait } from "../night/siege";
import { arenaPastRim } from "../night/table";
import { bandAirs, readDeepFogFrame } from "./DeepAir";
import {
    deepDayViewDepth,
    deepReachWidth,
    readHomeHold,
    stepHomePresence,
    woodsBackdropWidth,
    type HomeFog,
} from "./deepFog";

const homeNights = createQuery(SiegeTrait);

const borderStop = readStopRadius(gameValley);
const smokeWhole =
    borderStop === undefined ? undefined : readSmokeWhole(borderStop);
const borderHandoverWidth = 4;

/** Keeps the fog layer drawn while its opacity changes during the draw. */
export const deepDistanceFog: LookDistanceFog = {
    start: 3,
    end: deepDayViewDepth,
    color: bandAirs[Band.Fourth].day.fog.color,
    opacity: 0,
};

type CameraReach = ReturnType<typeof holdPlayCameraReach>;
interface HeldReach {
    camera: PerspectiveCamera;
    reach: CameraReach;
}

/** A home's fog record, stamped with the last frame its siege ran. */
export interface TrackedHome extends HomeFog {
    seenFrame: number;
}

/** Keeps a home's sky and surface fog inside the active arena. Outside
 *  the wall, the same two ramps bring the Deep's fog back. Each home's
 *  hold comes and goes with its siege over `homeFadeSeconds`, apart from
 *  the eye, and keeps where its light last stood once its record goes. */
export function stepHomeFogs(
    world: World,
    homes: Map<Entity, TrackedHome>,
    frameIndex: number,
    deltaSeconds: number | undefined,
) {
    readEach(world, homeNights, ([{ lantern }], siege) => {
        if (lantern === null || !isRunning(siege)) return;
        const record = lantern.get(LanternTrait);
        const position = lantern.get(TransformTrait)?.position;
        const level = record && readLanternLevel(record);
        if (!record || !position || level === null || level === undefined)
            return;
        let home = homes.get(siege);
        if (!home) {
            home = { x: 0, z: 0, radius: 0, presence: 0, seenFrame: 0 };
            homes.set(siege, home);
        }
        home.x = position.x;
        home.z = position.z;
        home.radius = readLightRadius(level);
        home.seenFrame = frameIndex;
        home.presence = stepHomePresence(
            deltaSeconds === undefined ? undefined : home.presence,
            true,
            deltaSeconds ?? 0,
        );
    });
    for (const [siege, home] of homes) {
        if (home.seenFrame === frameIndex) continue;
        home.presence = stepHomePresence(
            home.presence,
            false,
            deltaSeconds ?? 0,
        );
        if (home.presence === 0) homes.delete(siege);
    }
}

/** After the game loop's step and camera stage (-0.25), and before the
 *  default-priority views that read the live fog, such as the border's
 *  smoke shell: the rig seeds the fog from the look earlier in the frame. */
const deepFogFramePriority = -0.1;

/** Updates the fog and the play camera before the same draw. */
export function DeepFogView({
    readDedicatedViewDepth,
}: {
    /** The dedicated Deep look's view depth in metres, read each frame,
     *  so the scene moves it through the cycle with no render. Left out
     *  outside that look. */
    readDedicatedViewDepth?: () => number;
}) {
    const world = useWorld();
    const daylight = useLookDaylight();
    const fog = useLookDistanceFog();
    const eye = useMemo(() => new Vector3(), []);
    const heldRef = useRef<HeldReach | null>(null);
    const homes = useMemo(() => new Map<Entity, TrackedHome>(), []);
    const isFreshRef = useRef(true);
    const frameIndexRef = useRef(0);

    useLayoutEffect(
        () => () => {
            heldRef.current?.reach.setReach();
            heldRef.current = null;
            fog.opacity = 0;
        },
        [fog],
    );
    useFrame(({ camera }, deltaSeconds) => {
        const { freeCamera, mapCamera } = useDevtools.getState();
        const isPlayCamera =
            camera instanceof PerspectiveCamera && !freeCamera && !mapCamera;
        if (heldRef.current?.camera !== camera || !isPlayCamera) {
            heldRef.current?.reach.setReach();
            heldRef.current = null;
            homes.clear();
            isFreshRef.current = true;
        }
        if (!isPlayCamera) {
            fog.opacity = 0;
            return;
        }
        heldRef.current ??= { camera, reach: holdPlayCameraReach(camera) };
        const { reach } = heldRef.current;
        camera.getWorldPosition(eye);
        const depthPastLine = readDepthPastLine(eye.x, eye.z);
        const canOverlapHome =
            depthPastLine > -woodsBackdropWidth &&
            depthPastLine < arenaPastRim + woodsBackdropWidth + deepReachWidth;
        //  The dedicated Deep look holds no homes, so it tracks none.
        let homeHold = 0;
        const dedicatedViewDepth = readDedicatedViewDepth?.();
        if (dedicatedViewDepth === undefined) {
            stepHomeFogs(
                world,
                homes,
                ++frameIndexRef.current,
                isFreshRef.current ? undefined : deltaSeconds,
            );
            isFreshRef.current = false;
            if (canOverlapHome)
                homeHold = readHomeHold(depthPastLine, homes.values(), eye);
        }
        const fadeDepth = depthPastLine - homeHold;
        const frame = readDeepFogFrame(
            {
                depthPastLine: fadeDepth,
                cycleSecond: readCycleSecond(daylight.hour),
                fullReach: reach.fullReach,
                dedicatedViewDepth,
            },
            fog.color,
        );
        const radius = depthPastLine + lineRadius;
        // Once the border shell is opaque, it hides the cut while the
        // surface fog gives way to the border's darker look.
        const borderShare =
            smokeWhole === undefined
                ? 0
                : MathUtils.smoothstep(
                      radius,
                      smokeWhole,
                      smokeWhole + borderHandoverWidth,
                  );
        fog.start = deepDistanceFog.start;
        fog.end = frame.viewDepth;
        fog.opacity = frame.share * (1 - borderShare);
        reach.setReach(frame.viewDepth);
    }, deepFogFramePriority);
    return null;
}
