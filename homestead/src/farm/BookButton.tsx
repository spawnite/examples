import { Button, ButtonVariant, Image } from "@spawnite/engine";
import { createRef } from "react";
import { toggleBook } from "./bookStore";
import { goalPictures } from "./goalPictures";
import { farm } from "./farm.plugin";
import { PadBadge } from "./PadBadge";
import { useFarmMinorTileClass } from "./prompt";

/** The book's button, which a cue rings. */
export const bookButtonRef = createRef<HTMLButtonElement>();

//  Anno opens its production chains from the HUD and Stardew Valley its
//  collections from a tab of the menu. The book here sits under the
//  minimap on a tile of its own, and J or the pad's button opens it too.
/** The book's tile under the minimap: a press opens the book, and the
 *  next closes it. */
export function BookButton() {
    const tileClass = useFarmMinorTileClass();
    return (
        <Button
            ref={bookButtonRef}
            variant={ButtonVariant.Plain}
            label="Book"
            keyShortcuts="J"
            onPress={() => {
                toggleBook();
                //  Lets go of the focus the press gave, so Space stays the
                //  game's press rather than the button's.
                if (document.activeElement instanceof HTMLElement)
                    document.activeElement.blur();
            }}
            className={`${tileClass} relative`}
        >
            {/*  A size of its own: the button's icon span has none, so a
                 share of it stood the picture off the tile's centre. */}
            <Image
                src={goalPictures.book}
                label=""
                className="size-[calc(var(--farm-minor-button)*0.75)] [image-rendering:pixelated]"
            />
            <PadBadge input={farm.actions.toggleBook} />
        </Button>
    );
}
