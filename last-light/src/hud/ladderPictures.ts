import type { IconName } from "@spawnite/engine";
import { Material } from "../gathering/kinds";
import { LadderStep } from "../lantern/ladder";
import { LadderGift, type LadderGive } from "../lantern/ladderRows";
import { BenchItem, readBenchUnlock } from "../lantern/bench";

//  The picture the ladder's screen draws for each gift: the item's own, the
//  home piece's, or a glyph for what is no thing.

/** A picture as `ItemPicture` draws it: the item it is named by, and the
 *  glyph that stands for it until it has loaded, or for good. */
export interface GiftPicture {
    item: string;
    flat: IconName;
}

const picture = (item: string, flat: IconName): GiftPicture => ({ item, flat });

const pine = picture(Material.Ember, "flame-kindling");
const coat = picture("coat", "shield");
const heal = picture(BenchItem.Bandage, "bandage");

const stepPictures: Readonly<Record<LadderStep | LadderGift, GiftPicture>> = {
    [LadderStep.FirstChest]: picture("chest", "gift"),
    [LadderStep.Roofs]: picture("roof", "house"),
    [LadderStep.Doors]: picture("door", "house"),
    [LadderStep.Windows]: picture("window", "house"),
    [LadderStep.Stairs]: picture("stairs", "house"),
    [LadderStep.GardenBed]: picture("garden-bed", "house"),
    [LadderStep.CraftingTable]: picture("crafting-table", "hammer"),
    [LadderStep.CraftingTableTwo]: picture("crafting-table", "hammer"),
    [LadderStep.CraftingTableThree]: picture("crafting-table", "hammer"),
    [LadderStep.SmallKiln]: picture("kiln", "flame"),
    [LadderStep.Charcoal]: picture(Material.Charcoal, "flame-kindling"),
    [LadderStep.Flare]: picture("flare", "sun"),
    [LadderStep.RingTwo]: pine,
    [LadderStep.Iron]: picture(Material.Iron, "stone"),
    [LadderStep.LargerChest]: picture("chest", "gift"),
    [LadderStep.CoatOne]: coat,
    [LadderStep.HealSlotThree]: heal,
    [LadderStep.RingThree]: pine,
    [LadderStep.LargeKiln]: picture("large-kiln", "flame"),
    [LadderStep.HeartCharcoal]: picture(
        Material.HeartCharcoal,
        "flame-kindling",
    ),
    [LadderStep.CoatTwo]: coat,
    [LadderStep.RingFour]: pine,
    [LadderStep.HealSlotFour]: heal,
    [LadderStep.CoatThree]: coat,
    //  A facing is a skin for walls, drawn as the wood it is.
    [LadderStep.BlackwoodFacing]: picture(Material.Blackwood, "blackwood"),
    [LadderStep.WhiteFlame]: picture("white-flame", "flame"),
    [LadderGift.HomePieces]: picture("wall", "house"),
    [LadderGift.Light]: picture("light", "sun"),
    [LadderGift.Tank]: picture("tank", "timer"),
};

const isStepKey = (key: LadderGive["key"]): key is LadderStep | LadderGift =>
    key in stepPictures;

/** The picture of the gift `key`. */
export function readGiftPicture(key: LadderGive["key"]): GiftPicture {
    if (isStepKey(key)) return stepPictures[key];
    return picture(key, readBenchUnlock(key).icon);
}

/** The spark's picture. */
export const sparkPicture = picture("spark", "star");
