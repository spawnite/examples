import { useState, type CSSProperties } from "react";
import { Text } from "@spawnite/engine";
import { Side } from "../../rules/sides";
import { sideNames } from "../teams";
import { CrossedBall } from "./icons";
import type { PipRow } from "./matchMarks";

//  The score at the top centre: two plates of equal width with digits
//  only, the serve as a white triangle on the serving plate's outer edge,
//  the target or a clock between them, and three touch pips under each
//  score: lit as used under the side holding the ball, empty and quiet
//  under the other. While the local player's own touch is the side's
//  newest, a tag under that score says they may not touch next.

const sideClass: Record<Side, string> = {
    [Side.Orange]: "is-orange",
    [Side.Blue]: "is-blue",
};

export interface ScoreBlockProps {
    points: Record<Side, number>;
    /** The serving side, or null once the match is won. */
    serving: Side | null;
    /** The side whose digit holds its colour for the point's beat. */
    scoring?: Side | null;
    /** TO over the target, SERVE over the count or the side clock alone. */
    center: {
        label: string;
        value: string;
        isUrgent: boolean;
        isMatchPoint?: boolean;
        /** The serve clock, marked apart from the side clock. */
        isServe?: boolean;
    };
    pips: PipRow | null;
    /** The pips under each score, 0 with the touch limit off. */
    pipTotal?: number;
    /** Each side's final touch flashing its full row, over the pips. */
    flashes?: Partial<Record<Side, PipRow>>;
}

export function ScoreBlock({
    points,
    serving,
    scoring = null,
    center,
    pips,
    pipTotal = 3,
    flashes = {},
}: ScoreBlockProps) {
    return (
        <Text as="div" className="ss-score-block">
            <ScoreSide
                side={Side.Orange}
                points={points}
                serving={serving}
                isScoring={scoring === Side.Orange}
            />
            <Text
                as="div"
                className={`ss-score-mid${center.isMatchPoint ? " is-match-point" : ""}${center.isServe ? " is-serve" : ""}`}
            >
                {center.label && (
                    <Text className="ss-score-mid-label">{center.label}</Text>
                )}
                <Text
                    className={`ss-score-mid-value${center.label ? "" : " is-clock"}${center.isUrgent ? " is-urgent" : ""}`}
                >
                    {center.value}
                </Text>
            </Text>
            <ScoreSide
                side={Side.Blue}
                points={points}
                serving={serving}
                isScoring={scoring === Side.Blue}
            />
            <Pips
                side={Side.Orange}
                row={flashes[Side.Orange] ?? pips}
                total={pipTotal}
            />
            <Text as="div">{null}</Text>
            <Pips
                side={Side.Blue}
                row={flashes[Side.Blue] ?? pips}
                total={pipTotal}
            />
            <Lockout side={Side.Orange} row={pips} />
            <Lockout side={Side.Blue} row={pips} />
        </Text>
    );
}

/** The words of the lockout tag. */
export const lockoutWords = "NOT YOU";

/** The tag under `side`'s score while the local player touched last and
 *  the teammate must play next: a bold crossed ball and the words,
 *  in one warning look under either colour. None while the whole side
 *  waits, after a serve or on a full row. */
function Lockout({ side, row }: { side: Side; row: PipRow | null }) {
    if (row?.side !== side || row.ownAt === undefined) return null;
    return (
        <Text as="div" className={`ss-lockout ${sideClass[side]}`}>
            <Text className="ss-lockout-glyph" aria-hidden>
                <CrossedBall bold />
            </Text>
            <Text>{lockoutWords}</Text>
        </Text>
    );
}

function ScoreSide({
    side,
    points,
    serving,
    isScoring,
}: {
    side: Side;
    points: Record<Side, number>;
    serving: Side | null;
    isScoring: boolean;
}) {
    return (
        <Text
            as="div"
            className={`ss-score-side ${sideClass[side]}${isScoring ? " is-scoring" : ""}`}
        >
            {serving === side && (
                <Text className="ss-serve-tri" aria-label="Serving">
                    {null}
                </Text>
            )}
            {/* Keyed on the points, so the landing plays once a point. */}
            <Text
                key={points[side]}
                className={`ss-score-digit${points[side] > 0 ? " is-new" : ""}`}
                aria-label={`${sideNames[side]} ${points[side]}`}
            >
                {Array.from(String(points[side]), (digit, index) => {
                    const style: CSSProperties & Record<"--column", number> = {
                        "--column": Number(digit),
                    };
                    return (
                        <Text key={index} style={style}>
                            {digit}
                        </Text>
                    );
                })}
            </Text>
        </Text>
    );
}

/** One side's pips, always drawn so the row never appears or vanishes:
 *  lit under the side holding the ball and under a side whose final
 *  touch flashes, and empty and quiet otherwise. The row and its pips
 *  stay the same nodes through touches, crossings and a flash's end, so
 *  a touch costs class changes, not a new subtree. A pip that takes
 *  `is-new` or `is-last`, or a row that takes `is-flash`, starts its
 *  animation from the class alone. A full row read from state, as a
 *  page that joins mid-rally draws it, flashes nothing. */
function Pips({
    side,
    row,
    total: pipTotal,
}: {
    side: Side;
    row: PipRow | null;
    total: number;
}) {
    const isShown = row !== null && row.side === side;
    const used = isShown ? row.used : 0;
    const total = row?.total ?? pipTotal;
    const flashAt = isShown ? row.flashAt : undefined;
    //  A final touch that follows another with no row between them keeps
    //  every class, so only a new node replays its flash. Counted while
    //  rendering, as React's record of a previous prop, with no effect.
    const [flash, setFlash] = useState({ at: flashAt, turn: 0 });
    if (flash.at !== flashAt)
        setFlash({
            at: flashAt,
            turn:
                flash.at !== undefined && flashAt !== undefined
                    ? flash.turn + 1
                    : flash.turn,
        });
    const classes = [
        "ss-pips",
        sideClass[side],
        total === 0 && "is-hidden",
        total > 0 && !isShown && "is-idle",
        isShown && row.isFull && "is-full",
        flashAt !== undefined && "is-flash",
    ]
        .filter(Boolean)
        .join(" ");
    return (
        <Text
            as="div"
            key={flash.turn}
            className={classes}
            aria-label={
                isShown ? `${used} of ${total} touches used` : undefined
            }
        >
            {Array.from({ length: total || 3 }, (_, index) => {
                const pip = [
                    "ss-pip",
                    index < used && "is-on",
                    index === used - 1 && "is-new",
                    isShown && row.isLast && index === used && "is-last",
                ]
                    .filter(Boolean)
                    .join(" ");
                return (
                    <Text key={index} className={pip}>
                        {null}
                    </Text>
                );
            })}
        </Text>
    );
}
