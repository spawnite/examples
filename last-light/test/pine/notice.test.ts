// @vitest-environment node
import { expect, it } from "vitest";
import { Vector3 } from "three";
import { HealthTrait } from "@spawnite/engine/core";
import {
    addPlayer,
    setCreatorClaim,
    spawnBareCharacter,
} from "@spawnite/engine/testing";
import { dawnSeconds } from "../../src/night/clock";
import { gameValley } from "../../src/lantern/valley";
import { readPostSpot } from "../../src/pine/bell";
import { readPineNotice } from "../../src/pine/notice";
import { openNight } from "../night/scene";
import { runPlayAction } from "./playAction";

//  The Pine's event's notice on every map and compass (B-12): from the
//  ring to its end, with the gather's countdown, then the wave and the last round.

it("reads nothing before a ring, the gather's countdown, then the wave and the last round, and nothing once the event ends", async () => {
    const night = await openNight({
        second: dawnSeconds + 60,
        lanterns: [],
        pine: true,
        map: "forest-edge",
    });
    const spot = readPostSpot(night.world);
    const ada = addPlayer(night.world, {
        name: "ada",
        account: "ada",
        controlled: spawnBareCharacter(night.world, {
            position: new Vector3(spot.x + 120, spot.y, spot.z),
            facing: 0,
            health: HealthTrait.schema,
        }),
    });
    setCreatorClaim(night.world, ada, true);
    night.step(0.5);
    expect(readPineNotice(night.world)).toBeNull();
    await runPlayAction(night, "Place: the Pine's plaza");
    await runPlayAction(night, "Night: ring the Pine's bell now");
    expect(readPineNotice(night.world)).toMatchObject({
        x: gameValley.pine.x,
        z: gameValley.pine.z,
        title: "The Pine gathers",
        fact: "First wave in 8:00",
        brief: "8:00",
    });
    await runPlayAction(night, "Night: the Pine's first wave now");
    expect(readPineNotice(night.world)).toMatchObject({
        title: "The Pine's event",
        fact: "Wave 1 of 3",
        brief: "Wave 1/3",
    });
    //  The last round, from the Warden's call through its gap and its waves.
    await runPlayAction(night, "Night: the Pine's boss now");
    night.step(0.1);
    expect(readPineNotice(night.world)).toMatchObject({
        fact: "Last round",
        brief: "Last round",
    });
    await runPlayAction(night, "Night: the Pine's event held now");
    expect(readPineNotice(night.world)).toBeNull();
}, 60_000);
