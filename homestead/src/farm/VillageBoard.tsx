import { useFrame } from "@react-three/fiber";
import {
    Interact,
    InteractChoiceTrait,
    InteractPrompt,
    readTrait,
    TransformTrait,
    useCharacter,
    useEntity,
    useEvent,
    usePixelTexture,
    usePlayer,
    useTrait,
    useWorld,
    useWorldRead,
    Views,
    type Position,
} from "@spawnite/engine";
import { InventoryTrait } from "@spawnite/engine/inventory";
import { useEffect, useRef, useState, type RefObject } from "react";
import { DoubleSide, type Group } from "three";
import type { Vector3Tuple } from "three";
import {
    buildNoticeBoard,
    FieldAct,
    findRequestShortfall,
    launchPickups,
    measureFieldAct,
    NoticeBoard,
    noticeBoardFields,
    PortraitCard,
    RequestBoard,
    RequestBoardTrait,
    RequestFilledEvent,
    type RequestSlot,
} from "../kits/diorama-village";
import { requireGiverSheet } from "./givers";
import { GuideReveal, isRevealed } from "./guide";
import { FarmItem, isFarmItem } from "./items";
import { coinName, farmPickups, reputationName } from "./Pickups";
import { farmPressPromptClass, readFarmPromptHeight } from "./prompt";
import { farmRequestsByName } from "./requests";

//  Hay Day's board shows each order as a card with its visitor's face and
//  its goods' pictures; Stardew pins its request as a paper note. Ours
//  pins a paper card a request on the kit's notice board, the face of who
//  asks over its first item's picture, which grows onto the board as it
//  pins and is gone once filled.

const flatGround = () => 0;

/** Metres from the board's foot its prompt reaches. */
const boardReach = 2.2;

/** A board wide enough for three cards side by side. */
const boardFields = noticeBoardFields.parse({ width: 2 });
const boardWalls = buildNoticeBoard({
    fields: boardFields,
    readGroundHeight: flatGround,
}).collider;

/** Each card's middle on the board's face, by slot. */
const cardPlaces: readonly Vector3Tuple[] = [
    [-0.66, 1.42, 0.05],
    [0, 1.44, 0.05],
    [0.66, 1.4, 0.05],
];

/** A card's paper about its pin's middle, in metres: its size and the
 *  height of its middle, and the face and the item's picture on it, each
 *  its side and its middle's height. */
const cardPaper = {
    width: 0.56,
    height: 0.7,
    middle: -0.17,
    face: { size: 0.36, middle: -0.02 },
    item: { size: 0.26, middle: -0.36 },
};

/** Seconds a card takes to grow onto the board as it pins. */
const pinSeconds = 0.3;

/** The lit rim round a card once the bag covers its request, as Hay Day
 *  marks an order its barn can fill, so a card reads ready from the path:
 *  its colour and how far it stands past the paper, in metres. */
const coveredRim = { color: "#ffd36a", margin: 0.04 };

/** The first item `request` asks for, whose picture its card carries. */
function readCardItem(request: string) {
    const [item] = Object.keys(farmRequestsByName.get(request)?.items ?? {});
    return item && isFarmItem(item) ? item : FarmItem.Wheat;
}

/** Who pins `request`, whose face its card carries. */
function readCardGiver(request: string) {
    const row = farmRequestsByName.get(request);
    if (!row)
        throw new Error(
            `The board holds "${request}", which is no request in farmRequests.`,
        );
    return row.giver;
}

/** Where a pinned card is drawn now: its scale, and its place on the
 *  board, which its swell and its pinning move. */
interface CardPose {
    scale: number;
    position: Vector3Tuple;
}

/** A slot's card's pose as drawn, with the request it is drawn for, so
 *  a fill of a card that has not drawn yet reads no earlier card's. */
interface DrawnCard extends CardPose {
    request: string;
}

/** Each slot's card as drawn, which a fill reads to start its fall from. */
type CardPoses = RefObject<(DrawnCard | undefined)[]>;

interface CardProps {
    request: string;
    position: Vector3Tuple;
    /** Whether the bag covers its request, which rims it in light. */
    isCovered: boolean;
    /** Whether the player stands at the board, which swells it. */
    isNear: boolean;
    slot: number;
    poses: CardPoses;
}

//  A pinned card is about 30 px across from the default zoom, too small
//  for its face and picture to read; Hay Day zooms its order board open
//  on a tap. While the player stands at the board its cards swell and
//  fan out off its face, so the pictures read without the panel.
/** A card's swell at the board: how much larger it grows, how far its
 *  place spreads from the board's middle, the metres it lifts and comes
 *  forward, and the seconds it takes to settle about there. */
const cardSwell = {
    scale: 1.55,
    spread: 1.5,
    lift: 0.25,
    forward: 0.18,
    seconds: 0.14,
};

/** A card's paper, the face of who asks with its first item's picture
 *  under it, about the pin's middle. */
function CardFace({ request }: Pick<CardProps, "request">) {
    const { map } = usePixelTexture(farmPickups[readCardItem(request)].texture);
    return (
        <>
            <mesh position={[0, cardPaper.middle, 0]}>
                <planeGeometry args={[cardPaper.width, cardPaper.height]} />
                <meshLambertMaterial color="#eadcb8" side={DoubleSide} />
            </mesh>
            <group position={[0, cardPaper.face.middle, 0.005]}>
                <PortraitCard
                    sheet={requireGiverSheet(readCardGiver(request))}
                    width={cardPaper.face.size}
                />
            </group>
            <mesh position={[0, cardPaper.item.middle, 0.006]}>
                <planeGeometry
                    args={[cardPaper.item.size, cardPaper.item.size]}
                />
                <meshLambertMaterial
                    map={map}
                    alphaTest={0.5}
                    side={DoubleSide}
                />
            </mesh>
        </>
    );
}

/** A card's red pin. */
function Pin() {
    return (
        <mesh position={[0, 0.14, 0.02]}>
            <sphereGeometry args={[0.03, 8, 6]} />
            <meshLambertMaterial color="#b8322a" />
        </mesh>
    );
}

//  Wood a note has hung on for days stays paler where the sun missed it,
//  so an empty place on the board reads as a card taken down, not one
//  never pinned.
/** The pale patch a taken card leaves: its colour over the board's wood,
 *  and how much of it shows. */
const takenPatch = { color: "#f4e7c6", opacity: 0.18 };

//  Hay Day draws a waiting order slot as a truck with a clock, so a
//  player who walks up reads that the next order is on its way.
/** The clock drawn on an empty place: its face's radius and colour, and
 *  its hands' width, lengths and colour, in metres. */
const waitingClock = {
    radius: 0.1,
    face: "#f1e4c2",
    rim: "#7a5a36",
    hand: { width: 0.018, long: 0.075, short: 0.05, color: "#4a321c" },
};

/** A small clock on the paler patch: a request is on its way. */
function WaitingClock() {
    const { radius, face, rim, hand } = waitingClock;
    return (
        <group position={[0, cardPaper.middle, 0.004]}>
            <mesh>
                <circleGeometry args={[radius + 0.012, 24]} />
                <meshLambertMaterial color={rim} side={DoubleSide} />
            </mesh>
            <mesh position={[0, 0, 0.001]}>
                <circleGeometry args={[radius, 24]} />
                <meshLambertMaterial color={face} side={DoubleSide} />
            </mesh>
            <mesh position={[0, hand.long / 2, 0.002]}>
                <planeGeometry args={[hand.width, hand.long]} />
                <meshLambertMaterial color={hand.color} side={DoubleSide} />
            </mesh>
            <mesh position={[hand.short / 2, 0, 0.002]}>
                <planeGeometry args={[hand.short, hand.width]} />
                <meshLambertMaterial color={hand.color} side={DoubleSide} />
            </mesh>
        </group>
    );
}

/** An empty place on the board: the pin, the paler patch where the card
 *  hung, and a small clock while the next request is on its way. */
function EmptyPlace({ position }: Pick<CardProps, "position">) {
    return (
        <group position={position}>
            <mesh position={[0, cardPaper.middle, -0.002]}>
                <planeGeometry args={[cardPaper.width, cardPaper.height]} />
                <meshBasicMaterial
                    color={takenPatch.color}
                    transparent
                    opacity={takenPatch.opacity}
                    depthWrite={false}
                />
            </mesh>
            <WaitingClock />
            <Pin />
        </group>
    );
}

//  Stardew Valley's filled request simply leaves the board, and Hay
//  Day's order card flips away; here the card holds until the hand
//  reaches it, then tears off its pin, tips forward and drops.
/** A filled card's fall: the seconds it holds on the pin for the hand,
 *  the seconds it falls, the metres it drops and the turns it tips. */
const cardFall = {
    holdSeconds: measureFieldAct(FieldAct.HandOver).contactSeconds,
    fallSeconds: 0.55,
    dropMetres: 1.1,
    tipRadians: 1.4,
};

/** A filled card tearing off its pin and falling. Key it by the fill. */
function FallingCard({
    request,
    pose: { scale, position },
}: Pick<CardProps, "request"> & { pose: CardPose }) {
    const groupRef = useRef<Group>(null);
    const ageRef = useRef(0);
    useFrame((_, deltaSeconds) => {
        const group = groupRef.current;
        if (!group) return;
        ageRef.current += deltaSeconds;
        const progress = Math.min(
            1,
            Math.max(0, ageRef.current - cardFall.holdSeconds) /
                cardFall.fallSeconds,
        );
        //  It falls as from rest, from where the pinned card was drawn,
        //  and tips forward off the pin as it goes.
        group.scale.setScalar(scale);
        group.position.set(
            position[0],
            position[1] - cardFall.dropMetres * progress * progress,
            position[2] + 0.15 * progress,
        );
        group.rotation.set(cardFall.tipRadians * progress, 0, 0.4 * progress);
        group.visible = progress < 1;
    });
    return (
        <group ref={groupRef} position={position}>
            <CardFace request={request} />
        </group>
    );
}

/** A pinned card: paper, a red pin, the face of who asks and its first
 *  item's picture, grown from its pin as it pins, rimmed in light while
 *  the bag covers it and swollen while the player stands at the board. */
function Card({
    request,
    position,
    isCovered,
    isNear,
    slot,
    poses,
}: CardProps) {
    const groupRef = useRef<Group>(null);
    const grownRef = useRef(0);
    const swellRef = useRef(0);
    const poseRef = useRef<DrawnCard>({
        request,
        scale: 0,
        position: [0, 0, 0],
    });
    //  The slot's pose is this card's while it is pinned, and nobody's
    //  once it goes.
    useEffect(
        () => () => {
            if (poses.current[slot] === poseRef.current)
                poses.current[slot] = undefined;
        },
        [poses, slot],
    );
    useFrame((_, deltaSeconds) => {
        const group = groupRef.current;
        if (!group) return;
        grownRef.current = Math.min(
            1,
            grownRef.current + deltaSeconds / pinSeconds,
        );
        swellRef.current +=
            (Number(isNear) - swellRef.current) *
            (1 - Math.exp(-deltaSeconds / cardSwell.seconds));
        //  An ease out with a little overshoot, as a note slapped on.
        const progress = grownRef.current;
        const swell = swellRef.current;
        group.scale.setScalar(
            (1 + 2.2 * (progress - 1) ** 3 + 1.2 * (progress - 1) ** 2) *
                (1 + (cardSwell.scale - 1) * swell),
        );
        group.position.set(
            position[0] * (1 + (cardSwell.spread - 1) * swell),
            position[1] + cardSwell.lift * swell,
            position[2] + cardSwell.forward * swell,
        );
        const pose = poseRef.current;
        pose.scale = group.scale.x;
        group.position.toArray(pose.position);
        poses.current[slot] = pose;
    });
    return (
        <group ref={groupRef} position={position} scale={0}>
            {isCovered && (
                <mesh position={[0, cardPaper.middle, -0.004]}>
                    <planeGeometry
                        args={[
                            cardPaper.width + 2 * coveredRim.margin,
                            cardPaper.height + 2 * coveredRim.margin,
                        ]}
                    />
                    <meshBasicMaterial
                        color={coveredRim.color}
                        toneMapped={false}
                    />
                </mesh>
            )}
            <CardFace request={request} />
            <Pin />
        </group>
    );
}

interface CardsProps extends Pick<CardProps, "isNear" | "poses"> {
    slots: readonly RequestSlot[];
    /** Whether the bag covers each slot's request. */
    covered: readonly boolean[];
}

/** The cards pinned now, each keyed by its request so a new one grows,
 *  and each empty place with its pin and pale patch. */
function Cards({ slots, covered, isNear, poses }: CardsProps) {
    return slots.map(({ request }, index) => {
        const place = cardPlaces[index];
        if (!place) return null;
        return request ? (
            <Card
                key={`${index} ${request}`}
                request={request}
                position={place}
                isCovered={covered[index] ?? false}
                isNear={isNear}
                slot={index}
                poses={poses}
            />
        ) : (
            <EmptyPlace key={`${index} empty`} position={place} />
        );
    });
}

/** A filled card, keyed by its count, falling from its slot. */
interface Fall {
    count: number;
    slot: number;
    request: string;
    /** The card's pose at the fill, which it falls from. */
    pose: CardPose;
}

/** The most pickups one fill throws of each kind, and the seconds between
 *  two. */
const fillBeats = { most: 10, stepSeconds: 0.07 };

/** A fill's card drops off its pin, and its coins and its rosettes fly
 *  back to the page's own character, as Hay Day's coins and stars come
 *  back for an order. */
function useFillFlights(onFall: (slot: number, request: string) => void) {
    const character = useCharacter();
    const board = useEntity();
    useEvent(
        RequestFilledEvent,
        ({ record: { by, slot, request, coins, reputation } }) => {
            onFall(slot, request);
            const at = readTrait(board, TransformTrait)?.position;
            if (!at || by !== character) return;
            const face: Vector3Tuple = [at.x, at.y + 1.4, at.z];
            //  The goods go over in the farmer's hands; the pay comes back
            //  as the card drops.
            const paidAfter = cardFall.holdSeconds + 0.3;
            launchPickups(farmPickups[coinName], {
                total: coins,
                ...fillBeats,
                from: face,
                delaySeconds: paidAfter,
            });
            launchPickups(farmPickups[reputationName], {
                total: reputation,
                ...fillBeats,
                from: face,
                delaySeconds: paidAfter + 0.3,
            });
        },
        { entity: board },
    );
}

/** Whether the character's bag covers each slot's request. */
function useCoveredSlots(slots: readonly RequestSlot[]) {
    const character = useCharacter();
    //  Read for its rerender: the bag the cover below reads.
    useTrait(character, InventoryTrait);
    return slots.map(({ request }) => {
        const row = request ? farmRequestsByName.get(request) : undefined;
        return !!character && !!row && !findRequestShortfall(character, row);
    });
}

/** The board's prompt, its look and its cards, and its fill's flights,
 *  once the guide reveals it after the first sale; before, its bare
 *  wood. */
function BoardPart() {
    const world = useWorld();
    const isShown = useWorldRead(() => isRevealed(world, GuideReveal.Board));
    return isShown ? (
        <PinnedBoard />
    ) : (
        <Views>
            <NoticeBoard fields={boardFields} readGroundHeight={flatGround} />
        </Views>
    );
}

/** The board as the player uses it: its prompt, its cards and its fills. */
function PinnedBoard() {
    const board = useEntity();
    const isNear = useBoardAtHand() === board;
    const record = useTrait(board, RequestBoardTrait);
    const slots = record?.slots ?? [];
    const coveredSlots = useCoveredSlots(slots);
    const firstCovered = slots[coveredSlots.indexOf(true)]?.request;
    const covered = firstCovered
        ? farmRequestsByName.get(firstCovered)
        : undefined;
    const [falls, setFalls] = useState<readonly Fall[]>([]);
    const poses: CardPoses = useRef([]);
    //  Every page sees a card fall, whoever filled it; the last few are
    //  kept, each hiding once it lands. A fall copies the card's pose as
    //  drawn at the fill, swollen or still growing, so nothing jumps; a
    //  card filled before it ever drew has nothing to fall.
    useFillFlights((slot, request) =>
        setFalls((last) => {
            const drawn = poses.current[slot];
            if (!drawn || drawn.request !== request) return last;
            const pose: CardPose = {
                scale: drawn.scale,
                position: [...drawn.position],
            };
            return [
                ...last.slice(-(cardPlaces.length - 1)),
                { count: (last.at(-1)?.count ?? 0) + 1, slot, request, pose },
            ];
        }),
    );
    return (
        <>
            <Interact
                prompt={
                    covered ? `Fill ${covered.giver}'s request` : "Requests"
                }
                radius={boardReach}
            />
            <InteractPrompt
                className={farmPressPromptClass}
                promptHeight={readFarmPromptHeight(boardReach)}
            />
            <Views>
                <NoticeBoard
                    fields={boardFields}
                    readGroundHeight={flatGround}
                />
                <Cards
                    slots={slots}
                    covered={coveredSlots}
                    isNear={isNear}
                    poses={poses}
                />
                {falls.map(({ count, request, pose }) => (
                    <FallingCard key={count} request={request} pose={pose} />
                ))}
            </Views>
        </>
    );
}

/** What `VillageBoard` takes. */
export interface VillageBoardProps {
    /** The board's foot, its face toward the path. */
    position: Position;
}

/** A request board: the farm's, beside the path between the plot and the
 *  stall, and the harbour's on its square. */
export function VillageBoard({ position }: VillageBoardProps) {
    return (
        <RequestBoard position={position} collider={boardWalls}>
            <BoardPart />
        </RequestBoard>
    );
}

/** The board the player stands at, or null. */
export function useBoardAtHand() {
    const choice = useTrait(usePlayer(), InteractChoiceTrait);
    const board = choice?.interactable ?? undefined;
    return useTrait(board, RequestBoardTrait) && board ? board : null;
}
