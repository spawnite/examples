import { useFrame } from "@react-three/fiber";
import {
    IdleMotion,
    InstancedModel,
    ModelView,
    readUnixSeconds,
    useQuery,
    useTrait,
    useWorld,
    Wake,
    type InstancePlacement,
} from "@spawnite/engine";
import { useMemo, useRef } from "react";
import { MathUtils, Matrix4, Quaternion, Vector3, type Group } from "three";
import {
    BoatState,
    BoatTrait,
    boatRows,
    boatSwell,
    countLooseBottles,
    sailSeconds,
    type Boat,
} from "../dock/boat";
import {
    boatAlong,
    boatDeck,
    calculateDockPoint,
    deckCrateSpots,
    deckhandFacingRadians,
    deckhandSpot,
    dockHeading,
    deckTop,
    dockTurn,
    gangplankAcross,
    mooring,
} from "../land/layout";
import models from "../models.json";
import { createLobbySailboatMaterial } from "../lobby/LobbySailboat";
import { TapKind } from "../controls/tap";
import { TapSquash } from "./tapSquash";

//  The dock's boat, which the boat order sails: in from the sea along the
//  dock with its order posted, round past the dock's end and astern into
//  its berth, moored there bow to the sea while it takes bottles, and
//  straight out bow first once it casts off. A crate of bottles stands on
//  its deck for each twelve loaded, and the deckhand rides it in and out;
//  moored, he is the island's NPC.

/** The lobby's wooden sailboat, at half the lobby's size, with a deckhouse
 *  forward of its mast and its deck aft of the mast clear for the load's
 *  crates, where the lobby's carries sacks: `models/sailboat-empty.py`. It wears the lobby's
 *  material, whose sail glows a little so it reads white on its shaded
 *  side. Its bow is the file's +z, which the engine turns round to the
 *  -z every entity faces, so here its bow is -z and its stern +z. */
export const boatModel = "sailboat-empty";

export const boatScale = 2;
/** Where the boat lies moored: its centre beside the dock's end, its bow
 *  to the sea, scaled to the dock, and floated 0.08 m over its waterline
 *  so its deck aft of the mast stands at `boatDeck`. The engine stands the
 *  model on its keel, so it is lowered by the keel's depth. */
const moored = new Vector3(
    mooring.centre[0],
    0.08 + models[boatModel].bounds.min[1] * boatScale,
    mooring.centre[1],
);
//  Bow to the sea: half a turn from the dock's own turn.
const mooredYawRadians = dockTurn + Math.PI;
/** Metres out to sea the boat sails from and to, out of the camera's
 *  frame, the radius it turns on, about a hull's length, and the metres
 *  past the berth it turns in, clear of the dock's end. */
const seaDistance = 70;
const turnRadius = 8;
const turnOut = 14;

/** The world at the mooring, in the boat's own space, so what stands on
 *  its deck is placed where it stands moored and rides the boat. */
export const unplace = new Matrix4()
    .compose(
        moored,
        new Quaternion().setFromAxisAngle(
            new Vector3(0, 1, 0),
            mooredYawRadians,
        ),
        new Vector3().setScalar(boatScale),
    )
    .invert();

/** The scale of a crate of the load's bottles, on the deck and in the
 *  deckhand's workers. */
export const bottleCrateScale = 0.9;

/** Its wake from its stern on the waterline, in the boat's metres, and
 *  its sizes in the island's: about the hull's beam where it leaves,
 *  opening into a V behind it while it sails. */
const sternSpot: [number, number, number] = [0, 0, 2.1];
const wake = { width: 2.6, spreadSpeed: 1.2, lifetimeSeconds: 8 };

/** The deck's crate spots, two by two, filled from the bow. */
const deckSpots: InstancePlacement[] = deckCrateSpots.map(
    ([along, across]) => ({
        position: calculateDockPoint({ along, across, height: boatDeck }),
        yawRadians: dockTurn,
        scale: bottleCrateScale,
    }),
);

/** The loaded bottles stand three by four on the next empty crate spot,
 *  where the crate they make will stand, until twelve make it. */
const looseSpots = deckCrateSpots.map(([along, across]) =>
    Array.from({ length: 12 }, (_, index) => ({
        position: calculateDockPoint({
            along: along - 0.18 + (index % 3) * 0.18,
            across: across - 0.27 + Math.floor(index / 3) * 0.18,
            height: boatDeck,
        }),
        yawRadians: dockTurn + index * 0.7,
    })),
);

/** Out to sea from the dock, and off its side away from the dock. */
const seaward = new Vector3(dockHeading[0], 0, dockHeading[1]);
const offDock = new Vector3(dockHeading[1], 0, -dockHeading[0]);

/** Seconds a page's clock may drift from the room's before it snaps. */
const clockSlackSeconds = 0.25;

/** Where the arrival has sailed after `metres`, into `at`: in from the
 *  sea on a lane off the dock's open side, clear of the reef, round on
 *  its arc past the dock's end until its bow is to the sea, then astern
 *  into the berth. */
function placeArrival(metres: number, at: Vector3) {
    at.copy(moored);
    const inbound = seaDistance - turnOut;
    if (metres < inbound) {
        at.addScaledVector(seaward, seaDistance - metres);
        at.addScaledVector(offDock, -2 * turnRadius);
        return;
    }
    const swept = Math.min(metres - inbound, turnArc) / turnRadius;
    at.addScaledVector(seaward, turnOut - turnRadius * Math.sin(swept));
    at.addScaledVector(offDock, -turnRadius * (1 + Math.cos(swept)));
    if (metres > inbound + turnArc)
        at.addScaledVector(seaward, inbound + turnArc - metres);
}

const turnArc = Math.PI * turnRadius;
const aheadDistance = seaDistance - turnOut + turnArc;
const arrivalDistance = aheadDistance + turnOut;
/** The share of the arrival's seconds it runs ahead before it goes
 *  astern. */
const aheadShare = 0.68;

const ahead = new Vector3();
const behind = new Vector3();

/** The yaw that lays the keel along the arrival's path at `metres`, its
 *  bow along the way it goes or, astern, against it, read within its leg
 *  so the stop between them does not turn it. */
function readArrivalYaw(metres: number, astern: boolean) {
    const [from, to] = astern
        ? [aheadDistance, arrivalDistance]
        : [0, aheadDistance];
    placeArrival(Math.min(metres + 1e-4, to), ahead);
    placeArrival(Math.max(metres - 1e-4, from), behind);
    ahead.sub(behind);
    if (astern) ahead.negate();
    return Math.atan2(-ahead.x, -ahead.z);
}

/** The boat's place on the water at `seconds` on the wall, into `at`, and
 *  its yaw, or null while it is out of sight. */
export function placeBoat(
    boat: Boat,
    seconds: number,
    at: Vector3,
): number | null {
    at.copy(moored);
    if (boat.state === BoatState.Moored) return mooredYawRadians;
    if (boat.state === BoatState.Arriving) {
        const t = MathUtils.clamp(
            (seconds - boat.arrivesAtSeconds) / sailSeconds,
            0,
            1,
        );
        //  Easing off all the way in and round, so it is slow on the
        //  turn and stops as its bow comes to the sea, then a short run
        //  astern that starts and ends at rest.
        const astern = t > aheadShare;
        const metres = astern
            ? aheadDistance + turnOut * MathUtils.smootherstep(t, aheadShare, 1)
            : aheadDistance * (1 - (1 - t / aheadShare) ** 2);
        placeArrival(metres, at);
        return readArrivalYaw(metres, astern);
    }
    if (boat.leftAtSeconds === 0) return null;
    //  A page whose clock has not reached the cast-off yet holds it
    //  moored, rather than hiding it until then.
    const t = Math.max(0, (seconds - boat.leftAtSeconds) / sailSeconds);
    if (t >= 1) return null;
    //  Away bow first along its keel, gathering speed.
    at.addScaledVector(seaward, seaDistance * t * t);
    return mooredYawRadians;
}

interface LoadProps {
    boat: Boat;
}

/** The crates of bottles the deckhand has laid on the deck. */
function Load({ boat }: LoadProps) {
    const crates = boat.stacked;
    const placements = useMemo(() => deckSpots.slice(0, crates), [crates]);
    return (
        <InstancedModel
            model="crate-bottles"
            instances={placements}
            static={false}
        />
    );
}

/** The bottles not yet in a laid crate, each in its juice's bottle, one
 *  draw a juice: a twelve to each spot past the laid crates. */
function LooseBottles({ boat }: LoadProps) {
    //  ponytail: bottles past the last spot's twelve go undrawn; a fifth
    //  spot when a boat asks for more than four crates.
    const spots = looseSpots
        .slice(Math.min(boat.stacked, looseSpots.length - 1))
        .flat();
    let next = 0;
    const rows = countLooseBottles(boat).map((count) => {
        next += count;
        return spots.slice(next - count, next);
    });
    return rows.map(
        (placements, row) =>
            placements.length > 0 && (
                <InstancedModel
                    key={row}
                    model={boatRows[row].juice.settings.model}
                    instances={placements}
                    static={false}
                />
            ),
    );
}

/** The gangplank the moored boat lays from its deck to the dock's edge,
 *  in the dock's planks' wood, a board as wide as a walk. */
const gangplank = {
    width: 0.7,
    thickness: 0.06,
    colour: "#c69a6a",
};
const gangplankLength = gangplankAcross[1] - gangplankAcross[0];
const gangplankCentre = calculateDockPoint({
    along: boatAlong,
    across: (gangplankAcross[0] + gangplankAcross[1]) / 2,
    height: (deckTop + boatDeck) / 2 - gangplank.thickness / 2,
});

function Gangplank() {
    return (
        <mesh
            position={gangplankCentre}
            rotation-y={dockTurn}
            castShadow
            receiveShadow
        >
            <boxGeometry
                args={[gangplankLength, gangplank.thickness, gangplank.width]}
            />
            <meshStandardMaterial color={gangplank.colour} roughness={0.9} />
        </mesh>
    );
}

/** How the riding deckhand draws, which its warm copy draws too. */
export const ridingDeckhand = { name: "deckhand", animation: "idle" } as const;

/** The deckhand riding the boat in and out, standing at his spot. */
function RidingDeckhand() {
    return (
        <group position={deckhandSpot} rotation-y={deckhandFacingRadians}>
            <ModelView {...ridingDeckhand} />
        </group>
    );
}

export function SailingBoat() {
    const world = useWorld();
    const [entity] = useQuery(BoatTrait);
    const boat = useTrait(entity, BoatTrait);
    const sailingRef = useRef<Group>(null);
    const clockRef = useRef<number | null>(null);
    useFrame((_state, deltaSeconds) => {
        const group = sailingRef.current;
        if (!group || !boat) return;
        //  The room's clock moves a tick at a time, so the page runs its
        //  own between, snapped back when it drifts.
        const roomSeconds = readUnixSeconds(world);
        let seconds = (clockRef.current ?? roomSeconds) + deltaSeconds;
        if (Math.abs(seconds - roomSeconds) > clockSlackSeconds)
            seconds = roomSeconds;
        clockRef.current = seconds;
        const yaw = placeBoat(boat, seconds, group.position);
        group.visible = yaw !== null;
        if (yaw !== null) group.rotation.y = yaw;
    });
    if (!boat) return null;
    return (
        <>
            {boat.state === BoatState.Moored && <Gangplank />}
            {/*  Named, since the boat's entity draws nothing of its own:
                 spawnite play see sailing-boat finds the hull. */}
            <group
                ref={sailingRef}
                name="sailing-boat"
                scale={boatScale}
                visible={false}
            >
                <IdleMotion motion={boatSwell}>
                    {/*  A tap at the berth squashes only a moored hull: one
                         under way is off the spot the tap took. */}
                    <TapSquash
                        kind={TapKind.Boat}
                        index={0}
                        foot={[0, 0, 0]}
                        isTappable={boat.state === BoatState.Moored}
                    >
                        <ModelView
                            name={boatModel}
                            material={createLobbySailboatMaterial}
                        />
                        <group matrix={unplace} matrixAutoUpdate={false}>
                            <Load boat={boat} />
                            <LooseBottles boat={boat} />
                            {boat.state !== BoatState.Moored && (
                                <RidingDeckhand />
                            )}
                        </group>
                    </TapSquash>
                </IdleMotion>
                <Wake position={sternSpot} {...wake} />
            </group>
        </>
    );
}
