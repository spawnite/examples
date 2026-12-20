// @vitest-environment node
import { describe, expect, it } from "vitest";
import { ProductOwnership } from "@spawnite/engine";
import { LiveryKey, PaintKey } from "../../../src/car/carLook";
import { OfferTaskKind } from "../../../src/hud/carShop/offers";
import {
    garageWords,
    notInDeck,
    shopWords,
} from "../../../src/hud/carShop/words";
import {
    GarageActionKind,
    GarageTab,
    readPaintRows,
    readPreviewOf,
    readLiveryRows,
    readNumberChoice,
    readProductRow,
    readStockRow,
    stockRowId,
} from "../../../src/hud/garage/garageRows";

//  The garage's rows for each tab: what each says, what Enter does on it,
//  and what the showroom previews while it holds the focus.

const skin: Parameters<typeof readProductRow>[0] = {
    key: "predator",
    name: "Predator",
    price: 300,
    isPlusOnly: false,
    isForSale: true,
    isReady: true,
    ownership: ProductOwnership.Bought,
    isEquipped: false,
    isPlusMember: false,
    canSubscribe: false,
    isMatchFound: false,
    task: null,
};

describe("the body and effect rows", () => {
    it("offers Equip on an owned body, paused once a match is found", () => {
        const owned = { ...skin, ownership: ProductOwnership.Bought };
        expect(readProductRow(owned).action).toMatchObject({
            kind: GarageActionKind.Equip,
            isEnabled: true,
        });
        const held = readProductRow({ ...owned, isMatchFound: true });
        expect(held.action.isEnabled).toBe(false);
        expect(held.line).toBeNull();
    });

    it("keeps a skin to one line and explains a point effect", () => {
        const row = readProductRow(skin);
        expect(row.detail).toBeNull();
        const effect = readProductRow({ ...skin, key: "pearlBloom" });
        expect(effect.detail).toBe(shopWords.pointEffectLine);
    });

    it("says where a worn Plus body comes from, beside Equipped", () => {
        const row = readProductRow({
            ...skin,
            key: "nightTide",
            isPlusOnly: true,
            isForSale: false,
            price: undefined,
            isPlusMember: true,
            ownership: ProductOwnership.Subscription,
            isEquipped: true,
        });
        expect(row.attribution).toBe("Included with Spawnite Plus");
        expect(row.status).toBe(shopWords.equipped);
    });

    it("says a member holds a Plus body through the membership", () => {
        const row = readProductRow({
            ...skin,
            key: "nightTide",
            isPlusOnly: true,
            isForSale: false,
            price: undefined,
            isPlusMember: true,
            ownership: ProductOwnership.Subscription,
        });
        expect(row.attribution).toBe("Included with Spawnite Plus");
        // The line already says it, so no status repeats Plus.
        expect(row.status).toBe("");
        expect(row.action.kind).toBe(GarageActionKind.Equip);
    });

    it("claims no membership for a bought, lapsed or unanswered Plus body", () => {
        const nightTide = {
            ...skin,
            key: "nightTide",
            isPlusOnly: true,
            isForSale: false,
            price: undefined,
        };
        const bought = readProductRow({
            ...nightTide,
            isPlusMember: true,
            ownership: ProductOwnership.Bought,
        });
        expect(bought.attribution).toBeNull();
        expect(bought.status).toBe(shopWords.owned);
        const lapsed = readProductRow({
            ...nightTide,
            isPlusMember: false,
            ownership: null,
            isEquipped: true,
        });
        expect(lapsed.attribution).toBeNull();
        const ungranted = readProductRow({
            ...nightTide,
            isPlusMember: true,
            ownership: null,
        });
        expect(ungranted.attribution).toBeNull();
        const waiting = readProductRow({
            ...nightTide,
            isReady: false,
            isPlusMember: true,
            ownership: ProductOwnership.Subscription,
        });
        expect(waiting.attribution).toBeNull();
    });

    it("marks the worn product, and the stock row when nothing is worn", () => {
        const worn = readProductRow({
            ...skin,
            ownership: ProductOwnership.Bought,
            isEquipped: true,
        });
        expect(worn.status).toBe(shopWords.equipped);
        expect(worn.action.kind).toBe(GarageActionKind.Equipped);
        const stock = readStockRow({
            tab: GarageTab.Body,
            isEquipped: true,
            isMatchFound: false,
            task: null,
        });
        expect(stock.name).toBe(garageWords.stockCar);
        expect(stock.status).toBe(shopWords.equipped);
        const effect = readStockRow({
            tab: GarageTab.PointEffect,
            isEquipped: false,
            isMatchFound: false,
            task: null,
        });
        expect(effect.name).toBe(garageWords.sandFan);
        expect(effect.action).toMatchObject({
            kind: GarageActionKind.Equip,
            isEnabled: true,
        });
    });

    it("waits on an equip of the stock row with its button closed", () => {
        const stock = readStockRow({
            tab: GarageTab.Body,
            isEquipped: false,
            isMatchFound: false,
            task: { kind: OfferTaskKind.Equipping },
        });
        expect(stock.action.isEnabled).toBe(false);
        expect(stock.action.label).toBe(notInDeck.equipping);
        expect(stock.line).toBeNull();
    });
});

describe("a refused stock equip", () => {
    it("says the stock row did not go on, and opens Equip to try again", () => {
        const row = readStockRow({
            tab: GarageTab.Body,
            isEquipped: false,
            isMatchFound: false,
            task: { kind: OfferTaskKind.Equipped, refusal: "failed" },
        });
        expect(row.line).toBe(notInDeck.notOnYet(garageWords.stockCar, false));
        expect(row.action.isEnabled).toBe(true);
    });
});

describe("the paint rows", () => {
    it("lists the code's paints, free, with the saved one equipped", () => {
        const rows = readPaintRows({
            paint: PaintKey.ChalkWhite,
            isMatchFound: false,
            pending: null,
            failed: null,
        });
        expect(rows.map((row) => row.id)).toEqual([
            PaintKey.Cream,
            PaintKey.ChalkWhite,
            PaintKey.Teal,
            PaintKey.Charcoal,
            PaintKey.Lime,
            PaintKey.Flamingo,
            PaintKey.Lilac,
            PaintKey.Maroon,
        ]);
        expect(rows[1]?.status).toBe(shopWords.equipped);
        expect(rows[0]).toMatchObject({
            status: garageWords.free,
            action: {
                kind: GarageActionKind.EquipPaint,
                label: "Equip Cream",
                isEnabled: true,
            },
        });
    });

    it("pauses an equip once a match is found and says a refused paint did not change", () => {
        const [held] = readPaintRows({
            paint: PaintKey.ChalkWhite,
            isMatchFound: true,
            pending: null,
            failed: null,
        });
        expect(held?.action.isEnabled).toBe(false);
        expect(held?.line).toBeNull();
        const [failed] = readPaintRows({
            paint: PaintKey.ChalkWhite,
            isMatchFound: false,
            pending: null,
            failed: PaintKey.Cream,
        });
        expect(failed?.line).toBe(notInDeck.paintNotSaved);
    });
});

describe("readPreviewOf", () => {
    const worn = { bodyKey: "stock", paint: PaintKey.ChalkWhite } as const;

    it("previews the focused body, then puts the worn one back", () => {
        expect(
            readPreviewOf({
                tab: GarageTab.Body,
                focusedId: "predator",
                worn,
            }),
        ).toEqual({ bodyKey: "predator", paint: PaintKey.ChalkWhite });
        expect(
            readPreviewOf({ tab: GarageTab.Body, focusedId: null, worn }),
        ).toEqual(worn);
        expect(
            readPreviewOf({ tab: GarageTab.Body, focusedId: stockRowId, worn }),
        ).toEqual(worn);
    });

    it("previews the focused paint on the worn body", () => {
        expect(
            readPreviewOf({
                tab: GarageTab.Paint,
                focusedId: PaintKey.Teal,
                worn: { bodyKey: "nightTide", paint: PaintKey.ChalkWhite },
            }),
        ).toEqual({ bodyKey: "nightTide", paint: PaintKey.Teal });
    });

    it("keeps the worn look on the effect tab", () => {
        expect(
            readPreviewOf({
                tab: GarageTab.PointEffect,
                focusedId: "pearlBloom",
                worn,
            }),
        ).toEqual(worn);
    });
});

describe("readNumberChoice", () => {
    const facts = {
        saved: 27,
        draft: 27,
        isMatchFound: false,
        pending: null,
        failed: null,
    };
    it("marks the saved number equipped and offers Equip on another", () => {
        expect(readNumberChoice(facts).action).toEqual({
            kind: GarageActionKind.Equipped,
            label: shopWords.equipped,
            isEnabled: false,
        });
        expect(readNumberChoice({ ...facts, draft: 42 })).toEqual({
            action: {
                kind: GarageActionKind.EquipNumber,
                label: "Equip 42",
                isEnabled: true,
            },
            line: null,
        });
    });

    it("pauses once a match is found, waits on a save and says a refused one did not change", () => {
        const held = readNumberChoice({
            ...facts,
            draft: 42,
            isMatchFound: true,
        });
        expect(held.action.isEnabled).toBe(false);
        expect(held.line).toBeNull();
        const waiting = readNumberChoice({ ...facts, draft: 42, pending: 42 });
        expect(waiting.action.isEnabled).toBe(false);
        expect(waiting.action.label).toBe(notInDeck.equipping);
        expect(waiting.line).toBeNull();
        expect(readNumberChoice({ ...facts, draft: 42, failed: 42 }).line).toBe(
            notInDeck.numberNotSaved,
        );
    });
});

describe("the livery rows", () => {
    it("lists the liveries, free, with the saved one equipped, and the slash for an id it does not know", () => {
        const rows = readLiveryRows({
            livery: LiveryKey.TwinStripe,
            isMatchFound: false,
            pending: null,
            failed: null,
        });
        expect(rows.map((row) => row.id)).toEqual([
            LiveryKey.DiagonalSlash,
            LiveryKey.CleanBody,
            LiveryKey.TwinStripe,
        ]);
        expect(rows[2]?.status).toBe(shopWords.equipped);
        expect(rows[0]?.action).toEqual({
            kind: GarageActionKind.EquipLivery,
            label: "Equip Diagonal slash",
            isEnabled: true,
        });
        const unknown = readLiveryRows({
            livery: "racing-flames",
            isMatchFound: false,
            pending: null,
            failed: null,
        });
        expect(unknown[0]?.status).toBe(shopWords.equipped);
    });
});
