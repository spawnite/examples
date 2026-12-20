import {
    Align,
    formatHudLength,
    Gap,
    Hud,
    Icon,
    Panel,
    Row,
    Slot,
    Stack,
    Text,
    useCharacter,
    useWorld,
    useWorldRead,
} from "@spawnite/engine";
import { readUnixSeconds } from "@spawnite/engine/core";
import { useInventoryWindow } from "@spawnite/engine/inventory";
import { CooldownRim } from "@spawnite/ui";
import { useEffect, useRef, useState } from "react";
import { CraftPicture } from "./CraftPicture";
import { chipHarmRing, chipRing, paneText } from "../hud/paneLook";
import { hudType } from "../hud/type";
import { benchUnlocks } from "./bench";
import type { BenchItem } from "./benchItem";
import {
    craftSeconds,
    readCraftQueue,
    readCraftTimes,
    readHeadSecondsLeft,
} from "./craftQueue";

//  The craft queue over play, at the bottom right just above the weapon
//  bar, where Rust stacks its crafting queue over its belt: the head's
//  picture inside a circular progress ring, its name and seconds left, and
//  how many wait behind it, or "Bag full: make room" in red while its item
//  waits. Over it, each batch that lands shows for a few seconds, as Rust's
//  "+1" line. Both step aside while the bag's window shows the queue itself.

/** HUD units. */
const u = formatHudLength;

/** Seconds a landed batch's line stays. */
const landedSeconds = 3;

/** What the HUD reads of the queue, as plain values. */
interface QueueRead {
    head: {
        orderId: number;
        orderCount: number;
        startedAtSeconds: number;
        item: BenchItem;
        seconds: number;
        batch: number;
        behind: number;
        isWaiting: boolean;
    } | null;
    /** The room's count of landings, and what the last one gave. */
    landings: number;
    lastLanded: { item: BenchItem; made: number }[];
    /** The whole second, read only while a landed line shows. */
    second: number;
}

/** What one landing gave, each item and how many, and the second its
 *  line goes. */
interface Landed {
    items: { item: BenchItem; made: number }[];
    untilSeconds: number;
}

function useQueue(): { read: QueueRead; landed: Landed | null } {
    const world = useWorld();
    const character = useCharacter() ?? null;
    const [landed, setLanded] = useState<Landed | null>(null);
    //  The landings counted at the last read.
    const lastRef = useRef<number | null>(null);
    const isTiming = landed !== null;
    const read = useWorldRead((reading): QueueRead => {
        if (!character)
            return { head: null, landings: 0, lastLanded: [], second: 0 };
        const queue = readCraftQueue(character);
        const now = readUnixSeconds(reading);
        const [first] = queue.orders;
        const { headSeconds } = readCraftTimes(queue, now);
        return {
            head: first
                ? {
                      orderId: first.id,
                      orderCount: first.count,
                      startedAtSeconds: first.startedAtSeconds,
                      item: first.item,
                      //  Whole seconds, so it draws once a second.
                      seconds: Math.ceil(headSeconds),
                      batch: craftSeconds[first.item],
                      behind:
                          first.count -
                          1 +
                          queue.orders
                              .slice(1)
                              .reduce((sum, order) => sum + order.count, 0),
                      isWaiting: queue.isWaiting,
                  }
                : null,
            landings: queue.landings ?? 0,
            lastLanded: (queue.lastLanded ?? []).map((landed) => ({
                ...landed,
            })),
            second: isTiming ? Math.floor(now) : 0,
        };
    });
    useEffect(() => {
        const last = lastRef.current;
        lastRef.current = read.landings;
        //  The room counts each settle that landed a batch, so a cancel or
        //  a refund never reads as one.
        if (
            last === null ||
            read.landings <= last ||
            read.lastLanded.length === 0
        )
            return;
        setLanded({
            items: read.lastLanded,
            untilSeconds: Math.floor(readUnixSeconds(world)) + landedSeconds,
        });
    }, [read, world]);
    //  The landed line goes once its seconds pass on the world's clock.
    const isShown = landed !== null && read.second < landed.untilSeconds;
    useEffect(() => {
        if (landed && !isShown) setLanded(null);
    }, [landed, isShown]);
    return { read, landed: isShown ? landed : null };
}

export function CraftQueueHud() {
    const { read, landed } = useQueue();
    const isWindowOpen = useInventoryWindow((state) => state.isOpen);
    const head = read.head;
    if ((!head && !landed) || isWindowOpen) return null;
    return (
        <Hud>
            <Panel
                slot={Slot.BottomRight}
                order={-2}
                style={{ margin: `0 ${u(16)} ${u(8)} 0` }}
            >
                <Stack gap={Gap.None} align={Align.End} style={{ gap: u(4) }}>
                    {landed && <LandedLine landed={landed} />}
                    {head && <HeadChip head={head} />}
                </Stack>
            </Panel>
        </Hud>
    );
}

/** The batch that just landed: "+1 Bandage" with a check. */
function LandedLine({ landed }: { landed: Landed }) {
    const nameOf = (item: BenchItem) =>
        benchUnlocks.find((row) => row.item === item)?.displayName ?? item;
    return (
        <Row
            role="status"
            aria-label="Crafted"
            gap={Gap.None}
            className="rounded-[2px] border border-(--hud-accent) bg-[color-mix(in_srgb,var(--hud-plate),var(--hud-accent)_32%)] font-(family-name:--hud-font) [text-shadow:none]"
            //  As wide as the chip, and wider or on more lines where one
            //  step lands several recipes, so no name is cut.
            style={{
                minWidth: u(220),
                maxWidth: u(380),
                minHeight: u(34),
                gap: u(8),
                padding: `${u(6)} ${u(10)}`,
            }}
        >
            <Icon
                name="check"
                className="size-[calc(var(--hud-unit)*16)] flex-none stroke-[2.25] text-(--hud-accent) [filter:none]"
            />
            <Text className={`${paneText} font-medium`} style={hudType(14)}>
                {landed.items.map(({ item, made }, at) => (
                    <Text as="span" key={item} className={paneText}>
                        {at > 0 && ", "}
                        <Text
                            as="span"
                            className={`${paneText} hud-number`}
                            style={hudType(14, "var(--hud-accent)")}
                        >
                            {`+${made}`}
                        </Text>
                        {` ${nameOf(item)}`}
                    </Text>
                ))}
            </Text>
        </Row>
    );
}

/** The head of the queue: its picture framed by a circular fill ring, its
 *  name, what waits behind it and its seconds left. */
function HeadChip({ head }: { head: NonNullable<QueueRead["head"]> }) {
    const world = useWorld();
    const unlock = benchUnlocks.find((row) => row.item === head.item);
    const name = unlock?.displayName ?? head.item;
    //  Feed the exact fractional seconds left to CooldownRim so the ring starts
    //  where the batch actually stands rather than jumping from whole seconds.
    const remainingSeconds = readHeadSecondsLeft(head, {
        isWaiting: head.isWaiting,
        nowSeconds: readUnixSeconds(world),
    });
    const batchKey = `${head.orderId}:${head.orderCount}:${head.startedAtSeconds}`;
    return (
        <Row
            role="status"
            aria-label="Crafting"
            gap={Gap.None}
            className="relative overflow-hidden rounded-[2px] border bg-(--hud-plate) font-(family-name:--hud-font) [text-shadow:none]"
            style={{
                width: u(220),
                height: u(44),
                gap: u(8),
                padding: `0 ${u(10)} 0 ${u(6)}`,
                borderColor: head.isWaiting
                    ? "var(--hud-harm-ink)"
                    : "var(--hud-edge)",
            }}
        >
            <Row
                gap={Gap.None}
                className="relative flex-none justify-center rounded-full bg-[color-mix(in_srgb,var(--hud-plate),black_24%)]"
                style={{ width: u(34), height: u(34), padding: u(5) }}
            >
                <CooldownRim
                    key={head.isWaiting ? "waiting" : batchKey}
                    cooldown={{
                        seconds: head.batch,
                        remainingSeconds: head.isWaiting ? 0 : remainingSeconds,
                    }}
                    className={head.isWaiting ? chipHarmRing : chipRing}
                />
                <CraftPicture
                    item={head.item}
                    flat={unlock?.icon ?? "hammer"}
                    glyphClassName="relative size-full stroke-[1.5] text-(--hud-ink) [filter:none]"
                    pictureClassName="relative size-full"
                />
            </Row>
            <Stack
                gap={Gap.None}
                align={Align.Start}
                className="relative min-w-0 flex-1"
            >
                <Text
                    className={`${paneText} truncate font-medium`}
                    style={hudType(14)}
                >
                    {name}
                </Text>
                <Text
                    className={`${paneText} hud-label`}
                    style={hudType(
                        11,
                        head.isWaiting
                            ? "var(--hud-harm-ink)"
                            : "var(--hud-ink-muted)",
                    )}
                >
                    {head.isWaiting
                        ? "Bag full: make room"
                        : head.behind > 0
                          ? `${head.behind} more queued`
                          : "Crafting"}
                </Text>
            </Stack>
            {!head.isWaiting && (
                <Text
                    className={`${paneText} hud-number relative flex-none`}
                    style={hudType(15)}
                >
                    {`${head.seconds} s`}
                </Text>
            )}
        </Row>
    );
}
