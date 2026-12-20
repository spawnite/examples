import { useFrame } from "@react-three/fiber";
import {
    defineBehaviour,
    Entity,
    Image,
    Interact,
    InteractPrompt,
    readTrait,
    Row,
    RunContext,
    Text,
    TransformTrait,
    useBehaviour,
    useCharacter,
    useEntity,
    useEvent,
    usePixelTexture,
    useTrait,
    useWorldRead,
    Views,
    type Position,
} from "@spawnite/engine";
import { countItem, InventoryTrait } from "@spawnite/engine/inventory";
import { useRef } from "react";
import { DoubleSide, type Mesh, type Vector3Tuple } from "three";
import {
    barnFields,
    launchPickup,
    launchPickups,
    measureBarn,
    measureBarnYardPen,
    type HenPen,
} from "../kits/diorama-village";
import {
    BarnCollectedEvent,
    BarnFedEvent,
    barnRules,
    BarnTrait,
    isBarnWaiting,
    readBarnPress,
    readBarnWaitWords,
} from "./barn";
import {
    readVillagePropPosition,
    requireVillageProp,
    villageGroundHeight,
} from "../maps/villagePlaces";
import { readPromptImage } from "./countLooks";
import { farm } from "./farm.plugin";
import { TrackedGoodTrait } from "./guide";
import { FarmItem } from "./items";
import { farmPickups } from "./Pickups";
import {
    farmPressPromptClass,
    farmPromptClass,
    readFarmPromptHeight,
} from "./prompt";
import { ThingTag } from "./ThingTag";

/** Metres over the trough its tag stands at while it waits for dawn, at
 *  its prompt's height. */
const troughTagHeight = readFarmPromptHeight(1.8);

export const BarnBehaviour = defineBehaviour({
    name: "barn",
    trait: BarnTrait,
    plugin: farm().name,
    runsOn: RunContext.Server,
    source: "src/farm/BarnTrough.tsx",
    description:
        "The barn's trough: a press there feeds the hens and the cow wheat for the next dawn's eggs and milk, or gathers what they gave.",
});

//  The trough and the animals stand by offsets in the barn's own frame,
//  unturned and on the village's ground, while the kit draws the trough on
//  the ground under it. A turned or raised barn would part the two.
//  ponytail: a yaw or a height off the ground on the map's barn is
//  refused; turning each offset by the yaw and reading the drawn trough's
//  ground would lift that.
const barnProp = requireVillageProp("barn", "barn");
if (barnProp.yaw)
    throw new Error(
        'src/maps/village.json turns its "barn" by a yaw, and the barn\'s trough and animals stand by its unturned frame: remove the yaw, or turn the offsets in src/farm/BarnTrough.tsx by it.',
    );
if (
    barnProp.position.length === 3 &&
    barnProp.position[1] !== villageGroundHeight
)
    throw new Error(
        `src/maps/village.json stands its "barn" at a height of ${barnProp.position[1]}, off the village's ground at ${villageGroundHeight}, where the kit draws its trough: give it an [x, z] position.`,
    );

/** The barn as village.json places it: its middle, and its fields. */
const barnOnMap = {
    position: readVillagePropPosition("barn", "barn"),
    fields: barnFields.parse(barnProp.fields ?? {}),
};

/** A point of the barn's own frame, on the map. */
const placeOnMap = ([x, y, z]: Position): Position => [
    barnOnMap.position[0] + x,
    barnOnMap.position[1] + y,
    barnOnMap.position[2] + z,
];

const measured = measureBarn(barnOnMap.fields);

if (!measured.trough)
    throw new Error(
        "The farm's barn draws no trough: give it a yard and a width that leaves room beside its door.",
    );

/** The barn's trough, where the player feeds and gathers. */
export const barnTroughPosition = placeOnMap(measured.trough.position);

/** In the yard before the trough, within reach of it. */
export const barnSidePosition: Position = [
    barnTroughPosition[0],
    barnTroughPosition[1] + 0.5,
    barnTroughPosition[2] + 0.9,
];

const pen = measureBarnYardPen(barnOnMap.fields);
if (!pen)
    throw new Error(
        "The farm's barn has no yard: give it a yardDepth over 0, where its hens and cow walk.",
    );

//  The front fence's rail hides the ground about 1.6 times its height
//  behind it from the camera's pitch of 32 degrees, so a hen at the pen's
//  edge showed cut by the rail or perched on a post.
/** Metres the animals keep back from the pen's front edge. */
const yardFrontClearance = 0.75;

/** The barn's yard inside its fence, where the hens and the cow walk,
 *  from the yard's middle. */
export const barnYard: HenPen = {
    center: [
        barnOnMap.position[0],
        barnOnMap.position[2] + measured.yardMiddle,
    ],
    min: [pen.min[0], pen.min[1] - measured.yardMiddle],
    max: [pen.max[0], pen.max[1] - measured.yardMiddle - yardFrontClearance],
};

//  Stardew Valley's eggs lie on the coop's floor where the hens slept,
//  and its milk is taken from the cow with a pail; here the eggs lie in
//  the yard by the trough and the full pails stand at the barn's door.
/** Where each egg lies, from the trough. */
const eggSpots: readonly Vector3Tuple[] = [
    [1.0, 0.18, 0.35],
    [1.45, 0.18, 0.7],
];
/** Where each pail stands, from the trough: side by side at the door. */
const pailSpots: readonly Vector3Tuple[] = [-0.3, 0.3].map((along) => {
    const [x, y, z] = placeOnMap(measured.door);
    return [
        x - barnTroughPosition[0] + along,
        y - barnTroughPosition[1] + 0.3,
        z - barnTroughPosition[2],
    ];
});

/** Metres across an egg's card, the pail's and a sheaf's in the trough. */
const cardSizes = { egg: 0.42, pail: 0.6, sheaf: 0.6 };

/** What `LyingCard` takes. */
interface LyingCardProps {
    item: FarmItem;
    at: Vector3Tuple;
    size: number;
}

/** An item's picture standing where it lies, turned to the camera, as
 *  the seed bin's card stands over its crates. */
function LyingCard({ item, at, size }: LyingCardProps) {
    const { map } = usePixelTexture(farmPickups[item].texture);
    const cardRef = useRef<Mesh>(null);
    useFrame(({ camera }) =>
        cardRef.current?.quaternion.copy(camera.quaternion),
    );
    return (
        <mesh ref={cardRef} position={at} scale={size}>
            <planeGeometry />
            <meshLambertMaterial map={map} alphaTest={0.5} side={DoubleSide} />
        </mesh>
    );
}

/** The trough's press, its prompt, the wheat in it once fed, and the
 *  morning's eggs and pail, which fly into the character that gathers
 *  them. */
function Trough() {
    useBehaviour(BarnBehaviour, {});
    const entity = useEntity();
    const barn = useTrait(entity, BarnTrait);
    const character = useCharacter();
    //  The bag, subscribed so the prompt follows it, as the step reads it.
    useTrait(character, InventoryTrait);
    const press = character ? readBarnPress(entity, character) : null;
    const wheat = character ? countItem(character, FarmItem.Wheat) : 0;
    const [x, y, z] = barnTroughPosition;
    const toWorld = ([dx, dy, dz]: Vector3Tuple): Vector3Tuple => [
        x + dx,
        y + dy,
        z + dz,
    ];
    useEvent(
        BarnFedEvent,
        ({ record: { by, wheat: given } }) => {
            const at = by && readTrait(by, TransformTrait)?.position;
            if (by !== character || !at) return;
            launchPickups(farmPickups[FarmItem.Wheat], {
                total: given,
                most: given,
                from: [at.x, at.y + 0.9, at.z],
                to: [x, y + 0.5, z],
                stepSeconds: 0.12,
            });
        },
        { entity },
    );
    useEvent(
        BarnCollectedEvent,
        ({ record: { by, eggs, milk, lying, standing } }) => {
            if (!by || by !== character) return;
            //  The eggs left lying keep the first spots, so the ones
            //  gathered fly from the spots after them, as the gather left
            //  them, whatever has changed since.
            eggSpots.slice(lying, lying + eggs).forEach((spot, index) =>
                launchPickup(farmPickups[FarmItem.Egg], {
                    from: toWorld(spot),
                    into: by,
                    delaySeconds: 0.25 + index * 0.15,
                }),
            );
            //  The pails left standing keep the first spots, as the eggs do.
            pailSpots.slice(standing, standing + milk).forEach((spot, index) =>
                launchPickup(farmPickups[FarmItem.Milk], {
                    from: toWorld(spot),
                    into: by,
                    delaySeconds: 0.55 + index * 0.15,
                }),
            );
        },
        { entity },
    );
    const tracked = useWorldRead(
        (world) => world.get(TrackedGoodTrait)?.item ?? null,
    );
    const isWaiting = !press && isBarnWaiting(entity);
    const eggImage = readPromptImage(FarmItem.Egg);
    const waitImage = readPromptImage(
        tracked === FarmItem.Milk ? FarmItem.Milk : FarmItem.Egg,
    );
    const wheatImage = readPromptImage(FarmItem.Wheat);
    return (
        <>
            {press === "collect" && (
                <>
                    <Interact prompt="Gather" radius={1.8} />
                    <InteractPrompt
                        className={farmPressPromptClass}
                        image={eggImage}
                        promptHeight={readFarmPromptHeight(1.8)}
                    />
                </>
            )}
            {press === "feed" && (
                <>
                    <Interact
                        prompt={`Feed ${barnRules.feedWheat}`}
                        radius={1.8}
                    />
                    <InteractPrompt
                        className={farmPressPromptClass}
                        image={wheatImage}
                        promptHeight={readFarmPromptHeight(1.8)}
                    />
                </>
            )}
            {!press && barn && !barn.fed && barn.eggs + barn.milk === 0 && (
                //  Short of the feed, the prompt says how much is still
                //  to bring, as the seed bin's says its coins to go.
                <>
                    <Interact
                        prompt={`Feed ${wheat}/${barnRules.feedWheat}`}
                        radius={1.8}
                    />
                    <InteractPrompt
                        className={farmPressPromptClass}
                        image={wheatImage}
                        promptHeight={readFarmPromptHeight(1.8)}
                    />
                </>
            )}
            {isWaiting && (
                //  Fed, the trough takes no press until dawn, so it holds
                //  no Interact: a tag says what comes then, as the guide
                //  leaves it unmarked.
                <Views>
                    <ThingTag
                        position={[0, troughTagHeight, 0]}
                        className={farmPromptClass}
                    >
                        <Row gap="xs" className="items-center">
                            {waitImage && (
                                <Image
                                    src={waitImage}
                                    label=""
                                    className="size-5"
                                />
                            )}
                            <Text size="sm" className="text-inherit">
                                {readBarnWaitWords(tracked)}
                            </Text>
                        </Row>
                    </ThingTag>
                </Views>
            )}
            <Views>
                <TroughGoods />
            </Views>
        </>
    );
}

/** The wheat in the fed trough, and the morning's eggs and pails, one
 *  card for each. */
export function TroughGoods() {
    const barn = useTrait(useEntity(), BarnTrait);
    return (
        <>
            {barn?.fed &&
                [-0.35, 0.3].map((along) => (
                    <LyingCard
                        key={along}
                        item={FarmItem.Wheat}
                        at={[along, 0.6, 0]}
                        size={cardSizes.sheaf}
                    />
                ))}
            {eggSpots.slice(0, barn?.eggs ?? 0).map((spot) => (
                <LyingCard
                    key={spot.join()}
                    item={FarmItem.Egg}
                    at={spot}
                    size={cardSizes.egg}
                />
            ))}
            {pailSpots.slice(0, barn?.milk ?? 0).map((spot) => (
                <LyingCard
                    key={spot.join()}
                    item={FarmItem.Milk}
                    at={spot}
                    size={cardSizes.pail}
                />
            ))}
        </>
    );
}

/** The barn's trough as the farm's entity: a press feeds the animals
 *  wheat in the evening, and their eggs and milk wait at dawn. */
export function BarnTrough() {
    return (
        <Entity name="barn trough" position={barnTroughPosition}>
            <Trough />
        </Entity>
    );
}
