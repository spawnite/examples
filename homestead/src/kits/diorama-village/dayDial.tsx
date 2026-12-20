import { Image, Row, Text, useWorldRead } from "@spawnite/engine";
import { findTimeOfDay, type World } from "@spawnite/engine/core";
import { useEffect, useMemo, useState } from "react";

//  Stardew Valley's corner clock shows the date and the time beside the
//  day's weather icon, its digits always shown. A dial here carries the sun
//  over its sky by day and the moon by night, with the weather drawn in the
//  same sky, so one picture reads the hour and the weather at a glance, and
//  keeps its digits for a hover or a tap.

/** What crosses a `DayDial`'s sky. */
export enum DialBody {
    Sun = "sun",
    Moon = "moon",
}

/** The hours a `DayDial`'s sun rises and sets at. */
export interface DialDayOptions {
    /** The hour the sun rises at the dial's left edge, and the moon sets. */
    dawnHour: number;
    /** The hour the sun sets at the dial's right edge, and the moon rises. */
    duskHour: number;
}

/** What crosses the dial at `hour`, and how far over its arc, from 0 at
 *  its rise to 1 at its set. */
export function readDialBody(
    hour: number,
    { dawnHour, duskHour }: DialDayOptions,
) {
    const isDay = hour >= dawnHour && hour < duskHour;
    const [from, to] = isDay ? [dawnHour, duskHour] : [duskHour, dawnHour + 24];
    const at = hour < from ? hour + 24 : hour;
    return {
        body: isDay ? DialBody.Sun : DialBody.Moon,
        share: (at - from) / (to - from),
    };
}

/** The weather a `DayDial` draws in its sky. */
export enum DialWeather {
    Clear = "clear",
    Rain = "rain",
    Snow = "snow",
}

/** A picture on a `DayDial`, with what it shows for a screen reader. */
export interface DialPicture {
    image: string;
    label: string;
}

/** What `DayDial` takes. */
export interface DayDialProps extends DialDayOptions {
    /** The hour of the day, as `useDayHour` reads it. */
    hour: number;
    /** The weather drawn in the dial's sky.
     *  @defaultValue `DialWeather.Clear` */
    weather?: DialWeather | `${DialWeather}`;
    /** A picture that pulses on the dial while it is given, such as a bed
     *  from bedtime. */
    badge?: DialPicture;
    /** Classes on the dial, such as a size in place of its 56 px. */
    className?: string;
    /** Classes merged over the digits' own, which stand under the dial,
     *  such as ones that stand them over its face where a plate lies under
     *  it. */
    digitsClassName?: string;
}

/** Seconds a tap shows the digits for. */
const tapSeconds = 3;

/** `hour` in the player's own clock's digits, to the ten minutes, as
 *  Stardew Valley's clock steps. */
function formatHour(hour: number) {
    const minutes = Math.floor(hour * 6) * 10;
    return new Date(2000, 0, 1, 0, minutes).toLocaleTimeString(undefined, {
        hour: "numeric",
        minute: "2-digit",
    });
}

/** Each weather's sky, by day and by night, and its cloud. */
const skies: Record<
    `${DialWeather}`,
    { day: string; night: string; cloud?: [string, string] }
> = {
    [DialWeather.Clear]: { day: "#8cc8e8", night: "#24305a" },
    [DialWeather.Rain]: {
        day: "#8e9caa",
        night: "#262c3c",
        cloud: ["#5f6b78", "#3a4152"],
    },
    [DialWeather.Snow]: {
        day: "#c3d0dc",
        night: "#34405a",
        cloud: ["#e4e9ef", "#7d889c"],
    },
};

//  The dial stands 56 px wide on the screen, so a streak or a flake is a
//  few thick marks, drawn twice a period apart so the fall loops; the
//  picture's own style stops them under prefers-reduced-motion.
const fall = `<style>@keyframes r{to{transform:translate(-3px,12px)}}@keyframes s{50%{transform:translate(1.5px,8px)}to{transform:translate(0,16px)}}.r{animation:r .9s linear infinite}.s{animation:s 3s linear infinite}@media (prefers-reduced-motion:reduce){.r,.s{animation:none}}</style>`;
const streaks = [
    [11, 13],
    [27, 10],
    [37, 21],
    [19, 26],
]
    .flatMap(([x, y]) => [
        [x, y],
        [x + 3, y - 12],
    ])
    .map(([x, y]) => `M${x} ${y} l-2 6`)
    .join(" ");
const flakes = [
    [12, 13],
    [30, 9],
    [37, 24],
    [21, 28],
]
    .flatMap(([x, y]) => [
        [x, y],
        [x, y - 16],
    ])
    .map(([x, y]) => `<circle cx="${x}" cy="${y}" r="1.8"/>`)
    .join("");

/** The dial's face: a disc of sky over a hill, `body` `share` of the way
 *  over its arc, `weather` drawn in the sky, under a straw rim, in a 48
 *  by 48 box. Rain greys the sky under a cloud and falls in streaks across
 *  the disc; snow pales it, falls in flakes and lies on the hill's crest. */
function drawDialFace(
    body: DialBody,
    share: number,
    weather: `${DialWeather}`,
) {
    const isSun = body === DialBody.Sun;
    const x = 24 - 15 * Math.cos(Math.PI * share);
    const y = 29 - 15 * Math.sin(Math.PI * share);
    const { day, night, cloud } = skies[weather];
    const sky = isSun ? day : night;
    const stars =
        isSun || weather !== DialWeather.Clear
            ? ""
            : `<g fill="#fff1cf"><circle cx="13" cy="15" r="1"/><circle cx="33" cy="11" r="0.8"/><circle cx="38" cy="21" r="1"/></g>`;
    //  The night's sky over the moon's side leaves a crescent.
    const shade = isSun
        ? ""
        : `<circle cx="${x + 2.6}" cy="${y - 1.6}" r="4.2" fill="${sky}"/>`;
    //  A veil over the whole sky dims the sun or the moon behind the cloud.
    const overcast = cloud
        ? `<rect width="48" height="48" fill="${cloud[isSun ? 0 : 1]}" opacity="0.45"/><path d="M0 17 Q5 9 12 12 Q17 5 24 10 Q31 4 37 11 Q43 8 48 15 V0 H0 Z" fill="${cloud[isSun ? 0 : 1]}" fill-opacity="0.85" stroke="#2a1a10" stroke-width="1.2"/>`
        : "";
    const falling =
        weather === DialWeather.Rain
            ? `<path class="r" data-mark="rain" d="${streaks}" stroke="${isSun ? "#e8f2ff" : "#9fb6d6"}" stroke-width="2.4" stroke-linecap="round"/>`
            : weather === DialWeather.Snow
              ? `<g class="s" data-mark="snow" fill="#ffffff" stroke="#5f6b78" stroke-width="0.6">${flakes}</g>`
              : "";
    const hill = `M0 30 Q12 26 24 29 T48 28`;
    const crest =
        weather === DialWeather.Snow
            ? `<path data-mark="crest" d="${hill}" fill="none" stroke="#f6f8fb" stroke-width="3.5" transform="translate(0 1.2)"/>`
            : "";
    return `data:image/svg+xml,${encodeURIComponent(
        `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48">${fall}<clipPath id="d"><circle cx="24" cy="24" r="21"/></clipPath><g clip-path="url(#d)"><rect width="48" height="48" fill="${sky}"/>${stars}<circle cx="${x}" cy="${y}" r="5" fill="${isSun ? "#ffd36a" : "#f3ecd0"}" stroke="#2a1a10" stroke-width="1.5"/>${shade}${overcast}<path d="${hill} V48 H0 Z" fill="${isSun ? "#6f9a3c" : "#2f4420"}" stroke="#2a1a10" stroke-width="1.5"/>${crest}${falling}</g><circle cx="24" cy="24" r="21" fill="none" stroke="#c99a4a" stroke-width="3"/><circle cx="24" cy="24" r="22.5" fill="none" stroke="#2a1a10"/></svg>`,
    )}`;
}

/** Whether the digits show: while a mouse stands over `dial`, or for a
 *  few seconds after a tap on it. */
function useDigitsShown(dial: HTMLDivElement | null) {
    const [isHovered, setIsHovered] = useState(false);
    const [tappedAtSeconds, setTappedAtSeconds] = useState<number | null>(null);
    useEffect(() => {
        if (!dial) return;
        const isMouse = (event: PointerEvent) => event.pointerType === "mouse";
        const enter = (event: PointerEvent) => {
            if (isMouse(event)) setIsHovered(true);
        };
        const leave = (event: PointerEvent) => {
            if (isMouse(event)) setIsHovered(false);
        };
        const tap = (event: PointerEvent) => {
            if (!isMouse(event)) setTappedAtSeconds(event.timeStamp / 1000);
        };
        dial.addEventListener("pointerenter", enter);
        dial.addEventListener("pointerleave", leave);
        dial.addEventListener("pointerdown", tap);
        return () => {
            dial.removeEventListener("pointerenter", enter);
            dial.removeEventListener("pointerleave", leave);
            dial.removeEventListener("pointerdown", tap);
        };
    }, [dial]);
    useEffect(() => {
        if (tappedAtSeconds === null) return;
        const timer = setTimeout(
            () => setTappedAtSeconds(null),
            tapSeconds * 1000,
        );
        return () => clearTimeout(timer);
    }, [tappedAtSeconds]);
    return isHovered || tappedAtSeconds !== null;
}

/** A clock for a HUD's corner: a round dial whose sky carries the sun by
 *  day and the moon by night, the weather drawn in that sky, and a badge
 *  that pulses on the dial while given. The hour shows in digits on
 *  a hover, or for a few seconds after a tap. Place it in a `Panel`. */
export function DayDial({
    hour,
    weather = DialWeather.Clear,
    badge,
    className,
    digitsClassName,
    dawnHour,
    duskHour,
}: DayDialProps) {
    const [dial, setDial] = useState<HTMLDivElement | null>(null);
    const isDigitsShown = useDigitsShown(dial);
    const { body, share } = readDialBody(hour, { dawnHour, duskHour });
    const face = useMemo(
        () => drawDialFace(body, share, weather),
        [body, share, weather],
    );
    const digits = formatHour(hour);
    return (
        <Row
            ref={setDial}
            role="timer"
            aria-label={digits}
            className={`pointer-events-auto relative size-14 ${className ?? ""}`}
        >
            <Image
                src={face}
                label={`${body === DialBody.Sun ? "Sun" : "Moon"}, ${weather}`}
                className="size-full"
            />
            {badge && (
                <Row className="absolute -bottom-1.5 -right-2 rounded-full bg-[#2a1a10]/85 p-0.5 motion-safe:animate-pulse">
                    <Image
                        src={badge.image}
                        label={badge.label}
                        className="size-6"
                    />
                </Row>
            )}
            {isDigitsShown && (
                <Text
                    size="sm"
                    tabular
                    className={`absolute left-1/2 top-full mt-1 -translate-x-1/2 whitespace-nowrap rounded bg-[#2a1a10]/90 px-1.5 text-[#fff1cf] ${digitsClassName ?? ""}`}
                >
                    {digits}
                </Text>
            )}
        </Row>
    );
}

/** The day clock's hour, to the minute, so a reader draws again once a
 *  minute of the day rather than every step. */
function readDayHour(world: World) {
    const hour = findTimeOfDay(world);
    return hour === undefined ? undefined : Math.floor(hour * 60) / 60;
}

/** The hour the world's day clock reads, to the minute, or undefined with
 *  no clock: for a `DayDial`'s `hour`. */
export function useDayHour() {
    return useWorldRead(readDayHour);
}
