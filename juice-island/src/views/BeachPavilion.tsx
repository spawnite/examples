import { Color, Euler, Matrix4, Vector3, type BufferGeometry } from "three";
import { useEffect, useMemo, useRef, useState } from "react";
import meleePuff from "@spawnite/assets/particles/melee-puff.json";
import { upgrade as buildSound } from "@spawnite/assets/sounds";
import {
    InstancedModel,
    type InstancePlacement,
    Sound,
    useEvent,
    useParticles,
    useWorldRead,
} from "@spawnite/engine";
import { readIslandGround } from "./islandGround";
import {
    PavilionStageBuiltEvent,
    pavilionStages,
    readPavilion,
} from "../juice/pavilion";
import {
    pavilion,
    pavilionCrateSpot,
    pavilionDeckRise as deckRise,
} from "../land/layout";
import { glowingLantern, hangLantern, lanternSway } from "./IslandBuildings";
import { hashPoint } from "./scatter";
import {
    addBox,
    addLathe,
    addPost,
    addQuad,
    addThatch,
    type Builder,
    finishGeometry,
    type Point,
    ropeColour,
    type ThatchSkirt,
    woodworkMaterial,
} from "./woodwork";
import { TapSquash } from "./tapSquash";
import { TapKind } from "../controls/tap";

//  The beach pavilion at each of its stages, built in code into the
//  island's woodwork, one geometry a stage: the wreck on the sand, the
//  site cleared, the deck and its frame raised, the roof thatched, and
//  the juice bar open. Its front faces the beach and the camera, +z.

const [centreX, centreZ] = pavilion.centre;

/** The posts' corners from the centre, the deck's half sizes and the
 *  posts' height over the deck: tall enough that the map camera's 40°
 *  look passes under the roof's front eave to the barkeeper. */
const postAt: [x: number, z: number] = [2.7, 1.7];
const deckHalf: [x: number, z: number] = [3.05, 2.05];
const postHeight = 3.7;
const postRadius = 0.2;

const freshWood = new Color("#8a5a34");
const deckWood = ["#a2744c", "#94673f", "#ab7f55", "#8a5e3a"].map(
    (hex) => new Color(hex),
);
/** The wreck's wood, bleached and grey by the sun and the salt. */
const oldWood = ["#9b8d78", "#8a7b66", "#a69a86"].map((hex) => new Color(hex));
const rafterWood = new Color("#5e5244");
const signColour = new Color("#e9d7a8");
const paintOrange = new Color("#f08a24");
const paintLime = new Color("#8cc63f");
const bunting = ["#f2c14e", "#e4572e", "#8cc63f", "#3fa7d6"].map(
    (hex) => new Color(hex),
);

/** A log or a plank between two points: `sides` faces round its length,
 *  `radius` from its line, which may lean or lie at any angle. */
interface LogOptions {
    from: Point;
    to: Point;
    radius: number;
    colour: Color;
    sides?: number;
}

const along = new Vector3();
const acrossA = new Vector3();
const acrossB = new Vector3();
const up = new Vector3(0, 1, 0);
const side = new Vector3(1, 0, 0);

function addLog(
    builder: Builder,
    { from, to, radius, colour, sides = 6 }: LogOptions,
) {
    along.set(to[0] - from[0], to[1] - from[1], to[2] - from[2]).normalize();
    acrossA.crossVectors(along, Math.abs(along.y) > 0.9 ? side : up);
    acrossA.normalize();
    acrossB.crossVectors(along, acrossA).normalize();
    const ring = (end: Point, index: number): Point => {
        const angle = (index / sides) * Math.PI * 2;
        const a = Math.cos(angle) * radius;
        const b = Math.sin(angle) * radius;
        return [
            end[0] + acrossA.x * a + acrossB.x * b,
            end[1] + acrossA.y * a + acrossB.y * b,
            end[2] + acrossA.z * a + acrossB.z * b,
        ];
    };
    const shade = colour.clone().multiplyScalar(0.85);
    for (let index = 0; index < sides; index++) {
        addQuad(builder, {
            corners: [
                ring(from, index),
                ring(from, index + 1),
                ring(to, index + 1),
                ring(to, index),
            ],
            colour: index % 2 ? colour : shade,
        });
    }
}

/** The pavilion's ground, read once from the island's map. */
interface Site {
    /** The sand's height at the site's centre, where the deck stands. */
    sand: number;
    ground: (x: number, z: number) => number;
}

/** A point at `x`, `z` from the site's centre, `y` over its sand. */
function readPoint({ sand }: Site, x: number, y: number, z: number): Point {
    return [centreX + x, sand + y, centreZ + z];
}

const corners: [x: number, z: number][] = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
];
/** The posts: the four corners and one in the middle of each long side. */
const posts: [x: number, z: number][] = [...corners, [0, -1], [0, 1]];

/** A plank lying flat on the sand or a deck, `length` long, turned. */
interface PlankOptions {
    at: Point;
    length: number;
    turn: number;
    colour: Color;
}

function addPlank(
    builder: Builder,
    { at, length, turn, colour }: PlankOptions,
) {
    addBox(builder, { foot: at, size: [0.3, 0.08, length], turn, colour });
}

/** A signboard on its post, its face toward the beach, painted with an
 *  orange and a lime when it is new. */
interface SignOptions {
    foot: Point;
    lean: number;
    isNew: boolean;
}

function addSign(builder: Builder, { foot, lean, isNew }: SignOptions) {
    const top: Point = [foot[0] + lean, foot[1] + 1.5, foot[2]];
    addLog(builder, {
        from: [foot[0], foot[1] - 0.1, foot[2]],
        to: top,
        radius: 0.07,
        colour: isNew ? freshWood : oldWood[1],
    });
    const board: Point = [top[0], top[1] - 0.55, top[2] + 0.08];
    addBox(builder, {
        foot: board,
        size: [1.3, 0.6, 0.07],
        turn: 0,
        colour: isNew ? signColour : oldWood[2],
    });
    if (!isNew) return;
    const face = board[2] + 0.04;
    [paintOrange, paintLime].forEach((colour, index) =>
        addLathe(builder, {
            outline: [
                [0.17, 0],
                [0.17, 0.02],
                [0, 0.02],
            ],
            segments: 8,
            at: [board[0] + (index ? 0.25 : -0.25), board[1] + 0.3, face],
            colourAt: () => colour,
        }),
    );
}

/** The delivery crate, at the crate's spot. */
const crateAt: [x: number, z: number] = [
    pavilionCrateSpot[0] - centreX,
    pavilionCrateSpot[2] - centreZ,
];

function addCrate(builder: Builder, site: Site) {
    const [x, z] = crateAt;
    const foot = readPoint(
        site,
        x,
        site.ground(centreX + x, centreZ + z) - site.sand,
        z,
    );
    addBox(builder, {
        foot,
        size: [1.0, 0.7, 0.8],
        turn: -0.2,
        colour: freshWood,
    });
    addBox(builder, {
        foot: [foot[0], foot[1] + 0.7, foot[2]],
        size: [1.08, 0.08, 0.88],
        turn: -0.2,
        colour: deckWood[1],
    });
}

//  Stage 0: the wreck, half in the sand.

/** How far the fallen roof tips onto its east eave, in radians. */
const roofTipRadians = 0.4;
const tipped = new Matrix4();
const tilt = new Euler();
const vertex = new Vector3();
const shrink = new Vector3();
/** The fallen roof's size beside the finished one's. */
const roofShrink = 0.85;
/** The grey the fallen straw weathers toward, as linear red, green, blue. */
const weathered = new Color("#8f8676").toArray();

function addWreck(builder: Builder, site: Site) {
    const stub = (x: number, z: number, height: number, colour: Color) =>
        addLog(builder, {
            from: readPoint(site, x, -0.2, z),
            to: readPoint(site, x + 0.05, height, z + 0.04),
            radius: postRadius,
            colour,
            sides: 7,
        });
    stub(-postAt[0], -postAt[1], 3.2, oldWood[0]);
    stub(postAt[0], -postAt[1], 1.5, oldWood[1]);
    stub(postAt[0], postAt[1], 0.7, oldWood[2]);
    stub(-postAt[0], postAt[1], 1.1, oldWood[1]);
    //  The roof, fallen off its posts and tipped onto its east eave, its
    //  cap gone, so its rafters stick up through the hole and the tall
    //  post through its west side. A tipped roof reads as a wreck from the
    //  core camera, where strewn planks read as nothing.
    const fallen: Builder = { positions: [], colours: [] };
    addThatch(fallen, { at: [0, 0, 0], skirts: roofSkirts.slice(1) });
    for (const [x, z] of corners)
        addLog(fallen, {
            from: [x * 3.0, 0.1, z * 1.9],
            to: [x * 0.35, 2.3, z * 0.25],
            radius: 0.11,
            colour: rafterWood,
            sides: 5,
        });
    tipped
        .makeRotationFromEuler(tilt.set(-0.12, 0.15, -roofTipRadians))
        .setPosition(
            ...readPoint(
                site,
                0,
                Math.sin(roofTipRadians) * 3.75 * roofShrink - 0.1,
                -0.2,
            ),
        )
        .scale(shrink.setScalar(roofShrink));
    for (let index = 0; index < fallen.positions.length; index += 3)
        vertex
            .fromArray(fallen.positions, index)
            .applyMatrix4(tipped)
            .toArray(fallen.positions, index);
    builder.positions.push(...fallen.positions);
    //  Its straw greyed by the sun and the salt, as the wreck's wood is.
    builder.colours.push(
        ...fallen.colours.map(
            (channel, index) =>
                channel + (weathered[index % 3] - channel) * 0.5,
        ),
    );
    //  A post fallen in the sand.
    addLog(builder, {
        from: readPoint(site, -0.4, 0.15, 0.9),
        to: readPoint(site, 2.4, 0.15, 0.2),
        radius: postRadius,
        colour: oldWood[2],
        sides: 7,
    });
    //  Planks strewn round it.
    const strewn: [x: number, z: number, length: number, turn: number][] = [
        [1.3, 1.6, 2.2, 1.2],
        [1.8, 1.2, 1.6, 1.5],
        [-2.2, 1.9, 2.0, 0.4],
        [0.4, -1.9, 1.8, 1.9],
        [2.6, -0.6, 1.4, 0.2],
    ];
    strewn.forEach(([x, z, length, turn], index) =>
        addPlank(builder, {
            at: readPoint(site, x, 0.02 * index, z),
            length,
            turn,
            colour: oldWood[index % oldWood.length],
        }),
    );
    addSign(builder, {
        foot: readPoint(site, -3.4, 0, 2.3),
        lean: 0.35,
        isNew: false,
    });
}

//  Stage 1: the site cleared, its posts set and its planks stacked.

function addCleared(builder: Builder, site: Site) {
    const tops = corners.map(([x, z]) =>
        readPoint(site, x * postAt[0], 0.7, z * postAt[1]),
    );
    for (const [x, z] of posts)
        addPost(builder, {
            foot: readPoint(site, x * postAt[0], 0, z * postAt[1]),
            height: 0.8,
            radius: postRadius,
        });
    tops.forEach((top, index) => {
        const next = tops[(index + 1) % tops.length];
        addLog(builder, {
            from: top,
            to: next,
            radius: 0.03,
            colour: ropeColour,
            sides: 4,
        });
    });
    //  The new planks, stacked crosswise beside the site, and a bundle of
    //  straw for the roof to come.
    for (let layer = 0; layer < 5; layer++)
        for (let plank = 0; plank < 3; plank++)
            addPlank(builder, {
                at: readPoint(
                    site,
                    -1.2 + (layer % 2 ? 0 : (plank - 1) * 0.34),
                    0.08 * layer,
                    0.2 + (layer % 2 ? (plank - 1) * 0.34 : 0),
                ),
                length: 2.2,
                turn: layer % 2 ? Math.PI / 2 : 0,
                colour: deckWood[(layer + plank) % deckWood.length],
            });
    addThatch(builder, {
        at: readPoint(site, 1.3, 0, 0),
        skirts: [{ top: [0.3, 0.3, 0.6], bottom: [0.75, 0.6, 0.02] }],
    });
    addSign(builder, {
        foot: readPoint(site, -3.4, 0, 2.3),
        lean: 0,
        isNew: true,
    });
}

//  Stage 2: the deck raised on its posts, its steps and its roof beams.

function addDeck(builder: Builder, site: Site) {
    const top = deckRise;
    //  The deck's planks, across its width, with a gap's shade between.
    const plankPitch = 0.34;
    const count = Math.floor((deckHalf[1] * 2) / plankPitch);
    for (let plank = 0; plank < count; plank++) {
        const z = -deckHalf[1] + plankPitch * (plank + 0.5);
        const jitter = hashPoint(centreX, z, 5) - 0.5;
        addBox(builder, {
            foot: readPoint(site, jitter * 0.06, top - 0.1, z),
            size: [deckHalf[0] * 2, 0.1, plankPitch - 0.03],
            turn: 0,
            colour: deckWood[plank % deckWood.length],
        });
    }
    //  The skirting boards under the deck's front and back, down to the
    //  sand.
    for (const z of [-1, 1])
        addBox(builder, {
            foot: readPoint(site, 0, -0.3, z * deckHalf[1]),
            size: [deckHalf[0] * 2, top - 0.1 + 0.3, 0.16],
            turn: 0,
            colour: freshWood,
        });
    //  The steps at the front's middle.
    [0.33, 0.16].forEach((height, step) =>
        addBox(builder, {
            foot: readPoint(site, -2.1, -0.2, deckHalf[1] + 0.25 + step * 0.32),
            size: [1.4, height + 0.2, 0.34],
            turn: 0,
            colour: deckWood[step + 1],
        }),
    );
    const postTops = posts.map(([x, z]) =>
        readPoint(site, x * postAt[0], top + postHeight, z * postAt[1]),
    );
    for (const [x, z] of posts)
        addPost(builder, {
            foot: readPoint(site, x * postAt[0], -0.2, z * postAt[1]),
            height: top + postHeight + 0.2,
            radius: postRadius,
        });
    //  The beams over the posts: two along the long sides and three across.
    const beam = (from: Point, to: Point) =>
        addLog(builder, {
            from,
            to,
            radius: 0.13,
            colour: freshWood,
            sides: 4,
        });
    beam(postTops[0], postTops[1]);
    beam(postTops[3], postTops[2]);
    beam(postTops[0], postTops[3]);
    beam(postTops[1], postTops[2]);
    beam(postTops[4], postTops[5]);
}

//  Stage 3: the roof, wider than a press hut's, with bunting under it.

/** The roof's skirts: the press hut's three, grown to the pavilion's
 *  posts. */
const roofSkirts: ThatchSkirt[] = [
    { top: [1.4, 0.02, 2.0], bottom: [2.35, 1.2, 1.25] },
    { top: [2.15, 1.05, 1.4], bottom: [3.2, 2.0, 0.6] },
    { top: [3.0, 1.8, 0.8], bottom: [3.75, 2.55, 0.0] },
];
const roofRise = postHeight + deckRise - 0.1;
/** The bunting's two poles on the sand before the deck. */
const poleX = postAt[0] + 0.2;
const poleZ = postAt[1] + 2.4;
const poleHeight = 2.4;
const poleRadius = 0.08;

function addRoof(builder: Builder, site: Site) {
    addThatch(builder, {
        at: readPoint(site, 0, roofRise, 0),
        skirts: roofSkirts,
    });
    //  Bunting across the front between two poles on the sand, a pennant
    //  every 0.4 m facing the beach, so the roof never hides it from above.
    for (const sign of [-1, 1])
        addPost(builder, {
            foot: readPoint(site, sign * poleX, 0, poleZ),
            height: poleHeight,
            radius: poleRadius,
        });
    const span = poleX * 2;
    const count = Math.floor(span / 0.4);
    for (let index = 0; index < count; index++) {
        const share = (index + 0.5) / count;
        const sag = 0.35 * Math.sin(share * Math.PI);
        const x = -span / 2 + share * span;
        const y = poleHeight - 0.1 - sag;
        addQuad(builder, {
            corners: [
                readPoint(site, x - 0.16, y, poleZ),
                readPoint(site, x, y - 0.32, poleZ),
                readPoint(site, x + 0.16, y, poleZ),
                readPoint(site, x + 0.16, y, poleZ),
            ],
            colour: bunting[index % bunting.length],
        });
    }
}

//  Stage 4: the juice bar, its counter, its stools and its bottles.

function addBar(builder: Builder, site: Site) {
    //  The counter stands at the deck's edge, in front of the posts, so
    //  the barkeeper behind it stands near the open front.
    const front = postAt[1] + 0.05;
    //  The counter, its front a darker band, along the deck's front.
    addBox(builder, {
        foot: readPoint(site, 0.6, deckRise, front),
        size: [3.8, 1.0, 0.6],
        turn: 0,
        colour: freshWood,
    });
    addBox(builder, {
        foot: readPoint(site, 0.6, deckRise + 1.0, front),
        size: [4.0, 0.08, 0.78],
        turn: 0,
        colour: deckWood[2],
    });
    //  The counter's painted front: an orange and a lime band.
    addBox(builder, {
        foot: readPoint(site, 0.6, deckRise + 0.55, front + 0.31),
        size: [3.7, 0.16, 0.02],
        turn: 0,
        colour: paintOrange,
    });
    addBox(builder, {
        foot: readPoint(site, 0.6, deckRise + 0.35, front + 0.31),
        size: [3.7, 0.12, 0.02],
        turn: 0,
        colour: paintLime,
    });
    //  Bottles of both juices on the counter.
    for (let bottle = 0; bottle < 7; bottle++) {
        const juice = bottle % 3 === 1 ? paintLime : paintOrange;
        addLathe(builder, {
            outline: [
                [0.08, 0],
                [0.08, 0.22],
                [0.03, 0.3],
                [0.03, 0.36],
                [0, 0.36],
            ],
            segments: 6,
            at: readPoint(
                site,
                -1.0 + bottle * 0.5,
                deckRise + 1.08,
                front - 0.05,
            ),
            colourAt: (height) => (height > 0.26 ? signColour : juice),
        });
    }
    //  Stools on the sand before the counter.
    for (let stool = 0; stool < 3; stool++)
        addLathe(builder, {
            outline: [
                [0.08, 0],
                [0.08, 0.75],
                [0.26, 0.75],
                [0.26, 0.85],
                [0, 0.85],
            ],
            segments: 7,
            at: readPoint(site, 0.4 + stool * 1.1, 0, deckHalf[1] + 0.8),
            colourAt: (height) => (height > 0.7 ? paintOrange : freshWood),
        });
    //  The bar's sign, standing on the roof's front over the eave.
    const signY = roofRise + 0.5;
    addBox(builder, {
        foot: readPoint(site, 0, signY, 2.15),
        size: [2.4, 0.75, 0.1],
        turn: 0,
        colour: signColour,
    });
    [paintOrange, paintLime, paintOrange].forEach((colour, index) =>
        addLathe(builder, {
            outline: [
                [0.2, 0],
                [0.2, 0.03],
                [0, 0.03],
            ],
            segments: 8,
            at: readPoint(site, -0.6 + index * 0.6, signY + 0.38, 2.21),
            colourAt: () => colour,
        }),
    );
}

/** What each stage adds to the woodwork, each stage after the first
 *  drawing the one before it too, but for the wreck and the cleared site. */
function buildStage(stage: number, site: Site): BufferGeometry {
    const builder: Builder = { positions: [], colours: [] };
    if (stage === 0) addWreck(builder, site);
    if (stage === 1) addCleared(builder, site);
    if (stage >= 2) addDeck(builder, site);
    if (stage >= 3) addRoof(builder, site);
    if (stage >= 4) addBar(builder, site);
    if (stage < 4) addCrate(builder, site);
    return finishGeometry(builder);
}

/** The bar's lanterns, one on each bunting pole hung outward, in the
 *  plaza's glow, clear of the roof the core camera looks down past. */
function readBarLanterns(): InstancePlacement[] {
    const site = readStageSite();
    return [-1, 1].map((sign) =>
        hangLantern({
            top: readPoint(site, sign * poleX, poleHeight, poleZ),
            radius: poleRadius,
            toward: [sign, 0],
        }),
    );
}

/** Each stage's geometry, built at its first draw from the registered
 *  map: a room draws nothing and builds none. */
const stages = new Map<number, BufferGeometry>();

let site: Site | undefined;

function readStageSite(): Site {
    if (site) return site;
    const ground = readIslandGround();
    const read = (x: number, z: number) => ground.readHeightAt({ x, z });
    site = { sand: read(centreX, centreZ), ground: read };
    return site;
}

function readStage(stage: number) {
    const built = stages.get(stage);
    if (built) return built;
    const geometry = buildStage(stage, readStageSite());
    stages.set(stage, geometry);
    return geometry;
}

/** Where the dust puffs as a stage is built: the site's corners and the
 *  middle of its front and back. */
const puffs: [x: number, z: number][] = [...corners, [0, -1], [0, 1]];

/** The pavilion as the island's record has it built, in one draw, with a
 *  puff of dust round the site and a chime each time a stage is built,
 *  but not for the stage it opens at. */
export function BeachPavilion() {
    const built = useWorldRead((world) => readPavilion(world)?.built ?? 0);
    const particles = useParticles();
    const lanterns = useMemo(() => readBarLanterns(), []);
    const shown = useRef(built);
    const [chimes, setChimes] = useState(0);
    useEvent(PavilionStageBuiltEvent, () => setChimes((count) => count + 1));
    useEffect(() => {
        if (built <= shown.current) {
            shown.current = built;
            return;
        }
        shown.current = built;
        const sand = readStageSite().sand;
        for (const [x, z] of puffs)
            particles.spawn(meleePuff, {
                at: {
                    x: centreX + x * deckHalf[0],
                    y: sand + 0.4,
                    z: centreZ + z * deckHalf[1],
                },
            });
    }, [built, particles]);
    return (
        <>
            <TapSquash
                kind={TapKind.Pavilion}
                index={0}
                foot={[centreX, readStageSite().sand, centreZ]}
            >
                <mesh
                    geometry={readStage(built)}
                    material={woodworkMaterial}
                    castShadow
                    receiveShadow
                />
            </TapSquash>
            {built >= pavilionStages.length && (
                <InstancedModel
                    model="lantern-hanging"
                    instances={lanterns}
                    material={glowingLantern}
                    idleMotion={lanternSway}
                />
            )}
            {chimes > 0 && (
                <Sound
                    key={chimes}
                    url={buildSound}
                    position={[centreX, 1.5, centreZ]}
                />
            )}
        </>
    );
}
