import { create } from "zustand";
import { readPlainGunIcon, registerGunItem, weaponIds } from "../weapons/arms";
import { GunFinish } from "../weapons/gunFinish";
import { ItemArt, itemPictures, readItemIcon } from "./icons";

//  Each gun tier's picture in each finish a player can wear, beside the
//  plain picture every tier keeps: the file names, and the page's dressing
//  of every gun's item in the local player's finish.

/** The picture file `file`, a gun tier's plain picture under
 *  `/assets/ui/items/`, names for that tier in `finish`: itself when
 *  plain, else the file beside it named for the finish, which
 *  `scripts/items/finishIcons.ts` renders. */
export function readFinishedPictureFile(file: string, finish: GunFinish) {
    return finish === GunFinish.Plain
        ? file
        : file.replace(/\.webp$/, `-${finish}.webp`);
}

/** `icon`, the address of `item`'s picture, as it draws in `finish`: a
 *  gun's finished picture where `icon` is its lit one, else `icon`, such
 *  as a flat picture or another item's, which no finish changes. */
export function readFinishedItemPicture(
    item: string,
    icon: string,
    finish: GunFinish,
) {
    const file = (weaponIds as readonly string[]).includes(item)
        ? itemPictures[item]
        : undefined;
    //  The whole address, since a flat picture can share the file's name.
    return file && icon === readItemIcon(item, "", ItemArt.Painted)
        ? `${icon.slice(0, -file.length)}${readFinishedPictureFile(file, finish)}`
        : icon;
}

/** The finish every gun's picture wears on this page, which the bag, the
 *  weapon card and every picture of an item read, so each draws again as
 *  it changes. */
export const useGunPictures = create<{ finish: GunFinish }>(() => ({
    finish: GunFinish.Plain,
}));

/** Draws every gun's picture in `finish` on this page until the return:
 *  each gun's item registered again with its finished picture, which
 *  every bag, bar and chest cell draws. */
export function dressGunPictures(finish: GunFinish) {
    for (const id of weaponIds)
        registerGunItem(
            id,
            readFinishedItemPicture(id, readPlainGunIcon(id), finish),
        );
    useGunPictures.setState({ finish });
    return () => {
        for (const id of weaponIds) registerGunItem(id);
        useGunPictures.setState({ finish: GunFinish.Plain });
    };
}
