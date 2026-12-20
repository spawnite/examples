import { Vector3 } from "three";
import { createQuery, HealthTrait, type Entity } from "@spawnite/engine/core";
import { addPlayer, spawnBareCharacter } from "@spawnite/engine/testing";
import { cycleSeconds, nightSeconds } from "../../src/night/clock";
import { SiegeShadeTrait, SiegeStage, SiegeTrait } from "../../src/night/siege";
import { bellLeadSeconds } from "../../src/night/table";
import { readRiseCost } from "../../src/gathering/resources";
import { Spark } from "../../src/lantern/sparks";
import { giveMaterials } from "./saveFixture";
import { openNight, type NightScene } from "./scene";
import { writeStart } from "./startNight";

//  A home night at the lantern at 0, 0, its one defender at 2, 0, whose
//  first wave opens with a player's lamp on every point of its spawn
//  band, as the player-light tests open it.

const sieges = createQuery(SiegeTrait);
const creatures = createQuery(SiegeShadeTrait, HealthTrait);

/** The night with its first wave just opened under the lamp, and how
 *  many of its creatures stand now. */
export async function openLitHomeNight(): Promise<{
    night: NightScene;
    siege: Entity;
    countOut: () => number;
}> {
    const night = await openNight({
        second: cycleSeconds - nightSeconds + 1,
        level: 3,
        sparks: [Spark.BandOne],
        //  The band runs 10 to 40 m past the rim, the rim about 17 m, so
        //  the one defender's lamp, 2 m off the post, lights all of it.
        carried: { radius: 60, strength: 0.8 },
    });
    const character = spawnBareCharacter(night.world, {
        position: new Vector3(2, 0, 0),
        facing: 0,
        health: HealthTrait.schema,
    });
    const player = addPlayer(night.world, {
        name: "ada",
        account: "ada",
        controlled: character,
    });
    giveMaterials(night.world, player, readRiseCost(4));
    writeStart(night.world, player);
    night.step(1 / 60);
    const siege = night.world.queryFirst(sieges);
    if (!siege) throw new Error("No siege.");
    night.step(bellLeadSeconds);
    if (siege.get(SiegeTrait)?.stage !== SiegeStage.Wave)
        throw new Error("The first wave did not open.");
    const countOut = () =>
        night.world
            .query(creatures)
            .filter(
                (creature) => creature.get(SiegeShadeTrait)?.siege === siege,
            ).length;
    return { night, siege, countOut };
}
