import {
    Align,
    Button,
    ButtonVariant,
    findGroundMaterial,
    formatHudLength,
    Gap,
    isKeyOwnedByUi,
    MapEntityMarker,
    MapImageView,
    MapMarker,
    MapPointerButton,
    Modal,
    ModalVariant,
    Row,
    sendCommand,
    Stack,
    takeCancel,
    Text,
    useAction,
    useEvent,
    useMapFilters,
    useMapZoom,
    usePlayer,
    useTrait,
    useWorld,
    useWorldRead,
    type InputPromptProps,
    type MapImage,
    type MapImageViewHandle,
    type MapPressContext,
    formatMarkDistance,
} from "@spawnite/engine";
import {
    DamageTakenEvent,
    findTimeOfDay,
    readLocalCharacter,
    TransformTrait,
    type World,
} from "@spawnite/engine/core";
import {
    useCallback,
    useEffect,
    useEffectEvent,
    useLayoutEffect,
    useMemo,
    useRef,
    useState,
    type Ref,
} from "react";
import { create } from "zustand";
import { InvitationPlate, useGroupCue } from "../group/GroupCue";
import { useGroupPanel } from "../group/GroupPanel";
import { KeyChip } from "../hud/Card";
import { useObjectivePlace } from "../hud/objectivePlaces";
import {
    objectiveClass,
    PlaceBadge,
    PlaceIcon,
    placeNames,
} from "../hud/placeLooks";
import { StepPlace } from "../hud/stepPlace";
import { hudType } from "../hud/type";
import { isInsideStop, isOnMap } from "../lantern/claims";
import { lanterns } from "../lantern/lanterns.plugin";
import { useLandmarkSites } from "../landmarks/useLandmarkSites";
import { NightPhase, readNightClock, readNightShare } from "../night/clock";
import { findHomeGround, followGroundSpot, keepHomeGround } from "./homeGround";
import { mapFilterDefaults, mapFiltersKey } from "./mapFilters";
import {
    bakeValleyMap,
    findValleyMap,
    isValleyMapBare,
    isValleyMapStale,
    readValleyFeatures,
} from "./mapGround";
import {
    isRoundMap,
    MapCardContext,
    MapLayers,
    isLandmarkShown,
    readSiteMarkId,
    type MarkActions,
} from "./MapLayers";
import { SiteDiscoveriesTrait } from "../landmarks/discovery";
import { MapLegend } from "./MapLegend";
import type { LabelCover, MapLabelSpace } from "./mapLabelSpace";
import { pingLooks, useMapMarks, type MapPoint } from "./mapMarks";
import { readOpeningView } from "./mapOpening";
import {
    isNightNear,
    readCompassPicture,
    readMapPicture,
    readReaderId,
} from "./mapPicture";
import { PingKind, pings } from "./pings.plugin";
import { readBellLine } from "./valleyCard";

//  Last Light's map, a screen of its own on M or from the Escape menu: the
//  HUD and the world hidden behind it, as ARC Raiders, Rust and Enshrouded
//  open theirs, and the keys still walking under it, as Rust's lets the
//  player run. Its ground is baked by the engine ahead of time, the whole
//  valley once and the home's surroundings sharper, and its marks are drawn
//  over in metres. The ground shown is the one that stood as the map
//  opened, so no sharper one is swapped in on screen. It opens on the
//  reader each time, as `mapOpening` says, and a ring closes on their mark
//  as it opens and on C.
//  The valley card with the legend stands at the top left, the chosen
//  mark's card at the top right, and the keys along the foot, as
//  wiki/ui/frames/map.webp draws them. A right-click sets the player's
//  waypoint and a middle-click opens the ping's chooser, as Rust's map marks
//  on a right click and its pings come from a wheel. The Pine's claim board
//  opens it in the claim view, which adds the ground a new lantern may not
//  take.

/** Whether the map is open, and whether it shows the claim view. */
interface MapScreenState {
    isOpen: boolean;
    showsClaims: boolean;
}

/** One of the foot's keys: the input or the name of the key, and what it
 *  does; a button where a click does it too. */
interface KeyHintProps {
    input?: InputPromptProps["input"];
    keyName?: string;
    children: string;
    isPressed?: boolean;
    onPress?: () => void;
}

/** What the open map draws from: the baked ground, and the sharper ground
 *  round the home as it stood when the map opened. */
interface MapContentProps {
    image: MapImage;
    homeGround: MapImage | undefined;
}

/** Where the ping's chooser stands on the screen, and the map point it
 *  pings. */
interface PingChoice extends MapPoint {
    left: number;
    top: number;
}

/** The objective's label priority on the map: under the Pine's, over the
 *  player's own and every other, as it is where the player is sent now;
 *  the arrow still marks the player. */
const objectivePriority = 96;

/** The store of whether the map is open, and in which view. */
export const useMapScreen = create<MapScreenState>(() => ({
    isOpen: false,
    showsClaims: false,
}));

/** Opens the map, in the claim view where `showsClaims` asks for it. */
export function openMap(showsClaims = false) {
    useMapScreen.setState({ isOpen: true, showsClaims });
}

/** Opens the map in the claim view, as the Pine's claim board does. */
export function openClaimMap() {
    openMap(true);
}

const closeMap = () => useMapScreen.setState({ isOpen: false });

//  ponytail: the bake runs on the main thread, about a second on a loaded
//  desktop; a worker that bakes from the ground's heights would lift it.
/** Seconds after the page mounts the map is baked, while idle, so the
 *  forest's canopy has its crowns and the first open costs nothing. */
const bakeAfterSeconds = 8;
/** Seconds between tries while the ground is still loading. */
const bakeRetrySeconds = 2;

/** Runs `callback` while the page idles, or on the next turn where the
 *  browser has no idle callback, as Safari has none. */
function scheduleIdle(callback: () => void): number {
    return typeof window.requestIdleCallback === "function"
        ? window.requestIdleCallback(callback)
        : window.setTimeout(callback, 0);
}

/** Cancels what `scheduleIdle` scheduled. */
function cancelIdle(handle: number) {
    if (typeof window.cancelIdleCallback === "function")
        window.cancelIdleCallback(handle);
    else window.clearTimeout(handle);
}

/** Whether the world's Landscape stands, so its ground can be baked. */
function isGroundReady(world: World) {
    return findGroundMaterial(world, { x: 0, z: 0 }) !== undefined;
}

/** The view's zoom range: the whole valley, to about 340 m down the
 *  screen, where the sharper ground round the reader still reads sharp. */
const leastZoom = 0.65;
export const mostZoom = 7;
const noDiscoveries: readonly string[] = [];

/** The reader's own colour, which no other mark on the map or the compass
 *  uses: a violet, about 48 CIE76 units from the nearest other mark's
 *  colour and 78 from the ground's, measured over the map's palette on
 *  2026-11-14. The light rim and the dark casing keep it apart from any
 *  ground. */
export const readerColor = "#b77bff";

/** Seconds the locating ring takes to close on the reader's mark. */
const locateSeconds = 0.9;

/** The night's share in quarters, so the map darkens in four steps. */
function readNightQuarter(world: World) {
    const clock = readNightClock(world);
    return clock ? Math.round(readNightShare(clock) * 4) / 4 : 0;
}

/** The ground's filter at each quarter of the night: it sinks toward the
 *  dark and cools, as the world does, while the lights and every label
 *  keep their strength. Written whole, since Tailwind emits only the
 *  classes it reads. */
const nightGrounds: Readonly<Record<number, string>> = {
    0: "",
    0.25: "[&_canvas]:[filter:brightness(0.86)_saturate(0.9)]",
    0.5: "[&_canvas]:[filter:brightness(0.72)_saturate(0.8)]",
    0.75: "[&_canvas]:[filter:brightness(0.6)_saturate(0.7)_hue-rotate(-6deg)]",
    1: "[&_canvas]:[filter:brightness(0.5)_saturate(0.62)_hue-rotate(-10deg)]",
};

/** The hour and the phase of the day, or null before the clock stands. */
function readMapTime(world: World) {
    const clock = readNightClock(world);
    const hours = findTimeOfDay(world);
    if (!clock || hours === undefined) return null;
    const minutes = Math.floor((hours % 1) * 60);
    return {
        words: `${clock.phase} ${Math.floor(hours)}:${String(minutes).padStart(2, "0")}`,
        isNight:
            clock.phase === NightPhase.Night || clock.phase === NightPhase.Dusk,
    };
}

/** Where the reader's character stands, to the metre. */
function readReaderPlace(world: World) {
    const position = readLocalCharacter(world)?.get(TransformTrait)?.position;
    return position
        ? { x: Math.round(position.x), z: Math.round(position.z) }
        : null;
}

/** Reports the view's zoom to `zoomRef`, from inside the view. */
function ZoomProbe({ zoomRef }: { zoomRef: { current: number } }) {
    zoomRef.current = useMapZoom().zoom;
    return null;
}

/** The scale bar's lengths, the longest under `scaleMostPixels` shows. */
const scaleLengths = [25, 50, 100, 200, 500, 1000] as const;
const scaleMostPixels = 160;

/** Reports the view's pixels a metre to `onScale`, from inside the view,
 *  as it changes by a hundredth or more. */
function ScaleProbe({
    onScale,
}: {
    onScale: (pixelsPerMetre: number) => void;
}) {
    const { pixelsPerMetre } = useMapZoom();
    const rounded = Math.round(pixelsPerMetre * 100) / 100;
    useEffect(() => onScale(rounded), [rounded, onScale]);
    return null;
}

/** A quiet north mark and a scale bar, as a survey map carries both. */
function ScaleBar({
    pixelsPerMetre,
    ref,
}: {
    pixelsPerMetre: number;
    ref: Ref<HTMLDivElement>;
}) {
    const metres =
        [...scaleLengths]
            .reverse()
            .find((length) => length * pixelsPerMetre <= scaleMostPixels) ??
        scaleLengths[0];
    const width = metres * pixelsPerMetre;
    return (
        <Row
            ref={ref}
            align={Align.End}
            className="ll-map-scale pointer-events-none absolute"
            style={{
                right: formatHudLength(32),
                bottom: formatHudLength(32),
                gap: formatHudLength(16),
            }}
        >
            <Stack align={Align.Center} style={{ gap: formatHudLength(2) }}>
                <svg width={14} height={18} viewBox="0 0 14 18" aria-hidden>
                    <path
                        d="M 7 0 L 13 16 L 7 12 L 1 16 Z"
                        style={{ fill: "#e8e2cf" }}
                    />
                </svg>
                <Text className="hud-label" style={hudType(13)}>
                    N
                </Text>
            </Stack>
            <Stack align={Align.Start} style={{ gap: formatHudLength(3) }}>
                <Text className="hud-label tabular-nums" style={hudType(13)}>
                    {formatMarkDistance(metres)}
                </Text>
                <svg width={width + 2} height={8} aria-hidden>
                    <path
                        d={`M 1 0 L 1 7 L ${width + 1} 7 L ${width + 1} 0`}
                        style={{
                            fill: "none",
                            stroke: "#e8e2cf",
                            strokeWidth: 2,
                        }}
                    />
                </svg>
            </Stack>
        </Row>
    );
}

/** The ground's fade to the circle's rim, on a round map alone: a square
 *  map's corners are ground the player walks. */
const roundGround =
    "[&>canvas:first-of-type]:[mask-image:radial-gradient(circle_closest-side,black_96%,transparent)]";

/** One key and what it does, along the map's foot. */
function KeyHint({
    input,
    keyName,
    children,
    isPressed,
    onPress,
}: KeyHintProps) {
    const face = (
        <>
            {input && <KeyChip input={input} />}
            {keyName && <Text className="ll-key">{keyName}</Text>}
            {children}
        </>
    );
    return onPress ? (
        <Button
            variant={ButtonVariant.Plain}
            className="ll-map-key"
            classNames={{ icon: "ll-map-key-face" }}
            pressed={isPressed}
            onPress={onPress}
        >
            {face}
        </Button>
    ) : (
        <Row gap={Gap.None} align={Align.Center} className="ll-map-key">
            {face}
        </Row>
    );
}

/** The frame round the whole map, a tick at each corner. */
function MapFrame() {
    return (
        <Stack className="ll-map-frame" aria-hidden>
            {["top-left", "top-right", "foot-left", "foot-right"].map(
                (corner) => (
                    <Text key={corner}>{null}</Text>
                ),
            )}
        </Stack>
    );
}

/** Pixels the chooser keeps above its point, and half its width. */
const chooserHeight = 110;
const chooserHalfWidth = 130;

/** The ping's chooser, where a middle-click asked for it: one button a
 *  kind, each in its glyph and colour, 1 to 3 pick one, and the engine's
 *  `cancel` closes it. */
function PingChooser({
    choice,
    onPick,
    onCancel,
}: {
    choice: PingChoice;
    onPick: (kind: PingKind) => void;
    onCancel: () => void;
}) {
    const opensBelow = choice.top < chooserHeight;
    //  The engine's `cancel` closes it before the map: it opens over it,
    //  inside the map's dialog.
    const chooserRef = useRef<HTMLDivElement>(null);
    //  Taken once while it shows, so a new callback keeps its place.
    const cancel = useEffectEvent(onCancel);
    useEffect(
        () => takeCancel(() => cancel(), { root: chooserRef.current }),
        [],
    );
    useEffect(() => {
        const onKeyDown = (event: KeyboardEvent) => {
            const kinds = [PingKind.Go, PingKind.Danger, PingKind.Defend];
            const index = ["Digit1", "Digit2", "Digit3"].indexOf(event.code);
            if (index < 0) return;
            onPick(kinds[index]);
            event.preventDefault();
            event.stopPropagation();
        };
        window.addEventListener("keydown", onKeyDown, true);
        return () => window.removeEventListener("keydown", onKeyDown, true);
    }, [onPick, onCancel]);
    return (
        <>
            <Stack
                ref={chooserRef}
                data-ping-chooser
                className={`hud-plate absolute -translate-x-1/2 ${opensBelow ? "" : "-translate-y-full"}`}
                style={{
                    //  Kept inside the screen: below the point near the top,
                    //  and in from the sides.
                    left: Math.min(
                        Math.max(choice.left, chooserHalfWidth),
                        window.innerWidth - chooserHalfWidth,
                    ),
                    top: opensBelow ? choice.top + 16 : choice.top - 16,
                    gap: formatHudLength(2),
                    padding: formatHudLength(6),
                }}
            >
                <Text
                    className="hud-label"
                    style={hudType(12, "var(--hud-ink-muted)")}
                >
                    Group ping
                </Text>
                <Row style={{ gap: formatHudLength(4) }}>
                    {[PingKind.Go, PingKind.Danger, PingKind.Defend].map(
                        (kind, index) => {
                            const look = pingLooks[kind];
                            return (
                                <Button
                                    key={kind}
                                    variant={ButtonVariant.Plain}
                                    onPress={() => onPick(kind)}
                                    className="rounded px-2 py-1 hover:bg-white/10"
                                >
                                    <Stack className="items-center gap-0.5">
                                        <svg
                                            width={24}
                                            height={24}
                                            viewBox="0 0 24 24"
                                            aria-hidden
                                        >
                                            <path
                                                d={look.glyph}
                                                style={{ fill: look.color }}
                                            />
                                        </svg>
                                        <Text
                                            className="hud-label"
                                            style={hudType(13, look.color)}
                                        >
                                            {`${index + 1} ${look.word}`}
                                        </Text>
                                    </Stack>
                                </Button>
                            );
                        },
                    )}
                </Row>
            </Stack>
        </>
    );
}

/** Presses the chosen mark's main action on E, and keeps that key from the
 *  world the map hides for as long as the map is open, its drawing and an
 *  empty choice included. Alt rides along, since free look holds it and the
 *  engine lets an action take a modifier the game binds; only the browser's
 *  own chords pass. ponytail: the interact's own key by its code, in a
 *  listener ahead of the engine's, since no engine setting rests one action
 *  behind a game's dialog whose other keys still play. */
function useMapInteract(isOpen: boolean) {
    useEffect(() => {
        if (!isOpen) return;
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.code !== "KeyE" || isKeyOwnedByUi(event)) return;
            if (event.ctrlKey || event.metaKey) return;
            event.preventDefault();
            event.stopImmediatePropagation();
            if (event.repeat) return;
            document
                .querySelector<HTMLButtonElement>("[data-map-card] .ll-action")
                ?.click();
        };
        window.addEventListener("keydown", onKeyDown, true);
        return () => window.removeEventListener("keydown", onKeyDown, true);
    }, [isOpen]);
}

/** The open map: the view, its layers, the reader's arrow, the valley
 *  card, the chosen mark's card and the keys. */
function MapContent({ image, homeGround }: MapContentProps) {
    const world = useWorld();
    const showsClaims = useMapScreen((state) => state.showsClaims);
    const readerId = useWorldRead(readReaderId);
    const picture = useWorldRead((world) => readMapPicture(world, readerId));
    const nightQuarter = useWorldRead(readNightQuarter);
    const time = useWorldRead(readMapTime);
    const place = useWorldRead(readReaderPlace);
    const { visibility, setVisible, reset } = useMapFilters({
        storageKey: mapFiltersKey,
        defaults: mapFilterDefaults,
    });
    const waypoint = useMapMarks((state) => state.waypoint);
    const trackedPlace = useObjectivePlace((state) => state.shown);
    const discoveredSiteIds =
        useTrait(usePlayer(), SiteDiscoveriesTrait)?.ids ?? noDiscoveries;
    const shownPings = useMapMarks((state) => state.pings);
    const viewRef = useRef<MapImageViewHandle>(null);
    //  The panels over the view, which its labels keep clear of.
    const panelRef = useRef<HTMLDivElement>(null);
    const legendRef = useRef<HTMLDivElement>(null);
    const scaleRef = useRef<HTMLDivElement>(null);
    const keysRef = useRef<HTMLDivElement>(null);
    const sideRef = useRef<HTMLDivElement>(null);
    //  Held in state, so a mark's card draws in it once it mounts.
    const [cardHost, setCardHost] = useState<HTMLDivElement | null>(null);
    const [selectedId, setSelectedId] = useState<string | null>(null);
    const details = useMemo(
        () => (homeGround ? [homeGround] : []),
        [homeGround],
    );
    const home = picture.lanterns.find((lantern) => lantern.isReaders) ?? null;
    const sites = useLandmarkSites();
    //  A burnt camp objective shows before discovery; a fort's waits on
    //  discovery.
    const objective =
        trackedPlace &&
        trackedPlace.place === StepPlace.Fort &&
        !sites.some(
            (site) =>
                discoveredSiteIds.includes(site.id) &&
                site.middle.x === trackedPlace.x &&
                site.middle.z === trackedPlace.z,
        )
            ? null
            : trackedPlace;
    const isRinging = picture.sieges.some((siege) => siege.isReaders);
    const bell = useWorldRead((world) =>
        readBellLine(world, readerId, isRinging),
    );
    //  The view the map opens on, read once as it opens: wide enough for
    //  the reader's home and the site they chose, their waypoint or the
    //  tracker's, or else the nearest landmark, the Pine among them.
    const [opening] = useState(() => {
        const { minX, minZ, maxX, maxZ } = image.bounds;
        const view = readOpeningView({
            map: {
                span: Math.min(maxX - minX, maxZ - minZ),
                middle: { x: (minX + maxX) / 2, z: (minZ + maxZ) / 2 },
            },
            reader: place ?? picture.pine,
            home,
            chosen: waypoint ?? objective,
            landmarks: [
                picture.pine,
                ...sites
                    .filter((site) =>
                        isLandmarkShown(site, {
                            discoveredSiteIds,
                            isCacheMarked: false,
                        }),
                    )
                    .map((site) => site.middle),
            ],
        });
        const zoom = (image.bounds.maxX - image.bounds.minX) / view.span;
        return {
            zoom: Math.min(mostZoom, Math.max(leastZoom, zoom)),
            center: view.center,
        };
    });
    const openingZoom = opening.zoom;
    const [viewCenter, setViewCenter] = useState(opening.center);
    const zoomRef = useRef(openingZoom);
    const [scale, setScale] = useState(0);
    const hasScale = scale > 0;
    const takePanel = useCallback((panel: HTMLDivElement | null) => {
        panelRef.current = panel;
        if (!panel) return;
        //  The dialog's opening focus, each time it shows, as its
        //  autofocus: a panel no key presses, so Space jumps and the keys
        //  walk under the map, where a button would take Space. Stack
        //  takes neither, and React writes no autofocus.
        panel.tabIndex = -1;
        panel.setAttribute("autofocus", "");
    }, []);
    const [labelFrame, setLabelFrame] = useState<
        Pick<MapLabelSpace, "width" | "height" | "covers">
    >({ width: 0, height: 0, covers: [] });
    useEffect(() => {
        const panel = panelRef.current;
        if (!panel) return;
        const plates = [legendRef, scaleRef, keysRef, sideRef].flatMap((ref) =>
            ref.current ? [ref.current] : [],
        );
        const readFrame = () => {
            const { left, top } = panel.getBoundingClientRect();
            const covers = plates.flatMap((plate) => {
                const box = plate.getBoundingClientRect();
                return box.width && box.height
                    ? [
                          {
                              left: box.left - left,
                              top: box.top - top,
                              right: box.right - left,
                              bottom: box.bottom - top,
                          },
                      ]
                    : [];
            });
            setLabelFrame({
                width: panel.clientWidth,
                height: panel.clientHeight,
                covers,
            });
        };
        readFrame();
        const observer = new ResizeObserver(readFrame);
        observer.observe(panel);
        for (const plate of plates) observer.observe(plate);
        return () => observer.disconnect();
    }, [hasScale]);
    const [glyphCovers, setGlyphCovers] = useState<readonly LabelCover[]>([]);
    useLayoutEffect(() => {
        const panel = panelRef.current;
        if (!panel) return;
        const view = panel.getBoundingClientRect();
        //  Read the drawn marks, including the edge-clamped ones. The map
        //  view already handles where a mark draws at this pan and zoom.
        const drawn = [...panel.querySelectorAll("[data-map-marker]")].flatMap(
            (mark) => {
                const box = mark.getBoundingClientRect();
                if (
                    !box.width ||
                    !box.height ||
                    box.right < view.left ||
                    box.left > view.right ||
                    box.bottom < view.top ||
                    box.top > view.bottom
                )
                    return [];
                return [
                    {
                        left: Math.floor(box.left - view.left),
                        right: Math.ceil(box.right - view.left),
                        top: Math.floor(box.top - view.top),
                        bottom: Math.ceil(box.bottom - view.top),
                    },
                ];
            },
        );
        setGlyphCovers((previous) =>
            previous.length === drawn.length &&
            previous.every((box, index) => {
                const next = drawn[index];
                return (
                    box.left === next.left &&
                    box.right === next.right &&
                    box.top === next.top &&
                    box.bottom === next.bottom
                );
            })
                ? previous
                : drawn,
        );
    });
    const chosenSite = sites.find(
        (site) => readSiteMarkId(site) === selectedId,
    );
    const labelSpace: MapLabelSpace = {
        ...labelFrame,
        covers: [...labelFrame.covers, ...glyphCovers],
        center: viewCenter,
        marks: [
            picture.pine,
            ...(place ? [place] : []),
            ...(chosenSite ? [chosenSite.middle] : []),
        ],
    };
    const fitWholeValley = () => {
        const panel = panelRef.current?.getBoundingClientRect();
        const keys = keysRef.current?.getBoundingClientRect();
        //  Leave the map rim a short gap above the keys, including a wrapped
        //  key bar on a phone. A portrait view often has the room already.
        const padding =
            panel && keys?.height
                ? Math.max(
                      0,
                      (Math.min(panel.width, panel.height) + panel.height) / 2 -
                          (keys.top - panel.top) +
                          12,
                  )
                : 0;
        viewRef.current?.fitBounds(image.bounds, { padding });
    };
    //  Each find plays the locating ring again.
    const [finds, setFinds] = useState(0);
    //  Center on me comes in to the opening zoom at least, so the reader's
    //  surroundings read at once.
    const centerOnReader = () => {
        if (!place) return;
        viewRef.current?.centerOn(
            place.x,
            place.z,
            Math.max(zoomRef.current, openingZoom),
        );
        setFinds((count) => count + 1);
    };
    const [choice, setChoice] = useState<PingChoice | null>(null);
    const cards = useMemo(
        () => ({ selectedId, host: cardHost }),
        [selectedId, cardHost],
    );
    const features = readValleyFeatures();
    const isNight = time?.isNight ?? false;
    const sendPing = (point: MapPoint, kind: PingKind) => {
        setChoice(null);
        void sendCommand(world, pings.commands.ping, {
            x: point.x,
            z: point.z,
            kind,
        });
    };
    const actions: MarkActions = {
        reader: place,
        readPoint: (point) => {
            const isSet = waypoint?.x === point.x && waypoint.z === point.z;
            return {
                //  A waypoint is where to go, so none past the stop; a ping
                //  marks the ground there too, such as a creature's. Nothing
                //  to offer past the map's edge.
                waypoint: isInsideStop(point.x, point.z)
                    ? {
                          isSet,
                          onPress: () =>
                              isSet
                                  ? useMapMarks.getState().clearWaypoint()
                                  : useMapMarks
                                        .getState()
                                        .setWaypoint(point.x, point.z),
                      }
                    : null,
                ping: isOnMap(point.x, point.z)
                    ? (kind) => sendPing(point, kind)
                    : null,
            };
        },
    };
    const onPress = (press: MapPressContext) => {
        if (press.button === MapPointerButton.Secondary) {
            //  A right-click on the waypoint clears it; anywhere else sets
            //  or moves it, as Rust's map marks on a right-click.
            if (press.markerIds.includes("waypoint"))
                useMapMarks.getState().clearWaypoint();
            else if (isInsideStop(press.x, press.z))
                useMapMarks.getState().setWaypoint(press.x, press.z);
        } else if (
            press.button === MapPointerButton.Middle &&
            isOnMap(press.x, press.z)
        ) {
            //  One menu at a time: a pinned card gives way to the chooser.
            viewRef.current?.selectMarker(null);
            setChoice({
                x: press.x,
                z: press.z,
                left: press.containerPoint.x,
                top: press.containerPoint.y,
            });
        } else setChoice(null);
    };
    //  The keys walk the character while the map is open, so a click on a
    //  button lets the focus go, and Space jumps rather than pressing it
    //  again; a key's own press, detail 0, keeps it.
    useEffect(() => {
        const letFocusGo = (event: MouseEvent) => {
            const focused = document.activeElement;
            if (event.detail > 0 && focused instanceof HTMLElement)
                focused.blur();
        };
        window.addEventListener("click", letFocusGo);
        return () => window.removeEventListener("click", letFocusGo);
    }, []);
    //  C finds the reader's mark again and R fits the whole valley. Both
    //  keys have an act of their own in play, so neither reaches it from the
    //  open map. E is the chosen mark's action, in `useMapInteract`, which
    //  holds it from the map's opening, before this view stands.
    useEffect(() => {
        const onKeyDown = (event: KeyboardEvent) => {
            if (isKeyOwnedByUi(event)) return;
            //  The browser's own chords, such as a reload or a copy.
            if (event.ctrlKey || event.metaKey || event.altKey) return;
            if (event.code === "KeyC") centerOnReader();
            else if (event.code === "KeyR") fitWholeValley();
            else return;
            event.preventDefault();
            //  Ahead of the game's own listeners, so R reloads nothing and C
            //  crouches nobody under the map.
            event.stopImmediatePropagation();
        };
        window.addEventListener("keydown", onKeyDown, { capture: true });
        return () =>
            window.removeEventListener("keydown", onKeyDown, {
                capture: true,
            });
    });
    return (
        <>
            <Stack data-map-panel ref={takePanel} className="absolute inset-0">
                <MapCardContext value={cards}>
                    <MapImageView
                        ref={viewRef}
                        image={image}
                        minZoom={leastZoom}
                        maxZoom={mostZoom}
                        defaultZoom={openingZoom}
                        defaultCenter={opening.center}
                        //  Find you must reach any place of the valley: bounded
                        //  by its edges, a wide screen held the view's middle
                        //  within 230 m of the Pine east and west.
                        constrainOnlyCenter
                        detailImages={details}
                        coveredBy={[legendRef, sideRef, scaleRef, keysRef]}
                        onPress={onPress}
                        onViewChange={setViewCenter}
                        onSelectionChange={setSelectedId}
                        label="The valley's map"
                        popupClassName="hud-plate !rounded-md !border-white/15 !bg-[#0b0d0b]/92"
                        className={`bg-[#070b0f] ${isRoundMap() ? roundGround : ""} [&_canvas[data-map-detail]]:[mask-image:linear-gradient(to_right,transparent,black_12%,black_88%,transparent),linear-gradient(to_bottom,transparent,black_12%,black_88%,transparent)] [&_canvas[data-map-detail]]:[mask-composite:intersect] [&_text]:font-[family-name:var(--hud-font)] [&_text]:font-[650] [&_text]:tracking-[0.06em] [&_text]:uppercase [&_text]:[font-stretch:75%] ${nightGrounds[nightQuarter] ?? ""}`}
                    >
                        <MapLayers
                            picture={picture}
                            paths={image.paths ?? []}
                            showsClaims={showsClaims}
                            visibility={visibility}
                            features={features}
                            waypoint={waypoint}
                            pings={shownPings}
                            actions={actions}
                            isNight={isNight}
                            labelSpace={labelSpace}
                            discoveredSiteIds={discoveredSiteIds}
                        />
                        {/*  A step at the home is the home's own mark, and a
                         step at a landmark its mark in the accent. */}
                        {objective && objective.place !== StepPlace.Home && (
                            <MapMarker
                                id="objective"
                                x={objective.x}
                                z={objective.z}
                                size={28}
                                label={placeNames[objective.place]}
                                labelPriority={objectivePriority}
                                clampToEdge
                                className={objectiveClass}
                            >
                                <svg
                                    viewBox="0 0 24 24"
                                    width="100%"
                                    height="100%"
                                >
                                    <PlaceBadge />
                                    <g transform="translate(4 4) scale(0.66)">
                                        <PlaceIcon place={objective.place} />
                                    </g>
                                </svg>
                            </MapMarker>
                        )}
                        <ZoomProbe zoomRef={zoomRef} />
                        <ScaleProbe onScale={setScale} />
                        {choice && (
                            <MapMarker x={choice.x} z={choice.z} size={18}>
                                <circle
                                    cx={9}
                                    cy={9}
                                    r={7}
                                    style={{
                                        fill: "none",
                                        stroke: "#f2f0e6",
                                        strokeWidth: 2,
                                    }}
                                />
                            </MapMarker>
                        )}
                        {/*  Drawn last, over every other mark, its label the
                         one no other displaces. */}
                        <MapEntityMarker
                            label="You"
                            labelPriority={readerPriority}
                            size={readerSize}
                            clampToEdge
                            className={readerClass}
                        >
                            <ReaderMark />
                            <LocatingRing key={finds} />
                        </MapEntityMarker>
                    </MapImageView>
                </MapCardContext>
                {scale > 0 && (
                    <ScaleBar ref={scaleRef} pixelsPerMetre={scale} />
                )}
                {choice && (
                    <PingChooser
                        choice={choice}
                        onPick={(kind) => sendPing(choice, kind)}
                        onCancel={() => setChoice(null)}
                    />
                )}
            </Stack>
            <MapFrame />
            <HitFlash />
            <Stack
                ref={legendRef}
                data-card-open={selectedId ? "" : undefined}
                className="ll-map-legend absolute"
                style={{ top: formatHudLength(32), left: formatHudLength(32) }}
            >
                <MapLegend
                    time={time?.words ?? null}
                    bell={bell}
                    home={
                        home && {
                            level: home.level,
                            metres: place
                                ? Math.hypot(home.x - place.x, home.z - place.z)
                                : null,
                        }
                    }
                    visibility={visibility}
                    setVisible={setVisible}
                    reset={reset}
                />
            </Stack>
            {/* The map covers the HUD's card, so an invitation waiting for
                the player stands here, above the chosen mark's card in one
                column, so neither covers the other. */}
            <Stack
                ref={sideRef}
                className="ll-map-side absolute items-end"
                style={{
                    top: formatHudLength(32),
                    right: formatHudLength(32),
                    gap: formatHudLength(12),
                }}
            >
                <InvitationPlate />
                <Stack ref={setCardHost} data-map-card>
                    {null}
                </Stack>
            </Stack>
            <Row
                ref={keysRef}
                gap={Gap.None}
                align={Align.Center}
                className="ll-map-keys absolute left-1/2 -translate-x-1/2"
                style={{ bottom: formatHudLength(32) }}
            >
                <KeyHint input={lanterns.actions.map} onPress={closeMap}>
                    Close
                </KeyHint>
                <KeyHint keyName="C" onPress={centerOnReader}>
                    Find you
                </KeyHint>
                <KeyHint keyName="R" onPress={fitWholeValley}>
                    Whole valley
                </KeyHint>
                <KeyHint
                    isPressed={showsClaims || undefined}
                    onPress={() =>
                        useMapScreen.setState((state) => ({
                            showsClaims: !state.showsClaims,
                        }))
                    }
                >
                    Claim view
                </KeyHint>
                <KeyHint keyName="Click">Pick a mark</KeyHint>
                <KeyHint keyName="Right-click">Waypoint here</KeyHint>
                <KeyHint keyName="Middle-click">Ping</KeyHint>
            </Row>
        </>
    );
}

/** Seconds a blow's flash over the open map takes to fade. */
const hitFlashSeconds = 0.7;

//  ponytail: the engine's damage feedback draws its arcs and its edge flash
//  in the canvas, which the map's dialog covers in the top layer, so the
//  map flashes its own edges. A feedback layer that can stand over a Modal
//  would lift it.
/** The danger red over an open screen's edges as a blow lands on the
 *  reader's character, so a player reading the map knows they are hit. */
export function HitFlash() {
    const world = useWorld();
    const flashRef = useRef<HTMLDivElement>(null);
    useEvent(DamageTakenEvent, ({ entity }) => {
        const flash = flashRef.current;
        if (!flash || !entity || entity !== readLocalCharacter(world)) return;
        //  Full at once, then clear over the flash's seconds, again at
        //  each blow.
        for (const running of flash.getAnimations?.() ?? []) running.cancel();
        flash.animate([{ opacity: 1 }, { opacity: 0 }], {
            duration: hitFlashSeconds * 1000,
            easing: "ease-out",
        });
    });
    return (
        // eslint-disable-next-line restricted/syntax -- an empty shade written through its ref, which Row's children cannot be
        <div
            ref={flashRef}
            aria-hidden
            data-map-hit
            className="pointer-events-none absolute inset-0 opacity-0 shadow-[inset_0_0_calc(var(--hud-unit)*140)_calc(var(--hud-unit)*24)_color-mix(in_srgb,var(--hud-danger)_75%,transparent)]"
        />
    );
}

/** The reader's mark's box in pixels, and its label's priority, over the
 *  Pine's, so no other name displaces "You". */
const readerSize = 60;
const readerPriority = 110;
//  The label and the edge's chevron in a pale violet, which reads on the
//  darkest ground where the mark's own violet would not.
const readerClass = "text-[#e9ddff]";

/** The reader's mark, the largest on the map and the one disc in the
 *  reader's colour: a violet disc in a light rim and a dark casing on a
 *  soft violet glow, a light arrow inside it that turns with the facing,
 *  and a faint wedge of the view ahead. Drawn in a 60 px box. */
function ReaderMark() {
    const middle = readerSize / 2;
    return (
        <>
            <path
                d={`M ${middle} ${middle} L 2 -22 A 58 58 0 0 1 58 -22 Z`}
                style={{ fill: readerColor, fillOpacity: 0.22 }}
            />
            <circle
                cx={middle}
                cy={middle}
                r={29}
                style={{ fill: readerColor, fillOpacity: 0.28 }}
            />
            <circle
                cx={middle}
                cy={middle}
                r={22}
                style={{ fill: "#0b0c0a", fillOpacity: 0.9 }}
            />
            <circle
                cx={middle}
                cy={middle}
                r={18.5}
                style={{
                    fill: readerColor,
                    stroke: "#ffffff",
                    strokeWidth: 3,
                }}
            />
            <path
                d="M 30 16 L 39.5 39 L 30 33.5 L 20.5 39 Z"
                style={{
                    fill: "#ffffff",
                    stroke: "#0b0c0a",
                    strokeWidth: 1.2,
                    strokeLinejoin: "round",
                }}
            />
        </>
    );
}

//  ponytail: the game draws the ring the engine's MapEntityMarker could own
//  as a locate prop, for every game's map; one game needs it so far.
/** A ring in the reader's colour that closes on their mark from five
 *  times its size and fades, once, as the map opens and at each find, so
 *  the eye goes to the mark before it reads the map. Mounted only while
 *  the map is open, so it costs nothing while the map is shut, and still
 *  for a player who asks for reduced motion. */
function LocatingRing() {
    const ringRef = useRef<SVGCircleElement>(null);
    useEffect(() => {
        const ring = ringRef.current;
        if (
            !ring ||
            window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
        )
            return;
        const running = ring.animate?.(
            [
                { transform: "scale(5)", opacity: 0 },
                { transform: "scale(2.2)", opacity: 1, offset: 0.45 },
                { transform: "scale(1)", opacity: 0 },
            ],
            {
                duration: locateSeconds * 1000,
                easing: "cubic-bezier(0.3, 0.6, 0.4, 1)",
                fill: "forwards",
            },
        );
        return () => running?.cancel();
    }, []);
    return (
        <circle
            ref={ringRef}
            data-map-locate
            cx={readerSize / 2}
            cy={readerSize / 2}
            r={23}
            style={{
                fill: "none",
                stroke: readerColor,
                strokeWidth: 3,
                opacity: 0,
                transformBox: "fill-box",
                transformOrigin: "center",
            }}
        />
    );
}

/** The open map over the ground that stood as it opened, the home's sharper
 *  ground as far as it was baked: the bake rests while the map shows, and
 *  what it bakes after waits for the next opening, so nothing sharpens on
 *  screen. */
function OpenMap({ image }: { image: MapImage }) {
    const world = useWorld();
    const [homeGround] = useState(() =>
        findHomeGround(world, readGroundSpot(world), readReaderPlace(world)),
    );
    return <MapContent image={image} homeGround={homeGround} />;
}

/** Where the reader's home stands, to the metre, or null for none. */
function readReaderHome(world: World): MapPoint | null {
    return readCompassPicture(world, readReaderId(world)).home;
}

/** The spot each world's sharper ground was last baked round. */
const groundSpots = new WeakMap<World, MapPoint>();

/** The spot the sharper ground follows now: the home, or before one the
 *  reader, as `followGroundSpot` keeps it. */
function readGroundSpot(world: World): MapPoint | null {
    const spot = followGroundSpot(groundSpots.get(world) ?? null, {
        home: readReaderHome(world),
        reader: readReaderPlace(world),
    });
    // eslint-disable-next-line replay/module-state -- the page's bake of the map's picture, which no room or replay reads
    if (spot) groundSpots.set(world, spot);
    return spot;
}

/** The map's screen: M opens and closes it, the Escape menu's Map row opens
 *  it, and its ground bakes while the page idles after the scene opens. */
export function MapScreen() {
    const world = useWorld();
    const isOpen = useMapScreen((state) => state.isOpen);
    const [image, setImage] = useState(findValleyMap);
    useMapInteract(isOpen);
    //  The engine's `cancel` closes the map; Escape opens the menu over it.
    useEffect(() => (isOpen ? takeCancel(closeMap) : undefined), [isOpen]);
    //  The map and the group's window each cover the play, so one opening
    //  shuts the other: a confirmation the window asks for, such as an
    //  accept that leaves a group, never waits behind the map.
    useEffect(
        () =>
            useGroupPanel.subscribe((state, was) => {
                if (state.isOpen && !was.isOpen) closeMap();
            }),
        [],
    );
    useEffect(() => {
        if (isOpen) useGroupPanel.setState({ isOpen: false });
        //  The map covers the group's cue, so I invites nobody under it.
        useGroupCue.setState({ isCovered: isOpen });
    }, [isOpen]);
    //  Opens through the opener the menu's Map row calls.
    useAction(lanterns.actions.map, {
        onPress: () =>
            useMapScreen.getState().isOpen
                ? useMapScreen.setState({ isOpen: false, showsClaims: false })
                : openMap(),
    });
    //  Once the ground stands, after the scene has settled, while idle; a
    //  ground still loading waits for the next try. One baked before the
    //  forest's crowns stood is baked again once they do, while the map is
    //  shut, so an open map's picture never changes under the reader.
    useEffect(() => {
        if (image && !isValleyMapBare()) return;
        let timer = 0;
        let idle: number | undefined;
        //  A bare valley looks for the crowns for as long as it stays bare,
        //  a read of one list every few seconds, so a forest planted late
        //  or a map held open still ends with them drawn.
        const tryBake = () => {
            idle = scheduleIdle(() => {
                const isReady = image
                    ? isValleyMapStale() && !useMapScreen.getState().isOpen
                    : isGroundReady(world);
                if (isReady) setImage(bakeValleyMap(world));
                else
                    timer = window.setTimeout(tryBake, bakeRetrySeconds * 1000);
            });
        };
        timer = window.setTimeout(tryBake, bakeAfterSeconds * 1000);
        return () => {
            window.clearTimeout(timer);
            if (idle !== undefined) cancelIdle(idle);
        };
    }, [image, world]);
    //  The ground round the home, or round the reader before one stands,
    //  baked in idle turns once the whole map stands, and again as the
    //  lantern moves or the reader walks off. It rests while the map shows
    //  and while a night the reader plays or watches is fought.
    useEffect(() => {
        if (!image) return;
        return keepHomeGround(
            world,
            () => readGroundSpot(world),
            () =>
                !useMapScreen.getState().isOpen &&
                !isNightNear(
                    world,
                    readReaderId(world),
                    readReaderPlace(world),
                ),
        );
    }, [image, world]);
    //  Opened before the idle bake, the map bakes at once, once the ground
    //  stands.
    useEffect(() => {
        if (isOpen && !image && isGroundReady(world))
            setImage(bakeValleyMap(world));
    }, [isOpen, image, world]);
    return (
        <Modal
            open={isOpen}
            title="The valley's map"
            variant={ModalVariant.Bare}
            onClose={closeMap}
            dialogClassName="!inset-0 !m-0 !h-dvh !max-h-none !w-screen !max-w-none !bg-[#070b0f] !p-0 backdrop:bg-[#070b0f]"
            className="ll-map-modal relative size-full"
        >
            {isOpen && image && <OpenMap image={image} />}
            {/* While the map draws, an invitation stands where the
                open map's column holds it. */}
            {isOpen && !image && (
                <Stack
                    className="absolute items-end"
                    style={{
                        top: formatHudLength(32),
                        right: formatHudLength(32),
                    }}
                >
                    <InvitationPlate />
                </Stack>
            )}
            {isOpen && !image && (
                <Stack
                    align={Align.Center}
                    className="m-auto"
                    style={{ gap: formatHudLength(16) }}
                >
                    <Text className="hud-label" style={hudType(16)}>
                        Drawing the valley's map
                    </Text>
                    {/* A touch screen's way out while it draws, its
                        HUD's map button under the map. */}
                    <KeyHint input={lanterns.actions.map} onPress={closeMap}>
                        Close
                    </KeyHint>
                </Stack>
            )}
        </Modal>
    );
}
