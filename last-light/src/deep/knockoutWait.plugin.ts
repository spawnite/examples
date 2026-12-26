import {
    addOrSetTrait,
    core,
    definePlugin,
    defineSave,
    DownedTrait,
    HealthTrait,
    isDying,
    playClip,
    readGameSecondsAfter,
    readRespawnRemainingSeconds,
    RespawningTrait,
    RespawnTrait,
} from "@spawnite/engine/core";
import { z } from "@spawnite/schema";
import { knockoutSeconds } from "./knockout";

//  A leave does not skip a knockout: a player who left while down comes back
//  down where they fell, and waits out the seconds that were left.
//  ponytail: the engine has no setting that keeps the respawn wait across a
//  leave, so the game saves it. The setting would replace this plugin.

export const knockoutWait = definePlugin(() => ({
    name: "knockout-wait",
    saves: {
        wait: defineSave({
            scopes: ["entity"],
            //  Beside the character's health and place, which each world keeps.
            perWorld: true,
            version: 1,
            schema: z.object({ seconds: z.number() }),
            //  Restores first: its zero says the character is still dead.
            requires: [core.saves.health],
            with: [HealthTrait],
            read: ({ entity }) => ({
                seconds: entity.has(DownedTrait)
                    ? readRespawnRemainingSeconds(entity)
                    : 0,
            }),
            restore: ({ writer, world, entity }, { seconds }) => {
                //  A character that got up since, or that nothing would
                //  stand again, waits for nothing.
                const respawn = entity.get(RespawnTrait);
                if (seconds <= 0 || !respawn || !isDying(entity)) return;
                addOrSetTrait(writer, entity, DownedTrait);
                addOrSetTrait(writer, entity, RespawningTrait, {
                    seconds: knockoutSeconds,
                    respawnAtSeconds: readGameSecondsAfter(world, seconds),
                });
                const clip = respawn.downedClip;
                if (clip) playClip(writer, entity, clip, { hold: true });
            },
        }),
    },
}));
