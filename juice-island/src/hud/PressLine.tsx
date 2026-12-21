import { Text, usePlayer, useWorldRead, type World } from "@spawnite/engine";
import { countCargo } from "@spawnite/engine/carrying";
import type { ReactNode } from "react";
import { isSpoutWantedByBoat } from "../controls/tap";
import { findHopper, hopperSides } from "../juice/hoppers";
import { PressWork, readPressReport } from "../juice/presses";
import { findPressPart } from "../juice/stations";
import { hasIslanderFor, OrderKind } from "../workers/helpers";
import { canSuggestLoad, readPressTap, type PressTapOptions } from "./pressTap";
import { findSeated } from "./crew";
import { IslandPicture } from "./IslandPicture";
import { readPressCountdown } from "./JobBadge";

function readBatch(world: World, options: PressTapOptions) {
    const { press } = options;
    const report = readPressReport(world, press);
    const spout = findPressPart(world, { part: "spout", press });
    if (!report || !spout) return null;
    let fruit = report.bottlesLeft;
    for (const side of hopperSides) {
        const hopper = findHopper(world, { press, side });
        if (hopper) fruit += countCargo(hopper);
    }
    const ready = countCargo(spout);
    const isWanted = isSpoutWantedByBoat(world, press);
    const self = findSeated(world, options.player);
    const canSend = !!self && hasIslanderFor(world, self);
    return {
        fruit,
        ready,
        work: report.work,
        seconds: readPressCountdown(world, press)?.seconds,
        isWanted,
        canSend,
        canLoad: canSend && isWanted && canSuggestLoad(world, self),
        canSell:
            canSend &&
            ready > 0 &&
            readPressTap(world, options) === OrderKind.Carry,
    };
}

interface PressLineProps {
    press: number;
    isHolding: boolean;
    children: ReactNode;
}

/** The press keeps pouring between jobs. A worker holding the handle
 *  already shows the seconds in the ring and occupies the press. */
export function PressLine({ press, isHolding, children }: PressLineProps) {
    const player = usePlayer();
    const batch = useWorldRead((world) => readBatch(world, { press, player }));
    if (!batch) return children;
    const { fruit, ready, seconds, work, isWanted } = batch;
    const pour = fruit === 1 ? "Last bottle" : "Next bottle";
    const empty = batch.canSend ? "Bring fruit" : "Press empty";
    const line =
        work === PressWork.SpoutFull
            ? "Crate full"
            : seconds !== undefined
              ? isHolding
                  ? pour
                  : `${pour} in ${seconds}s`
              : !ready && !fruit
                ? empty
                : null;
    return (
        <Text
            as="div"
            className="island-hud island-parchment island-ink flex items-center justify-center gap-2 px-2 py-1"
        >
            {children}
            <Text as="div" className="flex flex-col items-center leading-tight">
                {fruit + ready > 0 && (
                    <Text
                        as="div"
                        tabular
                        className="flex items-center gap-2 whitespace-nowrap"
                    >
                        {fruit > 0 && <Text as="span">{fruit} fruit left</Text>}
                        <Text
                            as="span"
                            className="island-ink-go flex items-center"
                        >
                            <IslandPicture
                                picture="juice-bottle"
                                label="Bottles"
                                className="size-[1.6em]"
                            />
                            {ready} ready
                        </Text>
                    </Text>
                )}
                {line && <Text tabular>{line}</Text>}
                {isWanted ? (
                    <Text className="island-ink-go">
                        {batch.canLoad
                            ? "Tap the boat to load"
                            : "For the boat"}
                    </Text>
                ) : batch.canSell ? (
                    <Text className="island-ink-go">Tap the press to sell</Text>
                ) : (
                    batch.canSend &&
                    isHolding &&
                    ready > 0 && (
                        <Text className="island-ink-sun">
                            Sell after the batch
                        </Text>
                    )
                )}
            </Text>
        </Text>
    );
}
