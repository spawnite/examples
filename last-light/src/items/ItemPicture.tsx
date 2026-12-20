import { Icon, Image, resolveServedPath } from "@spawnite/engine";
import { isIconName, type IconName } from "@spawnite/ui";
import { useEffect, useSyncExternalStore } from "react";
import { readFinishedItemPicture, useGunPictures } from "./gunPictures";
import { readItemIcon } from "./icons";
import {
    readPicture,
    requestPicture,
    subscribePictures,
} from "./preloadPictures";

//  An item's picture where a screen draws it beside its own text, such as
//  a bench row's cost: the item's painted or lit picture, else its flat
//  one, a glyph in the screen's own ink or a gun's light figure, a gun's
//  in the local player's finish. A bag's cell draws the item's registered
//  icon through the engine's slot instead.

/** What stands in for a picture whose flat one is an image too, a gun's
 *  light figure, until it is ready. */
const gunGlyph: IconName = "crosshair";

/** `item`'s picture, sized and placed by `pictureClassName`, or `flat`,
 *  an icon name drawn with `glyphClassName` or an image's address, where
 *  it has none: a picture is drawn a step larger than a line glyph, which
 *  reads at a smaller size. A glyph stands in for the picture until the
 *  page has loaded it, and for good where it fails. */
export function ItemPicture({
    item,
    flat,
    glyphClassName,
    pictureClassName,
}: {
    item: string;
    flat: string;
    glyphClassName: string;
    pictureClassName: string;
}) {
    const finish = useGunPictures((state) => state.finish);
    const icon = readFinishedItemPicture(
        item,
        readItemIcon(item, flat),
        finish,
    );
    const src = isIconName(icon) ? null : resolveServedPath(icon);
    const local = useSyncExternalStore(subscribePictures, () =>
        src === null ? undefined : readPicture(src),
    );
    useEffect(() => {
        if (src !== null && local === undefined)
            requestPicture(src).catch(() => undefined);
    }, [src, local]);
    if (isIconName(icon))
        return <Icon name={icon} className={glyphClassName} />;
    if (local === undefined)
        return (
            <Icon
                name={isIconName(flat) ? flat : gunGlyph}
                className={glyphClassName}
            />
        );
    return (
        <Image
            src={local}
            label=""
            className={`${pictureClassName} object-contain`}
        />
    );
}
