import { Quaternion, Vector3 } from "three";
import { requireAuthority, teleport, type World } from "@spawnite/engine/core";
import { sendCommand } from "@spawnite/engine";
import {
    createDevtoolsActionContext,
    setCreatorClaim,
} from "@spawnite/engine/testing";
import { formatPlaytestActionName } from "@spawnite/devtools";
import { playtestActions } from "../../src/devtools/playtestActions";
import { valleySpawn } from "../../src/lantern/valley";
import { readStarterObjectives } from "../../src/hud/starterChain";
import { readGroundHeight } from "../../src/night/ground";
import { cycleSeconds, nightSeconds } from "../../src/night/clock";
import { openDeepNight } from "../deep/nightScene";

//  A fresh valley session as the first-hour scenario opens it, for the
//  first hour's tests on the valley. A file that opens one stubs
//  SCENE_GAME_MAP to valley, hoisted over its imports.

/** The tracker's card order, card 1 first. */
export const cardOrder = [
    "first-night",
    //  The card to level 3 at its chest, its burnt camp and its night.
    "level-3",
    "level-3",
    "level-3",
    "rifle",
    "level-4",
    "level-5",
    "level-6",
    "pine-stash",
] as const;

/** A fresh valley session at dusk, Ada joined as the game's creator at the
 *  spawn, facing as the spawn faces. */
export async function openAtSpawn() {
    const scene = await openDeepNight({
        second: cycleSeconds - nightSeconds - 30,
        map: "valley",
    });
    const [x, , z] = valleySpawn.position;
    const joined = scene.join("ada", x, z);
    teleport(requireAuthority(scene.world), joined.character, {
        position: new Vector3(x, readGroundHeight(scene.world, x, z), z),
        rotation: new Quaternion().setFromAxisAngle(
            new Vector3(0, 1, 0),
            valleySpawn.facing,
        ),
        keepVelocity: false,
    });
    setCreatorClaim(scene.world, joined.player, true);
    scene.step(0.5);
    return { scene, ...joined };
}

type Scene = Awaited<ReturnType<typeof openAtSpawn>>["scene"];

/** The tracker's leading card, as the page draws it. */
export function readLeadingCard(world: World) {
    return (readStarterObjectives(world) ?? []).find((card) =>
        card.steps.some((step) => !step.isComplete),
    )?.key;
}

/** Runs the playtest action named `name` in `scene`, each send followed
 *  by a step, as a page's would, and answers its line. */
export async function runAction(scene: Scene, name: string) {
    const action = playtestActions.find(
        (each) => formatPlaytestActionName(each) === name,
    );
    if (!action) throw new Error(`No action is named ${name}.`);
    const context = createDevtoolsActionContext(scene.world, {
        send: (handle, payload, ...options) => {
            const sent = sendCommand(scene.world, handle, payload, ...options);
            scene.step(0.6);
            return sent;
        },
    });
    return await action.run(context);
}

/** The action that stands `card`. */
export const nameCardAction = (card: number) =>
    card === 1
        ? "State: the first hour from the start"
        : `State: the first hour at card ${card}`;
