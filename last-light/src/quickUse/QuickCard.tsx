import {
    Align,
    Button,
    ButtonVariant,
    formatHudLength,
    Gap,
    InputPrompt,
    Justify,
    Row,
    Stack,
    Text,
    useTrait,
    useWorld,
    useWorldRead,
} from "@spawnite/engine";
import type { Entity } from "@spawnite/engine/core";
import type { CSSProperties } from "react";
import { readActionKey } from "../gathering/hotbarKeys";
import { Lesson } from "../hud/lessons";
import { useShownLesson } from "../hud/shownLesson";
import { hudType } from "../hud/type";
import { readCharacterLesson } from "./healLesson";
import {
    QuickHandTrait,
    readQuickItemInHand,
    readQuickUseProgress,
    readSelectedQuickItem,
} from "./quickHand";
import { readQuickItemName, tapQuickItem } from "./quickPage";
import { countQuickItem } from "./quickRules";
import { quickUse } from "./quickUse.plugin";
import { QuickItemPicture } from "./QuickItemPicture";

//  The quick item's card on the weapon bar: what Q takes in hand and how
//  many, and during a use a fill that climbs from the foot. Idle, it is the
//  bar's own cell, as its neighbours are; lit amber while the item is in
//  hand, and dimmed where none is left. What a heal gives back is learned in
//  use, as shipped games leave it.

export function QuickCard({
    character,
    height,
}: {
    character: Entity;
    height: number;
}) {
    const world = useWorld();
    //  Drawn again as the selection or the hand changes.
    useTrait(character, QuickHandTrait);
    const selected = readSelectedQuickItem(character);
    //  The heal lesson's turn, which the lesson line keeps.
    const isTurn = useShownLesson((state) => state.lesson === Lesson.Heal);
    const shown = useWorldRead((read) => {
        const progress = readQuickUseProgress(character);
        return {
            count: countQuickItem(read, character, selected),
            lesson: isTurn ? readCharacterLesson(character) : null,
            isInHand: readQuickItemInHand(character) !== null,
            fill: progress
                ? Math.round(
                      (1 - progress.secondsLeft / progress.seconds) * 50,
                  ) / 50
                : 0,
        };
    });
    const name = readQuickItemName(selected);
    return (
        <Stack gap={Gap.None} align={Align.Start} className="relative w-full">
            {shown.lesson && (
                <Text
                    className="absolute font-(family-name:--hud-font) font-semibold whitespace-nowrap"
                    style={{
                        ...hudType(18),
                        left: 0,
                        bottom: `calc(100% + ${formatHudLength(8)})`,
                    }}
                >
                    {shown.lesson} <InputPrompt input={quickUse.actions.item} />{" "}
                    to heal
                </Text>
            )}
            <Button
                variant={ButtonVariant.Plain}
                label={`${name}, quick item`}
                keyShortcuts={readActionKey(quickUse.actions.item)}
                onPress={() => tapQuickItem(world)}
                className={`hud-plate hud-shadow ll-cell ll-quick-card ${shown.isInHand ? "ll-in-hand" : ""}`}
                classNames={{ icon: "absolute inset-0 block" }}
                style={readCardStyle(height, shown.fill)}
            >
                <Text
                    className="absolute"
                    style={{
                        ...hudType(14),
                        top: formatHudLength(5),
                        left: formatHudLength(6),
                    }}
                >
                    <InputPrompt input={quickUse.actions.item} />
                </Text>
                <Text
                    className="absolute truncate hud-label"
                    style={{
                        ...hudType(13, "var(--hud-ink-muted)"),
                        top: formatHudLength(7),
                        right: formatHudLength(10),
                    }}
                >
                    {name}
                </Text>
                <Row
                    role="presentation"
                    gap={Gap.None}
                    justify={Justify.Center}
                    className="absolute"
                    style={{
                        left: formatHudLength(40),
                        bottom: formatHudLength(6),
                        width: formatHudLength(56),
                        height: formatHudLength(52),
                        opacity: shown.count > 0 ? 1 : 0.4,
                    }}
                >
                    <QuickItemPicture item={selected} />
                </Row>
                <Text
                    tabular
                    className="absolute hud-number"
                    style={{
                        ...hudType(
                            36,
                            shown.count > 0
                                ? "var(--hud-ink)"
                                : "var(--hud-ink-muted)",
                        ),
                        lineHeight: 1,
                        right: formatHudLength(14),
                        bottom: formatHudLength(12),
                    }}
                >
                    {shown.count}
                </Text>
            </Button>
        </Stack>
    );
}

/** The card's height and its use's fill, 0 to 1. */
function readCardStyle(height: number, fill: number): CSSProperties {
    const style: Record<string, string> = {
        width: "100%",
        height: formatHudLength(height),
        "--ll-fill": `${fill * 100}%`,
    };
    return style;
}
