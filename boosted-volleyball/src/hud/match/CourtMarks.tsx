import { useFrame } from "@react-three/fiber";
import {
    Hud,
    readDrawnPose,
    Text,
    useSettings,
    useWorld,
    useWorldRead,
    type DrawnPose,
} from "@spawnite/engine";
import { type World } from "@spawnite/engine/core";
import { Gap, Stack } from "@spawnite/ui";
import { useRef } from "react";
import { Quaternion, Vector3, type Camera } from "three";
import { findBall } from "../../ball/ball";
import { readArenaNumbers } from "../../arena/dimensions";
import { ringReach } from "../../views/ball/ballRing";
import { findMatchEntity, RefereeTrait } from "../../rules/matchState";
import { readOtherSide, Side } from "../../rules/sides";
import { TouchState } from "../../rules/touchState";
import { readAppliedTuning, readTuning } from "../../tuning/tuning";
import {
    outlineScreenHeight,
    readOutlinePixels,
} from "../../views/ball/ballNear";
import { readLandingMarker } from "../../views/ball/landingMarker";
import { isPageBallHidden } from "../../views/effects/pointBall";
import {
    toViewSpace,
    readScreenPoint,
    readOutlineBounds,
    readOutlineExtents,
    type OutlineBounds,
    type OutlineExtents,
    type ScreenSize,
} from "../../views/camera/screenProjection";
import { useHudClass } from "../hudClass";
import { readCarMatchName } from "../teams";
import { Chevron, CrossedBall, EdgeArrow } from "./icons";
import { readLocalMatch } from "./localMatch";
import {
    MateMode,
    placeBallMark,
    isOnScreen,
    placeEdgeArrow,
    readApproach,
    readRingBox,
    readLockoutSince,
    placeNames,
    readNameOpacity,
    readRingRise,
    stepAlert,
    stepEscalation,
    type DistanceSample,
    type TagBox,
    type AlertState,
    type EscalationState,
} from "./matchMarks";
import { readRefereeSeconds, useLockoutTouches } from "./touchCues";
import { playTouchLocked } from "./touchSounds";

//  The marks in the scene, in its pixels: the crossed ball at the ball
//  while the local player may not touch it, the teammate's name pill with
//  a chevron while it must play, the edge arrow while that teammate is off
//  the screen, and each opponent's name, on a smaller plate edged in its
//  team's colour. A frame callback after the camera moves places them
//  through refs, so a play frame renders nothing in React.
//  ponytail: the engine's `WorldMarker` places no mark by the subject's
//  projected radius or a pixel offset, and clamps to every edge of the
//  whole screen, so these marks project through `screenProjection` here.
//  Support for those placements in WorldMarker would replace this projection.

const teamClass: Record<Side, string> = {
    [Side.Orange]: "is-orange",
    [Side.Blue]: "is-blue",
};

const mateClass: Record<MateMode, string> = {
    [MateMode.Plain]: "is-plain",
    [MateMode.Must]: "is-must",
    [MateMode.Dim]: "is-dim",
};

/** The elements the frame places. */
export interface CourtParts {
    badge: HTMLDivElement | null;
    mate: HTMLDivElement | null;
    edge: HTMLDivElement | null;
    /** Each opponent's name, in the order `foes` gives them. */
    foes: (HTMLDivElement | null)[];
}

export interface CourtMarksProps {
    /** The crossed ball's centre in pixels, or null where it is hidden. */
    ball: { x: number; y: number; isAlert: boolean } | null;
    /** The teammate's pill: the foot of its chevron in pixels. */
    mate: { x: number; y: number; mode: MateMode } | null;
    /** The edge arrow while the teammate who must play is off the screen. */
    edge: { side: "left" | "right"; x: number; y: number } | null;
    /** The teammate's name and team, which the pill and the arrow carry. */
    name: string;
    team: Side;
    /** The live opponents' names, in seat order. */
    foes?: readonly string[];
    parts?: CourtParts;
}

/** A still mark at its place; the live marks are placed by the frame. */
function at(place: { x: number; y: number } | null, isLive: boolean) {
    return place && !isLive
        ? {
              translate: `${place.x}px ${place.y}px`,
              visibility: "visible" as const,
          }
        : undefined;
}

export function CourtMarksView({
    ball,
    mate,
    edge,
    name,
    team,
    foes = [],
    parts,
}: CourtMarksProps) {
    return (
        <>
            <Stack
                ref={(element) => {
                    if (parts) parts.badge = element;
                }}
                gap={Gap.None}
                className={`ss-world-mark ss-badge${ball?.isAlert ? " is-alert" : ""}`}
                style={at(ball, parts !== undefined)}
                aria-label="You cannot touch the ball"
            >
                <CrossedBall />
            </Stack>
            <Stack
                ref={(element) => {
                    if (parts) parts.mate = element;
                }}
                gap={Gap.None}
                className={`ss-world-mark ss-mate ${teamClass[team]} ${mateClass[mate?.mode ?? MateMode.Plain]}`}
                style={at(mate, parts !== undefined)}
            >
                {(name !== "" || mate?.mode === MateMode.Dim) && (
                    <Text className="ss-mate-pill">
                        {mate?.mode === MateMode.Dim && <CrossedBall />}
                        {name}
                    </Text>
                )}
                {mate?.mode === MateMode.Must && <Chevron />}
            </Stack>
            <Stack
                ref={(element) => {
                    if (parts) parts.edge = element;
                }}
                gap={Gap.None}
                className={`ss-world-mark ss-edge ${teamClass[team]}${edge?.side === "right" ? " is-right" : ""}`}
                style={at(edge, parts !== undefined)}
            >
                <EdgeArrow />
                {name !== "" && <Text className="ss-mate-pill">{name}</Text>}
            </Stack>
            {foes.map((foe, index) => (
                <Stack
                    key={index}
                    ref={(element) => {
                        if (parts) parts.foes[index] = element;
                    }}
                    gap={Gap.None}
                    className={`ss-world-mark ss-mate ss-foe ${teamClass[readOtherSide(team)]}`}
                >
                    <Text className="ss-mate-pill">{foe}</Text>
                </Stack>
            ))}
        </>
    );
}

/** What the marks draw, apart from where. */
export interface MarksShown {
    isBallMarked: boolean;
    mate: MateMode | null;
    side: Side;
    name: string;
    foes: string[];
}

/** What the marks draw where the player turned other players' names off
 *  in Settings: no opponent's name and no teammate's, and the teammate's
 *  mark only where it carries the rules' cue, to play or to stay off the
 *  ball, which is no name. */
export function readNamedMarks(
    shown: MarksShown,
    isNamesShown: boolean,
): MarksShown {
    if (isNamesShown) return shown;
    return {
        ...shown,
        mate: shown.mate === MateMode.Plain ? null : shown.mate,
        name: "",
        foes: [],
    };
}

/** What the marks draw, apart from where, as one string, so the marks
 *  render React only when it changes: empty with no match in play. */
function readMarksShown(world: World, isNamesShown: boolean): string {
    const local = readLocalMatch(world);
    if (!local) return "";
    const shown: MarksShown = {
        isBallMarked: local.isBallMarked,
        mate: local.teammate ? local.mate : null,
        side: local.side,
        name: local.teammate
            ? readCarMatchName(world, local.teammate).toUpperCase()
            : "",
        foes: local.opponents.map((car) =>
            readCarMatchName(world, car).toUpperCase(),
        ),
    };
    return JSON.stringify(readNamedMarks(shown, isNamesShown));
}

/** How far the ball's drawn outline reaches from its projected centre
 *  toward each side a mark can stand, in pixels: the tangent cone's, which
 *  a near ball outgrows its radius at its depth by on the side away from
 *  the screen's middle, and the dark shell round it. The caller updates
 *  the camera's matrices first. */
export function readBallOutline(
    position: Vector3,
    radius: number,
    camera: Camera,
    size: ScreenSize,
): OutlineExtents {
    const shell = readShellPixels(position, radius, camera, size);
    const cone = readOutlineExtents(position, radius, camera, size);
    return {
        right: cone.right + shell,
        left: cone.left + shell,
        upRight: cone.upRight + shell,
        upLeft: cone.upLeft + shell,
    };
}

/** How far the ball's drawn outline and its dark shell reach from its
 *  projected centre along each screen axis, in pixels. The caller updates
 *  the camera's matrices first. */
export function readBallBounds(
    position: Vector3,
    radius: number,
    camera: Camera,
    size: ScreenSize,
): OutlineBounds {
    const shell = readShellPixels(position, radius, camera, size);
    const cone = readOutlineBounds(position, radius, camera, size);
    return {
        up: cone.up + shell,
        down: cone.down + shell,
        left: cone.left + shell,
        right: cone.right + shell,
    };
}

/** The ball's dark shell past its outline, in pixels. */
function readShellPixels(
    position: Vector3,
    radius: number,
    camera: Camera,
    size: ScreenSize,
): number {
    return (
        (readOutlinePixels({
            distance: camera.position.distanceTo(position),
            radius,
            projectionScale: camera.projectionMatrix.elements[5],
        }) *
            size.height) /
        outlineScreenHeight
    );
}

/** Metres over the car's drawn middle the foot of the teammate's chevron
 *  stands: its roof, 0.41 m up, and a hand's gap. */
export const pillHeight = 0.5;
/** Seconds the escalation shows. */
const alertSeconds = 0.35;

const ballPose: DrawnPose = {
    position: new Vector3(),
    rotation: new Quaternion(),
};
const carPose: DrawnPose = {
    position: new Vector3(),
    rotation: new Quaternion(),
};
const matePose: DrawnPose = {
    position: new Vector3(),
    rotation: new Quaternion(),
};
const foePose: DrawnPose = {
    position: new Vector3(),
    rotation: new Quaternion(),
};
const foeFoot = new Vector3();
const eye = new Vector3();
const inView = new Vector3();

/** Fade the name by depth with a filter. The opacity
 *  transition for overlapping marks would lag behind the moving lens. */
function fadeName(element: HTMLElement | null, depth: number) {
    if (!element) return;
    const opacity = readNameOpacity(depth);
    const filter = opacity < 1 ? `opacity(${opacity})` : "";
    if (element.style.filter !== filter) element.style.filter = filter;
}

/** Writes `element`'s place where it moved, on whole pixels, and shows or
 *  hides it. */
export function placeMark(
    element: HTMLElement | null,
    point: { x: number; y: number } | null,
) {
    if (!element) return;
    const visibility = point ? "visible" : "hidden";
    if (element.style.visibility !== visibility)
        element.style.visibility = visibility;
    if (!point) return;
    const translate = `${Math.round(point.x)}px ${Math.round(point.y)}px`;
    if (element.style.translate !== translate)
        element.style.translate = translate;
}

/** The ball's drawn box on the screen with its dark shell, or null where
 *  it is not drawn or stands behind the eye. The caller updates the
 *  camera's matrices first. */
function readBallBox(
    isDrawn: boolean,
    radius: number,
    camera: Camera,
    size: ScreenSize,
): TagBox | null {
    if (!isDrawn) return null;
    const centre = readScreenPoint(ballPose.position, camera, size);
    if (centre.isBehind) return null;
    const bounds = readBallBounds(ballPose.position, radius, camera, size);
    return {
        x: centre.x + (bounds.right - bounds.left) / 2,
        y: centre.y + bounds.down + 2,
        width: bounds.left + bounds.right + 4,
        height: bounds.up + bounds.down + 4,
    };
}

/** An element's laid-out size in pixels, none for a missing one. */
function readSize(element: HTMLElement | null) {
    return {
        width: element?.offsetWidth ?? 0,
        height: element?.offsetHeight ?? 0,
    };
}

/** Writes the edge arrow's place and the side it points from. */
export function placeEdgeMark(
    element: HTMLElement | null,
    edge: { side: "left" | "right"; x: number; y: number } | null,
) {
    placeMark(element, edge);
    if (edge) element?.classList.toggle("is-right", edge.side === "right");
}

/** The marks for the local player, while a match is in play. */
export function CourtMarks() {
    const world = useWorld();
    const hudClass = useHudClass();
    const isNamesShown = useSettings((state) => state.showPlayerNames);
    const shown = useWorldRead((world) => readMarksShown(world, isNamesShown));
    const parts = useRef<CourtParts>({
        badge: null,
        mate: null,
        edge: null,
        foes: [],
    }).current;
    const memory = useRef<{
        escalation: EscalationState;
        lockoutSince: number | null;
        distances: DistanceSample[];
        alert: AlertState;
        pulse: Animation | null;
    }>({
        escalation: { key: null, hasFired: false },
        lockoutSince: null,
        distances: [],
        alert: { key: null, until: -Infinity, isPending: false },
        pulse: null,
    }).current;
    const isStill = hudClass.includes("ss-still");
    //  The touches that start a lockout, from the referee's counted
    //  touches in order: each one counts, though the state moved on.
    const touches = useLockoutTouches();

    useFrame(({ camera, size, clock }) => {
        const local = readLocalMatch(world);
        const ball = findBall(world);
        const hasPose =
            ball !== undefined && readDrawnPose(world, ball, ballPose) !== null;
        const isBallDrawn = hasPose && !isPageBallHidden(world, ball);
        /** The pulse after this frame: started on a fire, or on the
         *  badge's first eligible frame where it fired off the screen, and
         *  cancelled with its ring once it ends, so none carries into the
         *  next. */
        const showAlert = (
            isShown: boolean,
            fire = false,
            isEligible = false,
        ) => {
            const now = clock.elapsedTime;
            const key = memory.lockoutSince;
            const last = memory.alert;
            memory.alert = stepAlert(
                last,
                { key, isShown, fire, isEligible, now },
                alertSeconds,
            );
            const isAlert = now < memory.alert.until;
            const isStarted = isAlert && memory.alert.until !== last.until;
            if (!isAlert && memory.pulse) {
                memory.pulse.cancel();
                memory.pulse = null;
            }
            if (isStarted && parts.badge && !isStill) {
                memory.pulse?.cancel();
                memory.pulse = parts.badge.animate(
                    [
                        { scale: "1" },
                        {
                            scale: String(readTuning(world).touchAlertScale),
                            offset: 0.4,
                        },
                        { scale: "1" },
                    ],
                    { duration: alertSeconds * 1000, easing: "ease-out" },
                );
            }
            parts.badge?.classList.toggle("is-alert", isAlert);
        };
        if (!local) {
            placeMark(parts.badge, null);
            placeMark(parts.mate, null);
            placeEdgeMark(parts.edge, null);
            for (const foe of parts.foes) placeMark(foe, null);
            memory.lockoutSince = null;
            showAlert(false);
            return;
        }
        //  The names' sizes, read before this frame writes any place.
        const mateSize = readSize(parts.mate);
        const edgeSize = readSize(parts.edge);
        const foeSizes = local.opponents.map((_, index) =>
            readSize(parts.foes[index] ?? null),
        );
        camera.updateMatrixWorld();
        const unit = Math.max(0.75, size.height / 1080);
        const tuning = readTuning(world);
        //  The crossed ball, at the ball's upper right or beside a high one.
        const diameter = Math.max(28 * unit, 22);
        let badge: { x: number; y: number } | null = null;
        if (local.isBallMarked && isBallDrawn) {
            const centre = readScreenPoint(ballPose.position, camera, size);
            if (!centre.isBehind)
                badge = placeBallMark({
                    x: centre.x,
                    y: centre.y,
                    extents: readBallOutline(
                        ballPose.position,
                        tuning.ballRadius,
                        camera,
                        size,
                    ),
                    unit,
                    badge: diameter,
                    width: size.width,
                    height: size.height,
                    peakScale: tuning.touchAlertScale,
                });
        }
        placeMark(parts.badge, badge);
        //  The teammate's pill over its car, or the arrow at the edge.
        let mate: { x: number; y: number } | null = null;
        let edge: ReturnType<typeof placeEdgeArrow> = null;
        //  With names off, the teammate's mark draws only with a cue.
        const isMateMarked = isNamesShown || local.mate !== MateMode.Plain;
        if (
            isMateMarked &&
            local.teammate &&
            readDrawnPose(world, local.teammate, matePose)
        ) {
            fadeName(
                parts.mate,
                -toViewSpace(matePose.position, camera, inView).z,
            );
            matePose.position.y += pillHeight;
            const point = readScreenPoint(matePose.position, camera, size);
            const arrow = placeEdgeArrow({
                ...point,
                width: size.width,
                height: size.height,
                unit,
            });
            if (!arrow) mate = point;
            else if (local.mate === MateMode.Must) edge = arrow;
        }
        // Keep the arrow's whole label clear, just like the name above a car.
        const mateBox = mate
            ? { ...mate, ...mateSize }
            : edge
              ? {
                    ...edgeSize,
                    x:
                        edge.x +
                        ((edge.side === "left" ? 1 : -1) * edgeSize.width) / 2,
                    y: edge.y + edgeSize.height / 2,
                }
              : null;
        const arena = readArenaNumbers(readAppliedTuning(world));
        const protectedBoxes: TagBox[] = [];
        const ballBox = readBallBox(
            isBallDrawn,
            tuning.ballRadius,
            camera,
            size,
        );
        if (ballBox) protectedBoxes.push(ballBox);
        if (hasPose) {
            if (tuning.courtBallRing) {
                // Include the band and its dark edge outside the ball's radius.
                const { x, z } = ballPose.position;
                const radius = tuning.ballRadius + ringReach;
                const ring = readRingBox({
                    centre: { x, y: 0, z },
                    radius,
                    camera,
                    size,
                    rise: readRingRise({ arena, x, z, radius }),
                });
                if (ring) protectedBoxes.push(ring);
            }
            const marker = readLandingMarker(world, ball);
            if (marker?.visible) {
                const ring = readRingBox({
                    centre: marker.position,
                    radius: marker.scale.x / 2,
                    camera,
                    size,
                });
                if (ring) protectedBoxes.push(ring);
            }
        }
        //  Each opponent's name stands over its car while the car's anchor
        //  is on the screen, whatever stands between, as the teammate's does.
        camera.getWorldPosition(eye);
        const foes: (TagBox & { metres: number })[] = [];
        const shownFoes: number[] = [];
        local.opponents.forEach((foe, index) => {
            if (!isNamesShown || !readDrawnPose(world, foe, foePose)) return;
            const metres = eye.distanceTo(foePose.position);
            foeFoot.copy(foePose.position);
            foeFoot.y += pillHeight;
            const point = readScreenPoint(foeFoot, camera, size);
            if (point.isBehind || !isOnScreen(point, size)) return;
            fadeName(
                parts.foes[index] ?? null,
                -toViewSpace(foePose.position, camera, inView).z,
            );
            foes.push({
                x: point.x,
                y: point.y,
                ...(foeSizes[index] ?? { width: 0, height: 0 }),
                metres,
            });
            shownFoes.push(index);
        });
        const placed = placeNames({
            mate: mateBox,
            badge: badge && {
                ...badge,
                diameter,
                peakScale: tuning.touchAlertScale,
            },
            edgeHeight: edge ? size.height : undefined,
            foes,
            protectedBoxes,
            gap: 3 * unit,
        });
        placeMark(parts.mate, mate && placed.mate);
        parts.mate?.classList.toggle(
            "is-faint",
            mate !== null && placed.mate?.isDim === true,
        );
        placeEdgeMark(
            parts.edge,
            edge && placed.mate
                ? { ...edge, y: placed.mate.y - edgeSize.height / 2 }
                : null,
        );
        parts.foes.forEach((element, index) => {
            const name = placed.foes[shownFoes.indexOf(index)] ?? null;
            placeMark(element, name);
            if (!element || !name) return;
            element.classList.toggle("is-faint", name.isDim);
            const layer = String(name.layer);
            if (element.style.zIndex !== layer) element.style.zIndex = layer;
        });
        //  The escalation: the locked-out player drives at the ball.
        const referee = findMatchEntity(world)?.get(RefereeTrait);
        const isLockedOut =
            local.reading.state === TouchState.Teammate ||
            local.reading.state === TouchState.MustCross;
        //  On the room's clock, as the touches are, so a page that runs
        //  ahead of the room never shortens the quiet.
        const roomSeconds = readRefereeSeconds(world) ?? 0;
        memory.lockoutSince = readLockoutSince(
            memory.lockoutSince,
            isLockedOut,
            Math.max(touches.ownTouchAt, touches.sideFinalAt),
            roomSeconds,
        );
        //  The approach is sampled whether or not the player is locked
        //  out, so the first locked-out frame reads it. A gap in the poses
        //  starts it afresh, so a placement never reads as closing.
        const isPosed =
            isBallDrawn && readDrawnPose(world, local.car, carPose) !== null;
        const metres = isPosed
            ? carPose.position.distanceTo(ballPose.position)
            : Infinity;
        const closingSpeed = readApproach(memory.distances, {
            isDrawn: isPosed,
            seconds: clock.elapsedTime,
            metres,
        });
        if (!referee || memory.lockoutSince === null || closingSpeed === null) {
            //  The lockout's own fired flag stays until it ends.
            if (memory.lockoutSince === null)
                memory.escalation = { key: null, hasFired: false };
            showAlert(isOnScreen(badge, size));
            return;
        }
        const step = stepEscalation(memory.escalation, {
            lockoutKey: memory.lockoutSince,
            metres,
            closingSpeed,
            secondsSinceOwnTouch: roomSeconds - touches.ownTouchAt,
        });
        memory.escalation = step.state;
        if (step.fire) playTouchLocked();
        showAlert(isOnScreen(badge, size), step.fire, step.isEligible);
    });

    if (shown === "") return null;
    const marks = JSON.parse(shown) as MarksShown;
    return (
        <Hud>
            <Text as="div" className={`${hudClass} ss-match-world`}>
                <CourtMarksView
                    ball={
                        marks.isBallMarked
                            ? { x: 0, y: 0, isAlert: false }
                            : null
                    }
                    mate={marks.mate ? { x: 0, y: 0, mode: marks.mate } : null}
                    edge={null}
                    name={marks.name}
                    team={marks.side}
                    foes={marks.foes}
                    parts={parts}
                />
            </Text>
        </Hud>
    );
}
