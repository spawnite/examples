// @vitest-environment node
import { expect, it } from "vitest";
import {
    createGameWorld,
    defineGame,
    definePlugin,
    defineSystem,
    defineTrait,
    Phase,
    removeTrait,
    stepWorld,
    type Entity,
} from "@spawnite/engine/core";

//  The test setup lends every world's system reads, as `spawnite play`'s
//  room does, so a rule that reads a record after removing its trait
//  throws in a test rather than finishing on the old value.

const PocketTrait = defineTrait("lentReadsPocket", { count: 0 });

it("throws on a rule's read of a record after its trait went, in a world the test made", () => {
    let carrier: Entity | undefined;
    const world = createGameWorld(
        defineGame({
            name: "lent-reads",
            start: "lent-reads",
            plugins: [
                definePlugin(() => ({
                    name: "lent-reads",
                    systems: [
                        defineSystem({
                            name: "bank",
                            phase: Phase.Rules,
                            run: (step) => {
                                const pocket = carrier?.get(PocketTrait);
                                if (!carrier || !pocket) return;
                                removeTrait(step, carrier, PocketTrait);
                                void pocket.count;
                            },
                        }),
                    ],
                }))(),
            ],
        }),
    );
    try {
        carrier = world.spawn(PocketTrait({ count: 3 }));
        expect(() => stepWorld(world)).toThrow(
            /a borrowed record ends with its entity's trait/,
        );
    } finally {
        world.destroy();
    }
});
