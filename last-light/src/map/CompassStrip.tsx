import {
    Compass,
    CompassMarker,
    Hud,
    Panel,
    Slot,
    TransformTrait,
    useCharacter,
    useWorldRead,
} from "@spawnite/engine";
import { measureLength, readUnixSeconds } from "@spawnite/engine/core";
import { isCacheShown, readCacheTakenAt } from "../landmarks/cache";
import { useObjectivePlace, type ObjectivePlace } from "../hud/objectivePlaces";
import { KnockedOutBadge, knockedOutClass } from "../hud/KnockedOutBadge";
import { objectiveClass, PlaceIcon } from "../hud/placeLooks";
import { StepPlace } from "../hud/stepPlace";
import { siteGlyphs } from "../landmarks/glyph";
import {
    isSiteMarked,
    isSiteOnMap,
    readLandmarkSites,
    SiteKind,
    type LandmarkSite,
} from "../landmarks/sites";
import { gameValley } from "../lantern/valley";
import { HomeGlyph } from "./mapGlyphs";
import { pineGlyph } from "./MapLayers";
import { readPineNotice } from "../pine/notice";
import { signalTextClass, useShownSignals } from "./SignalLook";
import { pingLooks, useMapMarks, waypointGlyph } from "./mapMarks";
import { readCompassPicture, readReaderId } from "./mapPicture";
import { useMapScreen } from "./MapScreen";
import { useLandmarkSites } from "../landmarks/useLandmarkSites";

//  Last Light's compass at the top centre, over the day's track, as Arc
//  Raiders stands its raid clock under its compass: the objective's place,
//  the waypoint and the home with their distance, the Pine while its
//  event runs (B-12), each signalled site from anywhere, the Deep's landmarks,
//  the group's live pings and its members, each in the glyph the map and
//  the world give it, and a knocked-out member as the party row's badge
//  with the way to them. No
//  creature, no stranger's light and no sound rides on it, so the dark
//  keeps what it hides.

/** Whether the page's address turns the compass off, `?compass=off`, so
 *  a profile prices it as a pair: `--query compass=off --query compass=on`. */
const isTurnedOff =
    typeof window !== "undefined" &&
    new URLSearchParams(window.location.search).get("compass") === "off";

/** The compass strip, unless the address turns it off. The open map
 *  shows every bearing itself, so the strip gives way while it shows. */
export function CompassStrip() {
    const isMapOpen = useMapScreen((state) => state.isOpen);
    return isTurnedOff || isMapOpen ? null : <ReaderCompass />;
}

/** Metres from the reader a marked guarded site rides the strip within, a
 *  working or a fort: one bearing among the few round the reader, so the
 *  first trip's post and fort never stack as one mark from home. The road posts
 *  ride it always, and the tracker's objective has its own mark. */
export const siteCompassReach = 200;

/** Whether `site` rides the strip for a reader at `at`, the zone's cache
 *  whether it shows, `isCacheMarked`. */
function isOnStrip(
    site: LandmarkSite,
    at: { x: number; z: number } | null,
    isCacheMarked: boolean,
) {
    //  None off the map the rules read, as the yards stand none there.
    if (!isSiteOnMap(site, gameValley.halfSize)) return false;
    if (!isSiteMarked(site)) return false;
    if (site.kind === SiteKind.RoadPost) return true;
    //  The cache rides it from anywhere while it shows, its appointment.
    if (site.kind === SiteKind.PvpCache) return isCacheMarked;
    return (
        !!at &&
        measureLength(at.x - site.middle.x, at.z - site.middle.z) <=
            siteCompassReach
    );
}

/** Whether `site` is where the tracker's objective points, which its own
 *  mark carries, so the site's mark gives way to it. */
function isObjectiveSite(
    objective: ObjectivePlace | null,
    site: LandmarkSite,
): boolean {
    return (
        !!objective &&
        objective.place !== StepPlace.Home &&
        objective.place !== StepPlace.Wood &&
        objective.place !== StepPlace.Pine &&
        objective.x === site.middle.x &&
        objective.z === site.middle.z
    );
}

/** Shrinks a 24-unit glyph about its middle. In the transform itself, since
 *  React's types name no `transformOrigin` on an SVG element. */
const glyphShrink = "translate(12 12) scale(0.85) translate(-12 -12)";

//  ponytail: the engine's Compass writes its heading's degrees into a box
//  sized by its text, so each new degree lays out the page round it; the
//  game sizes the box and contains it. The engine's own heading would lift
//  it for every game's compass.
/** The heading's box at its own size, contained, so a new degree lays out
 *  nothing past it: 0.13 ms of layout a write, 0.035 ms contained (a
 *  forced layout per write on the valley's page, 2026-11-25). */
const headingContained =
    "[&_[data-part=heading]]:[contain:strict] [&_[data-part=heading]]:w-[calc(var(--hud-unit)*58)] [&_[data-part=heading]]:h-[calc(var(--hud-unit)*19.2)]";

/** The compass strip with the reader's marks on it. */
function ReaderCompass() {
    const readerId = useWorldRead(readReaderId);
    const picture = useWorldRead((world) =>
        readCompassPicture(world, readerId),
    );
    const waypoint = useMapMarks((state) => state.waypoint);
    const shownPings = useMapMarks((state) => state.pings);
    const objective = useObjectivePlace((state) => state.shown);
    const pineNotice = useWorldRead(readPineNotice);
    const shownSignals = useShownSignals();
    const signalled = new Set(shownSignals.map(({ site }) => site.id));
    const character = useCharacter();
    //  The ids of the sites on the strip, one string, so a step that moves
    //  none on or off it draws nothing again.
    const shownIds = useWorldRead((read) => {
        const feet = character?.get(TransformTrait)?.position ?? null;
        const isCacheMarked = isCacheShown(
            readCacheTakenAt(read),
            readUnixSeconds(read),
        );
        return readLandmarkSites(read)
            .filter((site) => isOnStrip(site, feet, isCacheMarked))
            .map((site) => site.id)
            .join(",");
    });
    const allSites = useLandmarkSites();
    //  A signalled site rides as its signal's mark alone.
    const sites = allSites.filter(
        (site) =>
            shownIds.split(",").includes(site.id) && !signalled.has(site.id),
    );
    //  A step at the home is the home's own mark, in the accent the map
    //  gives the reader's home, rather than a second mark on its bearing.
    const isHomeObjective = objective?.place === StepPlace.Home;
    return (
        <Hud>
            <Panel slot={Slot.Top} order={-2}>
                <Compass width={520} className={headingContained}>
                    {picture.members
                        .filter((member) => !member.isKnockedOut)
                        .map((member) => (
                            <CompassMarker
                                key={member.id}
                                id={`member-${member.id}`}
                                x={member.x}
                                z={member.z}
                                size={13}
                            >
                                <g transform="scale(0.8125)">
                                    <path
                                        d={member.look.shape}
                                        style={{
                                            fill: member.look.color,
                                            stroke: "#0b0c0a",
                                            strokeWidth: 1.5,
                                        }}
                                    />
                                </g>
                            </CompassMarker>
                        ))}
                    {picture.home && (
                        <CompassMarker
                            id="home"
                            x={picture.home.x}
                            z={picture.home.z}
                            size={24}
                            showDistance
                            clampToEdge
                            className={objectiveClass}
                        >
                            <g transform={glyphShrink}>
                                <HomeGlyph
                                    lantern={picture.home}
                                    color="currentColor"
                                    isOwn
                                />
                            </g>
                        </CompassMarker>
                    )}
                    {sites.map((site) =>
                        isObjectiveSite(objective, site) ? null : (
                            <CompassMarker
                                key={site.id}
                                id={`landmark-${site.id}`}
                                x={site.middle.x}
                                z={site.middle.z}
                                size={18}
                                className="text-[#d9dccf]"
                            >
                                <path
                                    d={siteGlyphs[site.kind]}
                                    transform="scale(0.75)"
                                    style={{
                                        fill: "currentColor",
                                        stroke: "#0b0c0a",
                                        strokeWidth: 1.2,
                                    }}
                                />
                            </CompassMarker>
                        ),
                    )}
                    {pineNotice && (
                        <CompassMarker
                            id="pine-event"
                            x={pineNotice.x}
                            z={pineNotice.z}
                            size={24}
                            showDistance
                            clampToEdge
                            className="text-[var(--hud-danger)]"
                        >
                            {/*  The map's Pine in its red ring, set low in
                                 its box so the heading's caret, which ends
                                 3 units into it, stays clear of the ring. */}
                            <g transform="translate(12 16) scale(0.45) translate(-21 -21)">
                                <circle
                                    cx={21}
                                    cy={21}
                                    r={20}
                                    style={{
                                        fill: "#0d120e",
                                        fillOpacity: 0.85,
                                        stroke: "currentColor",
                                        strokeWidth: 4,
                                    }}
                                />
                                <path
                                    d={pineGlyph}
                                    style={{ fill: "#f2cf6b" }}
                                />
                            </g>
                            {/*  The countdown or the wave beside it (B-12). */}
                            <text
                                x={24}
                                y={20}
                                className="hud-number"
                                style={{
                                    fontSize: 11,
                                    fill: "currentColor",
                                    stroke: "#0b0c0a",
                                    strokeWidth: 2.5,
                                    paintOrder: "stroke",
                                }}
                            >
                                {pineNotice.brief}
                            </text>
                        </CompassMarker>
                    )}
                    {shownSignals.map(({ site, left }) => (
                        <CompassMarker
                            key={`signal-${site.id}`}
                            id={`signal-${site.id}`}
                            x={site.middle.x}
                            z={site.middle.z}
                            size={24}
                            showDistance
                            clampToEdge
                            className={signalTextClass}
                        >
                            {/*  The site's glyph in the flare's ring, set low
                                 as the Pine event's is, its countdown
                                 beside it (B-12). */}
                            <g transform="translate(12 16) scale(0.45) translate(-21 -21)">
                                <circle
                                    cx={21}
                                    cy={21}
                                    r={20}
                                    style={{
                                        fill: "#0d120e",
                                        fillOpacity: 0.85,
                                        stroke: "currentColor",
                                        strokeWidth: 4,
                                    }}
                                />
                                <path
                                    d={siteGlyphs[site.kind]}
                                    transform="translate(7 7) scale(1.17)"
                                    style={{ fill: "currentColor" }}
                                />
                            </g>
                            <text
                                x={24}
                                y={20}
                                className="hud-number"
                                style={{
                                    fontSize: 11,
                                    fill: "currentColor",
                                    stroke: "#0b0c0a",
                                    strokeWidth: 2.5,
                                    paintOrder: "stroke",
                                }}
                            >
                                {left}
                            </text>
                        </CompassMarker>
                    ))}
                    {objective && !isHomeObjective && (
                        <CompassMarker
                            id="objective"
                            x={objective.x}
                            z={objective.z}
                            size={24}
                            showDistance
                            clampToEdge
                            className={objectiveClass}
                        >
                            <g transform={glyphShrink}>
                                <PlaceIcon place={objective.place} />
                            </g>
                        </CompassMarker>
                    )}
                    {shownPings.map((ping) => {
                        const look = pingLooks[ping.kind];
                        return (
                            <CompassMarker
                                key={ping.sender}
                                id={`ping-${ping.sender}`}
                                x={ping.x}
                                z={ping.z}
                                size={18}
                                clampToEdge
                                className={look.textClass}
                            >
                                <path
                                    d={look.glyph}
                                    transform="scale(0.75)"
                                    style={{ fill: look.color }}
                                />
                            </CompassMarker>
                        );
                    })}
                    {waypoint && (
                        <CompassMarker
                            id="waypoint"
                            x={waypoint.x}
                            z={waypoint.z}
                            size={18}
                            showDistance
                            clampToEdge
                            className="text-[#f2f0e6]"
                        >
                            <path
                                d={waypointGlyph}
                                transform="scale(0.75)"
                                style={{
                                    fill: "#f2f0e6",
                                    stroke: "#0b0c0a",
                                    strokeWidth: 1.5,
                                }}
                            />
                        </CompassMarker>
                    )}
                    {/*  A knocked-out member last, so the party row's badge
                         and the way to them draw over a mark on the same
                         bearing, such as the home's. */}
                    {picture.members
                        .filter((member) => member.isKnockedOut)
                        .map((member) => (
                            <CompassMarker
                                key={member.id}
                                id={`member-${member.id}`}
                                x={member.x}
                                z={member.z}
                                size={20}
                                showDistance
                                clampToEdge
                                className={knockedOutClass}
                            >
                                <KnockedOutBadge size={20} />
                            </CompassMarker>
                        ))}
                </Compass>
            </Panel>
        </Hud>
    );
}
