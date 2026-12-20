//  Where the first session stands on its page, run by `spawnite play eval
//  --file` beside test/night/firstSession.page.ts: the game clock with the
//  page's own, the tracker's cards before the one it leads with, and the
//  player's group's level. The extended check reads it before the driver
//  starts and, where a step fails, twice before the session stops.
import {
    readGameSeconds,
    readLocalPlayer,
    readPlayerId,
    type PlayScope,
} from "@spawnite/engine";
import { findPlayerGroup, GroupTrait } from "../../src/group/group";
import { readStarterObjectives } from "../../src/hud/starterChain.ts";
import type { SessionProgress } from "./firstSessionFailure";

export default ({ world }: Pick<PlayScope, "world">): SessionProgress => {
    const objectives = readStarterObjectives(world) ?? [];
    //  The leading card is the first with a step not done, as the driver
    //  reads it, so every card before it is done.
    const leadingIndex = objectives.findIndex((card) =>
        card.steps.some((step) => !step.isComplete),
    );
    const player = readLocalPlayer(world);
    const group = player ? findPlayerGroup(world, readPlayerId(player)) : null;
    return {
        //  The game clock runs with the room's speed, where the Unix clock
        //  the driver stamps its notes with keeps to the wall's.
        gameSeconds: readGameSeconds(world),
        //  Read with the game clock, so the cli's reply time adds nothing.
        pageSeconds: performance.now() / 1000,
        //  A reload starts the page's clock again from a later origin.
        pageOrigin: performance.timeOrigin,
        done: (leadingIndex < 0
            ? objectives
            : objectives.slice(0, leadingIndex)
        ).map((card) => card.key),
        leading: objectives[leadingIndex]?.key ?? null,
        level: group?.get(GroupTrait)?.level,
    };
};
