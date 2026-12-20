import { useEffect, useMemo } from "react";
import { Color, type BufferGeometry } from "three";
import { readUnixSeconds, useWorldRead, Views } from "@spawnite/engine";
import {
    calculateFairWindow,
    FairMark,
    findFairTheme,
    findFairThemeById,
    readFestival,
    type FairTheme,
} from "../dock/festival";
import { palettes } from "../brand/palettes";
import {
    addBox,
    addLathe,
    addPost,
    addQuad,
    addTriangle,
    finishGeometry,
    type Builder,
    type Point,
    woodworkMaterial,
} from "./woodwork";
import { paintLettering } from "./lettering";
import { TapSquash } from "./tapSquash";
import { TapKind } from "../controls/tap";

//  The fruit festival's stall beside the main path's west edge, facing
//  +z, the beach and the core camera: a trestle table under a striped awning
//  in the fair's colours, a crate on the table for each mark filling with
//  the fair's juice, each topped with its award once it lands, and the
//  island's plaques on the table's front. Between fairs the awning is rolled
//  up in plain canvas, the crates stand empty and a slate waits on the
//  table. From the core camera it reads by the awning, the crates and the
//  plaques, so nothing on it is smaller than a worker.

const tableWood = new Color("#a8774a");
const boardWood = new Color("#8a5a34");
const crateWood = new Color("#c49058");
const canvas = new Color("#eadfc4");
const slate = new Color("#3b3f44");
const brass = new Color("#d9a53a");
const cork = new Color("#c49a62");

const halfWidth = 1.5;
const tableHeight = 0.82;
const tableFront = 0.62;
/** The slate's face, just proud of its board. */
const slateFront = tableFront - 0.085;
const backZ = -0.48;
const crateX = [-0.95, 0, 0.95];
const crateTop = tableHeight + 0.32;
/** Bottles a crate holds when full, two rows of three. */
const crateBottles = 6;

/** What the stall shows, as one key, so a page builds it again only when
 *  a crate gains a bottle, a mark lands or the fair changes. */
interface StallState {
    theme: FairTheme;
    isOpen: boolean;
    /** Bottles in each mark's crate, 0 to 6. */
    fills: number[];
    landed: FairMark[];
    plaques: number;
}

function readStallKey(world: Parameters<typeof readFestival>[0]) {
    const record = readFestival(world);
    const fair = record?.fair ?? null;
    const plaques = Math.min(6, record?.plaques.length ?? 0);
    if (!fair) {
        const next = calculateFairWindow(readUnixSeconds(world)).number;
        return `${findFairTheme(next).id}|closed|0,0,0||${plaques}`;
    }
    const fills = fair.targets.map((target, index) => {
        const from = index === 0 ? 0 : fair.targets[index - 1];
        const share = (fair.bottles - from) / (target - from);
        return Math.max(
            0,
            Math.min(crateBottles, Math.floor(share * crateBottles)),
        );
    });
    return `${fair.theme}|open|${fills.join(",")}|${fair.landed.join(",")}|${plaques}`;
}

function parseStallKey(key: string): StallState {
    const [theme, open, fills, landed, plaques] = key.split("|");
    return {
        theme: findFairThemeById(theme) ?? findFairTheme(0),
        isOpen: open === "open",
        fills: fills.split(",").map(Number),
        landed: Object.values(FairMark).filter((mark) =>
            landed.split(",").includes(mark),
        ),
        plaques: Number(plaques),
    };
}

/** A small bottle standing at `foot`, in `juice` with a cork. */
function addBottle(builder: Builder, foot: Point, juice: Color) {
    addLathe(builder, {
        outline: [
            [0.075, 0],
            [0.075, 0.2],
            [0.035, 0.27],
            [0.035, 0.33],
            [0, 0.33],
        ],
        segments: 6,
        at: foot,
        colourAt: (height) => (height > 0.28 ? cork : juice),
    });
}

/** A pennant on a stick at `foot`: a triangle of `cloth` with an `emblem`
 *  square on it. */
function addPennant(
    builder: Builder,
    foot: Point,
    cloth: Color,
    emblem: Color,
) {
    const [x, y, z] = foot;
    addPost(builder, { foot, height: 0.75, radius: 0.025 });
    addTriangle(builder, {
        corners: [
            [x, y + 0.72, z],
            [x, y + 0.38, z],
            [x + 0.5, y + 0.55, z],
        ],
        colour: cloth,
    });
    addQuad(builder, {
        corners: [
            [x + 0.08, y + 0.49, z + 0.01],
            [x + 0.2, y + 0.49, z + 0.01],
            [x + 0.2, y + 0.61, z + 0.01],
            [x + 0.08, y + 0.61, z + 0.01],
        ],
        colour: emblem,
    });
}

function buildStall({ theme, isOpen, fills, landed, plaques }: StallState) {
    const builder: Builder = { positions: [], colours: [] };
    const palette = palettes[theme.palette];
    const stripe = new Color(palette.pennant ?? palette.rim);
    const paper = new Color(palette.paper);
    const emblem = new Color(palette.emblem ?? palette.paper);
    const juice = new Color(theme.juiceColour);

    //  The trestle table and its legs.
    addBox(builder, {
        foot: [0, tableHeight - 0.07, 0.07],
        size: [halfWidth * 2, 0.07, 1.1],
        turn: 0,
        colour: tableWood,
    });
    for (const x of [-1.3, 1.3])
        for (const z of [-0.35, 0.5])
            addPost(builder, {
                foot: [x, 0, z],
                height: tableHeight - 0.07,
                radius: 0.05,
            });

    //  The back board behind the crates, and the apron on the table's
    //  front, which holds the plaques where the camera above sees them.
    addBox(builder, {
        foot: [0, tableHeight, backZ],
        size: [halfWidth * 2, 1.25, 0.08],
        turn: 0,
        colour: boardWood,
    });
    addBox(builder, {
        foot: [0, 0.3, tableFront - 0.03],
        size: [halfWidth * 2 - 0.2, tableHeight - 0.38, 0.05],
        turn: 0,
        colour: boardWood,
    });
    for (let index = 0; index < plaques; index++)
        addBox(builder, {
            foot: [(index - 2.5) * 0.44, 0.36, tableFront + 0.01],
            size: [0.36, 0.3, 0.03],
            turn: 0,
            colour: brass,
        });

    //  The awning's posts, the front ones lower so it sheds rain.
    const frontTop = 2.25;
    const backTop = 2.6;
    for (const x of [-halfWidth - 0.05, halfWidth + 0.05]) {
        addPost(builder, {
            foot: [x, 0, tableFront + 0.2],
            height: frontTop,
            radius: 0.06,
        });
        addPost(builder, {
            foot: [x, 0, backZ - 0.08],
            height: backTop,
            radius: 0.06,
        });
    }

    if (isOpen) {
        //  The awning in stripes of the fair's two colours, from the back
        //  posts' tops to the front's, with a scalloped valance.
        const stripes = 8;
        const width = ((halfWidth + 0.15) * 2) / stripes;
        for (let index = 0; index < stripes; index++) {
            const left = -halfWidth - 0.15 + index * width;
            const right = left + width;
            const colour = index % 2 === 0 ? stripe : paper;
            addQuad(builder, {
                corners: [
                    [left, frontTop + 0.05, tableFront + 0.35],
                    [right, frontTop + 0.05, tableFront + 0.35],
                    [right, backTop + 0.05, backZ - 0.15],
                    [left, backTop + 0.05, backZ - 0.15],
                ],
                colour,
            });
            addTriangle(builder, {
                corners: [
                    [left, frontTop + 0.05, tableFront + 0.35],
                    [right - width / 2, frontTop - 0.22, tableFront + 0.36],
                    [right, frontTop + 0.05, tableFront + 0.35],
                ],
                colour,
            });
        }
    } else {
        //  The awning rolled up under the back posts' tops.
        addBox(builder, {
            foot: [0, backTop - 0.25, backZ - 0.08],
            size: [halfWidth * 2 + 0.2, 0.24, 0.24],
            turn: 0,
            colour: canvas,
        });
        addBox(builder, {
            foot: [0, tableHeight, slateFront - 0.035],
            size: [0.8, 0.5, 0.06],
            turn: 0,
            colour: slate,
        });
    }

    //  A crate for each mark, filling with the fair's juice.
    crateX.forEach((x, index) => {
        addBox(builder, {
            foot: [x, tableHeight, 0.15],
            size: [0.7, 0.3, 0.5],
            turn: 0,
            colour: crateWood,
        });
        for (let bottle = 0; bottle < fills[index]; bottle++)
            addBottle(
                builder,
                [
                    x + ((bottle % 3) - 1) * 0.2,
                    tableHeight + 0.12,
                    0.05 + Math.floor(bottle / 3) * 0.2,
                ],
                juice,
            );
    });

    //  Each award on its crate once its mark lands.
    if (landed.includes(FairMark.Label)) {
        const [x, front] = [crateX[0], 0.41];
        addQuad(builder, {
            corners: [
                [x - 0.28, tableHeight + 0.04, front],
                [x + 0.28, tableHeight + 0.04, front],
                [x + 0.28, tableHeight + 0.28, front],
                [x - 0.28, tableHeight + 0.28, front],
            ],
            colour: new Color(palette.rim),
        });
        addQuad(builder, {
            corners: [
                [x - 0.22, tableHeight + 0.08, front + 0.01],
                [x + 0.22, tableHeight + 0.08, front + 0.01],
                [x + 0.22, tableHeight + 0.24, front + 0.01],
                [x - 0.22, tableHeight + 0.24, front + 0.01],
            ],
            colour: paper,
        });
    }
    if (landed.includes(FairMark.Pennant))
        addPennant(builder, [crateX[1] - 0.25, crateTop, 0.3], stripe, emblem);
    if (landed.includes(FairMark.Plaque))
        addBox(builder, {
            foot: [crateX[2], crateTop, 0.2],
            size: [0.5, 0.34, 0.05],
            turn: 0,
            colour: brass,
        });
    return finishGeometry(builder);
}

const stalls = new Map<string, BufferGeometry>();

export function FairStall() {
    const key = useWorldRead(readStallKey);
    const geometry = useMemo(() => {
        const cached = stalls.get(key);
        if (cached) return cached;
        const built = buildStall(parseStallKey(key));
        stalls.set(key, built);
        return built;
    }, [key]);
    //  Between fairs, the slate names the next one in chalk.
    const { theme, isOpen } = parseStallKey(key);
    const chalk = useMemo(
        () => (isOpen ? null : paintLettering(theme.name, "#f4efe2")),
        [isOpen, theme.name],
    );
    useEffect(
        () => () => {
            chalk?.map?.dispose();
            chalk?.dispose();
        },
        [chalk],
    );
    return (
        <Views>
            <TapSquash kind={TapKind.Fair} index={0} foot={[0, 0, 0]}>
                <mesh
                    name="fair-stall"
                    geometry={geometry}
                    material={woodworkMaterial}
                    castShadow
                    receiveShadow
                />
                {chalk && (
                    <mesh
                        position={[0, tableHeight + 0.25, slateFront]}
                        material={chalk}
                    >
                        <planeGeometry args={[0.76, 0.24]} />
                    </mesh>
                )}
            </TapSquash>
        </Views>
    );
}
