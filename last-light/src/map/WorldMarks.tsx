import {
    CoreLayers,
    InCanvas,
    sendCommand,
    useEvent,
    useWorld,
    useWorldRead,
    WorldMarker,
} from "@spawnite/engine";
import {
    readLocalCharacter,
    TransformTrait,
    type World,
} from "@spawnite/engine/core";
import { useThree } from "@react-three/fiber";
import { useEffect } from "react";
import { Vector3 } from "three";
import {
    placeArrivals,
    placeMargins,
    refreshObjectivePlace,
    useObjectivePlace,
} from "../hud/objectivePlaces";
import {
    objectiveClass,
    PlaceBadge,
    PlaceIcon,
    placeMarkLabels,
} from "../hud/placeLooks";
import { KnockedOutBadge, knockedOutClass } from "../hud/KnockedOutBadge";
import { readGroundHeight } from "../night/ground";
import { isOnMap } from "../lantern/claims";
import { useMapScreen } from "./MapScreen";
import { readKnockedOutMembers, readReaderId } from "./mapPicture";
import {
    pingLooks,
    useMapMarks,
    waypointGlyph,
    type MapPoint,
} from "./mapMarks";
import { PingKind, PingSentEvent, pings } from "./pings.plugin";

//  The map's marks in the world, and the current objective's place: each
//  stands over its ground on the engine's WorldMarker, with its glyph, its
//  sender and its distance, held at the screen's edge while it is off it,
//  and dimmed behind a hill, as Valheim carries a map's ping into the
//  world (the Valheim wiki's map page, read 2026-11-08). A middle-click in
//  the world pings Go where the crosshair meets the ground, a second within
//  half a second makes it Danger, as Apex Legends' double ping marks an
//  enemy, and one held makes it Defend (from memory). A knocked-out member
//  of the player's group is marked over the body at any distance, at full
//  strength through hills and held at the screen's edge, as Fortnite and
//  Arc Raiders mark a downed teammate (from memory).

/** Metres along the crosshair a world ping looks for the ground, and the
 *  step it looks in. */
const pingReach = 400;
const pingStep = 1;
/** Seconds within which a second middle-click makes a ping Danger, and
 *  for which a held one makes it Defend. */
const doublePingSeconds = 0.45;
const holdPingSeconds = 0.4;

const eye = new Vector3();
const ahead = new Vector3();

/** Where the camera's middle meets the ground, within `pingReach`, to the
 *  metre where that stays on the map, or null where it meets none or meets
 *  it off the map: a walk along the ray that stops where it first dips
 *  under the ground's height. A ping there is one the room takes. */
export function findAimedGround(
    world: World,
    camera: { position: Vector3; getWorldDirection(target: Vector3): Vector3 },
) {
    eye.copy(camera.position);
    camera.getWorldDirection(ahead);
    for (let metres = pingStep; metres <= pingReach; metres += pingStep) {
        const x = eye.x + ahead.x * metres;
        const y = eye.y + ahead.y * metres;
        const z = eye.z + ahead.z * metres;
        if (y <= readGroundHeight(world, x, z)) {
            if (!isOnMap(x, z)) return null;
            const metreX = Math.round(x);
            const metreZ = Math.round(z);
            return isOnMap(metreX, metreZ)
                ? { x: metreX, z: metreZ }
                : { x, z };
        }
    }
    return null;
}

/** Where the local player's character stands, to the metre. */
function readOwnPlace(world: World): MapPoint | null {
    const position = readLocalCharacter(world)?.get(TransformTrait)?.position;
    return position
        ? { x: Math.round(position.x), z: Math.round(position.z) }
        : null;
}

/** Metres over the ground a mark stands. */
const markLift = 2.2;
/** Seconds between two reads of the objective's place. */
const placeSeconds = 0.25;
/** The objective's world mark: behind a rise its disc empties and its
 *  ring breaks, a hollow mark that reads as hidden rather than faded, as
 *  both cold reads asked.
 *  ponytail: its word goes at the screen's edge, where the engine's chevron
 *  crosses a word as wide as "Open ground". */
const objectiveMarkClass = `${objectiveClass} data-occluded:opacity-90 [&[data-occluded]_circle]:[fill:transparent]! [&[data-occluded]_circle]:[stroke-dasharray:3_2.5] data-clamped:[&_.hud-label]:hidden`;

/** The ground, so a mark dims behind a hill and not behind every trunk. */
const groundMask = [CoreLayers.ground];

/** The group's pings, the player's waypoint and the objective's place in
 *  the world, the ping's middle-click, and the clocks that end a ping,
 *  clear a reached waypoint and read the objective's place. */
export function WorldMarks() {
    const world = useWorld();
    //  The open map hides the world, and its marks with it.
    const isMapOpen = useMapScreen((state) => state.isOpen);
    useEvent(PingSentEvent, ({ record }) => {
        useMapMarks.getState().addPing(record, performance.now() / 1000);
    });
    //  Once a second: the pings past their life go, and a reached
    //  waypoint clears.
    useEffect(() => {
        const timer = window.setInterval(() => {
            const marks = useMapMarks.getState();
            marks.prunePings(performance.now() / 1000);
            const place = readOwnPlace(world);
            if (place) marks.reachWaypoint(place.x, place.z);
        }, 1000);
        return () => window.clearInterval(timer);
    }, [world]);
    //  Four times a second, so a step's mark goes soon after it completes.
    useEffect(() => {
        refreshObjectivePlace(world);
        const timer = window.setInterval(
            () => refreshObjectivePlace(world),
            placeSeconds * 1000,
        );
        return () => {
            window.clearInterval(timer);
            useObjectivePlace.setState({ shown: null, stand: null });
        };
    }, [world]);
    return (
        <>
            <InCanvas>
                <PingClick />
            </InCanvas>
            {!isMapOpen && <MarkViews />}
        </>
    );
}

/** A mark's point over the ground at `point`. */
function readMarkPoint(world: World, point: MapPoint) {
    return {
        x: point.x,
        y: readGroundHeight(world, point.x, point.z) + markLift,
        z: point.z,
    };
}

/** The marks on the screen: the group's knocked-out members, the
 *  objective's place, the waypoint and the pings. Each keeps off the HUD's
 *  Panels, as the engine's marks do. */
export function MarkViews() {
    const world = useWorld();
    const objective = useObjectivePlace((state) => state.shown);
    const waypoint = useMapMarks((state) => state.waypoint);
    const shown = useMapMarks((state) => state.pings);
    const knockedOut = useWorldRead((read) =>
        readKnockedOutMembers(read, readReaderId(read)).map(
            ({ id, name, x, z }) => ({ id, name, x, z }),
        ),
    );
    return (
        <>
            {/*  Over the body and its nameplate, which names them in
                 sight; its distance matches their row at any distance. */}
            {knockedOut.map((member) => (
                <WorldMarker
                    key={`knocked-out-${member.id}`}
                    {...readMarkPoint(world, member)}
                    size={32}
                    className={knockedOutClass}
                >
                    <KnockedOutBadge size={32} isPulsing />
                </WorldMarker>
            ))}
            {objective && (
                <WorldMarker
                    key={`${objective.place}-${objective.x}-${objective.z}`}
                    x={objective.x}
                    y={objective.y}
                    z={objective.z}
                    size={30}
                    label={placeMarkLabels[objective.place]}
                    minDistance={placeArrivals[objective.place]}
                    occlusionMask={groundMask}
                    occlusionMargin={placeMargins[objective.place]}
                    className={objectiveMarkClass}
                >
                    {/*  ponytail: the 24 px glyph scaled into the 30 unit mark, until a marker takes its glyph box apart from its size. */}
                    <g transform="scale(1.25)">
                        <PlaceBadge />
                        <g transform="translate(4 4) scale(0.66)">
                            <PlaceIcon place={objective.place} />
                        </g>
                    </g>
                </WorldMarker>
            )}
            {waypoint && (
                <WorldMarker
                    {...readMarkPoint(world, waypoint)}
                    size={24}
                    label="Mark"
                    occlusionMask={groundMask}
                    className="text-[#f2f0e6]"
                >
                    <path
                        d={waypointGlyph}
                        style={{ stroke: "#0b0c0a", strokeWidth: 1.5 }}
                    />
                </WorldMarker>
            )}
            {shown.map((ping) => {
                const look = pingLooks[ping.kind];
                return (
                    <WorldMarker
                        key={ping.sender}
                        {...readMarkPoint(world, ping)}
                        size={24}
                        label={`${ping.senderName}: ${look.word}`}
                        occlusionMask={groundMask}
                        className={look.textClass}
                    >
                        <path d={look.glyph} />
                    </WorldMarker>
                );
            })}
        </>
    );
}

/** The middle-click that pings, which reads the scene's camera. */
function PingClick() {
    const world = useWorld();
    const camera = useThree((state) => state.camera);
    const canvas = useThree((state) => state.gl.domElement);
    //  The middle button pings where the crosshair meets the ground, while
    //  the cursor is captured for play.
    useEffect(() => {
        let lastTapSeconds = 0;
        let pressedSeconds = 0;
        let point: MapPoint | null = null;
        const onDown = (event: MouseEvent) => {
            if (event.button !== 1) return;
            if (canvas.ownerDocument.pointerLockElement !== canvas) return;
            event.preventDefault();
            pressedSeconds = performance.now() / 1000;
            point = findAimedGround(world, camera);
        };
        const onUp = (event: MouseEvent) => {
            if (event.button !== 1 || !point) return;
            //  A press whose capture ended before it let go sends nothing.
            if (canvas.ownerDocument.pointerLockElement !== canvas) {
                point = null;
                return;
            }
            const now = performance.now() / 1000;
            const isHeld = now - pressedSeconds >= holdPingSeconds;
            const isDouble =
                !isHeld && now - lastTapSeconds < doublePingSeconds;
            lastTapSeconds = isHeld ? 0 : now;
            const kind = isHeld
                ? PingKind.Defend
                : isDouble
                  ? PingKind.Danger
                  : PingKind.Go;
            void sendCommand(world, pings.commands.ping, { ...point, kind });
            point = null;
        };
        //  A cancelled press forgets the tap before it too, so the next tap
        //  is a Go of its own.
        const cancel = () => {
            point = null;
            lastTapSeconds = 0;
        };
        window.addEventListener("mousedown", onDown);
        window.addEventListener("mouseup", onUp);
        window.addEventListener("blur", cancel);
        canvas.ownerDocument.addEventListener("pointerlockchange", cancel);
        return () => {
            window.removeEventListener("mousedown", onDown);
            window.removeEventListener("mouseup", onUp);
            window.removeEventListener("blur", cancel);
            canvas.ownerDocument.removeEventListener(
                "pointerlockchange",
                cancel,
            );
        };
    }, [world, camera, canvas]);
    return null;
}
