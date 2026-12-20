import {
    Align,
    formatHudLength,
    Gap,
    Heading,
    Icon,
    isMotionReduced,
    Justify,
    Row,
    Stack,
    Text,
    useSettings,
} from "@spawnite/engine";
import { characters } from "@spawnite/engine/characters";
import { useEffect, useRef, type ReactNode } from "react";
import { BoardColumn } from "../board/rules";
import { formatClock } from "./clock";
import {
    Material,
    materialNames,
    type Materials,
} from "../gathering/resources";
import { ItemPicture } from "../items/ItemPicture";
import {
    CardTone,
    LedgerRow,
    LedgerTone,
    LitCard,
    MainAction,
    QuietKey,
} from "./Card";
import { lanterns } from "../lantern/lanterns.plugin";
import { openLadder } from "./LadderScreen";
import { GiftTile } from "./GiftTile";
import { ResultTone, type ResultCard } from "./resultCard";
import { BodyLine, readTierInk, ResultHero } from "./ResultCardView";
import { CountUp } from "./CountUp";
import {
    BeatKind,
    findLandedBeat,
    listPlateBeats,
    readPlateShape,
    type PlateBeat,
} from "./plateBeats";
import {
    formatTotal,
    type PinePlate,
    type PlateRow,
    type ResultPlate,
} from "./resultPlate";
import { LeadMark, OwnNumbers, StandingColumns } from "./StandingViews";
import { isMaterialName } from "../gathering/materials";
import { findItem } from "@spawnite/engine/inventory";
import { formatBoardValue } from "../board/lines";

//  The night's result plate: the title, the seal, the four totals, what
//  the local player won beside the night's list ranked by creatures with
//  the board's columns and a crown on each column's leader, what a raised
//  level opened, and Continue on Space. A player alone reads their own
//  numbers in place of a list of one. A lost night takes the same plate with
//  its cause, its fix and what it cost in the side column. Its parts come
//  in one beat at a time from the top down, `src/hud/plateBeats.ts`: each
//  laid out from the first frame and landing where it stands, its numbers
//  counting up, so nothing around it moves as it arrives. The Pine's win
//  and loss take the same plate: its stamp in the level's place, what it
//  paid in the side column, and its ranked columns as the list, each
//  column landing as a row does.

/** How a part lands: a row or a total drops a little into place, the
 *  level stamps down, and a thing the level opened pops. */
enum Landing {
    Drop = "drop",
    Stamp = "stamp",
    Pop = "pop",
}

/** The reveal as the plate's parts read it: the beats, how many have
 *  landed, and whether the reveal is whole. */
interface Reveal {
    beats: readonly PlateBeat[];
    landed: number;
    isSettled: boolean;
    /** `performance.now()` the reveal began at, where it runs. */
    openedAt: number | undefined;
}

/** The beat of `kind` and `index` once landed, or null. */
const readLanded = (reveal: Reveal, kind: BeatKind, index = 0) =>
    findLandedBeat(reveal.beats, reveal.landed, kind, index);

/** The classes of a part that lands on the beat of `kind` and `index`. */
function readLandClass(
    reveal: Reveal,
    kind: BeatKind,
    index = 0,
    landing = Landing.Drop,
) {
    const shown = readLanded(reveal, kind, index) !== null;
    return ` ll-land ll-land-${landing}${shown ? "" : " ll-land-hidden"}`;
}

/** A number that counts up on the beat of `kind` and `index`. */
function BeatCount({
    reveal,
    kind,
    index = 0,
    value,
    format,
    className,
}: {
    reveal: Reveal;
    kind: BeatKind;
    index?: number;
    value: number;
    format?: (count: number) => string;
    className?: string;
}) {
    const beat = readLanded(reveal, kind, index);
    return (
        <CountUp
            value={value}
            countMs={beat?.countMs ?? 0}
            isLanded={beat !== null}
            isSettled={reveal.isSettled}
            {...(beat &&
                reveal.openedAt !== undefined && {
                    startedAt: reveal.openedAt + beat.atMs,
                })}
            {...(format && { format })}
            {...(className && { className })}
        />
    );
}

/** How the unlocks lay: three across with their details for a player alone,
 *  up to nine, and else names alone, four across or five past eight, so
 *  they take two rows. */
function readGivesClass({ own, unlocks }: ResultPlate) {
    if (own && unlocks.length <= 9) return "";
    return ` ll-lw-gives-many${unlocks.length > 8 ? " ll-plate-gives-five" : ""}`;
}

/** The plate's width in HUD units. */
const plateWidth = 1150;

/** The list's columns after the rank and the name, in order. */
const listColumns = [
    "Creatures",
    "Damage",
    "Embers picked up",
    "Revives",
    "From the pot",
] as const;

/** One cell of the list, or a header, as a screen reader reads a table:
 *  the primitives give a role to a Row, which holds the cell's text. */
function Cell({
    role = "cell",
    label,
    isEnd = false,
    className = "",
    children,
}: {
    role?: "cell" | "rowheader" | "columnheader";
    label?: string;
    isEnd?: boolean;
    className?: string;
    children: ReactNode;
}) {
    return (
        <Row
            role={role}
            aria-label={label}
            gap={Gap.None}
            justify={isEnd ? Justify.End : Justify.Start}
            className={`ll-plate-cellbox${isEnd ? " ll-plate-end" : ""} ${className}`}
        >
            {children}
        </Row>
    );
}

/** A count of embers won, as "+57". */
const formatGain = (count: number) => `+${formatBoardValue(count)}`;

/** Each size an item's mark draws at, its glyph and its picture a step
 *  larger, as whole class names so Tailwind finds them in the source. The
 *  mark holds the picture's box from the first frame, so a picture that
 *  loads mid-reveal moves nothing beside it. */
const markSizes = {
    row: {
        glyph: "size-[calc(var(--hud-unit)*18)]",
        picture: "size-[calc(var(--hud-unit)*24)]",
    },
    item: {
        glyph: "size-[calc(var(--hud-unit)*26)]",
        picture: "size-[calc(var(--hud-unit)*34)]",
    },
    win: {
        glyph: "size-[calc(var(--hud-unit)*44)]",
        picture: "size-[calc(var(--hud-unit)*57)]",
    },
} as const;

/** An item's picture beside a count, the one the bag and the pickup feed
 *  draw: its glyph in the lantern's amber stands in until it loads. */
function ItemMark({
    material,
    size,
}: {
    /** A material, or any other item a roll pays, whose glyph is a gift's. */
    material: string;
    size: keyof typeof markSizes;
}) {
    return (
        <Text
            className={`ll-amount-icon inline-flex shrink-0 items-center justify-center ${markSizes[size].picture}`}
            style={{ color: "var(--hud-accent)" }}
        >
            <ItemPicture
                item={material}
                flat={
                    isMaterialName(material)
                        ? materialNames[material].icon
                        : "gift"
                }
                glyphClassName={markSizes[size].glyph}
                pictureClassName={markSizes[size].picture}
            />
        </Text>
    );
}

/** `amounts`' materials with a count, in the order the game lists them. */
const listAmounts = (amounts: Materials) =>
    (Object.entries(amounts) as [Material, number][]).filter(
        ([, count]) => count > 0,
    );

/** A board column's value in the list, with the crown where the row leads
 *  the column. */
function BoardCell({
    row,
    column,
    value,
    reveal,
    index,
}: {
    row: PlateRow;
    column: BoardColumn;
    value: number;
    reveal: Reveal;
    index: number;
}) {
    return (
        <Cell>
            <Text className="ll-number ll-plate-cell ll-plate-board">
                {row.leads.includes(column) && <LeadMark />}
                <BeatCount
                    reveal={reveal}
                    kind={BeatKind.Row}
                    index={index}
                    value={value}
                />
            </Text>
        </Cell>
    );
}

/** One row of the night's list, the `index`th to land. */
function ListRow({
    row,
    reveal,
    index,
}: {
    row: PlateRow;
    reveal: Reveal;
    index: number;
}) {
    const count = { reveal, kind: BeatKind.Row, index };
    return (
        <Row
            role="row"
            gap={Gap.None}
            aria-label={row.name}
            className={`ll-plate-row${row.isOwn ? " ll-own" : ""}${readLandClass(reveal, BeatKind.Row, index)}`}
        >
            <Cell>
                <Text className="ll-number ll-plate-rank">{row.rank}</Text>
            </Cell>
            <Cell role="rowheader">
                <Text className="ll-display ll-plate-name">{row.name}</Text>
            </Cell>
            <Cell>
                <Text className="ll-number ll-plate-cell">
                    <BeatCount {...count} value={row.creatures} />
                </Text>
            </Cell>
            <BoardCell
                row={row}
                column={BoardColumn.Damage}
                value={row.damage}
                reveal={reveal}
                index={index}
            />
            <BoardCell
                row={row}
                column={BoardColumn.Embers}
                value={row.flame}
                reveal={reveal}
                index={index}
            />
            <BoardCell
                row={row}
                column={BoardColumn.Revives}
                value={row.revives}
                reveal={reveal}
                index={index}
            />
            <Cell isEnd>
                <Text className="ll-number ll-plate-cell ll-plate-pot">
                    {row.pot === null ? (
                        "None"
                    ) : (
                        <>
                            <BeatCount
                                {...count}
                                value={row.pot}
                                format={formatGain}
                            />
                            <ItemMark material={Material.Ember} size="row" />
                        </>
                    )}
                </Text>
            </Cell>
        </Row>
    );
}

/** The side column: what the local player won on a held night, or what a
 *  lost night cost, with the card's ledger and note. */
function Side({
    card,
    plate,
    reveal,
}: {
    card: ResultCard;
    plate: ResultPlate;
    reveal: Reveal;
}) {
    const own = plate.rows.find((row) => row.isOwn);
    const isHeld = card.tone === ResultTone.Held;
    //  The pot leads the held card's ledger: the plate shows it large, under
    //  the lead row's own words, which name the player's share.
    const lead = isHeld
        ? card.ledger.find((row) => row.tone === LedgerTone.Lead)
        : undefined;
    const ledger = card.ledger.filter((row) => row !== lead);
    //  Everything the night won is one package: the pot's embers, with
    //  what a level's first hold paid beside them, each by its picture.
    const hasPot =
        lead !== undefined || (own?.pot !== undefined && own.pot !== null);
    const won = lead?.amounts ?? { ember: own?.pot ?? 0 };
    const embers = won.ember ?? 0;
    const more = listAmounts(won).filter(
        ([material]) => material !== Material.Ember,
    );
    return (
        <Stack
            gap={Gap.None}
            align={Align.Stretch}
            className={`ll-plate-side${readLandClass(reveal, BeatKind.Pay)}`}
        >
            {isHeld && hasPot && (
                <Stack
                    gap={Gap.None}
                    align={Align.Stretch}
                    role="group"
                    aria-label="You win"
                >
                    <Text className="ll-label ll-plate-label">You win</Text>
                    <Row gap={Gap.None} className="ll-plate-win">
                        <Text
                            className="ll-display ll-plate-win-count"
                            aria-label={`${formatGain(embers)} ${materialNames[Material.Ember].displayName.toLowerCase()}`}
                        >
                            <BeatCount
                                reveal={reveal}
                                kind={BeatKind.Pay}
                                value={embers}
                                format={formatGain}
                            />
                        </Text>
                        <ItemMark material={Material.Ember} size="win" />
                    </Row>
                    {more.length > 0 && (
                        <Row gap={Gap.None} className="ll-plate-win-more">
                            {more.map(([material, count]) => (
                                <Row
                                    key={material}
                                    gap={Gap.None}
                                    className="ll-plate-win-item"
                                >
                                    <Text
                                        className="ll-number ll-plate-win-item-count"
                                        aria-label={`${formatGain(count)} ${materialNames[material].displayName.toLowerCase()}`}
                                    >
                                        {formatGain(count)}
                                    </Text>
                                    <ItemMark material={material} size="item" />
                                </Row>
                            ))}
                        </Row>
                    )}
                    {lead && (
                        <Text className="ll-body ll-plate-win-share">
                            {lead.label}
                        </Text>
                    )}
                </Stack>
            )}
            {ledger.length > 0 && (
                <Stack
                    gap={Gap.None}
                    align={Align.Stretch}
                    role="table"
                    aria-label="What the night paid"
                    className="ll-plate-ledger"
                >
                    {ledger.map((row) => (
                        <LedgerRow key={row.label} row={row} />
                    ))}
                </Stack>
            )}
            {card.ledgerNote && (
                <Text className="ll-body ll-plate-note">{card.ledgerNote}</Text>
            )}
            {card.rest && (
                <Row gap={Gap.None} className="ll-plate-rest">
                    <Icon
                        name="timer"
                        className="size-[calc(var(--hud-unit)*20)]"
                    />
                    <Text className="ll-display">
                        Bell rests {formatClock(card.rest.seconds)}
                    </Text>
                </Row>
            )}
        </Stack>
    );
}

/** The Pine's stamp under its title, where a night's level stands: a
 *  win's place in the world's count, or a loss's bell rest. */
function PineStamp({
    stamp,
    isHeld,
}: {
    stamp: PinePlate["stamp"];
    isHeld: boolean;
}) {
    if (!stamp) return null;
    return (
        <Row gap={Gap.None} justify={Justify.Center} className="ll-plate-stamp">
            <Text
                style={{
                    color: isHeld
                        ? "var(--hud-accent)"
                        : "var(--hud-ink-muted)",
                }}
            >
                <Icon
                    name={stamp.icon}
                    className="size-[calc(var(--hud-unit)*30)]"
                />
            </Text>
            <Text
                className="ll-display"
                style={{
                    fontSize: "var(--ll-play-headline)",
                    color: isHeld ? "var(--hud-ink)" : "var(--hud-ink-muted)",
                }}
            >
                {stamp.text}
            </Text>
        </Row>
    );
}

/** The Pine's side column: what it paid the local player, its embers
 *  large in its roll's ink and the roll's items beside them, a win's as
 *  what the player won and a loss's as the player's share, with its lines
 *  under. */
function PineSide({
    pine,
    isHeld,
    reveal,
}: {
    pine: PinePlate;
    isHeld: boolean;
    reveal: Reveal;
}) {
    const { win, lines } = pine;
    const label = isHeld ? "You win" : "Your share";
    return (
        <Stack
            gap={Gap.None}
            align={Align.Stretch}
            className={`ll-plate-side${readLandClass(reveal, BeatKind.Pay)}`}
        >
            {win && (
                <Stack
                    gap={Gap.None}
                    align={Align.Stretch}
                    role="group"
                    aria-label={label}
                >
                    <Text className="ll-label ll-plate-label">{label}</Text>
                    <Row gap={Gap.None} className="ll-plate-win">
                        <Text
                            className="ll-display ll-plate-win-count"
                            aria-label={`${formatGain(win.embers)} ${materialNames[Material.Ember].displayName.toLowerCase()}`}
                            {...(win.tier && {
                                style: { color: readTierInk(win.tier) },
                            })}
                        >
                            <BeatCount
                                reveal={reveal}
                                kind={BeatKind.Pay}
                                value={win.embers}
                                format={formatGain}
                            />
                        </Text>
                        <ItemMark material={Material.Ember} size="win" />
                    </Row>
                    {win.items.length > 0 && (
                        <Row gap={Gap.None} className="ll-plate-win-more">
                            {win.items.map(({ item, count }) => (
                                <Row
                                    key={item}
                                    gap={Gap.None}
                                    className="ll-plate-win-item"
                                >
                                    <Text
                                        className="ll-number ll-plate-win-item-count"
                                        aria-label={`${formatGain(count)} ${readItemName(item)}`}
                                    >
                                        {formatGain(count)}
                                    </Text>
                                    <ItemMark material={item} size="item" />
                                </Row>
                            ))}
                        </Row>
                    )}
                </Stack>
            )}
            {lines.map((line) => (
                <Text key={line} className="ll-body ll-plate-note">
                    {line}
                </Text>
            ))}
        </Stack>
    );
}

/** An item's name in lower case, for a count read aloud. */
const readItemName = (item: string) =>
    (isMaterialName(item)
        ? materialNames[item].displayName
        : (findItem(item)?.displayName ?? item.replaceAll("-", " "))
    ).toLowerCase();

/** The Pine's list: its ranked columns side by side, each landing as a
 *  row of the night's list does, or a player alone's own numbers. */
function PineList({ pine, reveal }: { pine: PinePlate; reveal: Reveal }) {
    const { standings } = pine;
    if (!standings) return null;
    if (standings.columns)
        return (
            <StandingColumns
                columns={standings.columns}
                className="ll-plate-list ll-plate-columns"
                readColumnClass={(index) =>
                    readLandClass(reveal, BeatKind.Row, index)
                }
            />
        );
    return (
        <OwnNumbers
            numbers={standings.numbers}
            label="Your fight"
            className="ll-plate-list"
            labelClassName={readLandClass(reveal, BeatKind.Row)}
            readItemClass={(index) =>
                readLandClass(reveal, BeatKind.Row, index)
            }
            renderValue={(number, index) => (
                <BeatCount
                    reveal={reveal}
                    kind={BeatKind.Row}
                    index={index}
                    value={Math.round(number.value)}
                />
            )}
        />
    );
}

/** The plate, which comes in with a 150 ms fade from 8 units above its
 *  place, showing its first `landed` beats, all of them by default.
 *  While a reveal runs, `onReveal` shows the rest on a click or a tap
 *  anywhere on it. A plate revealed live, `isLive`, plays its landings'
 *  light; one that opens whole, reopened or under reduced motion, plays
 *  none. */
export function ResultPlateView({
    card,
    plate,
    onContinue,
    landed = Infinity,
    openedAt,
    isLive = false,
    onReveal,
}: {
    card: ResultCard;
    plate: ResultPlate;
    onContinue: () => void;
    landed?: number;
    /** `performance.now()` a running reveal began at, which its counts
     *  keep time by. */
    openedAt?: number;
    isLive?: boolean;
    onReveal?: () => void;
}) {
    const plateRef = useRef<HTMLDivElement>(null);
    const beats = listPlateBeats(readPlateShape(card, plate));
    const reveal: Reveal = {
        beats,
        landed,
        isSettled: landed >= beats.length,
        openedAt,
    };
    //  The dialog opens on the element marked autofocus, so Space and
    //  Enter press the plate's own action.
    const primaryRef = useRef<HTMLButtonElement>(null);
    //  A listener on the plate's element, which takes no click handler of
    //  its own. A click on the action shows the rest through its own press
    //  alone: a browser can commit the reveal between two handlers of one
    //  click, and the second would then close the plate.
    useEffect(() => {
        const element = plateRef.current;
        if (!element || !onReveal) return;
        const onClick = (event: MouseEvent) => {
            const action = primaryRef.current;
            if (
                action &&
                event.target instanceof Node &&
                action.contains(event.target)
            )
                return;
            onReveal();
        };
        element.addEventListener("click", onClick);
        return () => element.removeEventListener("click", onClick);
    }, [onReveal]);
    useEffect(() => {
        if (primaryRef.current) primaryRef.current.autofocus = true;
        //  ponytail: the engine's modal scrolls its pane to the focused
        //  action, past the title of a plate taller than the screen, as on
        //  an upright phone. The pane goes back to its start in the frame
        //  the dialog opens, where Continue keeps the focus; a modal that
        //  focused without scrolling would lift this.
        const frame = requestAnimationFrame(() =>
            plateRef.current
                ?.closest<HTMLElement>("[data-pane]")
                ?.scrollTo?.({ top: 0 }),
        );
        return () => cancelAnimationFrame(frame);
    }, []);
    useEffect(() => {
        //  From above: the dialog's pane is as tall as the plate, so a
        //  plate drawn lower would give it a scroll bar for a moment.
        const above = isMotionReduced(useSettings.getState())
            ? "none"
            : `translateY(${formatHudLength(-8)})`;
        //  jsdom has no animations.
        plateRef.current?.animate?.(
            [
                { opacity: 0, transform: above },
                { opacity: 1, transform: "none" },
            ],
            { duration: 150, easing: "ease-out" },
        );
    }, []);
    const isLost = card.tone === ResultTone.Lost;
    const titleTone =
        card.tone === ResultTone.Held ? " ll-held" : isLost ? " ll-lost" : "";
    return (
        <LitCard
            ref={plateRef}
            width={plateWidth}
            tone={isLost ? CardTone.Cold : CardTone.Warm}
            padding={[24, 44, 24]}
            label={plate.pine ? "The Pine's result" : "The night's result"}
            className={`ll-plate${isLive ? " ll-plate-live" : ""}${card.tone === ResultTone.Held ? " ll-held" : ""}`}
            style={{ textAlign: "center" }}
        >
            <Heading
                level={2}
                className={`ll-display ll-result-title ll-plate-title${titleTone}`}
            >
                {card.title}
            </Heading>
            {card.cause && (
                <BodyLine marginTop={8}>
                    <Text style={{ color: "var(--hud-harm-ink)" }}>
                        <Icon
                            name={card.cause.mark}
                            className="size-[calc(var(--hud-unit)*22)]"
                        />
                    </Text>
                    {card.cause.text}
                </BodyLine>
            )}
            {card.fix && (
                <BodyLine size={16} color="var(--hud-ink-muted)">
                    <Text className="ll-fine">{card.fix}</Text>
                </BodyLine>
            )}
            {/*  The level lands first on a held night and hardest, with the
                 seal's stamp; a lost night shows it with its title. */}
            <Stack
                gap={Gap.None}
                align={Align.Stretch}
                className={`ll-plate-hero${readLandClass(reveal, BeatKind.Level, 0, Landing.Stamp)}`}
            >
                {plate.pine ? (
                    <PineStamp
                        stamp={plate.pine.stamp}
                        isHeld={card.tone === ResultTone.Held}
                    />
                ) : (
                    <ResultHero card={card} />
                )}
            </Stack>
            <Row
                gap={Gap.None}
                justify={Justify.Between}
                role="list"
                aria-label={
                    plate.pine ? "The Pine's totals" : "The night's totals"
                }
                className={`ll-plate-totals${readLandClass(reveal, BeatKind.Total)}`}
            >
                {plate.totals.map((total, index) => (
                    <Stack
                        key={total.label}
                        gap={Gap.None}
                        align={Align.Start}
                        role="listitem"
                        aria-label={`${total.label}: ${total.value}`}
                        className={`ll-plate-total${readLandClass(reveal, BeatKind.Total, index)}`}
                    >
                        <Text className="ll-display ll-plate-total-value">
                            <BeatCount
                                reveal={reveal}
                                kind={BeatKind.Total}
                                index={index}
                                value={total.count}
                                format={(count) => formatTotal(total, count)}
                            />
                        </Text>
                        <Text className="ll-label">{total.label}</Text>
                    </Stack>
                ))}
            </Row>
            {/*  The parts under the totals give way to a short screen, so
                 the totals and Continue always show. */}
            <Stack
                gap={Gap.None}
                align={Align.Stretch}
                className="ll-plate-body"
            >
                <Row
                    gap={Gap.None}
                    align={Align.Start}
                    justify={Justify.Between}
                    className="ll-plate-middle"
                >
                    {plate.pine ? (
                        <>
                            <PineSide
                                pine={plate.pine}
                                isHeld={card.tone === ResultTone.Held}
                                reveal={reveal}
                            />
                            <PineList pine={plate.pine} reveal={reveal} />
                        </>
                    ) : (
                        <Side card={card} plate={plate} reveal={reveal} />
                    )}
                    {plate.pine ? null : plate.own ? (
                        <OwnNumbers
                            numbers={plate.own}
                            label="Your night"
                            className="ll-plate-list"
                            labelClassName={readLandClass(reveal, BeatKind.Row)}
                            readItemClass={(index) =>
                                readLandClass(reveal, BeatKind.Row, index)
                            }
                            renderValue={(number, index) => (
                                <BeatCount
                                    reveal={reveal}
                                    kind={BeatKind.Row}
                                    index={index}
                                    value={Math.round(number.value)}
                                />
                            )}
                        />
                    ) : (
                        <Stack
                            gap={Gap.None}
                            align={Align.Stretch}
                            role="table"
                            aria-label="The night's list"
                            className="ll-plate-list"
                        >
                            <Row
                                role="row"
                                gap={Gap.None}
                                className={`ll-plate-head${readLandClass(reveal, BeatKind.Row)}`}
                            >
                                {/* The list's title stands over the rank and the
                                name, each a header of its own to a reader. The
                                rank's holds an empty text, since a Row with
                                nothing inside is hidden and leaves the grid. */}
                                <Cell role="columnheader" label="Rank">
                                    <Text className="ll-label">{""}</Text>
                                </Cell>
                                <Cell
                                    role="columnheader"
                                    label="Name"
                                    className="ll-plate-head-name"
                                >
                                    <Text className="ll-label">
                                        The night&apos;s list
                                    </Text>
                                </Cell>
                                {listColumns.map((column, index) => (
                                    <Cell
                                        key={column}
                                        role="columnheader"
                                        isEnd={index === listColumns.length - 1}
                                    >
                                        <Text className="ll-label ll-plate-cell">
                                            {column}
                                        </Text>
                                    </Cell>
                                ))}
                            </Row>
                            {plate.rows.map((row, index) => (
                                <ListRow
                                    key={`${row.rank}-${row.name}`}
                                    row={row}
                                    reveal={reveal}
                                    index={index}
                                />
                            ))}
                        </Stack>
                    )}
                </Row>
                {plate.unlocks.length > 0 && (
                    <Stack
                        gap={Gap.None}
                        align={Align.Stretch}
                        className={`ll-plate-unlocks${readLandClass(reveal, BeatKind.Unlock)}`}
                    >
                        <Row
                            gap={Gap.None}
                            justify={Justify.Between}
                            className="ll-plate-unlocks-head"
                        >
                            <Row
                                gap={Gap.None}
                                className="ll-label ll-plate-label"
                            >
                                <Icon
                                    name="arrow-big-up"
                                    className="size-[calc(var(--hud-unit)*16)]"
                                />
                                Unlocked
                            </Row>
                            {/* The ladder's key, where a player looks after a
                            rise. */}
                            <QuietKey
                                input={lanterns.actions.ladder}
                                label="Lantern levels"
                                onPress={openLadder}
                            />
                        </Row>
                        <Row
                            gap={Gap.None}
                            align={Align.Stretch}
                            role="list"
                            aria-label="Unlocked"
                            className={`ll-lw-gives ll-plate-gives${readGivesClass(plate)}`}
                        >
                            {plate.unlocks.map((gift, index) => (
                                <GiftTile
                                    key={gift.key}
                                    gift={gift}
                                    className={readLandClass(
                                        reveal,
                                        BeatKind.Unlock,
                                        index,
                                        Landing.Pop,
                                    )}
                                />
                            ))}
                        </Row>
                    </Stack>
                )}
            </Stack>
            {/*  The reveal fades a wrapper, since the button's own entrance
                 sets its opacity inline. */}
            <Stack
                gap={Gap.None}
                align={Align.Stretch}
                className={`ll-plate-action${readLandClass(reveal, BeatKind.Action)}`}
            >
                <MainAction
                    ref={primaryRef}
                    input={characters.inputs.jump}
                    label="Continue"
                    tone={isLost ? CardTone.Cold : CardTone.Warm}
                    onPress={onContinue}
                />
            </Stack>
        </LitCard>
    );
}
