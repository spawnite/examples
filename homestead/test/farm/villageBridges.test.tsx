// @vitest-environment node
import { holdInput, stepSeconds, type Position } from "@spawnite/engine";
import { ProductOwnership } from "@spawnite/engine/core";
import { characters } from "@spawnite/engine/characters";
import { setOwnedProductsForTest } from "@spawnite/engine/testing";
import { expect } from "vitest";
import {
    horseArrivalSeconds,
    horses,
    isMounted,
} from "../../src/farm/horse.plugin";
import { readGroundPoint } from "../../src/farm/BridgeMouths";
import { bridgeProportions } from "../../src/kits/diorama-village";
import village from "../../src/maps/village.json";
import {
    it,
    openVillage,
    readPosition,
    standAt,
    type Farmyard,
} from "./farmyard";

//  The village's two 1.6 m bridges: a walk at either a little off its
//  middle slides onto the deck from both shores, and the rails and banks
//  still keep the player off the deck's sides and out of the brook.

/** The block village.json lays under the ground point (x, z). */
function readBlock(x: number, z: number) {
    const rows = village.cells;
    const row = rows[Math.floor(z + rows.length / 2)];
    const cell = row?.[Math.floor(x + (row?.length ?? 0) / 2)];
    const legend: Record<string, string> = village.legend;
    return cell === undefined ? undefined : legend[cell];
}

/** Each narrow bridge's line, as the map draws it: its start, its unit
 *  along and across, its length and its half width. */
const bridges = (["middle-bridge", "lower-bridge"] as const).map((name) => {
    const {
        position,
        end,
        fields: { width },
    } = village.props[name];
    const [x0, z0] = readGroundPoint(position);
    const [x1, z1] = readGroundPoint(end);
    const length = Math.hypot(x1 - x0, z1 - z0);
    const along = [(x1 - x0) / length, (z1 - z0) / length] as const;
    return {
        name,
        start: [x0, z0] as const,
        along,
        across: [-along[1], along[0]] as const,
        length,
        half: width / 2,
    };
});
type Bridge = (typeof bridges)[number];

/** `at` in `bridge`'s frame: metres along it from its start, and off its
 *  middle. */
const readFrame = (bridge: Bridge, { x, z }: { x: number; z: number }) => {
    const dx = x - bridge.start[0];
    const dz = z - bridge.start[1];
    return {
        along: dx * bridge.along[0] + dz * bridge.along[1],
        off: dx * bridge.across[0] + dz * bridge.across[1],
    };
};

/** The ground point `along` metres from `bridge`'s start and `off` its
 *  middle. */
const placeOn = (bridge: Bridge, along: number, off: number): Position => [
    bridge.start[0] + along * bridge.along[0] + off * bridge.across[0],
    1.5,
    bridge.start[1] + along * bridge.along[1] + off * bridge.across[1],
];

/** The stick that walks the world direction (x, z): up the screen is
 *  north, toward -z. */
const stickFor = (x: number, z: number) => ({ x, y: -z });

/** Fails the walk where `at` stands in the brook off `bridge`'s deck. */
function expectDry(
    bridge: Bridge,
    at: { x: number; z: number },
    label: string,
) {
    const { along, off } = readFrame(bridge, at);
    const isOnDeck =
        along >= 0 && along <= bridge.length && Math.abs(off) <= bridge.half;
    if (readBlock(at.x, at.z) === "riverbed")
        expect(isOnDeck, `${label}: in the brook at ${at.x}, ${at.z}`).toBe(
            true,
        );
}

/** Metres from `at` to the nearest of `bridge`'s four drawn end posts,
 *  each square, 0.02 m past either edge of the deck, as the kit draws
 *  them. */
const measurePostGap = (bridge: Bridge, at: { x: number; z: number }) => {
    const { along, off } = readFrame(bridge, at);
    const across = bridge.half + 0.02;
    const half = bridgeProportions.endPost.size / 2;
    return Math.min(
        ...[0, bridge.length].flatMap((postAlong) =>
            [-across, across].map((side) =>
                Math.hypot(
                    Math.max(Math.abs(off - side) - half, 0),
                    Math.max(Math.abs(along - postAlong) - half, 0),
                ),
            ),
        ),
    );
};

/** Walks `yard` across `bridge` from `off` its middle, from the start's
 *  shore (`way` 1) or the end's (-1), and returns where it stopped short,
 *  or null once it stands a metre past the far end. A start that stands
 *  on the bank is not walked, and its label joins `noGround`. No tick draws the
 *  player's 0.31 m girth through a drawn post. */
async function walkAcross(
    yard: Pick<Farmyard, "farm" | "character">,
    bridge: Bridge,
    off: number,
    way: 1 | -1,
    noGround: string[] = [],
) {
    const label = `${bridge.name} ${off} ${way > 0 ? "+" : "-"}`;
    const from = placeOn(
        bridge,
        way > 0 ? -1.2 : bridge.length + 1.2,
        off * way,
    );
    //  A start whose middle stands on the bank is no place a player can
    //  stand: there the bank's face is the nearest walk.
    if (readBlock(from[0], from[2]) === "bank") {
        noGround.push(label);
        return null;
    }
    await standAt(yard, from);
    const settled = readFrame(bridge, readPosition(yard.character)).off;
    const isPast = () => {
        const { along } = readFrame(bridge, readPosition(yard.character));
        return way > 0 ? along > bridge.length + 1 : along < -1;
    };
    holdInput(
        yard.farm,
        characters.inputs.move,
        stickFor(way * bridge.along[0], way * bridge.along[1]),
    );
    for (let tick = 0; tick < 8 * 30 && !isPast(); tick += 1) {
        stepSeconds(yard.farm, 1 / 30);
        const at = readPosition(yard.character);
        expectDry(bridge, at, label);
        expect(
            measurePostGap(bridge, at),
            `${label}: through a post`,
        ).toBeGreaterThan(0.2);
    }
    holdInput(yard.farm, characters.inputs.move, { x: 0, y: 0 });
    stepSeconds(yard.farm, 0.1);
    if (isPast()) return null;
    const { along, off: at } = readFrame(bridge, readPosition(yard.character));
    return `${label} (settled ${settled.toFixed(2)}): ${along.toFixed(2)}, ${at.toFixed(2)}`;
}

const offsets = [-1, -0.8, -0.6, -0.3, 0, 0.3, 0.6, 0.8, 1];

it("takes a player who walks at either narrow bridge up to a metre off its middle onto the deck, from both shores", async ({
    scene,
}) => {
    const yard = await openVillage(scene);
    const stops: string[] = [];
    const noGround: string[] = [];
    for (const bridge of bridges)
        for (const off of offsets)
            for (const way of [1, -1] as const) {
                const stop = await walkAcross(yard, bridge, off, way, noGround);
                if (stop) stops.push(stop);
            }
    expect(stops).toEqual([]);
    //  Only the bank along middle-bridge's south rail, west of the brook,
    //  stands where a start would.
    expect(noGround).toEqual(["middle-bridge 1 +"]);
}, 300_000);

/** Holds `move` for two seconds from `from`, failing the walk on any
 *  tick it stands in the brook off `bridge`'s deck. */
async function walkOff(
    yard: Pick<Farmyard, "farm" | "character">,
    bridge: Bridge,
    from: Position,
    move: { x: number; z: number },
) {
    await standAt(yard, from);
    holdInput(yard.farm, characters.inputs.move, stickFor(move.x, move.z));
    for (let tick = 0; tick < 2 * 30; tick += 1) {
        stepSeconds(yard.farm, 1 / 30);
        expectDry(
            bridge,
            readPosition(yard.character),
            `${bridge.name} ${JSON.stringify(move)}`,
        );
    }
    holdInput(yard.farm, characters.inputs.move, { x: 0, y: 0 });
    stepSeconds(yard.farm, 0.1);
}

/** The walks off each bridge's deck, square and diagonal, from beside
 *  each end, where the wedges stand. */
const sideWalks = (bridge: Bridge) =>
    [0.5, bridge.length - 0.5].flatMap((along) =>
        [-1, 1].flatMap((side) =>
            [0, -1, 1].map((slant) => ({
                from: placeOn(bridge, along, 0),
                move: {
                    x: side * bridge.across[0] + slant * bridge.along[0],
                    z: side * bridge.across[1] + slant * bridge.along[1],
                },
            })),
        ),
    );

it("keeps the player and the horse off both narrow bridges' sides, and the horse crosses each both ways", async ({
    scene,
}) => {
    const yard = await openVillage(scene);
    for (const bridge of bridges)
        for (const { from, move } of sideWalks(bridge))
            await walkOff(yard, bridge, from, move);

    setOwnedProductsForTest(yard.farm.world, yard.player, {
        horse: ProductOwnership.Bought,
    });
    holdInput(yard.farm, horses.inputs.ride, true);
    stepSeconds(yard.farm, 0.05);
    holdInput(yard.farm, horses.inputs.ride, false);
    stepSeconds(yard.farm, horseArrivalSeconds + 0.05);
    expect(isMounted(yard.character)).toBe(true);
    const stops: string[] = [];
    for (const bridge of bridges) {
        for (const way of [1, -1] as const) {
            const stop = await walkAcross(yard, bridge, 0, way);
            if (stop) stops.push(stop);
        }
        for (const { from, move } of sideWalks(bridge))
            await walkOff(yard, bridge, from, move);
    }
    expect(isMounted(yard.character)).toBe(true);
    expect(stops).toEqual([]);
}, 300_000);
