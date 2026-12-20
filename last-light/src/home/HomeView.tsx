import {
    Align,
    Button,
    ButtonVariant,
    formatHudLength,
    Gap,
    Hud,
    Icon,
    InCanvas,
    InputPrompt,
    Justify,
    Panel,
    readKeyLabel,
    Row,
    Slot,
    Stack,
    takeInput,
    Text,
    useAction,
    useCoarsePointer,
    useWorld,
    useWorldRead,
} from "@spawnite/engine";
import { useInventory } from "@spawnite/engine/inventory";
import { palette as uiPalette } from "@spawnite/ui";
import { useEffect, useState, type PropsWithChildren } from "react";
import { putItemInHandAway, takeItemInHand } from "../inventory/hand";
import { hudType } from "../hud/type";
import { usePlantTool } from "../lantern/toolStore";
import { arms } from "../weapons/arms.plugin";
import {
    describeAllowance,
    isAllowanceNear,
    readPieceAllowance,
} from "./allowance";
import {
    BuildWheel,
    describeCostAgainst,
    hasFacingAt,
    PiecePicture,
    readHoldings,
    RightMouseCap,
} from "./BuildWheel";
import { GuideStep, useGuidedClass, useGuideStep } from "./buildGuide";
import {
    isKeyFaded,
    isPieceCountShown,
    keySeenSeconds,
    type KeyHint,
} from "./hammerHints";
import { GuideOverlay } from "./GuideOverlay";
import { HomeRefundNotice } from "./HomeRefundNotice";
import { HomeSounds } from "./HomeSounds";
import { HomeTool, readPreviewLine, readTurnedHand } from "./HomeTool";
import { homes } from "./home.plugin";
import { hammerItem, materialNames } from "./materials";
import {
    buildTabs,
    listTabPieces,
    readPieceTab,
    stepOpenPiece,
    tabNames,
    type BuildTab,
} from "./palette";
import { Facing, Material, pieceRows } from "./pieces";
import {
    HammerMode,
    markKeySeen,
    pressTurn,
    takePiece,
    toggleTakeDown,
    useHammer,
} from "./toolStore";
import {
    isHinged,
    isTurnedInHand,
    readPlacedTurnLabel,
    readTurnLabel,
} from "./turn";
import { walkInputs, WheelPresses } from "./WheelPresses";
import {
    holdSheetInput,
    isPickerOpen,
    OfferState,
    readOfferCost,
    readOfferFacing,
    readPieceOffer,
    showPieceSheet,
    useBuildWheel,
} from "./wheel";

//  The homes plugin's component: the hammer's keys, its preview and its
//  wheel while it is out, the strip at the screen's foot that names the
//  piece in hand, its cost and the keys, the home's count at the top
//  right, and the line under the crosshair that says what a click does or
//  why it may not. A phone picks from a sheet instead of the wheel.

/** The red a refusal reads in. */
const refusedInk = "#ffb0a4";
/** The amber take-down reads in, apart from a refusal's red: a piece
 *  marked to come down is allowed, not refused. */
const takeDownInk = "#ffb453";

/** What the strip says of the piece in hand: its name, its facing where it
 *  takes one, or "Take down". */
export function readStripTitle(state: {
    mode: HammerMode;
    piece: keyof typeof pieceRows;
    facing: Facing;
}) {
    if (state.mode === HammerMode.Remove) return "Take down";
    const name = pieceRows[state.piece].displayName;
    return readOfferFacing(state.piece, state.facing) === Facing.Blackwood
        ? `${name}, ${materialNames[Material.Blackwood]}`
        : name;
}

/** One key and what it does, in the strip. */
function StripKey({
    hint,
    label,
    isBarred = false,
    isQuiet = false,
    guided = "",
    children,
}: PropsWithChildren<{
    /** What the key does, by which the page counts it seen, whatever its
     *  words: two keys can share words in two modes. */
    hint: KeyHint;
    label: string;
    /** Refused here and now: drawn down, behind the refusal's sign. */
    isBarred?: boolean;
    /** Drawn down while another view speaks for it. */
    isQuiet?: boolean;
    /** The class that lights it as the first build's next press. */
    guided?: string;
}>) {
    const placements = useHammer((state) => state.placements);
    const seenKeys = useHammer((state) => state.seenKeys);
    const isFaded = isKeyFaded(hint, {
        placements,
        step: useGuideStep(),
        seenKeys,
        isBarred,
    });
    //  A key shown for a while counts as seen, so it may fade later.
    const isSeen = seenKeys.includes(hint);
    useEffect(() => {
        if (isSeen) return;
        const timer = setTimeout(
            () => markKeySeen(hint),
            keySeenSeconds * 1000,
        );
        return () => clearTimeout(timer);
    }, [isSeen, hint]);
    //  The fade on a wrapper of its own, so the refused and quiet dimming
    //  inside it still changes at once.
    return (
        <Row
            gap={Gap.None}
            aria-hidden={isFaded ? true : undefined}
            className="ll-hammer-key shrink-0"
            style={{ opacity: isFaded ? 0 : 1 }}
        >
            <Row
                gap={Gap.None}
                align={Align.Center}
                className={`shrink-0 whitespace-nowrap ${guided}`}
                style={{
                    gap: formatHudLength(7),
                    opacity: isBarred || isQuiet ? 0.45 : 1,
                }}
            >
                {isBarred && (
                    <Row
                        gap={Gap.None}
                        style={{
                            width: formatHudLength(15),
                            height: formatHudLength(15),
                            color: refusedInk,
                        }}
                    >
                        <Icon name="ban" className="size-full" />
                    </Row>
                )}
                <Text style={hudType(15)}>{children}</Text>
                <Text className="hud-label" style={hudType(14, "#ddd6ca")}>
                    {label}
                </Text>
            </Row>
        </Row>
    );
}

/** The strip at the screen's foot while the hammer is out: the piece in
 *  hand, its picture and cost against the bag, and the keys. */
function HammerStrip() {
    const mode = useHammer((state) => state.mode);
    const piece = useHammer((state) => state.piece);
    const facing = useHammer((state) => state.facing);
    const turnable = useHammer((state) => state.turnable);
    const isCoarse = useCoarsePointer();
    const holdings = useWorldRead(readHoldings);
    const isRemoving = mode === HammerMode.Remove;
    const faced = readOfferFacing(piece, facing);
    const costs = holdings
        ? describeCostAgainst(readOfferCost(piece, faced), holdings.counts)
        : [];
    const offer = holdings ? readPieceOffer(piece, facing, holdings) : null;
    const refusalLine = useHammer((state) => state.refusalLine);
    const isPending = useHammer((state) => state.isPending);
    const isAimed = useHammer((state) => state.isAimed);
    const isLoading = useHammer((state) => state.isLoading);
    const line = readPreviewLine({
        mode,
        piece,
        refusalLine,
        isPending,
        isAimed,
        isLoading,
    });
    const isRefused = line.isRefused;
    //  While the wheel is open its hub describes the piece, so the strip's
    //  piece and its click step back.
    const isWheelOpen = useBuildWheel((state) => state.isOpen);
    const guidedWheel = useGuidedClass(GuideStep.Wheel);
    return (
        <Panel
            slot={Slot.Bottom}
            order={-2}
            className="items-center"
            style={{ margin: `0 0 ${formatHudLength(18)}` }}
        >
            <Row
                aria-label="Hammer"
                gap={Gap.None}
                align={Align.Center}
                justify={Justify.Between}
                className="hud-plate"
                style={{
                    gap: formatHudLength(20),
                    minWidth: formatHudLength(isCoarse ? 0 : 780),
                    padding: `${formatHudLength(8)} ${formatHudLength(18)} ${formatHudLength(8)} ${formatHudLength(10)}`,
                    //  Amber only for the take-down, the one mode that marks
                    //  a piece to come down.
                    borderBottom: `${formatHudLength(3)} solid ${isRemoving ? takeDownInk : "rgb(255 255 255 / 22%)"}`,
                }}
            >
                <Row
                    gap={Gap.None}
                    align={Align.Center}
                    style={{
                        gap: formatHudLength(10),
                        opacity: isWheelOpen ? 0.4 : 1,
                    }}
                >
                    <Row
                        role="presentation"
                        gap={Gap.None}
                        justify={Justify.Center}
                        style={{
                            width: formatHudLength(52),
                            height: formatHudLength(46),
                        }}
                    >
                        {isRemoving ? (
                            //  The take-down's flag: the mode in its own
                            //  filled colour, apart from any piece.
                            <Row
                                gap={Gap.None}
                                className="size-full items-center justify-center"
                                style={{
                                    padding: formatHudLength(9),
                                    borderRadius: formatHudLength(4),
                                    background: takeDownInk,
                                    color: "rgb(32 18 4)",
                                }}
                            >
                                <Icon name="hammer" className="size-full" />
                            </Row>
                        ) : (
                            <PiecePicture piece={piece} />
                        )}
                    </Row>
                    <Stack gap={Gap.None} style={{ gap: formatHudLength(2) }}>
                        <Text
                            className="font-(family-name:--hud-font) font-semibold whitespace-nowrap"
                            style={hudType(
                                17,
                                isRemoving ? takeDownInk : "var(--hud-ink)",
                            )}
                        >
                            {readStripTitle({ mode, piece, facing })}
                        </Text>
                        {!isRemoving && (
                            <Row
                                gap={Gap.None}
                                style={{ gap: formatHudLength(10) }}
                            >
                                {costs.map((cost) => (
                                    <Text
                                        key={cost.text}
                                        className="hud-number whitespace-nowrap"
                                        style={hudType(
                                            14,
                                            cost.isShort
                                                ? refusedInk
                                                : "var(--hud-ink)",
                                        )}
                                    >
                                        {cost.text}
                                        <Text style={hudType(13, "#bdb6aa")}>
                                            {` · you have ${cost.carried}`}
                                        </Text>
                                    </Text>
                                ))}
                                {offer?.state === OfferState.Locked && (
                                    <Text
                                        style={hudType(14, "var(--hud-accent)")}
                                    >
                                        {`Lantern level ${offer.level}`}
                                    </Text>
                                )}
                            </Row>
                        )}
                        {/*  A touch screen's buttons stand under the
                             crosshair, so its reason reads here. */}
                        {isCoarse && line.text && (
                            <Text
                                className="whitespace-nowrap"
                                style={hudType(
                                    15,
                                    isRefused
                                        ? refusedInk
                                        : "var(--hud-ink-muted)",
                                )}
                            >
                                {line.text}
                            </Text>
                        )}
                    </Stack>
                </Row>
                {!isCoarse && (
                    <Row
                        gap={Gap.None}
                        align={Align.Center}
                        style={{ gap: formatHudLength(18) }}
                    >
                        <StripKey
                            hint={isRemoving ? "remove" : "place"}
                            label={isRemoving ? "Take down" : "Place"}
                            isBarred={isRefused && !isWheelOpen}
                            isQuiet={
                                isWheelOpen || (!isRefused && !line.canAct)
                            }
                        >
                            <Text className={uiPalette.hudKey}>
                                {readKeyLabel("MouseLeft")}
                            </Text>
                        </StripKey>
                        {!isRemoving && isTurnedInHand(piece) && (
                            <StripKey
                                hint="turn-in-hand"
                                label={readTurnLabel(piece)}
                            >
                                <InputPrompt input={arms.actions.reload} />
                            </StripKey>
                        )}
                        {isRemoving && turnable !== null && (
                            <StripKey
                                hint="turn-placed"
                                label={readPlacedTurnLabel(turnable)}
                            >
                                <InputPrompt input={arms.actions.reload} />
                            </StripKey>
                        )}
                        <StripKey
                            hint={isRemoving ? "to-build" : "to-take-down"}
                            label={isRemoving ? "Back to build" : "Take down"}
                        >
                            <InputPrompt input={homes.actions.takeDown} />
                        </StripKey>
                        <StripKey
                            hint="wheel"
                            label="Hold for pieces"
                            guided={guidedWheel}
                        >
                            <RightMouseCap />
                        </StripKey>
                    </Row>
                )}
            </Row>
        </Panel>
    );
}

/** The home's count against its cap at the top right, near the cap in
 *  amber, or while the wheel is open. */
function HomeCount() {
    const allowance = useWorldRead(readPieceAllowance);
    const isWheelOpen = useBuildWheel((state) => state.isOpen);
    if (!allowance || !isPieceCountShown(allowance, isWheelOpen)) return null;
    const isNear = isAllowanceNear(allowance);
    return (
        <Panel slot={Slot.TopRight} order={-1} className="items-end">
            <Text
                aria-label="Home pieces"
                className="hud-plate hud-number"
                style={{
                    ...hudType(
                        18,
                        isNear ? "var(--hud-accent)" : "var(--hud-ink)",
                    ),
                    padding: `${formatHudLength(5)} ${formatHudLength(12)}`,
                    margin: `${formatHudLength(8)} ${formatHudLength(16)} 0 0`,
                }}
            >
                {describeAllowance(allowance)}
            </Text>
        </Panel>
    );
}

/** The line under the crosshair: why a click may not act, or where to
 *  build while the aim meets nothing. */
function AimLine() {
    const mode = useHammer((state) => state.mode);
    const piece = useHammer((state) => state.piece);
    const refusalLine = useHammer((state) => state.refusalLine);
    const isPending = useHammer((state) => state.isPending);
    const isAimed = useHammer((state) => state.isAimed);
    const isLoading = useHammer((state) => state.isLoading);
    const isCoarse = useCoarsePointer();
    //  An open picker holds the click, and the wheel's hub reads the piece.
    const isPicking = useBuildWheel(isPickerOpen);
    //  A touch screen reads the line in the strip, clear of its buttons.
    if (isPicking || isCoarse) return null;
    const { text, isRefused } = readPreviewLine({
        mode,
        piece,
        refusalLine,
        isPending,
        isAimed,
        isLoading,
    });
    if (!text) return null;
    return (
        <Panel slot={Slot.Center} className="pointer-events-none items-center">
            <Row
                gap={Gap.None}
                align={Align.Center}
                className={isRefused ? undefined : "hud-plate"}
                style={{
                    //  Under the crosshair, clear of it.
                    marginTop: formatHudLength(110),
                    gap: formatHudLength(8),
                    padding: `${formatHudLength(isRefused ? 7 : 4)} ${formatHudLength(14)}`,
                    background: isRefused ? "rgb(120 24 14 / 94%)" : undefined,
                    outline: isRefused
                        ? `${formatHudLength(1)} solid #ff7a66`
                        : mode === HammerMode.Remove
                          ? `${formatHudLength(1)} solid ${takeDownInk}`
                          : undefined,
                }}
            >
                {isRefused && (
                    <Row
                        gap={Gap.None}
                        style={{
                            width: formatHudLength(19),
                            height: formatHudLength(19),
                            color: "#fff4ef",
                        }}
                    >
                        <Icon name="ban" className="size-full" />
                    </Row>
                )}
                <Text
                    className="font-(family-name:--hud-font) font-semibold whitespace-nowrap"
                    style={hudType(
                        isRefused ? 18 : 17,
                        isRefused
                            ? "#fff4ef"
                            : mode === HammerMode.Remove
                              ? takeDownInk
                              : "var(--hud-ink)",
                    )}
                >
                    {text}
                </Text>
            </Row>
        </Panel>
    );
}

/** A phone's picker: a sheet at the screen's foot with the same tabs and
 *  pictures, a tap on a piece takes it and closes the sheet. */
function PieceSheet({ onClose }: { onClose: () => void }) {
    //  While it shows, the sheet holds the input as the wheel does: the
    //  walk goes on, no other key, prompt or world tap acts, and the
    //  engine's `cancel` shuts it.
    useEffect(() => {
        holdSheetInput(true);
        const stopInput = takeInput({
            keepInputs: walkInputs,
            onCancel: onClose,
        });
        return () => {
            stopInput();
            holdSheetInput(false);
        };
    }, [onClose]);
    const [tab, setTab] = useState<BuildTab>(
        () => readPieceTab(useHammer.getState().piece) ?? buildTabs[0],
    );
    const facing = useHammer((state) => state.facing);
    const inHand = useHammer((state) => state.piece);
    const holdings = useWorldRead(readHoldings);
    const hasFacing = holdings ? hasFacingAt(holdings.level) : false;
    return (
        <Panel slot={Slot.Bottom} order={-4} className="items-stretch">
            <Stack
                role="dialog"
                aria-label="Pieces"
                gap={Gap.None}
                className="hud-plate"
                style={{
                    gap: formatHudLength(10),
                    padding: formatHudLength(12),
                    margin: `0 ${formatHudLength(12)} ${formatHudLength(12)}`,
                }}
            >
                <Row gap={Gap.None} style={{ gap: formatHudLength(6) }}>
                    {buildTabs.map((each) => (
                        <Button
                            key={each}
                            variant={ButtonVariant.Plain}
                            pressed={each === tab}
                            onPress={() => setTab(each)}
                            className="hud-label"
                            style={{
                                ...hudType(
                                    16,
                                    each === tab
                                        ? "var(--hud-ink)"
                                        : "var(--hud-ink-muted)",
                                ),
                                borderBottom: `${formatHudLength(3)} solid ${each === tab ? "var(--hud-accent)" : "transparent"}`,
                            }}
                        >
                            {tabNames[each]}
                        </Button>
                    ))}
                    <Row gap={Gap.None} className="grow">
                        {null}
                    </Row>
                    {hasFacing && (
                        <Button
                            variant={ButtonVariant.Plain}
                            onPress={() =>
                                useHammer.setState({
                                    facing:
                                        facing === Facing.Blackwood
                                            ? Facing.Wood
                                            : Facing.Blackwood,
                                })
                            }
                            style={hudType(15)}
                        >
                            {`Facing: ${facing === Facing.Blackwood ? "Blackwood" : "Wood"}`}
                        </Button>
                    )}
                    <Button
                        variant={ButtonVariant.Plain}
                        onPress={onClose}
                        style={hudType(15)}
                    >
                        Close
                    </Button>
                </Row>
                <Row
                    gap={Gap.None}
                    className="flex-wrap"
                    style={{ gap: formatHudLength(8) }}
                >
                    {listTabPieces(tab).map((piece) => {
                        const offer = holdings
                            ? readPieceOffer(piece, facing, holdings)
                            : null;
                        const canTake =
                            offer !== null && offer.state !== OfferState.Locked;
                        return (
                            <Button
                                key={piece}
                                variant={ButtonVariant.Plain}
                                pressed={piece === inHand}
                                disabled={!canTake}
                                label={pieceRows[piece].displayName}
                                onPress={() => {
                                    takePiece(piece);
                                    onClose();
                                }}
                                style={{
                                    width: formatHudLength(96),
                                    opacity: canTake ? 1 : 0.5,
                                }}
                            >
                                <Stack gap={Gap.None} className="items-center">
                                    <Row
                                        role="presentation"
                                        gap={Gap.None}
                                        justify={Justify.Center}
                                        style={{
                                            width: formatHudLength(64),
                                            height: formatHudLength(56),
                                        }}
                                    >
                                        <PiecePicture piece={piece} />
                                    </Row>
                                    <Text style={hudType(13)}>
                                        {pieceRows[piece].displayName}
                                    </Text>
                                    <Text
                                        style={hudType(
                                            12,
                                            "var(--hud-ink-muted)",
                                        )}
                                    >
                                        {offer?.state === OfferState.Locked
                                            ? `Level ${offer.level}`
                                            : describeCostAgainst(
                                                  readOfferCost(
                                                      piece,
                                                      readOfferFacing(
                                                          piece,
                                                          facing,
                                                      ),
                                                  ),
                                                  holdings?.counts ?? {
                                                      [Material.Wood]: 0,
                                                      [Material.Iron]: 0,
                                                      [Material.Blackwood]: 0,
                                                  },
                                              )
                                                  .map((cost) => cost.text)
                                                  .join(", ")}
                                    </Text>
                                </Stack>
                            </Button>
                        );
                    })}
                </Row>
            </Stack>
        </Panel>
    );
}

const closeSheet = () => showPieceSheet(false);

function HammerHud() {
    const isCoarse = useCoarsePointer();
    //  The sheet holds the input as the wheel does: Place, Rotate and Take
    //  down act on nothing while it is open (`isPickerOpen`).
    const isSheetOpen = useBuildWheel((state) => state.isSheetOpen);
    useAction(homes.actions.pieces, {
        onPress: () => showPieceSheet(!useBuildWheel.getState().isSheetOpen),
        enabled: isCoarse,
    });
    //  A change to a fine pointer shuts the sheet, and the wheel serves.
    useEffect(() => {
        if (!isCoarse) closeSheet();
    }, [isCoarse]);
    useEffect(() => closeSheet, []);
    return (
        <Hud>
            {isSheetOpen && isCoarse ? (
                <PieceSheet onClose={closeSheet} />
            ) : (
                <HammerStrip />
            )}
            <HomeCount />
            <AimLine />
            {!isCoarse && <BuildWheel />}
            {!isCoarse && <GuideOverlay />}
        </Hud>
    );
}

/** The hammer's keys while it is out, and its step back on T: the
 *  take-down back to the piece, then the hammer away. The engine's
 *  `cancel` closes the wheel while it is open (`WheelPresses.tsx`). */
function HammerKeys() {
    const world = useWorld();
    const isCoarse = useCoarsePointer();
    const canTurn = useHammer(
        (state) =>
            state.mode === HammerMode.Build && isTurnedInHand(state.piece),
    );
    const isHingeInHand = useHammer((state) => isHinged(state.piece));
    //  In take-down, the aimed placed piece R turns where it stands.
    const turnable = useHammer((state) =>
        state.mode === HammerMode.Remove ? state.turnable : null,
    );
    const isFree = () => !isPickerOpen(useBuildWheel.getState());
    const turn = () => {
        if (!isFree()) return;
        if (useHammer.getState().mode === HammerMode.Remove) pressTurn();
        else
            useHammer.setState((state) => ({
                quarterTurns: readTurnedHand(state),
            }));
    };
    //  Only while the piece turns, so a phone's turn button shows then
    //  alone, as the hint does, named as the hint names it.
    useAction(homes.actions.rotate, {
        onPress: turn,
        enabled: canTurn && !isHingeInHand,
    });
    useAction(homes.actions.turnHinge, {
        onPress: turn,
        enabled:
            (canTurn && isHingeInHand) ||
            (turnable !== null && isHinged(turnable)),
    });
    useAction(homes.actions.turnPlaced, {
        onPress: turn,
        enabled: turnable !== null && !isHinged(turnable),
    });
    //  R, the guns' reload: none is drawn with the hammer out. Off on a
    //  phone, where its touch button would read Reload.
    useAction(arms.actions.reload, {
        onPress: turn,
        enabled: (canTurn || turnable !== null) && !isCoarse,
    });
    useAction(homes.actions.takeDown, {
        onPress: () => {
            if (isFree()) toggleTakeDown();
        },
    });
    //  A locked kind is never taken in hand, as the wheel refuses it.
    const stepKey = (direction: number) => {
        const { piece, facing } = useHammer.getState();
        const holdings = readHoldings(world);
        takePiece(
            stepOpenPiece(
                piece,
                direction,
                (kind) =>
                    !holdings ||
                    readPieceOffer(kind, facing, holdings).state !==
                        OfferState.Locked,
            ),
        );
    };
    useAction(homes.actions.previousPiece, { onPress: () => stepKey(-1) });
    useAction(homes.actions.nextPiece, { onPress: () => stepKey(1) });
    useAction(homes.actions.cancel, {
        onPress: () => {
            if (useHammer.getState().mode === HammerMode.Remove)
                useHammer.setState({ mode: HammerMode.Build });
            else putItemInHandAway(world);
        },
    });
    return null;
}

/** The homes plugin's component: the phone's Hammer button takes the
 *  hammer in hand from its hotbar slot, or puts it away. */
export function HomeView({ children }: PropsWithChildren) {
    const world = useWorld();
    const isCoarse = useCoarsePointer();
    //  The hammer is out while it is the hotbar's item in hand, as the
    //  page has selected it.
    const isHolding = useInventory(
        (state) => state.itemInHand?.item === hammerItem,
    );
    const hasItemInHand = useInventory((state) => state.itemInHand !== null);
    useEffect(() => {
        useHammer.setState({
            isHolding,
            refusalLine: null,
            isAimed: false,
            turnable: null,
        });
    }, [isHolding]);
    //  One tool in hand at a time: the lantern out puts the item in hand
    //  away, and an item taken in hand puts the lantern away, so one click
    //  acts once.
    const isPlanting = usePlantTool((state) => state.isHolding);
    useEffect(() => {
        if (isPlanting) putItemInHandAway(world);
    }, [isPlanting, world]);
    useEffect(() => {
        if (hasItemInHand) usePlantTool.setState({ isHolding: false });
    }, [hasItemInHand]);
    //  The button takes the first hotbar slot that holds the hammer; with
    //  the hammer in the bag alone it does nothing.
    useAction(homes.actions.hammer, {
        onPress: () => {
            if (useHammer.getState().isHolding) putItemInHandAway(world);
            else takeItemInHand(world, hammerItem);
        },
    });
    return (
        <>
            {children}
            <HomeRefundNotice />
            <HomeSounds />
            {isHolding && !isPlanting && (
                <>
                    <HomeTool />
                    <HammerKeys />
                    {!isCoarse && (
                        <InCanvas>
                            <WheelPresses />
                        </InCanvas>
                    )}
                    <HammerHud />
                </>
            )}
        </>
    );
}
