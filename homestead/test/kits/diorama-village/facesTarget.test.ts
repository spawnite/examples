// @vitest-environment node
import { expect } from "vitest";
import { Vector3 } from "three";
import { behaviours } from "@spawnite/engine/behaviours";
import {
    CharacterTrait,
    ControlledTrait,
    createTransform,
    definePlugin,
    defineSystem,
    OneShotClipTrait,
    Phase,
    requireAuthority,
    SteerTrait,
    TransformTrait,
    TurnTrait,
    type AuthoritativeStep,
    type Entity,
} from "@spawnite/engine/core";
import {
    addInventory,
    addItem,
    defineItem,
    inventory,
} from "@spawnite/engine/inventory";
import { cooldowns } from "@spawnite/engine/cooldowns";
import { machines } from "@spawnite/engine/machines";
import { stats } from "@spawnite/engine/stats";
import { test, type WritableWorld } from "@spawnite/engine/testing";
import {
    advanceBuildStage,
    BuildStageTrait,
    GatherableKind,
    GatherableTrait,
    gatherables,
    strikeGatherable,
    workshops,
} from "../../../src/kits/diorama-village";

const wood = "kit-face-wood";
defineItem(wood, { displayName: wood, maxStack: 99 });

/** The act the test plugin starts on its next step, as a press would. */
let pending: ((step: AuthoritativeStep) => void) | null = null;

const presses = definePlugin(() => ({
    name: "kit-face-presses",
    systems: [
        defineSystem({
            name: "runPress",
            phase: Phase.Rules,
            run: (step) => {
                pending?.(step);
                pending = null;
            },
        }),
    ],
}));

const it = test.extend("plugins", () => [
    behaviours(),
    stats(),
    cooldowns(),
    inventory(),
    machines(),
    gatherables(),
    workshops({ recipes: [] }),
    presses(),
]);

/** Where the target stands, and the player's character a step east of
 *  it, at rest facing −z, the camera's up, away from the target. */
const targetAt = [0, 0, 0] as const;
const characterAt = [1.2, 0, 0] as const;

/** A character the player controls, with wood for a build's stage. */
function spawnCharacter(world: WritableWorld) {
    const character: Entity = world.spawn(
        TransformTrait(createTransform({ position: characterAt })),
        ControlledTrait(),
        SteerTrait(),
        CharacterTrait(),
        TurnTrait(),
    );
    const writer = requireAuthority(world);
    addInventory(writer, character, 4);
    addItem(writer, character, { item: wood, count: 3 });
    return character;
}

const forward = new Vector3();

/** The way `character` faces on the ground, as a unit x and z. */
function readFacing(character: Entity) {
    const rotation = character.get(TransformTrait)?.rotation;
    forward.set(0, 0, -1);
    if (rotation) forward.applyQuaternion(rotation);
    const length = Math.hypot(forward.x, forward.z) || 1;
    return { x: forward.x / length, z: forward.z / length };
}

/** What the character's act reads on the step it starts: the clip it
 *  plays and the way it faces then. */
interface ActStart {
    clip: string;
    facing: { x: number; z: number };
}

/** Starts `act` on the next step and reads the character's clip and
 *  facing within that same step, before anything after it can turn it. */
function readActStart(
    step: (steps?: number) => void,
    character: Entity,
    act: (step: AuthoritativeStep) => void,
): ActStart {
    const read: { start?: ActStart } = {};
    pending = (now) => {
        act(now);
        read.start = {
            clip: character.get(OneShotClipTrait)?.name ?? "",
            facing: readFacing(character),
        };
    };
    step();
    if (!read.start) throw new Error("the press never ran");
    return read.start;
}

/** The way from the character to the target: due west. */
const towardTarget = { x: -1, z: 0 };

it.for([GatherableKind.Tree, GatherableKind.Boulder])(
    "turns the player's character to a %s on the step its swing starts",
    (kind, { world, step }) => {
        const target = world.spawn(
            TransformTrait(createTransform({ position: targetAt })),
            GatherableTrait({ kind, item: wood, hitsToDeplete: 3 }),
        );
        const character = spawnCharacter(world);
        step();
        expect(readFacing(character).z).toBeCloseTo(-1);

        const start = readActStart(step, character, (now) => {
            strikeGatherable(now, target, { actor: character });
        });

        expect(start.clip).not.toBe("");
        expect(start.facing.x).toBeCloseTo(towardTarget.x);
        expect(start.facing.z).toBeCloseTo(towardTarget.z);
    },
);

it("turns the player's character to a building site on the step its hammer starts", ({
    world,
    step,
}) => {
    const site = world.spawn(
        TransformTrait(createTransform({ position: targetAt })),
        BuildStageTrait({
            buildStages: 3,
            cost: { coins: 0, items: { [wood]: 3 } },
        }),
    );
    const character = spawnCharacter(world);
    step();

    const start = readActStart(step, character, (now) => {
        advanceBuildStage(now, site, { actor: character });
    });

    expect(start.clip).not.toBe("");
    expect(start.facing.x).toBeCloseTo(towardTarget.x);
    expect(start.facing.z).toBeCloseTo(towardTarget.z);
});
