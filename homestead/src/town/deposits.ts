import { defineDeposit, type DepositKind } from "@spawnite/engine/core";
import { z } from "@spawnite/schema";
import { itemMaxStack } from "../farm/items";
import {
    townBagMaxCoins,
    townBags,
    townBagSlots,
    travellingGoods,
} from "./townBag";

//  The two ways goods move between a player's farm and the player's town
//  bag, as the town bag design draws them: the door, which the farm's
//  page sends, and the trip home, which the town sends.

/** What a load carries: at most a slot of the town bag a good, each a
 *  known good and a stack's count at most, and whole coins. */
const loadSchema = z.object({
    goods: z
        .array(
            z.object({
                item: z.enum(travellingGoods),
                count: z.int().check(z.gte(1), z.lte(itemMaxStack)),
            }),
        )
        .check(z.maxLength(townBagSlots)),
    coins: z.int().check(z.nonnegative(), z.lte(townBagMaxCoins)),
});

/** The door: goods and coins the player's page takes off the farm and
 *  sends to the player's own town bag, in one commit. Its type is written
 *  out: the town bag's hooks are typed by the registered kinds, and this
 *  kind names the town bag, so inferring it would go round in a circle. */
export const farmToTown: DepositKind<"farm-to-town", typeof loadSchema> =
    defineDeposit("farm-to-town", {
        schema: loadSchema,
        fromPage: { receivers: [townBags] },
    });

/** The trip home: goods and coins the town takes out of the player's town
 *  bag and sends to the player's record, which the farm's page takes. */
export const townToFarm = defineDeposit("town-to-farm", {
    schema: loadSchema,
});

declare module "@spawnite/engine" {
    interface Register {
        deposits: typeof farmToTown | typeof townToFarm;
    }
}
