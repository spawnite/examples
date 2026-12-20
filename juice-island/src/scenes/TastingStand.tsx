import { deliveryTargets } from "../workers/workers";
import { TapBubbleAt } from "../hud/TapBubble";
import { TapKind } from "../controls/tap";
import {
    addTrait,
    box,
    CoreLayers,
    Entity,
    Npc,
    readUnixSeconds,
    readTrait,
    RigidBodyType,
    route,
    routines,
    useAuthorityEffect,
    useEntity,
    useQuery,
    useTrait,
    useWorldRead,
} from "@spawnite/engine";
import { CargoDirection, CargoStation } from "@spawnite/engine/carrying";
import { characters } from "@spawnite/engine/characters";
import { boatRows } from "../dock/boat";
import {
    beachHutZone,
    customerPlaces,
    tastingStandSpot,
    type Zone,
} from "../land/layout";
import {
    CustomerRoutine,
    customerLeftEvent,
    customerServedEvent,
    CustomerTrait,
    isStandOpen,
    isServable,
    RushTrait,
} from "../juice/stand";

//  The tasting stand's station and its customers. The cart takes a bottle
//  a waiting customer asks for and rings its bell while it is ready; each
//  customer is an NPC that steps out of the beach hut behind the cart to
//  its place, waits facing the cart, then walks back into the hut,
//  sighing when it leaves unserved, on the events the stand's plugin sends
//  it.

/** Metres from the cart a body walks bottles in, and reaches the bell. */
const standReach = 2;
/** The cart's box: its wheels' width, its counter's height and depth. */
const cartSize: [number, number, number] = [1.8, 1.1, 0.9];
/** The beach hut's walls, from its zone: a wall's thickness and height,
 *  and the gap left in the south wall for its door, wider than the door's
 *  frame by a character's width, so the navmesh, which bakes these walls,
 *  routes a customer out through it and every other walk round the hut. */
const hutWall = 0.12;
const hutHeight = 2.75;
const hutDoorGap = 0.9;
/** What the bar across the door stops: players' characters alone, so a
 *  player never walks in, while a customer walks through it and the
 *  navmesh, which bakes only what stops an NPC, keeps the door. */
const doorBarMask = [characters.collisionLayers.players];
const [hutX, hutZ] = beachHutZone.centre;
const [hutWidth, hutDepth] = beachHutZone.size;

const frontPiece = (hutWidth - hutDoorGap) / 2;
/** The hut's walls, each its middle from the hut's and its size. */
const hutWalls: Zone[] = [
    { centre: [0, -hutDepth / 2], size: [hutWidth, hutWall] },
    { centre: [-hutWidth / 2, 0], size: [hutWall, hutDepth] },
    { centre: [hutWidth / 2, 0], size: [hutWall, hutDepth] },
    ...[-1, 1].map((side): Zone => ({
        centre: [(side * (hutWidth - frontPiece)) / 2, hutDepth / 2],
        size: [frontPiece, hutWall],
    })),
];

/** The cart's station while a customer waits, and the bubble a tap opens
 *  over it, which rings its bell. */
export function StandStation() {
    const entity = useEntity();
    const asked = useWorldRead((world) => {
        const rush = readTrait(entity, RushTrait);
        if (!rush) return [];
        const now = readUnixSeconds(world);
        const rows = new Set<number>();
        for (const customer of rush.customers)
            if (isServable(rush, customer, now)) rows.add(customer.ask);
        return [...rows].sort((first, second) => first - second);
    });
    const isOpen = useWorldRead(isStandOpen);
    if (!isOpen) return null;
    return (
        <>
            {/*  The cart's body, once it stands, so a character walks
                 round it and serves it from any side; at the stand's own
                 place, which a child entity takes from its parent. */}
            <Entity
                body={{ bodyType: RigidBodyType.Fixed }}
                collider={{ shape: box({ size: cartSize }) }}
            />
            {hutWalls.map(({ centre: [x, z], size: [width, depth] }, index) => (
                <Entity
                    key={`hut-wall-${index}`}
                    position={[
                        hutX + x - tastingStandSpot[0],
                        hutHeight / 2,
                        hutZ + z - tastingStandSpot[2],
                    ]}
                    body={{ bodyType: RigidBodyType.Fixed }}
                    collider={{
                        shape: box({ size: [width, hutHeight, depth] }),
                    }}
                />
            ))}
            <Entity
                position={[
                    hutX - tastingStandSpot[0],
                    hutHeight / 2,
                    hutZ + hutDepth / 2 - tastingStandSpot[2],
                ]}
                body={{
                    bodyType: RigidBodyType.Fixed,
                    collisionMask: doorBarMask,
                }}
                collider={{
                    shape: box({ size: [hutDoorGap, hutHeight, hutWall] }),
                }}
            />
            {asked.length > 0 && (
                <CargoStation
                    direction={CargoDirection.ToStore}
                    accepts={{ cargo: asked.map((row) => boatRows[row].juice) }}
                    radius={standReach}
                    targets={deliveryTargets}
                />
            )}
            <TapBubbleAt kind={TapKind.Stand} index={0} />
        </>
    );
}

const [standX, , standZ] = tastingStandSpot;

/** A customer's routines at `place`: out of the beach hut, wait facing
 *  the cart, then back into the hut, with a sigh when unserved; a served
 *  one's tip shows over its place. */
function buildCustomer(place: number) {
    const hut = route({ hut: beachHutZone.centre });
    return routines(`customer-${place}`)
        .routine(CustomerRoutine.Arrive, (r) =>
            r
                .walk(route({ place: customerPlaces[place] }))
                .face([standX, standZ])
                .then(CustomerRoutine.Wait),
        )
        .routine(CustomerRoutine.Wait, (r) =>
            r
                .wait({ between: [3, 5] })
                .turn(20)
                .wait({ between: [2, 4] })
                .turn(-20)
                .then(CustomerRoutine.Wait),
        )
        .routine(CustomerRoutine.Thank, (r) =>
            r.wait(0.8).walk(hut).then(CustomerRoutine.Gone),
        )
        .routine(CustomerRoutine.Sigh, (r) =>
            r.say("Too slow...").wait(0.8).walk(hut).then(CustomerRoutine.Gone),
        )
        .routine(CustomerRoutine.Gone, (r) => r.wait(60))
        .on(customerServedEvent, CustomerRoutine.Thank)
        .on(customerLeftEvent, CustomerRoutine.Sigh)
        .start(CustomerRoutine.Arrive);
}

const customerRoutines = customerPlaces.map((_, place) => buildCustomer(place));

/** The beachgoers' looks, a customer's by its id. */
const customerModels = ["beachgoer-a", "beachgoer-b", "beachgoer-c"];

/** What they stand on, the ground: never a character. */
const floors = [CoreLayers.ground, CoreLayers.default];
/** A stroll that covers the walk out of the hut, at most about 7 m round
 *  the cart, inside the rush's walk-in time. */
const strolling = { speed: 2.8, turnRate: 7, turnBeforeStart: true };

interface CustomerMarkProps {
    id: number;
}

/** Marks its NPC as the rush's customer `id`, which the stand's plugin
 *  reads to send it its events. */
function CustomerMark({ id }: CustomerMarkProps) {
    const entity = useEntity();
    useAuthorityEffect(
        (authority) => addTrait(authority, entity, CustomerTrait, { id }),
        [entity, id],
    );
    return null;
}

/** An NPC for each customer of the rush, from the moment it sets off
 *  until it has walked off. */
export function Customers() {
    const [entity] = useQuery(RushTrait);
    const rush = useTrait(entity, RushTrait);
    if (!rush) return null;
    return rush.customers.map(({ id, place }) => (
        <Npc
            key={id}
            name={`Customer ${id}`}
            nameplate={false}
            model={customerModels[id % customerModels.length]}
            position={[hutX, 0, hutZ]}
            collisionMask={floors}
            movement={strolling}
            routines={customerRoutines[place]}
        >
            <CustomerMark id={id} />
        </Npc>
    ));
}
