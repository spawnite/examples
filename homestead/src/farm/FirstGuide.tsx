import {
    Hud,
    readTrait,
    Text,
    useWorld,
    useWorldRead,
    Views,
    WorldMarker,
    type Position,
} from "@spawnite/engine";
import { useDogLine } from "./DogLine";
import type { DogLineName } from "./dogLines";
import { GuideDog } from "./guideDog";
import { findDogRest } from "./dogRest";
import { GoalLead } from "./GoalLead";
import { useEffect, useRef, useState } from "react";
import { GoalColumnPanel } from "./GoalColumnPanel";
import { useIsUnderPlate } from "./plateBox";
import {
    createQuery,
    findEntity,
    InactiveTrait,
    Not,
    type World,
} from "@spawnite/engine/core";
import { countItem } from "@spawnite/engine/inventory";
import { findWeapon, WeaponName, WeaponTrait } from "../combat/weapons";
import { isEnemyAwake } from "./areas";
import {
    GoalMarker,
    GoalPlate,
    RequestBoardTrait,
    Saying,
    WorldTag,
} from "../kits/diorama-village";
import { openRoute, routeLabel } from "./bookStore";
import { readCount } from "./countLooks";
import { goalPictures } from "./goalPictures";
import { farmCrops } from "./crops";
import { dodgeCues, isDodgeResting, readMarkerWords } from "./dodgeCue";
import { DodgeShowingTrait, ShowingAct } from "./dodgeShowing";
import {
    findDummy,
    findPictureWaypoint,
    readRoadOffset,
    isPressedNow,
    findHomePlot,
    findPlayersCharacter,
    GuideStep,
    GuideTrait,
    greetingSteps,
    readFoot,
    readMarkFoot,
    guideSteps,
    readLedStep,
    TrackedGoodTrait,
    isGreeting,
    isGreetingStep,
    readGuideStep,
    isBuyingWoodlot,
} from "./guide";
import { coinsNeed, type GuideNeed } from "./guide/buildCosts";
import { isHoeKept } from "./hoe";
import { findGreeter, greeters } from "./greeters";
import { BagCoach } from "./BagCoach";
import { FightLessonCoach } from "./FightLessonCoach";
import { GladeThought, GoalBandWatch } from "./GladeThought";
import { MomentLine, MomentMarker, MomentPlate } from "./GuideMoments";
import { MoveCoach } from "./MoveCoach";
import { useIsWelcomeShown } from "./WelcomeCard";
import { MilestoneStar, MissionIcon, readGuideTone } from "./guideTones";
import { isFarmHand } from "./farmJob";
import { VillagerJobTrait } from "./jobs";
import { FarmItem } from "./items";
import { isBoardPinned, readHudMoments } from "./moments";
import { coinName, reputationName } from "./Pickups";
import { PlotTrait, StallKeeperTrait, StallTrait } from "./plot";
import {
    farmPromptClass,
    isMarkerOverCharacter,
    kitPressReach,
    readFarmPromptHeight,
} from "./prompt";
import { readGateSteps } from "./RoadGate";
import { isAskMarking, isAskOnPlate } from "./track";
import { VillageCheer } from "./VillageCheer";
import { RoadCheer } from "./RoadCheer";
import { FarmMap } from "./maps";
import { harbourOrder } from "./harbourRoad";
import { bakery, findWorkshop, mill } from "./workshops";
import { HudPiece, useIsHudPieceShown } from "./hudPieces";
import { gladeOaksToFell, readFelledOaks } from "./gladeGoals";
import { PostPips, PostPrompt, useLessonReward } from "./PostGoal";
import {
    type GuideViewProps,
    useFirstCrop,
    isWoodSource,
    GoalCard,
} from "./guide/hud/GoalCard";

/** What `readMarkerPicture` reads beside the step: the first crop's
 *  harvest, whether a source gives wood, the weapon in hand, and whether
 *  the step buys the woodlot. */
interface MarkerPictureOptions {
    harvest: FarmItem;
    isWood: boolean;
    weapon: WeaponName;
    buyingWoodlot: boolean;
}

/** What the marker draws over each step's target: the result the goal
 *  gives, the place it builds, or at the training dummy the weapon trained
 *  with, by the weapon bar's own picture of it. */
function readMarkerPicture(
    step: GuideStep,
    { harvest, isWood, weapon, buyingWoodlot }: MarkerPictureOptions,
) {
    switch (step) {
        case GuideStep.PullAxe:
            return { image: goalPictures.axe, label: "The axe" };
        case GuideStep.FellOaks:
            return { image: goalPictures.tree, label: "Oak" };
        case GuideStep.CraftWeapon:
            return { image: goalPictures.forge, label: "Craft" };
        //  The breaking dummy's goal pictures the
        //  weapon made, not the dummy; an enemy's, the weapon to strike it.
        case GuideStep.TrainPost:
        case GuideStep.DodgeDummy:
        case GuideStep.ClearLane:
        case GuideStep.ClearYard:
        case GuideStep.ClearStall:
        case GuideStep.ClearMeadow: {
            const { icon, label } = findWeapon(weapon);
            return {
                image: `${import.meta.env.BASE_URL}${icon}`,
                label,
            };
        }
        case GuideStep.TravelFarm:
            return { image: goalPictures.road, label: "Road" };
        case GuideStep.TakeHoe:
            return { image: goalPictures.hoe, label: "The hoe" };
        case GuideStep.Till:
            return { image: goalPictures.plot, label: "Plot" };
        case GuideStep.Water:
            return { image: goalPictures.wateringCan, label: "Water" };
        case GuideStep.Sow:
        case GuideStep.Grow:
        case GuideStep.Harvest:
            return readCount(harvest);
        case GuideStep.Sell:
            return readCount(coinName);
        case GuideStep.Travel:
            return { image: goalPictures.road, label: "Road" };
        case GuideStep.Hire:
        case GuideStep.Bake:
            return readCount(FarmItem.Bread);
        case GuideStep.MeetElder:
            return { image: goalPictures.greeting, label: "Elder" };
        case GuideStep.Gather:
            return readCount(isWood ? FarmItem.Wood : FarmItem.Stone);
        case GuideStep.BuildMill:
            return { image: goalPictures.mill, label: "Mill" };
        case GuideStep.Grind:
            return readCount(FarmItem.Flour);
        case GuideStep.BuildBakery:
            return { image: goalPictures.bakery, label: "Bakery" };
        case GuideStep.RepairFarmhand:
        case GuideStep.RepairWoodcutter:
        case GuideStep.RepairBaker:
        case GuideStep.RepairCartDriver:
            return { image: goalPictures.cottage, label: "House" };
        case GuideStep.HireFarmhand:
        case GuideStep.HireWoodcutter:
            return buyingWoodlot
                ? { image: goalPictures.tree, label: "Woodlot" }
                : { image: goalPictures.cottage, label: "Hire" };
        case GuideStep.BuildVillageBakery:
        case GuideStep.HireBaker:
            return { image: goalPictures.bakery, label: "Bakery" };
        case GuideStep.HireCartDriver:
        case GuideStep.CartRun:
            return { image: goalPictures.cart, label: "Cart" };
        case GuideStep.FillOrder:
            return readCount(harbourOrder.item);
        case GuideStep.TravelHarbour:
            return { image: goalPictures.road, label: "Road" };
        case GuideStep.MeetHarbour:
            return { image: goalPictures.greeting, label: "Harbourmaster" };
        case GuideStep.BuildQuay:
            return { image: goalPictures.ship, label: "Quay" };
        case GuideStep.LoadShip:
            return { image: goalPictures.ship, label: "Ship" };
        case GuideStep.OpenHill:
            return { image: goalPictures.cottage, label: "Hill" };
        case GuideStep.RepairStallkeeper:
        case GuideStep.RepairQuayHand:
        case GuideStep.RepairCarter:
            return { image: goalPictures.cottage, label: "House" };
        case GuideStep.HireStallkeeper:
        case GuideStep.HireQuayHand:
        case GuideStep.HireMiner:
            return { image: goalPictures.cottage, label: "Hire" };
        case GuideStep.BuildCraftStreet:
            return { image: goalPictures.crate, label: "Shops" };
        case GuideStep.ShipOnItsOwn:
            return { image: goalPictures.larder, label: "Store" };
        case GuideStep.TravelMine:
            return { image: goalPictures.road, label: "Road" };
        case GuideStep.MineCopper:
            return readCount(FarmItem.CopperOre);
        case GuideStep.ForgeTool:
            return { image: goalPictures.forge, label: "Forge" };
        case GuideStep.MineWorkings:
            return readCount(FarmItem.Coal);
        case GuideStep.CrossDrift:
            return readCount(FarmItem.IronOre);
        case GuideStep.CutVein:
            return readCount(FarmItem.Amethyst);
        case GuideStep.BestOrder:
            return readCount(coinName);
        case GuideStep.FillRequests:
        case GuideStep.Done:
            return readCount(reputationName);
    }
}

/** Metres over its target's foot the marker's picture floats, clear of
 *  what it marks, and the metres across its ring: a plot is wide. */
const markerShapes: Partial<
    Record<GuideStep, { height: number; size: number }>
> = {
    //  Over the stump's handle and the bench's top. An oak's ring is as
    //  wide as the grass parted round its roots, so it shows past the
    //  crown from the glade's high camera.
    [GuideStep.PullAxe]: { height: 2.2, size: 1.6 },
    [GuideStep.FellOaks]: { height: 4.2, size: 3.2 },
    [GuideStep.CraftWeapon]: { height: 2, size: 2.4 },
    //  Just over the dummy's hat, so the picture reads as the dummy's,
    //  its ring hugging the dummy's foot.
    [GuideStep.TrainPost]: { height: 2.2, size: 1 },
    //  Over the dummy's raised arm, its ring hugging its foot.
    [GuideStep.DodgeDummy]: { height: 2.6, size: 1.2 },
    [GuideStep.TravelFarm]: { height: 2.2, size: 2.4 },
    //  Over an enemy's head, its ring round its foot.
    [GuideStep.ClearLane]: { height: 2.6, size: 1.6 },
    [GuideStep.ClearYard]: { height: 2.6, size: 1.6 },
    //  Over the hoe's handle, as over the stump's.
    [GuideStep.TakeHoe]: { height: 2, size: 1.4 },
    [GuideStep.Till]: { height: 2, size: 10 },
    [GuideStep.Sow]: { height: 2, size: 10 },
    [GuideStep.Water]: { height: 2, size: 10 },
    [GuideStep.Grow]: { height: 2.4, size: 10 },
    [GuideStep.Harvest]: { height: 2.4, size: 10 },
    [GuideStep.ClearStall]: { height: 2.6, size: 1.6 },
    [GuideStep.Sell]: { height: 3.2, size: 2 },
    //  A stump or a rock is knee-high; a marker at a building's height
    //  floated a metre and a half over it.
    [GuideStep.Gather]: { height: 1.3, size: 1.6 },
    [GuideStep.ClearMeadow]: { height: 2.6, size: 1.6 },
    [GuideStep.BuildMill]: { height: 3.4, size: 2 },
    [GuideStep.Grind]: { height: 3.4, size: 2 },
    [GuideStep.BuildBakery]: { height: 3.4, size: 2 },
    //  Over the board's line, which stands on the board's top.
    [GuideStep.FillRequests]: { height: 4.6, size: 2.2 },
    [GuideStep.Bake]: { height: 3.4, size: 2 },
    [GuideStep.BuildVillageBakery]: { height: 3.4, size: 2 },
    //  Over the greeter's head, as the keeper's line stands.
    [GuideStep.MeetElder]: { height: 2.6, size: 1.6 },
    //  Over a village house's roof, as wide as its front.
    [GuideStep.RepairFarmhand]: { height: 4.6, size: 3 },
    [GuideStep.RepairWoodcutter]: { height: 4.6, size: 3 },
    [GuideStep.RepairBaker]: { height: 4.6, size: 3 },
    [GuideStep.RepairCartDriver]: { height: 4.6, size: 3 },
    //  Over the road's end, as wide as the path.
    [GuideStep.Travel]: { height: 2.2, size: 2.4 },
    [GuideStep.MeetHarbour]: { height: 2.6, size: 1.6 },
    //  Over a site's gate or fence, as wide as the lane it shuts.
    [GuideStep.BuildQuay]: { height: 3.2, size: 2.4 },
    [GuideStep.OpenHill]: { height: 3.2, size: 2.4 },
    [GuideStep.BuildCraftStreet]: { height: 3.2, size: 2.4 },
    //  Over the pier's head where the ship moors.
    [GuideStep.LoadShip]: { height: 2.6, size: 2 },
    [GuideStep.RepairStallkeeper]: { height: 4.6, size: 3 },
    [GuideStep.RepairQuayHand]: { height: 4.6, size: 3 },
    [GuideStep.RepairCarter]: { height: 4.6, size: 3 },
    [GuideStep.ShipOnItsOwn]: { height: 2.4, size: 1.6 },
    //  Over a seam's crown of rock, and over the anvil.
    [GuideStep.MineCopper]: { height: 2.6, size: 2 },
    [GuideStep.ForgeTool]: { height: 3, size: 2 },
};
const markerShape = { height: 2.6, size: 1.8 };

//  A press prompt sits just over its thing, and the goal's picture
//  stands above where the prompt would stand, never between the two,
//  while the player walks up, before the picture steps back for the
//  prompt.
//  ponytail: a floor in metres from the common reach's prompt and a 960
//  by 540 shot's plate heights, since the prompt's plate keeps its pixels
//  while the world scales; a world tag the engine stacks over another
//  would make it exact.
/** Metres over the ground the marker's picture stands at least: over the
 *  foot of a press prompt at the kit's reach, its plate and a gap. */
const overPromptHeight = readFarmPromptHeight(kitPressReach) + 1.3;

/** Metres over its target's foot the guide's picture floats at `step`'s
 *  shape. The post's call stands beside the dummy, not over it, so its
 *  picture needs no floor over a prompt. */
export function readGuideMarkerHeight(step: GuideStep) {
    const { height } = markerShapes[step] ?? markerShape;
    return step === GuideStep.TrainPost
        ? height
        : Math.max(height, overPromptHeight);
}

/** Metres over the ground the felling's count stands on its ring's near
 *  edge, clear of the grass parted round the roots. */
const countLift = 0.2;

/** The step whose own place a source of `need` is, whose marker shape it
 *  takes: a rock or a stump the gather's, the plot the sowing's, the mill
 *  the grind's and the stall the sale's. */
function readSourceStep(need: GuideNeed, isPlot: boolean) {
    if (isPlot) return GuideStep.Sow;
    if (need === FarmItem.Flour) return GuideStep.Grind;
    if (need === coinsNeed) return GuideStep.Sell;
    return GuideStep.Gather;
}

//  The picture floats at a goal's height, far over a pea, so in a fight
//  it lands on the player's own head; the enemy's bar marks it then.
/** Whether the guide's goal is an enemy that is awake now: one that has
 *  noticed the player, as its health bar shows. */
export const isGoalEnemyAwake = (world: World) =>
    isEnemyAwake(findPictureWaypoint(world)?.entity);

/** What `Marker` takes: the chain's step and the first loop's harvest,
 *  and the line the dog says now. */
interface GuideMarkerProps extends GuideViewProps {
    dogLine: DogLineName | null;
    /** Whether the dog says the goal's line again while it waits undone. */
    isDogRepeating?: boolean;
}

/** The one marker over the guide's target, and the dog that leads to it
 *  from afar. */
export function GuideMarker({
    step: ledStep,
    harvest,
    dogLine,
    isDogRepeating,
}: GuideMarkerProps) {
    const world = useWorld();
    const isDodged = useWorldRead(() => isDodgeResting(world, ledStep));
    //  The target is the road already, so its marker takes the road's look.
    const step = isDodged ? GuideStep.TravelFarm : ledStep;
    const markerWords = useWorldRead(() => readMarkerWords(world, ledStep));
    //  The dog's line stands alone over its showing.
    const isShowing = useWorldRead(
        () =>
            (world.get(DodgeShowingTrait)?.act ?? ShowingAct.None) !==
            ShowingAct.None,
    );
    const target = useWorldRead(() => {
        const waypoint = findPictureWaypoint(world);
        const entity = waypoint?.entity;
        return {
            at: readMarkFoot(world, entity),
            //  A stump and an oak give wood; a rock and a boulder stone.
            isWood: isWoodSource(entity),
            need: waypoint?.need,
            isResting: !!waypoint?.isResting,
            isPlot: !!entity?.has(PlotTrait),
            isEnemyAwake: isGoalEnemyAwake(world),
            roadOffset: readRoadOffset(world, entity),
            //  Its own prompt names the thing, so the picture steps back.
            isPressed: !!entity && isPressedNow(world, entity),
        };
    });
    const felled = useWorldRead(() => readFelledOaks(world));
    const buyingWoodlot = useWorldRead(() => isBuyingWoodlot(world, step));
    //  The bench hands the made weapon over into the hand.
    const held = useWorldRead(() => {
        const character = findPlayersCharacter(world);
        return (
            (character && readTrait(character, WeaponTrait)?.held) ??
            WeaponName.Sword
        );
    });
    const lead = useWorldRead(() => readGuideLead(world));
    const tone = readGuideTone(step);
    const shaped = target.need
        ? readSourceStep(target.need, target.isPlot)
        : step;
    const { size } = markerShapes[shaped] ?? markerShape;
    const height = readGuideMarkerHeight(shaped);
    const isUnderPlate = useIsUnderPlate(target.at, height);
    const rest = useWorldRead(() => findDogRest(world));
    //  Keyed, so the dog that led to a goal is the one that rests by it.
    if (!target.at)
        return (
            rest && (
                <>
                    <GuideDog key="dog" target={rest} line={null} isResting />
                </>
            )
        );
    //  At a source the marker shows what it gives, as a picture of the
    //  goal's lack, and stands at a source's height, not the goal's.
    const { image, label } = target.need
        ? readCount(target.need === coinsNeed ? coinName : target.need)
        : readMarkerPicture(step, {
              harvest,
              isWood: target.isWood,
              weapon: held,
              buyingWoodlot,
          });
    //  The felling's count stands small at
    //  the ring by the trunk, never as a tile over the crown, so the ring
    //  shows alone and the count sits on its near edge.
    const isCounting = step === GuideStep.FellOaks;
    //  A source a tracked good leads to keeps its own picture alone.
    const words = target.need ? null : markerWords;
    //  The dodge lesson asks for no strike, so no sword stands over the
    //  dummy: its line alone, or the ring while it says nothing.
    const isDodgeLesson = step === GuideStep.DodgeDummy && !target.need;
    const isWordsAlone = isDodgeLesson && words !== null;
    const isRoadOut = step === GuideStep.TravelFarm && words !== null;
    return (
        <>
            <GoalMarker
                position={target.at}
                image={isCounting || isDodgeLesson ? undefined : image}
                label={label}
                height={height}
                size={size}
                colour={tone.colour}
                resting={target.isResting}
                hidden={target.isPressed || isUnderPlate}
                className={
                    isCounting ||
                    (isDodgeLesson && !isWordsAlone) ||
                    isRoadOut ||
                    isShowing ||
                    target.isEnemyAwake ||
                    (!!target.roadOffset &&
                        isMarkerOverCharacter(target.roadOffset, height))
                        ? "hidden"
                        : `${farmPromptClass} ${tone.cardClass} flex-row items-center gap-1 px-1 py-1`
                }
            >
                {tone.isStarred && !target.isResting && <MilestoneStar />}
                {isWordsAlone && (
                    <Text className="px-1 text-sm font-bold whitespace-nowrap text-inherit">
                        {words}
                    </Text>
                )}
            </GoalMarker>
            {isDodged && <DodgedTag />}
            {isRoadOut && dogLine !== "road" && (
                <RoadOutMark
                    position={[
                        target.at[0],
                        target.at[1] + height,
                        target.at[2],
                    ]}
                    image={image}
                    words={words}
                />
            )}
            {isCounting && (
                <WorldTag
                    position={[
                        target.at[0],
                        target.at[1] + countLift,
                        target.at[2] + size / 2,
                    ]}
                    className={`${farmPromptClass} ${tone.cardClass} px-1.5 py-0`}
                >
                    <Text tabular className="text-sm font-bold text-inherit">
                        {`${felled} / ${gladeOaksToFell}`}
                    </Text>
                </WorldTag>
            )}
            {step === GuideStep.TrainPost && !target.need && (
                <>
                    <PostPrompt position={target.at} />
                    <PostPips position={target.at} className={tone.cardClass} />
                </>
            )}
            {lead && <GoalLead target={lead} near={size / 2 + 2} />}
            <GuideDog
                key="dog"
                target={lead ?? target.at}
                line={dogLine}
                repeatsLine={isDogRepeating}
                isPostLesson={
                    step === GuideStep.TrainPost &&
                    !target.need &&
                    //  The dog leads to the post itself, its lead the
                    //  post's own foot where it has one.
                    (!lead ||
                        Math.hypot(
                            lead[0] - target.at[0],
                            lead[2] - target.at[2],
                        ) < 0.5)
                }
            />
        </>
    );
}

/** The dodge's praise over the dummy while it rests beaten. */
function DodgedTag() {
    const world = useWorld();
    const at = useWorldRead(() => readFoot(findDummy(world)));
    if (!at) return null;
    const { height } = markerShapes[GuideStep.DodgeDummy] ?? markerShape;
    return (
        <WorldTag
            position={[at[0], at[1] + height, at[2]]}
            className={farmPromptClass}
        >
            <Text className="text-sm font-bold whitespace-nowrap text-inherit">
                {dodgeCues.dodged}
            </Text>
        </WorldTag>
    );
}

/** What `RoadOutMark` takes: the marker's point, picture and words. */
interface RoadOutMarkProps {
    position: Position;
    image: string | undefined;
    words: string;
}

/** Across, in HUD units, the road out's picture on its plate. */
const roadOutSize = 40;

//  A `WorldTag` leaves the screen with its point, so from the glade's
//  south half nothing named the way out.
/** The road out's picture and words over it, held at the screen's edge and
 *  pointing to it while the road is off the screen. */
const RoadOutMark = ({ position, image, words }: RoadOutMarkProps) => (
    <WorldMarker
        x={position[0]}
        y={position[1]}
        z={position[2]}
        size={roadOutSize}
        label={words}
        textSize={18}
        showDistance={false}
        className="text-[#fff1cf]"
    >
        {/*  The plate of `farmPromptClass`, as every marker's picture has. */}
        <rect
            x={1}
            y={1}
            width={roadOutSize - 2}
            height={roadOutSize - 2}
            rx={5}
            strokeWidth={2}
            className="fill-[#2a1a10]/85 stroke-[#c99a4a]"
        />
        <image
            href={image}
            x={4}
            y={4}
            width={roadOutSize - 8}
            height={roadOutSize - 8}
            className="[image-rendering:pixelated]"
        />
    </WorldMarker>
);

/** Where the wind leads and the dog runs on to, or none, where the dog
 *  sits by the goal: a place at rest calls nobody across the map, and one
 *  the player stands at needs no lead. */
function readGuideLead(world: World) {
    const waypoint = findPictureWaypoint(world);
    const at = readFoot(waypoint?.entity);
    if (!waypoint || !at) return undefined;
    if (waypoint.isResting || isPressedNow(world, waypoint.entity))
        return undefined;
    return at;
}

//  Harvest Moon's villagers say a few words, once, where a picture
//  cannot: the keeper names what she buys, and the board asks for help.
//  A villager indoors or away by the road says nothing: its body stands
//  out of play behind the door or the exit.
const keepers = createQuery(StallKeeperTrait, Not(InactiveTrait));
const hands = createQuery(VillagerJobTrait, Not(InactiveTrait));
/** Every speaker but the villagers, whose line is Hazel's alone. */
const isAnyone = () => true;

/** Each villager's line: the step it explains, who says it, and how far
 *  over their foot it stands. Past the hire, Hazel points the player at
 *  the farm's land and Marigold at the stall's trade. */
const lines = [
    {
        step: GuideStep.Sell,
        text: "Wheat? I'll buy it!",
        speaker: keepers,
        height: 2.2,
    },
    {
        step: GuideStep.FillRequests,
        text: "Neighbours need a hand!",
        speaker: createQuery(RequestBoardTrait),
        height: 2.4,
    },
    {
        step: GuideStep.Bake,
        text: "Bread sells best!",
        speaker: keepers,
        height: 2.2,
    },
    {
        step: GuideStep.Travel,
        text: "The road's open!",
        speaker: hands,
        height: 2.2,
    },
];

/** Who says `step`'s line, in play, or undefined for none. */
export function findGuideSpeaker(world: World, step: GuideStep) {
    const line = lines.find((row) => row.step === step);
    return line
        ? findEntity(
              world,
              line.speaker,
              line.speaker === hands ? isFarmHand : isAnyone,
          )
        : undefined;
}

/** Seconds the board's line stands once requests pin. */
const boardLineSeconds = 6;

//  Stardew Valley's board marks a day a request is posted and says
//  nothing between: the board's line is said once, as the first requests
//  pin, for a few seconds, never over a board with nothing on it.
/** Whether the board's line shows at `step`: from the first time this
 *  page sees a request pinned at the board's goal, for its seconds of
 *  being seen, once. The guide mounts it, so a moment or the rain that
 *  hides the line a while pauses its seconds rather than spending them. */
function useBoardLine(step: GuideStep, isHidden: boolean) {
    const world = useWorld();
    const isPinned = useWorldRead(
        () => step === GuideStep.FillRequests && isBoardPinned(world),
    );
    const [isSpent, setIsSpent] = useState(false);
    const millisecondsLeftRef = useRef(boardLineSeconds * 1000);
    const isShowing = isPinned && !isHidden && !isSpent;
    useEffect(() => {
        if (!isShowing) return;
        const start = performance.now();
        const timer = setTimeout(
            () => setIsSpent(true),
            millisecondsLeftRef.current,
        );
        return () => {
            clearTimeout(timer);
            millisecondsLeftRef.current -= performance.now() - start;
        };
    }, [isShowing]);
    return isShowing;
}

/** What `Line` takes: the step, and whether the board's line is being
 *  said now. */
interface LineProps {
    step: GuideStep;
    isBoardSaid: boolean;
    isDogSpeaking: boolean;
}

/** Metres over a greeter's foot their line stands, over the head. */
const greetingLineHeight = 2.2;

/** The line a greeting step's greeter says over them, from the player
 *  reaching them until the guide moves on. */
function GreeterLine({ step }: Pick<GuideViewProps, "step">) {
    const world = useWorld();
    const map = isGreetingStep(step) ? greetingSteps[step] : null;
    const at = useWorldRead(() =>
        map && isGreeting(world) ? readFoot(findGreeter(world, map)) : null,
    );
    if (!map || !at) return null;
    return (
        <Saying
            text={greeters[map].line}
            position={at}
            height={greetingLineHeight}
        />
    );
}

/** The line the step's villager says, over them; the board's only as
 *  requests first pin. */
function Line({ step, isBoardSaid, isDogSpeaking }: LineProps) {
    const world = useWorld();
    const line = lines.find((row) => row.step === step);
    const at = useWorldRead(() =>
        line ? readFoot(findGuideSpeaker(world, step)) : null,
    );
    //  One voice at a time: the villager waits out the dog's line.
    if (!line || !at || isDogSpeaking) return null;
    if (step === GuideStep.FillRequests && !isBoardSaid) return null;
    return <Saying text={line.text} position={at} height={line.height} />;
}

//  A load's guide catches up on its first step, so no goal it has
//  already passed draws before then.
/** Whether the guide has read the land since the world was made. */
function useIsLandRead() {
    const world = useWorld();
    return useWorldRead(() => !!world.get(GuideTrait)?.isLandRead);
}

/** What `ChainMarker` takes: the chain's step and the first loop's
 *  harvest, whether a moment speaks, and whether the board's line has. */
interface ChainMarkerProps extends GuideViewProps {
    isMomentSpeaking: boolean;
    isBoardSaid: boolean;
}

/** The chain's marker and lines, once the guide has read the land. */
function ChainMarker({
    step,
    harvest,
    isMomentSpeaking,
    isBoardSaid,
}: ChainMarkerProps) {
    //  The dog names the road before the road's own words show, which
    //  stand where its bubble does.
    const dogLine = useDogLine();
    const world = useWorld();
    //  The dog says the goal's line again only while it is the one voice
    //  and leads to the chain's goal: no villager's line stands, and no
    //  good the player tracks takes the lead from the step it names.
    const isDogRepeating = useWorldRead(() => {
        const isVillagerSaying =
            lines.some((row) => row.step === step) &&
            !!readFoot(findGuideSpeaker(world, step)) &&
            (step !== GuideStep.FillRequests || isBoardSaid);
        return (
            !isMomentSpeaking &&
            !isVillagerSaying &&
            world.get(TrackedGoodTrait)?.item == null
        );
    });
    if (!useIsLandRead()) return null;
    return (
        <Views>
            <GuideMarker
                step={step}
                harvest={harvest}
                dogLine={dogLine}
                isDogRepeating={isDogRepeating}
            />
            {!isMomentSpeaking && (
                <Line
                    step={step}
                    isBoardSaid={isBoardSaid}
                    isDogSpeaking={dogLine !== null}
                />
            )}
            <GreeterLine step={step} />
        </Views>
    );
}

/** Once the guide is done, the mission is the first step not yet met
 *  of the shut gate on the player's map, until the gate opens. */
function GateMission({ step }: Pick<GuideViewProps, "step">) {
    const next = useWorldRead(readGateSteps)?.find(({ isDone }) => !isDone);
    if (!next) return null;
    return (
        <Hud>
            <GoalColumnPanel className={readGuideTone(step).cardClass}>
                <GoalPlate
                    title={next.title}
                    badge={<MissionIcon piece={next} />}
                    onPress={openRoute}
                    pressLabel={routeLabel}
                />
            </GoalColumnPanel>
        </Hud>
    );
}

/** The chain's goal card once the guide has read the land, and after the
 *  guide a shut gate's next step. */
export function ChainPlate({ step, harvest }: GuideViewProps) {
    if (!useIsLandRead()) return null;
    if (step === GuideStep.Done) return <GateMission step={step} />;
    return <GoalCard step={step} harvest={harvest} />;
}

/** The farming lesson's steps a player's own press ends: each passes
 *  with the glade's reward, at the home plot or at the stall. Growing ends
 *  on its own, and the hoe's pull is its own moment. */
const pressedLessonSteps: ReadonlySet<GuideStep> = new Set([
    GuideStep.Till,
    GuideStep.Sow,
    GuideStep.Water,
    GuideStep.Harvest,
    GuideStep.Sell,
]);

/** A workshop step the first batch taken ends: the workshop and the good
 *  its batch gives. */
interface CollectedLessonStep {
    workshop: string;
    item: FarmItem;
}

/** The workshop steps whose first batch taken passes them, each with the
 *  glade's reward at the workshop's door. */
const collectedLessonSteps: Partial<Record<GuideStep, CollectedLessonStep>> = {
    [GuideStep.Grind]: { workshop: mill.name, item: FarmItem.Flour },
    [GuideStep.Bake]: { workshop: bakery.name, item: FarmItem.Bread },
};

/** The glade's reward as a farming lesson step passes in play, never on
 *  the load that opens the farm past it. */
export function FarmLessonReward() {
    const world = useWorld();
    const step = useWorldRead(() => readGuideStep(world));
    const passed = useRef(step);
    const [reward, sounds] = useLessonReward();
    useEffect(() => {
        const from = passed.current;
        passed.current = step;
        const collected = collectedLessonSteps[from];
        if (collected) {
            //  A later goal that passed it, such as Hazel's hire, is no
            //  batch the player took.
            const character = findPlayersCharacter(world);
            if (
                guideSteps.indexOf(step) > guideSteps.indexOf(from) &&
                character &&
                countItem(character, collected.item) > 0
            )
                reward(findWorkshop(world, collected.workshop));
            return;
        }
        //  A kept hoe is a farmer's from before the lesson, and a crop
        //  that ripened unwatered passed the watering with no press.
        if (!pressedLessonSteps.has(from) || isHoeKept(world)) return;
        if (from === GuideStep.Water && step !== GuideStep.Grow) return;
        const index = guideSteps.indexOf(step);
        if (
            index <= guideSteps.indexOf(from) ||
            index > guideSteps.indexOf(GuideStep.Gather)
        )
            return;
        reward(
            from === GuideStep.Sell
                ? world.queryFirst(StallTrait)
                : findHomePlot(world),
        );
    }, [step]);
    return sounds;
}

/** The first session's guide: one marker, the goal card, a villager's
 *  line where one is needed. */
export function FirstGuide() {
    const world = useWorld();
    const step = useWorldRead(() => readLedStep(world));
    const harvest = farmCrops[useFirstCrop(step)].item;
    //  One marker at a time: a moment, where one holds it, in the
    //  chain's place. A cue takes the plate's step row alone, so the
    //  chain keeps its marker under it. One read searches for the marker
    //  and hands it to the plate, the line and the marker alike.
    const {
        marking,
        plate: plateMoment,
        speaking,
    } = useWorldRead(() => readHudMoments(world));
    const moment = marking?.moment ?? null;
    //  A good the player tracks is their own ask, so it keeps the marker
    //  and the dog; a moment keeps its plate and its line.
    //  A pressed step holds the marker through its done beat too, so no
    //  lesson's marker shows under its tick.
    const isTracking = useWorldRead(() => isAskMarking(world));
    //  A pressed Route step is the player's own ask too, so its words
    //  take the plate from a lesson's, as a tracked good's wait does.
    const isAskHolding = useWorldRead(() => isAskOnPlate(world));
    const isMomentSpeaking = speaking !== null;
    const isBoardSaid = useBoardLine(step, moment !== null || isMomentSpeaking);
    //  The welcome card names the next step, so the plate waits for it.
    const isWelcomeShown = useIsWelcomeShown();
    const isPlateShown = useIsHudPieceShown(HudPiece.GoalPlate);
    const [isGoalLow, setIsGoalLow] = useState(false);
    return (
        <>
            {marking && !isTracking ? (
                <MomentMarker marking={marking} />
            ) : (
                <ChainMarker
                    step={step}
                    harvest={harvest}
                    isMomentSpeaking={isMomentSpeaking}
                    isBoardSaid={isBoardSaid}
                />
            )}
            {isWelcomeShown || !isPlateShown ? null : plateMoment &&
              !isAskHolding ? (
                <MomentPlate moment={plateMoment} />
            ) : (
                <ChainPlate step={step} harvest={harvest} />
            )}
            <MomentLine moment={speaking} />
            <Views>
                <FarmLessonReward />
                <GoalBandWatch onChange={setIsGoalLow} />
            </Views>
            <MoveCoach />
            <GladeThought isGoalLow={isGoalLow} />
            <BagCoach />
            <FightLessonCoach />
            <VillageCheer />
            <RoadCheer from={FarmMap.Village} to={FarmMap.Harbour} />
            <RoadCheer from={FarmMap.Harbour} to={FarmMap.Mine} />
        </>
    );
}
