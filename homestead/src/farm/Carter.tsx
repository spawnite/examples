import { useFrame } from "@react-three/fiber";
import {
    addTrait,
    box,
    Entity,
    Image,
    Interact,
    InteractPrompt,
    Npc,
    readDrawnPose,
    Row,
    Stack,
    Text,
    useAuthorityEffect,
    useEntity,
    useTrait,
    useWorld,
    useWorldRead,
    Views,
    type DrawnPose,
    type Position,
} from "@spawnite/engine";
import {
    createQuery,
    findEntity,
    findTimeOfDay,
    InactiveTrait,
    Not,
    type World,
} from "@spawnite/engine/core";
import { useMemo, useRef, useState } from "react";
import { Euler, Quaternion, Vector3, type Group } from "three";
import {
    Appearance,
    handcartFields,
    HandcartGoods,
    handcartProportions,
    NoticeBoard,
    noticeBoardFields,
    readScheduledStop,
    shapeHandcart,
    Villager,
    VillagerTrait,
} from "../kits/diorama-village";
import { wrapTurn, type Place } from "../kits/diorama-village/schedule";
import { KitMesh, KitStillContext } from "../kits/diorama-village/kitMesh";
import {
    cartMissLines,
    CartPostTrait,
    CarterTrait,
    CartTrait,
    readCartHireBlock,
    readCartRoom,
    readTobinDay,
    type CartRecord,
} from "./cart";
import { tobinPlaces } from "./days";
import { goalPictures } from "./goalPictures";
import { formatHour } from "./HarbourQuay";
import { houseRules, VillageHouse } from "./houses";
import { JobSound } from "./JobVillager";
import { VillagerLine } from "./JobPrompt";
import { villagerWalkSpeed } from "./jobs";
import { FarmMap, isMapOpen } from "./maps";
import { readHouseStageAnywhere } from "./guide";
import { farmCartPost, farmCartSign } from "../maps/farmPlaces";
import {
    farmPressPromptClass,
    farmPromptClass,
    readFarmPromptHeight,
    useIsAtOtherPress,
} from "./prompt";
import { dayRoutines } from "../kits/diorama-village/townsfolk";
import { ThingTag } from "./ThingTag";
import { useSeasonHat } from "./villagerHat";

//  Tobin and his cart, on whichever map his day stands him: Township's
//  and Hay Day's vehicles show their cargo and their next departure at
//  each end, and Graveyard Keeper's porter carries his load where the
//  player sees it, so the cart trails behind him with its loaves in its
//  bed, and a post at each end says what it carries, when it next leaves
//  and why a trip was missed.

const tobin = houseRules[VillageHouse.CartDriver];

/** Metres from Tobin's feet back to the cart's middle: its shafts end at
 *  his hands. */
export const cartTrail =
    handcartProportions.length / 2 + handcartProportions.shaft.reach - 0.25;

/** How fast the cart's heading eases to his, a share of the gap a
 *  second, so it swings round behind him on a turn rather than snapping. */
const cartTurnRate = 4;

//  Scratch for the frame's read of where Tobin is drawn.
const pose: DrawnPose = { position: new Vector3(), rotation: new Quaternion() };
const turn = new Euler();
const behind = new Vector3();

/** The cart Tobin pulls, its bed showing the loaves it carries, behind
 *  him as he walks or stands. At a post it stands behind the post's
 *  facing, so his glances about turn him and not the cart, as a parked
 *  cart stays put. While he is indoors or on the other map his entity is
 *  out of play, and an entity out of play draws no view, so the cart goes
 *  with him. An Npc draws its children at the scene's root, so the cart
 *  follows where he is drawn. */
function PulledCart() {
    const world = useWorld();
    const npc = useEntity();
    const load = useTrait(world, CartTrait)?.load ?? 0;
    const room = useWorldRead(() => readCartRoom(world));
    const villager = useTrait(npc, VillagerTrait);
    const postYaw = villager?.isAtScheduledStop
        ? villager.postYawRadians
        : undefined;
    const parts = useMemo(
        () =>
            shapeHandcart({
                fields: handcartFields.parse({
                    goods: HandcartGoods.Loaves,
                    cargo: load / room,
                }),
            }),
        [load, room],
    );
    const groupRef = useRef<Group>(null);
    const yawRef = useRef<number | null>(null);
    useFrame((_, deltaSeconds) => {
        const group = groupRef.current;
        if (!group || !readDrawnPose(world, npc, pose)) return;
        turn.setFromQuaternion(pose.rotation, "YXZ");
        const target = postYaw ?? turn.y;
        const yaw =
            yawRef.current === null
                ? target
                : yawRef.current +
                  wrapTurn(target - yawRef.current) *
                      Math.min(1, deltaSeconds * cartTurnRate);
        yawRef.current = yaw;
        //  He faces -z at no turn, so the cart trails toward +z.
        behind.set(0, 0, cartTrail).applyAxisAngle(Vector3Up, yaw);
        group.position.copy(pose.position).add(behind);
        group.rotation.set(0, yaw, 0);
    });
    return (
        //  It moves each frame, so it draws live, not in a still merge.
        <KitStillContext value={false}>
            <group ref={groupRef}>
                {parts.map(({ texture, geometry }) => (
                    <KitMesh
                        key={texture.name}
                        texture={texture}
                        geometry={geometry}
                    />
                ))}
            </group>
        </KitStillContext>
    );
}

const Vector3Up = new Vector3(0, 1, 0);

/** Tobin's prompt: the job to give, or why it cannot be given yet, or,
 *  once he carts, what the cart does now as a line with no press. */
function CarterPrompt() {
    const world = useWorld();
    const cart = useTrait(world, CartTrait);
    const block = useWorldRead(() => readCartHireBlock(world));
    if (cart?.isHired)
        return (
            <VillagerLine
                line={cart.load > 0 ? "Carting bread" : "Waiting for the trip"}
            />
        );
    return (
        <>
            <Interact
                prompt={block ?? "Hire to cart the farm's bread"}
                radius={1.6}
            />
            <InteractPrompt
                className={farmPressPromptClass}
                promptHeight={readFarmPromptHeight(1.6)}
            />
        </>
    );
}

/** Marks its NPC as Tobin, whose press gives the cart's job. */
function CarterMark() {
    const npc = useEntity();
    useAuthorityEffect(
        (authority) => {
            if (!npc.has(CarterTrait)) addTrait(authority, npc, CarterTrait);
        },
        [npc],
    );
    return null;
}

/** What `Carter` takes. */
export interface CarterProps {
    /** The map's scene he stands on, which his day reads. */
    scene: FarmMap;
    /** Where he stands as the map mounts, before his day places him. */
    position: Position;
}

/** Tobin, the cart driver: his look, his day across the farm's road, his
 *  cart, his prompt and the handshake's chime. */
export function Carter({ scene, position }: CarterProps) {
    const hat = useSeasonHat("villager");
    const world = useWorld();
    //  Read once, so he mounts where the cart's record puts him, after a
    //  missed trip too: a later switch is `setTobinDay`'s, as a new day
    //  here would place him again rather than walk him.
    const [mountDay] = useState(() => readTobinDay(world.get(CartTrait)));
    return (
        <Npc
            name={tobin.villager}
            nameplate={false}
            position={position}
            movement={{ speed: villagerWalkSpeed }}
            routines={dayRoutines}
        >
            <Appearance
                kind="villager"
                seed={tobin.villagerSeed}
                {...(hat && { hat })}
            />
            <Villager schedule={mountDay} scene={scene} />
            <CarterMark />
            <CarterPrompt />
            <Views>
                <JobSound />
                <PulledCart />
            </Views>
        </Npc>
    );
}

/** Tobin in play where the player stands, with the stop he keeps: a
 *  Tobin out of play, gone by the road, stands at the far map's stop as
 *  his map maps it, so he says nothing of where he is. */
const carters = createQuery(CarterTrait, VillagerTrait, Not(InactiveTrait));

/** A loaded cart's place while it is on the road. */
const cartOnTheRoadLine = "On the road to the larder";

/** Each of Tobin's places in a player's words: where he is once there,
 *  and where he goes while he walks to it. */
const cartWhereLines = new Map<Place, readonly [string, string]>([
    [
        tobinPlaces.farm,
        ["At the farm's crate", "On the way to the farm's crate"],
    ],
    [tobinPlaces.larder, ["At the larder", "On the way to the larder"]],
    [tobinPlaces.inn, ["At the inn for noon", "On the way to the inn"]],
    [tobinPlaces.home, ["Home for the night", "On the way home"]],
]);

/** Where the cart stands now, in a player's words, by its load and
 *  Tobin's day: on the way while his stop has begun and he has not yet
 *  reached it where the player can see him. A loaded cart is on the road
 *  until Tobin stands at the larder, or until its unload where he is out
 *  of sight. */
export function readCartWhere(world: World, cart: CartRecord) {
    const isLoaded = cart.loadedAtHours !== null;
    const hour = findTimeOfDay(world);
    if (hour === undefined) return isLoaded ? cartOnTheRoadLine : null;
    const stop = readScheduledStop(readTobinDay(cart), hour, {
        villager: tobin.villager,
    });
    const villager = findEntity(world, carters)?.get(VillagerTrait);
    const isOnStop = villager?.stopIndex === stop.index;
    const isThere = isOnStop && villager.isAtScheduledStop;
    if (isLoaded && !(isThere && stop.place === tobinPlaces.larder))
        return cartOnTheRoadLine;
    const isOnTheWay = isOnStop && !isThere;
    return cartWhereLines.get(stop.place)?.[isOnTheWay ? 1 : 0] ?? null;
}

/** The post's lines: the cart's load, its next trip, a missed trip's
 *  reason and where it is, or why it has no driver yet. */
function CartCard() {
    const world = useWorld();
    const cart = useTrait(world, CartTrait);
    const block = useWorldRead(() => readCartHireBlock(world));
    const where = useWorldRead(() =>
        cart ? readCartWhere(world, cart) : null,
    );
    const room = useWorldRead(() => readCartRoom(world));
    if (!cart) return null;
    if (!cart.isHired)
        return (
            <Text
                size="sm"
                className="max-w-72 whitespace-normal text-center font-semibold"
            >
                {block ?? "Hire Tobin to cart the bread"}
            </Text>
        );
    return (
        <Stack gap="xs" className="max-w-56 items-center text-center">
            <Row gap="xs" className="items-center">
                <Image
                    src={goalPictures.cart}
                    label="Cart"
                    className="size-6"
                />
                <Text size="sm" className="font-semibold tabular-nums">
                    {`${cart.load}/${room}`}
                </Text>
                {cart.nextTripAtHours !== null && (
                    <Text size="sm" className="font-semibold tabular-nums">
                        {`Leaves ${formatHour(cart.nextTripAtHours)}`}
                    </Text>
                )}
            </Row>
            {where && <Text size="sm">{where}</Text>}
            {cart.missed && (
                <Text size="sm" className="font-semibold text-[#9c2f1f]">
                    {`Missed ${formatHour(cart.missed.atHours)}: ${cartMissLines[cart.missed.reason]}`}
                </Text>
            )}
        </Stack>
    );
}

const postFields = noticeBoardFields.parse({ width: 0.9, roof: true });

/** Metres over the post's foot its card stands: over the crate's and the
 *  larder's counts beside it, so the two cards never overlap. */
const cartCardHeight = 3.2;
const flatGround = () => 0;

/** The cart's card over its post, which steps back while the player
 *  stands at another thing. */
export function CartTag() {
    if (useIsAtOtherPress()) return null;
    return (
        <ThingTag position={[0, cartCardHeight, 0]} className={farmPromptClass}>
            <CartCard />
        </ThingTag>
    );
}

/** What `CartPost` takes. */
export interface CartPostProps {
    /** The post's foot, on the ground. */
    position: Position;
}

/** The cart's post at one end of its trips: a small roofed board with
 *  the cart's card over it. */
export function CartPost({ position }: CartPostProps) {
    return (
        <Entity
            name="the cart's post"
            position={position}
            traits={[CartPostTrait()]}
            collider={{
                shape: box({ size: [1, 2, 0.3] }),
                offset: [0, 1, 0],
            }}
        >
            <Views>
                <NoticeBoard
                    fields={postFields}
                    readGroundHeight={flatGround}
                />
                <CartTag />
            </Views>
        </Entity>
    );
}

/** The cart on the farm: its post once the road to the village is open,
 *  and Tobin once he has moved into his house on the village, his day
 *  bringing him over the road. */
export function FarmCart() {
    const world = useWorld();
    const isOpen = useWorldRead(() => isMapOpen(world, FarmMap.Village));
    const isMovedIn = useWorldRead(
        () =>
            readHouseStageAnywhere(world, VillageHouse.CartDriver) >=
            tobin.buildStages,
    );
    return (
        <>
            {isOpen && <CartPost position={farmCartSign} />}
            {isMovedIn && (
                <Carter
                    scene={FarmMap.Farm}
                    position={[
                        farmCartPost[0],
                        farmCartPost[1],
                        farmCartPost[2],
                    ]}
                />
            )}
        </>
    );
}
