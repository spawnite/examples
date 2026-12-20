import { WorkerRing } from "../views/WorkerRing";
import {
    addTrait,
    box,
    CoreLayers,
    Entity,
    GroundTrait,
    Npc,
    NpcTrait,
    readField,
    RigidBodyType,
    route,
    routines,
    useAuthorityEffect,
    useEntity,
    useHas,
    useLandscapeEntity,
    useQuery,
    useTrait,
    Views,
    type Routines,
    useWorldRead,
} from "@spawnite/engine";
import { addCarrier } from "@spawnite/engine/carrying";
import { addWorker, takeOrders } from "@spawnite/engine/orders";
import { characters } from "@spawnite/engine/characters";
import { BoatState, BoatTrait, boatSwell } from "../dock/boat";
import { readJuicery } from "../juice/stations";
import { basketCapacity, carryPlacements } from "../juice/cargo";
import { isFeatureOpen } from "../juice/upgrades";
import { type PickerHopper } from "../juice/hoppers";
import { IslandFeature } from "../land/levels";
import { isPavilionBuilt, PavilionTrait } from "../juice/pavilion";
import {
    arrivalSpot,
    IslandWorkerTrait,
    HelperJob,
    HelpersTrait,
    UnsettledTrait,
    HelperTrait,
    HopperSide,
    isPlotPicked,
    pickerPlots,
    workerSpeed,
} from "../workers/helpers";
import {
    barkeeperAt,
    boatDeck,
    boatLoadSpot,
    calculateDockPoint,
    counterPickSpot,
    counterPileCentre,
    dockFootSpot,
    deckCrateSpots,
    counterStand,
    deckhandFacingRadians,
    deckhandSpot,
    deckTop,
    dockTurn,
    gangplankDockSpot,
    holdSpot,
    eastHopperSpot,
    handleSpot,
    pavilion,
    pavilionDeckRise,
    plateau,
    presses,
    readGateEnds,
    spoutSpot,
    westHopperSpot,
    type Plot,
    type Spot,
} from "../land/layout";

//  The island's people: a farmer at the
//  west press, a dock hand carrying fruit out along the dock to the boat
//  while one is moored, and the boat's deckhand, who takes each crate from
//  her and sets it on the deck, and the juice bar's keeper once the beach
//  pavilion is built; they dress the island and touch no store.
//  Then the pickers, pressers and bottlers the treasury hires, who move
//  the chain's goods through its stations as a player does. Each collides
//  with no character, so a player walks through it; the two by the boat
//  stand on the dock's floors, and the moored deckhand is drawn riding the
//  boat's swell. A routine `carrying` names holds a crate in both hands,
//  which the islanders plugin plays and `HeldCrates` draws. A work clip
//  plays only at the thing it works, with a crate or a handle in it.

const [pressX, pressZ] = presses[0].centre;

/** The farmer's places: the vat's east side, where he stands by while
 *  the press is still, and the west orchard's corner south-east of its
 *  fence, where he walks to look the trees over. */
const bar: Spot = [pressX + 1.3, plateau, pressZ + 0.15];
const orchard: Spot = [pressX - 2.6, plateau, pressZ + 5.4];
/** The west lime plot's middle, which he looks at from its corner. */
const orchardTrees: [number, number] = [-16, 0];

export enum FarmerRoutine {
    Idle = "idle",
    Stroll = "stroll",
    Walk = "walk",
    Work = "work",
}

/** What the islanders plugin sends the farmer as the west press starts
 *  with its handle free, and as it stops or someone takes the handle. */
export const farmerWorkEvent = "work";
export const farmerRestEvent = "rest";

//  He works the west press's handle while it presses and nobody else
//  holds it, as a hired presser does; otherwise he stands by the vat,
//  looking round, and now and then walks over to the orchard. Stardew's
//  villagers idle and stroll the same way between their schedule's jobs.
export const farmerRoutines = routines("farmer")
    .routine(FarmerRoutine.Idle, (r) =>
        r
            .walk(route({ bar }))
            .face([pressX, pressZ])
            .wait({ between: [2, 4] })
            .turn(50)
            .wait({ between: [1.5, 3] })
            .turn(-50)
            .wait({ between: [2, 4] })
            .on(farmerWorkEvent, FarmerRoutine.Walk)
            .then(FarmerRoutine.Stroll),
    )
    .routine(FarmerRoutine.Stroll, (r) =>
        r
            .walk(route({ orchard }))
            .face(orchardTrees)
            .wait({ between: [3, 5] })
            .on(farmerWorkEvent, FarmerRoutine.Walk)
            .then(FarmerRoutine.Idle),
    )
    .routine(FarmerRoutine.Walk, (r) =>
        r
            .walk(route({ handle: handleSpot(0) }))
            .face([pressX, pressZ])
            .on(farmerRestEvent, FarmerRoutine.Idle)
            .then(FarmerRoutine.Work),
    )
    .routine(FarmerRoutine.Work, (r) =>
        r
            .play("press")
            .play("press")
            .play("press")
            .wait({ between: [0.5, 1.5] })
            .on(farmerRestEvent, FarmerRoutine.Idle)
            .then(FarmerRoutine.Work),
    )
    .start(FarmerRoutine.Idle);

/** The dock hand's walk, from the crates two thirds of the way out, along
 *  the dock to its edge beside the boat's open deck. */
const stack = calculateDockPoint({
    along: 10.9,
    across: -0.2,
    height: deckTop,
});

export enum DockHandRoutine {
    Deliver = "deliver",
    Await = "await",
    Unload = "unload",
    Rest = "rest",
    Return = "return",
    Ready = "ready",
    PickUp = "pick-up",
    Back = "back",
    Stow = "stow",
}

export const dockHandName = "Dock hand";

/** What the islanders plugin sends the dock hand while the boat is
 *  moored, and as it casts off. */
export const boatInEvent = "boat-in";
export const boatOutEvent = "boat-out";
/** What it sends the dock hand and the deckhand together once both stand
 *  ready at the boat's side, so her crate goes into his hands. */
export const handOverEvent = "hand-over";
/** What the deckhand's routine tells it once a crate of the load is down
 *  on the deck. */
export const crateStackedAction = "crate-stacked";

//  A full crate out to the moored boat, handed to the deckhand, and back
//  empty-handed to take up another at the stack, as long as a boat waits.
//  With none in, she waits by the stack, and a crate on its way out when
//  the boat casts off comes back and is set down there.
export const dockHandRoutines = routines("dock-hand")
    .routine(DockHandRoutine.Deliver, (r) =>
        r
            .walk(route({ boat: boatLoadSpot }))
            .face([deckhandSpot[0], deckhandSpot[2]])
            //  Her turn to face him ends before she hands over.
            .wait(0.8)
            .on(boatOutEvent, DockHandRoutine.Back)
            .then(DockHandRoutine.Await),
    )
    .routine(DockHandRoutine.Await, (r) =>
        r
            .wait(0.5)
            .on(handOverEvent, DockHandRoutine.Unload)
            .on(boatOutEvent, DockHandRoutine.Back)
            .then(DockHandRoutine.Await),
    )
    .routine(DockHandRoutine.Unload, (r) =>
        r.play("set-down").then(DockHandRoutine.Rest),
    )
    .routine(DockHandRoutine.Rest, (r) =>
        r.wait({ between: [0.5, 2] }).then(DockHandRoutine.Return),
    )
    .routine(DockHandRoutine.Return, (r) =>
        r.walk(route({ stack })).then(DockHandRoutine.Ready),
    )
    .routine(DockHandRoutine.Ready, (r) =>
        r
            .wait(1)
            .on(boatInEvent, DockHandRoutine.PickUp)
            .then(DockHandRoutine.Ready),
    )
    .routine(DockHandRoutine.PickUp, (r) =>
        r.play("pick-up").then(DockHandRoutine.Deliver),
    )
    .routine(DockHandRoutine.Back, (r) =>
        r.walk(route({ stack })).then(DockHandRoutine.Stow),
    )
    .routine(DockHandRoutine.Stow, (r) =>
        r.play("set-down").then(DockHandRoutine.Ready),
    )
    .start(DockHandRoutine.Ready);

export enum DeckhandRoutine {
    Wait = "wait",
    Take = "take",
    Stack = "stack",
    Place = "place",
    Lay = "lay",
    Back = "back",
    Ashore = "ashore",
    Collect = "collect",
    Aboard = "aboard",
    Stow = "stow",
}

/** What the islanders plugin sends the deckhand to fetch a crate of sold
 *  bottles from the counter, and what his routine tells it once he has
 *  taken one up there. */
export const counterFetchEvent = "fetch-counter";
export const counterCrateTakenAction = "counter-crate-taken";

/** The deckhand's routines off the boat, where the boat's swell no longer
 *  moves him. */
const ashoreRoutines = new Set<string>([
    DeckhandRoutine.Ashore,
    DeckhandRoutine.Collect,
    DeckhandRoutine.Aboard,
]);

/** Metres in front of the feet a crate is set down, where the hands reach
 *  at a lift's lowest point. */
export const floorReach = 0.45;

/** Where the deckhand stands to lay a crate on each of the deck's crate
 *  spots: short of it by the hands' reach, on his way from his own spot,
 *  facing it. */
export const crateLays = deckCrateSpots.map(([along, across]) => {
    const spot = calculateDockPoint({ along, across, height: boatDeck });
    const towardX = deckhandSpot[0] - spot[0];
    const towardZ = deckhandSpot[2] - spot[2];
    const length = Math.hypot(towardX, towardZ);
    const stand: Spot = [
        spot[0] + (towardX / length) * floorReach,
        boatDeck,
        spot[2] + (towardZ / length) * floorReach,
    ];
    return { spot, stand };
});

/** What the islanders plugin sends the deckhand to carry the load's crate
 *  to the deck's spot `index`, and the routines that take it up and walk
 *  it there. */
export const stackEvent = (index: number) => `stack-${index}`;
export const fetchRoutine = (index: number) => `fetch-${index}`;
export const carryRoutine = (index: number) => `carry-${index}`;

//  He waits at the deck's edge facing her, takes the crate she hands
//  across, turns and sets it on the deck. For each crate the bottles
//  loaded fill, he takes one up at the edge, walks it to its spot, lays
//  it down and walks back.
export const deckhandRoutines = crateLays
    .reduce(
        (built, { spot, stand }, index) =>
            built
                .routine(fetchRoutine(index), (r) =>
                    r.play("pick-up").then(carryRoutine(index)),
                )
                .routine(carryRoutine(index), (r) =>
                    r
                        .walk(route({ [`crate${index}`]: stand }))
                        .face([spot[0], spot[2]])
                        .then(DeckhandRoutine.Lay),
                ),
        routines("deckhand"),
    )
    .routine(DeckhandRoutine.Wait, (r) =>
        crateLays
            .reduce(
                (wait, _, index) =>
                    wait.on(stackEvent(index), fetchRoutine(index)),
                r
                    .face([boatLoadSpot[0], boatLoadSpot[2]])
                    .wait(0.5)
                    .on(handOverEvent, DeckhandRoutine.Take)
                    .on(counterFetchEvent, DeckhandRoutine.Ashore),
            )
            .then(DeckhandRoutine.Wait),
    )
    .routine(DeckhandRoutine.Take, (r) =>
        r.play("pick-up").then(DeckhandRoutine.Stack),
    )
    .routine(DeckhandRoutine.Stack, (r) =>
        r
            .face([crateLays[0].spot[0], crateLays[0].spot[2]])
            .wait(0.8)
            .then(DeckhandRoutine.Place),
    )
    .routine(DeckhandRoutine.Place, (r) =>
        r.play("set-down").then(DeckhandRoutine.Wait),
    )
    .routine(DeckhandRoutine.Lay, (r) =>
        r.play("set-down").do(crateStackedAction).then(DeckhandRoutine.Back),
    )
    .routine(DeckhandRoutine.Back, (r) =>
        r.walk(route({ deckhand: deckhandSpot })).then(DeckhandRoutine.Wait),
    )
    //  Off over the gangplank, along the dock and the sand to the counter's
    //  pile, and back aboard with a crate, which goes down the hatch.
    .routine(DeckhandRoutine.Ashore, (r) =>
        r
            .walk(
                route({
                    gangplank: gangplankDockSpot,
                    foot: dockFootSpot,
                    pile: counterPickSpot,
                }),
            )
            .face(counterPileCentre)
            .then(DeckhandRoutine.Collect),
    )
    .routine(DeckhandRoutine.Collect, (r) =>
        r
            .play("pick-up")
            .do(counterCrateTakenAction)
            .then(DeckhandRoutine.Aboard),
    )
    .routine(DeckhandRoutine.Aboard, (r) =>
        r
            .walk(
                route({
                    foot: dockFootSpot,
                    gangplank: gangplankDockSpot,
                    hatch: holdSpot,
                }),
            )
            .then(DeckhandRoutine.Stow),
    )
    .routine(DeckhandRoutine.Stow, (r) =>
        r.play("set-down").then(DeckhandRoutine.Back),
    )
    .start(DeckhandRoutine.Wait);

/** A crate in an islander's hands: heaped with oranges, empty, of the
 *  boat's bottles, or none. */
export type Crate = "full" | "empty" | "bottles" | null;

/** Each islander by name, and the crate its hands hold in each routine
 *  that has one: the same all through a carry, or one before a lift's
 *  lowest point and another after, where it takes one up, sets one down
 *  or swaps a full one for an empty one. A routine with a lift starts
 *  with it, so the page times the lift from the routine's start. */
export const carrying: Readonly<
    Record<
        string,
        Readonly<Record<string, readonly [before: Crate, after: Crate]>>
    >
> = {
    [dockHandName]: {
        [DockHandRoutine.Deliver]: ["full", "full"],
        [DockHandRoutine.Await]: ["full", "full"],
        [DockHandRoutine.Unload]: ["full", null],
        [DockHandRoutine.PickUp]: [null, "full"],
        [DockHandRoutine.Back]: ["full", "full"],
        [DockHandRoutine.Stow]: ["full", null],
    },
    Deckhand: {
        [DeckhandRoutine.Take]: [null, "full"],
        [DeckhandRoutine.Stack]: ["full", "full"],
        [DeckhandRoutine.Place]: ["full", null],
        ...Object.fromEntries(
            crateLays.flatMap((_, index) => [
                [fetchRoutine(index), [null, "bottles"]],
                [carryRoutine(index), ["bottles", "bottles"]],
            ]),
        ),
        [DeckhandRoutine.Lay]: ["bottles", null],
        [DeckhandRoutine.Collect]: [null, "bottles"],
        [DeckhandRoutine.Aboard]: ["bottles", "bottles"],
        [DeckhandRoutine.Stow]: ["bottles", null],
    },
};

/** Whether `routine` carries one crate all through, which the islanders
 *  plugin holds the arms round. */
export function isCarrying(name: string, routine: string) {
    const crates = carrying[name]?.[routine];
    return (
        crates !== undefined && crates[0] !== null && crates[0] === crates[1]
    );
}

/** What they stand on, the ground and the decks: never a character. */
const floors = [CoreLayers.ground, CoreLayers.default];
/** A working walk, where a character's default runs: round a corner in
 *  about a step rather than the player's snap, and a turn on the spot
 *  before walking off the way it does not face. */
const walking = { speed: 1.3, turnRate: 7, turnBeforeStart: true };

export function Islanders() {
    //  The dock hand works the dock's planks, which stand from the level
    //  that opens the dock: before it, the sea under them holds no floor.
    const isDockOpen = useWorldRead((world) =>
        isFeatureOpen(readJuicery(world), IslandFeature.Dock),
    );
    return (
        <>
            <HiredIslanders />
            <Workers />
            <Npc
                name="Farmer"
                title="Press hand"
                nameplate={false}
                model="farmer"
                position={bar}
                facing={-Math.PI / 2}
                collisionMask={floors}
                movement={walking}
                routines={farmerRoutines}
            />
            {isDockOpen && (
                <Npc
                    name={dockHandName}
                    nameplate={false}
                    model="dock-hand"
                    position={stack}
                    facing={dockTurn}
                    collisionMask={floors}
                    movement={walking}
                    routines={dockHandRoutines}
                />
            )}
            <Deckhand />
            <Barkeeper />
        </>
    );
}

/** The deckhand, on the boat's deck while it is moored: the boat brings
 *  him in and takes him away, as `SailingBoat` draws him. */
function Deckhand() {
    const [entity] = useQuery(BoatTrait);
    const boat = useTrait(entity, BoatTrait);
    const deckhand = useQuery(NpcTrait).find(
        (npc) => readField(npc, NpcTrait, "name") === "Deckhand",
    );
    const routine = useTrait(deckhand, NpcTrait)?.routine ?? "";
    if (boat?.state !== BoatState.Moored) return null;
    return (
        <Npc
            name="Deckhand"
            nameplate={false}
            model="deckhand"
            base={ashoreRoutines.has(routine) ? undefined : boatSwell}
            position={deckhandSpot}
            facing={deckhandFacingRadians}
            collisionMask={floors}
            movement={walking}
            routines={deckhandRoutines}
        />
    );
}

//  The hired islanders. Each walks in from the dock to its job, works
//  slower than a player, as Pizza Ready!'s crew does, and carries a load
//  off when it is full or nothing more waits, on the islanders plugin's
//  `loadedEvent`.

/** What the islanders plugin sends a bottler to carry its load off. */
export const loadedEvent = "loaded";
/** What it sends a picker to carry its basket to a hopper of its nearest
 *  press, chosen as the picker sets off, so a press bought while the
 *  picker picks takes the picker's next basket, never the one the picker
 *  holds; and to walk on to the press's other hopper from one that
 *  stopped taking its fruit. */
export function readHaulEvent({ press, side }: PickerHopper) {
    return `haul-${press}-${side}`;
}
/** What it sends a picker at a hopper once its basket is empty: until
 *  then it waits there for room, as an idle tycoon's crew waits at a
 *  full station. */
export const unloadedEvent = "unloaded";

export enum PickerRoutine {
    Enter = "enter",
    Pick = "pick",
    Unload = "unload",
}

/** A picker's walk from its plot to a press's hopper. */
function nameHaul({ press, side }: PickerHopper) {
    return `haul-${press}-${side}`;
}

/** A picker's walk on from one hopper to a press's hopper. */
function nameMove(press: number, side: HopperSide) {
    return `move-${press}-${side}`;
}

/** Every press's two hoppers, which a picker has a walk to each of. */
const hoppers: PickerHopper[] = presses.flatMap((_, press) =>
    [HopperSide.West, HopperSide.East].map((side) => ({ press, side })),
);

/** Where a picker passes round a press to its far hopper: metres in
 *  front of the press's centre and to either side, past its vat, its
 *  bench and a full spout's rows of bottles, then metres in front of the
 *  centre beside the hopper, under those rows. The vat, the crates and the
 *  bottles draw with no collider, so the route itself goes round them. */
const pressFront = 3.6;
const pressSide = 3.2;
const besideFront = 1.9;

/** Metres outside a plot's gate a picker steps to, so it comes
 *  through it square. */
const outsideGate = 1.5;
/** Metres a body stands off a crate's centre to walk goods into it. */
const crateStandOff = 0.7;
/** Where each picker that shares a hopper stands, by its slot: metres
 *  out from the crate's middle on the picker's side, and south of it. The
 *  first stands at its side toward the back, the second at its side toward
 *  the front, on its way in, and a bare plot's picker behind it, each in the hopper's reach and
 *  a body's width and more from the others. */
const hopperQueue: [out: number, south: number][] = [
    [crateStandOff, -0.4],
    [0.62, 0.58],
    [-0.2, -0.97],
    [-0.25, 0.95],
];

/** Picker `index`'s slot at a hopper: each orchard pair shares one, a
 *  bare plot's picker joins a pair, and the mango terrace's has its own. */
function readHopperSlot(index: number) {
    if (index < 4) return index % 2;
    return index < 6 ? 2 : 3;
}

/** Where a picker's walks start from its plot: through its gate, and
 *  a step outside it, so it comes through square. */
function readGateWay(plot: Plot) {
    const [x] = plot.centre;
    const [[fromX, fromZ], [toX, toZ]] = readGateEnds(plot);
    const gate: Spot = [(fromX + toX) / 2, plateau, (fromZ + toZ) / 2];
    const outward = Math.sign(gate[0] - x);
    const outside: Spot = [gate[0] + outward * outsideGate, plateau, gate[2]];
    return { gate, outside };
}

/** The points round press `at.press` to its hopper on `at.side`: the
 *  hopper's front corner, the spot beside it under the bottles, and where
 *  picker `index` stands to walk goods into it, from its own side. */
function readHopperWay(index: number, { press, side }: PickerHopper) {
    const [pressX, pressZ] = presses[press].centre;
    const sign = side === HopperSide.East ? 1 : -1;
    const [hopperX, , hopperZ] =
        side === HopperSide.East
            ? eastHopperSpot(press)
            : westHopperSpot(press);
    return {
        corner: [
            pressX + sign * pressSide,
            plateau,
            pressZ + pressFront,
        ] as Spot,
        beside: [
            pressX + sign * pressSide,
            plateau,
            pressZ + besideFront,
        ] as Spot,
        hopper: [
            hopperX + sign * hopperQueue[readHopperSlot(index)][0],
            plateau,
            hopperZ + hopperQueue[readHopperSlot(index)][1],
        ] as Spot,
    };
}

/** The named points of picker `index`'s haul from its plot to a hopper:
 *  beside the near one and in, under its bottles, and round the press as
 *  a move goes to the far one, beside the near hopper first. */
export function listHaulPoints(
    index: number,
    at: PickerHopper,
): Record<string, Spot> {
    const plot = pickerPlots[index];
    const { gate, outside } = readGateWay(plot);
    const isFar =
        (at.side === HopperSide.East) ===
        plot.centre[0] < presses[at.press].centre[0];
    if (!isFar) {
        const { beside, hopper } = readHopperWay(index, at);
        return { gate, outside, beside, hopper };
    }
    return { gate, outside, ...listMovePoints(index, at) };
}

/** The named points of a picker's walk on from its press's other hopper
 *  to the one on `at.side`: round the other's side and both front
 *  corners, under neither side's bottles. */
export function listMovePoints(index: number, at: PickerHopper) {
    const other = readHopperWay(index, {
        press: at.press,
        side: at.side === HopperSide.East ? HopperSide.West : HopperSide.East,
    });
    return {
        start: other.beside,
        turn: other.corner,
        ...readHopperWay(index, at),
    };
}

/** Picker `index`'s routines: in through its plot's gate, then along the
 *  path between its two rows to the ripest tree, as the islanders plugin
 *  aims it, where each tree of both rows is in reach, until the picker's
 *  basket is loaded. Then out to whichever hopper the plugin sends the
 *  picker to, round the front of its press to the far one, and on from a
 *  hopper that stops taking its fruit: a walk to each. */
function buildPicker(plot: Plot, index: number) {
    const { gate, outside } = readGateWay(plot);
    let built = routines(`picker-${index}`)
        .routine(PickerRoutine.Enter, (r) =>
            r.walk(route({ outside, gate })).then(PickerRoutine.Pick),
        )
        .routine(PickerRoutine.Pick, (r) => {
            r.walkToTarget().wait(1.5);
            for (const at of hoppers) r.on(readHaulEvent(at), nameHaul(at));
            return r;
        })
        .routine(PickerRoutine.Unload, (r) => {
            r.wait(2.5).on(unloadedEvent, PickerRoutine.Enter);
            for (const at of hoppers)
                r.on(readHaulEvent(at), nameMove(at.press, at.side));
            return r.then(PickerRoutine.Unload);
        });
    for (const at of hoppers)
        built = built
            .routine(nameHaul(at), (r) =>
                r
                    .walk(route(listHaulPoints(index, at)))
                    .then(PickerRoutine.Unload),
            )
            .routine(nameMove(at.press, at.side), (r) =>
                r
                    .walk(route(listMovePoints(index, at)))
                    .then(PickerRoutine.Unload),
            );
    return built.start(PickerRoutine.Enter);
}

export enum PresserRoutine {
    Walk = "walk",
    Work = "work",
    Rest = "rest",
}

/** What the islanders plugin sends a presser as its press stops, and as
 *  it starts again. */
export const restEvent = "rest";
export const workEvent = "work";

/** Presser `press`'s routines: to its press's handle behind the vat, and
 *  the handle pumped, which holds it as a player's worker does, standing
 *  idle while the press has no fruit or no room for a bottle. */
function buildPresser(press: number) {
    const handle = handleSpot(press);
    const [vatX, vatZ] = presses[press].centre;
    return routines(`presser-${press}`)
        .routine(PresserRoutine.Walk, (r) =>
            r
                .walk(route({ handle }))
                .face([vatX, vatZ])
                .then(PresserRoutine.Work),
        )
        .routine(PresserRoutine.Work, (r) =>
            r
                .play("press")
                .play("press")
                .play("press")
                .wait({ between: [0.5, 1.5] })
                .on(restEvent, PresserRoutine.Rest)
                .then(PresserRoutine.Work),
        )
        .routine(PresserRoutine.Rest, (r) =>
            r
                .wait(1)
                .on(workEvent, PresserRoutine.Work)
                .then(PresserRoutine.Rest),
        )
        .start(PresserRoutine.Walk);
}

export enum BottlerRoutine {
    Fetch = "fetch",
    Load = "load",
    Deliver = "deliver",
    Sell = "sell",
}

/** A bottler of `press`'s routines: to the press's spout, where the
 *  bottler takes bottles until loaded, then down to the counter
 *  to sell them. */
function buildBottler(press: number) {
    const [spoutX, , spoutZ] = spoutSpot(press);
    const spout: Spot = [spoutX, plateau, spoutZ + crateStandOff];
    return routines(`bottler-${press}`)
        .routine(BottlerRoutine.Fetch, (r) =>
            r.walk(route({ spout })).then(BottlerRoutine.Load),
        )
        .routine(BottlerRoutine.Load, (r) =>
            r.wait(1).on(loadedEvent, BottlerRoutine.Deliver),
        )
        .routine(BottlerRoutine.Deliver, (r) =>
            r.walk(route({ counter: counterStand })).then(BottlerRoutine.Sell),
        )
        .routine(BottlerRoutine.Sell, (r) =>
            r.wait(2.5).then(BottlerRoutine.Fetch),
        )
        .start(BottlerRoutine.Fetch);
}

export const pickerRoutines = pickerPlots.map(buildPicker);
export const presserRoutines = presses.map((_, press) => buildPresser(press));
const bottlerRoutines = presses.map((_, press) => buildBottler(press));

/** A job's look: the name over a hire, and its model. */
interface HelperLook {
    name: string;
    model: string;
}

const helperLooks: Record<HelperJob, HelperLook> = {
    [HelperJob.Picker]: { name: "Picker", model: "picker" },
    [HelperJob.Presser]: { name: "Presser", model: "presser" },
    [HelperJob.Bottler]: { name: "Bottler", model: "bottler" },
};

interface HelperProps {
    job: HelperJob;
    index: number;
    routines: Routines;
}

/** Marks its NPC as a hire of `job`, and gives a picker or a bottler the
 *  carrier a player's character has, so a station moves its goods. */
function HelperWork({ job, index }: Omit<HelperProps, "routines">) {
    const entity = useEntity();
    useAuthorityEffect(
        (authority) => {
            addTrait(authority, entity, HelperTrait, { job, index });
            if (job !== HelperJob.Presser)
                addCarrier(authority, entity, {
                    capacity: basketCapacity,
                    placements: carryPlacements,
                });
        },
        [entity, job, index],
    );
    return null;
}

function Helper({ job, index, routines: built }: HelperProps) {
    const { name, model } = helperLooks[job];
    return (
        <Npc
            name={`${name} ${index + 1}`}
            nameplate={false}
            model={model}
            position={arrivalSpot}
            facing={Math.PI}
            collisionMask={floors}
            movement={walking}
            routines={built}
        >
            <HelperWork job={job} index={index} />
        </Npc>
    );
}

/** One `Helper` for each hire the island's record keeps: a picker on
 *  each plot it marks, and a presser and a bottler on each press from the
 *  west press on, up to its count. */
function HiredIslanders() {
    const [entity] = useQuery(HelpersTrait);
    const helpers = useTrait(entity, HelpersTrait);
    if (!helpers) return null;
    return (
        <>
            {pickerRoutines.map(
                (built, plot) =>
                    isPlotPicked(helpers, plot) && (
                        <Helper
                            key={`picker-${plot}`}
                            job={HelperJob.Picker}
                            index={plot}
                            routines={built}
                        />
                    ),
            )}
            {presserRoutines.slice(0, helpers.pressers).map((built, press) => (
                <Helper
                    key={`presser-${press}`}
                    job={HelperJob.Presser}
                    index={press}
                    routines={built}
                />
            ))}
            {bottlerRoutines.slice(0, helpers.bottlers).map((built, press) => (
                <Helper
                    key={`bottler-${press}`}
                    job={HelperJob.Bottler}
                    index={press}
                    routines={built}
                />
            ))}
        </>
    );
}

/** Metres short of its aim a worker's walk may end, where it stands. */
export const workerWalkReach = 0.6;

/** A worker's routine: home, it walks where the workers plugin aims it and
 *  stands there until aimed again; an order walks it stage by stage, and
 *  its end brings it back here. */
export const workerRoutines = takeOrders(
    routines("worker").routine("work", (r) =>
        r.walkToTarget({ reach: workerWalkReach }).wait(0.3),
    ),
    { reach: workerWalkReach },
).start("work");

const workerWalking = { ...walking, speed: workerSpeed };

/** Marks its NPC as worker `index`, with the basket a hire carries. */
function WorkerSetup({ index }: { index: number }) {
    const entity = useEntity();
    useAuthorityEffect(
        (authority) => {
            addTrait(authority, entity, IslandWorkerTrait, { index });
            addCarrier(authority, entity, {
                capacity: basketCapacity,
                placements: carryPlacements,
            });
            addWorker(authority, entity);
        },
        [entity, index],
    );
    return null;
}

/** One worker for each the island's record keeps, each bought, in the
 *  workers' own uniform, which no player's islander wears. */
function Workers() {
    const [entity] = useQuery(HelpersTrait);
    const helpers = useTrait(entity, HelpersTrait);
    //  The load settles the record, a saved island's from its restore and
    //  an old island's two workers from the treasury's, and the first
    //  step clears its mark: none mounts before then, so no worker shows
    //  for a moment and goes.
    const isUnsettled = useHas(entity, UnsettledTrait);
    if (!helpers || isUnsettled) return null;
    return (
        <>
            {Array.from({ length: helpers.workers }, (_, index) => (
                <Npc
                    key={`worker-${index}`}
                    name={`Worker ${index + 1}`}
                    nameplate={false}
                    model="worker"
                    position={arrivalSpot}
                    facing={Math.PI}
                    collisionMask={floors}
                    movement={workerWalking}
                    routines={workerRoutines}
                >
                    <WorkerSetup index={index} />
                    <Views>
                        <WorkerRing />
                    </Views>
                </Npc>
            ))}
        </>
    );
}

export enum BarkeeperRoutine {
    Idle = "idle",
}

//  She keeps the bar: stands behind the counter facing the beach and looks
//  along it now and then, as the farmer looks round his press.
export const barkeeperRoutines = routines("barkeeper")
    .routine(BarkeeperRoutine.Idle, (r) =>
        r
            .wait({ between: [3, 5] })
            .turn(35)
            .wait({ between: [2, 4] })
            .turn(-70)
            .wait({ between: [2, 4] })
            .turn(35)
            .then(BarkeeperRoutine.Idle),
    )
    .start(BarkeeperRoutine.Idle);

/** A slab's depth under the bar's floor. */
const barFloorDepth = 0.3;
/** What the floor behind the counter holds up: islanders alone, since the
 *  deck has no collider and a player walks through the pavilion. */
const barFloorCollides = [characters.collisionLayers.npcs];

/** The juice bar's keeper, behind its counter once the pavilion is
 *  built, on a floor of her own at the deck's height. */
function Barkeeper() {
    const [entity] = useQuery(PavilionTrait);
    const pavilionRecord = useTrait(entity, PavilionTrait);
    const surface = useTrait(useLandscapeEntity(), GroundTrait)?.surface;
    if (!surface || !pavilionRecord || !isPavilionBuilt(pavilionRecord))
        return null;
    const x = pavilion.centre[0] + barkeeperAt[0];
    const z = pavilion.centre[1] + barkeeperAt[1];
    //  The deck stands on the sand at the site's centre, as the view
    //  builds it.
    const deck =
        surface.readHeightAt({ x: pavilion.centre[0], z: pavilion.centre[1] }) +
        pavilionDeckRise;
    return (
        <>
            <Entity
                position={[x, deck - barFloorDepth / 2, z]}
                body={{
                    bodyType: RigidBodyType.Fixed,
                    collisionMask: barFloorCollides,
                }}
                collider={{ shape: box({ size: [1.2, barFloorDepth, 1.2] }) }}
            />
            <Npc
                name="Barkeeper"
                nameplate={false}
                model="barkeeper"
                position={[x, deck, z]}
                facing={Math.PI}
                collisionMask={floors}
                routines={barkeeperRoutines}
            />
        </>
    );
}
