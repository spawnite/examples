//  Each item's picture in the bag, the chest, the bench and the hotbar:
//  painted for an item with no model, rendered from its model in the lit
//  style for a gun or a tool, as Valheim and Enshrouded draw an item's
//  picture. Reads no other stream, so arms, the bench and the gathering
//  each import it without a cycle.

/** Which set the game's item pictures come from: the painted and lit
 *  pictures under `/assets/ui/items/`, or the line glyphs and each gun's
 *  light figure every item drew before. An object, not an enum, so the
 *  render script reads this file under Node's own type stripping. */
export const ItemArt = { Painted: "painted", Flat: "flat" } as const;
export type ItemArt = (typeof ItemArt)[keyof typeof ItemArt];

/** The set the game draws: one line turns every item back to its flat
 *  picture. */
export const itemArt: ItemArt = ItemArt.Painted;

/** Where the pictures are served from. */
const folder = "/assets/ui/items/";

/** A painted or lit picture's address, apart from a glyph's name or a
 *  gun's light figure. */
export type ItemPicturePath = `${typeof folder}${string}`;

/** Each item's picture file under `folder`, by the item's registered name.
 *  An item left out keeps its flat picture. A round's tier draws one
 *  picture for both guns, since its name tells them apart. */
export const itemPictures: Readonly<Partial<Record<string, string>>> = {
    //  Painted, from no model: generated with Codex's image tool, each
    //  file's catalog row holding its prompt.
    timber: "wood.webp",
    blackwood: "blackwood.webp",
    heartwood: "heartwood.webp",
    ember: "ember.webp",
    sulfur: "sulfur.webp",
    charcoal: "charcoal.webp",
    "heart-charcoal": "heart-charcoal.webp",
    ore: "ore.webp",
    iron: "iron.webp",
    bandage: "bandage.webp",
    tonic: "tonic.webp",
    hammer: "hammer.webp",
    "revolver-charcoal-rounds": "hot-rounds.webp",
    "rifle-charcoal-rounds": "hot-rounds.webp",
    "revolver-heart-charcoal-rounds": "top-rounds.webp",
    "rifle-heart-charcoal-rounds": "top-rounds.webp",
    "revolver-round": "rounds.webp",
    "ember-shot": "rounds.webp",
    "stone-shot": "rounds.webp",
    //  Rendered from each item's model by scripts/items/icons.ts, so a
    //  rebuilt model is drawn again the same way. A refit's picture carries
    //  an amber pip for each upgrade, so a refit that holds the same model
    //  as its tool still reads apart from it.
    revolver: "revolver.webp",
    "double-action-revolver": "double-action-revolver.webp",
    "blackwood-revolver": "blackwood-revolver.webp",
    "heartwood-revolver": "heartwood-revolver.webp",
    "single-shot-rifle": "single-shot-rifle.webp",
    "rifled-single-shot": "rifled-single-shot.webp",
    "blackwood-rifle": "blackwood-rifle.webp",
    "heartwood-rifle": "heartwood-rifle.webp",
    door: "door.webp",
    window: "window.webp",
    axe: "axe.webp",
    "blackwood-axe": "blackwood-axe.webp",
    "heartwood-axe": "heartwood-axe.webp",
    pick: "pick.webp",
    "blackwood-pick": "blackwood-pick.webp",
    "heartwood-pick": "heartwood-pick.webp",
};

/** The pictures of what no bag holds, by the name a screen draws each by:
 *  the home's pieces, rendered as the items are, and the spark. */
export const thingPictures: Readonly<Partial<Record<string, string>>> = {
    spark: "spark.webp",
    chest: "chest.webp",
    kiln: "kiln.webp",
    "large-kiln": "large-kiln.webp",
    roof: "roof.webp",
    wall: "wall.webp",
    //  The hammer's wheel, by each piece's registered name.
    homeFloor: "piece-floor.webp",
    homeWall: "wall.webp",
    homeWindow: "window.webp",
    homeDoorway: "piece-doorway.webp",
    homeDoor: "door.webp",
    homeGableRoof: "roof.webp",
    homeGableEnd: "piece-gable-end.webp",
    homeRamp: "piece-ramp.webp",
    homeRoof: "piece-roof.webp",
    homeFence: "piece-fence.webp",
    homeGate: "piece-gate.webp",
    homeTorch: "piece-torch.webp",
    homeCraftingTable: "piece-crafting-table.webp",
    homeGardenBed: "piece-garden-bed.webp",
    homeChest: "chest.webp",
    homeKiln: "kiln.webp",
    homeLargeKiln: "large-kiln.webp",
};

/** The flare's picture, which quick use draws: a night holds its flares,
 *  so no bag item has it. */
export const flarePicture: ItemPicturePath = `${folder}flare.webp`;

/** Pictures in the folder whose item is not in the game yet, each wired
 *  when its item lands: the coat with the coats. */
export const waitingPictures: readonly string[] = ["coat.webp"];

/** The picture `item`, or a thing no bag holds, draws in the set `art` names: its painted or lit
 *  file's address, or `flat`, its glyph or its light figure, where it has
 *  none or the set is flat. */
export function readItemIcon<Flat extends string>(
    item: string,
    flat: Flat,
    art: ItemArt = itemArt,
): Flat | ItemPicturePath {
    //  An own key alone, so a name such as `constructor` falls back.
    const file = [itemPictures, thingPictures].find((pictures) =>
        Object.hasOwn(pictures, item),
    )?.[item];
    return art === ItemArt.Painted && file ? `${folder}${file}` : flat;
}
