import { useFrame } from "@react-three/fiber";
import meleePuff from "@spawnite/assets/particles/melee-puff.json";
import { hammerKnock, upgrade } from "@spawnite/assets/sounds";
import {
    ClipMarkEvent,
    CoverClearing,
    Entity,
    readTrait,
    TransformTrait,
    useCharacter,
    useEntity,
    useEvent,
    useParticles,
    usePixelTexture,
    useTrait,
    useWorld,
    useWorldRead,
    type Position,
} from "@spawnite/engine";
import {
    findWalletHolder,
    readGameSeconds,
    readSecondsSince,
} from "@spawnite/engine/core";
import { useMemo, useRef, useState, type ReactNode } from "react";
import { DoubleSide, type Mesh } from "three";
import {
    BreadOven,
    breadOvenFields,
    buildBreadOven,
    BuildingSite,
    BuildStageAdvancedEvent,
    BuildStageTrait,
    buildHouse,
    FieldAct,
    Ghost,
    buildingSiteFields,
    buildWindmill,
    House,
    houseFields,
    houseProportions,
    measureHouse,
    measureWindmill,
    RoofTexture,
    SignPicture,
    SiteFootprint,
    siteStages,
    swingBeats,
    useOneShots,
    useWorkshopState,
    Windmill,
    windmillFields,
    windmillProportions,
    Work,
    findWorkshopGood,
    findWorkshopShortfall,
    readNextStageCost,
    Workshop,
    WorkshopMachine,
    WorkshopTrait,
    type WorkshopPromptDrawing,
    formatItemCount,
    type ItemCount,
    type WorkshopRecipe,
} from "../kits/diorama-village";
import { SwingAct, swingStrikeMark } from "../kits/diorama-village/characters";
import { bakeryOffset, bakeryShape, millOffset } from "../maps/farmPlaces";
import { bramDay, farmDoors, wrenDay } from "./days";
import { villagePlaces } from "../maps/villagePlaces";
import { FarmVillager } from "../views/Characters";
import { giverLooks } from "./givers";
import { RequestGiver } from "./requests";
import { GuideReveal, isRevealed } from "./guide";
import { ShopAwning } from "./BakeryFront";
import { FarmItem, nameItemCount, isFarmItem } from "./items";
import {
    readShownStage,
    settleStrike,
    type PendingStrike,
    type StrikeHappening,
} from "./strikes";
import { farmPickups } from "./Pickups";
import {
    farmPressPromptClass,
    readFarmPromptHeight,
    kitPressReach,
} from "./prompt";
import { FarmWorkPlace } from "./workPlaces";
import { bakery, findWorkshop, mill, villageBakery } from "./workshops";
import { BuiltFace, readStageWords, StageFace } from "./PricedPrompt";

//  Hay Day opens a new building as a site its goods fly into, a puff,
//  then the building standing with its keeper; Stardew's Robin builds
//  over days behind a scaffold and Animal Crossing shows a frame
//  overnight. Ours rises under the farmer's hammer: each delivery's
//  stage lands on the swing's strike with a knock and a puff of dust,
//  the site going from its pegs to its sill, posts, frame and walls,
//  and the last strike stands the building in a larger puff. The mill's
//  sails turn and the bakery's chimney smokes while a batch works, and
//  what is ready bobs over the door until it is taken.

const flatGround = () => 0;

/** Metres across the dust a building stands up in, and a stage's. */
const buildPuffMetres = 2.4;
const stagePuffMetres = 1.1;
const puffRadius = meleePuff.object.ps.shape.radius;
const dustColour = "#c9b38a";

/** The workshop's look as the strikes have shown it: the stage its site
 *  stands at, and whether the building stands built. A stage shows on
 *  the strike of the swing that raised it, with a knock and a puff, and
 *  the last as the building standing; a site or a building already
 *  raised as the look mounts, as a save brings one back, shows at once. */
export function useRisingLook({
    buildStages = 1,
}: Pick<WorkshopRecipe, "buildStages">) {
    const state = useWorkshopState();
    const entity = useEntity();
    const stage = useTrait(entity, BuildStageTrait)?.stage;
    const isStanding = state !== undefined && state !== "unbuilt";
    const readSiteShown = (siteStage: number) =>
        readShownStage({ stage: siteStage, isStanding, buildStages });
    //  What it stood at as its state first arrived.
    const firstRef = useRef<number | null>(null);
    if (state !== undefined && stage !== undefined && firstRef.current === null)
        firstRef.current = readSiteShown(stage);
    const [landed, setLanded] = useState<number | null>(null);
    //  The stage last landed, for a frame that reads it before the render.
    const landedRef = useRef<number | null>(null);
    const particles = useParticles();
    const [play, sounds] = useOneShots();
    const world = useWorld();
    //  The delivery whose swing has not struck yet.
    const pendingRef = useRef<PendingStrike | null>(null);
    const land = (stage: number) => {
        landedRef.current = stage;
        setLanded(stage);
        const isLast = stage >= buildStages;
        play(isLast ? upgrade : hammerKnock, [0, 0.6, 0]);
        const at = readTrait(entity, TransformTrait)?.position;
        const metres = isLast ? buildPuffMetres : stagePuffMetres;
        if (at)
            particles.spawn(meleePuff, {
                at: { x: at.x, y: at.y + 0.3, z: at.z - 1.2 },
                color: dustColour,
                count: isLast ? 40 : 14,
                scale: metres / puffRadius,
            });
    };
    const settle = (happening: StrikeHappening) => {
        const { landed: stages, pending } = settleStrike(
            pendingRef.current,
            happening,
        );
        pendingRef.current = pending;
        for (const stage of stages) land(stage);
    };
    useEvent(BuildStageAdvancedEvent, ({ entity: raised, record }) => {
        if (raised !== entity) return;
        const { by, stage } = record;
        settle({
            kind: "raised",
            by,
            stage,
            startedAtSeconds: readGameSeconds(world),
        });
    });
    useEvent(ClipMarkEvent, ({ entity: swinger, record }) => {
        if (
            swinger &&
            record.mark === swingStrikeMark &&
            record.clip.startsWith(SwingAct.Build)
        )
            settle({ kind: "struck", by: swinger });
    });
    useFrame(() =>
        settle({
            kind: "frame",
            elapsedSeconds: pendingRef.current
                ? readSecondsSince(world, pendingRef.current.startedAtSeconds)
                : 0,
            swingSeconds: swingBeats.swingSeconds,
            stage: readSiteShown(
                readTrait(entity, BuildStageTrait)?.stage ?? 0,
            ),
            shown: landedRef.current ?? firstRef.current ?? 0,
        }),
    );
    const shown = landed ?? firstRef.current ?? 0;
    const isBuilt = isStanding && shown >= buildStages;
    return {
        state,
        site: siteStages[Math.min(shown, siteStages.length - 1)],
        isBuilt,
        sounds,
    };
}

/** What `SiteGhost` takes. */
interface SiteGhostProps {
    /** The guide's reveal that shows it, or none for a ghost shown from
     *  the start, as the village's sites are. */
    reveal?: GuideReveal;
    /** The building finished. */
    children: ReactNode;
}

//  Hay Day shows a site's building before it stands and Townscaper
//  previews a piece faint; a site here shows its building as a ghost once
//  the guide reveals it, so the boarded pegs read as "build me". What
//  its next stage takes stands on its press's prompt.
/** The finished building, faint over its site. */
function SiteGhost({ reveal, children }: SiteGhostProps) {
    const world = useWorld();
    const isShown = useWorldRead(
        () => reveal === undefined || isRevealed(world, reveal),
    );
    if (!isShown) return null;
    return <Ghost>{children}</Ghost>;
}

/** `recipe`'s site while it stands unbuilt: the site, its next stage's
 *  share, and what the player lacks of it; none once built. */
function useUnbuiltSite(recipe: WorkshopRecipe) {
    const world = useWorld();
    const character = useCharacter();
    return useWorldRead(() => {
        const site = findWorkshop(world, recipe.name);
        if (!site?.has(WorkshopMachine.is.unbuilt)) return null;
        const build = site.get(BuildStageTrait);
        const share = readNextStageCost(site);
        if (!share || !build) return null;
        const shortfall = character
            ? findWorkshopShortfall({
                  character,
                  holder: findWalletHolder(world, character),
                  cost: share,
              })
            : null;
        const { stage, buildStages } = build;
        return { site, build: { stage, buildStages }, share, shortfall };
    });
}

/** `recipe`'s site's prompt: whether the site still stands unbuilt, its
 *  classes, and its drawing, which while unbuilt carries everything that
 *  stage takes, read out with what the player lacks. */
function useSitePrompt(recipe: WorkshopRecipe) {
    const world = useWorld();
    const unbuilt = useUnbuiltSite(recipe);
    const site = useWorldRead(() => findWorkshop(world, recipe.name));
    return {
        isUnbuilt: unbuilt !== null,
        className: farmPressPromptClass,
        render: (word: string): WorkshopPromptDrawing =>
            unbuilt
                ? {
                      label: readStageWords(word, unbuilt),
                      children: <StageFace word={word} site={unbuilt.site} />,
                  }
                : {
                      label: word,
                      children: site && <BuiltFace word={word} site={site} />,
                  },
    };
}

/** So many of an item as a prompt reads it, in the farm's own plural:
 *  "8 apples". */
const formatFarmCount = ({ item, count }: ItemCount) =>
    isFarmItem(item)
        ? nameItemCount(item, count)
        : formatItemCount({ item, count });

/** What `ReadyCard` takes: the item ready, and where it bobs. */
interface ReadyCardProps {
    item: FarmItem;
    position: Position;
}

/** The item a batch made, bobbing over the door until it is taken, as
 *  Hay Day shows a product over its building. */
function ReadyCard({ item, position }: ReadyCardProps) {
    const meshRef = useRef<Mesh>(null);
    const { map } = usePixelTexture(farmPickups[item].texture);
    useFrame(({ camera, clock }) => {
        const card = meshRef.current;
        if (!card) return;
        card.position.y = position[1] + Math.sin(clock.elapsedTime * 3) * 0.12;
        card.quaternion.copy(camera.quaternion);
    });
    return (
        <mesh ref={meshRef} position={position} scale={0.9}>
            <planeGeometry />
            <meshLambertMaterial
                map={map}
                alphaTest={0.5}
                side={DoubleSide}
                emissive="#ffe7a0"
                emissiveIntensity={0.35}
                emissiveMap={map}
            />
        </mesh>
    );
}

//  The tower as the map stood it, from its seed, 6 to 6.6 m to its tip.
const millSeed = 6558;

/** The mill's walls, the kit's windmill's own. */
const millWalls = buildWindmill({
    fields: windmillFields.parse({}),
    seed: millSeed,
    readGroundHeight: flatGround,
}).collider;

const millFields = windmillFields.parse({});
const millShape = measureWindmill(millFields, millSeed);

/** The mill's site, on the windmill's own octagon: its foot, its stone
 *  to the windmill's, its eaves, and its rafters to the cap's tip. */
const millSite = {
    footprint: SiteFootprint.Octagon,
    width: 2 * windmillProportions.footRadius,
    height: millShape.eaveHeight,
    roofHeight: millShape.height - millShape.eaveHeight,
    plinth: windmillProportions.stoneTop * millShape.height,
    wall: millFields.upperWall,
};

//  A site has no door to walk up to, so it takes a delivery from every
//  side. The built mill is pressed at its door, at the kit's own reach.
/** Metres from its press the mill's site takes a delivery: past the far
 *  wall, to a step behind it. */
const millSiteReach =
    Math.abs(millOffset[2]) + windmillProportions.footRadius + 0.3;

/** The mill: a site that rises a stage a delivery until built, its sails
 *  turning while a batch grinds, and a sack over its door once one is
 *  ready. */
function MillLook() {
    const { state, site, isBuilt, sounds } = useRisingLook(mill);
    const siteFields = useMemo(
        () => buildingSiteFields.parse({ ...millSite, stage: site }),
        [site],
    );
    return (
        <>
            {isBuilt ? (
                <Windmill
                    fields={millFields}
                    seed={millSeed}
                    readGroundHeight={flatGround}
                    turning={state === "working"}
                />
            ) : (
                <>
                    <BuildingSite fields={siteFields} seed={millSeed} />
                    <SiteGhost reveal={GuideReveal.MillGhost}>
                        <Windmill
                            fields={millFields}
                            seed={millSeed}
                            readGroundHeight={flatGround}
                        />
                    </SiteGhost>
                </>
            )}
            {state === "ready" && (
                <ReadyCard item={FarmItem.Flour} position={[0, 4.9, 2.1]} />
            )}
            {sounds}
        </>
    );
}

/** What `Mill` and `Bakery` take. */
export interface WorkshopPlaceProps {
    /** Where the player presses it, before its door, on the ground. */
    position: Position;
}

//  Bram carries each sack while the mill grinds, from beside the door,
//  east of where the player presses, to the pile by his home, in metres
//  from the door. The pile stands west of the pine at (22, 13.5), whose
//  crown hides the ground behind it from the camera.
/** The miller's carry: from beside the mill's door to the sacks' pile. */
const millCarry = { from: [1, -0.2], to: [2.1, 0.8] } as const;

/** The farm's mill, the map's windmill moved east of the stall's line to
 *  the camera: wheat in, flour out. Bram goes in and out of its door,
 *  whose leaf swings inward for him, over a doorway lit at night. */
export function Mill({ position }: WorkshopPlaceProps) {
    const [x, y, z] = position;
    const [fromX, fromZ] = millCarry.from;
    const [toX, toZ] = millCarry.to;
    const millPrompt = useSitePrompt(mill);
    return (
        <>
            {/*  The carry's ground trodden bare, so the meadow never hides
                 Bram to the shoulders as he sets a sack on the pile. */}
            <CoverClearing
                center={[x + (fromX + toX) / 2, z + (fromZ + toZ) / 2]}
                size={[toX - fromX + 0.6, toZ - fromZ + 0.8]}
                radius={0.5}
            />
            <Workshop
                recipe={mill}
                title="the mill"
                verbs={{ start: "Grind", working: "Grinding" }}
                position={position}
                buildingOffset={millOffset}
                collider={millWalls}
                radius={millPrompt.isUnbuilt ? millSiteReach : kitPressReach}
                door={farmDoors.mill}
                promptClassName={millPrompt.className}
                renderPrompt={millPrompt.render}
                promptHeight={readFarmPromptHeight(kitPressReach)}
                costInPrompt={false}
                formatCount={formatFarmCount}
                keeper={
                    <FarmVillager
                        name={RequestGiver.Bram}
                        {...giverLooks[RequestGiver.Bram]}
                        position={[x + 2.2, y, z - 0.4]}
                        schedule={bramDay}
                    >
                        <Work
                            place={FarmWorkPlace.Mill}
                            act={FieldAct.HandOver}
                            path={{
                                from: [
                                    x + millCarry.from[0],
                                    y,
                                    z + millCarry.from[1],
                                ],
                                to: [
                                    x + millCarry.to[0],
                                    y,
                                    z + millCarry.to[1],
                                ],
                            }}
                            carries
                        />
                    </FarmVillager>
                }
            >
                <MillLook />
            </Workshop>
        </>
    );
}

//  A one-storey bakery of 5 by 3.4 m, smaller than the farmhouse's 7 by
//  4.5, under clay tiles where the farmhouse is thatched, its door toward
//  the path with a loaf on the sign beside it, a shop awning over loaves
//  in its windows, and a domed bread oven built onto its east gable, as
//  Hay Day's bakery is an oven first. The awning takes the door lantern's
//  and the flower boxes' places.
const bakerySeed = 33;
const bakeryFields = houseFields.parse({
    ...bakeryShape,
    roof: RoofTexture.RoofTiles,
    sign: true,
    signPicture: SignPicture.Loaf,
    lantern: false,
    flowerBoxes: false,
});
const frontWindows = [-0.45, 1.25];

/** The oven's place against the east gable, from the bakery's middle. */
const ovenAt: Position = [bakeryShape.width / 2 + 0.95, 0, -0.4];
/** Loaves on the oven's ledge while it waits and once a batch is ready. */
const ovenFields = {
    waiting: breadOvenFields.parse({ loaves: 2 }),
    ready: breadOvenFields.parse({ loaves: 4 }),
};
/** The bakery's site, on the house's own footprint, eaves and ridge. */
const bakeryHeights = measureHouse(bakeryFields, bakerySeed);
const bakerySite = {
    width: bakeryShape.width,
    depth: bakeryShape.depth,
    height: bakeryHeights.eaves,
    roofHeight: bakeryHeights.peak - bakeryHeights.eaves,
    plinth: houseProportions.plinth,
    wall: bakeryFields.wall,
    doorOffset: bakeryShape.doorOffset,
};

//  Wren carries each tray of dough while the bakery bakes, from beside
//  its door to the oven's mouth on the east gable, sets it in, and walks
//  back for the next, as Bram carries the mill's sacks: the sheets draw
//  no knead or bake, and the lit oven and the chimney's smoke show the
//  baking itself.
/** The baker's carry, from where the player presses: from beside the
 *  door to before the oven. */
const bakeryCarry = { from: [1.4, 0.2], to: [5.15, -1.5] } as const;

/** The bakery's walls, the kit's house's, the same over its site. */
const bakeryWalls = buildHouse({
    fields: bakeryFields,
    seed: bakerySeed,
    readGroundHeight: flatGround,
}).collider;
/** The oven's walls, which stand only once the bakery is built, since
 *  its site ends at the gable. */
const ovenWalls = buildBreadOven().collider;

/** What `BakeryLook` takes: the bakery's recipe, and the guide's reveal
 *  that shows its ghost, or none to show it from the start. */
interface BakeryLookProps {
    recipe: typeof bakery | typeof villageBakery;
    reveal?: GuideReveal;
}

/** A bakery: a site that rises a stage a delivery until built, then a
 *  cottage with its oven, whose fire burns and whose chimney smokes while
 *  a batch bakes, and what it baked over its door once it is ready. */
function BakeryLook({ recipe, reveal }: BakeryLookProps) {
    const { state, site, isBuilt, sounds } = useRisingLook(recipe);
    const good = useTrait(useEntity(), WorkshopTrait)?.good ?? "";
    const made = findWorkshopGood(recipe, good).output.item;
    const siteFields = useMemo(
        () => buildingSiteFields.parse({ ...bakerySite, stage: site }),
        [site],
    );
    return (
        <>
            {isBuilt ? (
                <>
                    <House
                        fields={bakeryFields}
                        seed={bakerySeed}
                        readGroundHeight={flatGround}
                        smoke={state === "working"}
                        seeThrough
                    />
                    <ShopAwning
                        front={bakeryShape.depth / 2}
                        windows={frontWindows}
                    />
                    <group position={ovenAt}>
                        <BreadOven
                            fields={
                                state === "ready"
                                    ? ovenFields.ready
                                    : ovenFields.waiting
                            }
                            seed={bakerySeed}
                            lit={state === "working"}
                        />
                    </group>
                </>
            ) : (
                <>
                    <BuildingSite fields={siteFields} seed={bakerySeed} />
                    <SiteGhost reveal={reveal}>
                        <House
                            fields={bakeryFields}
                            seed={bakerySeed}
                            readGroundHeight={flatGround}
                        />
                        <group position={ovenAt}>
                            <BreadOven
                                fields={ovenFields.waiting}
                                seed={bakerySeed}
                            />
                        </group>
                    </SiteGhost>
                </>
            )}
            {state === "ready" && isFarmItem(made) && (
                <ReadyCard
                    item={made}
                    position={[bakeryShape.doorOffset, 5.1, 2.3]}
                />
            )}
            {sounds}
        </>
    );
}

/** The farm's bakery, beside the farmhouse: flour in,
 *  bread out. Wren goes in and out of its door, whose leaf its `House`
 *  swings. */
export function Bakery({ position }: WorkshopPlaceProps) {
    const [x, y, z] = position;
    const bakeryPrompt = useSitePrompt(bakery);
    return (
        <Workshop
            recipe={bakery}
            title="the bakery"
            verbs={{ start: "Bake", working: "Baking" }}
            position={position}
            buildingOffset={bakeryOffset}
            collider={bakeryWalls}
            door={farmDoors.bakery}
            promptClassName={bakeryPrompt.className}
            renderPrompt={bakeryPrompt.render}
            promptHeight={readFarmPromptHeight(kitPressReach)}
            costInPrompt={false}
            formatCount={formatFarmCount}
            keeper={
                //  The keeper slot mounts once built, outside the look,
                //  where the oven's walls stand as logic.
                <>
                    <FarmVillager
                        name={RequestGiver.Wren}
                        {...giverLooks[RequestGiver.Wren]}
                        position={[
                            x + bakeryCarry.from[0],
                            y,
                            z + bakeryCarry.from[1],
                        ]}
                        schedule={wrenDay}
                    >
                        <Work
                            place={FarmWorkPlace.Bakery}
                            act={FieldAct.HandOver}
                            path={{
                                from: [
                                    x + bakeryCarry.from[0],
                                    y,
                                    z + bakeryCarry.from[1],
                                ],
                                to: [
                                    x + bakeryCarry.to[0],
                                    y,
                                    z + bakeryCarry.to[1],
                                ],
                            }}
                            carries
                        />
                    </FarmVillager>
                    <Entity
                        name="bread oven"
                        position={[
                            x + bakeryOffset[0] + ovenAt[0],
                            y + ovenAt[1],
                            z + bakeryOffset[2] + ovenAt[2],
                        ]}
                        collider={ovenWalls}
                    />
                </>
            }
        >
            <BakeryLook recipe={bakery} reveal={GuideReveal.BakeryGhost} />
        </Workshop>
    );
}

/** The village bakery's prompt at an idle oven the bag bakes nothing at. */
const pastryNeedsLine = "Needs a pastry's goods to bake";

/** The village's bakery, the farm's look on the grass south-east of the
 *  inn's lane: the larder's goods and the village's produce in, pastries
 *  out. Its baker is the
 *  villager of her house, who works it once she takes her job; until
 *  then the player bakes by hand. */
export function VillageBakery() {
    const [x, y, z] = villagePlaces.bakery;
    const sitePrompt = useSitePrompt(villageBakery);
    //  The kit names every good's inputs at an idle oven the bag can bake
    //  nothing at, too long a line for four pastries; the panel at its
    //  door lists them.
    const bakeryPrompt = (word: string) =>
        sitePrompt.render(word.startsWith("Needs ") ? pastryNeedsLine : word);
    return (
        <Workshop
            recipe={villageBakery}
            title="the bakery"
            verbs={{ start: "Bake", working: "Baking" }}
            position={villagePlaces.bakery}
            buildingOffset={bakeryOffset}
            collider={bakeryWalls}
            promptClassName={sitePrompt.className}
            renderPrompt={bakeryPrompt}
            promptHeight={readFarmPromptHeight(kitPressReach)}
            costInPrompt={false}
            formatCount={formatFarmCount}
            keeper={
                <Entity
                    name="village bread oven"
                    position={[
                        x + bakeryOffset[0] + ovenAt[0],
                        y + ovenAt[1],
                        z + bakeryOffset[2] + ovenAt[2],
                    ]}
                    collider={ovenWalls}
                />
            }
        >
            <BakeryLook recipe={villageBakery} />
        </Workshop>
    );
}
