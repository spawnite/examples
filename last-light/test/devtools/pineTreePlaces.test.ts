// @vitest-environment node
import { expect, it } from "vitest";
import { Vector3 } from "three";
import {
    findTimeOfDay,
    HealthTrait,
    measureLength,
    TransformTrait,
} from "@spawnite/engine/core";
import { sendCommand } from "@spawnite/engine";
import type { DevtoolsActionContext } from "@spawnite/engine/devtools";
import {
    addPlayer,
    createDevtoolsActionContext,
    setCreatorClaim,
    spawnBareCharacter,
} from "@spawnite/engine/testing";
import { playtestActions } from "../../src/devtools/playtestActions";
import { formatPlaytestActionName } from "@spawnite/devtools";
import { dawnSeconds, nightPhases, NightPhase } from "../../src/night/clock";
import { gameValley, designMapValley } from "../../src/lantern/valley";
import { pineViewSpots, underPineMetres } from "../../src/devtools/playtest";
import { pineCrown, readPineTrunk } from "../../src/forest/pineShape";
import { openNight, type NightScene } from "../night/scene";

//  The Play tools' places that show the Pine as a tree: under its crown
//  at night, and from across the valley's lake, each run as the Play tools
//  run it on the forest edge by day.

/** The forest edge by day with the Pine's plaza, and Ada joined as the
 *  game's creator 120 m off the Pine. */
async function openAsCreator() {
    const night = await openNight({
        second: dawnSeconds + 60,
        lanterns: [],
        pine: true,
        map: "forest-edge",
    });
    const character = spawnBareCharacter(night.world, {
        position: new Vector3(gameValley.pine.x + 120, 10, gameValley.pine.z),
        facing: 0,
        health: HealthTrait.schema,
    });
    const player = addPlayer(night.world, {
        name: "ada",
        account: "ada",
        controlled: character,
    });
    setCreatorClaim(night.world, player, true);
    night.step(0.5);
    return { night, character };
}

/** An action context whose sends reach `night`'s world, each followed by
 *  a step, as a page's would. */
function sendInScene(night: NightScene): DevtoolsActionContext {
    return createDevtoolsActionContext(night.world, {
        send: (handle, payload, ...options) => {
            const sent = sendCommand(night.world, handle, payload, ...options);
            night.step(0.6);
            return sent;
        },
    });
}

/** Runs the action named `name` and answers its line. */
async function run(night: NightScene, name: string) {
    const action = playtestActions.find(
        (each) => formatPlaytestActionName(each) === name,
    );
    if (!action) throw new Error(`No action is named ${name}.`);
    return await action.run(sendInScene(night));
}

it("stands the character under the Pine's crown facing its trunk, and runs the clock from night", async () => {
    const { night, character } = await openAsCreator();
    await run(night, "Place: under the Pine at night");
    const feet = character.get(TransformTrait)?.position;
    const away =
        feet &&
        measureLength(feet.x - gameValley.pine.x, feet.z - gameValley.pine.z);
    expect(away).toBeCloseTo(underPineMetres, 0);
    //  Under the crown's drip line, clear of the flare.
    expect(away).toBeLessThan(pineCrown.radius);
    expect(away).toBeGreaterThan(readPineTrunk().footRadius + 1);
    expect(findTimeOfDay(night.world)).toBeCloseTo(
        nightPhases[NightPhase.Night],
        0,
    );
}, 60_000);

it("says the forest edge has no view across the lake, and keeps the valley's on its far shore", async () => {
    const { night } = await openAsCreator();
    await expect(
        Promise.resolve(run(night, "Place: the Pine from across the lake")),
    ).rejects.toThrow(/no such place/);
    //  The valley's spot stands past the line's half, on dry ground
    //  over the water, as the scale sheet read it.
    const spot = pineViewSpots.valley;
    expect(spot && measureLength(spot.x, spot.z)).toBeGreaterThan(300);
    expect(designMapValley.halfSize).toBeGreaterThan(
        Math.abs(spot?.x ?? Infinity),
    );
}, 60_000);
