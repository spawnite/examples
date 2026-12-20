import {
    formatHudLength,
    Gap,
    Icon,
    Justify,
    Panel,
    readKeyLabel,
    readLocalCharacter,
    readLocalPlayer,
    readPlayerId,
    Row,
    Slot,
    Stack,
    Text,
    useWorldRead,
} from "@spawnite/engine";
import type { World } from "@spawnite/engine/core";
import { countItem } from "@spawnite/engine/inventory";
import { palette as uiPalette } from "@spawnite/ui";
import type { CSSProperties } from "react";
import { ItemPicture } from "../items/ItemPicture";
import { OpenCardKind, useCardOpen } from "../hud/openCard";
import { hudType } from "../hud/type";
import { materialNames } from "./materials";
import { buildTabs, listTabPieces, tabNames } from "./palette";
import { Facing, facingLevels, Material, HomePiece, pieceRows } from "./pieces";
import { readBuildLevel } from "./rules";
import { HammerMode, useHammer } from "./toolStore";
import {
    OfferState,
    readOfferCost,
    readOfferFacing,
    readPieceHint,
    readPieceOffer,
    readSliceMiddle,
    readSliceSpan,
    useBuildWheel,
    WheelTargetKind,
    wheelRadii,
    wheelTapHint,
    type Holdings,
    type PieceOffer,
} from "./wheel";

//  The hammer's wheel as the player sees it, mounted only while it is
//  open: a ring of the tab's pieces, each its own picture, round a hub
//  that names the piece in focus, its cost against what the player
//  carries and the level that unlocks it, with the take-down at the hub's
//  foot and the facing at its head. The tabs stand over the ring.

/** The ring's fill and edge, at rest, in focus and locked. The slices
 *  meet with no gap, a thin line between them, so the world never shows
 *  through the ring. */
const ringLooks = {
    rest: { fill: "rgb(10 12 11 / 93%)", edge: "rgb(255 255 255 / 12%)" },
    focus: { fill: "rgb(112 66 18 / 96%)", edge: "var(--hud-accent)" },
    /** In focus to read why, and not to be picked. */
    barred: { fill: "rgb(46 40 36 / 96%)", edge: "#c9c0b4" },
    hub: { fill: "rgb(5 6 6 / 94%)", edge: "rgb(255 255 255 / 18%)" },
} as const;
/** The red a short material reads in, the refusal's. */
const shortInk = "#ffb0a4";
/** A locked piece's picture: its colour drawn down, so the piece still
 *  reads under its lock. */
const lockedLook = "saturate(0.35) brightness(0.7)";

/** What the wheel reads of the local player, or null on a page with none:
 *  the group's level and the bag's materials. */
export function readHoldings(world: World): Holdings | null {
    const player = readLocalPlayer(world);
    const character = readLocalCharacter(world);
    if (!player || !character) return null;
    return {
        level: readBuildLevel(world, readPlayerId(player)),
        counts: {
            [Material.Wood]: countItem(character, Material.Wood),
            [Material.Iron]: countItem(character, Material.Iron),
            [Material.Blackwood]: countItem(character, Material.Blackwood),
        },
    };
}

/** Whether a player at `level` may face pieces with blackwood. */
export function hasFacingAt(level: number) {
    return level >= facingLevels[Facing.Blackwood];
}

/** A point `radius` from the middle at `degrees` clockwise from the top. */
function readPoint(radius: number, degrees: number) {
    const turn = (degrees * Math.PI) / 180;
    return `${(Math.sin(turn) * radius).toFixed(2)} ${(-Math.cos(turn) * radius).toFixed(2)}`;
}

/** The slice round `middle` degrees, `span` wide, as an SVG path. */
function readSlice(middle: number, span: number) {
    const from = middle - span / 2;
    const to = middle + span / 2;
    const { outer, hub } = wheelRadii;
    const large = to - from > 180 ? 1 : 0;
    return `M ${readPoint(hub, from)} L ${readPoint(outer, from)} A ${outer} ${outer} 0 ${large} 1 ${readPoint(outer, to)} L ${readPoint(hub, to)} A ${hub} ${hub} 0 ${large} 0 ${readPoint(hub, from)} Z`;
}

/** A cost against what the bag holds, as "3 Wood (12)": each material it
 *  takes, with the count carried. */
export function describeCostAgainst(
    cost: Readonly<Partial<Record<Material, number>>>,
    counts: Readonly<Record<Material, number>>,
) {
    return Object.values(Material)
        .filter((material) => (cost[material] ?? 0) > 0)
        .map((material) => ({
            text: `${cost[material]} ${materialNames[material]}`,
            carried: counts[material] ?? 0,
            isShort: (counts[material] ?? 0) < (cost[material] ?? 0),
        }));
}

/** The open wheel, or nothing while it is shut. */
export function BuildWheel() {
    const isOpen = useBuildWheel((state) => state.isOpen);
    if (!isOpen) return null;
    return <OpenWheel />;
}

function OpenWheel() {
    const tab = useBuildWheel((state) => state.tab);
    const target = useBuildWheel((state) => state.target);
    const isHeld = useBuildWheel((state) => state.isHeld);
    const hasFacing = useBuildWheel((state) => state.hasFacing);
    const x = useBuildWheel((state) => state.x);
    const y = useBuildWheel((state) => state.y);
    const facing = useHammer((state) => state.facing);
    const inHand = useHammer((state) => state.piece);
    const mode = useHammer((state) => state.mode);
    const holdings = useWorldRead(readHoldings);
    const pieces = listTabPieces(tab);
    const offers: PieceOffer[] = holdings
        ? pieces.map((piece) => readPieceOffer(piece, facing, holdings))
        : [];
    const focused =
        target?.kind === WheelTargetKind.Piece
            ? (offers[target.index] ?? null)
            : null;
    const { outer } = wheelRadii;
    const size = outer * 2 + 8;
    const span = readSliceSpan(pieces.length);
    //  As a station's card does: the world dims and blurs under the HUD,
    //  and the toasts and world prompts that would cross the ring hide.
    useCardOpen("buildWheel", OpenCardKind.Station, true);
    return (
        //  The ring alone stands in the slot, so its middle is the
        //  screen's, where the crosshair is; the tabs sit on its top edge,
        //  out of the slot's flow.
        <Panel slot={Slot.Center}>
            <Stack
                role="group"
                aria-label="Pieces"
                gap={Gap.None}
                className="relative"
                style={{
                    width: formatHudLength(size),
                    height: formatHudLength(size),
                }}
            >
                <svg
                    aria-hidden
                    viewBox={`${-size / 2} ${-size / 2} ${size} ${size}`}
                    className="absolute inset-0 size-full"
                >
                    {readDrawOrder(pieces, focused?.piece).map((index) => {
                        const piece = pieces[index];
                        if (piece === undefined) return null;
                        const isFocused = focused?.piece === piece;
                        const look = !isFocused
                            ? ringLooks.rest
                            : focused.state === OfferState.Locked
                              ? ringLooks.barred
                              : ringLooks.focus;
                        return (
                            <path
                                key={piece}
                                d={readSlice(
                                    readSliceMiddle(index, pieces.length),
                                    span,
                                )}
                                fill={look.fill}
                                stroke={look.edge}
                                strokeWidth={isFocused ? 4 : 1.5}
                            />
                        );
                    })}
                    <circle
                        r={wheelRadii.hub}
                        fill={ringLooks.hub.fill}
                        stroke={ringLooks.hub.edge}
                        strokeWidth={1}
                    />
                    {/*  Where the mouse points, past the dead zone. */}
                    {Math.hypot(x, y) >= wheelRadii.dead && (
                        <circle
                            cx={x}
                            cy={y}
                            r={6}
                            fill="var(--hud-ink)"
                            stroke="rgb(0 0 0 / 60%)"
                            strokeWidth={2}
                        />
                    )}
                </svg>
                {offers.map((offer, index) => (
                    <Slice
                        key={offer.piece}
                        offer={offer}
                        middle={readSliceMiddle(index, pieces.length)}
                        isFocused={focused?.piece === offer.piece}
                        isInHand={
                            offer.piece === inHand && mode === HammerMode.Build
                        }
                        isLarge={pieces.length <= 4}
                    />
                ))}
                <TabRow />
                {!isHeld && <TapHint />}
                <Hub
                    focused={focused}
                    inHand={inHand}
                    holdings={holdings}
                    facing={facing}
                    hasFacing={hasFacing}
                    isTakeDownFocused={
                        target?.kind === WheelTargetKind.TakeDown
                    }
                    isFacingFocused={target?.kind === WheelTargetKind.Facing}
                    isRemoving={mode === HammerMode.Remove}
                    isHeld={isHeld}
                    isOutside={Math.hypot(x, y) > wheelRadii.outer}
                />
            </Stack>
        </Panel>
    );
}

/** The slices' indexes in the order they draw: the one in focus last, so
 *  its edge lies over its neighbours'. */
function readDrawOrder(
    pieces: readonly HomePiece[],
    focused: HomePiece | undefined,
) {
    const order = pieces.map((_, index) => index);
    const at = focused === undefined ? -1 : pieces.indexOf(focused);
    return at === -1 ? order : [...order.filter((index) => index !== at), at];
}

/** The three tabs over the ring, the one shown ruled in the accent, each
 *  with its number key, and the mouse wheel that steps them. */
/** Under the ring of a wheel a tap left open: the hold and release that
 *  picks in one move. Only a mouse opens the wheel. */
function TapHint() {
    return (
        <Text
            className="absolute left-1/2 -translate-x-1/2 text-center font-(family-name:--hud-font) font-medium whitespace-nowrap"
            style={{
                ...hudType(17, "#e6dfd2"),
                top: `calc(100% + ${formatHudLength(10)})`,
                padding: `${formatHudLength(4)} ${formatHudLength(12)}`,
                background: "rgb(6 7 7 / 90%)",
            }}
        >
            {wheelTapHint}
        </Text>
    );
}

function TabRow() {
    const tab = useBuildWheel((state) => state.tab);
    return (
        <Row
            role="tablist"
            aria-label="Piece tabs"
            gap={Gap.None}
            justify={Justify.Center}
            className="absolute left-1/2 -translate-x-1/2 items-center"
            style={{
                bottom: `calc(100% + ${formatHudLength(10)})`,
                gap: formatHudLength(4),
                padding: formatHudLength(4),
                background: "rgb(6 7 7 / 97%)",
                outline: `${formatHudLength(1)} solid rgb(255 255 255 / 14%)`,
            }}
        >
            {buildTabs.map((each, index) => {
                const isShown = each === tab;
                return (
                    <Row
                        key={each}
                        role="tab"
                        aria-selected={isShown}
                        gap={Gap.None}
                        className="items-center"
                        style={{
                            gap: formatHudLength(8),
                            padding: `${formatHudLength(6)} ${formatHudLength(16)}`,
                            background: isShown
                                ? "rgb(112 66 18 / 96%)"
                                : "transparent",
                            borderBottom: `${formatHudLength(3)} solid ${isShown ? "var(--hud-accent)" : "transparent"}`,
                        }}
                    >
                        <Text
                            className={uiPalette.hudKey}
                            style={{ fontSize: formatHudLength(15) }}
                        >
                            {index + 1}
                        </Text>
                        <Text
                            className="font-(family-name:--hud-font) font-semibold"
                            style={hudType(
                                20,
                                isShown ? "var(--hud-ink)" : "#cfc8bc",
                            )}
                        >
                            {tabNames[each]}
                        </Text>
                    </Row>
                );
            })}
            {/*  The mouse wheel, said in words apart from the tabs, so it
                 reads as no fourth tab and no key. */}
            <Text
                className="font-(family-name:--hud-font) font-medium whitespace-nowrap"
                style={{
                    ...hudType(14, "#bdb6aa"),
                    padding: `0 ${formatHudLength(10)}`,
                    borderLeft: `${formatHudLength(1)} solid rgb(255 255 255 / 16%)`,
                }}
            >
                Scroll to switch
            </Text>
        </Row>
    );
}

/** One slice's piece: its picture and its name, with a second line where
 *  it cannot be placed yet, the lantern level it waits on or the material
 *  it is short of, a lock beside the level. A locked piece keeps its
 *  picture, drawn down; the piece in hand carries a tag. The slices in the
 *  ring's lower half put the name toward the hub, clear of the rim. A tab
 *  of few pieces draws them larger, so its wide slices are not left empty. */
function Slice({
    offer,
    middle,
    isFocused,
    isInHand,
    isLarge,
}: {
    offer: PieceOffer;
    middle: number;
    isFocused: boolean;
    isInHand: boolean;
    isLarge: boolean;
}) {
    const turn = (middle * Math.PI) / 180;
    const radius = (wheelRadii.outer + wheelRadii.hub) / 2 + 4;
    const isLocked = offer.state === OfferState.Locked;
    const isLower = Math.cos(turn) < -0.5;
    const grow = isLarge ? 1.3 : 1;
    const place: CSSProperties = {
        left: `calc(50% + ${formatHudLength(Math.sin(turn) * radius)})`,
        top: `calc(50% - ${formatHudLength(Math.cos(turn) * radius)})`,
        width: formatHudLength(140 * grow),
    };
    const reason =
        offer.state === OfferState.Locked
            ? { text: `Lantern ${offer.level}`, color: "#d9a35f" }
            : offer.state === OfferState.Short && offer.short
              ? { text: `Need ${materialNames[offer.short]}`, color: shortInk }
              : null;
    return (
        <Stack
            gap={Gap.None}
            className="absolute -translate-x-1/2 -translate-y-1/2 items-center"
            style={{
                ...place,
                gap: formatHudLength(3),
                flexDirection: isLower ? "column-reverse" : undefined,
            }}
        >
            <Row
                role="presentation"
                gap={Gap.None}
                justify={Justify.Center}
                className="relative"
                style={{
                    width: formatHudLength(108 * grow),
                    height: formatHudLength(84 * grow),
                }}
            >
                <Row
                    gap={Gap.None}
                    justify={Justify.Center}
                    className="size-full"
                    style={{
                        filter: isLocked
                            ? lockedLook
                            : "drop-shadow(0 0 3px rgb(0 0 0 / 70%))",
                    }}
                >
                    <PiecePicture piece={offer.piece} />
                </Row>
                {isInHand && (
                    <Text
                        className="absolute top-0 left-1/2 -translate-x-1/2 font-(family-name:--hud-font) font-semibold whitespace-nowrap"
                        style={{
                            ...hudType(14, "rgb(24 20 14)"),
                            //  The HUD's dark text shadow would smear dark
                            //  text on a light tag.
                            textShadow: "none",
                            lineHeight: 1.1,
                            padding: `${formatHudLength(2)} ${formatHudLength(8)}`,
                            borderRadius: formatHudLength(3),
                            background: "#efe6d4",
                        }}
                    >
                        In hand
                    </Text>
                )}
            </Row>
            <Stack gap={Gap.None} className="items-center">
                <Text
                    className="text-center font-(family-name:--hud-font) font-semibold"
                    style={{
                        ...hudType(
                            17,
                            isLocked && !isFocused
                                ? "#a59e93"
                                : isFocused
                                  ? "var(--hud-ink)"
                                  : "#ece6da",
                        ),
                        textShadow: "0 1px 2px rgb(0 0 0 / 80%)",
                    }}
                >
                    {pieceRows[offer.piece].displayName}
                </Text>
                {reason && (
                    <Row
                        gap={Gap.None}
                        className="items-center"
                        style={{ gap: formatHudLength(4), color: reason.color }}
                    >
                        {isLocked && (
                            <Row
                                gap={Gap.None}
                                style={{
                                    width: formatHudLength(13),
                                    height: formatHudLength(13),
                                }}
                            >
                                <Icon name="lock" className="size-full" />
                            </Row>
                        )}
                        <Text
                            className="font-(family-name:--hud-font) font-medium whitespace-nowrap"
                            style={hudType(13, reason.color)}
                        >
                            {reason.text}
                        </Text>
                    </Row>
                )}
            </Stack>
        </Stack>
    );
}

/** A piece's picture, filling its box: rendered from its own models. */
export function PiecePicture({ piece }: { piece: HomePiece }) {
    return (
        <ItemPicture
            item={piece}
            flat="house"
            glyphClassName="size-3/5 text-(--hud-ink-muted)"
            pictureClassName="size-full"
        />
    );
}

/** Where the open wheel's pointer is, for the hub's line. */
export enum HubFocus {
    None = "none",
    Piece = "piece",
    TakeDown = "take-down",
    Facing = "facing",
    /** Past the ring's outside, where a release picks nothing. */
    Outside = "outside",
}

/** What a release, or a click on a wheel left open, does where the
 *  pointer is: picks the piece in focus or keeps the one in hand, takes
 *  the take-down, switches the facing, or closes the wheel. */
export function readHubAction({
    focus,
    isReady,
    isHeld,
    inHand,
    facing,
}: {
    focus: HubFocus;
    /** Whether the piece in focus can be picked. */
    isReady: boolean;
    isHeld: boolean;
    inHand: HomePiece;
    facing: Facing;
}): string {
    const press = isHeld ? "Release" : "Click";
    switch (focus) {
        case HubFocus.None:
            return "Point at a piece";
        case HubFocus.Outside:
            return `${press} to close`;
        case HubFocus.TakeDown:
            return `${press} to take down`;
        case HubFocus.Facing:
            return `${press} for ${facing === Facing.Blackwood ? "wood" : "blackwood"}`;
        case HubFocus.Piece:
            return isReady
                ? `${press} to pick`
                : `Can't pick: ${isHeld ? "release" : "Backspace"} keeps ${pieceRows[inHand].displayName}`;
    }
}

/** The hub: the piece in focus, or the one in hand, with its picture, its
 *  cost against the bag, one material a row, and why it cannot be picked
 *  where it cannot; the take-down at its foot and the facing at its head. */
function Hub({
    focused,
    inHand,
    holdings,
    facing,
    hasFacing,
    isTakeDownFocused,
    isFacingFocused,
    isRemoving,
    isHeld,
    isOutside,
}: {
    focused: PieceOffer | null;
    inHand: HomePiece;
    holdings: Holdings | null;
    facing: Facing;
    hasFacing: boolean;
    isTakeDownFocused: boolean;
    isFacingFocused: boolean;
    isRemoving: boolean;
    isHeld: boolean;
    isOutside: boolean;
}) {
    const shown = focused?.piece ?? inHand;
    const offer =
        focused ?? (holdings ? readPieceOffer(inHand, facing, holdings) : null);
    const faced = readOfferFacing(shown, facing);
    const cost = readOfferCost(shown, faced);
    const costs = holdings ? describeCostAgainst(cost, holdings.counts) : [];
    const isLocked = offer?.state === OfferState.Locked;
    const diameter = (wheelRadii.hub - 10) * 2;
    return (
        <Stack
            gap={Gap.None}
            justify={Justify.Center}
            className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 items-center text-center"
            style={{
                width: formatHudLength(diameter),
                height: formatHudLength(diameter),
                gap: formatHudLength(4),
            }}
        >
            {hasFacing && (
                <HubChip
                    label={`Facing: ${facing === Facing.Blackwood ? "Blackwood" : "Wood"}`}
                    isFocused={isFacingFocused}
                    isOn={facing === Facing.Blackwood}
                />
            )}
            {!focused && (
                <Text className="hud-label" style={hudType(15, "#ddd5c7")}>
                    {isRemoving ? "Taking down" : "In hand"}
                </Text>
            )}
            <Row
                role="presentation"
                gap={Gap.None}
                justify={Justify.Center}
                className="relative"
                style={{
                    width: formatHudLength(190),
                    height: formatHudLength(hasFacing ? 112 : 136),
                }}
            >
                <Row
                    gap={Gap.None}
                    justify={Justify.Center}
                    className="size-full"
                    style={{ filter: isLocked ? lockedLook : undefined }}
                >
                    <PiecePicture piece={shown} />
                </Row>
            </Row>
            <Text
                className="font-(family-name:--hud-font) leading-none font-semibold"
                style={hudType(36)}
            >
                {pieceRows[shown].displayName}
            </Text>
            {readPieceHint(shown) && (
                <Text
                    className="font-(family-name:--hud-font) font-medium"
                    style={hudType(16, "#e6dfd2")}
                >
                    {readPieceHint(shown)}
                </Text>
            )}
            {/*  What stops a placement comes first, in one warning colour: the
                 lock where it is locked, the shortfall where it is short. */}
            {isLocked && (
                <Row
                    gap={Gap.None}
                    className="items-center"
                    style={{
                        gap: formatHudLength(6),
                        color: "var(--hud-accent)",
                    }}
                >
                    <Row
                        gap={Gap.None}
                        style={{
                            width: formatHudLength(18),
                            height: formatHudLength(18),
                        }}
                    >
                        <Icon name="lock" className="size-full" />
                    </Row>
                    <Text
                        className="font-(family-name:--hud-font) font-semibold"
                        style={hudType(18, "var(--hud-accent)")}
                    >
                        {holdings
                            ? `Locked: needs lantern level ${offer.level}, yours is ${holdings.level}`
                            : `Locked: needs lantern level ${offer.level}`}
                    </Text>
                </Row>
            )}
            {offer?.state === OfferState.Short && offer.short && holdings && (
                <Text
                    className="font-(family-name:--hud-font) font-semibold"
                    style={hudType(18, shortInk)}
                >
                    {`Need ${(cost[offer.short] ?? 0) - holdings.counts[offer.short]} more ${materialNames[offer.short]}`}
                </Text>
            )}
            <Stack gap={Gap.None} className="items-center">
                {costs.map((each) => (
                    <Text
                        key={each.text}
                        className="hud-number"
                        style={hudType(
                            19,
                            each.isShort ? shortInk : "var(--hud-ink)",
                        )}
                    >
                        {each.text}
                        <Text style={hudType(17, "#bdb6aa")}>
                            {` · you have ${each.carried}`}
                        </Text>
                    </Text>
                ))}
            </Stack>
            <Text
                className="font-(family-name:--hud-font) font-medium"
                style={hudType(16, "#e6dfd2")}
            >
                {readHubAction({
                    focus: isOutside
                        ? HubFocus.Outside
                        : isTakeDownFocused
                          ? HubFocus.TakeDown
                          : isFacingFocused
                            ? HubFocus.Facing
                            : focused
                              ? HubFocus.Piece
                              : HubFocus.None,
                    isReady:
                        focused !== null && focused.state !== OfferState.Locked,
                    isHeld,
                    inHand,
                    facing,
                })}
            </Text>
            {/*  No key cap: the wheel takes no key but its tabs', and the
                 strip names the take-down's key once it is shut. */}
            <HubChip
                label="Take-down mode"
                isFocused={isTakeDownFocused}
                isOn={isRemoving}
            />
        </Stack>
    );
}

/** One of the hub's two entries, outside the piece slices. */
function HubChip({
    label,
    isFocused,
    isOn,
}: {
    label: string;
    isFocused: boolean;
    isOn: boolean;
}) {
    return (
        <Row
            gap={Gap.None}
            className="items-center"
            style={{
                gap: formatHudLength(6),
                padding: `${formatHudLength(4)} ${formatHudLength(12)}`,
                borderRadius: formatHudLength(14),
                background: isFocused
                    ? "rgb(150 86 20 / 94%)"
                    : isOn
                      ? "rgb(112 66 18 / 90%)"
                      : "transparent",
                outline: `${formatHudLength(isFocused ? 2 : 1)} solid ${isFocused ? "#ffc070" : "rgb(255 255 255 / 16%)"}`,
            }}
        >
            <Text
                className="font-(family-name:--hud-font) font-medium"
                style={hudType(14, "#d8d1c5")}
            >
                {label}
            </Text>
        </Row>
    );
}

/** The right mouse button as a key cap, where no binding names it. */
export function RightMouseCap() {
    return (
        <Text className={uiPalette.hudKey}>{readKeyLabel("MouseRight")}</Text>
    );
}
