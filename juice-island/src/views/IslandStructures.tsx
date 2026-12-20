import { useRef, type ReactNode } from "react";
import { useFrame } from "@react-three/fiber";
import {
    BoxGeometry,
    BufferGeometry,
    Color,
    CylinderGeometry,
    Euler,
    Float32BufferAttribute,
    type Group,
    Matrix4,
    MeshStandardMaterial,
    Quaternion,
    TorusGeometry,
    Vector3,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import waterfallMist from "@spawnite/assets/particles/waterfall-mist.json";
import waterfallSplash from "@spawnite/assets/particles/waterfall-splash.json";
import {
    calculateDaylight,
    Emitter,
    findTimeOfDay,
    type GroundSurface,
    ModelView,
    WaterfallMaterial,
    WaterMaterial,
    type InstancePlacement,
    type ModelMaterial,
    useWorld,
} from "@spawnite/engine";
import { isPressOpen, readIslandLevel } from "../juice/upgrades";
import { fullIslandLevel } from "../land/shores";
import { TapKind } from "../controls/tap";
import {
    counterCentre,
    plateau,
    presses,
    vatSouth,
    waterfall,
} from "../land/layout";
import { useJuicery } from "./ChainViews";
import { usePressState } from "./PressGoods";
import { PressHoops } from "./PressBody";
import { PressUpgradeMoment, usePressUpgradeCount } from "./PressUpgradeMoment";
import { spoutAcross } from "./IslandBuildings";
import { hillFaceTint } from "./rocks";
import { RisingWhenOpen } from "./Rising";
import { TapSquash } from "./tapSquash";
import { addPlacement, type Scatter, ScatterBatches } from "./scatter";

//  The built pieces that are more than one model each: the two juice
//  presses, and the waterfall down the north mound. The huts over the
//  presses, the crates of fruit, the plaza and the dock are the
//  island's buildings; the boat is `SailingBoat`'s.

/** One model of a press, from the press's centre on the plateau: east,
 *  up and south in metres. */
interface PressPart {
    model: string;
    offset: [x: number, y: number, z: number];
    turn?: number;
    scale: number | [x: number, y: number, z: number];
}

/** The height of the stand a press's vat sits on. */
export const vatStand = 0.54;

/** A screw press: a hooped vat on a stand between two posts, the screw
 *  through the crossbar, and the counter its jugs fill on in front. The
 *  chain draws the limes in its hopper and the bottles by its spout. */
const pressFrame: PressPart[] = [
    { model: "stall-stool", offset: [0, 0, vatSouth], scale: [5.5, 2.4, 5.5] },
    { model: "barrel", offset: [0, vatStand, vatSouth], scale: 1.1 },
    {
        model: "poles-horizontal",
        //  The kit stands its posts 0.45 m off the tile's middle.
        offset: [0, 0, vatSouth - 0.45],
        turn: Math.PI / 2,
        scale: [1, 1.9 + vatStand, 2.1],
    },
    {
        model: "pillar-wood",
        offset: [0, 1.35 + vatStand, vatSouth],
        scale: [0.9, 0.6, 0.9],
    },
    {
        model: "stall-bench",
        offset: [counterCentre[0], 0, counterCentre[1]],
        turn: Math.PI / 2,
        scale: [3, 2, 1.7],
    },
];

function placePart(
    centre: [number, number],
    offset: [number, number, number],
    part: Pick<PressPart, "turn" | "scale">,
): InstancePlacement {
    return {
        position: [
            centre[0] + offset[0],
            plateau + offset[1],
            centre[1] + offset[2],
        ],
        yawRadians: part.turn,
        scale: part.scale,
    };
}

function layPress(press: number): Scatter {
    const batches: Scatter = new Map();
    for (const part of pressFrame)
        addPlacement(
            batches,
            part.model,
            placePart(presses[press].centre, part.offset, part),
        );
    return batches;
}

/** Each press's frame, a batch of its own so it rises with its hut: five
 *  draws a press. */
const pressBatches = presses.map((_, press) => layPress(press));

/** The models a press's frame draws, a batch each. */
export const pressFrameModels = [
    ...new Set(pressFrame.map(({ model }) => model)),
];

/** The height of the handle's hub over the plateau, and the wheel's
 *  scale: a capstan on the screw's head, just over a person's head, as
 *  the frame's press stands. */
const handleHeight = 1.8 + vatStand;
/** The wheel's scale along its axle, then across it: a thin rim. */
const handleScale: [number, number, number] = [1.2, 3.2, 3.2];
/** Where the Fantasy Town wheel's hub stands from the model's origin, as
 *  the engine draws it: the kit sets it off the tile's middle. */
const wheelHub: [number, number, number] = [-0.318, 0.2415, 0];
/** The kit's cart wheel leans out from its axle; this lays it level. */
const wheelCamberRadians = -0.09;

/** A press part's props: the press's centre on the plateau. */
interface PressProps {
    centre: [x: number, z: number];
}

interface PressHandleProps {
    press: number;
}

/** Radians a second the handle turns while its press works, twice as
 *  fast while a player holds it. */
const handleTurnSpeed = 1.2;

/** A press's handle: the wheel laid flat on the screw's head, which turns
 *  about y while its press works. */
function PressHandle({ press }: PressHandleProps) {
    const { centre } = presses[press];
    const handle = useRef<Group>(null);
    const { isPressing, isHeld } = usePressState(press);
    useFrame((_, deltaSeconds) => {
        if (handle.current && isPressing)
            handle.current.rotation.y +=
                deltaSeconds * handleTurnSpeed * (isHeld ? 2 : 1);
    });
    return (
        <group
            ref={handle}
            name="press-handle"
            position={[centre[0], plateau + handleHeight, centre[1] + vatSouth]}
        >
            <group
                rotation={[0, 0, Math.PI / 2 + wheelCamberRadians]}
                scale={handleScale}
            >
                <group position={[-wheelHub[0], -wheelHub[1], -wheelHub[2]]}>
                    <ModelView name="wheel" />
                </group>
            </group>
        </group>
    );
}

//  The press's levers and the upgrades' parts. The base press's plain
//  lever sits at the vat's back frame, under the hands at the handle's
//  spot. The faster handle's lever replaces it: low and at the front,
//  under the eave the work camera looks beneath, a pump beam with brass
//  fittings that rocks while the press works. Better gearing's flywheel
//  and belt at the vat's east spin with it.
//  Each moving assembly is one geometry in vertex colours, so a press
//  draws them in four calls at most, and none casts a shadow: they stand
//  in the hut's.

/** One piece of an assembly: its shape, its colour, where it sits and
 *  its turn, in radians about x, y and z. */
interface Piece {
    shape: BufferGeometry;
    colour: string;
    at?: [x: number, y: number, z: number];
    turn?: [x: number, y: number, z: number];
}

/** The pieces joined into one geometry, each painted its colour. */
function assemble(pieces: Piece[]): BufferGeometry {
    const painted = pieces.map(
        ({ shape, colour, at = [0, 0, 0], turn = [0, 0, 0] }) => {
            const piece = shape.clone();
            piece.applyMatrix4(
                new Matrix4().compose(
                    new Vector3(...at),
                    new Quaternion().setFromEuler(new Euler(...turn)),
                    new Vector3(1, 1, 1),
                ),
            );
            const { r, g, b } = new Color(colour);
            const count = piece.getAttribute("position").count;
            piece.setAttribute(
                "color",
                new Float32BufferAttribute(
                    Array.from({ length: count }, () => [r, g, b]).flat(),
                    3,
                ),
            );
            return piece;
        },
    );
    const joined = mergeGeometries(painted);
    if (!joined)
        throw new Error(
            "IslandStructures: an upgrade's pieces do not join: give each the same attributes.",
        );
    return joined;
}

const wood = "#7a4a26";
const brass = "#e8b04a";
const iron = "#4b4642";
/** The flywheel's rim, painted as a mill's machinery is, so it reads
 *  apart from the cart wheels on the handle. */
const paintedIron = "#b3352a";
const leather = "#3a2416";

const partsMaterial = new MeshStandardMaterial({
    vertexColors: true,
    metalness: 0.35,
    roughness: 0.45,
    flatShading: true,
});

/** The lever: its pivot west of the vat and toward the front, its beam's
 *  length and how far it reaches past the pivot toward the vat, and how
 *  far and how fast it rocks. The beam runs west across the hut's front,
 *  its grip past the eave, so the work camera, which looks north, sees
 *  its whole length. */
const leverPivot: [x: number, y: number, z: number] = [-0.95, 1.5, 0.9];
const leverLength = 3.3;
const leverBehind = 0.9;
const leverRockRadians = 0.16;
const leverRocksPerSecond = 0.5;
const leverGripAt = leverLength - leverBehind;
const leverPost = assemble([
    {
        shape: new CylinderGeometry(0.07, 0.09, leverPivot[1], 7),
        colour: wood,
        at: [0, leverPivot[1] / 2, 0],
    },
]);
/** The beam along +z from the pivot, which its group turns west. */
const leverArm = assemble([
    {
        shape: new BoxGeometry(0.16, 0.16, leverLength),
        colour: wood,
        at: [0, 0, leverLength / 2 - leverBehind],
    },
    {
        shape: new CylinderGeometry(0.14, 0.14, 0.26, 10),
        colour: brass,
        turn: [0, 0, Math.PI / 2],
    },
    ...[0.6, 1.3, 2.0].map((along): Piece => ({
        shape: new CylinderGeometry(0.11, 0.11, 0.1, 10),
        colour: brass,
        at: [0, 0, along],
        turn: [Math.PI / 2, 0, 0],
    })),
    {
        shape: new CylinderGeometry(0.07, 0.07, 0.6, 8),
        colour: brass,
        at: [0, 0, leverGripAt],
        turn: [0, 0, Math.PI / 2],
    },
    ...[-0.31, 0.31].map((across): Piece => ({
        shape: new CylinderGeometry(0.11, 0.11, 0.08, 10),
        colour: brass,
        at: [across, 0, leverGripAt],
        turn: [0, 0, Math.PI / 2],
    })),
]);

/** The plain lever: its pivot east of the handle's spot at the vat's back
 *  frame, from the press's centre, its beam's length west to the grip,
 *  and how far it reaches past the pivot. */
const plainLeverPivot: [x: number, y: number, z: number] = [0.85, 1.2, -0.2];
const plainLeverLength = 1.25;
const plainLeverBehind = 0.15;
const plainLeverPost = assemble([
    {
        shape: new CylinderGeometry(0.06, 0.08, plainLeverPivot[1], 7),
        colour: wood,
        at: [0, plainLeverPivot[1] / 2, 0],
    },
]);
/** The beam along +z from the pivot, which its group turns west, with a
 *  grip worn dark at its end. */
const plainLeverArm = assemble([
    {
        shape: new BoxGeometry(0.12, 0.12, plainLeverLength),
        colour: wood,
        at: [0, 0, plainLeverLength / 2 - plainLeverBehind],
    },
    {
        shape: new CylinderGeometry(0.075, 0.075, 0.3, 8),
        colour: leather,
        at: [0, 0, plainLeverLength - plainLeverBehind - 0.15],
        turn: [Math.PI / 2, 0, 0],
    },
]);

/** The flywheel: its hub east of the vat and behind its middle, from the
 *  vat's centre, its radius, and its turn a second while the press
 *  works. */
const flywheelHub: [x: number, y: number, z: number] = [1.3, 0.85, -0.3];
const flywheelRadius = 0.68;
const flywheelSpokes = 6;
const flywheelTurnSpeed = 2.4;
const flywheel = assemble([
    {
        shape: new TorusGeometry(flywheelRadius, 0.09, 6, 20),
        colour: paintedIron,
    },
    ...Array.from({ length: flywheelSpokes / 2 }, (_, spoke): Piece => ({
        shape: new BoxGeometry(0.05, flywheelRadius * 2, 0.04),
        colour: iron,
        turn: [0, 0, (spoke * Math.PI * 2) / flywheelSpokes],
    })),
    {
        shape: new CylinderGeometry(0.11, 0.11, 0.16, 10),
        colour: brass,
        turn: [Math.PI / 2, 0, 0],
    },
]);
/** The pulley on the screw's column the belt drives, from the vat's
 *  centre, and the flywheel's stand, the belt up to the pulley, and the
 *  pulley. */
const pulleyAt: [x: number, y: number, z: number] = [0.18, 2.15, 0];
const beltRun = Math.hypot(
    pulleyAt[0] - flywheelHub[0],
    pulleyAt[1] - flywheelHub[1],
);
const gearingFrame = assemble([
    {
        shape: new BoxGeometry(0.12, flywheelHub[1], 0.12),
        colour: wood,
        at: [flywheelHub[0], flywheelHub[1] / 2, flywheelHub[2] - 0.12],
    },
    {
        shape: new BoxGeometry(0.06, beltRun, 0.03),
        colour: leather,
        at: [
            (flywheelHub[0] + pulleyAt[0]) / 2,
            (flywheelHub[1] + pulleyAt[1]) / 2,
            flywheelHub[2],
        ],
        turn: [
            0,
            0,
            Math.atan2(
                flywheelHub[0] - pulleyAt[0],
                pulleyAt[1] - flywheelHub[1],
            ),
        ],
    },
    {
        shape: new CylinderGeometry(0.16, 0.16, 0.08, 12),
        colour: brass,
        at: pulleyAt,
    },
]);

interface PressUpgradeProps {
    press: number;
}

/** A press's lever, the plain one until the faster handle's replaces it,
 *  and better gearing's flywheel once the island owns it, moving while
 *  the press works. */
function PressUpgradeParts({ press }: PressUpgradeProps) {
    const juicery = useJuicery();
    const { isPressing, isHeld } = usePressState(press);
    const lever = useRef<Group>(null);
    const wheel = useRef<Group>(null);
    const workedSeconds = useRef(0);
    useFrame((_, deltaSeconds) => {
        if (!isPressing) return;
        const speed = isHeld ? 2 : 1;
        workedSeconds.current += deltaSeconds * speed;
        if (lever.current)
            lever.current.rotation.x =
                Math.sin(
                    workedSeconds.current * leverRocksPerSecond * Math.PI * 2,
                ) * leverRockRadians;
        if (wheel.current)
            wheel.current.rotation.z -=
                deltaSeconds * speed * flywheelTurnSpeed;
    });
    const [x, z] = presses[press].centre;
    return (
        <group position={[x, plateau, z + vatSouth]}>
            {!juicery?.fasterHandle && (
                <group
                    position={[
                        plainLeverPivot[0],
                        0,
                        plainLeverPivot[2] - vatSouth,
                    ]}
                    rotation-y={-Math.PI / 2}
                >
                    <mesh geometry={plainLeverPost} material={partsMaterial} />
                    <group ref={lever} position-y={plainLeverPivot[1]}>
                        <mesh
                            geometry={plainLeverArm}
                            material={partsMaterial}
                        />
                    </group>
                </group>
            )}
            {juicery?.fasterHandle && (
                <group
                    position={[leverPivot[0], 0, leverPivot[2] - vatSouth]}
                    rotation-y={-Math.PI / 2}
                >
                    <mesh geometry={leverPost} material={partsMaterial} />
                    <group ref={lever} position-y={leverPivot[1]}>
                        <mesh geometry={leverArm} material={partsMaterial} />
                    </group>
                </group>
            )}
            {juicery?.betterGearing && (
                <>
                    <mesh geometry={gearingFrame} material={partsMaterial} />
                    <group ref={wheel} position={flywheelHub}>
                        <mesh geometry={flywheel} material={partsMaterial} />
                    </group>
                </>
            )}
        </group>
    );
}

/** The press's spout: a short wooden pipe out of the vat's front, over
 *  the mouth of the first jug on the counter. */
function PressSpout({ centre }: PressProps) {
    return (
        <group
            position={[
                centre[0] + spoutAcross,
                plateau + vatStand + 0.8,
                centre[1] + vatSouth + 0.6,
            ]}
            rotation={[Math.PI / 2, 0, 0]}
            //  The kit's pillar is 1 m long: 0.65 reaches the first
            //  bottle's mouth, in the counter's middle row.
            scale={[0.6, 0.65, 0.6]}
        >
            <ModelView name="pillar-wood" />
        </group>
    );
}

/** The fall's x, west of the main path. */
const waterfallX = waterfall.centre[0];
/** The falling water: a sheet from the hill's crown down its wall to the
 *  pool, its height in metres, its foot's z, and how far its top leans
 *  back up the wall, in radians, so the water runs down the rock. It
 *  fans from its lip to its foot, as the frame's does, and bows out below
 *  the lip where the water leaves the rock. */
const fallHeight = 11;
const fallFoot = waterfall.centre[1] - 3.3;
const fallLeanRadians = 0.36;
const fallLipWidth = 2.9;
const fallFootWidth = 4.4;
const fallBow = 0.7;
/** Metres the water runs flat over the lip before it falls. */
const fallLipRun = 0.9;
/** The ledge the fall steps over, as the frame's does: the share of the
 *  way up it stands, and the metres the lower sheet stands out in front of
 *  the upper one, which it runs back over the ledge's rock to meet. */
const ledgeShare = 0.5;
const ledgeOut = 0.8;
const fallRows = 7;
const fallColumns = 6;
/** The strands each sheet breaks into, as the frame's broken sheet does:
 *  each its shares of the width at the fall's foot and at its lip, where
 *  the strands meet, and the metres it stands out, so the water splits on
 *  the rock as it falls. Each keeps its share of the streaks, so they run
 *  on across a gap. */
interface FallStrand {
    foot: [from: number, to: number];
    lip: [from: number, to: number];
    out: number;
}

const fallStrands: FallStrand[] = [
    { foot: [0, 0.28], lip: [0, 0.36], out: 0 },
    { foot: [0.35, 0.72], lip: [0.33, 0.7], out: 0.12 },
    { foot: [0.8, 1], lip: [0.67, 1], out: 0 },
];

/** One of the fall's two sheets: the shares of the way up the fall its
 *  foot and its top stand at, the metres it stands out from the wall, and
 *  the metres its top runs back flat over its lip. */
interface FallSheetOptions {
    from: number;
    to: number;
    out: number;
    lipRun: number;
}

/** The height and z of the fall's face `fall` of the way up it, from the
 *  wall, before a sheet stands out. */
function calculateFallPoint(fall: number): [y: number, z: number] {
    const rise = fallHeight * Math.cos(fallLeanRadians);
    const back = fallHeight * Math.sin(fallLeanRadians);
    return [
        plateau + rise * fall,
        fallFoot - back * fall + fallBow * Math.sin(Math.PI * fall) * fall,
    ];
}

/** A sheet in the world, in its strands: rows from its foot, at v = 0, up
 *  to its top and back over its lip, at v = 1, so the engine's streaks
 *  fall down it. */
function buildFallSheet({
    from,
    to,
    out,
    lipRun,
}: FallSheetOptions): BufferGeometry {
    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    for (const strand of fallStrands) {
        const first = positions.length / 3;
        for (let row = 0; row <= fallRows; row++) {
            const share = row / fallRows;
            //  The last row lies back over the lip, level with the one below.
            const isLip = row === fallRows;
            const fall = from + (to - from) * Math.min(row / (fallRows - 1), 1);
            const [y, face] = calculateFallPoint(fall);
            const z = face + out + strand.out - (isLip ? lipRun : 0);
            const strandFrom =
                strand.foot[0] + (strand.lip[0] - strand.foot[0]) * fall;
            const strandTo =
                strand.foot[1] + (strand.lip[1] - strand.foot[1]) * fall;
            const width = fallFootWidth + (fallLipWidth - fallFootWidth) * fall;
            for (let column = 0; column <= fallColumns; column++) {
                const across =
                    strandFrom +
                    ((strandTo - strandFrom) * column) / fallColumns;
                positions.push(waterfallX + (across - 0.5) * width, y, z);
                uvs.push(across, share);
            }
        }
        for (let row = 0; row < fallRows; row++)
            for (let column = 0; column < fallColumns; column++) {
                const corner = first + row * (fallColumns + 1) + column;
                const above = corner + fallColumns + 1;
                indices.push(
                    corner,
                    corner + 1,
                    above,
                    corner + 1,
                    above + 1,
                    above,
                );
            }
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
    geometry.setAttribute("uv", new Float32BufferAttribute(uvs, 2));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    return geometry;
}

/** Where the upper sheet lands on the ledge, which a smaller splash
 *  whitens. */
const [ledgeY, ledgeZ] = calculateFallPoint(ledgeShare);
const ledgeSplashScale = 0.5;
/** The foot's splash and mist, larger than the library's, so the
 *  frame's white plume reads from the tycoon camera. */
const footSplashScale = 1.6;
/** The spray's colour, past white: a sprite takes no light, so the day's
 *  exposure alone would leave it grey beside the lit sheet. */
const sprayColour = new Color(2.2, 2.2, 2.2);

const upperFall = buildFallSheet({
    from: ledgeShare,
    to: 1,
    out: 0,
    lipRun: fallLipRun,
});
const lowerFall = buildFallSheet({
    from: 0,
    to: ledgeShare,
    out: ledgeOut,
    lipRun: ledgeOut,
});

/** The fall faces south, away from the sun, so it glows a little of its
 *  own, as falling white water scatters the sky: the frame's reads bright
 *  in the hill's shade. Both sheets share one glow, which dims with the
 *  daylight to a moonlit trace at night. */
const fallDayGlow = new Color("#3a8fb0");
const fallNightGlow = 0.15;
const fallGlow = fallDayGlow.clone();
const glowFall: ModelMaterial = (material) => {
    if (material instanceof MeshStandardMaterial) material.emissive = fallGlow;
    return material;
};
/** The pool the fall lands in, at the mound's foot: its middle and its
 *  width, just over the flat ground there. */
const poolCentre: [x: number, z: number] = [waterfallX, fallFoot + 2];
const poolWidth = 6.5;
const poolSurface = plateau + 0.12;

/** One boulder beside the fall: its spot from the fall's zone's middle,
 *  how far it sinks into the ground there, its turn and its scale. */
interface FallBoulder {
    model: string;
    offset: [x: number, z: number];
    sink: number;
    turn: number;
    scale: [x: number, y: number, z: number];
}

/** The boulders that wall the fall's notch on either side, frame its lip,
 *  crown the hill over it, and sit at the pool's front corners, and the
 *  pebbles along the pool's edge, so it reads as a rock pool rather
 *  than a disc. */
const fallBoulders: FallBoulder[] = [
    {
        model: "boulder-b",
        offset: [0, -9.8],
        sink: 0.8,
        turn: 2.4,
        scale: [6, 4.6, 6],
    },
    {
        model: "boulder-a",
        offset: [-3, -8.8],
        sink: 0.6,
        turn: 1.1,
        scale: [4, 3.6, 4],
    },
    {
        model: "boulder-e",
        offset: [3.2, -9],
        sink: 0.5,
        turn: 3.9,
        scale: [4.2, 4, 4.2],
    },
    {
        model: "boulder-b",
        offset: [-4.3, -3],
        sink: 0.4,
        turn: 0.7,
        scale: [4, 4.2, 4],
    },
    {
        model: "boulder-b",
        offset: [4.3, -3.2],
        sink: 0.4,
        turn: 3.5,
        scale: [4, 4.6, 4],
    },
    {
        model: "boulder-a",
        offset: [-3, -5.4],
        sink: 1.2,
        turn: 5.2,
        scale: [4.4, 5.2, 4.4],
    },
    {
        model: "boulder-e",
        offset: [3, -5.6],
        sink: 1.2,
        turn: 2.1,
        scale: [4.2, 5, 4.2],
    },
    {
        model: "boulder-e",
        offset: [-2.2, -7.6],
        sink: 0.6,
        turn: 0.35,
        scale: [3.8, 3, 3.8],
    },
    {
        model: "boulder-a",
        offset: [2.2, -7.6],
        sink: 0.6,
        turn: 4.1,
        scale: [3.6, 3.2, 3.6],
    },
    //  The hill's steep face either side, which the ground's cells
    //  draw as bare earth.
    {
        model: "boulder-e",
        offset: [-2.8, -6.4],
        sink: 0.5,
        turn: 1.9,
        scale: [2.8, 3.6, 2.8],
    },
    {
        model: "boulder-b",
        offset: [-6, -7.4],
        sink: 0.8,
        turn: 4.4,
        scale: [4, 4.2, 4],
    },
    {
        model: "boulder-a",
        offset: [2.8, -6.5],
        sink: 0.5,
        turn: 0.6,
        scale: [2.8, 3.8, 2.8],
    },
    {
        model: "boulder-e",
        offset: [6, -7.6],
        sink: 0.8,
        turn: 2.8,
        scale: [4, 4, 4],
    },
    //  The ledge the fall steps over, halfway down.
    {
        model: "boulder-a",
        offset: [0, -4.6],
        sink: 0.45,
        turn: 0.2,
        scale: [4.4, 6, 2],
    },
    {
        model: "boulder-b",
        offset: [-3.8, 1.1],
        sink: 0.3,
        turn: 1.3,
        scale: [2, 1.8, 2],
    },
    {
        model: "boulder-e",
        offset: [3.8, 1.3],
        sink: 0.3,
        turn: 2.6,
        scale: [1.8, 1.4, 1.8],
    },
    {
        model: "pebble",
        offset: [-3.2, -1.86],
        sink: 0.15,
        turn: 0.4,
        scale: [1.87, 1.12, 1.87],
    },
    {
        model: "pebble",
        offset: [-2.5, 0.79],
        sink: 0.15,
        turn: 1.7,
        scale: [1.53, 0.92, 1.53],
    },
    {
        model: "pebble",
        offset: [-1.12, 1.76],
        sink: 0.15,
        turn: 2.9,
        scale: [1.19, 0.71, 1.19],
    },
    {
        model: "pebble",
        offset: [0.85, 1.83],
        sink: 0.15,
        turn: 4.4,
        scale: [1.36, 0.82, 1.36],
    },
    {
        model: "pebble",
        offset: [2.3, 1.0],
        sink: 0.15,
        turn: 5.5,
        scale: [1.7, 1.02, 1.7],
    },
    {
        model: "pebble",
        offset: [3.2, -1.86],
        sink: 0.15,
        turn: 0.9,
        scale: [1.87, 1.12, 1.87],
    },
];

/** Lays the fall's boulders into the island's rocks, on the ground. */
export function layFallBoulders(ground: GroundSurface, rocks: Scatter) {
    for (const { model, offset, sink, turn, scale } of fallBoulders) {
        const x = waterfall.centre[0] + offset[0];
        const z = waterfall.centre[1] + offset[1];
        addPlacement(rocks, model, {
            position: [x, ground.readHeightAt({ x, z }) - sink, z],
            yawRadians: turn,
            scale,
            tint: hillFaceTint,
        });
    }
}

function Waterfall() {
    const world = useWorld();
    useFrame(() => {
        const hour = findTimeOfDay(world);
        if (hour === undefined) return;
        const { nightShare } = calculateDaylight(hour);
        fallGlow
            .copy(fallDayGlow)
            .multiplyScalar(1 - (1 - fallNightGlow) * nightShare);
    });
    return (
        <>
            <mesh geometry={upperFall}>
                <WaterfallMaterial
                    color="#56c4e4"
                    streakWidth={0.16}
                    streakLength={2.6}
                    topFoamHeight={0.7}
                    bottomFoamHeight={1.2}
                    material={glowFall}
                />
            </mesh>
            <mesh geometry={lowerFall}>
                <WaterfallMaterial
                    color="#56c4e4"
                    streakWidth={0.16}
                    streakLength={2.6}
                    topFoamHeight={1}
                    bottomFoamHeight={2}
                    material={glowFall}
                />
            </mesh>
            <mesh
                position={[poolCentre[0], poolSurface, poolCentre[1]]}
                rotation={[-Math.PI / 2, 0, 0]}
            >
                <planeGeometry args={[poolWidth, poolWidth]} />
                <WaterMaterial
                    round
                    color="#2fb3d6"
                    shallowColor="#7fe0ee"
                    rippleSize={0.4}
                />
            </mesh>
            <group
                position={[waterfallX, ledgeY, ledgeZ + ledgeOut / 2]}
                scale={ledgeSplashScale}
            >
                <Emitter effect={waterfallSplash} color={sprayColour} />
            </group>
            <group
                position={[waterfallX, poolSurface, fallFoot + 0.9]}
                scale={footSplashScale}
            >
                <Emitter effect={waterfallSplash} color={sprayColour} />
            </group>
            <group
                position={[waterfallX, poolSurface + 0.3, fallFoot + 0.9]}
                scale={footSplashScale}
            >
                <Emitter effect={waterfallMist} color={sprayColour} />
            </group>
        </>
    );
}

interface RisingPressProps {
    press: number;
    children: ReactNode;
}

/** A press's parts once it opens, risen with its hut when it opens while
 *  the page watches. */
function RisingPress({ press, children }: RisingPressProps) {
    const [x, z] = presses[press].centre;
    return (
        <RisingWhenOpen
            isOpen={isPressOpen(useJuicery(), press)}
            foot={[x, plateau, z]}
            group={`press-${press}`}
        >
            <TapSquash
                kind={TapKind.Press}
                index={press}
                foot={[x, plateau, z]}
                popCount={usePressUpgradeCount()}
            >
                {children}
            </TapSquash>
        </RisingWhenOpen>
    );
}

/** The presses' working parts and the waterfall, whose boulders the
 *  island's rocks draw. */
export function IslandStructures() {
    const juicery = useJuicery();
    return (
        <>
            {/*  A level 1 island stands no press yet. */}
            {presses.map(({ centre }, index) => (
                <RisingPress key={index} press={index}>
                    <ScatterBatches scatter={pressBatches[index]} />
                    <PressHandle press={index} />
                    <PressSpout centre={centre} />
                    <PressUpgradeParts press={index} />
                    <PressHoops
                        foot={[
                            centre[0],
                            plateau + vatStand,
                            centre[1] + vatSouth,
                        ]}
                    />
                </RisingPress>
            ))}
            <PressUpgradeMoment />
            {/*  The fall runs down the hill, which stands on the full
                 island alone. */}
            {readIslandLevel(juicery) >= fullIslandLevel && <Waterfall />}
        </>
    );
}
