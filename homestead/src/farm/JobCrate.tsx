import {
    box,
    Entity,
    Interact,
    InteractPrompt,
    Stack,
    Text,
    useEntity,
    usePixelTexture,
    useQueryFirst,
    useTrait,
    useWorld,
    useWorldRead,
    Views,
    type Position,
} from "@spawnite/engine";
import { useMemo } from "react";
import { DoubleSide } from "three";
import { crateFields, GoalPieces, shapeCrates } from "../kits/diorama-village";
import { KitMesh } from "../kits/diorama-village/kitMesh";
import { readCount } from "./countLooks";
import { listItemCounts, nameItemCount } from "./items";
import { BakeryVisitsList } from "./BakeryVisits";
import { LarderCounts, useLarderGoods } from "./LarderStack";
import { LarderTrait } from "./larder";
import { countCrateGoods, JobCrateTrait, VillagerJob } from "./jobs";
import { DayTallyTrait } from "./tally";
import { readCrateRules } from "./upgrades";
import { villagerJobs } from "./villagerJobs";
import { farmPickups } from "./Pickups";
import {
    farmPressPromptClass,
    farmPromptClass,
    readFarmPromptHeight,
    useIsAtOtherPress,
} from "./prompt";
import { ThingTag } from "./ThingTag";

//  Hay Day's roadside shop and Stardew Valley's shipping bin hold the
//  goods where the player sees them; Anno's and The Settlers' carriers
//  set each good down at a building's flag. A villager's goods stack in a
//  crate by the workplace, their counts over it, until the player takes
//  them.

/** Metres along each side of the crate. */
const crateSize = 0.9;
const crateLook = crateFields.parse({ size: crateSize, count: 1 });
const crateSeed = 31;

/** Metres over the crate's foot its count stands. */
const countHeight = 1.9;

/** Metres over the bakery's crate its card stands, which also holds the
 *  larder's counts and the day's customers: over the head of a customer
 *  at its side. */
const bakeryCountHeight = 2.6;

/** The goods `crate` holds, in the order every list of stock takes,
 *  each with its count. */
function useCrateGoods() {
    const crate = useTrait(useEntity(), JobCrateTrait);
    return crate ? listItemCounts(crate.goods) : [];
}

/** The crate's wood, the first good it holds lying on its lid, and the
 *  goods' counts over it. Each row steps back while the player stands
 *  at another thing's press: the larder's counts stay at the larder's,
 *  and the crate's goods and visits at the crate's. */
export function CrateLook({ job }: { job: VillagerJob }) {
    const parts = useMemo(
        () => shapeCrates({ fields: crateLook, seed: crateSeed }),
        [],
    );
    const entity = useEntity();
    const goods = useCrateGoods();
    const world = useWorld();
    //  Read for its rerender: the cooper's crates raise the room.
    const room = useWorldRead(() =>
        readCrateRules(world, villagerJobs[job].outlet.crateRoom ?? 0),
    );
    //  The bakery's card also holds the larder's counts, above the
    //  crate's, and says who bought from the crate today.
    const isBakery = job === VillagerJob.Bakery;
    const larder = useQueryFirst(LarderTrait);
    const larderGoods = useLarderGoods(larder);
    const isAtOtherThanLarder = useIsAtOtherPress(larder);
    const isAtOther = useIsAtOtherPress();
    const shownLarderGoods =
        isBakery && !isAtOtherThanLarder ? larderGoods : [];
    const shownGoods = isAtOther ? [] : goods;
    const tally = useTrait(world, DayTallyTrait);
    const visits = isBakery && !isAtOther ? tally?.bakery : undefined;
    const hasVisits = !!visits && Object.keys(visits).length > 0;
    const { map } = usePixelTexture(
        farmPickups[goods[0]?.item ?? villagerJobs[job].goods[0]].texture,
    );
    return (
        <>
            {parts.map(({ texture, geometry }) => (
                <KitMesh
                    key={texture.name}
                    texture={texture}
                    geometry={geometry}
                />
            ))}
            {goods.length > 0 && (
                <mesh
                    position={[0, crateSize + 0.02, 0]}
                    rotation={[-Math.PI / 2, 0, 0]}
                    scale={0.7}
                >
                    <planeGeometry />
                    <meshLambertMaterial
                        map={map}
                        alphaTest={0.5}
                        side={DoubleSide}
                    />
                </mesh>
            )}
            {(shownGoods.length > 0 ||
                hasVisits ||
                shownLarderGoods.length > 0) && (
                <ThingTag
                    position={[
                        0,
                        isBakery ? bakeryCountHeight : countHeight,
                        0,
                    ]}
                    className={farmPromptClass}
                >
                    <Stack gap="xs" align="center">
                        {shownLarderGoods.length > 0 && (
                            <LarderCounts goods={shownLarderGoods} />
                        )}
                        {shownGoods.length === 0 ? null : shownGoods.length ===
                          1 ? (
                            <GoalPieces
                                chain={[
                                    [
                                        {
                                            ...readCount(shownGoods[0].item),
                                            have: shownGoods[0].count,
                                            need: room,
                                        },
                                    ],
                                ]}
                            />
                        ) : (
                            //  Several goods share the crate's room: each one's
                            //  count, then the room they fill together.
                            <Stack gap="xs" align="center">
                                <GoalPieces
                                    chain={[
                                        shownGoods.map(({ item, count }) => ({
                                            ...readCount(item),
                                            have: count,
                                        })),
                                    ]}
                                />
                                <Text size="sm" className="text-inherit">
                                    {`${countCrateGoods(entity)}/${room}`}
                                </Text>
                            </Stack>
                        )}
                        {visits && <BakeryVisitsList bakery={visits} />}
                    </Stack>
                </ThingTag>
            )}
        </>
    );
}

/** The crate's prompt: the goods a press takes, while it holds any. */
function CratePrompt() {
    const goods = useCrateGoods();
    if (goods.length === 0) return null;
    return (
        <>
            <Interact
                prompt={`Take ${goods
                    .map(({ item, count }) => nameItemCount(item, count))
                    .join(", ")}`}
                radius={1.4}
            />
            <InteractPrompt
                className={farmPressPromptClass}
                promptHeight={readFarmPromptHeight(1.4)}
            />
        </>
    );
}

/** What `JobCrate` takes. */
export interface JobCrateProps {
    /** The job whose goods it holds. */
    job: VillagerJob;
    /** The crate's foot, on the ground. */
    position: Position;
}

/** The crate a villager's job stacks its goods in. */
export function JobCrate({ job, position }: JobCrateProps) {
    return (
        <Entity
            name={`${job}-crate`}
            position={position}
            collider={{
                shape: box({ size: [crateSize, crateSize, crateSize] }),
                offset: [0, crateSize / 2, 0],
            }}
            traits={[JobCrateTrait({ job, goods: {} })]}
        >
            <CratePrompt />
            <Views>
                <CrateLook job={job} />
            </Views>
        </Entity>
    );
}
