import { Icon, Image, resolveServedPath } from "@spawnite/engine";
import { ItemIcon } from "@spawnite/engine/inventory";
import { flarePicture } from "../items/icons";
import { QuickItem } from "./quickHand";

/** `item`'s picture, filling its box: a heal's own, and the flare's, which
 *  no bag item has. */
export function QuickItemPicture({ item }: { item: QuickItem }) {
    if (item !== QuickItem.Flare) return <ItemIcon item={item} />;
    const src = resolveServedPath(flarePicture);
    return src ? (
        <Image src={src} label="" className="size-full object-contain" />
    ) : (
        <Icon name="flame" className="size-full" />
    );
}
