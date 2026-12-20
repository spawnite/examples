// @vitest-environment node
import { afterAll, expect, it, vi } from "vitest";
import { readPlayerId, TransformTrait } from "@spawnite/engine/core";
import { CommandStatus, sendCommand } from "@spawnite/engine";
import { playtest } from "../../src/devtools/playtest.plugin";
import {
    firstHourCards,
    firstHourNoStop,
    firstHourStopReasons,
    FirstHourStopStep,
} from "../../src/devtools/firstHour";
import { findPlayerGroup } from "../../src/group/group";
import { findCurrentStep } from "../../src/hud/starterChain";
import { findGroupHome } from "../../src/lantern/lantern";
import { readMaterials } from "../../src/gathering/materials";
import { Material } from "../../src/gathering/resources";
import { readNightRow } from "../../src/night/table";
import { valleySpawn } from "../../src/lantern/valley";
import {
    cardOrder,
    nameCardAction,
    openAtSpawn,
    readLeadingCard,
    runAction,
} from "./valleyFirstHour";

//  The play check's first hour on the valley, the game's map, from a fresh
//  session at the first-hour scenario's spawn: test/devtools/firstHour.test.ts
//  stands it on the forest edge, and firstHourValley.extended.test.ts stands
//  every card from a fresh session.

//  The valley's rules, hoisted over the imports, before any module reads
//  its map: the config pins the forest edge.
vi.hoisted(() => {
    vi.stubEnv("SCENE_GAME_MAP", "valley");
});
afterAll(() => {
    vi.unstubAllEnvs();
});

it("stands a fresh valley session at card 2 from the spawn, its reply saying no step stopped", async () => {
    const { scene, player, character } = await openAtSpawn();
    expect(readLeadingCard(scene.world)).toBe("first-night");
    //  Facing as the scenario's spawn faces, so the stand judges the ground
    //  the scenario's press does.
    const turned = character.get(TransformTrait)?.rotation;
    expect(turned && Math.abs(turned.y)).toBeCloseTo(
        Math.abs(Math.sin(valleySpawn.facing / 2)),
    );
    const sent = sendCommand(scene.world, playtest.commands.firstHour, {
        card: 2,
    });
    scene.step(0.6);
    const answer = await sent;
    expect(answer.status).toBe(CommandStatus.Accepted);
    if (answer.status !== CommandStatus.Accepted) return;
    expect(answer.value).toMatchObject({
        stoppedAtCard: 0,
        stoppedStep: "none",
        stoppedBy: "none",
    });
    //  A word no real step or reason takes.
    expect(Object.values(FirstHourStopStep)).not.toContain(firstHourNoStop);
    expect(firstHourStopReasons).not.toContain(firstHourNoStop);
    const group = findPlayerGroup(scene.world, readPlayerId(player));
    expect(group && findGroupHome(scene.world, group)).toBeTruthy();
    expect(readLeadingCard(scene.world)).toBe("level-3");
    //  At its chest: the wood a chest and the kiln take leads.
    expect(findCurrentStep(scene.world)?.key).toBe("build-wood");
    //  The first hold's sulfur in the bag, for the rounds after the kiln.
    expect(readMaterials(scene.world, player)[Material.Sulfur]).toBe(
        readNightRow(2).drop[Material.Sulfur],
    );
}, 90_000);

it("stands a fresh valley session at the last card from the spawn, through every card's step", async () => {
    const { scene } = await openAtSpawn();
    const line = await runAction(scene, nameCardAction(firstHourCards));
    expect(readLeadingCard(scene.world), String(line)).toBe(
        cardOrder[firstHourCards - 1],
    );
}, 90_000);
