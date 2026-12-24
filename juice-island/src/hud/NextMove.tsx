import {
    Button,
    ButtonVariant,
    Panel,
    Slot,
    Text,
    useWorldRead,
} from "@spawnite/engine";
import { springs, useLiveReducedMotion } from "@spawnite/ui";
import { domAnimation, LazyMotion, m } from "motion/react";
import type { ReactNode } from "react";
import { readCoins } from "../juice/treasury";
import { readTapSpot, TapKind, type TapTarget } from "../controls/tap";
import { useIsPointerDue } from "./useIsPointerDue";
import { Marker } from "./ArrivalPointers";
import {
    IncomeLimit,
    isMoveReady,
    useBestMove,
    type BestMove,
} from "./bestMove";
import { Coin } from "./Coin";
import { isSameTarget, useHud } from "./hudStore";
import { IslandPicture } from "./IslandPicture";
import {
    GuideLine,
    type GuideLineProps,
    isGuideMarkerShown,
    isGuideStepShown,
    OpeningGuideMarker,
    readStepPicture,
    useReadGuideStep,
    useSpendStepRecord,
} from "./OpeningGuide";
import { goalNouns, goalPictures } from "./shopCatalog";
import { useIsPhone } from "./useIsPhone";
import { useOpeningGoal, useOpeningHints } from "./openingGoal";
import { GoalButton } from "./GoalButton";
import { readBubbleHeight, useIsGroundTarget } from "./TapBubble";

//  The one next move: one button
//  under the HUD's top corners names the purchase that pays back soonest,
//  and a tap brings its place into view and opens its bubble, whose buy
//  button spends, or for a hire or a training opens the shop's tab. Under
//  it stands the opening guide's line, and the world marker stands over
//  the guide's step: one that earns the coins the move lacks, or work
//  that waits, before a move the treasury can pay for. Otherwise the
//  marker stands over the move's place while the treasury can pay for it,
//  none for a move the shop sells, and the line, the first time the
//  treasury can pay for one of its kind, says where to tap to buy it.

/** The move's button at the top centre, on a phone below the corners;
 *  with no move, the opening guide's line in its place. */
export function NextMove() {
    const move = useBestMove();
    const reading = useReadGuideStep();
    const step = reading.isTeaching ? null : reading.step;
    const select = useHud((state) => state.select);
    const openRecommended = useHud((state) => state.openRecommended);
    const isPhone = useIsPhone();
    const coins = useWorldRead(readCoins);
    const goal = useOpeningGoal(reading.step);
    useSpendStepRecord(
        goal ? { step: null, isTeaching: reading.isTeaching } : reading,
    );
    if (!goal && !move && !step) return null;
    return (
        <Panel
            slot={Slot.Top}
            order={2}
            //  A phone's top corners fill the row, so there the button
            //  stands below the menu and the treasury.
            className={`island-hud items-center ${isPhone ? "mt-[3.75em]" : ""}`}
        >
            <LazyMotion features={domAnimation}>
                {goal ? (
                    <GoalButton
                        goal={goal}
                        isCentred={isPhone}
                        isPointing={reading.isTeaching}
                    />
                ) : move ? (
                    <MoveButton
                        key={move.item.name}
                        move={move}
                        coins={coins ?? move.price - move.missing}
                        hint={
                            step && isGuideStepShown(move, step)
                                ? {
                                      picture: readStepPicture(step),
                                      line: step.line,
                                  }
                                : undefined
                        }
                        isCentred={isPhone}
                        onPress={() => {
                            const { target } = move;
                            if (typeof target === "string") {
                                select(null);
                                openRecommended(target, move.item);
                                return;
                            }
                            //  A fresh target each press, so a second press
                            //  brings the place back after a pan, as the
                            //  boat's way does.
                            select({ ...target });
                        }}
                    />
                ) : (
                    step && (
                        <GuideLine
                            key={step.action}
                            picture={readStepPicture(step)}
                            line={step.line}
                            isCentred={isPhone}
                        />
                    )
                )}
            </LazyMotion>
        </Panel>
    );
}

export interface MoveButtonProps {
    move: Pick<
        BestMove,
        "item" | "price" | "gain" | "missing" | "pairedWith" | "goal" | "limit"
    >;
    /** The coins the treasury holds, which the name says whole. */
    coins: number;
    /** What earns the coins the move lacks, under it, with its picture. */
    hint?: Pick<GuideLineProps, "picture" | "line">;
    /** On a phone, where the top column is narrower than the button, the
     *  button centres on its own width. */
    isCentred: boolean;
    onPress: () => void;
}

/** The move's picture and name, the coins a minute it adds, and its
 *  price with the coin on a tag: green once the treasury can pay, and
 *  until then cream with a green bar under the price that fills toward
 *  it. A pair shows its partner's picture beside its own, a cap on the
 *  island's income its picture, and the level's goal its count on the
 *  tag in place of a price. It grows from its top edge as a new move
 *  comes. */
export function MoveButton({
    move,
    coins,
    hint,
    isCentred,
    onPress,
}: MoveButtonProps) {
    const setGoalPanel = useHud((state) => state.setGoalPanel);
    const { item, price, gain, missing, pairedWith, goal, limit } = move;
    const isAffordable = missing === 0;
    const held = price - missing;
    const name = pairedWith
        ? `${item.name} with ${pairedWith.name}`
        : item.name;
    const progress = goal
        ? `${goal.done} of ${goal.count} ${goalNouns[goal.kind]}`
        : isAffordable
          ? `${price} coins, ${coins} held`
          : `${held} of ${price} coins`;
    //  The cap's picture says its words only to the eye, so the name the
    //  button speaks carries them too.
    const capacity = Math.round(gain);
    const benefit =
        capacity > 0 ? `, up to ${capacity} more coins per minute` : "";
    const label = `${name}: ${progress}${limit ? `, ${limitMarks[limit].label}` : ""}${benefit}`;
    return (
        <m.div
            ref={setGoalPanel}
            initial={{ scale: 0.4 }}
            animate={{ scale: 1 }}
            transition={{ type: "spring", stiffness: 520, damping: 22 }}
            style={{ transformOrigin: "top center" }}
            className={`flex flex-col items-center gap-0.5 ${isCentred ? "relative left-1/2 -translate-x-1/2 self-start" : ""}`}
        >
            <Button
                variant={ButtonVariant.Plain}
                onPress={onPress}
                label={label}
                className="island-parchment island-ink min-h-12! py-1 pr-1 pl-2 text-[1.05em]"
            >
                <Text
                    as="span"
                    className="flex items-center gap-1.5 whitespace-nowrap"
                >
                    <IslandPicture
                        picture={item.picture}
                        label=""
                        className="size-[1.8em] shrink-0"
                    />
                    {pairedWith && (
                        <IslandPicture
                            picture={pairedWith.picture}
                            label={`with ${pairedWith.name}`}
                            className="-ml-2.5 size-[1.2em] shrink-0 self-end"
                        />
                    )}
                    {/*  The gain stands small under the name, so the
                         button stays narrow on a phone. */}
                    <Text
                        as="span"
                        className="flex flex-col items-start leading-none"
                    >
                        <Text as="span">{item.name}</Text>
                        {capacity > 0 && (
                            <Text
                                as="span"
                                tabular
                                className="island-ink-go mt-0.5 text-[0.75em]"
                            >
                                Up to +{capacity}
                                <Text as="span" className="text-[0.75em]">
                                    /min
                                </Text>
                            </Text>
                        )}
                    </Text>
                    {limit && <LimitMark limit={limit} />}
                    {goal ? (
                        <ProgressTag total={goal.count} held={goal.done}>
                            <IslandPicture
                                picture={goalPictures[goal.kind]}
                                label=""
                                className="relative size-[1.2em]"
                            />
                            <Text as="span" tabular className="relative">
                                {goal.done}/{goal.count}
                            </Text>
                        </ProgressTag>
                    ) : (
                        <ProgressTag total={price} held={held}>
                            <Coin className="relative size-[1.1em]" />
                            <Text as="span" tabular className="relative">
                                {price.toLocaleString("en")}
                            </Text>
                        </ProgressTag>
                    )}
                </Text>
            </Button>
            {hint && (
                <Text
                    as="span"
                    className="island-parchment island-ink flex max-w-[22em] items-center gap-1 px-2 py-0.5 text-center text-[0.75em]"
                >
                    <IslandPicture
                        picture={hint.picture}
                        label=""
                        className="size-[1.6em] shrink-0"
                    />
                    {hint.line}
                </Text>
            )}
        </m.div>
    );
}

/** Each cap's picture and what a screen reader says for it. */
const limitMarks: Record<IncomeLimit, { picture: string; label: string }> = {
    [IncomeLimit.Press]: { picture: "third-press", label: "Press full" },
    [IncomeLimit.Trees]: { picture: "lime-tree", label: "Trees short" },
};

interface LimitMarkProps {
    limit: IncomeLimit;
}

/** What caps the island's income, as its picture in a sun ring, as Idle
 *  Miner Tycoon marks its slowest stage. */
function LimitMark({ limit }: LimitMarkProps) {
    const { picture, label } = limitMarks[limit];
    return (
        <IslandPicture
            picture={picture}
            label={label}
            className="island-limit size-[1.7em] shrink-0 p-[0.15em]"
        />
    );
}

interface ProgressTagProps {
    /** What fills the tag: the price, or the goal's count. */
    total: number;
    /** How much of it is in hand, at most the total. */
    held: number;
    /** The tag's picture and number. */
    children: ReactNode;
}

/** The move's price with the coin, or the goal's count with its picture.
 *  Short of it, the tag is cream and a green bar fills from its left edge
 *  toward the total as coins or work arrive, in the green the tag turns
 *  once full, with a bump. */
function ProgressTag({ total, held, children }: ProgressTagProps) {
    const isAffordable = held >= total;
    const isStill = useLiveReducedMotion();
    return (
        <m.span
            //  A new element when it turns affordable, so the turn bumps.
            key={isAffordable ? "affordable" : "short"}
            initial={isAffordable && !isStill ? { scale: 1.2 } : false}
            animate={{ scale: 1 }}
            transition={springs.snappy}
            className={`island-button island-caption island-outlined relative flex items-center gap-1 overflow-hidden ${isAffordable ? "island-button-go" : "island-button-cream"}`}
        >
            {!isAffordable && (
                <m.span
                    aria-hidden
                    initial={false}
                    animate={{ scaleX: held / total }}
                    transition={isStill ? { duration: 0 } : springs.meter}
                    className="island-button-go absolute inset-0 origin-left"
                />
            )}
            {children}
        </m.span>
    );
}

/** The one marker in the world: over the guide's step the HUD shows,
 *  else over the move while the treasury can pay for it. */
export function NextMoveMarker() {
    const move = useBestMove();
    const { step, goal, chore, isPlantTarget, isTeaching } = useOpeningHints();
    if (useIsPointerDue(chore, isPlantTarget) || isTeaching) return null;
    if (goal) {
        if (goal.action.kind === "work") return <OpeningGuideMarker />;
        if (goal.action.kind !== "buy") return null;
        const { target } = goal.action;
        // When the income ranking suggests a tree, the press already
        // has its own upgrade arrow. A Buy marker covers that arrow.
        if (
            target.kind === TapKind.Press &&
            (!move ||
                typeof move.target === "string" ||
                !isSameTarget(move.target, target))
        )
            return null;
        return <BuyMarker target={target} picture={goal.picture} />;
    }
    if (!move || isGuideMarkerShown(move, step)) return <OpeningGuideMarker />;
    if (!isMoveReady(move)) return null;
    //  A hire or a training stands in the shop, which the button opens,
    //  and no place on the island; the guide's step is about another thing.
    if (typeof move.target === "string") return null;
    return <BuyMarker target={move.target} picture={move.item.picture} />;
}

/** Metres over an empty tree spot its Buy marker stands: just over the
 *  pit the ground marks, which a tap there takes. */
const groundMarkerHeight = 1.4;

interface BuyMarkerProps {
    target: TapTarget;
    picture: string;
}

function BuyMarker({ target, picture }: BuyMarkerProps) {
    const isOnGround = useIsGroundTarget(target);
    const select = useHud((state) => state.select);
    const [x, y, z] = readTapSpot(target);
    const height = isOnGround
        ? groundMarkerHeight
        : readBubbleHeight(target.kind);
    return (
        <Marker
            position={[x, y + height, z]}
            picture={picture}
            label="Buy"
            target={target}
            //  As the move's button does, so a tap on the tag opens the
            //  bubble of the place it marks, wherever the camera stands.
            onPress={() => select({ ...target })}
        />
    );
}
