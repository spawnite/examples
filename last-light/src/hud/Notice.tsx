import {
    Align,
    formatHudLength,
    Panel,
    Slot,
    Stack,
    Text,
} from "@spawnite/engine";
import {
    useCallback,
    useEffect,
    useRef,
    useState,
    type ReactNode,
} from "react";
import { NewsRank, TopNews } from "./topSlots";
import { playType, PlayType } from "./type";

//  A line the world tells the player: the world's news in the top's news
//  row, one at a time, a refusal of what the player just tried at the
//  bottom centre near the crosshair. One plate with a rule down its left edge in
//  the notice's tone, as The Division sets its notices.

/** What a notice means, which colours its rule and its title. */
export enum NoticeTone {
    /** A fact or a refusal. */
    Plain = "plain",
    /** A state that harms, such as the combat mark. */
    Danger = "danger",
    /** A find beyond the usual, such as a chest's draw. */
    Find = "find",
    /** A rare find, such as a chest's hoard. */
    Hoard = "hoard",
}

export interface NoticeProps {
    /** A word or two in capitals over the line, such as "Guardian". */
    title?: string;
    tone?: NoticeTone;
    /** Where it stands: `Slot.Top` is the top's news row.
     *  @defaultValue `Slot.Top` */
    slot?: Slot;
    /** Its rank in the news row, where a higher line shows first.
     *  @defaultValue `NewsRank.Notice` */
    rank?: NewsRank;
    /** For one-time news, such as a cache paid on return or a guardian cleared,
     *  which no later event says again: the seconds it shows in the news
     *  row, counted only while it is the line that shows and no loading
     *  screen covers it, after which `onShown` tells its part to take it
     *  down. `useOnceNews` gives both.
     *  A live notice, such as a countdown, passes neither and stands while
     *  its part draws it. */
    showSeconds?: number;
    onShown?: () => void;
    children?: ReactNode;
}

/** Each tone's ink, which the result card's Pine pay shares. */
export const toneColors: Readonly<Record<NoticeTone, string>> = {
    [NoticeTone.Plain]: "var(--hud-ink-muted)",
    [NoticeTone.Danger]: "var(--hud-danger)",
    [NoticeTone.Find]: "var(--hud-ink)",
    [NoticeTone.Hoard]: "var(--hud-accent)",
};

/** Whether `children` is text alone, which the notice's line, an inline
 *  element, holds: a bar or another block stands in the plate itself. */
function isText(children: ReactNode): boolean {
    if (typeof children === "string" || typeof children === "number")
        return true;
    return Array.isArray(children) && children.every(isText);
}

/** One notice inside a Hud: a line of the top's news row, or a Panel in
 *  another slot. */
export function Notice({
    title,
    tone = NoticeTone.Plain,
    slot = Slot.Top,
    rank = NewsRank.Notice,
    showSeconds,
    onShown,
    children,
}: NoticeProps) {
    const color = toneColors[tone];
    const plate = (
        <Stack
            role="status"
            align={Align.Start}
            className="hud-plate"
            style={{
                borderLeft: `${formatHudLength(3)} solid ${color}`,
                padding: `${formatHudLength(6)} ${formatHudLength(12)}`,
                gap: formatHudLength(2),
                maxWidth: formatHudLength(520),
            }}
        >
            {title && (
                <Text
                    className="hud-label"
                    style={playType(
                        PlayType.Fine,
                        tone === NoticeTone.Plain ? undefined : color,
                    )}
                >
                    {title}
                </Text>
            )}
            {children &&
                (isText(children) ? (
                    <Text
                        className="font-(family-name:--hud-font) leading-snug"
                        style={playType(PlayType.Body)}
                    >
                        {children}
                    </Text>
                ) : (
                    children
                ))}
        </Stack>
    );
    return slot === Slot.Top ? (
        <TopNews
            rank={rank}
            showMs={showSeconds === undefined ? undefined : showSeconds * 1000}
            onShown={onShown}
        >
            <Stack className="ll-competes">{plate}</Stack>
        </TopNews>
    ) : (
        <Panel slot={slot} className="ll-competes">
            {plate}
        </Panel>
    );
}

/** One-time news, by the `key` of the event that brought it, such as its
 *  game second, or null for none: `due` holds the key from the render
 *  it first comes until `onShown`, whatever the part's own window, so a
 *  line a higher one holds back waits for its turn. A key is told once
 *  for the part's life, and a newer key replaces an unshown older one.
 *  `onShown` ends only the key it was handed with, so a notice keyed by
 *  `due` starts its seconds afresh for a newer event. */
export function useOnceNews(key: string | number | null) {
    const [due, setDue] = useState<string | number | null>(null);
    const told = useRef(new Set<string | number>());
    useEffect(() => {
        if (key === null || told.current.has(key)) return;
        told.current.add(key);
        setDue(key);
    }, [key]);
    const onShown = useCallback(
        () => setDue((now) => (now === due ? null : now)),
        [due],
    );
    return { due, onShown };
}
