import { Panel, PanelVariant, Row, Slot, Stack } from "@spawnite/engine";
import type { ReactNode } from "react";
import { BookButton } from "./BookButton";
import { HudPiece, useIsHudPieceShown } from "./hudPieces";
import { OutfitsButton } from "./OutfitsButton";
import { minimapColumnRef, topRightOrder, useIsPhoneHeight } from "./prompt";

/** What `MinimapPanel` takes: the minimap's plate. */
interface MinimapPanelProps {
    children: ReactNode;
}

//  Stardew Valley's phone stands its journal and its menu buttons under
//  the clock at the top right, apart from the bag at the thumb (from
//  memory). The bag keeps the bottom right alone, so a new player's thumb
//  meets one tile there.
/** The minimap's column at the top right: the plate's row, and the book's
 *  and the outfits' tiles under it at its right edge, narrower than the
 *  map's frame, so the goal plate that `goalTrackerClass` keeps clear of
 *  the frame stays clear of them too. On a short screen they stand left of
 *  the map's top instead, so the column grows no taller and the map gives
 *  way only to the rest of the column. */
export function MinimapPanel({ children }: MinimapPanelProps) {
    const isBookShown = useIsHudPieceShown(HudPiece.Book);
    const isWardrobeShown = useIsHudPieceShown(HudPiece.Wardrobe);
    const isShort = useIsPhoneHeight();
    const tiles = (isBookShown || isWardrobeShown) && (
        <Row className="items-center gap-2">
            {isBookShown && <BookButton />}
            {isWardrobeShown && <OutfitsButton />}
        </Row>
    );
    return (
        <Panel
            slot={Slot.TopRight}
            order={topRightOrder.map}
            variant={PanelVariant.Bare}
            className="w-max"
        >
            <Stack ref={minimapColumnRef} className="items-end gap-2">
                <Row className="items-start gap-2">
                    {isShort && tiles}
                    {children}
                </Row>
                {!isShort && tiles}
            </Stack>
        </Panel>
    );
}
