import {
    addTrait,
    anchorIfPresent,
    defineCommand,
    definePlugin,
    defineSystem,
    oneOf,
    pageAction,
    Phase,
    Refusal,
} from "@spawnite/engine/core";
import { cooldowns } from "@spawnite/engine/cooldowns";
import { inventory } from "@spawnite/engine/inventory";
import { sprinting } from "@spawnite/engine/sprinting";
import { HealRefusal, HealUseTrait } from "../deep/heals";
import {
    QuickHandTrait,
    QuickItem,
    QuickRefusal,
    QuickShownTrait,
} from "./quickHand";
import { stepQuickHands, takeQuickOrders } from "./quickRules";
import { QuickUseView } from "./QuickUseView";

//  Quick use: Q takes a bandage, a tonic or the night's flare in hand, and
//  the left mouse button held uses it, while the player walks or jogs.
//  `quickHand.ts` holds the data and `quickRules.ts` the rules.

/** Quick use's own plugin: the bandage, the tonic and the flare in hand. */
export const quickUse = definePlugin(() => ({
    name: "quick-use",
    description:
        "Takes a bandage, a tonic or the night's flare in hand in place of the weapon and uses it while its player holds it.",
    requires: [inventory, cooldowns, sprinting],
    component: QuickUseView,
    onCharacterSpawn: ({ writer, character }) => {
        addTrait(writer, character, HealUseTrait);
        addTrait(writer, character, QuickHandTrait);
        addTrait(writer, character, QuickShownTrait);
    },
    actions: {
        item: pageAction({
            keys: ["KeyQ"],
            touch: { label: "Quick item" },
            description:
                "Takes the quick item in hand or puts it away; held, it opens the wheel that chooses the item.",
        }),
        use: pageAction({
            keys: [],
            touch: { label: "Use" },
            description: "Uses the quick item in hand while held.",
        }),
    },
    commands: {
        /** "I take `item` in hand", selected for Q. */
        take: defineCommand(
            { item: oneOf(QuickItem) },
            {
                predicted: true,
                entity: true,
                refusals: [
                    HealRefusal.NoItem,
                    QuickRefusal.NoFlares,
                    Refusal.Downed,
                    Refusal.NotHeld,
                ],
            },
        ),
        /** "I put the quick item away", and draw what it put away. */
        putAway: defineCommand(
            {},
            {
                predicted: true,
                entity: true,
                refusals: [Refusal.Downed, Refusal.NotHeld],
            },
        ),
        /** "I start to use `item`", the one in my hand: a bandage's 2.5 s,
         *  a tonic's 2 s or a flare's 0.5 s. */
        use: defineCommand(
            { item: oneOf(QuickItem) },
            {
                predicted: true,
                entity: true,
                refusals: [
                    HealRefusal.NoItem,
                    HealRefusal.FullHealth,
                    HealRefusal.Using,
                    QuickRefusal.NoFlares,
                    Refusal.Downed,
                    Refusal.CoolingDown,
                    Refusal.NotHeld,
                ],
            },
        ),
        /** "I let the use go", unspent. */
        stopUse: defineCommand(
            {},
            {
                predicted: true,
                entity: true,
                refusals: [Refusal.Downed, Refusal.NotHeld],
            },
        ),
    },
    systems: [
        defineSystem({
            name: "quickOrders",
            //  In the motion phase, ahead of every rule, so a use keeps the
            //  hands from its press's own step: every other action of the
            //  hands sent on that step meets it.
            phase: Phase.Motion,
            predicted: true,
            answers: ["take", "putAway", "use", "stopUse"],
            description:
                "Takes each quick item in hand or puts it away, and starts and ends its use, on the player's page too.",
            run: takeQuickOrders,
        }),
        defineSystem({
            name: "quickHands",
            phase: Phase.Rules,
            predicted: true,
            //  After the step's picks and before the hand is written, so an
            //  item takes the hand as the picks left it and puts it away
            //  that tick, and after the sprint, so one started on a use's
            //  last tick ends it unspent.
            after: [
                inventory.systems.selectHotbarSlots,
                anchorIfPresent(sprinting.systems.sprint),
            ],
            before: [inventory.systems.setItemsInHand],
            description:
                "Runs each quick item in hand a step: the weapon away, the use's time and finish, and what ends it unspent, on the player's page too, and writes the flare each page draws in the hand.",
            run: stepQuickHands,
        }),
    ],
}));
