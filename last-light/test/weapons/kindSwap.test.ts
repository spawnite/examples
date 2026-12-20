// @vitest-environment node
import { addTrait, requireAuthority, type Entity } from "@spawnite/engine/core";
import { addItem, removeItem } from "@spawnite/engine/inventory";
import {
    it,
    setTraitForTest,
    spawnBareCharacter,
    type WritableWorld,
} from "@spawnite/engine/testing";
import { describe, expect } from "vitest";
import { game } from "../../src/game";
import {
    GunFamily,
    readRoundItem,
    RoundKind,
    WeaponId,
} from "../../src/weapons/arms";
import {
    createKindReloads,
    decideKindReload,
    noteKindChoices,
    takeKindReload,
} from "../../src/weapons/kindSwap";
import { MagazineTrait, type ChoiceReload } from "../../src/weapons/rules";

//  The page reloads a gun to its family's chosen kind once for each choice
//  the room accepted: the room counts each accepted choice beside the kind,
//  and the page acts on a count it has not acted on, for the character it
//  steers now. A refusal, a late answer or the kind coming back moves no
//  count, so none of them reloads.

const { Revolver, DoubleActionRevolver } = WeaponId;
const { Plain, Charcoal, HeartCharcoal } = RoundKind;

describe("whether the page reloads a gun to its family's kind", () => {
    it.each([
        {
            case: "nothing new",
            ask: {
                count: 2,
                gun: Revolver,
                kind: Charcoal,
            } as ChoiceReload | null,
            acted: 2,
            handKind: Plain,
            isHeld: true,
            hasKind: true,
            result: { acted: 2, reloadTo: null },
        },
        {
            case: "no choice yet",
            ask: null as ChoiceReload | null,
            acted: 0,
            handKind: Plain,
            isHeld: true,
            hasKind: true,
            result: { acted: 0, reloadTo: null },
        },
        {
            case: "an accepted choice",
            ask: {
                count: 3,
                gun: Revolver,
                kind: Charcoal,
            } as ChoiceReload | null,
            acted: 2,
            handKind: Plain,
            isHeld: true,
            hasKind: true,
            result: { acted: 3, reloadTo: Charcoal },
        },
        {
            case: "two choices before the page acts",
            ask: {
                count: 4,
                gun: Revolver,
                kind: HeartCharcoal,
            } as ChoiceReload | null,
            acted: 2,
            handKind: Plain,
            isHeld: true,
            hasKind: true,
            result: { acted: 4, reloadTo: HeartCharcoal },
        },
        {
            case: "a choice of the kind in hand",
            ask: {
                count: 3,
                gun: Revolver,
                kind: Plain,
            } as ChoiceReload | null,
            acted: 2,
            handKind: Plain,
            isHeld: true,
            hasKind: true,
            result: { acted: 3, reloadTo: null },
        },
        {
            case: "back to plain",
            ask: {
                count: 5,
                gun: Revolver,
                kind: Plain,
            } as ChoiceReload | null,
            acted: 4,
            handKind: Charcoal,
            isHeld: true,
            hasKind: true,
            result: { acted: 5, reloadTo: Plain },
        },
        {
            case: "a choice for another gun of the family",
            ask: {
                count: 3,
                gun: DoubleActionRevolver,
                kind: Charcoal,
            } as ChoiceReload | null,
            acted: 2,
            handKind: Plain,
            isHeld: true,
            hasKind: true,
            result: { acted: 3, reloadTo: null },
        },
        {
            case: "a choice a write for no gun ended, as the bench's first craft",
            ask: {
                count: 4,
                gun: null,
                kind: HeartCharcoal,
            } as ChoiceReload | null,
            acted: 3,
            handKind: Plain,
            isHeld: true,
            hasKind: true,
            result: { acted: 4, reloadTo: null },
        },
        {
            case: "a choice whose kind the bag no longer holds",
            ask: {
                count: 3,
                gun: Revolver,
                kind: HeartCharcoal,
            } as ChoiceReload | null,
            acted: 2,
            handKind: Plain,
            isHeld: true,
            hasKind: false,
            result: { acted: 3, reloadTo: null },
        },
        {
            case: "a gun out of the bag",
            ask: {
                count: 3,
                gun: Revolver,
                kind: Charcoal,
            } as ChoiceReload | null,
            acted: 2,
            handKind: Plain,
            isHeld: false,
            hasKind: true,
            result: { acted: 3, reloadTo: null },
        },
        {
            case: "a count that went back, as a trait made again starts",
            ask: {
                count: 1,
                gun: Revolver,
                kind: Charcoal,
            } as ChoiceReload | null,
            acted: 4,
            handKind: Plain,
            isHeld: true,
            hasKind: true,
            result: { acted: 1, reloadTo: Charcoal },
        },
    ])("$case", ({ result, ...input }) => {
        expect(decideKindReload({ ...input, gun: Revolver })).toEqual(result);
    });
});

/** A character holding the revolver and `charcoal` charcoal rounds, its
 *  revolver family's choice `chosen`, counted `count` times. */
function standWith(
    world: WritableWorld,
    { chosen = Plain, count = 0, charcoal = 6 } = {},
): Entity {
    const authority = requireAuthority(world);
    const character = spawnBareCharacter(world, {
        position: { x: 0, y: 0, z: 0 },
        facing: 0,
        health: { current: 100, maximum: 100 },
    });
    addTrait(authority, character, MagazineTrait, {
        selected: { [GunFamily.Revolver]: chosen },
        choiceReload:
            count > 0
                ? {
                      [GunFamily.Revolver]: {
                          count,
                          gun: Revolver,
                          kind: chosen,
                      },
                  }
                : {},
    });
    addItem(authority, character, { item: Revolver, count: 1 });
    const round = readRoundItem(Revolver, Charcoal);
    if (round && charcoal > 0)
        addItem(authority, character, { item: round, count: charcoal });
    return character;
}

/** The room's write of `kind` as `character`'s revolver family's choice,
 *  asking `gun` to reload to it: the revolver's slot by default, and no gun
 *  for a bench's first craft. */
function choose(
    character: Entity,
    kind: RoundKind,
    gun: WeaponId | null = Revolver,
) {
    const held = character.get(MagazineTrait);
    const count = held?.choiceReload[GunFamily.Revolver]?.count ?? 0;
    setTraitForTest(character, MagazineTrait, {
        selected: { ...held?.selected, [GunFamily.Revolver]: kind },
        choiceReload: {
            ...held?.choiceReload,
            [GunFamily.Revolver]: { count: count + 1, gun, kind },
        },
    });
}

describe("the page's record of the choices it acted on", () => {
    it("acts on nothing the character chose before the page first saw it", ({
        createTestWorld,
    }) => {
        const { world } = createTestWorld({ plugins: game.plugins });
        const character = standWith(world, { chosen: Charcoal, count: 3 });
        const reloads = createKindReloads();
        noteKindChoices(reloads, character);
        expect(takeKindReload(reloads, character, Revolver, Plain)).toBe(null);
    });

    it("reloads once for an accepted choice, and not again while the kind stays chosen", ({
        createTestWorld,
    }) => {
        const { world } = createTestWorld({ plugins: game.plugins });
        const character = standWith(world);
        const reloads = createKindReloads();
        noteKindChoices(reloads, character);
        choose(character, Charcoal);
        expect(takeKindReload(reloads, character, Revolver, Plain)).toBe(
            Charcoal,
        );
        expect(takeKindReload(reloads, character, Revolver, Plain)).toBe(null);
    });

    it("reloads a gun drawn after the choice once, and not on its next draw", ({
        createTestWorld,
    }) => {
        const { world } = createTestWorld({ plugins: game.plugins });
        const character = standWith(world);
        const reloads = createKindReloads();
        noteKindChoices(reloads, character);
        choose(character, Charcoal);
        //  Frames pass with another thing in hand.
        noteKindChoices(reloads, character);
        noteKindChoices(reloads, character);
        expect(takeKindReload(reloads, character, Revolver, Plain)).toBe(
            Charcoal,
        );
        noteKindChoices(reloads, character);
        expect(takeKindReload(reloads, character, Revolver, Plain)).toBe(null);
    });

    it("reloads a choice of the same kind again, since each choice counts", ({
        createTestWorld,
    }) => {
        const { world } = createTestWorld({ plugins: game.plugins });
        const character = standWith(world, { chosen: Charcoal, count: 1 });
        const reloads = createKindReloads();
        noteKindChoices(reloads, character);
        choose(character, Charcoal);
        expect(takeKindReload(reloads, character, Revolver, Plain)).toBe(
            Charcoal,
        );
    });

    it("reloads nothing where the kind comes back without a choice, as a bench's first craft writes it", ({
        createTestWorld,
    }) => {
        const { world } = createTestWorld({ plugins: game.plugins });
        const character = standWith(world);
        const reloads = createKindReloads();
        noteKindChoices(reloads, character);
        setTraitForTest(character, MagazineTrait, {
            selected: { [GunFamily.Revolver]: Charcoal },
        });
        expect(takeKindReload(reloads, character, Revolver, Plain)).toBe(null);
    });

    it("reloads nothing for a choice a bench's first craft wrote over before the gun was drawn", ({
        createTestWorld,
    }) => {
        const { world } = createTestWorld({ plugins: game.plugins });
        const character = standWith(world);
        const reloads = createKindReloads();
        noteKindChoices(reloads, character);
        choose(character, Charcoal);
        noteKindChoices(reloads, character);
        choose(character, HeartCharcoal, null);
        expect(takeKindReload(reloads, character, Revolver, Plain)).toBe(null);
    });

    it("acts on nothing an earlier character chose once the page steers another", ({
        createTestWorld,
    }) => {
        const { world } = createTestWorld({ plugins: game.plugins });
        const first = standWith(world);
        const reloads = createKindReloads();
        noteKindChoices(reloads, first);
        choose(first, Charcoal);
        const second = standWith(world, { chosen: Charcoal, count: 1 });
        noteKindChoices(reloads, second);
        expect(takeKindReload(reloads, second, Revolver, Plain)).toBe(null);
        choose(second, Charcoal);
        expect(takeKindReload(reloads, second, Revolver, Plain)).toBe(Charcoal);
    });

    it("gives up a choice for a gun that left the bag, so it reloads nothing when it comes back", ({
        createTestWorld,
    }) => {
        const { world } = createTestWorld({ plugins: game.plugins });
        const authority = requireAuthority(world);
        const character = standWith(world);
        const reloads = createKindReloads();
        noteKindChoices(reloads, character);
        choose(character, Charcoal);
        removeItem(authority, character, { item: Revolver, count: 1 });
        noteKindChoices(reloads, character);
        addItem(authority, character, { item: Revolver, count: 1 });
        noteKindChoices(reloads, character);
        expect(takeKindReload(reloads, character, Revolver, Plain)).toBe(null);
    });

    it("reloads nothing for a choice whose kind the bag no longer holds, and nothing later once it does", ({
        createTestWorld,
    }) => {
        const { world } = createTestWorld({ plugins: game.plugins });
        const authority = requireAuthority(world);
        const character = standWith(world, { charcoal: 0 });
        const reloads = createKindReloads();
        noteKindChoices(reloads, character);
        choose(character, Charcoal);
        expect(takeKindReload(reloads, character, Revolver, Plain)).toBe(null);
        const round = readRoundItem(Revolver, Charcoal) ?? "";
        addItem(authority, character, { item: round, count: 6 });
        expect(takeKindReload(reloads, character, Revolver, Plain)).toBe(null);
    });
});
