import { waitForSpareTime } from "@spawnite/engine";
import {
    DebrisKind,
    paintTextureImage,
    type GoalPiece,
} from "../kits/diorama-village";
import { openGoodPage } from "./bookStore";
import { FarmItem, isFarmItem, itemNames } from "./items";
import { coinName, farmPickups, reputationName } from "./Pickups";

/** A count, by the name its pickups go by. */
export type CountName = FarmItem | typeof coinName | typeof reputationName;

/** The address of a picture a page without a canvas cannot paint, such as a
 *  test's: an empty file, where an empty address would load the page again. */
export const noPicture = "data:,";

/** A count's picture, the card its pickups fly as, and the name a
 *  reader hears. */
interface CountLook {
    image: string | undefined;
    label: string;
}

const countLooks = new Map<CountName, CountLook>();

/** `name`'s count look, its picture painted once on first use. */
export function readCount(name: CountName) {
    let look = countLooks.get(name);
    if (!look) {
        look = {
            image: paintTextureImage(farmPickups[name].texture),
            label:
                name === coinName
                    ? "Coins"
                    : name === reputationName
                      ? "Trust"
                      : itemNames[name].many,
        };
        countLooks.set(name, look);
    }
    return look;
}

/** Paints every count's look in the page's spare time, one look a turn,
 *  so a panel that shows them all at once, such as the book's goods,
 *  opens on looks already painted. A look paints in about 0.4 ms on an
 *  M2 Pro at High. Returns its cancel. */
export function preloadCountLooks() {
    const names = Object.keys(farmPickups)
        .filter(isCounted)
        .filter((name) => !countLooks.has(name));
    let cancel: () => void;
    const paintNext = () => {
        const name = names.shift();
        if (name !== undefined) readCount(name);
        if (names.length > 0) cancel = waitForSpareTime(paintNext);
    };
    cancel = waitForSpareTime(paintNext);
    return () => cancel();
}

/** The colour classes of a have-over-need count: short, or covered. */
export const readCountClass = (has: number, needs: number) =>
    has < needs ? "text-[#ff9a7a]" : "text-[#b9f08a]";

/** Whether `name` is a count the HUD shows, by its pickups' name. */
export const isCounted = (name: string): name is CountName =>
    name in farmPickups;

/** The picture a press's prompt carries beside its word for what it
 *  gives, such as the log beside Chop, or none for an item no count
 *  shows. */
export const readPromptImage = (item: string) =>
    isCounted(item) ? readCount(item).image : undefined;

/** The item clearing each kind of debris gives, as the game's `debris()`
 *  yields name it. */
const debrisItems: Partial<Record<DebrisKind, FarmItem>> = {
    [DebrisKind.Rock]: FarmItem.Stone,
    [DebrisKind.Stump]: FarmItem.Wood,
};

/** The picture a piece of debris's prompt carries, or none for a weed,
 *  which gives nothing. */
export function readDebrisImage(kind: DebrisKind) {
    const item = debrisItems[kind];
    return item && readCount(item).image;
}

/** A count's picture as a goal's piece, a good's opening its page in the
 *  book. */
export const readPiece = (
    name: CountName,
    have?: number,
    need?: number,
): GoalPiece => ({
    ...readCount(name),
    have,
    need,
    ...(isFarmItem(name) && { onPress: () => openGoodPage(name) }),
});

/** A place's picture as a goal's piece, with no count. */
export const placePiece = (image: string, label: string): GoalPiece => ({
    image,
    label,
});
