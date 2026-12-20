import {
    addOrSetTrait,
    defineCommand,
    definePlugin,
    defineSystem,
    findCharacter,
    oneOf,
    Phase,
    readCommands,
    removeTrait,
    type AuthoritativeStep,
} from "@spawnite/engine/core";
import { characters } from "@spawnite/engine/characters";
import { TriedOnOutfitTrait, TryOnOutfit, TryOnRefusal } from "./tryOn";

/** The creator's try-on of an outfit for a play check, which every page
 *  draws on the creator's keeper as `KeeperView` draws a worn one. */
export const outfits = definePlugin(() => ({
    name: "outfits",
    description:
        "Puts an outfit on the creator's keeper for a play check, with no ownership written, as every page draws it.",
    requires: [characters],
    commands: {
        /** Puts `outfit` on the sender's character for a play check, with
         *  no ownership written, or for the keeper's own coat takes the
         *  try-on off, so the character wears what its player wears. */
        tryOn: defineCommand(
            { outfit: oneOf(TryOnOutfit) },
            { creator: true, refusals: [TryOnRefusal.NoCharacter] },
        ),
    },
    systems: [
        defineSystem({
            name: "tryOn",
            phase: Phase.Rules,
            answers: ["tryOn"],
            description:
                "Answers the creator's try-on commands, setting or taking off the outfit tried on.",
            run: answerTryOn,
        }),
    ],
}));

/** Answers each try-on of this step, in the order they were sent. */
function answerTryOn(step: AuthoritativeStep) {
    for (const order of readCommands(step, [outfits.commands.tryOn])) {
        const character = findCharacter(step.world, order.player);
        if (!character) {
            order.refuse(TryOnRefusal.NoCharacter);
            continue;
        }
        if (order.payload.outfit !== TryOnOutfit.Own)
            addOrSetTrait(step, character, TriedOnOutfitTrait, {
                outfit: order.payload.outfit,
            });
        else if (character.has(TriedOnOutfitTrait))
            removeTrait(step, character, TriedOnOutfitTrait);
        order.accept();
    }
}
