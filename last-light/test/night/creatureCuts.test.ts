// @vitest-environment node
import { expect, onTestFinished, vi } from "vitest";
import * as abilities from "@spawnite/engine/abilities";
import {
    box,
    ChaseTrait,
    CharacterTrait,
    definePrefab,
    Faction,
    HealthTrait,
    requireAuthority,
    spawn,
    TargetableTrait,
} from "@spawnite/engine/core";
import {
    addPlayer,
    it,
    runAuthoritativeSystemForTest,
    type CreateTestWorld,
} from "@spawnite/engine/testing";
import { gameValley } from "../../src/lantern/valley";
import {
    createSiegeShadeTrait,
    SiegeRosterTrait,
    SiegeStage,
    SiegeTrait,
    tendCreatures,
} from "../../src/night/siege";
import {
    measureStrikeReach,
    ShadeKind,
    ShadeTrait,
} from "../../src/night/shades";
import { PineEventTrait } from "../../src/pine/eventTrait";

const cover = definePrefab("brandTargetCover", {
    collider: { shape: box({ size: [1, 3, 1] }) },
});

function makeFight(createTestWorld: CreateTestWorld) {
    const made = createTestWorld({ room: { tickRate: 20 } });
    const world = made.world;
    const writer = requireAuthority(world);
    const { x, z } = gameValley.pine;
    const post = spawn(writer, { position: [x, 0, z] });
    const siege = spawn(writer, {
        traits: [
            SiegeTrait({ lantern: post, stage: SiegeStage.Wave }),
            SiegeRosterTrait,
            PineEventTrait,
        ],
    });
    const creature = spawn(writer, {
        position: [x, 0, z],
        traits: [
            HealthTrait({ current: 30, maximum: 30 }),
            TargetableTrait({ faction: Faction.Hostile }),
            ShadeTrait({ kind: ShadeKind.Caster, lantern: post }),
            ChaseTrait({ target: siege }),
            createSiegeShadeTrait(siege, 0),
        ],
    });
    const join = (name: string, dx: number, dz: number) => {
        const character = spawn(writer, {
            position: [x + dx, 0, z + dz],
            traits: [
                HealthTrait({ current: 100, maximum: 100 }),
                CharacterTrait,
                TargetableTrait({ faction: Faction.Friendly }),
            ],
        });
        addPlayer(world, { name, account: name, controlled: character });
        return character;
    };
    const step = () =>
        runAuthoritativeSystemForTest(made, (step) => {
            tendCreatures(
                step,
                [{ entity: post, x, y: 0, z, radius: 20, level: 1 }],
                [],
            );
        });
    return {
        creature,
        join,
        step,
        writer,
        world,
        stepWorld: made.step,
        x,
        z,
    };
}

it.for([
    {
        name: "checks the nearest first",
        places: [9, 3, 6],
        blocked: -1,
        wanted: 1,
        checks: [1],
    },
    {
        name: "skips an occluded nearest defender",
        places: [9, 3, 6],
        blocked: 1,
        wanted: 2,
        checks: [1, 2],
    },
    {
        name: "keeps room order on a tie",
        places: [9, -3, 3],
        blocked: -1,
        wanted: 1,
        checks: [1],
    },
    {
        name: "does not check an out-of-range defender",
        places: [measureStrikeReach(ShadeKind.Caster) + 1, 3],
        blocked: -1,
        wanted: 1,
        checks: [1],
    },
])(
    "a Pine brand $name",
    ({ places, blocked, wanted, checks }, { createTestWorld }) => {
        const { creature, join, step, writer, world, stepWorld, x, z } =
            makeFight(createTestWorld);
        const defenders = places.map((distance, index) =>
            join(
                `defender-${index}`,
                index === blocked ? 0 : distance,
                index === blocked ? distance : 0,
            ),
        );
        if (blocked >= 0) {
            spawn(writer, cover, { position: [x, 0, z + 1.5] });
            stepWorld();
            expect(
                abilities.hasLineOfSight(world, creature, defenders[blocked]),
            ).toBe(false);
        }
        const check = vi.spyOn(abilities, "checkTarget");
        onTestFinished(() => check.mockRestore());
        step();
        expect(creature.get(ChaseTrait)?.target).toBe(defenders[wanted]);
        expect(check.mock.calls.map(([, , target]) => target)).toEqual(
            checks.map((index) => defenders[index]),
        );
    },
);
