import { Html } from "@react-three/drei";
import { useMemo } from "react";
import { Color, type BufferGeometry } from "three";
import {
    Bar,
    readUnixSeconds,
    readTrait,
    Text,
    useEntity,
    useWorldRead,
    Views,
} from "@spawnite/engine";
import { boatRows } from "../dock/boat";
import { IslandPicture } from "../hud/IslandPicture";
import {
    beachHutZone,
    customerPlaces,
    plateau,
    tastingStandSpot,
} from "../land/layout";
import {
    isRushOn,
    isStandOpen,
    isWaiting,
    readPatienceShare,
    RushTrait,
    StandTrait,
    type Customer,
    type Rush,
} from "../juice/stand";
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
import { TapSquash } from "./tapSquash";
import { TapKind } from "../controls/tap";

//  The tasting stand on the east sand, facing +z, the beach and the core
//  camera: a juice cart under a striped beach parasol, with three tasting
//  cups and a brass bell on its counter. From the core camera it reads by
//  the parasol, so the parasol is the largest thing on it; folded while the
//  stand rests. Over each customer at its place, its ask and its patience.
//  Behind the cart's west end stands the beach hut its customers change
//  in, striped as the parasol is, its curtained door to the south.

const cartPaint = new Color("#f3e6c8");
const trim = new Color("#ff7a5c");
const counterWood = new Color("#a8774a");
const wheelWood = new Color("#5c3a20");
const brass = new Color("#d9a53a");
const cupColours = ["#9bd13a", "#ff9f1c", "#f27fae"].map(
    (hex) => new Color(hex),
);

const counterTop = 0.98;
/** The parasol's pole, toward the cart's back corner so its canopy shades
 *  the counter. */
const pole: Point = [0.45, counterTop, -0.25];
const canopyRim = 2.45;
const canopyApex = 2.95;
const canopyRadius = 1.55;
const canopyPanels = 10;

/** A wheel standing in the cart's side at `x`: an eight-sided disc and a
 *  hub, facing across the cart. */
function addWheel(builder: Builder, x: number) {
    const centre: Point = [x, 0.34, 0];
    const sides = 8;
    for (let side = 0; side < sides; side++) {
        const from = (side / sides) * Math.PI * 2;
        const to = ((side + 1) / sides) * Math.PI * 2;
        addTriangle(builder, {
            corners: [
                centre,
                [x, 0.34 + Math.sin(from) * 0.34, Math.cos(from) * 0.34],
                [x, 0.34 + Math.sin(to) * 0.34, Math.cos(to) * 0.34],
            ],
            colour: wheelWood,
        });
    }
    addBox(builder, {
        foot: [x, 0.28, 0],
        size: [0.1, 0.12, 0.12],
        turn: 0,
        colour: brass,
    });
}

/** The parasol's canopy, open in coral and cream panels, or folded round
 *  its pole. */
function addCanopy(builder: Builder, isFolded: boolean) {
    const apex: Point = [pole[0], canopyApex, pole[2]];
    const radius = isFolded ? 0.16 : canopyRadius;
    const rim = isFolded ? counterTop + 0.9 : canopyRim;
    for (let panel = 0; panel < canopyPanels; panel++) {
        const from = (panel / canopyPanels) * Math.PI * 2;
        const to = ((panel + 1) / canopyPanels) * Math.PI * 2;
        const edge = (angle: number): Point => [
            pole[0] + Math.sin(angle) * radius,
            rim,
            pole[2] + Math.cos(angle) * radius,
        ];
        const colour = panel % 2 === 0 ? trim : cartPaint;
        addTriangle(builder, { corners: [apex, edge(from), edge(to)], colour });
        if (isFolded) continue;
        //  A scallop under each panel's edge.
        const middle = (from + to) / 2;
        addTriangle(builder, {
            corners: [
                edge(from),
                [
                    pole[0] + Math.sin(middle) * radius * 0.98,
                    rim - 0.16,
                    pole[2] + Math.cos(middle) * radius * 0.98,
                ],
                edge(to),
            ],
            colour,
        });
    }
}

const hutCurtain = new Color("#3fb8c4");
const hutRoof = new Color("#d9573f");
const bargeboard = new Color("#fffaf0");
/** The hut's middle, from the cart's foot. */
const hutX = beachHutZone.centre[0] - tastingStandSpot[0];
const hutZ = beachHutZone.centre[1] - tastingStandSpot[2];
const [hutWidth, hutDepth] = beachHutZone.size;
/** Its deck's top, a step above the sand, its walls' top and its ridge. */
const hutDeck = 0.14;
const hutEaves = 2.05;
const hutRidge = 2.75;
const hutBoard = 0.2;
const hutDoor = 0.72;
const hutOverhang = 0.16;

/** A wall of upright boards, coral and cream in turn, from `from` to `to`
 *  along x or z, leaving `gap` metres open at its middle for a door. */
function addBoards(
    builder: Builder,
    { along, at, from, to, gap }: BoardsOptions,
) {
    const count = Math.round((to - from) / hutBoard);
    const width = (to - from) / count;
    for (let board = 0; board < count; board++) {
        const middle = from + (board + 0.5) * width;
        if (Math.abs(middle) < gap / 2) continue;
        const colour = board % 2 === 0 ? trim : cartPaint;
        const size: [number, number, number] =
            along === "x"
                ? [width, hutEaves - hutDeck, 0.06]
                : [0.06, hutEaves - hutDeck, width];
        const foot: Point =
            along === "x"
                ? [hutX + middle, hutDeck, hutZ + at]
                : [hutX + at, hutDeck, hutZ + middle];
        addBox(builder, { foot, size, turn: 0, colour });
    }
}

interface BoardsOptions {
    along: "x" | "z";
    /** The wall's place across, from the hut's middle. */
    at: number;
    from: number;
    to: number;
    gap: number;
}

/** The beach hut: a plank deck, striped board walls, a gable roof whose
 *  pointed end faces the camera, a curtain split down the door and a
 *  pennant on the ridge. */
function addHut(builder: Builder) {
    const halfWidth = hutWidth / 2;
    const halfDepth = hutDepth / 2;
    addBox(builder, {
        foot: [hutX, -0.1, hutZ + 0.1],
        size: [hutWidth + 0.2, hutDeck + 0.1, hutDepth + 0.4],
        turn: 0,
        colour: counterWood,
    });
    const walls = { from: -halfWidth, to: halfWidth };
    addBoards(builder, { along: "x", at: halfDepth, gap: hutDoor, ...walls });
    addBoards(builder, { along: "x", at: -halfDepth, gap: 0, ...walls });
    const sides = { from: -halfDepth, to: halfDepth, gap: 0 };
    addBoards(builder, { along: "z", at: -halfWidth, ...sides });
    addBoards(builder, { along: "z", at: halfWidth, ...sides });
    //  The board over the door, up to the gable, the lintel under it, and
    //  the door's frame.
    addBox(builder, {
        foot: [hutX, 1.85, hutZ + halfDepth],
        size: [hutDoor + 0.08, hutEaves - 1.85, 0.06],
        turn: 0,
        colour: cartPaint,
    });
    addBox(builder, {
        foot: [hutX, 1.85, hutZ + halfDepth + 0.04],
        size: [hutDoor + 0.16, 0.12, 0.06],
        turn: 0,
        colour: counterWood,
    });
    for (const side of [-1, 1])
        addBox(builder, {
            foot: [
                hutX + side * (hutDoor / 2 + 0.04),
                hutDeck,
                hutZ + halfDepth + 0.04,
            ],
            size: [0.08, 1.75 - hutDeck, 0.06],
            turn: 0,
            colour: counterWood,
        });
    //  The curtain's two halves, overlapping down the middle and to the
    //  lintel, so nothing inside shows until a customer pushes through;
    //  the east half hangs a little in front.
    for (const side of [-1, 1]) {
        const inner = -side * 0.05;
        const outer = side * (hutDoor / 2 + 0.04);
        const front = hutZ + halfDepth + (side > 0 ? 0.03 : 0.015);
        addQuad(builder, {
            corners: [
                [hutX + inner, 1.9, front],
                [hutX + outer, 1.9, front],
                [hutX + outer, hutDeck + 0.04, front + 0.02],
                [hutX + inner, hutDeck + 0.04, front + 0.02],
            ],
            colour: hutCurtain,
        });
    }
    //  The gable roof, its ridge from front to back, so the camera, which
    //  looks from the south, sees the hut's pointed front.
    const eaveX = halfWidth + hutOverhang;
    const eaveZ = halfDepth + hutOverhang;
    const drop = (hutRidge - hutEaves) * (hutOverhang / halfWidth);
    for (const side of [-1, 1])
        addQuad(builder, {
            corners: [
                [hutX, hutRidge, hutZ - eaveZ],
                [hutX, hutRidge, hutZ + eaveZ],
                [hutX + side * eaveX, hutEaves - drop, hutZ + eaveZ],
                [hutX + side * eaveX, hutEaves - drop, hutZ - eaveZ],
            ],
            colour: hutRoof,
        });
    //  The gables, cream, and white bargeboards along the front one's
    //  edges.
    for (const end of [-1, 1])
        addTriangle(builder, {
            corners: [
                [hutX - halfWidth, hutEaves, hutZ + end * halfDepth],
                [hutX + halfWidth, hutEaves, hutZ + end * halfDepth],
                [hutX, hutRidge, hutZ + end * halfDepth],
            ],
            colour: cartPaint,
        });
    const front = hutZ + eaveZ + 0.01;
    for (const side of [-1, 1])
        addQuad(builder, {
            corners: [
                [hutX, hutRidge + 0.06, front],
                [hutX + side * eaveX, hutEaves - drop + 0.06, front],
                [hutX + side * eaveX, hutEaves - drop - 0.08, front],
                [hutX, hutRidge - 0.08, front],
            ],
            colour: bargeboard,
        });
    //  A pennant on a short pole at the front of the ridge.
    const peak: Point = [hutX, hutRidge, hutZ + halfDepth];
    addPost(builder, { foot: peak, height: 0.5, radius: 0.025 });
    addTriangle(builder, {
        corners: [
            [peak[0], peak[1] + 0.5, peak[2]],
            [peak[0], peak[1] + 0.3, peak[2]],
            [peak[0] + 0.45, peak[1] + 0.4, peak[2] + 0.02],
        ],
        colour: trim,
    });
}

function buildCart(isFolded: boolean) {
    const builder: Builder = { positions: [], colours: [] };
    //  The cart's body on its wheels, its coral band, and the counter.
    addBox(builder, {
        foot: [0, 0.3, 0],
        size: [1.6, counterTop - 0.36, 0.8],
        turn: 0,
        colour: cartPaint,
    });
    addBox(builder, {
        foot: [0, 0.52, 0.41],
        size: [1.62, 0.22, 0.03],
        turn: 0,
        colour: trim,
    });
    addBox(builder, {
        foot: [0, counterTop - 0.06, 0.05],
        size: [1.85, 0.06, 1.0],
        turn: 0,
        colour: counterWood,
    });
    addWheel(builder, -0.84);
    addWheel(builder, 0.84);
    //  The handle at its back, and a leg it rests on.
    addPost(builder, { foot: [-0.6, 0, -0.42], height: 0.3, radius: 0.04 });
    addPost(builder, { foot: [0.6, 0, -0.42], height: 0.3, radius: 0.04 });

    //  The parasol's pole and canopy.
    addPost(builder, {
        foot: pole,
        height: canopyApex - counterTop,
        radius: 0.04,
    });
    addCanopy(builder, isFolded);

    //  Three tasting cups along the counter's front, and the bell.
    cupColours.forEach((colour, index) =>
        addLathe(builder, {
            outline: [
                [0.07, 0],
                [0.09, 0.16],
                [0.075, 0.16],
                [0, 0.12],
            ],
            segments: 7,
            at: [-0.62 + index * 0.26, counterTop, 0.3],
            colourAt: () => colour,
        }),
    );
    addLathe(builder, {
        outline: [
            [0.13, 0],
            [0.11, 0.06],
            [0.06, 0.15],
            [0.02, 0.19],
            [0, 0.2],
        ],
        segments: 8,
        at: [0.62, counterTop, 0.28],
        colourAt: () => brass,
    });
    addHut(builder);
    return finishGeometry(builder);
}

const carts = new Map<boolean, BufferGeometry>();

function readCart(isFolded: boolean) {
    let cart = carts.get(isFolded);
    if (!cart) {
        cart = buildCart(isFolded);
        carts.set(isFolded, cart);
    }
    return cart;
}

/** What the stand shows: nothing before it opens, the parasol open while
 *  its bell rings or a rush runs, and folded while it rests. */
enum CartState {
    Closed = "closed",
    Open = "open",
    Folded = "folded",
}

/** The stand's cart, as a child of its entity. */
export function TastingStandView() {
    const entity = useEntity();
    const state = useWorldRead((world) => {
        if (!isStandOpen(world)) return CartState.Closed;
        const stand = readTrait(entity, StandTrait);
        if (isRushOn(readTrait(entity, RushTrait))) return CartState.Open;
        return stand && readUnixSeconds(world) < stand.readyAtSeconds
            ? CartState.Folded
            : CartState.Open;
    });
    const geometry = useMemo(
        () =>
            state === CartState.Closed
                ? null
                : readCart(state === CartState.Folded),
        [state],
    );
    if (!geometry) return null;
    return (
        <Views>
            <TapSquash kind={TapKind.Stand} index={0} foot={[0, 0, 0]}>
                <mesh
                    name="tasting-stand"
                    geometry={geometry}
                    material={woodworkMaterial}
                    castShadow
                    receiveShadow
                />
            </TapSquash>
            <CustomerMarks />
        </Views>
    );
}

/** Metres over a place's sand, clear of a customer's head. */
const markHeight = 2.25;
/** Patience steps a bar is drawn in, so a page draws it again about once a
 *  second rather than every frame. */
const barSteps = 40;

/** The marks' size with the camera's distance, as drei's Html scales it:
 *  about the HUD's own size from the work camera, and small enough from
 *  the camera over the island that the three never overlap. */
const markScale = 15;

/** Seconds a tip's mark shows over the place a customer left. */
const tipMarkSeconds = 2;

/** A mark for a customer at its place: its ask and its patience left, in
 *  `barSteps`, while it waits, or the tip it gave as it was served. */
interface MarkState {
    id: number;
    place: number;
    ask: number;
    patience: number;
    tip: number;
}

function readMark(rush: Rush, customer: Customer, now: number) {
    const { id, place, ask, leftAtSeconds, tip } = customer;
    if (leftAtSeconds !== null)
        return tip > 0 && now < leftAtSeconds + tipMarkSeconds
            ? { id, place, ask, patience: 0, tip }
            : null;
    if (!isWaiting(customer, now)) return null;
    const share = readPatienceShare(rush, customer, now);
    return { id, place, ask, patience: Math.ceil(share * barSteps), tip: 0 };
}

/** The marks over the customers at the stand, in the world's frame: the
 *  cart's entity stands at the stand's spot, so each is placed from it. */
function CustomerMarks() {
    const entity = useEntity();
    const marks = useWorldRead((world): MarkState[] => {
        const rush = readTrait(entity, RushTrait);
        if (!rush) return [];
        const now = readUnixSeconds(world);
        return rush.customers.flatMap((customer) => {
            const mark = readMark(rush, customer, now);
            return mark ? [mark] : [];
        });
    });
    return marks.map((mark) => <CustomerMark key={mark.id} {...mark} />);
}

/** The bar's colour: green, amber under half, red under a quarter. */
function readMoodClass(patience: number) {
    if (patience * 4 <= barSteps) return "island-ask-red";
    return patience * 2 <= barSteps ? "island-ask-amber" : "";
}

function CustomerMark({ place, ask, patience, tip }: MarkState) {
    const [x, z] = customerPlaces[place];
    const position: Point = [
        x - tastingStandSpot[0],
        plateau + markHeight - tastingStandSpot[1],
        z - tastingStandSpot[2],
    ];
    const row = boatRows[ask];
    return (
        <Html
            position={position}
            center
            distanceFactor={markScale}
            zIndexRange={[10, 0]}
        >
            {tip > 0 ? (
                <Text as="span" className="island-snooze island-pop">
                    {`+${tip} tip`}
                </Text>
            ) : (
                <Text as="div" className="island-ask island-pop">
                    <IslandPicture
                        picture={row.picture}
                        label={row.label}
                        className="size-[2.2em]"
                    />
                    <Bar
                        label={`Patience for ${row.label}`}
                        value={patience}
                        maximum={barSteps}
                        classNames={{
                            track: "island-ask-track",
                            fill: `island-ask-fill ${readMoodClass(patience)}`,
                        }}
                    />
                </Text>
            )}
        </Html>
    );
}
