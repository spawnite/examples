import { useEffect, useMemo } from "react";
import { addBoardwalk } from "./boardwalk";
import {
    BufferGeometry,
    Color,
    IcosahedronGeometry,
    InstancedMesh,
    Matrix4,
    MeshStandardMaterial,
    SRGBColorSpace,
    type Texture,
    TextureLoader,
} from "three";
import {
    type GroundSurface,
    IdleMotionKind,
    InstancedModel,
    type InstancePlacement,
    type ModelMaterial,
    useWorldRead,
} from "@spawnite/engine";
import { readIslandGround } from "./islandGround";
import {
    calculateDockPoint,
    deckEnd,
    deckHalfWidth,
    deckStart,
    deckTop,
    dockHeading,
    dockLength,
    counterLampFoot,
    dockTurn,
    type DockSpot,
    fencePost,
    fenceSpan,
    listFenceCorners,
    plateau,
    plaza,
    type Plot,
    PlotCrop,
    plots,
    plotsForSale,
    presses,
    readGateEnds,
    readGateSpan,
    readOpenSide,
    westBare,
    type Zone,
} from "../land/layout";
import { isPlotOpen } from "../juice/chain";
import {
    type Juicery,
    isFeatureOpen,
    isPressOpen,
    readIslandLevel,
} from "../juice/upgrades";
import { IslandFeature, isFeatureOpenAt } from "../land/levels";
import { isTrackStepEarned } from "../dock/dockBoard";
import models from "../models.json";
import { useJuicery } from "./ChainViews";
import { addLanternGlass, LanternLights } from "./LanternLights";
import { PressPennantsView } from "./PressPennants";
import { PressPostSleeves } from "./PressBody";
import { PressTiers } from "./PressTiers";
import { hutRidge, hutRise, readHutCentre, thatchSkirts } from "./pressHut";
import { usePressUpgradeCount } from "./PressUpgradeMoment";
import { trailFoot } from "./MangroveTrail";
import { RisingWhenOpen } from "./Rising";
import { TapSquash } from "./tapSquash";
import { TapKind } from "../controls/tap";
import { hashPoint } from "./scatter";
import {
    addBox,
    addLathe,
    addPost,
    addThatch,
    type Builder,
    finishGeometry,
    type Point,
    ropeColour,
    woodworkMaterial,
} from "./woodwork";
import {
    plazaPosts,
    plazaPost,
    benchWood,
    type PlazaProps,
    layPlazaProps,
    addPlaza,
    buildFountainStreams,
    type StringSpan,
    layBulbs,
    listPlazaSpans,
    FountainWater,
} from "./Plaza";
import { fruitCrates, FruitCrates } from "./FruitCrates";

//  What the island's kits hold no piece for, built in code: the press huts'
//  thatch on its log posts, the plaza's tiered fountain and the light
//  strings round it, and the dock's planks and roped piles; and the
//  crates of fruit on the dock, Kenney's crate heaped with our fruit. The
//  presses' crates are their hoppers' stations', in the chain's scene.
//  The wood, the straw and the stone share one mesh of vertex colours, so
//  they cost one draw; the fountain's streams, each of its pools, the bulbs
//  and each press's juice one more each.

//  The plots' fences.

/** A fence round each plot on its edge: a square post every 2 m and two
 *  rails between, a metre tall and chunky enough to read from the
 *  overview. The span in the middle of the side toward the main path is
 *  left open, and a bare plot's fence is its posts alone. */
const fenceRails = [0.4, 0.74];
const railSize = { width: 0.08, height: 0.13 };
const fenceShades = ["#8a5a34", "#7e5230", "#946139"].map(
    (hex) => new Color(hex),
);

/** `plot`'s fence. */
function addFence(builder: Builder, plot: Plot) {
    const [x, z] = plot.centre;
    const corners = listFenceCorners(plot);
    const openSide = readOpenSide(plot);
    corners.forEach(([fromX, fromZ], side) => {
        const [toX, toZ] = corners[(side + 1) % corners.length];
        const length = Math.hypot(toX - fromX, toZ - fromZ);
        const spans = Math.round(length / fenceSpan);
        const turn = Math.atan2(toX - fromX, toZ - fromZ);
        const at = (share: number, height: number): Point => [
            fromX + (toX - fromX) * share,
            plateau + height,
            fromZ + (toZ - fromZ) * share,
        ];
        for (let span = 0; span < spans; span++) {
            const shade =
                fenceShades[
                    Math.floor(
                        hashPoint(x + side, z + span, 11) * fenceShades.length,
                    )
                ];
            addBox(builder, {
                foot: at(span / spans, 0),
                size: [fencePost.width, fencePost.height, fencePost.width],
                turn,
                colour: shade,
            });
            if (plot.crop === PlotCrop.Bare) continue;
            if (side === openSide && span === readGateSpan(spans)) continue;
            for (const rail of fenceRails)
                addBox(builder, {
                    foot: at((span + 0.5) / spans, rail),
                    size: [railSize.width, railSize.height, length / spans],
                    turn,
                    colour: shade,
                });
        }
    });
    addLampPost(builder, readPlotLamp(plot));
}

/** The fences of the plots that stand from the start, in the woodwork's
 *  one mesh; a plot for sale draws its own once bought. */
/** The plots whose fence rises as the island opens them: the plots for
 *  sale, and the west bare plot at its level. */
const risingPlots: readonly Plot[] = [...plotsForSale, westBare];

function addFences(builder: Builder) {
    for (const plot of plots)
        if (!risingPlots.includes(plot)) addFence(builder, plot);
}

/** Each plot for sale's fence, built at its first draw. */
const boughtFences = new Map<Plot, BufferGeometry>();

function readBoughtFence(plot: Plot) {
    let geometry = boughtFences.get(plot);
    if (!geometry) {
        const builder: Builder = { positions: [], colours: [] };
        addFence(builder, plot);
        geometry = finishGeometry(builder);
        boughtFences.set(plot, geometry);
    }
    return geometry;
}

interface BoughtFenceProps {
    plot: Plot;
}

/** A plot for sale's fence once the island bought it, risen out of the
 *  ground when the purchase lands while the page watches. */
function BoughtFence({ plot }: BoughtFenceProps) {
    return (
        <RisingWhenOpen
            isOpen={isPlotOpen(useJuicery(), plot)}
            foot={[plot.centre[0], plateau, plot.centre[1]]}
        >
            <BoughtFenceView plot={plot} />
        </RisingWhenOpen>
    );
}

/** A bought fence's wood and lantern, built once it opens. */
function BoughtFenceView({ plot }: BoughtFenceProps) {
    return (
        <>
            <mesh
                geometry={readBoughtFence(plot)}
                material={woodworkMaterial}
                castShadow
                receiveShadow
            />
            <RisingLantern lantern={hangLampLantern(readPlotLamp(plot))} />
        </>
    );
}

//  The press huts.

/** The posts' corners from the hut's centre, their radius and height:
 *  the frame's hut, under twice a person across, its posts close round
 *  the vat and its front ones behind the hoppers. */
const postCorner: [x: number, z: number] = [1.5, 0.9];
const hutPost = { radius: 0.19, height: 3.0 + hutRise };

/** Each of a hut's four corners from its centre, as signs along x and z. */
const corners: [x: number, z: number][] = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
];

/** Each of hut `press`'s posts' feet on the plateau. */
function readHutPostFeet(press: number): Point[] {
    const [x, z] = readHutCentre(press);
    return corners.map(([cornerX, cornerZ]) => [
        x + cornerX * postCorner[0],
        plateau,
        z + cornerZ * postCorner[1],
    ]);
}

function addHut(builder: Builder, press: number) {
    const [x, z] = readHutCentre(press);
    for (const foot of readHutPostFeet(press))
        addPost(builder, { foot, ...hutPost });
    addThatch(builder, {
        at: [x, plateau + hutRise, z],
        skirts: thatchSkirts,
    });
    addLampPost(builder, readPressLamp(press));
}

/** Each sold press's hut, by its press, built at its first draw. */
const soldHuts = new Map<number, BufferGeometry>();

function readSoldHut(press: number) {
    let hut = soldHuts.get(press);
    if (hut) return hut;
    const builder: Builder = { positions: [], colours: [] };
    addHut(builder, press);
    hut = finishGeometry(builder);
    soldHuts.set(press, hut);
    return hut;
}

/** A sold press's hut once the Juicery sold it, risen out of the ground
 *  when the purchase lands while the page watches. Before, its site is
 *  sand and scrub behind a For sale sign, which `LandForSale` draws. */
interface SoldHutProps {
    press: number;
}

export function SoldHut({ press }: SoldHutProps) {
    const [x, z] = readHutCentre(press);
    return (
        <RisingWhenOpen
            isOpen={isPressOpen(useJuicery(), press)}
            foot={[x, plateau, z]}
            group={`press-${press}`}
        >
            {/*  About the press's own foot, so the hut squashes with
                 its working parts, which IslandStructures squashes. */}
            <TapSquash
                kind={TapKind.Press}
                index={press}
                foot={[
                    presses[press].centre[0],
                    plateau,
                    presses[press].centre[1],
                ]}
                popCount={usePressUpgradeCount()}
            >
                <SoldHutView press={press} />
            </TapSquash>
        </RisingWhenOpen>
    );
}

/** A sold hut's thatch, lantern and pennants, built once it opens. */
function SoldHutView({ press }: SoldHutProps) {
    const [x, z] = readHutCentre(press);
    return (
        <>
            <mesh
                geometry={readSoldHut(press)}
                material={woodworkMaterial}
                castShadow
                receiveShadow
            />
            <RisingLantern lantern={hangLampLantern(readPressLamp(press))} />
            <PressPostSleeves
                hut={press}
                feet={readHutPostFeet(press)}
                {...hutPost}
            />
            <PressTiers foot={[x, plateau + hutRidge, z]}>
                <PressPennantsView foot={[0, 0, 0]} phase={press / 3} />
            </PressTiers>
        </>
    );
}

/** The dock track's light string: two cords from the lamp post at the
 *  dock's foot to each lamp post at its end, hung over the deck, as the
 *  plaza's are. */
const footLamp: DockSpot = { along: 0.6, across: -1.38, height: deckTop + 3.1 };
const endLamps: DockSpot[] = [
    { along: 15.55, across: 1.23, height: deckTop + 3.1 },
    { along: 15.55, across: -1.19, height: deckTop + 3.1 },
];
export const dockStringSpans: StringSpan[] = endLamps.map((end) => [
    calculateDockPoint(footLamp),
    calculateDockPoint(end),
]);

/** The dock track's harbour flag at the dock's end, opposite the boat's
 *  side, larger than the plaza's so the tycoon camera reads it. */
const dockFlag: InstancePlacement = {
    position: calculateDockPoint({
        along: deckEnd - 0.4,
        across: -1.25,
        height: deckTop,
    }),
    yawRadians: dockTurn,
    scale: 2,
};

//  The dock.

/** The deck's planks, laid across the dock from deckStart to deckEnd,
 *  their tops at deckTop. */
const plankPitch = 0.35;
const plankWidth = 0.3;
const plankThickness = 0.1;
const plankShades = ["#a2744c", "#94673f", "#ab7f55", "#8a5e3a"].map(
    (hex) => new Color(hex),
);
const beamColour = new Color("#5e3d24");

/** The piles: a round post every 2.5 m on both edges, from under the sea
 *  bed to a worker's height over the deck, with rope wound below its top. */
export const pileSpacing = 2.5;
export const pileAcross = 1.42;
const pileRadius = 0.2;
export const pileTop = deckTop + 0.8;
/** Metres a pile stands into the bed, so no gap shows at its foot. */
const pileSunk = 0.3;

/** A box on the dock, by its extent along, across and up. */
interface DockBox {
    along: [from: number, to: number];
    across: [from: number, to: number];
    height: [from: number, to: number];
    colour: Color;
}

function addDockBox(
    builder: Builder,
    { along, across, height, colour }: DockBox,
) {
    addBox(builder, {
        foot: calculateDockPoint({
            along: (along[0] + along[1]) / 2,
            across: (across[0] + across[1]) / 2,
            height: height[0],
        }),
        size: [
            across[1] - across[0],
            height[1] - height[0],
            along[1] - along[0],
        ],
        turn: dockTurn,
        colour,
    });
}

function addDock(builder: Builder, ground: GroundSurface) {
    let plank = 0;
    for (
        let along = deckStart;
        along + plankWidth <= deckEnd;
        along += plankPitch
    ) {
        const jitter = hashPoint(along, plank, 3) - 0.5;
        const top = deckTop + jitter * 0.03;
        addDockBox(builder, {
            along: [along, along + plankWidth],
            across: [
                -deckHalfWidth - jitter * 0.12,
                deckHalfWidth + jitter * 0.08,
            ],
            height: [top - plankThickness, top],
            colour: plankShades[plank % plankShades.length],
        });
        plank++;
    }
    for (const edge of [-1, 1])
        addDockBox(builder, {
            along: [deckStart, deckEnd],
            across: [edge * 1.15 - 0.1, edge * 1.15 + 0.1],
            height: [deckTop - plankThickness - 0.22, deckTop - plankThickness],
            colour: beamColour,
        });
    for (let along = deckStart; along <= deckEnd + 0.01; along += pileSpacing)
        for (const edge of [-1, 1]) {
            const [x, , z] = calculateDockPoint({
                along: along,
                across: edge * pileAcross,
                height: 0,
            });
            const foot = ground.readHeightAt({ x, z }) - pileSunk;
            addPost(builder, {
                foot: [x, foot, z],
                height: pileTop - foot,
                radius: pileRadius,
            });
            addLathe(builder, {
                outline: [
                    [pileRadius + 0.03, pileTop - 0.55],
                    [pileRadius + 0.06, pileTop - 0.45],
                    [pileRadius + 0.06, pileTop - 0.3],
                    [pileRadius + 0.03, pileTop - 0.2],
                ],
                segments: 7,
                at: [x, 0, z],
                colourAt: () => ropeColour,
            });
        }
}

/** The dock's lamp posts, where the map's lamps stood: one by its foot and
 *  one either side of its end, each a tall post from the sea bed with its
 *  lantern hung outward, off the dock. */
const dockLamps: Omit<DockSpot, "height">[] = [
    { along: 0.6, across: -1.38 },
    { along: 15.55, across: 1.23 },
    { along: 15.55, across: -1.19 },
];
const dockLampTop = deckTop + 3.1;
const dockLampRadius = 0.16;

function addDockLampPosts(builder: Builder, ground: GroundSurface) {
    for (const { along, across } of dockLamps) {
        const [x, , z] = calculateDockPoint({
            along: along,
            across: across,
            height: 0,
        });
        const foot = ground.readHeightAt({ x, z }) - pileSunk;
        addPost(builder, {
            foot: [x, foot, z],
            height: dockLampTop - foot,
            radius: dockLampRadius,
        });
    }
}

/** The counter's lamp: a plaza post behind its corner, its lantern hung
 *  toward the counter and the crates beside it. */
const counterLamp: Lamp = {
    foot: counterLampFoot,
    toward: [Math.SQRT1_2, Math.SQRT1_2],
};

function addCounterLampPost(builder: Builder, ground: GroundSurface) {
    const [x, z] = counterLamp.foot;
    addPost(builder, {
        foot: [x, ground.readHeightAt({ x, z }), z],
        ...plazaPost,
    });
}

//  The meshes.

/** The Holiday Kit's hanging lantern, at the scale the island hangs it.
 *  Its wall plate is at its origin and its lamp reaches along +z; it hangs
 *  this far below its origin, which the instanced batch lifts away so the
 *  model stands on its lowest point. */
const lanternScale = 2;
const lanternDrop = -models["lantern-hanging"].bounds.min[1] * lanternScale;
/** The plaza's lamp posts: the two at its front, by the main path. */
const plazaLampPosts = [0, plazaPosts.length - 1];

/** A lantern hung from a post: the post's top, its radius, and the way
 *  the lamp reaches out from the post over the ground, x then z. */
interface Hanging {
    top: Point;
    radius: number;
    toward: [x: number, z: number];
}

export function hangLantern({
    top,
    radius,
    toward,
}: Hanging): InstancePlacement {
    //  The plate a worker below the post's top, on its surface.
    const plateHeight = top[1] - 0.15;
    return {
        position: [
            top[0] + toward[0] * radius,
            plateHeight - lanternDrop,
            top[2] + toward[1] * radius,
        ],
        yawRadians: Math.atan2(toward[0], toward[1]),
        scale: lanternScale,
    };
}

/** A lamp post on the plateau at a working place: where it stands, x then
 *  z, and the way its lantern reaches out. */
interface Lamp {
    foot: [x: number, z: number];
    toward: [x: number, z: number];
}

/** Metres outside the fence a plot's lamp post stands, beside its gate's
 *  first post. */
const gateLampOut = 0.5;

/** A plot's lamp: beside its gate's first post, outside the fence, its
 *  lantern hung over the gate, clear of the press hut beside it. */
function readPlotLamp(plot: Zone): Lamp {
    const [[x, z], [, toZ]] = readGateEnds(plot);
    const out = -Math.sign(plot.centre[0]);
    return {
        foot: [x + out * gateLampOut, z],
        toward: [0, Math.sign(toZ - z)],
    };
}

/** A press's lamp: on the path's side of its hut, by the front corner,
 *  its lantern hung toward the hopper there. */
function readPressLamp(press: number): Lamp {
    const [x, z] = presses[press].centre;
    const out = -Math.sign(x);
    return { foot: [x + out * 2.5, z + 2.4], toward: [0, 1] };
}

function addLampPost(builder: Builder, { foot: [x, z] }: Lamp) {
    addPost(builder, { foot: [x, plateau, z], ...plazaPost });
}

function hangLampLantern({ foot: [x, z], toward }: Lamp) {
    return hangLantern({
        top: [x, plateau + plazaPost.height, z],
        radius: plazaPost.radius,
        toward,
    });
}

/** The lanterns at the plots and the presses that stand: a plot or a
 *  press for sale hangs its own once bought, beside the post their
 *  fence or hut raises. */
export function layWorkLanterns(
    juicery: Juicery | undefined,
): InstancePlacement[] {
    return [
        ...plots
            .filter((plot) => isPlotOpen(juicery, plot))
            .map((plot) => hangLampLantern(readPlotLamp(plot))),
        ...presses
            .map((_, press) => press)
            .filter((press) => isPressOpen(juicery, press))
            .map((press) => hangLampLantern(readPressLamp(press))),
    ];
}

interface RisingLanternProps {
    lantern: InstancePlacement;
}

/** A bought plot's or press's lantern, in a batch of its own inside the
 *  `Rising` of its fence or hut, so it rises with its post rather than
 *  hanging whole in the air as the post grows. */
function RisingLantern({ lantern }: RisingLanternProps) {
    const placements = useMemo(() => [lantern], [lantern]);
    return (
        <InstancedModel
            model="lantern-hanging"
            instances={placements}
            material={glowingLantern}
            idleMotion={lanternSway}
            //  It moves as it rises, so the far shadow map keeps none of it.
            static={false}
        />
    );
}

/** The lanterns the island hangs: the plaza's, the dock's and the
 *  counter's. */
interface Lanterns {
    plazaLanterns: InstancePlacement[];
    dockLanterns: InstancePlacement[];
    counterLantern: InstancePlacement;
}

function layLanterns(ground: GroundSurface): Lanterns {
    const [x, z] = plaza.centre;
    const plazaLanterns = plazaLampPosts.map((post) => {
        const [postX, postZ] = plazaPosts[post];
        const foot = ground.readHeightAt({ x: x + postX, z: z + postZ });
        return hangLantern({
            top: [x + postX, foot + plazaPost.height, z + postZ],
            radius: plazaPost.radius,
            toward: [0, 1],
        });
    });
    const dockLanterns = dockLamps.map(({ along, across }) =>
        hangLantern({
            top: calculateDockPoint({
                along: along,
                across: across,
                height: dockLampTop,
            }),
            radius: dockLampRadius,
            toward: [
                Math.sign(across) * dockHeading[1],
                -Math.sign(across) * dockHeading[0],
            ],
        }),
    );
    const [footX, footZ] = counterLamp.foot;
    const counterLantern = hangLantern({
        top: [
            footX,
            ground.readHeightAt({ x: footX, z: footZ }) + plazaPost.height,
            footZ,
        ],
        radius: plazaPost.radius,
        toward: counterLamp.toward,
    });
    return { plazaLanterns, dockLanterns, counterLantern };
}

/** The hook a lantern hangs from: the top of its bracket, in the model's
 *  own metres once it stands on its lowest point. */
const lanternHook: [x: number, y: number, z: number] = [
    0,
    models["lantern-hanging"].bounds.max[1] -
        models["lantern-hanging"].bounds.min[1],
    0,
];

/** Each lantern swinging a little on its hook, out of step with the next
 *  by where it hangs, all in one draw. */
export const lanternSway = {
    kind: IdleMotionKind.Sway,
    angleRadians: 0.05,
    periodSeconds: 3.4,
    pivot: lanternHook,
};

/** The lantern's glass, painted over its palette's glass cells, so the
 *  glass glows and the iron stays dark. Loaded at the first draw, since a
 *  room draws nothing. */
let lanternGlow: Texture | undefined;

export const glowingLantern: ModelMaterial = (original) => {
    const material = original.clone();
    if (material instanceof MeshStandardMaterial && material.map) {
        lanternGlow ??= new TextureLoader().load(
            "assets/kenney/holiday/Textures/lantern-glow.png",
        );
        lanternGlow.flipY = material.map.flipY;
        lanternGlow.colorSpace = SRGBColorSpace;
        lanternGlow.magFilter = material.map.magFilter;
        lanternGlow.minFilter = material.map.minFilter;
        material.emissiveMap = lanternGlow;
        material.emissive.set("#ffffff");
        addLanternGlass(material);
    }
    return material;
};

interface Grounded {
    woodwork: BufferGeometry;
    /** The plaza's fountain, posts and benches' stone, drawn from the
     *  full island's level. */
    plaza: BufferGeometry;
    /** The mangrove trail's boardwalk, from the same level. */
    boardwalk: BufferGeometry;
    /** The dock's planks, piles and lamp posts, drawn from its level. */
    dock: BufferGeometry;
    streams: BufferGeometry;
    /** The fountain's foot, on the plaza's ground. */
    fountainFoot: Point;
    bulbs: Matrix4[];
    lanterns: Lanterns;
    plazaProps: PlazaProps;
}

/** The pieces built on the ground's height, at the first draw of each
 *  island level from the registered map: a room draws nothing and builds
 *  none. A level whose island has not reached the plaza or the trail's
 *  beach builds neither, so none stands in the sea. */
const groundedLevels = new Map<boolean, Grounded>();

function readGrounded(level: number): Grounded {
    //  The plaza and the trail open with the shore's level, on land that
    //  level holds, so two builds serve every level.
    const isFull = isFeatureOpenAt(level, IslandFeature.Island);
    let grounded = groundedLevels.get(isFull);
    if (grounded) return grounded;
    const ground = readIslandGround();
    const builder: Builder = { positions: [], colours: [] };
    addFences(builder);
    addCounterLampPost(builder, ground);
    const plazaBuilder: Builder = { positions: [], colours: [] };
    const boardwalkBuilder: Builder = { positions: [], colours: [] };
    if (isFull) {
        addPlaza(plazaBuilder, ground);
        addBoardwalk(boardwalkBuilder, ground);
    }
    const dockBuilder: Builder = { positions: [], colours: [] };
    addDock(dockBuilder, ground);
    addDockLampPosts(dockBuilder, ground);
    const lanterns = layLanterns(ground);
    grounded = {
        woodwork: finishGeometry(builder),
        plaza: finishGeometry(plazaBuilder),
        boardwalk: finishGeometry(boardwalkBuilder),
        dock: finishGeometry(dockBuilder),
        streams: isFull ? buildFountainStreams(ground) : new BufferGeometry(),
        fountainFoot: [
            plaza.centre[0],
            ground.readHeightAt({ x: plaza.centre[0], z: plaza.centre[1] }),
            plaza.centre[1],
        ],
        bulbs: isFull ? layBulbs(listPlazaSpans(ground)) : [],
        lanterns: isFull ? lanterns : { ...lanterns, plazaLanterns: [] },
        plazaProps: isFull ? layPlazaProps(ground) : { flag: [], benches: [] },
    };
    groundedLevels.set(isFull, grounded);
    return grounded;
}

/** The string lights' bulbs, a warm white bright enough to read by day and
 *  to glow at night. */
export const bulbMaterial = new MeshStandardMaterial({
    color: "#fff3c4",
    emissive: "#ffd36b",
    emissiveIntensity: 2.2,
});
export const bulbGeometry = new IcosahedronGeometry(0.075, 0);

/** The bulbs the dock track strings from the dock's lamp posts, and its
 *  flag. */
const dockBulbs = layBulbs(dockStringSpans);
const dockFlags = [dockFlag];

/** The huts, the plots' fences, the plaza's fountain,
 *  posts and light strings, the dock and its lamps, and the crates of
 *  fruit. */
export function IslandBuildings() {
    const juicery = useJuicery();
    const isFull = isFeatureOpen(juicery, IslandFeature.Island);
    const {
        woodwork,
        plaza: plazaGeometry,
        boardwalk,
        dock,
        streams,
        fountainFoot,
        bulbs,
        lanterns,
        plazaProps,
    } = readGrounded(readIslandLevel(juicery));
    const isDockOpen = isFeatureOpen(juicery, IslandFeature.Dock);
    //  The dock track's lights and flag join once earned.
    const isLightsStepEarned = useWorldRead((world) =>
        isTrackStepEarned(world, "lights"),
    );
    const isFlagStepEarned = useWorldRead((world) =>
        isTrackStepEarned(world, "flag"),
    );
    //  The batch holds the counter's lantern and the work lanterns of a
    //  fresh island, which never go on sale; a bought one hangs inside its
    //  fence's or hut's rise, and the plaza's and the dock's inside
    //  theirs.
    const batchLanterns = useMemo(
        () => [lanterns.counterLantern, ...layWorkLanterns(undefined)],
        [lanterns],
    );
    const litLanterns = useMemo(
        () => [lanterns.counterLantern, ...layWorkLanterns(juicery)],
        [lanterns, juicery],
    );
    return (
        <>
            <mesh
                geometry={woodwork}
                material={woodworkMaterial}
                castShadow
                receiveShadow
            />
            {/*  Every hut rises as its press opens: the west one at level
                 2, each other once the Juicery sells it. */}
            {presses.map((_, press) => (
                <SoldHut key={press} press={press} />
            ))}
            {risingPlots.map((plot) => (
                <BoughtFence key={plot.centre.join(",")} plot={plot} />
            ))}
            <Dock dock={dock} lanterns={lanterns.dockLanterns} />
            <RisingWhenOpen isOpen={isFull} foot={fountainFoot} group="plaza">
                <mesh
                    geometry={plazaGeometry}
                    material={woodworkMaterial}
                    castShadow
                    receiveShadow
                />
                <FountainWater streams={streams} foot={fountainFoot} />
                <Bulbs laid={bulbs} />
                <InstancedModel
                    model="lantern-hanging"
                    instances={lanterns.plazaLanterns}
                    material={glowingLantern}
                    idleMotion={lanternSway}
                />
                <LanternLights lanterns={lanterns.plazaLanterns} />
                <InstancedModel model="flag-high" instances={plazaProps.flag} />
                <InstancedModel
                    model="bench"
                    instances={plazaProps.benches}
                    material={benchWood}
                />
            </RisingWhenOpen>
            {/*  The boardwalk rises with the trail's mangroves. */}
            <RisingWhenOpen isOpen={isFull} foot={trailFoot} group="trail">
                <mesh
                    geometry={boardwalk}
                    material={woodworkMaterial}
                    castShadow
                    receiveShadow
                />
            </RisingWhenOpen>
            {isLightsStepEarned && <Bulbs laid={dockBulbs} />}
            {isFlagStepEarned && (
                <InstancedModel model="flag-high" instances={dockFlags} />
            )}
            <InstancedModel
                model="lantern-hanging"
                instances={batchLanterns}
                material={glowingLantern}
                idleMotion={lanternSway}
            />
            <LanternLights lanterns={litLanterns} />
            <RisingWhenOpen
                isOpen={isDockOpen}
                foot={calculateDockPoint(dockMiddle)}
                group="dock"
            >
                <FruitCrates crates={fruitCrates} />
            </RisingWhenOpen>
        </>
    );
}

interface BulbsProps {
    laid: readonly Matrix4[];
}

/** Bulbs on a string, in one batch. */
function Bulbs({ laid }: BulbsProps) {
    const batch = useMemo(() => {
        const mesh = new InstancedMesh(bulbGeometry, bulbMaterial, laid.length);
        laid.forEach((matrix, index) => mesh.setMatrixAt(index, matrix));
        return mesh;
    }, [laid]);
    //  React Three Fiber leaves a primitive's object undisposed, so the
    //  batch frees its instance buffers here; the geometry and material it
    //  shares stay with the module.
    useEffect(() => () => batch.dispose(), [batch]);
    return <primitive object={batch} />;
}

/** The press's spout, across from the vat's middle. */
export const spoutAcross = 0.05;

interface DockProps {
    /** The dock's planks, piles and lamp posts. */
    dock: BufferGeometry;
    /** The lanterns its lamp posts hang. */
    lanterns: InstancePlacement[];
}

/** The dock, which rises as the island's level opens it. */
function Dock({ dock, lanterns }: DockProps) {
    return (
        <RisingWhenOpen
            isOpen={isFeatureOpen(useJuicery(), IslandFeature.Dock)}
            foot={calculateDockPoint(dockMiddle)}
            group="dock"
        >
            <mesh
                geometry={dock}
                material={woodworkMaterial}
                castShadow
                receiveShadow
            />
            <InstancedModel
                model="lantern-hanging"
                instances={lanterns}
                material={glowingLantern}
                idleMotion={lanternSway}
            />
            <LanternLights lanterns={lanterns} />
        </RisingWhenOpen>
    );
}

/** The dock's middle on the water, which it rises from. */
const dockMiddle: DockSpot = { along: dockLength / 2, across: 0, height: 0 };
