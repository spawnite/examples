import {
    Button,
    ButtonVariant,
    Hud,
    Modal,
    useHeadless,
    Panel,
    Slot,
    Text,
    readWorldTick,
    type Tick,
    useWorld,
    useWorldRead,
} from "@spawnite/engine";
import { springs, useLiveReducedMotion } from "@spawnite/ui";
import {
    animate,
    domAnimation,
    LazyMotion,
    m,
    useAnimate,
    useMotionValue,
    useTransform,
} from "motion/react";
import { useEffect, useRef, useState } from "react";
import { CloseButton } from "./CloseButton";
import { Sheet, useHud } from "./hudStore";
import { useLobby } from "../lobby/lobbyStore";
import { islandModal } from "./islandModal";
import { useEarnings } from "./useEarnings";
import { formatClock } from "./BoatOrderCard";
import { Coin } from "./Coin";
import { SpokenAs } from "./SpokenAs";
import { useIsland } from "./islandIdentity";
import { readCoins } from "../juice/treasury";

/** The island's one treasury, top right: a wooden pill with the coin and
 *  the crew's coins, and on another crew's island the word Visiting. The
 *  island's name lives in the crew and island sheet and the arrival card,
 *  so the pill keeps its width on a phone. */
export function CoinPill() {
    return useHeadless() ? null : <VisibleTreasury />;
}

function VisibleTreasury() {
    const world = useWorld();
    //  The first frame back applies reliable receipts from the hidden
    //  interval. Start listening after it has settled the balance.
    const [isHidden, setHidden] = useState(() => document.hidden);
    const [resumeTick, setResumeTick] = useState<Tick | null>(null);
    useEffect(() => {
        const change = () => {
            setHidden(document.hidden);
            setResumeTick(document.hidden ? null : readWorldTick(world));
        };
        document.addEventListener("visibilitychange", change);
        return () => document.removeEventListener("visibilitychange", change);
    }, [world]);
    const isResuming = useWorldRead(
        (read) => resumeTick !== null && readWorldTick(read) === resumeTick,
    );
    if (isHidden || isResuming) return null;
    return <TreasuryVisit />;
}

function TreasuryVisit() {
    const coins = useWorldRead(readCoins);
    const earnings = useEarnings(coins);
    const isLobbyOpen = useLobby((state) => state.isOpen);
    if (coins === null || isLobbyOpen) return null;
    return (
        <Hud>
            <IslandTreasury coins={coins} earnings={earnings} />
        </Hud>
    );
}

interface IslandTreasuryProps {
    coins: number;
    earnings: ReturnType<typeof useEarnings>;
}

function IslandTreasury({ coins, earnings }: IslandTreasuryProps) {
    const isVisiting = !!useIsland()?.isVisiting;
    const open = useHud((state) => state.openTreasury);
    const isOpen = useHud((state) => state.sheet === Sheet.Treasury);
    const close = useHud((state) => state.close);
    const {
        summary,
        receipt,
        isFresh,
        rate,
        sales,
        bonuses,
        gifts,
        spent,
        seconds,
    } = earnings;
    return (
        <>
            <Panel
                slot={Slot.TopRight}
                order={0}
                className="island-hud items-end"
            >
                <Button
                    variant={ButtonVariant.Plain}
                    onPress={open}
                    className="shrink-0 rounded-2xl text-[1em]"
                >
                    {/* A changing Button label swaps the whole face, interrupting the coin roll. */}
                    <Text as="span" className="sr-only">
                        Treasury
                    </Text>
                    <Treasury
                        coins={coins}
                        isVisiting={isVisiting}
                        summary={summary}
                    />
                </Button>
            </Panel>
            {isFresh && !isOpen && (
                <Panel
                    slot={{ base: Slot.Top, sm: Slot.TopRight }}
                    order={4}
                    className="island-hud items-center sm:items-end"
                >
                    <Text
                        as="output"
                        className="island-parchment island-ink-go flex w-max items-center gap-1 px-2 py-1 text-[0.95em]"
                        tabular
                    >
                        <Coin className="size-[1.25em]" />
                        {receipt}
                    </Text>
                </Panel>
            )}
            <Modal
                {...islandModal}
                open={isOpen}
                title="Treasury"
                onClose={close}
            >
                <CloseButton onPress={close} />
                <Text
                    as="div"
                    className="island-ink flex w-[22em] flex-col gap-2 text-[1.05em]"
                    tabular
                >
                    <Text
                        as="div"
                        className="island-ink flex items-center justify-center gap-1 text-[1.4em]"
                    >
                        <Coin className="size-[1.35em]" />
                        {formatCoins(coins)}
                    </Text>
                    <Text
                        as="div"
                        className="island-parchment px-3 py-2 text-center"
                    >
                        {rate === null ? (
                            "Sell a few batches to see coins per minute"
                        ) : (
                            <>
                                <Text
                                    as="div"
                                    className="island-ink-go text-[1.2em]"
                                >{`≈${formatCoins(rate)} coins/min`}</Text>
                                <Text
                                    as="div"
                                    className="island-ink text-[0.85em]"
                                >{`Sales + boat bonuses · last ${formatClock(seconds)}`}</Text>
                            </>
                        )}
                    </Text>
                    {receipt && (
                        <Text as="div" className="island-ink-go text-center">
                            Last sale
                            <Text as="div" className="island-ink">
                                {receipt}
                            </Text>
                        </Text>
                    )}
                    <Text as="div" className="island-ink-sun text-center">
                        This visit
                    </Text>
                    <TreasuryRow label="Sales" amount={sales} />
                    <TreasuryRow label="Boat bonuses" amount={bonuses} />
                    <TreasuryRow label="First steps" amount={gifts} />
                    <TreasuryRow label="Spent" amount={-spent} />
                    <Text
                        as="div"
                        className="island-ink text-center text-[0.85em]"
                    >
                        Upgrade estimates assume full speed.
                    </Text>
                </Text>
            </Modal>
        </>
    );
}

interface TreasuryRowProps {
    label: string;
    amount: number;
}

function TreasuryRow({ label, amount }: TreasuryRowProps) {
    return (
        <Text as="div" className="island-ink flex justify-between gap-3">
            {label}
            <Text
                as="span"
                className={amount > 0 ? "island-ink-go" : "island-ink"}
            >{`${amount < 0 ? "−" : amount > 0 ? "+" : ""}${formatCoins(Math.abs(amount))}`}</Text>
        </Text>
    );
}

export interface TreasuryProps {
    coins: number;
    /** Whether the player only visits, so the coins are another crew's:
     *  the pill says Visiting beside them. */
    isVisiting: boolean;
    summary?: string | null;
}

/** The treasury's wooden pill: the coin and the island's coins. */
export function Treasury({ coins, isVisiting, summary }: TreasuryProps) {
    const [scope, shown] = useRolledCoins(coins);
    return (
        <Text
            as="span"
            className="island-wood flex shrink-0 items-center gap-2 py-1 pr-1.5 pl-1.5 text-[1em]"
        >
            {isVisiting && (
                <Text
                    as="span"
                    className="island-button-sun island-outlined rounded-full px-2 text-[0.75em]"
                >
                    Visiting
                </Text>
            )}
            <Coin className="size-[2.2em]" />
            <Text
                as="span"
                tabular
                className="island-parchment flex items-center justify-end gap-2 leading-none min-w-[4.5em] px-3 py-0.5 text-right text-[1.4em] max-sm:min-w-[3.5em] max-sm:px-2 max-sm:text-[1.2em]"
            >
                <SpokenAs words={`${formatCoins(coins)} coins`}>
                    <LazyMotion features={domAnimation}>
                        {/*  Inline-block so the bump scales the number
                             alone, from its right edge, and the parchment
                             keeps its width. */}
                        <m.span
                            ref={scope}
                            className="inline-block origin-right"
                        >
                            {shown}
                        </m.span>
                    </LazyMotion>
                </SpokenAs>
                {summary && (
                    <Text
                        as="span"
                        tabular
                        className="island-ink-go whitespace-nowrap text-[0.8em]"
                    >
                        {summary}
                    </Text>
                )}
            </Text>
        </Text>
    );
}

const formatCoins = (count: number) => Math.round(count).toLocaleString("en");

/** The coins as the pill shows them: a change rolls the number from where it
 *  stands to the new value on the counting spring and bumps it, a gain and a
 *  spend alike. A change during a roll carries on from the number shown, so
 *  sales close together read as one climb. The first value, and any value
 *  under reduced motion, stands at once. */
function useRolledCoins(coins: number) {
    const count = useMotionValue(coins);
    const shown = useTransform(count, formatCoins);
    const [scope, animateScope] = useAnimate<HTMLSpanElement>();
    const isStill = useLiveReducedMotion();
    const last = useRef(coins);
    useEffect(() => {
        //  Reduced motion turned on mid-roll stands the number at its value.
        if (isStill) {
            last.current = coins;
            count.jump(coins);
            return;
        }
        if (coins === last.current) return;
        last.current = coins;
        const roll = animate(count, coins, springs.meter);
        //  The Counter's bump: the number springs in from a larger size.
        const bump = animateScope(
            scope.current,
            { scale: [1.25, 1] },
            springs.snappy,
        );
        return () => {
            roll.stop();
            bump.complete();
        };
    }, [coins, isStill, count, scope, animateScope]);
    //  Under reduced motion the number is plain text, so it changes on the
    //  render that brings it rather than on motion's next frame.
    return [scope, isStill ? formatCoins(coins) : shown] as const;
}
