import {
    Align,
    formatHudLength,
    isMotionReduced,
    Panel,
    Row,
    Slot,
    Stack,
    Text,
    useSettings,
} from "@spawnite/engine";
import { ItemIcon, readItem } from "@spawnite/engine/inventory";
import type { CSSProperties } from "react";
import { playType, PlayType } from "../hud/type";
import { chestMoment, listChestStackTimes } from "./chestMoment";
import type { PaidStack } from "./pay";

//  What a chest gave, under the screen's middle, as the lid comes to rest:
//  each stack pops in a step after the last with its count and its name,
//  stands to be read, then leaves one by one toward the pickup feed at the
//  left, where its line lands, `src/hud/MaterialFeed.tsx`. Every motion is
//  a CSS animation with its delay from `src/landmarks/chestMoment.ts`, so
//  nothing runs a frame of its own, and the reveal unmounts at its end.
//  Under reduced motion the stacks stand still and fade.

/** One opening's stacks, in the ink of its roll's tier. */
export interface ChestRevealProps {
    stacks: readonly PaidStack[];
    ink: string;
}

/** Milliseconds a reveal of `count` stacks stands, to its last trip's end. */
export function readChestRevealMs(count: number): number {
    const last = listChestStackTimes(count).at(-1);
    return last ? last.bagAtMs + chestMoment.toBagMs : 0;
}

export function ChestReveal({ stacks, ink }: ChestRevealProps) {
    const isStill = useSettings(isMotionReduced);
    const times = listChestStackTimes(stacks.length);
    return (
        <Panel slot={Slot.Bottom}>
            <Row
                role="list"
                aria-label="From the chest"
                align={Align.End}
                className={`ll-chest-reveal${isStill ? " ll-chest-still" : ""}`}
                style={{ gap: formatHudLength(10) }}
            >
                {stacks.map(({ item, count }, index) => {
                    const name = readItem(item).displayName;
                    const time = times[index];
                    return (
                        <Stack
                            key={item}
                            role="listitem"
                            aria-label={`${count} ${name}`}
                            align={Align.Center}
                            className="hud-plate ll-chest-stack"
                            style={
                                {
                                    "--ll-show-at": `${time.showAtMs}ms`,
                                    "--ll-bag-at": `${time.bagAtMs}ms`,
                                    "--ll-to-bag": `${chestMoment.toBagMs}ms`,
                                } as CSSProperties
                            }
                        >
                            <ItemIcon item={item} className="ll-chest-icon" />
                            <Text
                                className="hud-number"
                                style={playType(PlayType.Number, ink)}
                            >
                                +{count}
                            </Text>
                            <Text
                                className="hud-label"
                                style={playType(PlayType.Fine)}
                            >
                                {name}
                            </Text>
                        </Stack>
                    );
                })}
            </Row>
        </Panel>
    );
}
