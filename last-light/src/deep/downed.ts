import {
    DownedTrait,
    findCharacter,
    readCommands,
    Refusal,
    type AnyCommandHandle,
    type AuthoritativeStep,
    type PlayerEntity,
    type PredictedStep,
    type ReadCommand,
    type World,
} from "@spawnite/engine/core";

//  A knocked-out player does nothing but wait, give up or be revived, as
//  the design page's Deep's rules say. Every command reader of the game's
//  own plugins reads through this file, so a command from a downed player
//  is refused `downed` at the read, one queued before the knockout
//  included. The engine refuses its own plugins' commands the same way,
//  an Interact press and a build among them.

/** The line a HUD shows for a command refused `downed`. */
export const downedLine = "You are knocked out";

/** A handle whose refusals list `Refusal.Downed`, which the read below
 *  refuses with: any other is a type error, naming the line to add. */
type DownedRefusing<Handle> = Handle extends {
    readonly refusals: readonly (infer Reason)[];
}
    ? Refusal.Downed extends Reason
        ? Handle
        : never
    : never;

/** Whether `player`'s character lies knocked out. */
function isDowned(world: World, player: PlayerEntity): boolean {
    return findCharacter(world, player)?.has(DownedTrait) ?? false;
}

/** `readCommands`, but each command whose player lies knocked out is
 *  refused `downed` rather than read. Each handle lists `Refusal.Downed`
 *  among its refusals. A predicted command's reader reads through it on
 *  the player's page as on the room. */
export function* readStandingCommands<const Handle extends AnyCommandHandle>(
    step: AuthoritativeStep | PredictedStep,
    handles: DownedRefusing<Handle> | readonly DownedRefusing<Handle>[],
): Generator<ReadCommand<Handle>> {
    //  One overload per step; the read itself branches on the step.
    const read = readCommands(
        step as AuthoritativeStep,
        handles as Parameters<typeof readCommands>[1],
    ) as Iterable<ReadCommand<Handle>>;
    for (const command of read) {
        const downable = command as unknown as {
            player: PlayerEntity;
            refuse: (reason: Refusal) => void;
        };
        if (isDowned(step.world, downable.player))
            downable.refuse(Refusal.Downed);
        else yield command;
    }
}
