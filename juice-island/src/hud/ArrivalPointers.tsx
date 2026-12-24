import { Html } from "@react-three/drei";
import {
    Button,
    ButtonVariant,
    createQuery,
    measureLength,
    readEach,
    readTrait,
    Text,
    useCharacter,
    usePlayer,
    useWorld,
    useWorldRead,
    type Entity,
    type World,
} from "@spawnite/engine";
import { hasCargoRoom, readCargo } from "@spawnite/engine/carrying";
import {
    useEffect,
    useRef,
    useState,
    type ComponentProps,
    type RefObject,
} from "react";
import { MathUtils, Vector3, type Vector3Like } from "three";
import { BoatState, BoatTrait, findBoat } from "../dock/boat";
import { findNearestRipeTree, type RipeTreeOptions } from "../juice/chain";
import {
    findPressPart,
    PressTrait,
    readHelpers,
    readJuicery,
} from "../juice/stations";
import { basketCapacity } from "../juice/cargo";
import { isPressOpen } from "../juice/upgrades";
import { DockAction, findDockTaskRow, readChosenTask } from "../dock/dockBoard";
import {
    boatLoadSpot,
    counterSpot,
    eastHopperSpot,
    plateau,
    sockets,
    westHopperSpot,
    type Spot,
    plotsMiddle,
} from "../land/layout";
import { useIsTreasuryOpen, useIsVisitor } from "./crew";
import { readTapKey, useHud, useIsBubbleOpen } from "./hudStore";
import { useWorkTap } from "../views/TapTargets";
import { findQueued } from "./QueueLine";
import { findOrderedIslander } from "../workers/orderState";
import { OrderKind } from "../workers/helpers";
import { findTapOrder, TapKind, type TapTarget } from "../controls/tap";
import type { PageBox } from "./BoatPointer";
import { IslandPicture } from "./IslandPicture";
import { MarkerHand } from "./MarkerHand";

//  A visitor's first seconds: a bobbing marker over the dock's chosen task's
//  station, or before the board opens over the nearest ripe tree and the
//  boat's side at the dock's end, as Hay Day marks a delivery's
//  building, each held to the screen's edge while its place is off to a side
//  or behind the camera, as Fortnite's pings are. They go once the visitor
//  taps, and both after a while.

/** Seconds the markers stand before they go on their own. */
export const arrivalSeconds = 12;
/** Metres above the ground: over a bearing tree's crown, and over the
 *  moored boat's side. */
export const treeHeight = 5.5;
export const boatHeight = 3;
/** Metres over a hopper or the counter. */
export const stationHeight = 2.5;
/** Pixels a marker keeps from the screen's edge. */
const edgeMargin = 56;

const projected = new Vector3();

/** Where drei draws a marker: its place on the screen, held inside the
 *  screen's edge. A place behind the camera holds to the bottom edge, on
 *  the side to turn toward. */
export const holdOnScreen: NonNullable<
    ComponentProps<typeof Html>["calculatePosition"]
> = (marker, camera, size) => {
    projected
        .setFromMatrixPosition(marker.matrixWorld)
        .applyMatrix4(camera.matrixWorldInverse);
    const isBehind = projected.z > 0;
    projected.applyMatrix4(camera.projectionMatrix);
    //  Behind the camera, the projection mirrors the place through the
    //  screen's centre.
    if (isBehind) projected.set(-projected.x, -1, 0);
    return [
        MathUtils.clamp(
            (projected.x * 0.5 + 0.5) * size.width,
            edgeMargin,
            size.width - edgeMargin,
        ),
        MathUtils.clamp(
            (0.5 - projected.y * 0.5) * size.height,
            edgeMargin,
            size.height - edgeMargin,
        ),
    ];
};

/** Pixels a marker keeps above the menu stack. */
const menuGap = 8;

/** The page boxes of the bottom right's menu stack, the More button over
 *  the Shop button, of those drawn. */
export function measureMenuButtons(buttons: (Element | null)[]): PageBox[] {
    return buttons.flatMap((button) =>
        button ? [button.getBoundingClientRect()] : [],
    );
}

export interface HoldAboveOptions {
    /** The height of the marker's centre, in the canvas's pixels. */
    y: number;
    /** The marker's height in pixels. */
    height: number;
    /** The tops of the buttons to keep clear of, in the canvas's pixels. */
    tops: number[];
    /** The goal's lower edge in canvas pixels while it shows. */
    goalBottom?: number;
}

/** The height a marker's centre stands at to keep `menuGap` above every
 *  top in `tops`, wherever it stands across, so a marker on the left keeps
 *  clear of the bottom left's line as well. */
export function holdAbove({
    y,
    height,
    tops,
    goalBottom = 0,
}: HoldAboveOptions) {
    const margin = height / 2 + menuGap;
    return Math.min(
        Math.max(y, goalBottom + margin),
        ...tops.map((top) => top - margin),
    );
}

/** Where drei draws a marker that keeps clear of the menu stack: held
 *  inside the screen's edge, as `holdOnScreen` holds it, and above the
 *  stack by the marker's own height, so a larger text size keeps it clear
 *  too. `markerRef` is drei's element for the marker. */
export function useHoldClearOfMenu(
    markerRef: RefObject<HTMLElement | null>,
): typeof holdOnScreen {
    const goalPanel = useHud((state) => state.goalPanel);
    const shopButton = useHud((state) => state.shopButton);
    const moreButton = useHud((state) => state.moreButton);
    return (marker, camera, size) => {
        const [x, y] = holdOnScreen(marker, camera, size);
        const element = markerRef.current;
        if (!element) return [x, y];
        //  drei passes the canvas's state size, which carries where the
        //  canvas stands on the page, though its type names only the size.
        const canvasTop =
            "top" in size && typeof size.top === "number" ? size.top : 0;
        const tops = measureMenuButtons([moreButton, shopButton]).map(
            (box) => box.top - canvasTop,
        );
        // The first boat's countdown can be wider than the edge allowance.
        const inset = Math.min(
            size.width / 2,
            element.offsetWidth / 2 + menuGap,
        );
        return [
            MathUtils.clamp(x, inset, size.width - inset),
            holdAbove({
                y,
                height: element.offsetHeight,
                tops,
                goalBottom: goalPanel
                    ? goalPanel.getBoundingClientRect().bottom - canvasTop
                    : 0,
            }),
        ];
    };
}

export interface MarkerProps {
    position: [number, number, number];
    picture: string;
    label: string;
    /** The thing it marks, whose open bubble it yields to. */
    target: TapTarget;
    /** What a tap on the tag does. Without it, a tap passes through to
     *  the place under it. */
    onPress?: () => void;
}

/** A marker's bobbing tag, its picture and its word, which the opening
 *  guide also stands over the Shop button. */
export function MarkerTag({
    picture,
    label,
}: Pick<MarkerProps, "picture" | "label">) {
    return (
        <Text
            as="output"
            className="island-hud island-prompt island-bob flex items-center gap-1 whitespace-nowrap"
        >
            <IslandPicture
                picture={picture}
                label=""
                className="size-[1.6em]"
            />
            {label}
        </Text>
    );
}

export function Marker({
    position,
    picture,
    label,
    target,
    onPress,
}: MarkerProps) {
    const isCovered = useIsBubbleOpen(target);
    //  The boat's own marker shows the way to a boat out of sight.
    const isBoatOutOfSight = useHud(
        (state) => target.kind === TapKind.Boat && state.isBoatOutOfSight,
    );
    const markerRef = useRef<HTMLDivElement>(null);
    const holdClearOfMenu = useHoldClearOfMenu(markerRef);
    if (isCovered || isBoatOutOfSight) return null;
    // A held key or pointer belongs to the job the player pressed.
    const job = `${readTapKey(target)}:${label}:${picture}`;
    return (
        <Html
            ref={markerRef}
            position={position}
            center
            calculatePosition={holdClearOfMenu}
            //  drei hides a place behind the camera, which holdOnScreen
            //  holds to the edge instead.
            onOcclude={() => undefined}
            zIndexRange={[20, 0]}
            // Only the button takes a tap. The hand and padding let it through.
            // drei's own pointerEvents prop holds only with transform.
            style={{ pointerEvents: "none" }}
        >
            <Text key={job} as="div" className="relative">
                {onPress ? (
                    //  A tag far over its place, seen from a low camera, stands
                    //  over other ground, so it answers a tap itself.
                    <Button
                        variant={ButtonVariant.Plain}
                        onPress={onPress}
                        className="pointer-events-auto"
                    >
                        <MarkerTag picture={picture} label={label} />
                    </Button>
                ) : (
                    <MarkerTag picture={picture} label={label} />
                )}
                <MarkerHand />
            </Text>
        </Html>
    );
}

/** A place a visitor is shown on arrival. */
export interface ArrivalMarker {
    /** The place on the ground, where the visitor reaches it. */
    spot: Spot;
    /** Metres the marker bobs above the spot. */
    height: number;
    picture: string;
    label: string;
    /** Whether it shows only while the boat is moored, which only then
     *  takes bottles. */
    isBoat: boolean;
    /** The thing it marks, whose open bubble it yields to. */
    target: TapTarget;
}

export const boatMarker: ArrivalMarker = {
    spot: boatLoadSpot,
    height: boatHeight,
    picture: "boat",
    label: "Load",
    isBoat: true,
    target: { kind: TapKind.Boat, index: 0 },
};

const pressQuery = createQuery(PressTrait);

/** The marker over the tree in `socket`, labelled `label`. */
export function placeTreeMarker(socket: number, label: string): ArrivalMarker {
    const { spot, fruit } = sockets[socket];
    return {
        spot: [spot[0], plateau, spot[1]],
        height: treeHeight,
        picture: `${fruit}-tree`,
        label,
        isBoat: false,
        target: { kind: TapKind.Socket, index: socket },
    };
}

/** The marker over the ripe tree nearest `from` of `fruits`, if any. */
function findTreeMarker(
    world: World,
    options: RipeTreeOptions,
): ArrivalMarker | undefined {
    const tree = findNearestRipeTree(world, options);
    return tree === null ? undefined : placeTreeMarker(tree, "Pick");
}

/** Where to look for a hopper, and the task's picture its marker shows. */
interface HopperMarkerOptions {
    from: Pick<Vector3Like, "x" | "z">;
    picture: string;
}

/** The hopper with room nearest `from`, west or east, of a press that stands, the third only
 *  once bought: it takes any fruit, or a blend's limes. */
export function findHopperMarker(
    world: World,
    { from, picture }: HopperMarkerOptions,
): ArrivalMarker | undefined {
    const juicery = readJuicery(world);
    let nearest: Spot | undefined;
    let nearestPress = 0;
    const consider = (
        hopper: Entity | undefined,
        spot: Spot,
        press: number,
    ) => {
        if (!hopper || !hasCargoRoom(hopper, 1)) return;
        if (
            !nearest ||
            measureLength(spot[0] - from.x, spot[2] - from.z) <
                measureLength(nearest[0] - from.x, nearest[2] - from.z)
        ) {
            nearest = spot;
            nearestPress = press;
        }
    };
    readEach(world, pressQuery, ([{ press }], west) => {
        if (!isPressOpen(juicery, press)) return;
        consider(west, westHopperSpot(press), press);
        consider(
            findPressPart(world, { part: "eastHopper", press }),
            eastHopperSpot(press),
            press,
        );
    });
    return (
        nearest && {
            spot: nearest,
            height: stationHeight,
            picture,
            label: "Press",
            isBoat: false,
            target: { kind: TapKind.Press, index: nearestPress },
        }
    );
}

/** The places a visitor arriving at `from` is shown: the station of the
 *  dock's chosen task, or before the board opens the nearest ripe tree
 *  and the boat's side. */
export function findArrivalMarkers(
    world: World,
    from: Pick<Vector3Like, "x" | "z">,
): ArrivalMarker[] {
    const chosen = readChosenTask(world);
    const row = chosen && findDockTaskRow(chosen.task);
    let marker: ArrivalMarker | undefined;
    switch (row?.action) {
        case undefined: {
            const tree = findTreeMarker(world, { from });
            return tree ? [tree, boatMarker] : [boatMarker];
        }
        case DockAction.Pick:
            marker = findTreeMarker(world, { from, counts: row.counts });
            break;
        case DockAction.Press:
            marker = findHopperMarker(world, { from, picture: row.picture });
            break;
        case DockAction.Sell:
            marker = {
                spot: counterSpot,
                height: stationHeight,
                picture: row.picture,
                label: "Sell",
                isBoat: false,
                target: { kind: TapKind.Counter, index: 0 },
            };
            break;
        case DockAction.Load:
            marker = boatMarker;
            break;
    }
    return marker ? [marker] : [];
}

/** The visitor's starting point, chosen task and markers. */
interface Arrival {
    from: Pick<Vector3Like, "x" | "z">;
    task: string | null;
    markers: ArrivalMarker[];
}

/** The chosen task's row and draw, so a choice or a finish that moves the
 *  board on reads as a new task. */
function readChosenKey(world: World) {
    const chosen = readChosenTask(world);
    return chosen ? `${chosen.task}:${chosen.draw}` : null;
}

/** Where the visitor arrived, and the chosen task's key then. */
type ArrivalOptions = Pick<Arrival, "from" | "task">;

function chooseArrival(world: World, { from, task }: ArrivalOptions): Arrival {
    const markers = findArrivalMarkers(world, from);
    return { from, task, markers };
}

/** Whether the markers hide while their clock runs, as they do while the
 *  opening guide shows the visitor its own. */
interface ArrivalPointersProps {
    isHidden: boolean;
    /** The introduction yields to the visitor's first hint. */
    canPoint?: boolean;
}

interface ArrivalStartOptions {
    canSend: boolean;
    canPoint: boolean;
    selectedBefore: TapTarget | null | undefined;
    selection: TapTarget | null;
}

/** A visitor can start work before the first hint. Only taps after a
 *  worker becomes available count. The hint gets its own twelve seconds. */
function readArrivalStart({
    canSend,
    canPoint,
    selectedBefore,
    selection,
}: ArrivalStartOptions) {
    const hasTapped =
        selectedBefore !== undefined &&
        selection !== null &&
        selection !== selectedBefore;
    return {
        startTracking: canSend && selectedBefore === undefined,
        hasTapped,
        startHints: canSend && canPoint && !hasTapped,
    };
}

export function ArrivalPointers({
    isHidden,
    canPoint = true,
}: ArrivalPointersProps) {
    const world = useWorld();
    const player = usePlayer();
    const tapWork = useWorkTap();
    const islander = useCharacter();
    const isVisitor = useIsVisitor(player);
    const selection = useHud((state) => state.selection);
    const [selectedBefore, setSelectedBefore] = useState<TapTarget | null>();
    const isBoatMoored = useWorldRead((read) => {
        const boat = findBoat(read);
        return (boat && readTrait(boat, BoatTrait)?.state) === BoatState.Moored;
    });
    const task = useWorldRead(readChosenKey);
    //  Whether a tap of the visitor's sends anyone: the visitor's own
    //  islander, as on a public island, or a worker the island hired.
    const hasHiredWorkers = useWorldRead(
        (read) => (readHelpers(read)?.workers ?? 0) > 0,
    );
    const hasWorkers = useIsTreasuryOpen(player) || hasHiredWorkers;
    const [arrival, setArrival] = useState<Arrival | null>(null);
    const isOver = useHud((state) => state.areArrivalMarkersOver);
    const hasArrived = arrival !== null;
    //  While the arrival found no station, how many there are now, so a
    //  tree whose fruit ripens redraws the markers.
    const stations = useWorldRead((read) =>
        arrival?.markers.length === 0
            ? findArrivalMarkers(read, arrival.from).length
            : 0,
    );
    // A new task may change the markers but never restarts the visit.
    const next =
        arrival && (arrival.task !== task || stations > 0)
            ? chooseArrival(world, { from: arrival.from, task })
            : null;
    const { startTracking, hasTapped, startHints } = readArrivalStart({
        canSend: isVisitor && hasWorkers && !isOver,
        canPoint,
        selectedBefore,
        selection,
    });
    if (startTracking) setSelectedBefore(selection);
    if (!arrival && startHints)
        setArrival(chooseArrival(world, { from: plotsMiddle, task }));
    else if (
        arrival &&
        next &&
        (arrival.task !== task || next.markers.length > 0)
    )
        setArrival(next);
    // A tap during the introduction counts even while the markers are hidden.
    useEffect(() => {
        if (isOver) return;
        const finish = () => useHud.setState({ areArrivalMarkersOver: true });
        if (hasTapped) {
            finish();
            return;
        }
        if (!hasArrived) return;
        const timer = setTimeout(finish, arrivalSeconds * 1000);
        return () => clearTimeout(timer);
    }, [hasArrived, hasTapped, isOver]);
    if (!arrival || isOver || hasTapped || !canPoint || isHidden) return null;
    function tapArrival(target: TapTarget) {
        // The task marks the counter. Its bottles leave from a press.
        if (arrival?.task !== readChosenKey(world)) return;
        if (target.kind === TapKind.Counter) {
            const chosen = readChosenTask(world);
            const row = chosen && findDockTaskRow(chosen.task);
            if (row?.action !== DockAction.Sell) return;
            let source: TapTarget | undefined;
            readEach(world, pressQuery, ([{ press }]) => {
                if (source) return;
                const at = { kind: TapKind.Press, index: press };
                const order = findTapOrder(world, at, islander);
                if (
                    order?.kind !== OrderKind.Carry ||
                    findOrderedIslander(world, order) ||
                    findQueued(world, player, at)
                )
                    return;
                const spout = findPressPart(world, { part: "spout", press });
                const { counts } = row;
                if (
                    !counts ||
                    (spout &&
                        // The room may send a worker with a standard basket.
                        readCargo(spout).some(
                            ({ cargo }, index) =>
                                index < basketCapacity &&
                                counts.some(({ name }) => name === cargo),
                        ))
                )
                    source = at;
            });
            if (source) {
                tapWork(source, { expected: OrderKind.Carry });
                return;
            }
        }
        const order = findTapOrder(world, target, islander);
        // The Press tag invites a drop-off or a hold, never a sale.
        if (target.kind === TapKind.Press && order?.kind === OrderKind.Carry) {
            useHud.getState().selectWork(target);
            return;
        }
        tapWork({ ...target }, { expected: order?.kind ?? null });
    }
    return (
        <>
            {arrival.markers.map(
                (marker) =>
                    (!marker.isBoat || isBoatMoored) && (
                        <Marker
                            key={`${arrival.task}:${marker.label}`}
                            position={[
                                marker.spot[0],
                                marker.spot[1] + marker.height,
                                marker.spot[2],
                            ]}
                            picture={marker.picture}
                            label={marker.label}
                            target={marker.target}
                            onPress={() => tapArrival(marker.target)}
                        />
                    ),
            )}
        </>
    );
}
