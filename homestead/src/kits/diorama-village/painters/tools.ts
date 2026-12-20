import { palette } from "../palette";
import { definePlantCard } from "./nature";

//  The tools a character swings, as 16 by 16 cards at the kit's 16
//  texels a metre, from its ramps, and the outline the game's pickup
//  cards share.

type SetTexel = (x: number, y: number, tone: number) => void;

/** What `outlineTexels` takes: the card's texels by index and tone, the
 *  outline's tone, and the card's texels across. */
interface OutlineOptions {
    texels: ReadonlyMap<number, number>;
    edge: number;
    width: number;
}

function outlineTexels(set: SetTexel, { texels, edge, width }: OutlineOptions) {
    for (const index of texels.keys())
        for (const [dx, dy] of [
            [1, 0],
            [-1, 0],
            [0, 1],
            [0, -1],
        ] as const) {
            const x = (index % width) + dx;
            const y = Math.floor(index / width) + dy;
            if (
                x >= 0 &&
                x < width &&
                y >= 0 &&
                y < width &&
                !texels.has(y * width + x)
            )
                set(x, y, edge);
        }
    for (const [index, tone] of texels)
        set(index % width, Math.floor(index / width), tone);
}

/** Sets each of `texels`, by index and tone, inside a ring of `edge` on
 *  every empty texel beside one, so a card reads against the ground from
 *  the default zoom. */
export function drawOutlined(
    set: SetTexel,
    texels: ReadonlyMap<number, number>,
    edge: number,
) {
    outlineTexels(set, { texels, edge, width: 16 });
}

/** `drawOutlined` on a fine card's 32 by 32 texels, indexed `y * 32 + x`. */
export function drawFineOutlined(
    set: SetTexel,
    texels: ReadonlyMap<number, number>,
    edge: number,
) {
    outlineTexels(set, { texels, edge, width: 32 });
}

/** Sets the texels of a handle from (x, y) up and right at 45°, `length`
 *  long, two texels thick, its lit side on top. */
function putHandle(
    texels: Map<number, number>,
    [x, y]: readonly [number, number],
    length: number,
) {
    for (let step = 0; step < length; step += 1) {
        texels.set((y - step) * 16 + x + step, 2);
        texels.set((y - step) * 16 + x + step + 1, 3);
    }
}

/** An axe, its handle rising from the bottom left and its blade at the
 *  top right, in a dark outline. */
export const axe = definePlantCard("axe", (set) => {
    const { wood, boulder } = palette.ramps;
    const handle = new Map<number, number>();
    putHandle(handle, [2, 13], 10);
    const texels = new Map<number, number>();
    for (const [index, tone] of handle) texels.set(index, wood[tone]);
    //  The blade's rows, its edge bright to the right.
    const blade = [
        [8, 10],
        [8, 12],
        [9, 13],
        [10, 13],
        [11, 13],
        [12, 13],
    ] as const;
    blade.forEach(([first, last], row) => {
        for (let x = first; x <= last; x += 1)
            texels.set((row + 1) * 16 + x, boulder[x === last ? 4 : 3]);
    });
    drawOutlined(set, texels, wood[0]);
});

//  The hoe in the player's till frames, its colours read off them: an
//  orange handle, a dark iron neck, and a warm grey blade with a white
//  edge. The palette's wood and stone would draw another tool.
const hoeTones: Record<string, number> = {
    a: 0xad5a21,
    b: 0xe2923c,
    n: 0x382f29,
    m: 0x52473c,
    g: 0x726354,
    l: 0x957f62,
    v: 0xcfc9be,
    w: 0xfdfcf8,
};

//  Drawn as it stands chopped into the soil, its handle leaning up and
//  left and its blade turned left at the foot, widening to the edge that
//  bites the soil: an L, where the axe's head straddles its handle. The
//  stand turns the card a quarter clockwise, so each row here is a column
//  of the card.
const hoeRows = [
    "...ab",
    "...ab",
    "....ab",
    "....ab",
    ".....ab",
    ".....ab",
    "......ab",
    "......ab",
    ".......ab",
    ".......nm",
    "....gllm",
    "..glllllg",
    ".vwwwwwwv",
];

/** A hoe as the player's till frames draw it, in a dark outline, laid
 *  on the card so the stand's quarter turn sets it upright. */
export const hoe = definePlantCard("hoe", (set) => {
    const texels = new Map<number, number>();
    //  The rows start two below the card's top, the edge one above its foot.
    hoeRows.forEach((row, rowIndex) => {
        row.split("").forEach((key, column) => {
            const tone = hoeTones[key];
            if (tone) texels.set((15 - column) * 16 + rowIndex + 2, tone);
        });
    });
    drawOutlined(set, texels, 0x050103);
});

/** A pickaxe, its handle rising from the bottom left into the middle of
 *  its head, which crosses it from the top left to the right, in a dark
 *  outline. */
export const pickaxe = definePlantCard("pickaxe", (set) => {
    const { wood, boulder } = palette.ramps;
    const handle = new Map<number, number>();
    putHandle(handle, [2, 13], 8);
    const texels = new Map<number, number>();
    for (const [index, tone] of handle) texels.set(index, wood[tone]);
    //  The head across the handle's top, its points bent down at each end.
    for (let x = 5; x <= 14; x += 1) {
        const y = x - 5 + (x === 5 || x === 14 ? 1 : 0);
        texels.set(y * 16 + x, boulder[4]);
        texels.set(y * 16 + x - 1, boulder[2]);
    }
    drawOutlined(set, texels, wood[0]);
});
