import { requireHeightfieldSurface } from "@spawnite/engine";
// @vitest-environment node
import { expect } from "vitest";
import { Vector3 } from "three";
import {
    castRay,
    ControlledTrait,
    findCharacter,
    defaultAloneTickRate,
    GroundTrait,
    holdInput,
    quaternionToYaw,
    requireAuthority,
    stepSeconds,
    teleport,
    TransformTrait,
    type PlayerEntity,
} from "@spawnite/engine/core";
import {
    addPlayer,
    settleHeadlessScene,
    setWorldRole,
    test,
    WorldRole,
} from "@spawnite/engine/testing";
import { characters } from "@spawnite/engine/characters";
import { ForestEdge } from "../../src/scenes/ForestEdge";
import { game } from "../../src/game";
import { forestEdge } from "../../src/maps/forestEdgeBiome";

const it = test.extend("plugins", () => game.plugins);

//  What the woodsman walks at, by the map's x and z, and where he starts:
//  the corner rock and the fallen log are the map's props, the hero pine
//  stands where the dressing places it, and the stand's nearest spruce to
//  the spot is found by the biome's rules on the scene's ground, so a new
//  seed or spacing moves the target with the tree.
const targets = [
    { name: "the corner rock", at: [-2.14, -0.6], from: [2, -0.6] },
    { name: "the hero pine", at: forestEdge.fromView(-5, 6), from: [2, 1] },
    { name: "the fallen log", at: [3.09, 2.07], from: [6.55, 4.07] },
    { name: "the stand's nearest spruce", at: "nearest", from: "nearest" },
] as const;

/** Metres short of the spruce's middle the woodsman starts, toward the
 *  spot. */
const approach = 4;

it.for(targets)(
    "walks the woodsman into $name and never through it",
    { timeout: 120_000 },
    async ({ at, from }, { scene }) => {
        const forest = await scene(ForestEdge);
        const { world } = forest;
        const surface = world
            .queryFirst(GroundTrait)
            ?.get(GroundTrait)?.surface;
        if (!surface) throw new Error("no ground");
        const { size } = requireHeightfieldSurface(surface);
        let [x, z] = at === "nearest" ? [0, 0] : at;
        let [fromX, fromZ] = from === "nearest" ? [0, 0] : from;
        if (at === "nearest") {
            const half = size / 2;
            const [tree] = forestEdge
                .listStand(
                    {
                        readHeight: (pointX, pointZ) =>
                            surface.readHeightAt({ x: pointX, z: pointZ }),
                        readSlope: (pointX, pointZ) =>
                            surface.readSlopeAt({ x: pointX, z: pointZ }),
                        half,
                    },
                    60,
                    () => true,
                )
                .sort((a, b) => Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z));
            if (!tree) throw new Error("no spruce within 60 m of the spot");
            const out = Math.hypot(tree.x, tree.z);
            [x, z] = [tree.x, tree.z];
            [fromX, fromZ] = [
                x - (tree.x / out) * approach,
                z - (tree.z / out) * approach,
            ];
        }
        const woodsman = world.queryFirst(ControlledTrait);
        if (!woodsman) throw new Error("no woodsman");
        teleport(requireAuthority(world), woodsman, {
            position: new Vector3(fromX, 12, fromZ),
            keepVelocity: false,
        });
        stepSeconds(forest, 1);

        //  It stands solid: a ray down at its middle meets it above the
        //  ground.
        const top = castRay(world, {
            from: { x, y: 200, z },
            direction: { x: 0, y: -1, z: 0 },
        });
        expect(top?.point.y).toBeGreaterThan(
            surface.readHeightAt({ x, z }) + 0.3,
        );

        //  Straight at its middle: the move's x is the map's x, and its y
        //  the map's negative z.
        const across = x - fromX;
        const along = z - fromZ;
        const length = Math.hypot(across, along);
        holdInput(forest, characters.inputs.move, {
            x: across / length,
            y: -along / length,
        });
        let nearest = Infinity;
        //  Each step, the woodsman's feet stand on what is under them, the
        //  ground, the rock or the log, never inside it: a ray down at his
        //  x and z meets nothing above his feet.
        for (let step = 0; step < 3 * defaultAloneTickRate; step++) {
            stepSeconds(forest, 1 / defaultAloneTickRate);
            const feet = woodsman.get(TransformTrait)?.position;
            if (!feet) throw new Error("no woodsman");
            nearest = Math.min(nearest, Math.hypot(feet.x - x, feet.z - z));
            const under = castRay(world, {
                from: { x: feet.x, y: feet.y + 60, z: feet.z },
                direction: { x: 0, y: -1, z: 0 },
                ignore: [woodsman],
            });
            expect(under?.point.y ?? -Infinity).toBeLessThan(feet.y + 0.1);
        }
        //  He reached it: within a metre and a half of its middle.
        expect(nearest).toBeLessThan(1.5);
    },
);

it("stands a room of 100 players who join at the spot apart and facing the vista from their first tick", async ({
    scene,
    createTestWorld,
}) => {
    const { world } = createTestWorld({ plugins: game.plugins });
    setWorldRole(world, WorldRole.Room);
    const forest = await scene(ForestEdge, world);
    stepSeconds(forest, 0.1);
    const players: PlayerEntity[] = [];
    await settleHeadlessScene(forest, () => {
        for (let index = 0; index < 100; index++)
            players.push(addPlayer(world, { name: `Bot ${index}` }));
    });
    stepSeconds(forest, 1 / 30);

    //  Each on a free place round the spot, none sharing a held place, and
    //  each facing the spawn's 200 degrees, which three's yaw reads as -160.
    const feet = players.map((player) => {
        const at = findCharacter(world, player)?.get(TransformTrait);
        if (!at) throw new Error("a player has no character");
        expect((quaternionToYaw(at.rotation) * 180) / Math.PI).toBeCloseTo(
            -160,
            0,
        );
        return at.position;
    });
    const closest = Math.min(
        ...feet.flatMap((a, index) =>
            feet.slice(index + 1).map((b) => Math.hypot(a.x - b.x, a.z - b.z)),
        ),
    );
    expect(closest).toBeGreaterThan(0.7);
}, 120_000);
