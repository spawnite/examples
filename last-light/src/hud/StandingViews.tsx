import { Align, Gap, Icon, Row, Stack, Text } from "@spawnite/engine";
import type { ReactNode } from "react";
import { formatBoardValue, formatOrdinal } from "../board/lines";
import type { StandingColumn, StandingLine, StandingNumber } from "./standings";

//  The standings drawn, one family on the night's plate and the Pine's
//  card: the player's own numbers alone, and with two or more the table,
//  the player's line lit as the plate's own row is, and each column's
//  leader marked with the crown. Each column reads to a screen reader as a
//  named list of places. The layout rule is `src/hud/standings.ts`.

/** The crown beside a column's leading value. */
export function LeadMark() {
    return (
        <Text className="ll-lead-mark">
            <Icon
                name="crown"
                label="First"
                className="size-[calc(var(--hud-unit)*15)]"
            />
        </Text>
    );
}

/** The player's own numbers, under `label`, each with its place among two
 *  or more. The result plate lands each number on a beat of its own, with
 *  `readItemClass`, and counts it up, with `renderValue`. */
export function OwnNumbers({
    numbers,
    label,
    className = "",
    readItemClass,
    renderValue = (number) => formatBoardValue(number.value),
    labelClassName = "",
}: {
    numbers: readonly StandingNumber[];
    label: string;
    className?: string;
    readItemClass?: (index: number) => string;
    renderValue?: (number: StandingNumber, index: number) => ReactNode;
    /** Classes added to the heading, as a reveal's landing. */
    labelClassName?: string;
}) {
    return (
        <Stack
            gap={Gap.None}
            align={Align.Stretch}
            role="group"
            aria-label={label}
            className={`ll-own-numbers ${className}`}
        >
            <Text className={`ll-label ll-plate-label${labelClassName}`}>
                {label}
            </Text>
            <Row gap={Gap.None} role="list" className="ll-own-numbers-row">
                {numbers.map((number, index) => (
                    <Stack
                        key={number.column}
                        gap={Gap.None}
                        align={Align.Start}
                        role="listitem"
                        aria-label={`${number.title}: ${formatBoardValue(number.value)}${number.place ? `, ${number.place}` : ""}`}
                        className={`ll-own-number${readItemClass ? ` ${readItemClass(index)}` : ""}`}
                    >
                        <Text className="ll-display ll-own-number-value">
                            {renderValue(number, index)}
                        </Text>
                        <Text className="ll-label">{number.title}</Text>
                        {number.place && (
                            <Text className="ll-body ll-own-number-place">
                                {number.place}
                            </Text>
                        )}
                    </Stack>
                ))}
            </Row>
        </Stack>
    );
}

/** One line of a ranked column. */
function ColumnLine({ line }: { line: StandingLine }) {
    return (
        <Row
            role="listitem"
            gap={Gap.None}
            aria-label={`${formatOrdinal(line.rank)}, ${line.name}, ${formatBoardValue(line.value)}`}
            className={`ll-standing-line${line.isOwn ? " ll-own" : ""}`}
        >
            <Text className="ll-number ll-plate-rank">{line.rank}</Text>
            <Text className="ll-display ll-standing-name">{line.name}</Text>
            <Row gap={Gap.None} className="ll-standing-value">
                {line.rank === 1 && <LeadMark />}
                <Text className="ll-number">
                    {formatBoardValue(line.value)}
                </Text>
            </Row>
        </Row>
    );
}

/** The ranked columns side by side, each with the player's own place
 *  pinned at its foot where it ranks past its named lines. */
export function StandingColumns({
    columns,
    className = "",
    readColumnClass,
}: {
    columns: readonly StandingColumn[];
    className?: string;
    /** More classes for the `index`th column, such as a plate's landing. */
    readColumnClass?: (index: number) => string;
}) {
    return (
        <Row
            gap={Gap.None}
            align={Align.Start}
            className={`ll-standing-columns ${className}`}
        >
            {columns.map((column, index) => (
                <Stack
                    key={column.column}
                    gap={Gap.None}
                    align={Align.Stretch}
                    role="list"
                    aria-label={column.title}
                    className={`ll-standing-column${readColumnClass?.(index) ?? ""}`}
                >
                    <Text className="ll-label ll-standing-head">
                        {column.title}
                    </Text>
                    {column.lines.length === 0 ? (
                        <Text className="ll-body ll-standing-none">Nobody</Text>
                    ) : (
                        column.lines.map((line) => (
                            <ColumnLine key={line.rank} line={line} />
                        ))
                    )}
                    {column.pinned && (
                        <>
                            <Text className="ll-standing-gap">…</Text>
                            <ColumnLine line={column.pinned} />
                        </>
                    )}
                </Stack>
            ))}
        </Row>
    );
}
