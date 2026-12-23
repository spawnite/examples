import {
    box,
    castShape,
    findNavMeshPoint,
    overlapShape,
    QueryCharacters,
    RigidBodyType,
    type World,
} from "@spawnite/engine";
import {
    createQuery,
    findMapObject,
    MapObjectTrait,
    readEach,
    readGameSeconds,
    TransformTrait,
    type Entity,
} from "@spawnite/engine/core";
import { type Camera, Euler, Quaternion, Vector3 } from "three";
import { measureTree, tree } from "../kits/diorama-village";

//  ponytail: the colliders stand in for what a prop draws, widened by
//  `drawnReach`, so a board drawn further past its collider can still cover
//  the dog. A map's tree is read by its crown, since its trunk alone is
//  solid, but a tree the player chops is not: the kit exports no look of
//  its. Lifted by an engine read of what the camera sees of a point, as
//  spawnite play see reads it on a page.

/** Metres the seated or running dog stands across and high as drawn, and
 *  the metres its body starts above its floor, clear of the ground. */
const dogBody = { across: 0.9, high: 0.9, lift: 0.1 };
/** Metres above its floor the card's sweep starts: at its paws, which
 *  stand on the floor, clear of the ground under them. */
const pawLift = 0.02;
/** Metres a prop draws past its collider on either side, such as a
 *  signpost's board past its post or a fence's rail. */
const drawnReach = 0.6;
/** Metres toward the camera a solid still covers the dog from: past the
 *  play camera's eye, 20 m off. */
const sightMetres = 20;
/** Metres the card keeps short of the solid it meets. */
const keepOff = 0.05;
/** Metres a card that starts inside a solid may be drawn, level, back
 *  from the camera or toward it, out of the solid: room for a side-on
 *  card whose nose and leaning head start deep in a low prop. */
const maxExitDistance = 1.5;
/** Metres the card's boxes stand through, along the way it faces. */
const cardDepth = 0.1;
/** Metres above its floor the dog's body is checked for a solid it
 *  stands in, clear of ground that rises beside it. */
const standLift = 0.25;
/** Metres above its floor a leaping frame's ears reach up the card, the
 *  top of the boxes that read and move a card out of a solid. */
const cardTop = dogBody.lift + dogBody.high + 0.15;
/** Metres an exit's box stands, from the paws to the card's top, so an
 *  exit clears what its landing is checked against. */
const exitingHigh = cardTop - pawLift;

const solids = [RigidBodyType.Fixed];
type Shape = ReturnType<typeof box>;
/** The drawn body's boxes by the metres they span across: the swept
 *  one, the one checked where the dog stands, and the one an exit sweeps. */
const bodyShapes = new Map<
    number,
    { swept: Shape; standing: Shape; exiting: Shape }
>();
const sightShape = box({
    size: [dogBody.across + drawnReach * 2, dogBody.high, cardDepth],
});
//  Scratch, so a frame makes nothing.
const from = new Vector3();
const way = new Vector3();
const level = new Vector3();
const roomEnd = new Vector3();
const exitWay = new Vector3();
const clearMove = new Vector3();
const pulled = new Vector3();
/** The solids the card stands in, read where it starts inside one. */
const standingIn: Entity[] = [];
/** The solids the card would stand in where an exit draws it. */
const landingIn: Entity[] = [];
const turn = new Quaternion();
const facing = new Euler(0, 0, 0, "YXZ");
const up = new Vector3(0, 1, 0);
/** Up the card as `turn` stands it, and the metres a leaning card's box
 *  is raised so its lowest edge stands at its lift. */
const cardUp = new Vector3();
let leanLift = 0;
/** The last card's move, kept while the dog and the camera stand still,
 *  so a waiting dog's card costs no query. One dog is drawn at a time. */
const lastPull = {
    world: null as World | null,
    place: new Vector3(Infinity, 0, 0),
    eye: new Vector3(),
    back: new Vector3(),
    across: 0,
    metres: 0,
    move: new Vector3(),
};

/** The dog's place, the way and metres a sweep of its body goes, the way
 *  a camera looks back at its card, the box it sweeps and its metres
 *  high, the metres above the floor it starts and the solids it passes
 *  through. */
interface SweepOptions {
    place: Vector3;
    toward: Vector3;
    back: Vector3;
    metres: number;
    shape: Shape;
    high?: number;
    lift: number;
    ignore?: readonly Entity[];
    leaning?: boolean;
}

//  The card is drawn in the camera's plane, so a camera that looks down
//  leans its top away from the eye. Where it starts inside a solid, it is
//  read and moved out leaning, so its head clears a low prop it leans
//  into. Its sweeps toward the eye stand upright: leaning moves its top
//  away from what stands in front, so the upright box is the wider.
/** Turns `turn` about the vertical to face a camera looking back along
 *  `back`, as the card is drawn, leaning back with the camera's pitch
 *  where `leaning`, and sets `cardUp` and `leanLift`. Turned toward the
 *  eye instead, a dog off the view's middle would sweep a box its card's
 *  ends lead toward the camera. */
function turnToCamera(back: Vector3, leaning = false) {
    const rise = leaning ? back.y / back.length() : 0;
    facing.set(-Math.asin(rise), Math.atan2(back.x, back.z), 0);
    turn.setFromEuler(facing);
    cardUp.copy(up).applyQuaternion(turn);
    leanLift = (cardDepth / 2) * rise;
}

/** The first solid the dog's body at `place` meets moving `metres` along
 *  `toward`, turned to face the camera as its card does. */
function sweepBody(
    world: World,
    {
        place,
        toward,
        back,
        metres,
        shape,
        high = dogBody.high,
        lift,
        ignore,
        leaning,
    }: SweepOptions,
) {
    way.copy(toward).normalize();
    turnToCamera(back, leaning);
    from.copy(cardUp)
        .multiplyScalar(lift + high / 2)
        .add(place);
    from.y += leanLift;
    return castShape(world, {
        shape,
        from,
        rotation: turn,
        direction: way,
        maxDistance: metres,
        ignore,
        characters: QueryCharacters.Exclude,
        bodyTypes: solids,
        asEntity: null,
    });
}

/** The dog's place and the way a camera looks back at it from what it
 *  frames toward its eye. */
export interface DogSightOptions {
    place: Vector3;
    back: Vector3;
}

type MeasuredTree = ReturnType<typeof measureTree>;
/** A tree on the map: its foot, and its trunk and crown as its view draws
 *  them. */
interface StandingTree {
    foot: Vector3;
    measured: MeasuredTree;
}
const mapTrees = createQuery(MapObjectTrait, TransformTrait);
/** Each map tree's measure, by the fields its entry holds, so a look at
 *  the dog measures none twice. */
const measuredTrees = new WeakMap<
    object,
    { seed: number; measured: MeasuredTree }
>();
/** The map's trees as last read, kept for the moment they were read at, so
 *  a search over many spots reads them once. */
const lastTrees = {
    world: null as World | null,
    seconds: -1,
    trees: [] as StandingTree[],
};

/** The trees standing on the map now. */
function readStandingTrees(world: World) {
    const seconds = readGameSeconds(world);
    if (lastTrees.world === world && lastTrees.seconds === seconds)
        return lastTrees.trees;
    lastTrees.world = world;
    lastTrees.seconds = seconds;
    lastTrees.trees = [];
    readEach(world, mapTrees, ([, { position }], entity) => {
        const placed = findMapObject(entity, tree);
        if (!placed) return;
        const { fields, seed } = placed;
        let known = measuredTrees.get(fields);
        if (known?.seed !== seed) {
            known = { seed, measured: measureTree(fields, seed) };
            measuredTrees.set(fields, known);
        }
        lastTrees.trees.push({
            foot: new Vector3().copy(position),
            measured: known.measured,
        });
    });
    return lastTrees.trees;
}

/** Metres `measured`'s crown reaches out from its trunk at `height` metres
 *  up it, or none where it has no crown there. */
function readCrownReach({ tiers, crown }: MeasuredTree, height: number) {
    if (tiers.length === 0)
        return Math.sqrt(
            Math.max(crown.radius ** 2 - (height - crown.center[1]) ** 2, 0),
        );
    let reach = 0;
    for (const tier of tiers) {
        const share = (height - tier.base) / tier.height;
        if (share >= 0 && share <= 1)
            reach = Math.max(reach, tier.radius * (1 - share));
    }
    return reach;
}

/** Metres between two looks along the sight line through a crown, fine
 *  enough for a pine tier's thin rim, and the metres up the dog's drawn
 *  card the lines start from. */
const crownLook = {
    step: 0.15,
    ups: [dogBody.lift, cardTop / 2, cardTop],
};

/** Whether the crown of a tree on the map stands between the dog at
 *  `place` and a camera looking back along `back`. */
export function isBehindCrown(world: World, { place, back }: DogSightOptions) {
    const run = Math.hypot(back.x, back.z);
    const slope = back.y / run;
    //  The card leans back with the camera, so a point up it stands on the
    //  sight line of one higher over the dog's floor.
    const lean = Math.hypot(1, slope);
    for (const { foot, measured } of readStandingTrees(world)) {
        const { radius } = measured.crown;
        const east = foot.x - place.x;
        const south = foot.z - place.z;
        //  Metres toward the camera, and off to the side of the sight line
        //  past the dog's own half.
        const along = (east * back.x + south * back.z) / run;
        const aside = Math.max(
            Math.abs(east * back.z - south * back.x) / run - dogBody.across / 2,
            0,
        );
        if (along < -radius || along > sightMetres || aside >= radius) continue;
        const end = along + radius;
        for (
            let gone = Math.max(along - radius, 0);
            gone <= end;
            gone += crownLook.step
        ) {
            const off = Math.hypot(along - gone, aside);
            const rise = place.y - foot.y + gone * slope;
            for (const up of crownLook.ups)
                if (off < readCrownReach(measured, rise + up * lean))
                    return true;
        }
    }
    return false;
}

/** Whether a solid or a tree's crown stands between the dog at `place` and
 *  a camera looking back along `back`, or the dog stands inside a solid: a
 *  sign, a post, a crate, a trunk. */
export function isDogHidden(world: World, { place, back }: DogSightOptions) {
    return (
        isBehindCrown(world, { place, back }) ||
        !!sweepBody(world, {
            place,
            toward: back,
            back,
            metres: sightMetres,
            shape: sightShape,
            lift: dogBody.lift,
        })
    );
}

const framePoint = new Vector3();

/** Whether the dog's drawn body at `place`, from its paws to the top of its
 *  back, stands whole inside the frame `camera` draws. */
export function isDogInFrame(place: Vector3, camera: Camera) {
    //  The card stands in the camera's plane, so its sides and its top run
    //  along the camera's own right and up.
    for (const side of [-1, 1])
        for (const high of [0, dogBody.lift + dogBody.high]) {
            const { x, y, z } = framePoint
                .set((side * dogBody.across) / 2, high, 0)
                .applyQuaternion(camera.quaternion)
                .add(place)
                .project(camera);
            if (Math.abs(x) > 1 || Math.abs(y) > 1 || z > 1) return false;
        }
    return true;
}

/** The dog's place, the way a camera looks back at it, the most metres
 *  its card is drawn toward the camera, and the metres its drawn frame
 *  spans across. */
interface CardMoveOptions {
    place: Vector3;
    back: Vector3;
    metres: number;
    across: number;
}

/** The dog's place, the way a camera looks back at it, the box checked
 *  where it stands, whether the box leans as the card's head does, and
 *  the list the solids go in. */
interface StandingOptions {
    place: Vector3;
    back: Vector3;
    shape: Shape;
    leaning: boolean;
    into: Entity[];
}

/** Adds to `into` each solid the card's body at `place` stands in, read
 *  upright or leaning. */
function addStandingIn(
    world: World,
    { place, back, shape, leaning, into }: StandingOptions,
) {
    turnToCamera(back, leaning);
    from.copy(cardUp)
        .multiplyScalar((standLift + cardTop) / 2)
        .add(place);
    for (const { entity } of overlapShape(world, {
        shape,
        position: from,
        rotation: turn,
        characters: QueryCharacters.Exclude,
        bodyTypes: solids,
        asEntity: null,
    }))
        if (!into.includes(entity)) into.push(entity);
}

/** Sets `move` to the card's move from `place` along `way`, toward the
 *  eye: `metres`, or short of the solid its body, its paws at `place`,
 *  would meet. Where it starts inside one, level, out of it by the shorter
 *  way, back from the eye or toward it. True where it moves the whole `metres`. */
function measureCardMove(
    world: World,
    move: Vector3,
    { place, back, metres, across }: CardMoveOptions,
) {
    let shapes = bodyShapes.get(across);
    if (!shapes) {
        const standingHigh = cardTop - standLift;
        shapes = {
            swept: box({ size: [across, dogBody.high, cardDepth] }),
            standing: box({ size: [across, standingHigh, cardDepth] }),
            exiting: box({ size: [across, exitingHigh, cardDepth] }),
        };
        bodyShapes.set(across, shapes);
    }
    const { swept: shape, standing, exiting } = shapes;
    move.set(0, 0, 0);
    level.set(way.x, 0, way.z).normalize();
    //  The sweep passes through a solid it starts in where its move leads
    //  out, so a start inside one is read on its own, upright, as its
    //  lower body stands.
    standingIn.length = 0;
    addStandingIn(world, {
        place,
        back,
        shape: standing,
        leaning: false,
        into: standingIn,
    });
    if (standingIn.length === 0) {
        const hit = sweepBody(world, {
            place,
            toward: way,
            back,
            metres,
            shape,
            lift: pawLift,
        });
        move.copy(way).multiplyScalar(
            hit ? Math.max(hit.distance - keepOff, 0) : metres,
        );
        //  Drawn there, its head leans: where that stands in a solid, the
        //  card moves out from where the dog stands instead.
        pulled.copy(place).add(move);
        addStandingIn(world, {
            place: pulled,
            back,
            shape: standing,
            leaning: true,
            into: standingIn,
        });
        if (standingIn.length === 0) return !hit;
        move.set(0, 0, 0);
    }
    addStandingIn(world, {
        place,
        back,
        shape: standing,
        leaning: true,
        into: standingIn,
    });
    //  Out by the shorter way, back from the eye or toward it, so a card
    //  whose end pokes into a low prop's near side, such as a heap of
    //  presents, clears that side rather than jumping behind the prop.
    const backward = measureExit(world, {
        place,
        toward: -1,
        back,
        shape: exiting,
    });
    const forward = measureExit(world, {
        place,
        toward: 1,
        back,
        shape: exiting,
    });
    const isBackwardFirst = Math.abs(backward) <= Math.abs(forward);
    const first = isBackwardFirst ? backward : forward;
    const second = isBackwardFirst ? forward : backward;
    //  Neither clear, it stays where it stands.
    if (isLandingClear(world, { place, back, shape: standing, exit: first }))
        move.copy(level).multiplyScalar(first);
    else if (
        isLandingClear(world, { place, back, shape: standing, exit: second })
    )
        move.copy(level).multiplyScalar(second);
    return false;
}

/** The dog's place, the way a camera looks back at it, the box checked
 *  where it stands, and an exit's metres along `level`. */
interface LandingOptions {
    place: Vector3;
    back: Vector3;
    shape: Shape;
    exit: number;
}

/** Whether `exit` draws the leaning card where it stands in no solid: a
 *  sweep clears the box it swept, and the card's head reaches past it. */
function isLandingClear(
    world: World,
    { place, back, shape, exit }: LandingOptions,
) {
    if (!Number.isFinite(exit)) return false;
    pulled.copy(level).multiplyScalar(exit).add(place);
    landingIn.length = 0;
    addStandingIn(world, {
        place: pulled,
        back,
        shape,
        leaning: true,
        into: landingIn,
    });
    return landingIn.length === 0;
}

/** The card's place, `-1` back from the eye or `1` toward it, the way a
 *  camera looks back at it, and the box it sweeps. */
interface ExitOptions {
    place: Vector3;
    toward: 1 | -1;
    back: Vector3;
    shape: Shape;
}

/** Metres along `level` the card at `place`, inside `standingIn`, moves
 *  `toward` the eye or back from it to clear them, signed as the move,
 *  short of any other solid: infinite where they reach past its room. */
function measureExit(
    world: World,
    { place, toward, back, shape }: ExitOptions,
) {
    //  The room that way first, through the solids it stands in, so a
    //  second solid within `maxExitDistance`, such as a sign beside a
    //  bench's end, leaves the move its room short of it.
    const wall = sweepBody(world, {
        place,
        toward: exitWay.copy(level).multiplyScalar(toward),
        back,
        metres: maxExitDistance,
        shape,
        high: exitingHigh,
        lift: pawLift,
        ignore: standingIn,
        leaning: true,
    });
    const room = wall ? Math.max(wall.distance - keepOff, 0) : maxExitDistance;
    //  Then from the room's end back toward the card, to the side of the
    //  solids it stands in.
    roomEnd.copy(place).addScaledVector(level, toward * room);
    const clear = sweepBody(world, {
        place: roomEnd,
        toward: exitWay.copy(level).multiplyScalar(-toward),
        back,
        metres: room,
        shape,
        high: exitingHigh,
        lift: pawLift,
        leaning: true,
    });
    return clear && clear.distance > 0
        ? toward * (room - clear.distance + keepOff)
        : Infinity;
}

/** The dog's place, the camera's eye and the way it looks back, the most
 *  metres its card is drawn toward the eye, and the metres its drawn frame
 *  spans across. */
export interface CardPullOptions extends CardMoveOptions {
    eye: Vector3;
}

/** Draws the dog's card at `at` toward the camera's `eye` by `metres`, or
 *  short of the solid its body, its paws at `place`, would meet. Where it
 *  starts inside one, it draws it out, level, by the shorter way, back
 *  from the eye or toward it. */
export function pullDogCard(
    world: World,
    at: Vector3,
    { place, eye, back, metres, across }: CardPullOptions,
) {
    const last = lastPull;
    if (
        last.world !== world ||
        !last.place.equals(place) ||
        !last.eye.equals(eye) ||
        !last.back.equals(back) ||
        last.across !== across ||
        last.metres !== metres
    ) {
        way.subVectors(eye, place).normalize();
        measureCardMove(world, last.move, { place, back, metres, across });
        last.world = world;
        last.place.copy(place);
        last.eye.copy(eye);
        last.back.copy(back);
        last.across = across;
        last.metres = metres;
    }
    at.add(last.move);
}

/** Where the dog waits, a camera looking back along `back`, and the card
 *  it draws there. */
export type CardClearOptions = CardMoveOptions;

/** Whether a card `across` metres wide at `place` is drawn the whole
 *  `metres` toward a camera looking back along `back`, meeting no solid on
 *  the way and standing in none, so a dog waiting there needs no clamp. */
export function isCardClear(
    world: World,
    { place, back, metres, across }: CardClearOptions,
) {
    way.copy(back).normalize();
    return measureCardMove(world, clearMove, { place, back, metres, across });
}

/** Metres the player's character is drawn across either side of its feet
 *  and high, and the metres kept clear between it and the dog drawn
 *  beside it. */
const farmerDrawn = { halfAcross: 0.3, high: 1.9, gap: 0.2 };

/** The player's feet, the camera, the metres the dog's drawn frame spans
 *  across, and the most metres its card is drawn toward the camera. */
export interface BesideOptions {
    feet: Vector3;
    camera: Camera;
    across: number;
    pull: number;
}

const screenRight = new Vector3();
const screenUp = new Vector3();
const offset = new Vector3();
const beside = new Vector3();
const cameraBack = new Vector3();

/** Where `place` stands on the screen from `feet`, in metres: across,
 *  along the camera's level right, and up its view. */
function readOnScreen(place: Vector3, feet: Vector3) {
    offset.subVectors(place, feet);
    return { across: offset.dot(screenRight), up: offset.dot(screenUp) };
}

/** Whether the dog drawn `across` metres wide at `place` covers the
 *  player's character drawn at `feet`, or stands drawn under it. */
function isOverFarmer(place: Vector3, feet: Vector3, across: number) {
    const onScreen = readOnScreen(place, feet);
    const rise = screenUp.y;
    return (
        Math.abs(onScreen.across) <
            farmerDrawn.halfAcross + across / 2 + farmerDrawn.gap &&
        onScreen.up < farmerDrawn.high * rise &&
        onScreen.up + (dogBody.lift + dogBody.high) * rise > 0
    );
}

//  Stardew Valley's and Animal Crossing's followers keep a step to the
//  side of the player, never drawn over them. The play camera looks down
//  at a low pitch, so a spot a few metres straight ahead is drawn over the
//  player's head.
/** Moves `place`, a spot the dog takes by the player, sideways on the
 *  screen to beside the player's character where the dog drawn there would
 *  cover it, onto the navmesh with room for its card: to the side it
 *  leans, else the other. False where it covers the player and neither side
 *  has room, so it stays. */
export function keepBesidePlayer(
    world: World,
    place: Vector3,
    { feet, camera, across, pull }: BesideOptions,
) {
    screenRight.setFromMatrixColumn(camera.matrixWorld, 0).setY(0).normalize();
    screenUp.setFromMatrixColumn(camera.matrixWorld, 1);
    cameraBack.setFromMatrixColumn(camera.matrixWorld, 2);
    if (!isOverFarmer(place, feet, across)) return true;
    const { across: now } = readOnScreen(place, feet);
    const side = now < 0 ? -1 : 1;
    const clear = farmerDrawn.halfAcross + across / 2 + farmerDrawn.gap;
    for (const way of [side, -side]) {
        beside.copy(place).addScaledVector(screenRight, way * clear - now);
        if (isBesideClear(world, feet, { across, pull })) {
            place.copy(beside);
            return true;
        }
    }
    return false;
}

/** The metres the dog's drawn frame spans across, and the most metres its
 *  card is drawn toward the camera. */
type BesideClearOptions = Pick<BesideOptions, "across" | "pull">;

/** Whether `beside`, moved onto the navmesh, is a spot the dog drawn there
 *  leaves the player's character at `feet` uncovered, with room for its
 *  card. Reads the camera `keepBesidePlayer` or `standBesidePlayer` set. */
function isBesideClear(
    world: World,
    feet: Vector3,
    { across, pull }: BesideClearOptions,
) {
    const { point } = findNavMeshPoint(world, beside, { maxDistance: 0.3 });
    return (
        !!point &&
        !isOverFarmer(beside.copy(point), feet, across) &&
        isCardClear(world, {
            place: beside,
            back: cameraBack,
            metres: pull,
            across,
        })
    );
}

/** What `standBesidePlayer` takes: `keepBesidePlayer`'s, and the point
 *  whose side of the player the dog takes, such as its goal. */
export interface StandBesideOptions extends BesideOptions {
    toward: Vector3;
}

/** Metres across the screen from the player's feet within which a point
 *  reads as straight above or below them, on neither side. */
const besideTie = 0.5;
/** The share of the dog's drawn length its middle keeps inside the view's
 *  edge, so most of it, and the point its line hangs from, stays seen. */
const inViewShare = 0.25;

const viewPoint = new Vector3();
const viewMiddle = new Vector3();

/** Metres from `feet` along the screen's right, toward `side`, to the
 *  view's edge, at the dog's feet and at the top of its body, where its
 *  line hangs. Level and across the view, a metre moves the point by the
 *  same share of the screen all the way out. */
function readMostAcross(feet: Vector3, side: number, camera: Camera) {
    let most = Infinity;
    for (const up of [0, dogBody.lift + dogBody.high]) {
        viewPoint.set(feet.x, feet.y + up, feet.z);
        const middle = viewMiddle.copy(viewPoint).project(camera).x;
        const reach = viewPoint
            .addScaledVector(screenRight, side)
            .project(camera).x;
        const perMetre = (reach - middle) * side;
        if (perMetre > 0) most = Math.min(most, (1 - middle * side) / perMetre);
    }
    return most;
}

//  A bubble stands centred over its speaker. With the dog in front of or
//  behind the player on the screen, its bubble rose over the player's
//  character, as Stardew Valley's and Animal Crossing's never do. Level
//  with the player and a whole dog's length past the character's edge,
//  a bubble as wide as the dog keeps beside the character's head.
// ponytail: the bubble's width is the kit's, in CSS pixels, so the dog's
// length stands in for it. Zoomed far out, a wide line can still reach
// the character's column, where the kit's Saying rises over its head. A
// bubble that hangs to its speaker's outer side would lift that ceiling.
/** Moves `place` to where the dog stands come back to the player: beside
 *  the player's character on the screen, level with it, on the side of
 *  `toward`, or of the dog where `toward` stands straight above or below
 *  the player, else the other side, onto the navmesh with room for its
 *  card, inside the camera's view and seen past every solid. False where
 *  neither side is, so `place` stays. */
export function standBesidePlayer(
    world: World,
    place: Vector3,
    { feet, camera, across, pull, toward }: StandBesideOptions,
) {
    screenRight.setFromMatrixColumn(camera.matrixWorld, 0).setY(0).normalize();
    screenUp.setFromMatrixColumn(camera.matrixWorld, 1);
    cameraBack.setFromMatrixColumn(camera.matrixWorld, 2);
    const goalSide = readOnScreen(toward, feet).across;
    const side =
        Math.abs(goalSide) >= besideTie
            ? Math.sign(goalSide)
            : readOnScreen(place, feet).across < 0
              ? -1
              : 1;
    //  Off the character at least, a whole dog past its edge at most, and
    //  never so far the view cuts most of the dog or its line's point.
    const least = farmerDrawn.halfAcross + farmerDrawn.gap + across / 2;
    const wanted = least + across / 2;
    for (const way of [side, -side]) {
        const off = Math.min(
            wanted,
            readMostAcross(feet, way, camera) - across * inViewShare,
        );
        if (off < least) continue;
        beside.copy(feet).addScaledVector(screenRight, way * off);
        if (
            isBesideClear(world, feet, { across, pull }) &&
            !isDogHidden(world, { place: beside, back: cameraBack })
        ) {
            place.copy(beside);
            return true;
        }
    }
    return false;
}
