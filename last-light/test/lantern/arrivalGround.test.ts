// @vitest-environment node
import { afterAll, expect, it, vi } from "vitest";
import {
    CommandStatus,
    createQuery,
    measureLength,
    requireAuthority,
    sendCommand,
    teleport,
    TransformTrait,
    type Entity,
} from "@spawnite/engine/core";
import { Vector3 } from "three";
import {
    findValleyGroundRefusal,
    LanternRefusal,
} from "../../src/lantern/claims";
import { readLanternLights, topLevel } from "../../src/lantern/lantern";
import { lanterns } from "../../src/lantern/lanterns.plugin";
import { topLightRadius } from "../../src/lantern/land";
import {
    designMapValley,
    forestEdgeValley,
    spawnRingRadius,
    type Valley,
} from "../../src/lantern/valley";
import { readGroundHeight } from "../../src/night/ground";
import { SiegeStage, SiegeTrait } from "../../src/night/siege";
import {
    arenaPastRim,
    arenaRiseClear,
    wallMargin,
} from "../../src/night/table";
import { setTestGroup } from "../group/fixtures";
import { openAtSpawn, runAction } from "../devtools/valleyFirstHour";

//  No home's land, light or night's arena reaches where players arrive,
//  nor moves them: a lantern stands a crowd's ring, the widest light, the
//  arena past it and its rising wall's clearance from each map's spawn.

vi.hoisted(() => {
    vi.stubEnv("SCENE_GAME_MAP", "valley");
});
afterAll(() => {
    vi.unstubAllEnvs();
});

/** The nearest a lantern stands to a spawn: a crowd's ring, the widest
 *  light, the arena past it and the clearance its rising wall keeps. */
const keepOut =
    spawnRingRadius +
    topLightRadius +
    arenaPastRim +
    arenaRiseClear +
    wallMargin;

/** The point `metres` from `valley`'s spawn, straight away from its Pine. */
function awayFromSpawn(valley: Valley, metres: number) {
    const { spawn, pine } = valley;
    const fromPine = measureLength(spawn.x - pine.x, spawn.z - pine.z);
    return {
        x: spawn.x + ((spawn.x - pine.x) / fromPine) * metres,
        z: spawn.z + ((spawn.z - pine.z) / fromPine) * metres,
    };
}

it("refuses a lantern inside the keep-out round each map's spawn, to its last few centimetres, and takes one outside", () => {
    for (const valley of [designMapValley, forestEdgeValley]) {
        for (const metres of [keepOut - 1, keepOut - 0.05]) {
            const inside = awayFromSpawn(valley, metres);
            expect(findValleyGroundRefusal(valley, inside.x, inside.z)).toBe(
                LanternRefusal.NearArrival,
            );
        }
        for (const metres of [keepOut + 0.05, keepOut + 1]) {
            const outside = awayFromSpawn(valley, metres);
            expect(findValleyGroundRefusal(valley, outside.x, outside.z)).toBe(
                null,
            );
        }
        expect(
            findValleyGroundRefusal(valley, valley.spawn.x, valley.spawn.z),
        ).toBe(LanternRefusal.NearArrival);
    }
    //  Between the valley's spawn and the Pine, the plaza's own refusal
    //  still answers first.
    const { spawn } = designMapValley;
    expect(
        findValleyGroundRefusal(designMapValley, spawn.x * 0.6, spawn.z * 0.6),
    ).toBe(LanternRefusal.InPlaza);
});

const sieges = createQuery(SiegeTrait);

/** `character`'s feet. */
function readFeet(character: Entity) {
    const feet = character.get(TransformTrait)?.position;
    if (!feet) throw new Error("No feet.");
    return feet.clone();
}

it("plants on the valley just outside the keep-out, and a player arriving during its night at the top light stands outside its wall where they arrived", async () => {
    const { scene, character } = await openAtSpawn();
    const authority = requireAuthority(scene.world);
    const stand = awayFromSpawn(designMapValley, keepOut);
    teleport(authority, character, {
        position: new Vector3(
            stand.x,
            readGroundHeight(scene.world, stand.x, stand.z),
            stand.z,
        ),
        keepVelocity: false,
    });
    scene.step(0.5);
    const plant = (metres: number) => {
        const at = awayFromSpawn(designMapValley, metres);
        const planted = sendCommand(scene.world, lanterns.commands.plant, at);
        scene.step(0.5);
        return planted;
    };
    expect(await plant(keepOut - 1)).toMatchObject({
        status: CommandStatus.Refused,
        reason: LanternRefusal.NearArrival,
    });
    //  The nearest legal post, so a wall that holds an arrival any
    //  farther than the keep-out allows moves one.
    const taken = await plant(keepOut + 0.1);
    expect(taken, JSON.stringify(taken)).toMatchObject({
        status: CommandStatus.Accepted,
    });
    const [home] = readLanternLights(scene.world);
    setTestGroup(scene.world, home.entity, { level: topLevel });
    scene.step(0.5);
    const light = readLanternLights(scene.world)[0];
    expect(light.radius).toBe(topLightRadius);
    const wall = light.radius + arenaPastRim;

    //  At the spawn, and at its ring's edge nearest the lantern.
    const { spawn } = designMapValley;
    const toLantern = measureLength(
        light.position.x - spawn.x,
        light.position.z - spawn.z,
    );
    const ringEdge = {
        x:
            spawn.x +
            ((light.position.x - spawn.x) / toLantern) * spawnRingRadius,
        z:
            spawn.z +
            ((light.position.z - spawn.z) / toLantern) * spawnRingRadius,
    };
    /** `arrival` stood within half a metre of where it arrived, a settle
     *  on the slope, and outside the wall. */
    const expectUnmoved = (
        name: string,
        arrival: { character: Entity },
        arrived: { x: number; z: number },
    ) => {
        const feet = readFeet(arrival.character);
        expect(
            measureLength(feet.x - arrived.x, feet.z - arrived.z),
            `${name} was moved`,
        ).toBeLessThan(0.5);
        expect(
            measureLength(feet.x - light.position.x, feet.z - light.position.z),
        ).toBeGreaterThan(wall);
    };

    await runAction(scene, "Night: ring the bell now");
    const siege = () =>
        scene.world
            .query(sieges)
            .map((entity) => entity.get(SiegeTrait))
            .find((record) => record?.lantern === home.entity);
    //  Two arrive at the bell, so they stand through the wall's rise,
    //  which holds a stranger 2 m clear of it, into the first wave.
    const early = (["bo", "cy"] as const).map((name, index) => {
        const at = index === 0 ? spawn : ringEdge;
        const arrival = scene.join(name, at.x, at.z);
        return { name, arrival, arrived: readFeet(arrival.character) };
    });
    //  The hold stands a stranger out with a teleport, a jump between two
    //  steps, where a settle on the slope creeps: so each tenth of a second
    //  after the first half second, no arrival jumps 5 cm.
    scene.step(0.5);
    let last = early.map(({ arrival }) => readFeet(arrival.character));
    for (let tick = 0; tick < 1200; tick++) {
        if (siege()?.stage === SiegeStage.Wave) break;
        scene.step(0.1);
        const now = early.map(({ arrival }) => readFeet(arrival.character));
        early.forEach(({ name, arrival, arrived }, index) => {
            const jump = measureLength(
                now[index].x - last[index].x,
                now[index].z - last[index].z,
            );
            expect(jump, `${name} jumped`).toBeLessThan(0.05);
            expectUnmoved(name, arrival, arrived);
        });
        last = now;
    }
    expect(siege()?.stage).toBe(SiegeStage.Wave);
    //  One more arrives at the ring's edge once the wave is on.
    const late = scene.join("di", ringEdge.x, ringEdge.z);
    const arrived = readFeet(late.character);
    scene.step(5);
    expectUnmoved("di", late, arrived);
    for (const { name, arrival, arrived: at } of early)
        expectUnmoved(name, arrival, at);
}, 600_000);
