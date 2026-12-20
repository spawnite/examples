// @vitest-environment node
import { expect } from "vitest";
import { formatPlaytestActionName } from "@spawnite/devtools";
import { characters } from "@spawnite/engine/characters";
import {
    AvatarTrait,
    CommandRefusal,
    CommandStatus,
    equipProduct,
    ProductOwnership,
    readEquippedProduct,
    readProductOwnership,
    requireAuthority,
    sendCommand,
    addOrSetTrait,
} from "@spawnite/engine/core";
import {
    addPlayer,
    createDevtoolsActionContext,
    it,
    runAuthoritativeSystemForTest,
    setCreatorClaim,
    spawnBareCharacter,
    type CreateTestWorld,
} from "@spawnite/engine/testing";
import { playtestActions } from "../../src/devtools/playtestActions";
import { outfits } from "../../src/outfits/outfits.plugin";
import { TriedOnOutfitTrait, TryOnOutfit } from "../../src/outfits/tryOn";
import { keeperOutfitSlot, products } from "../../src/products";

//  The creator's try-on: the Play tools put either outfit on the creator's
//  character with no ownership written, every page reads it as a worn
//  outfit, the default takes it off, and a player who is not the creator
//  is refused.

/** A world with the page's own creator and a second player, each with a
 *  keeper, and neither owning an outfit. */
function setUp(createTestWorld: CreateTestWorld) {
    const made = createTestWorld({
        plugins: [characters(), outfits()],
        products,
    });
    const seat = (name: string, x: number) => {
        const keeper = spawnBareCharacter(made.world, {
            position: { x, y: 0, z: 0 },
            facing: 0,
            health: { current: 100, maximum: 100 },
        });
        addOrSetTrait(requireAuthority(made.world), keeper, AvatarTrait, {
            name: "lantern-keeper",
        });
        const player = addPlayer(made.world, {
            name,
            account: name,
            controlled: keeper,
            owned: name === "Ada" ? { trapper: ProductOwnership.Bought } : {},
        });
        return { player, keeper };
    };
    const creator = seat("Ada", 0);
    const other = seat("Ben", 10);
    setCreatorClaim(made.world, creator.player, true);
    made.step();
    return { ...made, creator, other };
}

type Made = ReturnType<typeof setUp>;

/** The outfit `keeper` tries on, none once the try-on comes off. */
const readTried = (keeper: Made["creator"]["keeper"]) =>
    keeper.get(TriedOnOutfitTrait)?.outfit;

/** Runs the Play tools action named `name` from the creator's page, as a
 *  press would, and answers its line. */
async function press(made: Made, name: string) {
    const action = playtestActions.find(
        (each) => formatPlaytestActionName(each) === name,
    );
    if (!action) throw new Error(`No action is named ${name}.`);
    const context = createDevtoolsActionContext(made.world, {
        send: (handle, payload, ...options) => {
            const sent = sendCommand(made.world, handle, payload, ...options);
            made.step();
            return sent;
        },
    });
    const line = await action.run(context);
    //  Past the room's limit on how often one command may be sent.
    made.step(40);
    return line;
}

it("puts either outfit on the creator's keeper with no ownership or equip written, as every page reads it, and the default takes it off", async ({
    createTestWorld,
}) => {
    const made = setUp(createTestWorld);
    const { world, creator, other } = made;
    /** What the creator owns and wears, which a try-on never writes. */
    const readOwned = () => ({
        pineWarden: readProductOwnership(world, creator.player, "pineWarden"),
        trapper: readProductOwnership(world, creator.player, "trapper"),
        worn: readEquippedProduct(world, creator.player, keeperOutfitSlot),
    });
    const owned = readOwned();

    expect(await press(made, "Outfit: wear the Trapper")).toMatch(
        /wears the Trapper/,
    );
    expect(readTried(creator.keeper)).toBe(TryOnOutfit.Trapper);
    expect(readOwned()).toEqual(owned);

    await press(made, "Outfit: wear the Pine Warden");
    expect(readTried(creator.keeper)).toBe(TryOnOutfit.PineWarden);
    expect(readOwned()).toEqual(owned);
    //  Another player's keeper keeps its own look.
    expect(readTried(other.keeper)).toBeUndefined();

    await press(made, "Outfit: the default");
    expect(readTried(creator.keeper)).toBeUndefined();
    expect(readOwned()).toEqual(owned);
});

it("gives a creator who owns and wears an outfit that outfit back when the try-on comes off", async ({
    createTestWorld,
}) => {
    const made = setUp(createTestWorld);
    const { world, creator } = made;
    expect(
        runAuthoritativeSystemForTest(made, (now) =>
            equipProduct(now, creator.player, "trapper"),
        ),
    ).toBeNull();
    made.step();
    expect(readTried(creator.keeper)).toBeUndefined();

    await press(made, "Outfit: wear the Pine Warden");
    expect(readTried(creator.keeper)).toBe(TryOnOutfit.PineWarden);
    expect(readEquippedProduct(world, creator.player, keeperOutfitSlot)).toBe(
        "trapper",
    );

    await press(made, "Outfit: the default");
    expect(readTried(creator.keeper)).toBeUndefined();
    expect(readEquippedProduct(world, creator.player, keeperOutfitSlot)).toBe(
        "trapper",
    );
});

it("refuses a try-on from a page whose player is not the creator, and dresses nobody", async ({
    createTestWorld,
}) => {
    const made = setUp(createTestWorld);
    const { world, creator, other } = made;
    setCreatorClaim(world, creator.player, false);
    made.step();
    const sent = sendCommand(world, outfits.commands.tryOn, {
        outfit: TryOnOutfit.Trapper,
    });
    made.step(2);
    expect(await sent).toMatchObject({
        status: CommandStatus.Refused,
        reason: CommandRefusal.NotCreator,
    });
    expect(readTried(creator.keeper)).toBeUndefined();
    expect(readTried(other.keeper)).toBeUndefined();
});
