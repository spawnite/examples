import type { AuthoritativeStep } from "@spawnite/engine/core";
import { countItem } from "@spawnite/engine/inventory";
import { readStandingCommands } from "../deep/downed";
import { GunRefusal, RoundKind } from "./arms";
import { arms } from "./arms.plugin";
import { chooseKind, countRounds, readLoaded, readLoadedKind } from "./rules";

//  The ammo slot's choice, as the room judges it: the page asks for a kind
//  for a gun, and the room writes it as the kind that gun's family loads
//  next. The page's reload then loads it, as any reload does.

/** Answers each choice of a gun's rounds: accepted where the bag holds the
 *  gun and the kind is plain, in the bag, or loaded in the gun. */
export function takeRoundChoices(step: AuthoritativeStep) {
    for (const order of readStandingCommands(
        step,
        arms.commands.chooseRounds,
    )) {
        //  The character the player controlled as the choice was sent:
        //  the engine refuses it once that control ends.
        const character = order.entity;
        const { gun, kind } = order.payload;
        if (countItem(character, gun) === 0) {
            order.refuse(GunRefusal.NotHeld);
            continue;
        }
        const isLoaded =
            readLoaded(character, gun) > 0 &&
            readLoadedKind(character, gun) === kind;
        if (
            kind !== RoundKind.Plain &&
            !isLoaded &&
            countRounds(character, gun, kind) === 0
        ) {
            order.refuse(GunRefusal.NoRounds);
            continue;
        }
        chooseKind(step, character, gun, kind);
        order.accept();
    }
}
