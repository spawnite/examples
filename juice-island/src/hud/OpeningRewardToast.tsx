import { Panel, Slot, Text, useEvent } from "@spawnite/engine";
import { useState } from "react";
import { useActiveTutorial } from "@spawnite/engine/tutorials";
import { OpeningStep, OpeningStepPaidEvent } from "../juice/stations";
import { Coin } from "./Coin";
import { toastSeconds } from "./useFreshLogLines";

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
    // On phones the next purchase normally clears the top corners.
    // Leave that space here when the tutorial hides the purchase.
    const isPointing = useActiveTutorial() !== null;
    const [shown, setShown] = useState<ShownReward[]>([]);
    useEvent(OpeningStepPaidEvent, ({ record }) => {
        const reward = { opening: record.opening, coins: record.coins };
        setShown((rewards) => [...rewards, reward]);
        setTimeout(
            () =>
                setShown((rewards) =>
                    rewards.filter((other) => other !== reward),
                ),
            toastSeconds * 1000,
        );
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
