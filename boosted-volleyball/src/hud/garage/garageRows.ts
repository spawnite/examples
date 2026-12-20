import { ProductOwnership } from "@spawnite/engine";
import {
    liveryKeys,
    paintKeys,
    readLivery,
    type CarBodyKey,
    type LiveryKey,
    type PaintKey,
} from "../../car/carLook";
import { isCarBodyKey } from "../carPreview/showroomLook";
import {
    OfferTaskKind,
    readOfferView,
    StatusKind,
    type OfferFacts,
    type OfferTask,
} from "../carShop/offers";
import {
    garageWords,
    notInDeck,
    paintNames,
    shopWords,
} from "../carShop/words";

//  The garage's rows as data, apart from their look: each tab's choices,
//  what Enter does on the focused one, and what the showroom previews
//  while a row holds the focus. Focus previews on this page alone; Equip
//  commits through the room or the platform; leaving puts the worn look
//  back.

/** The garage's tabs, reached by focus. */
export enum GarageTab {
    Body = "body",
    Paint = "paint",
    Number = "number",
    Livery = "livery",
    PointEffect = "point-effect",
}

/** What Enter does on a row. */
export enum GarageActionKind {
    None = "none",
    Equip = "equip",
    Equipped = "equipped",
    EquipPaint = "equip-paint",
    EquipNumber = "equip-number",
    EquipLivery = "equip-livery",
}

/** A row's one action, kept in place when it is closed. */
export interface GarageAction {
    kind: GarageActionKind;
    label: string;
    isEnabled: boolean;
}

/** A row as it draws. */
export interface GarageRow {
    /** The product key, a paint key, or `stockRowId`. */
    id: string;
    name: string;
    /** What a point effect plays. */
    detail: string | null;
    /** Where the player has it from, when not a purchase. */
    attribution: string | null;
    status: string;
    action: GarageAction;
    /** Any reason the save could not finish. */
    line: string | null;
}

/** The id of a tab's free row: the stock car or the stock effect. */
export const stockRowId = "stock";

/** An owned body's or effect's row. */
export function readProductRow(
    facts: Omit<OfferFacts, "isSearchHeld"> & { isMatchFound: boolean },
): GarageRow {
    // Only the Shop locks offers on a ticket. A Garage row has no purchase.
    const offer = readOfferView({ ...facts, isSearchHeld: false });
    const row = {
        id: facts.key,
        name: facts.name,
        detail: isCarBodyKey(facts.key) ? null : shopWords.pointEffectLine,
    };
    // Only what Plus gives now. A bought body stays the player's own.
    const isIncluded = facts.ownership === ProductOwnership.Subscription;
    const attribution = isIncluded ? notInDeck.includedWithSpawnitePlus : null;
    if (offer.status.kind === StatusKind.Loading)
        return {
            ...row,
            attribution: null,
            status: "",
            action: {
                kind: GarageActionKind.None,
                label: notInDeck.loading,
                isEnabled: false,
            },
            line: null,
        };
    if (facts.isEquipped)
        return {
            ...row,
            attribution,
            status: shopWords.equipped,
            action: {
                kind: GarageActionKind.Equipped,
                label: shopWords.equipped,
                isEnabled: false,
            },
            line: null,
        };
    const isWaiting = facts.task?.kind === OfferTaskKind.Equipping;
    return {
        ...row,
        attribution,
        status: isIncluded ? "" : shopWords.owned,
        action: {
            kind: GarageActionKind.Equip,
            label: isWaiting
                ? notInDeck.equipping
                : garageWords.equip(facts.name),
            isEnabled: !facts.isMatchFound && offer.action.isEnabled,
        },
        line: isWaiting ? null : offer.line,
    };
}

/** What a tab's free row reads. */
export interface StockRowFacts {
    tab: GarageTab.Body | GarageTab.PointEffect;
    /** Whether the slot is empty, so the free choice is worn. */
    isEquipped: boolean;
    isMatchFound: boolean;
    task: OfferTask | null;
}

/** The free row of the body or the effect tab. */
export function readStockRow(facts: StockRowFacts): GarageRow {
    const isBody = facts.tab === GarageTab.Body;
    const name = isBody ? garageWords.stockCar : garageWords.sandFan;
    const detail = isBody ? null : garageWords.sandFanLine;
    const isWaiting = facts.task?.kind === OfferTaskKind.Equipping;
    const row = {
        id: stockRowId,
        name,
        detail,
        attribution: null,
    };
    if (facts.isEquipped)
        return {
            ...row,
            status: shopWords.equipped,
            action: {
                kind: GarageActionKind.Equipped,
                label: shopWords.equipped,
                isEnabled: false,
            },
            line: null,
        };
    return {
        ...row,
        status: "",
        action: {
            kind: GarageActionKind.Equip,
            label: isWaiting ? notInDeck.equipping : garageWords.equip(name),
            isEnabled: !facts.isMatchFound && !isWaiting,
        },
        line:
            facts.task?.kind === OfferTaskKind.Equipped &&
            facts.task.refusal !== null
                ? notInDeck.notOnYet(name, false)
                : null,
    };
}

/** What the paint tab reads. */
export interface PaintRowFacts {
    /** The saved paint. */
    paint: PaintKey;
    isMatchFound: boolean;
    /** A paint sent and not yet answered. */
    pending: PaintKey | null;
    /** A paint the room did not take. */
    failed: PaintKey | null;
}

/** What a tab of free choices reads, such as the paints. */
interface FreeRowsOptions<Key extends string> {
    keys: readonly Key[];
    names: Readonly<Record<Key, string>>;
    /** The saved choice. */
    saved: Key;
    isMatchFound: boolean;
    pending: Key | null;
    failed: Key | null;
    equip: GarageActionKind.EquipLivery | GarageActionKind.EquipPaint;
    /** The line a choice the room did not take leaves. */
    notSaved: string;
}

/** A free choice per key, free to equip, the saved one equipped. */
function readFreeRows<Key extends string>(
    options: FreeRowsOptions<Key>,
): GarageRow[] {
    return options.keys.map((key) => {
        const row = {
            id: key,
            name: options.names[key],
            detail: null,
            attribution: null,
        };
        if (key === options.saved)
            return {
                ...row,
                status: shopWords.equipped,
                action: {
                    kind: GarageActionKind.Equipped,
                    label: shopWords.equipped,
                    isEnabled: false,
                },
                line: null,
            };
        return {
            ...row,
            status: garageWords.free,
            action: {
                kind: options.equip,
                label:
                    options.pending === key
                        ? notInDeck.equipping
                        : garageWords.equip(row.name),
                isEnabled: !options.isMatchFound && options.pending === null,
            },
            line: options.failed === key ? options.notSaved : null,
        };
    });
}

/** The paint tab's swatches, one for each paint the code has. */
export function readPaintRows(facts: PaintRowFacts): GarageRow[] {
    return readFreeRows({
        keys: paintKeys,
        names: paintNames,
        saved: facts.paint,
        isMatchFound: facts.isMatchFound,
        pending: facts.pending,
        failed: facts.failed,
        equip: GarageActionKind.EquipPaint,
        notSaved: notInDeck.paintNotSaved,
    });
}

/** What the livery tab reads. */
export interface LiveryRowFacts {
    /** The saved livery id, which may name one this build does not know. */
    livery: string;
    isMatchFound: boolean;
    pending: LiveryKey | null;
    failed: LiveryKey | null;
}

/** The livery tab's choices. A saved id this build does not know marks
 *  the default, which the car draws. */
export function readLiveryRows(facts: LiveryRowFacts): GarageRow[] {
    return readFreeRows({
        keys: liveryKeys,
        names: notInDeck.liveryNames,
        saved: readLivery(facts.livery),
        isMatchFound: facts.isMatchFound,
        pending: facts.pending,
        failed: facts.failed,
        equip: GarageActionKind.EquipLivery,
        notSaved: notInDeck.liveryNotSaved,
    });
}

/** The car the player wears. */
export interface WornLook {
    bodyKey: CarBodyKey;
    paint: PaintKey;
}

/** What `readPreviewOf` reads. */
export interface PreviewOfOptions {
    tab: GarageTab;
    /** The focused row's id, or null with no row focused. */
    focusedId: string | null;
    worn: WornLook;
}

/** Whether `id` names a paint. */
function isPaintKey(id: string): id is PaintKey {
    return paintKeys.some((paint) => paint === id);
}

/** The selected body or paint stays on the car while the player
 *  moves to the preview controls or Equip. */
export function readPreviewOf({
    tab,
    focusedId,
    worn,
}: PreviewOfOptions): WornLook {
    if (focusedId === null) return worn;
    if (tab === GarageTab.Body && isCarBodyKey(focusedId))
        return { ...worn, bodyKey: focusedId };
    if (tab === GarageTab.Paint && isPaintKey(focusedId))
        return { ...worn, paint: focusedId };
    return worn;
}

/** What the number tab reads. */
export interface NumberFacts {
    /** The saved number. */
    saved: number;
    /** The number the slider stands on. */
    draft: number;
    isMatchFound: boolean;
    /** A number sent and not yet answered. */
    pending: number | null;
    /** A number the room did not take. */
    failed: number | null;
}

/** The number tab's one action and its line. */
export interface NumberChoice {
    action: GarageAction;
    line: string | null;
}

/** The number tab's action: Equipped on the saved number, and Equip
 *  number on another, closed once a match is found and closed while a save is
 *  out. */
export function readNumberChoice(facts: NumberFacts): NumberChoice {
    if (facts.draft === facts.saved)
        return {
            action: {
                kind: GarageActionKind.Equipped,
                label: shopWords.equipped,
                isEnabled: false,
            },
            line: null,
        };
    return {
        action: {
            kind: GarageActionKind.EquipNumber,
            label:
                facts.pending === facts.draft
                    ? notInDeck.equipping
                    : garageWords.equip(facts.draft),
            isEnabled: !facts.isMatchFound && facts.pending === null,
        },
        line: facts.failed === facts.draft ? notInDeck.numberNotSaved : null,
    };
}
