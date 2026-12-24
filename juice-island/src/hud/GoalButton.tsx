import { Button, ButtonVariant, Text, useWorld } from "@spawnite/engine";
import { readLocalPlayer } from "@spawnite/engine/core";
import { springs, useLiveReducedMotion } from "@spawnite/ui";
import { m } from "motion/react";
import { Vector3 } from "three";
import { TapKind } from "../controls/tap";
import { findWalkSpot } from "../controls/tutorials";
import { useWalkTap, useWorkTap } from "../views/TapTargets";
import { Coin } from "./Coin";
import { Sheet, useHud } from "./hudStore";
import { IslandPicture } from "./IslandPicture";
import { firstWorker, type OpeningGoal } from "./openingGoal";
import { GuideAction, guideOrders } from "./OpeningGuide";
import { ShopTab } from "./shopCatalog";

interface GoalButtonProps {
    goal: OpeningGoal;
    isCentred: boolean;
    isPointing: boolean;
}

/** One tap does the work on the card. Spending always takes a separate
 *  press on the price, even if a sale just made it affordable. */
export function GoalButton({ goal, isCentred, isPointing }: GoalButtonProps) {
    const setGoalPanel = useHud((state) => state.setGoalPanel);
    const isClear = useHud(
        (state) => state.sheet === Sheet.None && !state.isConfirming,
    );
    const world = useWorld();
    const walk = useWalkTap();
    const tap = useWorkTap();
    const still = useLiveReducedMotion();
    const { action, title, reason, picture, progress, price } = goal;
    function follow() {
        const { select, selectTrade, openRecommended } = useHud.getState();
        switch (action.kind) {
            case "hire":
                select(null);
                if (firstWorker) openRecommended(ShopTab.Helpers, firstWorker);
                break;
            case "walk": {
                const player = readLocalPlayer(world);
                const spot = player && findWalkSpot(world, player);
                if (spot) walk(new Vector3(...spot));
                break;
            }
            case "work": {
                const { marker, action: job } = action.step;
                if (job !== GuideAction.Grow)
                    tap({ ...marker.target }, { expected: guideOrders[job] });
                break;
            }
            case "buy":
                if (action.target.kind === TapKind.Socket)
                    tap({ ...action.target }, { expected: null });
                else select({ ...action.target });
                break;
            case "look":
                if (action.target.kind === TapKind.Boat)
                    selectTrade({ ...action.target });
                else select({ ...action.target });
                break;
        }
    }
    const count =
        progress && `${progress.done}/${progress.total} ${progress.unit}`;
    // A changing Button label crossfades the entire face every second.
    // Keep its accessible name in the content so the digits stay crisp.
    const face = (
        <Text
            as="span"
            className="island-parchment island-ink flex items-center gap-2 px-2 py-1"
        >
            <IslandPicture
                picture={picture}
                label=""
                className="-my-1 size-[3.4em] shrink-0"
            />
            <Text
                as="span"
                className="island-ink flex flex-col items-start gap-0.5 text-left leading-tight"
            >
                <Text as="span" className="text-[1.17em]">
                    {title}
                </Text>
                <Text as="span" className="text-[0.93em]">
                    {reason}
                </Text>
                {progress && (
                    <Text
                        as="span"
                        className="flex w-full items-center gap-1.5"
                    >
                        <Text
                            as="span"
                            aria-hidden
                            className="island-goal-track"
                        >
                            <m.span
                                initial={false}
                                animate={{
                                    scaleX: progress.done / progress.total,
                                }}
                                transition={
                                    still ? { duration: 0 } : springs.meter
                                }
                            />
                        </Text>
                        <Text
                            as="span"
                            tabular
                            className="island-ink-go text-[0.87em] whitespace-nowrap"
                        >
                            {count}
                        </Text>
                    </Text>
                )}
            </Text>
            {price !== undefined && (
                <Text
                    as="span"
                    tabular
                    className={
                        isPointing
                            ? "island-ink flex items-center gap-1"
                            : "island-button island-button-go island-outlined flex shrink-0 items-center gap-1 px-2 py-1 text-[1.14em]"
                    }
                >
                    <Coin className="size-[1.25em]" />
                    {price}
                    <Text as="span" className="sr-only">
                        {" "}
                        coins
                    </Text>
                </Text>
            )}
        </Text>
    );
    const frame = "island-wood w-max max-w-[92vw] p-1 text-[1em]";
    return (
        <m.div
            ref={setGoalPanel}
            // ponytail: As on More, engine 0.2.0 exempts the menu from
            // the tutorial's tap block and copies it in dialogs. Retire
            // this when the engine lets games exempt their own controls.
            data-menu-button={isPointing && isClear ? "" : undefined}
            key={picture}
            initial={still ? false : { scale: 0.92 }}
            animate={{ scale: 1 }}
            transition={springs.snappy}
            className={
                isCentred ? "relative left-1/2 -translate-x-1/2 self-start" : ""
            }
        >
            <Button
                variant={ButtonVariant.Plain}
                onPress={follow}
                className={frame}
            >
                {face}
            </Button>
        </m.div>
    );
}
