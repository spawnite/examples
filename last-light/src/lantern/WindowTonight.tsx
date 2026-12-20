import { boostNames, BoostStep } from "../night/boost";
import { readHelperPay } from "../night/record";
import { PressArea } from "./PressArea";
import {
    Align,
    Button,
    ButtonVariant,
    engineActions,
    Gap,
    Heading,
    Icon,
    Justify,
    Row,
    Stack,
    Text,
} from "@spawnite/engine";
import type { Entity } from "@spawnite/engine/core";
import type { ReactNode } from "react";
import { formatClock } from "../hud/clock";
import { LockedAction, QuietKey } from "../hud/Card";
import { difficultyNames } from "../night/homeNight";
import { difficultyOrder, NightDifficulty } from "../night/difficulty";
import { restSeconds } from "../night/rest";
import type { NightPick } from "../night/ringing";
import type { Material } from "../gathering/resources";
import {
    formatBellWaitLine,
    helperStartNeed,
    isReplayPicked,
    type BoostCard,
    type DifficultyCard,
    type LanternWindowState,
    readMissing,
    type StartState,
} from "./windowState";
import { Amounts, Check, EmberPicture } from "./WindowThings";

//  The right plate of the lantern's window: the night set up, who fights it,
//  what it pays and what a loss returns, and the start.

/** A helper on the home's card. */
export interface WindowHelper {
    player: Entity;
    account: string;
    name: string;
}

/** What the right plate does with a press. */
export interface TonightOrders {
    onPick: (pick: NightPick) => void;
    onOpen: (isOpen: boolean) => void;
    onDismiss: (helper: WindowHelper) => void;
    onStopWaiting: () => void;
    onClose: () => void;
    /** The start's press and its release. */
    onHold: () => void;
    onRelease: () => void;
}

/** Rise or repeat, for a home with both. */
function NightSwitch({
    state,
    onPick,
}: {
    state: LanternWindowState;
    onPick: (pick: NightPick) => void;
}) {
    const choice = (isRise: boolean, label: string) => (
        <Button
            variant={ButtonVariant.Plain}
            className={`ll-lw-tab${state.pick.isRise === isRise ? " ll-chosen" : ""}`}
            classNames={{ icon: "ll-lw-put-face" }}
            aria-pressed={state.pick.isRise === isRise}
            //  A helper reads the home's night and sets none of it.
            disabled={state.isHelper}
            //  The other night starts with no boost: its price and whether
            //  it opens differ.
            onPress={() =>
                onPick({
                    isRise,
                    difficulty: NightDifficulty.Standard,
                    boost: BoostStep.None,
                })
            }
        >
            {label}
        </Button>
    );
    return (
        <Row
            gap={Gap.None}
            role="group"
            aria-label="The night"
            className="ll-lw-tabs"
        >
            {choice(true, `Rise to level ${state.nextLevel}`)}
            {choice(false, `Replay level ${state.level}`)}
        </Row>
    );
}

/** A difficulty's rank as moons, one, two or three. */
function Moons({ difficulty }: { difficulty: NightDifficulty }) {
    return (
        <Row gap={Gap.None} className="ll-lw-moons">
            {Array.from(
                { length: difficultyOrder.indexOf(difficulty) + 1 },
                (_, index) => (
                    <Icon
                        key={index}
                        name="moon"
                        className="ll-lw-moon text-current"
                    />
                ),
            )}
        </Row>
    );
}

/** One difficulty. */
function Difficulty({
    card,
    isRise,
    boost,
    isShared,
    isReadOnly,
    onPick,
}: {
    card: DifficultyCard;
    isRise: boolean;
    boost: BoostStep;
    /** Whether a hold pays more than one player. */
    isShared: boolean;
    isReadOnly: boolean;
    onPick: (pick: NightPick) => void;
}) {
    const { difficulty, isChosen, lockedBy, moreCreatures, waves, pot } = card;
    return (
        <Button
            variant={ButtonVariant.Plain}
            disabled={lockedBy !== null || isReadOnly}
            className={`ll-lw-choice${isChosen ? " ll-chosen" : ""}${lockedBy === null ? "" : " ll-lw-locked"}`}
            classNames={{ icon: "ll-lw-choice-face" }}
            label={`${difficultyNames[difficulty]}${lockedBy === null ? "" : `, ${lockedBy}`}`}
            onPress={() => onPick({ isRise, difficulty, boost })}
        >
            <Row gap={Gap.None} justify={Justify.Between}>
                <Moons difficulty={difficulty} />
                {isChosen && <Check />}
                {lockedBy !== null && (
                    <Icon name="lock" className="ll-lw-lock text-current" />
                )}
            </Row>
            <Text className="ll-display ll-lw-choice-name">
                {difficultyNames[difficulty]}
            </Text>
            {/*  A replay's lock opens with a hold, which the card names. No
                 hold opens a rise's, so the lock alone says it. */}
            <Text className="ll-body ll-lw-choice-line">
                {lockedBy !== null && !isRise
                    ? lockedBy
                    : moreCreatures === 0
                      ? `${waves} waves`
                      : `+${moreCreatures} creatures`}
            </Text>
            {/*  A helper reads the helper's pay, which is theirs. */}
            <Text className="ll-body ll-lw-choice-pay">
                <Text className="ll-number ll-lw-pay">
                    +{isReadOnly ? readHelperPay(pot) : pot}
                </Text>
                <EmberPicture />
                {isReadOnly ? "for you" : isShared && "each"}
            </Text>
        </Button>
    );
}

/** A boost card's name for a screen reader: its step, what it adds and
 *  its price, as the card shows them. */
function readBoostCardLabel(
    { step, price, effects }: BoostCard,
    isShared: boolean,
) {
    const cost =
        step === BoostStep.None
            ? "free"
            : `${price} embers${isShared ? " each" : ""}`;
    return [boostNames[step], ...effects, cost].join(", ");
}

/** One step of the boost. */
function Boost({
    card,
    pick,
    isShared,
    isReadOnly,
    onPick,
}: {
    card: BoostCard;
    pick: NightPick;
    /** Whether the price is paid for more than one player. */
    isShared: boolean;
    isReadOnly: boolean;
    onPick: (pick: NightPick) => void;
}) {
    const { step, isChosen, price, effects } = card;
    return (
        <Button
            variant={ButtonVariant.Plain}
            disabled={isReadOnly}
            className={`ll-lw-choice ll-lw-boost${isChosen ? " ll-chosen" : ""}`}
            classNames={{ icon: "ll-lw-choice-face" }}
            label={readBoostCardLabel(card, isShared)}
            onPress={() => onPick({ ...pick, boost: step })}
        >
            <Text className="ll-display ll-lw-choice-name">
                {boostNames[step]}
            </Text>
            {effects.map((effect) => (
                <Text key={effect} className="ll-body ll-lw-choice-line">
                    {effect}
                </Text>
            ))}
            <Row
                gap={Gap.None}
                justify={Justify.Between}
                className="ll-body ll-lw-choice-pay"
            >
                {step === BoostStep.None ? (
                    <Text>Free</Text>
                ) : (
                    <Text className="ll-lw-pay-each">
                        <Text className="ll-number ll-lw-pay">{price}</Text>
                        <EmberPicture />
                        {isShared && "each"}
                    </Text>
                )}
                {isChosen && <Check />}
            </Row>
        </Button>
    );
}

/** The boost's rule beside its label, the same on every pick. */
const boostSpentLine = "Spent win or lose";

/** The boost's slider, priced a head. Each card says what its step adds,
 *  and a pick changes no card's size, so choosing one moves nothing below
 *  the row. */
function BoostPicker({
    state,
    onPick,
}: {
    state: LanternWindowState;
    onPick: (pick: NightPick) => void;
}) {
    const { boost, pick } = state;
    return (
        <Stack gap={Gap.None} align={Align.Stretch}>
            <Row
                gap={Gap.None}
                justify={Justify.Between}
                className="ll-lw-section"
            >
                <Text className="ll-label">Boost</Text>
                <Text className="ll-body ll-lw-boost-rule">
                    {boostSpentLine}
                </Text>
            </Row>
            <Row
                gap={Gap.None}
                align={Align.Stretch}
                className="ll-lw-choices ll-lw-boosts"
            >
                {boost.cards.map((card) => (
                    <Boost
                        key={card.step}
                        card={card}
                        pick={pick}
                        isShared={boost.heads > 1}
                        isReadOnly={state.isHelper}
                        onPick={onPick}
                    />
                ))}
            </Row>
        </Stack>
    );
}

/** The level-1 home's one night, which asks nothing. */
function FirstNight({ waves }: { waves: number }) {
    return (
        <Stack gap={Gap.None} className="ll-lw-first-night">
            <Icon name="moon" className="ll-lw-first-moon text-current" />
            <Text className="ll-display ll-lw-first-name">Rise to level 2</Text>
            <Text className="ll-body ll-lw-first-waves">
                {waves} waves. Keep the flame alive.
            </Text>
        </Stack>
    );
}

/** One player in who fights: a start now lists the one with the check and
 *  leaves the dashed one out. `standing` says so on a hover and to a
 *  screen reader. */
function FighterChip({
    name,
    standing,
    isIn,
    isHelper = false,
    onDismiss,
}: {
    name: string;
    /** Such as "outside", none for a member inside the ring. */
    standing: readonly string[];
    isIn: boolean;
    isHelper?: boolean;
    /** Takes a helper off the night, for a member. */
    onDismiss?: () => void;
}) {
    const label = [name, ...standing].join(", ");
    const className = `ll-lw-chip${isIn ? " ll-in" : ""}${isHelper ? " ll-helper" : ""}`;
    const face = (
        <>
            {isHelper ? (
                <Icon name="users" className="ll-lw-chip-icon text-current" />
            ) : (
                isIn && <Check />
            )}
            <Text className="ll-lw-chip-name" title={label}>
                {name}
            </Text>
        </>
    );
    return onDismiss ? (
        <Button
            variant={ButtonVariant.Plain}
            className={className}
            classNames={{ icon: "ll-lw-put-face" }}
            label={`Take ${name} off the night`}
            onPress={onDismiss}
        >
            {face}
            <Icon name="x" className="ll-lw-chip-icon text-current" />
        </Button>
    ) : (
        <Text className={className} aria-label={label}>
            {face}
        </Text>
    );
}

/** The most chips the two rows hold. */
const mostChips = 8;

/** The members as two counts, where their names leave the helpers no
 *  room: those a start now lists, and those outside the ring. */
function MemberCounts({
    inside,
    outside,
    isFolded,
}: {
    inside: number;
    outside: number;
    /** Whether the two share one chip, which leaves the helpers room. */
    isFolded: boolean;
}) {
    if (isFolded && inside > 0 && outside > 0)
        return (
            <Text className="ll-lw-chip ll-in ll-count">
                <Check />
                {inside} in, {outside} out
            </Text>
        );
    return (
        <>
            {inside > 0 && (
                <Text className="ll-lw-chip ll-in ll-count">
                    <Check />
                    {inside} inside
                </Text>
            )}
            {outside > 0 && (
                <Text className="ll-lw-chip ll-count">{outside} outside</Text>
            )}
        </>
    );
}

/** Who a start now would list, and who it would not. */
function WhoFights({
    state,
    helpers,
    isOpen,
    isMember,
    orders,
}: {
    state: LanternWindowState;
    helpers: readonly WindowHelper[];
    isOpen: boolean;
    isMember: boolean;
    orders: TonightOrders;
}) {
    const members = state.spots.filter(({ isHelper }) => !isHelper);
    const inside = members.filter(({ isIn }) => isIn).length;
    //  The bill's helpers, which a member who joined the home has left,
    //  whatever the card still holds.
    const shown = helpers.flatMap((helper) => {
        const spot = state.helpers.find(
            ({ account }) => account === helper.account,
        );
        return spot ? [{ helper, spot }] : [];
    });
    const isYou = (helper: WindowHelper) =>
        state.spots.some(
            (spot) => spot.isYou && spot.account === helper.account,
        );
    return (
        <Stack gap={Gap.None} align={Align.Stretch}>
            <Row
                gap={Gap.None}
                justify={Justify.Between}
                className="ll-lw-section"
            >
                <Text className="ll-label">Who fights</Text>
                {isMember && (
                    <Button
                        variant={ButtonVariant.Plain}
                        className="ll-lw-switch"
                        classNames={{ icon: "ll-lw-put-face" }}
                        label={
                            isOpen
                                ? "Helpers on: others may ask to join the night"
                                : "Helpers off: your home alone"
                        }
                        pressed={isOpen}
                        onPress={() => orders.onOpen(!isOpen)}
                    >
                        <Icon
                            name={isOpen ? "users" : "lock"}
                            className="ll-lw-chip-icon text-current"
                        />
                        {isOpen ? "Helpers on" : "Helpers off"}
                    </Button>
                )}
            </Row>
            <Row gap={Gap.None} className="ll-lw-chips">
                {inside === mostChips ||
                members.length + shown.length > mostChips ? (
                    <MemberCounts
                        inside={inside}
                        outside={members.length - inside}
                        isFolded={shown.length + 2 > mostChips}
                    />
                ) : (
                    members.map(({ account, name, isYou, isIn }) => (
                        <FighterChip
                            key={account}
                            name={isYou ? "You" : name}
                            standing={isIn ? [] : ["outside"]}
                            isIn={isIn}
                        />
                    ))
                )}
                {shown.map(({ helper, spot }) => (
                    <FighterChip
                        key={helper.player.id()}
                        name={isYou(helper) ? "You" : helper.name}
                        standing={[
                            "helper",
                            ...(!spot.isInside
                                ? ["outside"]
                                : spot.isIn
                                  ? []
                                  : ["no place left"]),
                        ]}
                        isIn={spot.isIn}
                        isHelper
                        //  Only a member takes a helper off the night.
                        onDismiss={
                            isMember
                                ? () => orders.onDismiss(helper)
                                : undefined
                        }
                    />
                ))}
            </Row>
        </Stack>
    );
}

/** Whom the rest of a lost stake goes back to: a player alone all of it,
 *  and in a party its givers until everything is in, then the reader's own
 *  share. */
function RestLine({
    lose: { back, yours },
    isShared,
}: {
    lose: LanternWindowState["lose"];
    isShared: boolean;
}) {
    const isAll = (Object.entries(back) as [Material, number][]).every(
        ([material, count]) => yours?.[material] === count,
    );
    const className = "ll-body ll-lw-stake-line";
    if (!isShared || !yours || isAll)
        return (
            <Text className={className}>
                {isShared && !isAll
                    ? "Each gets the rest back"
                    : "You get the rest back"}
            </Text>
        );
    const hasShare = Object.values(yours).some((count) => count > 0);
    return (
        <Row gap={Gap.None} className={className}>
            Back to you {hasShare ? <Amounts amounts={yours} /> : "0"}
        </Row>
    );
}

/** What the night pays, and what a loss takes: each plate its amounts,
 *  then one short line a fact. */
function Stakes({ state }: { state: LanternWindowState }) {
    const { hold, lose, isHelper } = state;
    const isShared = state.boost.heads > 1;
    const hasHelpers = state.helpers.some(({ isIn }) => isIn);
    const isStaked = Object.values(lose.back).some((count) => count > 0);
    const isTaken = Object.values(lose.taken).some((count) => count > 0);
    const other = isHelper
        ? `Members +${hold.pot}`
        : hasHelpers
          ? `Helpers +${hold.helperPot}`
          : null;
    return (
        <Row
            gap={Gap.None}
            align={Align.Stretch}
            className={`ll-lw-stakes${isShared ? " ll-shared" : ""}`}
        >
            <Stack
                gap={Gap.None}
                align={Align.Start}
                className="ll-lw-stake ll-hold"
            >
                <Text className="ll-label">If you win</Text>
                <Row gap={Gap.None} className="ll-lw-stake-big">
                    {/*  The level is the home's: a helper is paid alone. */}
                    {hold.level !== null && !isHelper && (
                        <Text className="ll-display">Level {hold.level}</Text>
                    )}
                    {/*  One piece, so "each" never wraps from its amount. */}
                    <Row gap={Gap.None} className="ll-lw-stake-pay">
                        <Text className="ll-number ll-lw-amount">
                            +{isHelper ? hold.helperPot : hold.pot}
                            <EmberPicture />
                        </Text>
                        {isShared && !isHelper && (
                            <Text className="ll-body">each</Text>
                        )}
                    </Row>
                </Row>
                {other && (
                    <Text className="ll-body ll-lw-stake-line">
                        {other}
                        <EmberPicture />
                    </Text>
                )}
                {isTaken && (
                    <Text className="ll-body ll-lw-stake-line">
                        {/*  A replay's start spends its boost alone. */}
                        {isReplayPicked(state)
                            ? "The boost is spent"
                            : "What you put in is spent"}
                    </Text>
                )}
                {isReplayPicked(state) && (
                    <Text className="ll-body ll-lw-stake-line">
                        {state.needs.some(({ key }) => key === "boost")
                            ? "The rest of what is put in stays for the rise"
                            : "What is in the lantern stays for the rise"}
                    </Text>
                )}
            </Stack>
            <Stack
                gap={Gap.None}
                align={Align.Start}
                className="ll-lw-stake ll-lose"
            >
                <Text className="ll-label">If you lose</Text>
                <Row gap={Gap.None} className="ll-lw-stake-big">
                    {isTaken ? (
                        <Amounts amounts={lose.taken} sign="−" />
                    ) : (
                        <Text className="ll-display">Nothing lost</Text>
                    )}
                </Row>
                {isStaked && <RestLine lose={lose} isShared={isShared} />}
                {lose.isResting && (
                    <Text className="ll-body ll-lw-stake-line">
                        Bell rests {restSeconds / 60} min
                    </Text>
                )}
            </Stack>
        </Row>
    );
}

/** What Start still lacks, the materials as amounts: what is left to put
 *  in where a reader holding `held` can, and else what they are short of. */
function readNeedLines(
    { needs, short }: Extract<StartState, { kind: "locked" }>,
    held: Readonly<Partial<Record<string, number>>>,
): readonly [ReactNode] | readonly [ReactNode, ReactNode] {
    if (!short) return needs;
    const missing = readMissing(short, held);
    const isCovered = Object.keys(missing).length === 0;
    const amounts = (
        <Text className={`ll-lw-shorts${isCovered ? " ll-covered" : ""}`}>
            {isCovered && "Put in"}
            <Amounts amounts={isCovered ? short : missing} />
            {!isCovered && "short"}
        </Text>
    );
    return needs.length === 1 ? [amounts] : [needs[0], amounts];
}

/** The start: a press held, or what it waits on. */
function Start({
    start,
    held,
    isHeld,
    isHelper,
    outside,
    orders,
}: {
    start: StartState;
    /** What the reader can put in. */
    held: Readonly<Partial<Record<string, number>>>;
    isHeld: boolean;
    isHelper: boolean;
    /** The members outside the ring, whom a start now leaves out. */
    outside: number;
    orders: TonightOrders;
}) {
    const turn = "seconds" in start && start.seconds !== undefined && (
        <Text className="ll-body ll-lw-turn">
            Your turn: {formatClock(start.seconds)}
        </Text>
    );
    if (start.kind === "ready" || start.kind === "offered" || isHeld)
        return (
            <Stack gap={Gap.None} align={Align.Stretch}>
                {turn}
                {/*  The ready body keeps the locked panel's height, so a
                     pick that locks or opens Start moves nothing. */}
                <Stack
                    gap={Gap.None}
                    align={Align.Stretch}
                    className="ll-lw-start-body"
                >
                    {/*  A hold is the press's two ends, which the button's
                         own press does not tell. */}
                    <PressArea
                        className="ll-lw-hold"
                        onPressStart={orders.onHold}
                        onPressEnd={orders.onRelease}
                        onContextMenu={() => undefined}
                    >
                        <Button
                            variant={ButtonVariant.Plain}
                            className={`ll-action ll-lw-start${isHeld ? " ll-held" : ""}`}
                            classNames={{ icon: "ll-action-face" }}
                            onPress={() => undefined}
                        >
                            <Text className="ll-key">Hold Space</Text>
                            Start the night
                        </Button>
                    </PressArea>
                    {outside > 0 && (
                        <Text className="ll-body ll-lw-start-line">
                            {outside} outside won&apos;t fight
                        </Text>
                    )}
                </Stack>
            </Stack>
        );
    if (start.kind === "waiting")
        return (
            <Row
                gap={Gap.Small}
                align={Align.Center}
                justify={Justify.Between}
                className="ll-lw-waiting"
            >
                <Text className="ll-body">
                    {formatBellWaitLine(start.place, {
                        isHelper,
                        isMissed: start.isMissed,
                        isPineHeld: start.isPineHeld,
                    })}
                </Text>
                {!isHelper && (
                    <Button
                        variant={ButtonVariant.Plain}
                        className="ll-lw-switch"
                        classNames={{ icon: "ll-lw-put-face" }}
                        onPress={orders.onStopWaiting}
                    >
                        Stop waiting
                    </Button>
                )}
            </Row>
        );
    if (start.kind === "fought")
        return (
            <Stack gap={Gap.None} className="ll-lw-waiting">
                <Text className="ll-display ll-lw-place">
                    The night is fought
                </Text>
            </Stack>
        );
    //  A helper's start is a rule, not a fault to fix: the locked
    //  start's type, with no lock and no red.
    if (start.needs[0] === helperStartNeed)
        return (
            <Stack
                gap={Gap.None}
                className="ll-locked"
                role="group"
                aria-label="Start the night, by the home's members"
            >
                <Text className="ll-locked-name">Start the night</Text>
                <Text className="ll-locked-then">{helperStartNeed}</Text>
            </Stack>
        );
    return (
        <>
            {turn}
            <LockedAction
                name="Start the night"
                needs={readNeedLines(start, held)}
            />
        </>
    );
}

/** The right plate. */
export function WindowTonight({
    state,
    held: purse,
    helpers,
    isOpen,
    isMember,
    isHeld,
    orders,
}: {
    state: LanternWindowState;
    /** What the reader holds, carried and banked. */
    held: Readonly<Partial<Record<string, number>>>;
    helpers: readonly WindowHelper[];
    /** Whether the home's night takes helpers. */
    isOpen: boolean;
    isMember: boolean;
    isHeld: boolean;
    orders: TonightOrders;
}) {
    const isFirst = state.level === 1;
    const held =
        state.hardestHeld === NightDifficulty.Extreme
            ? "hard and extreme"
            : state.hardestHeld === NightDifficulty.Hard
              ? "hard"
              : "";
    return (
        <Stack
            gap={Gap.None}
            align={Align.Stretch}
            className="ll-card ll-lw-plate ll-lw-plate-tonight"
        >
            <Row gap={Gap.None} justify={Justify.Between}>
                <Heading level={2} className="ll-display ll-lw-title">
                    {state.hasChoice || state.pick.isRise
                        ? "Tonight"
                        : `Replay level ${state.level}`}
                </Heading>
                <QuietKey
                    input={engineActions.interact}
                    label="Close"
                    onPress={orders.onClose}
                />
            </Row>
            {isFirst ? (
                <FirstNight waves={state.waves} />
            ) : (
                <>
                    {state.hasChoice && (
                        <NightSwitch state={state} onPick={orders.onPick} />
                    )}
                    {held && (
                        <Text className="ll-body ll-lw-boost-line">
                            Held on {held}
                        </Text>
                    )}
                    <Row
                        gap={Gap.None}
                        align={Align.Stretch}
                        role="group"
                        aria-label="Difficulty"
                        className="ll-lw-choices"
                    >
                        {state.difficulties.map((card) => (
                            <Difficulty
                                key={card.difficulty}
                                card={card}
                                isRise={state.pick.isRise}
                                boost={state.pick.boost}
                                isShared={state.boost.heads > 1}
                                isReadOnly={state.isHelper}
                                onPick={orders.onPick}
                            />
                        ))}
                    </Row>
                    {state.boost.isOpen && (
                        <BoostPicker state={state} onPick={orders.onPick} />
                    )}
                </>
            )}
            <WhoFights
                state={state}
                helpers={helpers}
                isOpen={isOpen}
                isMember={isMember}
                orders={orders}
            />
            <Stakes state={state} />
            <Stack gap={Gap.None} align={Align.Stretch} className="ll-lw-foot">
                <Start
                    start={state.start}
                    held={purse}
                    isHeld={isHeld}
                    isHelper={state.isHelper}
                    outside={
                        state.spots.filter(
                            ({ isIn, isHelper }) => !isIn && !isHelper,
                        ).length
                    }
                    orders={orders}
                />
            </Stack>
        </Stack>
    );
}
