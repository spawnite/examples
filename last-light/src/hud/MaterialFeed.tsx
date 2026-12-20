import {
    Align,
    formatHudLength,
    Panel,
    Row,
    Slot,
    Stack,
    Text,
    useCharacter,
    useEvent,
    useWorldRead,
} from "@spawnite/engine";
import { readLocalPlayer } from "@spawnite/engine/core";
import {
    ItemIcon,
    LootCollectedEvent,
    readItem,
    useItemCount,
} from "@spawnite/engine/inventory";
import { useState } from "react";
import { EmbersBankedEvent } from "../gathering/banking";
import { ItemsTakenEvent } from "../gathering/gather";
import { Material, materialNames, materials } from "../gathering/resources";
import { readPurse } from "../gathering/purse";
import { ItemPicture } from "../items/ItemPicture";
import { playType, PlayType } from "./type";
import { ChestAnsweredEvent } from "../landmarks/chest";
import { chestMoment, listChestStackTimes } from "../landmarks/chestMoment";

//  What a take put in the bag, at the left beside the middle, as Arc
//  Raiders runs its feed of "+329 Damaged ARC": one line a material, the
//  amount in the light's amber, the material and the bag's count, gone
//  `feedSeconds` after its last take. A take of a material whose line
//  shows adds to it, as Rust's pickup notice runs one count for quick
//  hits, so a stroke every 1.2 s reads as one rising line. It hears the
//  room's take events, its loot pickups and its banks, so a save restored
//  or a stack moved never reads as a take. A haul that banks is a line of
//  its own with the purse's count. A chest's stacks land here as each one
//  arrives from its reveal, `src/landmarks/ChestReveal.tsx`, whatever bag
//  item it is, a bandage or rounds as well as a material. The bag holds
//  the counts the rest of the time.

/** Seconds a line stays. Chosen: Arc Raiders' feed lines stay about four
 *  seconds (from memory). */
export const feedSeconds = 4;

/** The most lines at once; the one taken longest ago gives way. */
const feedLines = 4;

/** One line of the feed. */
interface FeedLine {
    id: number;
    /** A material, or any bag item a chest paid. */
    item: string;
    /** Whether the embers went from the bag into the purse. */
    isBanked: boolean;
    gained: number;
    /** The take that last added to it, which its timer goes with. */
    lastTake: number;
}

let nextLineId = 0;

function isMaterial(item: string): item is Material {
    return (materials as readonly string[]).includes(item);
}

/** The feed, a Panel that stands in a Hud. */
export function MaterialFeed() {
    const own = useCharacter();
    const [lines, setLines] = useState<readonly FeedLine[]>([]);
    //  A take, a pickup or a bank shows materials alone. A chest's line
    //  shows whatever bag item it paid, such as a bandage or rounds.
    const show = (
        item: string,
        count: number,
        { isBanked = false, isAnyItem = false } = {},
    ) => {
        if ((!isAnyItem && !isMaterial(item)) || count <= 0) return;
        const take = ++nextLineId;
        setLines((shown) => {
            const held = shown.find(
                (each) => each.item === item && each.isBanked === isBanked,
            );
            if (!held) {
                const added = [
                    ...shown,
                    {
                        id: take,
                        item,
                        isBanked,
                        gained: count,
                        lastTake: take,
                    },
                ];
                if (added.length <= feedLines) return added;
                //  Full: the line taken longest ago goes, which need not
                //  be the first shown, since a take keeps a line's place.
                const oldest = added.reduce((least, each) =>
                    each.lastTake < least.lastTake ? each : least,
                );
                return added.filter((each) => each !== oldest);
            }
            return shown.map((each) =>
                each === held
                    ? { ...each, gained: each.gained + count, lastTake: take }
                    : each,
            );
        });
        //  Each take's timer clears its material's line only while no
        //  later take has added to it.
        setTimeout(
            () =>
                setLines((shown) =>
                    shown.filter((each) => each.lastTake !== take),
                ),
            feedSeconds * 1000,
        );
    };
    //  A coal, which the gathering stream emits on the node.
    useEvent(ItemsTakenEvent, ({ record }) => {
        if (own && record.by === own) show(record.item, record.count);
    });
    //  A felled tree's and a broken stone's chunks, which go in as loot.
    useEvent(
        LootCollectedEvent,
        ({ record }) => {
            if (own) show(record.item, record.count);
        },
        { entity: own ?? undefined },
    );
    //  A chest's pay, told to its opener alone: each stack's line lands as
    //  the stack reaches the feed at the end of its trip.
    useEvent(ChestAnsweredEvent, ({ record }) => {
        if (record.refusal || !record.tier) return;
        const times = listChestStackTimes(record.stacks.length);
        record.stacks.forEach(({ item, count }, index) =>
            setTimeout(
                () => show(item, count, { isAnyItem: true }),
                times[index].bagAtMs + chestMoment.toBagMs * 0.8,
            ),
        );
    });
    //  The haul that went into the purse, told to its player alone.
    useEvent(EmbersBankedEvent, ({ record }) =>
        show(Material.Ember, record.count, { isBanked: true }),
    );
    return (
        <Panel slot={Slot.Left} className="ll-competes items-start">
            <Stack
                aria-label="Taken"
                align={Align.Start}
                style={{
                    gap: formatHudLength(4),
                    minHeight: formatHudLength(4 * 26),
                }}
            >
                {lines.map((line) => (
                    <FeedRow key={line.id} line={line} />
                ))}
            </Stack>
        </Panel>
    );
}

interface FeedRowProps {
    line: FeedLine;
}

function FeedRow({ line }: FeedRowProps) {
    const material = isMaterial(line.item) ? line.item : null;
    const carried = useItemCount(line.item);
    const banked = useWorldRead((world) => {
        const player = readLocalPlayer(world);
        return player ? readPurse(player) : 0;
    });
    return (
        <Row
            align={Align.Center}
            className="hud-plate"
            style={{
                gap: formatHudLength(8),
                padding: `${formatHudLength(3)} ${formatHudLength(10)} ${formatHudLength(3)} ${formatHudLength(6)}`,
                color: "var(--hud-ink)",
            }}
        >
            <Text
                className="hud-number"
                style={playType(PlayType.Body, "var(--hud-accent)")}
            >
                +{line.gained}
            </Text>
            {material ? (
                <ItemPicture
                    item={material}
                    flat={materialNames[material].icon}
                    glyphClassName="size-[calc(var(--hud-unit)*18)] text-current"
                    pictureClassName="-my-[calc(var(--hud-unit)*3)] size-[calc(var(--hud-unit)*24)]"
                />
            ) : (
                <ItemIcon
                    item={line.item}
                    className="-my-[calc(var(--hud-unit)*3)] size-[calc(var(--hud-unit)*24)]"
                />
            )}
            <Text className="hud-label" style={playType(PlayType.Fine)}>
                {line.isBanked
                    ? "Banked"
                    : material
                      ? materialNames[material].displayName
                      : readItem(line.item).displayName}
            </Text>
            <Text
                className="hud-number"
                style={playType(PlayType.Fine, "var(--hud-ink-muted)")}
            >
                {line.isBanked ? banked : carried}
            </Text>
        </Row>
    );
}
