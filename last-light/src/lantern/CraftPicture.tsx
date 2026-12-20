import { findItem, ItemIcon } from "@spawnite/engine/inventory";
import { useGunPictures } from "../items/gunPictures";
import { ItemPicture } from "../items/ItemPicture";

//  A craft's picture as the bag draws the same item: the engine's own
//  icon for an item the bag holds, its painted picture or its model's
//  render, so a tool in the list reads as the tool in its slot. An output
//  no bag holds, such as a home piece, keeps the game's flat picture.

export function CraftPicture({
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
    //  The engine's icon reads a gun's registered picture as it draws, so
    //  a change of the local finish draws it again.
    useGunPictures((state) => state.finish);
    if (findItem(item))
        return <ItemIcon item={item} className={pictureClassName} />;
    return (
        <ItemPicture
            item={item}
            flat={flat}
            glyphClassName={glyphClassName}
            pictureClassName={pictureClassName}
        />
    );
}
