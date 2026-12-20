import { Panel, Slot, Text, useWorldRead } from "@spawnite/engine";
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
import { useEffect, useRef } from "react";
import { Coin } from "./Coin";
import { SpokenAs } from "./SpokenAs";
import { useIsland } from "./islandIdentity";
import { readCoins } from "../juice/treasury";

/** The island's one treasury, top right: a wooden pill with the coin and
 *  the crew's coins, and on another crew's island the word Visiting. The
 *  island's name lives in the crew and island sheet and the arrival card,
 *  so the pill keeps its width on a phone. */
export function CoinPill() {
    const coins = useWorldRead(readCoins);
    const island = useIsland();
    if (coins === null) return null;
    return (
        <Panel slot={Slot.TopRight} order={0} className="island-hud">
            {/*  A fresh pill per island, so a visit's first value stands at
                 once rather than rolling from the last island's. */}
            <Treasury
                key={island?.id}
                coins={coins}
                isVisiting={!!island?.isVisiting}
            />
        </Panel>
    );
}

export interface TreasuryProps {
    coins: number;
    /** Whether the player only visits, so the coins are another crew's:
     *  the pill says Visiting beside them. */
    isVisiting: boolean;
}

/** The treasury's wooden pill: the coin and the island's coins. */
export function Treasury({ coins, isVisiting }: TreasuryProps) {
    const [scope, shown] = useRolledCoins(coins);
    return (
        <Text
            as="div"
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
                className="island-parchment min-w-[4.5em] px-3 py-0.5 text-right text-[1.4em] max-sm:min-w-[3.5em] max-sm:px-2 max-sm:text-[1.2em]"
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
