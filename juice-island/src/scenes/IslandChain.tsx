import { deliveryTargets } from "../workers/workers";
import { TapBubbleAt } from "../hud/TapBubble";
import { TapKind } from "../controls/tap";
import { useFrame } from "@react-three/fiber";
import { TrailStations } from "./TrailStations";
import { StandStation } from "./TastingStand";
import { TastingStandView } from "../views/TastingStandView";
import { RushTrait, StandTrait } from "../juice/stand";
import { memo, useRef, type PropsWithChildren } from "react";
import { Quaternion, Vector3, type Group } from "three";
import {
    box,
    Entity,
    ModelView,
    Views,
    useAuthorityEffect,
    useEntity,
    useTrait,
    useWorldRead,
} from "@spawnite/engine";
import {
    addCargoStore,
    CargoDirection,
    CargoStation,
    CargoStationStore,
} from "@spawnite/engine/carrying";
import {
    CounterTrait,
    EastHopperTrait,
    HandleTrait,
    IslandCrateTrait,
    PickTrait,
    PressTrait,
    readHelpers,
    SocketTrait,
    SpoutTrait,
    TreasuryTrait,
    VatTrait,
} from "../juice/stations";
import { basketCapacity } from "../juice/cargo";
import { fruitFilter, blends, isBlend } from "../juice/recipes";
import {
    isFeatureOpen,
    isPressOpen,
    JuiceryTrait,
    startingCoins,
} from "../juice/upgrades";
import { calculateTreeCapacity } from "../juice/harvest";
import { readHopperFilter, readPressRecipe } from "../juice/hoppers";
import {
    FruitStandTrait,
    pressReach,
    workerTargets,
} from "../juice/stationUsers";
import {
    boatLoadSpot,
    bookShelfSpot,
    tastingStandSpot,
    fairStallSpot,
    brandSignSpot,
    dockBoardSpot,
    counterReach,
    counterSpot,
    fruitStandReach,
    fruitStandSpot,
    crateSpot,
    eastHopperSpot,
    eastHopperTurn,
    handleSpot,
    westHopperSpot,
    plateau,
    presses,
    sockets,
    vatSpot,
    spoutSpot,
    type Fruit,
    mooring,
    westHopperTurn,
    pavilionCrateSpot,
} from "../land/layout";
import { BoatState, BoatTrait } from "../dock/boat";
import { IslandWeatherTrait } from "../weather/weather";
import { BottleBookTrait } from "../juice/bottleBook";
import { DockBoardTrait } from "../dock/dockBoard";
import { FestivalTrait } from "../dock/festival";
import { BrandTrait } from "../brand/brandRecord";
import {
    HelperJob,
    HelpersTrait,
    UnsettledTrait,
    HelperTraining,
    readTraining,
    trainedCapacity,
} from "../workers/helpers";
import {
    isPavilionOpen,
    PavilionTrait,
    readPavilionFilter,
} from "../juice/pavilion";
import { ContributionsTrait, IslandLogTrait } from "../records/islandRecord";
import { crateScale } from "../views/FruitCrates";
import { ToolRack } from "./ToolRack";
import { BookShelf } from "../views/BookShelf";
import { BrandSign } from "../views/BrandSign";
import { FairStall } from "../views/FairStall";
import { DockNoticeboard } from "../views/DockNoticeboard";
import { CrateCount, GrowRing, useJuicery } from "../views/ChainViews";
import { FruitStandGoods } from "../views/FruitStandGoods";
import { RisingWhenOpen } from "../views/Rising";
import { TapSquash } from "../views/tapSquash";
import { IslandFeature } from "../land/levels";
import { LevelUnsettledTrait } from "../land/ownedLevel";

//  The chain's stations, each a keyed entity whose record the island
//  keeps: a tree socket in each plot spot, each press's two hoppers,
//  spout crate and handle, the dock's counter, the island crate every
//  lost good goes to, the treasury and the Juicery's upgrades. The room
//  and every page mount the same; the third press's stations wait for
//  its purchase.

/** A component of one press, by its index. */
export interface PressProps {
    press: number;
}

interface PressPartProps {
    /** Whether the press stands: the third waits for its purchase. */
    isOpen: boolean;
}

interface HopperProps extends PressPartProps {
    press: number;
    /** The crate's turn about the vertical. */
    turn: number;
    isEast?: boolean;
}

/** A hopper's crate a basket walks fruit into, while its press stands:
 *  any fruit on plain juice, and on a blend the fruit its side takes. */
function Hopper({ isOpen, press, turn, isEast = false }: HopperProps) {
    const recipe = useWorldRead((world) => readPressRecipe(world, press));
    return (
        <>
            {isOpen && (
                <CargoStation
                    direction={CargoDirection.ToStore}
                    accepts={readHopperFilter(recipe, isEast)}
                    capacity={basketCapacity}
                    radius={pressReach}
                    targets={workerTargets}
                />
            )}
            <Views>
                <RisingWhenOpen
                    isOpen={isOpen}
                    foot={[0, 0, 0]}
                    group={`press-${press}`}
                >
                    <group rotation-y={turn} scale={crateScale}>
                        <ModelView name="crate" />
                    </group>
                    {isBlend(recipe) && (
                        <HopperSign
                            isEast={isEast}
                            fruit={
                                (isEast
                                    ? blends[recipe].east
                                    : blends[recipe].west
                                ).fruit
                            }
                        />
                    )}
                </RisingWhenOpen>
            </Views>
        </>
    );
}

/** Where a hopper's sign stands from its crate's centre, metres toward
 *  the path, out of the hut's shade, and metres out from the press, clear
 *  of the spout's bottles, and its size, large enough to read from the
 *  core camera. */
const signForward = 1.5;
const signOutward = 0.45;
const signScale = 2.2;

interface HopperSignProps {
    fruit: Fruit;
    isEast: boolean;
}

/** Beside a hopper of a press on a blend: a round sign painted with a
 *  slice of the fruit it takes, as Hay Day's machines show what they
 *  need, in one draw. It turns about its post to face the camera, so the
 *  slice reads from any side the camera stands. */
function HopperSign({ fruit, isEast }: HopperSignProps) {
    return (
        <group position={[isEast ? signOutward : -signOutward, 0, signForward]}>
            <FaceCameraUpright>
                {/* The sign's model faces its own -z: turned half about, it
                    faces the camera. */}
                <group rotation-y={Math.PI} scale={signScale}>
                    <ModelView name={`hopper-sign-${fruit}`} />
                </group>
            </FaceCameraUpright>
        </group>
    );
}

//  Scratch for the frame callback, which allocates nothing.
const upAxis = new Vector3(0, 1, 0);
const groupPosition = new Vector3();
const cameraPosition = new Vector3();
const facingTurn = new Quaternion();
const parentTurn = new Quaternion();

/** Turns its children about the world's vertical, each frame, so their +z
 *  faces the camera from any side while they stay upright. The engine's
 *  `Billboard` turns on every axis, which would tilt a post.
 *  ponytail: the game's own; an upright mode on `Billboard` would serve
 *  every game's signs. */
function FaceCameraUpright({ children }: PropsWithChildren) {
    const group = useRef<Group>(null);
    useFrame(({ camera }) => {
        const self = group.current;
        if (!self?.parent) return;
        self.getWorldPosition(groupPosition);
        camera.getWorldPosition(cameraPosition);
        facingTurn.setFromAxisAngle(
            upAxis,
            Math.atan2(
                cameraPosition.x - groupPosition.x,
                cameraPosition.z - groupPosition.z,
            ),
        );
        self.parent.getWorldQuaternion(parentTurn);
        self.quaternion.copy(parentTurn.invert().multiply(facingTurn));
    });
    return <group ref={group}>{children}</group>;
}

interface SocketProps {
    index: number;
}

/** A socket's store of ripe fruit, and the bubble a tap opens over it:
 *  a tree's price on an empty socket of an open plot, and its picker or
 *  the picker's training over a planted one. */
const Socket = memo(function Socket({ index }: SocketProps) {
    const entity = useEntity();
    useAuthorityEffect(
        (authority) => {
            addCargoStore(authority, entity, {
                capacity: calculateTreeCapacity(index),
            });
        },
        [entity, index],
    );
    return <TapBubbleAt kind={TapKind.Socket} index={index} />;
});

function Sockets() {
    return sockets.map(({ spot: [x, z], fruit }, index) => (
        <Entity
            key={`socket-${index}`}
            position={[x, plateau, z]}
            traits={[SocketTrait({ socket: index, fruit }), PickTrait()]}
        >
            <Socket index={index} />
            <Views>
                <GrowRing />
            </Views>
        </Entity>
    ));
}

/** The counter's stall faces the moored boat, down the beach to the
 *  dock's end. */
const stallTurn = Math.atan2(
    mooring.centre[0] - counterSpot[0],
    mooring.centre[1] - counterSpot[2],
);
const stallScale = 1.8;

/** A press: the two crates a basket walks into, its west and east
 *  hoppers, each drawn under its station so the carry guide lights it, the
 *  spout crate its bottles wait in, and its handle. Every press's entities
 *  stand from the start, so the island's records restore onto them; a
 *  press not yet bought has no station and draws nothing. */
function Press({ press }: PressProps) {
    const isOpen = isPressOpen(useJuicery(), press);
    //  A pack frame's bottler carries 18, so its spout holds 18 for it.
    const spoutCapacity = useWorldRead((world) =>
        readTraining(readHelpers(world), HelperJob.Bottler) ===
        HelperTraining.Capacity
            ? trainedCapacity
            : basketCapacity,
    );
    return (
        <>
            <Entity
                key={`press-${press}`}
                position={westHopperSpot(press)}
                traits={[PressTrait({ press })]}
            >
                <Hopper isOpen={isOpen} press={press} turn={westHopperTurn} />
                {isOpen && <TapBubbleAt kind={TapKind.Press} index={press} />}
            </Entity>
            <Entity
                key={`east-hopper-${press}`}
                position={eastHopperSpot(press)}
                traits={[EastHopperTrait({ press })]}
            >
                <Hopper
                    isOpen={isOpen}
                    press={press}
                    turn={eastHopperTurn}
                    isEast
                />
            </Entity>
            <Entity
                key={`spout-${press}`}
                position={spoutSpot(press)}
                traits={[SpoutTrait({ press })]}
            >
                {isOpen && (
                    <CargoStation
                        direction={CargoDirection.ToCarrier}
                        capacity={spoutCapacity}
                        radius={pressReach}
                        targets={workerTargets}
                    />
                )}
            </Entity>
            <Entity
                key={`handle-${press}`}
                position={handleSpot(press)}
                traits={[HandleTrait({ press })]}
            />
        </>
    );
}

/** A press's vat, the store of the blend batch it pours, at most two
 *  hoppers' worth. */
function Vat() {
    const entity = useEntity();
    useAuthorityEffect(
        (authority) => {
            addCargoStore(authority, entity, { capacity: basketCapacity * 2 });
        },
        [entity],
    );
    return null;
}

/** Metres from the dock's edge by the boat a body walks bottles aboard. */
const boatLoadReach = 2;

/** The boat's hold, which takes bottles at the dock's end while the boat
 *  is moored there: a player's alone, as only a carried crate loads it. */
function BoatLoad() {
    const boat = useTrait(useEntity(), BoatTrait);
    if (boat?.state !== BoatState.Moored) return null;
    return (
        <CargoStation
            direction={CargoDirection.ToStore}
            accepts={{ tags: ["bottle"] }}
            radius={boatLoadReach}
            targets={deliveryTargets}
        />
    );
}

/** Metres from the pavilion's crate a body walks bottles in. */
const pavilionReach = 1.6;

/** The pavilion's crate, and its bar once built: a station only while it
 *  takes a bottle, and the bubble a tap opens over it. */
function PavilionStation() {
    const pavilion = useTrait(useEntity(), PavilionTrait);
    const isOpen = useWorldRead(isPavilionOpen);
    const accepts = readPavilionFilter(pavilion, isOpen);
    const bubble = <TapBubbleAt kind={TapKind.Pavilion} index={0} />;
    if (!accepts) return bubble;
    return (
        <>
            <CargoStation
                direction={CargoDirection.ToStore}
                accepts={accepts}
                radius={pavilionReach}
                targets={deliveryTargets}
            />
            {bubble}
        </>
    );
}

/** The counter's stall, which buys bottles once the island's level
 *  opens the Juicery. */
function Counter() {
    const isOpen = isFeatureOpen(useJuicery(), IslandFeature.Juicery);
    return (
        <>
            {isOpen && (
                <>
                    <CargoStation
                        direction={CargoDirection.ToStore}
                        accepts={{ tags: ["bottle"] }}
                        radius={counterReach}
                        targets={workerTargets}
                    />
                    <TapBubbleAt kind={TapKind.Counter} index={0} />
                </>
            )}
            <Views>
                <RisingWhenOpen isOpen={isOpen} foot={[0, 0, 0]}>
                    <TapSquash
                        kind={TapKind.Counter}
                        index={0}
                        foot={[0, 0, 0]}
                    >
                        <group rotation-y={stallTurn} scale={stallScale}>
                            <ModelView name="stall-green" />
                        </group>
                    </TapSquash>
                </RisingWhenOpen>
            </Views>
        </>
    );
}

/** The fruit stand faces south, down the main path toward the beach the
 *  islander arrives on and the core camera. */
const fruitStandTurn = 0;

/** The fruit stand's stall, which buys raw fruit while the island's
 *  level keeps it open: level 1 alone. */
function FruitStand() {
    const isOpen = isFeatureOpen(useJuicery(), IslandFeature.FruitStand);
    if (!isOpen) return null;
    return (
        <>
            <CargoStation
                direction={CargoDirection.ToStore}
                accepts={fruitFilter}
                radius={fruitStandReach}
                targets={workerTargets}
            />
            <TapBubbleAt kind={TapKind.FruitStand} index={0} />
            <Views>
                <TapSquash kind={TapKind.FruitStand} index={0} foot={[0, 0, 0]}>
                    <group rotation-y={fruitStandTurn} scale={stallScale}>
                        <ModelView name="stall-green" />
                    </group>
                    <group rotation-y={fruitStandTurn}>
                        <FruitStandGoods />
                    </group>
                </TapSquash>
            </Views>
        </>
    );
}

export function IslandChain() {
    //  The dock's and the island's fixtures stand, collide and take taps
    //  from the level that opens them; their entities stand from the
    //  start, so their records restore onto them.
    const juicery = useJuicery();
    const isDockOpen = isFeatureOpen(juicery, IslandFeature.Dock);
    const isIslandOpen = isFeatureOpen(juicery, IslandFeature.Island);
    return (
        <>
            <Sockets />
            {/*  Each press in its own place among these children, which
                 its stations' saved paths name: the third comes last. */}
            <Press press={0} />
            <Press press={1} />
            <Entity
                key="counter"
                position={counterSpot}
                traits={[CounterTrait()]}
            >
                <Counter />
            </Entity>
            <Entity
                key="island-crate"
                position={crateSpot}
                traits={[IslandCrateTrait()]}
            >
                <CargoStation
                    direction={CargoDirection.ToCarrier}
                    store={CargoStationStore.Recovery}
                    radius={1.2}
                    targets={workerTargets}
                />
                <CrateCount />
                <TapBubbleAt kind={TapKind.Crate} index={0} />
            </Entity>
            <Entity
                key="treasury"
                traits={[TreasuryTrait({ coins: startingCoins })]}
            />
            {/*  At level 1, as a fresh island opens, on the room and every
                 page alike. Its record restores its level, and the
                 treasury's restore gives an island saved with no Juicery
                 record level 3, as it gives the helpers' record, and the
                 first step raises it to what the island owns. */}
            <Entity
                key="juicery"
                traits={[
                    JuiceryTrait(),
                    UnsettledTrait(),
                    LevelUnsettledTrait(),
                ]}
            />
            <Press press={2} />
            <Entity
                key="island-record"
                traits={[IslandLogTrait(), ContributionsTrait()]}
            />
            {/*  Last, so the stations and the record above keep the saved
                 paths they had before the island hired anyone. */}
            <Entity key="helpers" traits={[HelpersTrait(), UnsettledTrait()]} />
            <Entity key="boat" position={boatLoadSpot} traits={[BoatTrait()]}>
                <BoatLoad />
                <TapBubbleAt kind={TapKind.Boat} index={0} />
            </Entity>
            {/*  Last, so every station above keeps its saved path. */}
            {presses.map((_, press) => (
                <Entity
                    key={`vat-${press}`}
                    position={vatSpot(press)}
                    traits={[VatTrait({ press })]}
                >
                    <Vat />
                </Entity>
            ))}
            {/*  Last, so every station above keeps its saved path. */}
            <Entity
                key="pavilion"
                position={pavilionCrateSpot}
                traits={[PavilionTrait()]}
            >
                <PavilionStation />
            </Entity>
            {/*  Last, so every station above keeps its saved path. */}
            <Entity
                key="bottle-book"
                position={bookShelfSpot}
                traits={[BottleBookTrait()]}
                collider={
                    isIslandOpen
                        ? { shape: box({ size: [2.26, 1.8, 1.02] }) }
                        : undefined
                }
            >
                <Views>
                    <RisingWhenOpen isOpen={isIslandOpen} foot={[0, 0, 0]}>
                        <BookShelf />
                    </RisingWhenOpen>
                </Views>
            </Entity>
            {/*  Last, so every station above keeps its saved path. */}
            <Entity
                key="dock-board"
                position={dockBoardSpot}
                traits={[DockBoardTrait()]}
                collider={
                    isDockOpen
                        ? { shape: box({ size: [1.6, 2, 0.4] }) }
                        : undefined
                }
            >
                <Views>
                    <RisingWhenOpen
                        isOpen={isDockOpen}
                        foot={[0, 0, 0]}
                        group="dock"
                    >
                        <DockNoticeboard />
                    </RisingWhenOpen>
                </Views>
            </Entity>
            <Entity key="weather" traits={[IslandWeatherTrait()]} />
            {/*  Last, so every station above keeps its saved path. */}
            <Entity
                key="festival"
                position={fairStallSpot}
                traits={[FestivalTrait()]}
                collider={
                    isIslandOpen
                        ? { shape: box({ size: [3.3, 2.4, 1.7] }) }
                        : undefined
                }
            >
                <Views>
                    <RisingWhenOpen isOpen={isIslandOpen} foot={[0, 0, 0]}>
                        <FairStall />
                    </RisingWhenOpen>
                </Views>
            </Entity>
            <Entity
                key="brand"
                position={brandSignSpot}
                traits={[BrandTrait()]}
                collider={
                    isIslandOpen
                        ? { shape: box({ size: [1.6, 2, 0.3] }) }
                        : undefined
                }
            >
                <Views>
                    <RisingWhenOpen isOpen={isIslandOpen} foot={[0, 0, 0]}>
                        <BrandSign />
                    </RisingWhenOpen>
                </Views>
            </Entity>
            <TrailStations />
            {/*  Last, so every station above keeps its saved path. */}
            <Entity
                key="tasting-stand"
                position={tastingStandSpot}
                traits={[StandTrait(), RushTrait()]}
            >
                {isIslandOpen && <StandStation />}
                <Views>
                    <RisingWhenOpen isOpen={isIslandOpen} foot={[0, 0, 0]}>
                        <TastingStandView />
                    </RisingWhenOpen>
                </Views>
            </Entity>
            {/*  The rack's pegs, which no save keeps, after every station
                 that one does. */}
            <ToolRack />
            {/*  The fruit stand keeps no record: the Juicery counts its
                 sales. */}
            <Entity
                key="fruit-stand"
                position={fruitStandSpot}
                traits={[FruitStandTrait()]}
            >
                <FruitStand />
            </Entity>
        </>
    );
}
