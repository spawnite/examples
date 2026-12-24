import { Panel, Slot, Text, useEvent } from "@spawnite/engine";
import { useEffect, useRef, useState } from "react";
import { domAnimation, LazyMotion, m } from "motion/react";
import { useLiveReducedMotion } from "@spawnite/ui";
import { IslandAction } from "../records/islandRecord";
import { islandLevels } from "../land/levels";
import { useSelfId } from "./crew";
import { IslandPicture } from "./IslandPicture";
import { readActionPicture } from "./islandLog";
import { findUpgradeCard } from "./shopCatalog";
import { useActiveTutorial } from "@spawnite/engine/tutorials";
import { OpeningStep, OpeningStepPaidEvent } from "../juice/stations";
import { Coin } from "./Coin";
import { VisibleVisit } from "./VisibleVisit";
import { toastSeconds, useFreshLogLines } from "./useFreshLogLines";

//  A toast as the room pays the island for a first step, below the
//  treasury or in the phone's top stack, clear of the next purchase.
//  Each reward keeps its own line, so two that land together both show.

const openingStepNames: Record<OpeningStep, string> = {
    [OpeningStep.TreePlanted]: "First tree planted",
    [OpeningStep.BottlePressed]: "First bottle pressed",
    [OpeningStep.BottleSold]: "First bottle sold",
};

interface ShownReward {
    opening: OpeningStep;
    coins: number;
}

export function OpeningRewardToast() {
    return (
        <VisibleVisit>
            <OpeningRewards />
            <PurchaseReward />
        </VisibleVisit>
    );
}

function OpeningRewards() {
    // On phones the next purchase normally clears the top corners.
    // Leave that space here when the tutorial hides the purchase.
    const isPointing = useActiveTutorial() !== null;
    const [shown, setShown] = useState<ShownReward[]>([]);
    const timersRef = useRef(new Set<ReturnType<typeof setTimeout>>());
    useEffect(() => {
        const active = timersRef.current;
        return () => {
            for (const timer of active) clearTimeout(timer);
        };
    }, []);
    useEvent(OpeningStepPaidEvent, ({ record }) => {
        const reward = { opening: record.opening, coins: record.coins };
        setShown((rewards) => [...rewards, reward]);
        const timer = setTimeout(() => {
            timersRef.current.delete(timer);
            setShown((rewards) => rewards.filter((other) => other !== reward));
        }, toastSeconds * 1000);
        timersRef.current.add(timer);
    });
    if (shown.length === 0) return null;
    return (
        <Panel
            slot={{ base: Slot.Top, sm: Slot.TopRight }}
            order={4}
            className={`island-hud pointer-events-none items-end gap-1 ${isPointing ? "max-sm:mt-12" : ""}`}
        >
            {shown.map((reward) => (
                <Text
                    key={reward.opening}
                    as="output"
                    className="island-parchment island-ink flex items-center whitespace-nowrap gap-1.5 px-2 py-0.5 text-[0.95em]"
                >
                    <Coin className="size-[1.4em] shrink-0" />
                    {`+${reward.coins} ${openingStepNames[reward.opening]}!`}
                </Text>
            ))}
        </Panel>
    );
}

/** IslandToasts names the other players' purchases. Celebrate the
 * player's own here, below the new goal and the worker's first job. */
function PurchaseReward() {
    const self = useSelfId();
    const still = useLiveReducedMotion();
    const [entry] = useFreshLogLines({
        accept: ({ playerId, action, thing }) =>
            playerId === self &&
            ((action === IslandAction.Hired && thing !== "worker") ||
                action === IslandAction.Leveled ||
                action === IslandAction.Bought),
        most: 1,
    });
    if (!entry) return null;
    const { action, thing } = entry;
    const level = islandLevels[Number(thing) - 1];
    const name =
        action === IslandAction.Hired
            ? `${thing.charAt(0).toUpperCase()}${thing.slice(1)} hired!`
            : level
              ? `Level ${thing} · ${level.name}`
              : findUpgradeCard(thing)?.item.name;
    if (!name) return null;
    return (
        <Panel
            slot={Slot.Top}
            order={5}
            className="island-hud pointer-events-none mt-2 items-center"
        >
            <LazyMotion features={domAnimation}>
                <m.output
                    key={entry.id}
                    className="island-wood island-outlined flex w-max max-w-[78vw] items-center gap-2 py-2 pr-4 text-[1.25em] text-balance"
                    animate={
                        still
                            ? undefined
                            : {
                                  scale: [0.6, 1.08, 1, 1, 0.96],
                                  y: [20, -4, 0, 0, -12],
                                  opacity: [0, 1, 1, 1, 0],
                              }
                    }
                    transition={{
                        duration: toastSeconds,
                        times: [0, 0.08, 0.15, 0.88, 1],
                    }}
                >
                    <m.span
                        className="island-button-sun -my-4 -ml-2 flex size-[3.2em] shrink-0 items-center justify-center rounded-full border-[0.15em] border-(--island-wood-edge)"
                        animate={
                            still ? undefined : { rotate: [-18, 10, -6, 0] }
                        }
                        transition={{ duration: 0.56 }}
                    >
                        <IslandPicture
                            picture={readActionPicture(entry)}
                            label=""
                            className="size-[3em]"
                        />
                    </m.span>
                    {name}
                </m.output>
            </LazyMotion>
        </Panel>
    );
}
