import { Align, Gap, Row, Stack, Text } from "@spawnite/engine";
import type { LadderGive } from "../lantern/ladderRows";
import { ItemPicture } from "../items/ItemPicture";
import { readGiftPicture } from "./ladderPictures";

//  One thing a level gives, as a tile: its picture, its name, and its
//  number before where it comes from. The lantern's window lists the next
//  level's, and the night's result plate what a raised level opened.

/** One gift's tile, a list item, with `className` beside its own: its name
 *  and number alone where `isBrief`. */
export function GiftTile({
    gift,
    className = "",
    isBrief = false,
}: {
    gift: LadderGive;
    className?: string;
    isBrief?: boolean;
}) {
    const detail = isBrief ? undefined : gift.detail;
    return (
        <Row
            gap={Gap.None}
            role="listitem"
            aria-label={
                gift.figure === undefined
                    ? gift.name
                    : `${gift.name}, ${gift.figure}`
            }
            className={`ll-lw-gift${className}`}
        >
            <Text className="ll-lw-gift-cell">
                <ItemPicture
                    {...readGiftPicture(gift.key)}
                    glyphClassName="ll-lw-gift-glyph"
                    pictureClassName="ll-lw-gift-picture"
                />
            </Text>
            <Stack gap={Gap.None} align={Align.Start}>
                <Text className="ll-display ll-lw-gift-name">{gift.name}</Text>
                {(gift.figure ?? detail) !== undefined && (
                    <Text className="ll-lw-gift-detail">
                        {gift.figure && (
                            <Text className="ll-number ll-lw-gift-figure">
                                {gift.figure}
                            </Text>
                        )}
                        {gift.figure && detail ? " " : null}
                        {detail}
                    </Text>
                )}
            </Stack>
        </Row>
    );
}
