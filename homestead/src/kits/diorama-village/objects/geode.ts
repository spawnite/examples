import {
    createSeededRandom,
    cylinder,
    type ColliderOptions,
    type PixelTexture,
} from "@spawnite/engine";
import { createMeshBuilder } from "../meshes";
import { amethystCrystal } from "../painters/cave";
import { boulderStone } from "../painters/nature";
import { drawBetween } from "../palette";
import { addCrystal } from "./caveShapes";
import {
    addStone,
    measureRock,
    measureStoneTop,
    shapeStone,
    type RockShapeOptions,
    type Stone,
    type StoneColumn,
} from "./rock";
import { addStoneColumns, stoneFoot } from "./stoneColumns";

//  Stardew Valley's geode node is a round stone apart from its veined ore
//  nodes, and a cut geode is a plain shell round a purple heart. So the
//  whole one is the kit's stone with its near side broken open over its
//  crystals, and its last swing splits it along the break.

/** The geode's crystals' glow at every hour, with no lamp of its own. */
export const geodeGlow = { color: "#9a48ff", night: 0.45, day: 0.45 };

const geodeProportions = {
    /** The break in its near side, as shares of its half-width: its
     *  middle toward the camera, and its reach across and deep. */
    hole: { middle: 0.3, across: 0.68, deep: 0.5 },
    /** Columns' sides the crystal lies under the shell. */
    sink: 4,
    /** The crystals growing from the break, and their lengths as shares
     *  of the stone's half-width. */
    crystals: 9,
    length: [0.55, 0.85] as const,
    /** A crystal's radius, a share of its length. */
    girth: 0.25,
};

/** A geode's shell: one round stone, with none of a rock's side stone or
 *  pebbles. */
function measureShell({ fields, seed }: RockShapeOptions): Stone {
    const half = fields.size / 2;
    return {
        ...measureRock(fields, seed).main,
        halfExtents: [half, half * 0.95, half],
    };
}

/** What a geode stands in the way with, whole and split: one cylinder to
 *  its shell's roughened rim, as a rock's main stone has. */
export function measureGeodeCollider(options: RockShapeOptions) {
    const height = measureStoneTop(measureShell(options));
    return {
        shape: cylinder({
            radius: 0.95 * 1.15 * (options.fields.size / 2),
            height,
        }),
        offset: [0, height / 2, 0],
    } satisfies ColliderOptions;
}

/** A geode's looks by texture: `whole`, its shell broken open over its
 *  crystals, and `open`, its back half standing with its heart bare and a
 *  piece of its front lying before it. */
export function shapeGeode({ fields, seed }: RockShapeOptions) {
    const half = fields.size / 2;
    const shell = measureShell({ fields, seed });
    const { grain, columns } = shapeStone(shell);
    const { hole, sink, crystals, length, girth } = geodeProportions;

    const isBroken = ({ x, z }: StoneColumn) => {
        const across = (x + grain / 2) / (half * hole.across);
        const deep = (z + grain / 2 - half * hole.middle) / (half * hole.deep);
        return across * across + deep * deep < 1;
    };
    const paintAll = (texture: PixelTexture) => ({
        foot: stoneFoot,
        readTopTexture: () => texture,
        sideTexture: texture,
    });
    const whole = createMeshBuilder();
    addStoneColumns(whole, {
        grain,
        columns: columns.filter((column) => !isBroken(column)),
        ...paintAll(boulderStone),
    });
    const depth = sink * grain;
    const heart = columns.filter(isBroken);
    addStoneColumns(whole, {
        grain,
        columns: heart.map((column) => ({
            ...column,
            top: Math.max(grain, column.top - depth),
        })),
        ...paintAll(amethystCrystal),
    });
    //  Its columns run west to east, so the crystals spread across it.
    const random = createSeededRandom(seed + 5);
    for (let index = 0; index < crystals; index += 1) {
        const at = heart[Math.floor(((index + 0.5) / crystals) * heart.length)];
        const long = half * drawBetween(random, ...length);
        addCrystal(whole, {
            foot: [
                at.x + grain / 2,
                Math.max(0, at.top - depth - grain),
                at.z + grain / 2,
            ],
            length: long,
            radius: long * girth,
            lean: [(at.x / half) * 0.7, 0.4],
        });
    }

    const open = createMeshBuilder();
    const cut = -grain;
    addStoneColumns(open, {
        grain,
        columns: columns.filter(({ z }) => z < cut),
        ...paintAll(boulderStone),
    });
    const face = columns.filter(
        ({ z, top }) => Math.abs(z - cut) < grain / 2 && top > 3 * grain,
    );
    for (const { x, top } of face)
        open.addBox(
            amethystCrystal,
            [x, grain, cut - grain],
            [x + grain, top - 2 * grain, cut + grain / 2],
            ["back", "bottom", "left", "right"],
        );
    addStone(
        open,
        {
            center: [half * 0.25, 0, half * 0.78],
            halfExtents: [half * 0.52, half * 0.26, half * 0.3],
            yawRadians: 0.3,
            seed,
        },
        { flat: true, topTexture: amethystCrystal },
    );
    return { whole: whole.build(), open: open.build() };
}

/** A crystal chip a swing throws off a geode. */
export function shapeGeodeChip() {
    const builder = createMeshBuilder();
    addCrystal(builder, {
        foot: [0, -0.1, 0],
        length: 0.24,
        radius: 0.06,
        lean: [0, 0],
    });
    return builder.build();
}
