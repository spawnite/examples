import {
    Hud,
    Text,
    useControlled,
    useQuery,
    useTrait,
    useWorld,
    useWorldRead,
} from "@spawnite/engine";
import { readGameSeconds, readTrait, type World } from "@spawnite/engine/core";
import { Gap, Row, Stack } from "@spawnite/ui";
import { useEffect, useMemo, useRef } from "react";
import { balls } from "../../ball/balls";
import { readLocalSet, SetState } from "../../ball/set";
import { CarTrait } from "../../car/car";
import {
    PracticeActivity,
    readPracticeActivity,
} from "../../practice/activity";
import { tuningDefaults } from "../../tuning/defaults";
import { readTuning, TuningTrait } from "../../tuning/tuning";
import { easeShare, GaugeState, readGaugeState } from "../gauge";
import { useHudClass } from "../hudClass";
import { InputGlyph } from "../kit/glyphs";
import { readLocalMatch } from "./localMatch";
import {
    readBoostSegments,
    readSetKey,
    readSetRimSeconds,
    SetKeyState,
} from "./matchMarks";

//  The bottom right: the set key's tag, then two leaning strips, lift as
//  one ice bar over boost as ten gold segments, with no numerals. The bars
//  are written through refs each frame they move, so the plate renders React
//  only when the set key's state changes.

/** Boost's segments, and a key for each. */
const boostSegments = 10;
const segmentKeys = Array.from(
    { length: boostSegments },
    (_, index) => `segment-${index}`,
);

/** The elements the frame writes. */
export interface MeterParts {
    root: HTMLDivElement | null;
    segments: (HTMLDivElement | null)[];
    lift: HTMLDivElement | null;
}

/** The set key as the plate draws it, or null where it is hidden. */
export interface SetKeyShown {
    state: SetKeyState;
    /** The share of the cooldown still to go, 0 to 1. */
    left: number;
    cooldownSeconds: number;
}

export interface MeterPlateProps {
    /** Each bar's share, 0 to 1. */
    boost: number;
    lift: number;
    setKey: SetKeyShown | null;
    /** The elements the live plate writes each frame. */
    parts?: MeterParts;
}

export function MeterPlate({ boost, lift, setKey, parts }: MeterPlateProps) {
    const fills = readBoostSegments(boost, boostSegments);
    const isEmpty = readGaugeState(boost) === GaugeState.Empty;
    return (
        <Row
            ref={(element) => {
                if (parts) parts.root = element;
            }}
            gap={Gap.None}
            className={`ss-meters${isEmpty ? " is-empty-boost" : ""}`}
        >
            {setKey && <SetKey {...setKey} />}
            <Text as="div" className="ss-bars">
                <Text as="div" className="ss-meter ss-meter-lift">
                    <MeterMark path="M2.5 10.2 10 3.2l7.5 7M2.5 17.4 10 10.4l7.5 7" />
                    <Text className="ss-label">LIFT</Text>
                    <Stack gap={Gap.None} className="ss-track ss-track-lift">
                        <Stack
                            ref={(element) => {
                                if (parts) parts.lift = element;
                            }}
                            gap={Gap.None}
                            className="ss-lift-fill"
                            style={{ scale: `${lift} 1` }}
                        >
                            {null}
                        </Stack>
                    </Stack>
                </Text>
                <Text as="div" className="ss-meter ss-meter-boost">
                    <MeterMark path="M2.8 2.5 9.6 10l-6.8 7.5M10.2 2.5 17 10l-6.8 7.5" />
                    <Text className="ss-label">BOOST</Text>
                    <Row gap={Gap.None} className="ss-track ss-track-boost">
                        {segmentKeys.map((key, index) => (
                            <Stack
                                key={key}
                                ref={(element) => {
                                    if (parts) parts.segments[index] = element;
                                }}
                                gap={Gap.None}
                                className="ss-boost-seg"
                                style={
                                    {
                                        "--fill": `${((fills[index] ?? 0) * 100).toFixed(1)}%`,
                                    } as object
                                }
                            >
                                {null}
                            </Stack>
                        ))}
                    </Row>
                </Text>
            </Text>
        </Row>
    );
}

/** A strip's double chevron: up for lift, forward for boost. */
function MeterMark({ path }: { path: string }) {
    return (
        <svg
            className="ss-meter-mark"
            viewBox="0 0 20 20"
            fill="none"
            strokeWidth="3.2"
            aria-hidden="true"
        >
            <path d={path} />
        </svg>
    );
}

const setKeyClass: Record<SetKeyState, string> = {
    [SetKeyState.Ready]: "is-ready",
    [SetKeyState.Cooling]: "is-cooling",
    [SetKeyState.Locked]: "is-locked",
};

// ponytail: use CooldownRim again when it can draw without gradients.
// A wide binding stretches a fixed viewBox, distorting the stroke or
// cutting the dash short. Trace the key's own outline at its actual size
// on resize, starting at the top centre. SVG runs the sweep between
// resizes.
function fitSetRim(rim: SVGSVGElement | null) {
    if (!rim) return;
    const observer = new ResizeObserver(([entry]) => {
        const { width: w, height: h } = entry.contentRect;
        const key = rim.parentElement?.querySelector("kbd");
        const corners = key && getComputedStyle(key);
        const style = getComputedStyle(rim);
        const em = Number.parseFloat(style.fontSize);
        // The stroke's middle runs half its width inside the key's corner. A
        // d-pad's cross has none, so its rim takes a key cap's.
        const inset = Number.parseFloat(style.strokeWidth) / 2 || 1;
        const read = (corner = "") => {
            const radius = corner.endsWith("%")
                ? Math.min(w, h) / 2
                : Number.parseFloat(corner) - inset;
            return Math.min(radius > 0 ? radius : 0.3 * em, w / 2, h / 2);
        };
        const top = read(corners?.borderTopLeftRadius);
        const bottom = read(corners?.borderBottomLeftRadius);
        const outline = [
            `M${w / 2} 0 H${w - top} A${top} ${top} 0 0 1 ${w} ${top}`,
            `V${h - bottom} A${bottom} ${bottom} 0 0 1 ${w - bottom} ${h}`,
            `H${bottom} A${bottom} ${bottom} 0 0 1 0 ${h - bottom}`,
            `V${top} A${top} ${top} 0 0 1 ${top} 0 Z`,
        ].join(" ");
        for (const path of rim.querySelectorAll("path"))
            path.setAttribute("d", outline);
    });
    observer.observe(rim);
    return () => observer.disconnect();
}

/** The set key: its binding in an outline with SET beside it, ready,
 *  cooling with the outline filling clockwise, or dimmed while unavailable,
 *  its outline filling the same way while the cooldown runs beneath the
 *  lock. One cooldown keeps one rim, so a lock that ends mid-sweep neither
 *  restarts nor replays it. */
function SetKey({ state, left, cooldownSeconds }: SetKeyShown) {
    const hasRim = state !== SetKeyState.Ready && left > 0;
    return (
        <Text
            as="div"
            className={`ss-setkey ${setKeyClass[state]}${hasRim ? " has-rim" : ""}`}
        >
            <Text as="div" className="ss-setkey-cap">
                <InputGlyph input={balls.actions.set} />
                {hasRim && (
                    <svg
                        key={`${left}:${cooldownSeconds}`}
                        className="ss-setkey-rim"
                        aria-hidden="true"
                        ref={fitSetRim}
                        fill="none"
                    >
                        <path stroke="rgb(255 255 255 / 20%)" />
                        <path
                            pathLength="1"
                            stroke="rgb(243 245 249 / 92%)"
                            strokeDasharray="1"
                            strokeDashoffset={left}
                        >
                            <animate
                                attributeName="stroke-dashoffset"
                                from={left}
                                to="0"
                                dur={`${left * cooldownSeconds}s`}
                                fill="freeze"
                            />
                        </path>
                    </svg>
                )}
                {state === SetKeyState.Locked && (
                    <Text className="sr-only">Locked out</Text>
                )}
            </Text>
            <Text className="ss-label">SET</Text>
        </Text>
    );
}

/** The set key's state and the second its cooldown ends, as one string,
 *  so the plate renders once a change: hidden in the flight course. The
 *  end rides along while the key is locked too, since a set locks the key
 *  for its possession and cools after it, and the rim's span is read as
 *  the end first shows. */
export function readSetShown(world: World): string {
    if (readPracticeActivity(world).activity === PracticeActivity.FlightCourse)
        return "hidden";
    const match = readLocalMatch(world);
    const local = readLocalSet(world);
    if (!local) return "hidden";
    const key = match
        ? match.setKey
        : readSetKey({
              isSpent: local.state === SetState.Spent,
              secondsLeft: local.secondsLeft,
              cooldownSeconds: readTuning(world).setCooldownSeconds,
              isLockedOut: false,
          });
    return local.readyAtSeconds > readGameSeconds(world)
        ? `${key.state}|${local.readyAtSeconds.toFixed(1)}`
        : key.state;
}

/** The player's plate, while the player drives a car. */
export function MeterHud() {
    const world = useWorld();
    const [car] = useControlled(CarTrait);
    const tuning =
        useTrait(useQuery(TuningTrait)[0], TuningTrait) ?? tuningDefaults;
    const barsRef = useRef(tuning);
    barsRef.current = tuning;
    const parts = useRef<MeterParts>({
        root: null,
        segments: [],
        lift: null,
    }).current;
    const hudClass = useHudClass();
    const shown = useWorldRead(readSetShown);

    useEffect(() => {
        if (!car) return;
        let boost = -1;
        let lift = -1;
        let last = performance.now();
        let request = requestAnimationFrame(function draw(now) {
            //  A frame after a long gap, such as a tab that slept, eases
            //  over a quarter second at most.
            const deltaSeconds = Math.min(0.25, (now - last) / 1000);
            last = now;
            const state = readTrait(car, CarTrait);
            if (state) {
                const tuning = barsRef.current;
                const isUnlimited = tuning.boostUnlimited === 1;
                const boostShare = isUnlimited
                    ? 1
                    : state.boostLeftSeconds / tuning.boostSeconds;
                const liftShare = isUnlimited
                    ? 1
                    : state.liftLeftSeconds / tuning.liftSeconds;
                const nextBoost =
                    boost < 0
                        ? boostShare
                        : easeShare(boost, boostShare, deltaSeconds);
                const nextLift =
                    lift < 0
                        ? liftShare
                        : easeShare(lift, liftShare, deltaSeconds);
                if (nextBoost !== boost) writeBoost(parts, nextBoost);
                if (nextLift !== lift && parts.lift)
                    parts.lift.style.scale = `${Math.min(1, Math.max(0, nextLift))} 1`;
                boost = nextBoost;
                lift = nextLift;
            }
            request = requestAnimationFrame(draw);
        });
        return () => cancelAnimationFrame(request);
    }, [car, parts]);

    const [state, readyAt] = shown.split("|");
    //  The span and the share to go are read once a cooldown, as it first
    //  shows, locked or cooling: a whiff's shorter cooldown would otherwise
    //  start its rim three quarters full, and a lock that ends mid-sweep
    //  would restart it.
    const { setCooldownSeconds, setWhiffSeconds } = tuning;
    const rim = useMemo(() => {
        if (readyAt === undefined)
            return { left: 0, seconds: setCooldownSeconds };
        const secondsLeft = Number(readyAt) - readGameSeconds(world);
        const seconds = readSetRimSeconds(secondsLeft, {
            setCooldownSeconds,
            setWhiffSeconds,
        });
        return {
            left: Math.min(1, Math.max(0, secondsLeft / seconds)),
            seconds,
        };
    }, [readyAt, world, setCooldownSeconds, setWhiffSeconds]);
    if (!car) return null;
    const setKey: SetKeyShown | null =
        state === "hidden"
            ? null
            : {
                  state: state as SetKeyState,
                  left: rim.left,
                  cooldownSeconds: rim.seconds,
              };
    return (
        //  In the HUD's own layer: the court mounts the plate among its
        //  views, inside the canvas.
        <Hud>
            <Text as="div" className={`${hudClass} ss-match-frame`}>
                <MeterPlate boost={1} lift={1} setKey={setKey} parts={parts} />
            </Text>
        </Hud>
    );
}

/** Writes boost's segments and the empty track's mark for `share`. */
function writeBoost(parts: MeterParts, share: number) {
    const fills = readBoostSegments(share, boostSegments);
    parts.segments.forEach((segment, index) => {
        const fill = fills[index] ?? 0;
        if (!segment) return;
        segment.style.setProperty("--fill", `${(fill * 100).toFixed(1)}%`);
    });
    parts.root?.classList.toggle(
        "is-empty-boost",
        readGaugeState(share) === GaugeState.Empty,
    );
}
