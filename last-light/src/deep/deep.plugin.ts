import {
    anchorIfPresent,
    defineCommand,
    definePlugin,
    defineSystem,
    DownedTrait,
    emitEvent,
    findCharacter,
    findCharacterPlayer,
    oneOf,
    Phase,
    readCommands,
    readPlayerId,
    Refusal,
    type AuthoritativeStep,
    type Entity,
    type PlayerEntity,
} from "@spawnite/engine/core";
import { abilities } from "@spawnite/engine/abilities";
import { behaviours } from "@spawnite/engine/behaviours";
import { characters } from "@spawnite/engine/characters";
import { inventory } from "@spawnite/engine/inventory";
import { cooldowns } from "@spawnite/engine/cooldowns";
import { resources } from "@spawnite/engine/resources";
import { stats } from "@spawnite/engine/stats";
import { endDownedHeals, healInLight } from "./healing";
import { readHealInUse, refuseWhileHealing, HealRefusal } from "./heals";
import { keepHealSlots } from "./healSlots";
import {
    findDownedInReach,
    forgetHome,
    giveUp,
    GiveUpRefusal,
    keepHomeRespawns,
    revive,
    RevivedEvent,
    ReviveRefusal,
} from "./knockout";
import { readStandingCommands } from "./downed";
import {
    chooseDowned,
    keepRevivePrompts,
    readRevivePresses,
} from "./revivePress";
import { holdWardDeaths, standAfterWardDeath } from "./wardDeath";
import { noteReviverActive } from "../night/siege";
import {
    finishImmediateRespawns,
    freeRespawnSave,
    requestRespawn,
    RespawnMode,
    RespawnRefusal,
} from "./respawn";
import { DeepView } from "./DeepView";

//  The Deep's rules, as the design page's section of that name sets them.
//  This plugin holds the knockout and the recovery: the three-minute down,
//  the touch that revives, the give-up and health in a claim's light. The
//  two heals' uses are quick use's (`src/quickUse/`).

/** Gets `downed` up by the touch of `player`'s character `reviver`. */
function completeRevive(
    step: AuthoritativeStep,
    downed: Entity,
    reviver: Entity,
    player: PlayerEntity,
) {
    revive(step, downed, reviver);
    //  A revive counts the reviver active on any night (N2-23), and on its
    //  board once a revived player in 60 s (R2-7).
    const revived = findCharacterPlayer(step.world, downed);
    const revivedId = revived ? readPlayerId(revived) : "";
    const reviverId = readPlayerId(player);
    noteReviverActive(step, reviverId, revivedId);
    emitEvent(
        step,
        RevivedEvent,
        { reviver: reviverId, revived: revivedId },
        { entity: reviver },
    );
}

/** Answers each knockout command the room took this step: the touches
 *  first, so a touch in the same step as the give-up gets the player up
 *  where they lie. The give-up is the one command a knocked-out player
 *  sends. */
function takeOrders(step: AuthoritativeStep) {
    for (const order of readStandingCommands(step, [deep.commands.revive])) {
        switch (order.key) {
            case "revive": {
                const reviver = findCharacter(step.world, order.player);
                if (refuseWhileHealing(order, reviver)) break;
                const downed =
                    reviver && findDownedInReach(step.world, reviver);
                if (!reviver || !downed) {
                    order.refuse(ReviveRefusal.NobodyDown);
                    break;
                }
                completeRevive(step, downed, reviver, order.player);
                order.accept();
                break;
            }
        }
    }
    for (const { downed, reviver } of readRevivePresses(step)) {
        const player = findCharacterPlayer(step.world, reviver);
        //  A heal's use keeps the hands, and a first press this step may
        //  have got them up already.
        if (!player || readHealInUse(reviver) || !downed.has(DownedTrait))
            continue;
        completeRevive(step, downed, reviver, player);
    }
    for (const order of readCommands(step, deep.commands.giveUp)) {
        const refusal = giveUp(step, order.player);
        if (refusal) order.refuse(refusal);
        else order.accept();
    }
}

//  Named handles so `immediateRespawns` runs after `homeRespawns` and
//  `orders` and before `wardDeaths` and the engine's `respawn`.
const homeRespawnsSystem = defineSystem({
    name: "homeRespawns",
    phase: Phase.Rules,
    //  After the dead are reaped, so a death this step is pointed,
    //  and before the respawn, so the point it takes is this
    //  step's: a home dark this step sends its member to the Pine.
    after: [anchorIfPresent(behaviours.systems.reapDead)],
    before: [anchorIfPresent(characters.systems.respawn)],
    description:
        "Points each knocked-out player at their group's home while it burns, and at the Pine while it does not, where the respawn stands them.",
    run: keepHomeRespawns,
});

const ordersSystem = defineSystem({
    name: "orders",
    phase: Phase.Rules,
    //  On the press's own step, after `homeRespawns` refreshes pending stands.
    after: [
        anchorIfPresent(behaviours.systems.takeInteracts),
        homeRespawnsSystem,
    ],
    description:
        "Revives the downed player in reach of a touch and stands a player who gives up at home.",
    answers: ["revive", "giveUp"],
    run: takeOrders,
});

const immediateRespawnsSystem = defineSystem({
    name: "immediateRespawns",
    phase: Phase.Rules,
    after: [
        anchorIfPresent(behaviours.systems.reapDead),
        ordersSystem,
        homeRespawnsSystem,
    ],
    before: [anchorIfPresent(characters.systems.respawn)],
    description:
        "Stands players who triggered the Respawn command through the knockout path in the same step where allowed.",
    run: finishImmediateRespawns,
});

const wardDeathsSystem = defineSystem({
    name: "wardDeaths",
    phase: Phase.Rules,
    //  After the give-up and immediate respawns, whose wait ends this step,
    //  and before the respawn that would stand the defender at once.
    after: [ordersSystem, immediateRespawnsSystem],
    before: [anchorIfPresent(characters.systems.respawn)],
    description:
        "Holds a ward night's defender who died outside every lit ward for 10 s more before the stand at home, at 50 health.",
    run: holdWardDeaths,
});

/** The Deep's knockout and recovery. */
export const deep = definePlugin(() => ({
    name: "deep",
    description:
        "The knockout and the recovery: a player at no health lies three minutes for a touch to revive them, then stands at their home lantern; health returns in a claim's light.",
    requires: [behaviours, inventory, stats, resources, cooldowns],
    component: DeepView,
    onCharacterRespawn: ({ writer, player, character }) => {
        forgetHome(writer, player);
        standAfterWardDeath(writer, character);
    },
    saves: { freeRespawn: freeRespawnSave },
    commands: {
        /** "I get up the downed player beside me", at half health. */
        revive: defineCommand(
            {},
            {
                refusals: [
                    ReviveRefusal.NobodyDown,
                    Refusal.Downed,
                    HealRefusal.Using,
                ],
                //  No key: the Interact key gets them up, through their
                //  prompt (`revivePress.ts`).
                keys: [],
                touch: { label: "Revive" },
            },
        ),
        /** "I stand again at home now", rather than wait for a touch. */
        giveUp: defineCommand(
            {},
            {
                refusals: [GiveUpRefusal.NotDown, GiveUpRefusal.InNight],
                touch: { label: "Give up" },
            },
        ),
        /** "Get me unstuck at home", free every 4 hours in the valley, else
         *  through the knockout path. */
        respawn: defineCommand(
            { mode: oneOf(RespawnMode) },
            {
                refusals: [
                    Refusal.Downed,
                    RespawnRefusal.NoCharacter,
                    RespawnRefusal.Changed,
                ],
                perSecond: 0.5,
                burst: 1,
            },
        ),
    },
    systems: [
        defineSystem({
            name: "respawnOrders",
            phase: Phase.Rules,
            //  After creature abilities resolve and before dead characters are
            //  reaped, so a lethal blow on this step, a room-judged gunshot
            //  between steps, or a lethal projectile that landed on the prior
            //  step (leaving zero health before its reap) all refuse `downed`,
            //  while non-free respawns complete their reap, drop and stand-up
            //  atomically in the same step. Intentionally does not anchor
            //  after `weapons.systems.flyProjectiles`, which must remain after
            //  `behaviours.systems.reapDead` (pinned by `test/pine/boss.test.ts`).
            after: [anchorIfPresent(abilities.systems.cast)],
            before: [anchorIfPresent(behaviours.systems.reapDead)],
            description:
                "Answers each standing player's Respawn command after same-tick ability damage resolves and before dead characters are reaped.",
            answers: ["respawn"],
            run: (step) => {
                for (const order of readStandingCommands(step, [
                    deep.commands.respawn,
                ])) {
                    const refusal = requestRespawn(
                        step,
                        order.player,
                        order.payload.mode,
                    );
                    if (refusal) order.refuse(refusal);
                    else order.accept();
                }
            },
        }),
        homeRespawnsSystem,
        ordersSystem,
        immediateRespawnsSystem,
        defineSystem({
            name: "revivePrompts",
            phase: Phase.Rules,
            before: [behaviours.systems.choose],
            description:
                "Stands the revive's prompt on each knocked-out player, and takes it off one who stands again.",
            run: keepRevivePrompts,
        }),
        defineSystem({
            name: "chooseDowned",
            phase: Phase.Rules,
            after: [behaviours.systems.choose],
            before: [behaviours.systems.takeInteracts],
            description:
                "Chooses the knocked-out player in each player's reach ahead of any other prompt.",
            run: chooseDowned,
        }),
        wardDeathsSystem,
        defineSystem({
            name: "healSlots",
            phase: Phase.Rules,
            before: [inventory.systems.settleSlotGroups],
            description:
                "Unlocks each player's heal slots by the group's level: two, three from level 6 and four from level 10.",
            run: keepHealSlots,
        }),
        defineSystem({
            name: "lightHealing",
            phase: Phase.Rules,
            description:
                "Returns each player's health at 2 a second inside a claim's light and at none outside it.",
            run: healInLight,
        }),
        defineSystem({
            name: "endDownedHeals",
            phase: Phase.Rules,
            //  On the knockout's own step, before a touch, a ward's hold or
            //  a respawn can stand the player again.
            after: [anchorIfPresent(behaviours.systems.reapDead)],
            before: [ordersSystem, anchorIfPresent(characters.systems.respawn)],
            description:
                "Ends both heals' parts over time on each downed character.",
            run: endDownedHeals,
        }),
    ],
}));
