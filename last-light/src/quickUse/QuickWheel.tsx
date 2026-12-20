import {
    Button,
    ButtonVariant,
    formatHudLength,
    Gap,
    InputPrompt,
    Justify,
    Panel,
    Row,
    Slot,
    Stack,
    Text,
    useCharacter,
    useCoarsePointer,
    useWorld,
    useWorldRead,
} from "@spawnite/engine";
import type { Entity } from "@spawnite/engine/core";
import type { CSSProperties } from "react";
import { healRows, isHealItem } from "../deep/heals";
import { hudType } from "../hud/type";
import { flare } from "../night/table";
import { quickItems, type QuickItem } from "./quickHand";
import { countQuickItems, readQuickItemName, takeQuickItem } from "./quickPage";
import { quickUse } from "./quickUse.plugin";
import { QuickItemPicture } from "./QuickItemPicture";
import { closeWheel, useQuickWheel, wheelPlaces, wheelSpan } from "./wheel";

//  The wheel round the crosshair while Q is held: three fixed segments,
//  each with its item, how many are left and what one gives. One with none
//  left keeps its place, dimmed. On a touch screen a segment is a button.

/** The wheel's radii and the gap between two segments, in HUD units. */
const outer = 246;
const inner = 78;
const gapDegrees = 2.5;

/** What one of `item` does, in a few words. */
export function readQuickItemEffect(item: QuickItem) {
    if (!isHealItem(item)) return `Stuns, ${flare.flinchSeconds} s`;
    const row = healRows[item];
    return `${row.atOnce + row.overTime} health, ${row.useSeconds} s`;
}

/** A point `radius` from the middle at `degrees` clockwise from the top. */
function readPoint(radius: number, degrees: number) {
    const turn = (degrees * Math.PI) / 180;
    return `${(Math.sin(turn) * radius).toFixed(2)} ${(-Math.cos(turn) * radius).toFixed(2)}`;
}

/** The segment round `middle` degrees as an SVG path. */
function readSegment(middle: number) {
    const from = middle - wheelSpan / 2 + gapDegrees / 2;
    const to = middle + wheelSpan / 2 - gapDegrees / 2;
    return `M ${readPoint(inner, from)} L ${readPoint(outer, from)} A ${outer} ${outer} 0 0 1 ${readPoint(outer, to)} L ${readPoint(inner, to)} A ${inner} ${inner} 0 0 0 ${readPoint(inner, from)} Z`;
}

export function QuickWheel() {
    const isOpen = useQuickWheel((state) => state.isOpen);
    const character = useCharacter();
    if (!isOpen || !character) return null;
    return <OpenWheel character={character} />;
}

function OpenWheel({ character }: { character: Entity }) {
    const isCoarse = useCoarsePointer();
    const chosen = useQuickWheel((state) => state.chosen);
    const counts = useWorldRead((read) => countQuickItems(read, character));
    const size = outer * 2 + 4;
    return (
        <Panel slot={Slot.Center}>
            <Stack
                role="group"
                aria-label="Quick items"
                gap={Gap.None}
                className="relative"
                style={{
                    width: formatHudLength(size),
                    height: formatHudLength(size),
                }}
            >
                <svg
                    aria-hidden
                    viewBox={`${-size / 2} ${-size / 2} ${size} ${size}`}
                    className="absolute inset-0 size-full"
                >
                    {quickItems.map((item) => {
                        const isChosen = item === chosen;
                        return (
                            <path
                                key={item}
                                d={readSegment(wheelPlaces[item])}
                                strokeWidth={isChosen ? 3 : 1}
                                fill={
                                    isChosen
                                        ? "rgb(72 46 16 / 86%)"
                                        : "rgb(8 10 9 / 78%)"
                                }
                                stroke={
                                    isChosen
                                        ? "var(--hud-accent)"
                                        : "var(--hud-edge)"
                                }
                            />
                        );
                    })}
                </svg>
                {quickItems.map((item) => (
                    <WheelItem
                        key={item}
                        item={item}
                        count={counts[item]}
                        isChosen={item === chosen}
                    />
                ))}
                {!isCoarse && (
                    <Stack
                        gap={Gap.None}
                        justify={Justify.Center}
                        className="absolute inset-0"
                        style={{ gap: formatHudLength(6) }}
                    >
                        <Text style={hudType(15)}>
                            <InputPrompt input={quickUse.actions.item} />
                        </Text>
                        <Text
                            className="font-(family-name:--hud-font)"
                            style={hudType(15)}
                        >
                            Let go to choose
                        </Text>
                    </Stack>
                )}
            </Stack>
        </Panel>
    );
}

/** One segment's item: its picture, name, count and effect, a button on a
 *  touch screen. */
function WheelItem({
    item,
    count,
    isChosen,
}: {
    item: QuickItem;
    count: number;
    isChosen: boolean;
}) {
    const world = useWorld();
    const isCoarse = useCoarsePointer();
    const turn = (wheelPlaces[item] * Math.PI) / 180;
    const radius = (outer + inner) / 2;
    const place: CSSProperties = {
        left: `calc(50% + ${formatHudLength(Math.sin(turn) * radius)})`,
        top: `calc(50% - ${formatHudLength(Math.cos(turn) * radius)})`,
        width: formatHudLength(150),
        opacity: count > 0 ? 1 : 0.4,
    };
    const face = (
        <Stack gap={Gap.None} style={{ gap: formatHudLength(2) }}>
            <Row
                role="presentation"
                gap={Gap.None}
                justify={Justify.Center}
                style={{
                    width: formatHudLength(52),
                    height: formatHudLength(48),
                }}
            >
                <QuickItemPicture item={item} />
            </Row>
            <Text
                className="font-(family-name:--hud-font) font-semibold"
                style={hudType(20)}
            >
                {readQuickItemName(item)}
            </Text>
            <Text
                className="hud-number"
                style={{
                    ...hudType(
                        24,
                        isChosen ? "var(--hud-accent)" : "var(--hud-ink)",
                    ),
                    lineHeight: 1,
                }}
            >
                {count}
            </Text>
            <Text
                className="font-(family-name:--hud-font)"
                style={hudType(
                    15,
                    isChosen ? "var(--hud-ink)" : "var(--hud-ink-muted)",
                )}
            >
                {readQuickItemEffect(item)}
            </Text>
        </Stack>
    );
    return (
        <Row
            gap={Gap.None}
            justify={Justify.Center}
            className="absolute -translate-x-1/2 -translate-y-1/2"
            style={place}
        >
            {isCoarse ? (
                <Button
                    variant={ButtonVariant.Plain}
                    label={readQuickItemName(item)}
                    onPress={() => {
                        closeWheel();
                        takeQuickItem(world, item);
                    }}
                >
                    {face}
                </Button>
            ) : (
                face
            )}
        </Row>
    );
}
