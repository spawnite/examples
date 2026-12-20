import type { PlaytestAction } from "@spawnite/devtools";
import { christmasAction } from "./christmasAction";
import { clearArea, FarmArea, isAreaCleared } from "../farm/areas";
import { isSwordCrafted, SwordCraftedTrait } from "../farm/benchWeapons";
import {
    AxePulledTrait,
    FelledOaksTrait,
    gladeOaksToFell,
    readFelledOaks,
} from "../farm/gladeGoals";
import { GuideMoment, MomentsTrait } from "../farm/momentState";
import { DummyTrainingTrait } from "../farm/dummyTraining";
import {
    postChain,
    postSkillFlags,
    postSkills,
    PostTrainingTrait,
    readPostTraining,
} from "../farm/postTraining";
import { gladePlaces } from "../maps/gladePlaces";
import { hoePosition } from "../farm/HoeByPlot";
import { requireActionAuthority } from "@spawnite/engine/devtools";
import {
    addCoins,
    addOrSetTrait,
    createQuery,
    emitEvent,
    findEntity,
    findTimeOfDay,
    findWalletHolder,
    readAuthorityWorld,
    readEach,
    readLocalCharacter,
    removeTrait,
    setTimeOfDay,
    setTrait,
    teleport,
    TransformTrait,
    type Authority,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import type { Position } from "@spawnite/engine";
import { addItem, countItemSpace } from "@spawnite/engine/inventory";
import {
    AppearanceTrait,
    BuildStageTrait,
    RequestBoardTrait,
    WorkshopTrait,
} from "../kits/diorama-village";
import { CharacterPreset } from "../kits/diorama-village/characters";
import { spendVein } from "../farm/mineInside";
import { clearPassedAreas, GuideStep, GuideTrait } from "../farm/guide";
import {
    FarmMap,
    FarmMapTrait,
    findNextMap,
    isDoorBetween,
    isMapOpen,
    LeftMapTrait,
    requireRoad,
} from "../farm/maps";
import {
    keepMineRoadMet,
    keepMouthOpen,
    leaveMap,
    type LeaveMapOptions,
} from "../farm/save";
import { MineDoor, MineRoom, roomDoors } from "../farm/mineRooms";
import {
    driftSpots,
    galleryWestStair,
    readRoomPoint,
    workingsSpots,
    type RoomCell,
} from "../maps/mineInsidePlaces";
import { mineMouths } from "../maps/minePlaces";
import { isFarmHand, jobRules } from "../farm/farmJob";
import {
    findJobCrate,
    JobGivenEvent,
    JobCrateTrait,
    JobTrait,
    VillagerJob,
    VillagerJobTrait,
} from "../farm/jobs";
import { villagerJobs } from "../farm/villagerJobs";
import { findHome, homeRules, HomeTrait } from "../farm/home";
import { houseRules, HouseRepairTrait, VillageHouse } from "../farm/houses";
import { FarmItem } from "../farm/items";
import { openPatch, PatchTrait, PlotMachine, PlotTrait } from "../farm/plot";
import { bedtimeHour, readDoorStand } from "../farm/sleep";
import { FarmCalendarTrait, FarmWeather } from "../farm/weather";
import {
    bakery,
    farmWorkshops,
    findWorkshop,
    mill,
    villageBakery,
} from "../farm/workshops";
import {
    findLarder,
    LarderKind,
    LarderTrait,
    readLarderRules,
} from "../farm/larder";
import { findHillSite, hillRules, isHillHouse } from "../farm/hill";
import {
    cartRules,
    CartTrait,
    fillFarmCrate,
    findNextTripHours,
    readCartHireBlock,
} from "../farm/cart";
import { readFarmHours } from "../farm/farmHours";
import { villagePlaces } from "../maps/villagePlaces";
import { harbourOrder, readHarbourOrderShort } from "../farm/harbourRoad";
import {
    bakerySidePosition,
    boardSidePosition,
    cottageSidePosition,
    counterSidePosition,
    meadowSidePosition,
    millSidePosition,
    plotSidePosition,
    spawnPosition,
} from "../scenes/Farm";
import {
    barnSidePosition,
    stonySidePosition,
    villagePlotSidePosition,
    woodlotSidePosition,
} from "../scenes/Village";
import { craftLots, harbourPlaces, readLotPoint } from "../maps/harbourPlaces";
import {
    craftStreetRules,
    findCraftStreet,
    forgeOffers,
    isCraftStreetBuilt,
} from "../farm/craftStreet";
import {
    findQuay,
    isQuayBuilt,
    QuayTrait,
    quayRules,
    readOpeningShip,
} from "../farm/quay";
import { ForgedTrait, ForgeTool } from "../farm/forged";

/** The map the player stands on, whose scene stands: throws while a
 *  jump's or a road's switch to the next map is under way, since that
 *  map's character and land have not mounted yet. */
function requireSettledMap(world: World, name: string) {
    const at = world.get(FarmMapTrait);
    if (!at) throw new Error("The farm names no map.");
    if (at.requested !== null)
        throw new Error(
            `"${name}" waits for the ${at.requested} to show: run it again once it has.`,
        );
    return at;
}

/** `action`, refusing while the page switches maps: a step that reads or
 *  writes the map's entities would find the map left's, whose land the
 *  switch has already kept, or none of the next map's. */
function refuseDuringMapSwitch(action: PlaytestAction): PlaytestAction {
    return {
        ...action,
        run: (context) => {
            const authority = requireActionAuthority(context);
            requireSettledMap(
                readAuthorityWorld(authority, action.name),
                action.name,
            );
            return action.run(context);
        },
    };
}

/** Opens every map on the roads to `map` from the map the player stands
 *  on and from the farm, as playing up to it opens them. */
function openMapsTo(authority: Authority, world: World, map: FarmMap) {
    const at = requireSettledMap(world, `To the ${map}`);
    const onTheWay = new Set(at.opened);
    for (const origin of [FarmMap.Farm, at.map])
        for (
            let next = findNextMap(origin, map);
            next !== undefined;
            next = findNextMap(next, map)
        )
            //  The farm stands open always.
            if (next !== FarmMap.Farm) onTheWay.add(next);
    setTrait(authority, world, FarmMapTrait, { opened: [...onTheWay] });
}

/** What `jumpToMap` takes: where `leaveMap` takes the player, and the
 *  step's name. */
interface JumpToMapOptions extends LeaveMapOptions {
    name: string;
}

/** Takes the player to the map `to` as a road does, the maps on the way
 *  opened and the map left kept. The mine opens by its own rule, so the
 *  harbour is kept with its road's three steps met, its craft street
 *  among them, which the walk back from the mine reaches the square
 *  through, and the road opens with its cheer as the player arrives. */
function jumpToMap(
    authority: Authority,
    world: World,
    { name, to, arrival, door: through = null }: JumpToMapOptions,
) {
    const isMineShut = to === FarmMap.Mine && !isMapOpen(world, to);
    openMapsTo(authority, world, isMineShut ? FarmMap.Harbour : to);
    //  The inside opens through the main mouth, paid open, and the
    //  character comes in at the workings' landing.
    const isInside = to === FarmMap.MineInside;
    if (isInside) keepMouthOpen(authority, world, through ?? MineDoor.Main);
    const door = through ?? readJumpDoor(world, to);
    if (!leaveMap(authority, world, { to, arrival, door }))
        throw new Error(`"${name}" found no land kept to leave.`);
    if (to === FarmMap.Mine || isInside) keepMineRoadMet(authority, world);
}

/** The door a jump to `to` arrives through, where its last hop is
 *  between the mine and its inside: the main one, the workings', the one
 *  door that opens yet. None for a road at a map's edge. */
function readJumpDoor(world: World, to: FarmMap) {
    const here = world.get(FarmMapTrait)?.map ?? FarmMap.Farm;
    const back = findNextMap(to, here) ?? here;
    return isDoorBetween(to, back) ? MineDoor.Main : null;
}

/** What `moveIntoRoom` takes: the step's name, the room, and the cell
 *  of its grid the character stands on. */
interface MoveIntoRoomOptions {
    name: string;
    room: MineRoom;
    cell: RoomCell;
}

/** Stands the local character at `cell` of `room` of the mine's inside,
 *  its mouth paid open: from another map through its own door. */
function moveIntoRoom(
    authority: Authority,
    { name, room, cell }: MoveIntoRoomOptions,
) {
    const world = readAuthorityWorld(authority, name);
    const door = roomDoors[room];
    keepMouthOpen(authority, world, door);
    const [x, y, z] = readRoomPoint(room, cell);
    const position: Position = [x, y + 0.5, z];
    if (requireSettledMap(world, name).map === FarmMap.MineInside) {
        moveTo(authority, name, position, FarmMap.MineInside);
        return;
    }
    jumpToMap(authority, world, {
        name,
        to: FarmMap.MineInside,
        arrival: { position, facing: 0 },
        door,
    });
}

/** Stands the local character at `position` on `map`. From another map
 *  it takes the player there as a road does, the maps on the way opened
 *  and the map left kept, and the character arrives at `position` as the
 *  map's scene mounts. */
function moveTo(
    authority: Authority,
    name: string,
    position: Position,
    map = FarmMap.Farm,
) {
    const world = readAuthorityWorld(authority, name);
    const here = requireSettledMap(world, name).map;
    if (here !== map) {
        const { facing } = requireRoad(
            map,
            findNextMap(map, here) ?? here,
            readJumpDoor(world, map),
        ).end;
        jumpToMap(authority, world, {
            name,
            to: map,
            arrival: { position, facing },
        });
        return;
    }
    const character = readLocalCharacter(world);
    if (!character) throw new Error("No character to move.");
    const [x, y, z] = position;
    teleport(authority, character, {
        position: { x, y, z },
        keepVelocity: false,
    });
}

/** The name of the step that takes the player to `map`. */
function formatMapJumpName(map: FarmMap) {
    return map === FarmMap.MineInside ? "To the workings" : `To the ${map}`;
}

/** A step that takes the player to `map` from any map, at the end of the
 *  last road on the way, as Stardew Valley's warp totems do. */
function createMapJumpAction(map: FarmMap): PlaytestAction {
    const name = formatMapJumpName(map);
    return {
        name,
        subgroup: "Go to",
        run: (context) => {
            const authority = requireActionAuthority(context);
            const world = readAuthorityWorld(authority, name);
            if (requireSettledMap(world, name).map === map)
                return `The character stands on the ${map} already.`;
            jumpToMap(authority, world, { name, to: map });
            return `The character travels to the ${map}.`;
        },
    };
}

/** A weather action: today's spell of `weather` from the hour now for
 *  four hours, which the farm's weather blends to, or clear for none. */
function weatherAction(weather: FarmWeather): PlaytestAction {
    const name = `${weather[0]?.toUpperCase()}${weather.slice(1)} now`;
    return {
        name,
        run: (context) => {
            const authority = requireActionAuthority(context);
            const world = readAuthorityWorld(authority, name);
            const hour = findTimeOfDay(world);
            if (hour === undefined) throw new Error("The farm has no clock.");
            setTrait(authority, world, FarmCalendarTrait, {
                spell:
                    weather === FarmWeather.Clear
                        ? null
                        : {
                              weather,
                              fromHour: hour,
                              toHour: Math.min(hour + 4, 24),
                          },
            });
            return `The farm stands in ${weather} from ${hour.toFixed(1)}.`;
        },
    };
}

/** The step that opens the glade at its sword lesson. */
const lessonName = "Start the sword lesson";

/** The step that wins the glade's lessons and opens its road. */
const lessonsWonName = "Win the glade's lessons";

/** The way back to an unfinished glade, for that step's refusals. */
const freshGlade =
    "start a fresh playtest, or choose New farm in the menu, which clears this farm";

/** Stands the glade at its sword lesson, the axe pulled, the oaks felled
 *  and the sword made, with the character at `position`: what both
 *  lesson steps start from. Refuses off the glade, or once the post's
 *  string has landed. */
function startSwordLesson(
    authority: Authority,
    world: World,
    name: string,
    position: Position,
) {
    const { map } = requireSettledMap(world, name);
    //  No road and no step leads back to the glade.
    if (map !== FarmMap.Glade)
        throw new Error(
            `"${name}" runs on the glade, and the player stands on the ${map}: ${freshGlade}.`,
        );
    if (readPostTraining(world).isComboLanded)
        throw new Error(
            `"${name}" found the lesson won already: ${freshGlade}.`,
        );
    moveTo(authority, name, position, map);
    setTrait(authority, world, AxePulledTrait, { isPulled: true });
    setTrait(authority, world, FelledOaksTrait, {
        count: Math.max(readFelledOaks(world), gladeOaksToFell),
    });
    if (!isSwordCrafted(world))
        addOrSetTrait(authority, world, SwordCraftedTrait, { crafts: 1 });
    //  The movement controls wait for a walk and the bag's lesson for a
    //  press, each dimming the glade until then. The title and the earlier
    //  thoughts end with their steps.
    const dimming = [GuideMoment.Run, GuideMoment.FirstWood];
    const { due = [], done = [] } = world.get(MomentsTrait) ?? {};
    setTrait(authority, world, MomentsTrait, {
        due: due.filter((moment) => !dimming.includes(moment)),
        done: [...new Set([...done, ...dimming])],
    });
}

/** What "Stock the bag" gives. */
const stock: Partial<Record<FarmItem, number>> = {
    [FarmItem.Wheat]: 24,
    [FarmItem.Carrot]: 24,
    [FarmItem.Corn]: 24,
    [FarmItem.Flour]: 12,
    [FarmItem.Bread]: 6,
    [FarmItem.Apple]: 8,
    [FarmItem.ApplePie]: 2,
    [FarmItem.BreadPudding]: 2,
    [FarmItem.CarrotCake]: 2,
    [FarmItem.CornMuffin]: 2,
    [FarmItem.TreeSeed]: 6,
};

const plots = createQuery(PlotTrait);
const patches = createQuery(PatchTrait);
const boards = createQuery(RequestBoardTrait);
const workshops = createQuery(WorkshopTrait);
const villageHouses = createQuery(HouseRepairTrait, BuildStageTrait);

/** The step that dresses the farmer in `kind`'s look, such as "Dress as
 *  the captain". */
const formatDressName = (kind: CharacterPreset) => `Dress as the ${kind}`;

/** The seed each dress action draws its look with: the Captain's one
 *  drawing and the Scarecrow's slate patchwork, since a seed alone picks
 *  among a preset's drawings and the appearance carries no colour. */
const dressSeeds = {
    [CharacterPreset.Captain]: 0,
    [CharacterPreset.Scarecrow]: 1,
} as const;

/** The hour "Morning" sets: full daylight, for a shot or a look. */
const morningHour = 9;

/** The units of each good "Stock the store" puts in: a tray's worth for
 *  the stallkeeper and a load for the quay hand of each. */
const storeStockEach = 6;
const jobTakers = createQuery(VillagerJobTrait);

/** What `clearingAction` takes. */
interface ClearingActionOptions {
    name: string;
    area: FarmArea;
    /** What it answers where the area was cleared before, and where it
     *  clears it now. */
    already: string;
    done: string;
}

/** Clears `area` with no fight, and every area before it. */
function clearAreasTo(authority: Authority, world: World, area: FarmArea) {
    const areas = Object.values(FarmArea);
    for (const next of areas.slice(0, areas.indexOf(area) + 1))
        clearArea(authority, world, next);
}

/** The step that clears `area` with no fight, and every area before it,
 *  which the way there leads through. */
const clearingAction = ({
    name,
    area,
    already,
    done,
}: ClearingActionOptions): PlaytestAction => ({
    name,
    run: (context) => {
        const authority = requireActionAuthority(context);
        const world = readAuthorityWorld(authority, name);
        if (isAreaCleared(world, area)) return already;
        clearAreasTo(authority, world, area);
        return done;
    },
});

//  The steps a tester wants on demand, which `spawnite play action` runs
//  by name and the devtools show as buttons.
const steps: PlaytestAction[] = [
    christmasAction,
    {
        name: "Back to start",
        run: (context) => {
            const authority = requireActionAuthority(context);
            moveTo(authority, "Back to start", spawnPosition);
            return "The character stands on the path, at the start.";
        },
    },
    {
        name: "At the plot",
        run: (context) => {
            const authority = requireActionAuthority(context);
            moveTo(authority, "At the plot", plotSidePosition);
            return "The character stands on the path beside the plot.";
        },
    },
    {
        name: "At the hoe",
        run: (context) => {
            const authority = requireActionAuthority(context);
            const [x, y, z] = hoePosition;
            moveTo(authority, "At the hoe", [x + 1, y + 0.5, z]);
            return "The character stands beside the hoe by the home plot.";
        },
    },
    {
        name: "At the meadow patch",
        run: (context) => {
            const authority = requireActionAuthority(context);
            moveTo(authority, "At the meadow patch", meadowSidePosition);
            return "The character stands on the path beside the meadow patch.";
        },
    },
    {
        name: "At the stony patch",
        run: (context) => {
            const authority = requireActionAuthority(context);
            moveTo(
                authority,
                "At the stony patch",
                stonySidePosition,
                FarmMap.Village,
            );
            return "The character stands inside the stony patch's gate.";
        },
    },
    {
        name: "At the woodlot",
        run: (context) => {
            const authority = requireActionAuthority(context);
            moveTo(
                authority,
                "At the woodlot",
                woodlotSidePosition,
                FarmMap.Village,
            );
            return "The character stands in the lane at the woodlot's gate.";
        },
    },
    {
        name: "At the village plot",
        run: (context) => {
            const authority = requireActionAuthority(context);
            moveTo(
                authority,
                "At the village plot",
                villagePlotSidePosition,
                FarmMap.Village,
            );
            return "The character stands beside the village's first plot.";
        },
    },
    {
        name: "At the stall",
        run: (context) => {
            const authority = requireActionAuthority(context);
            moveTo(authority, "At the stall", counterSidePosition);
            return "The character stands before the stall's counter.";
        },
    },
    {
        name: "At the mill",
        run: (context) => {
            const authority = requireActionAuthority(context);
            //  The meadow's enemies stand about its site until then.
            clearAreasTo(
                authority,
                readAuthorityWorld(authority, "At the mill"),
                FarmArea.Meadow,
            );
            moveTo(authority, "At the mill", millSidePosition);
            return "The character stands before the mill's door, with the farm's enemies down.";
        },
    },
    {
        name: "At the bakery",
        run: (context) => {
            const authority = requireActionAuthority(context);
            moveTo(authority, "At the bakery", bakerySidePosition);
            return "The character stands before the bakery's door.";
        },
    },
    {
        name: "At the board",
        run: (context) => {
            const authority = requireActionAuthority(context);
            moveTo(authority, "At the board", boardSidePosition);
            return "The character stands before the request board.";
        },
    },
    {
        name: "At the barn",
        run: (context) => {
            const authority = requireActionAuthority(context);
            moveTo(authority, "At the barn", barnSidePosition, FarmMap.Village);
            return "The character stands in the barn's yard before its trough.";
        },
    },
    {
        name: "At the cottage",
        run: (context) => {
            const authority = requireActionAuthority(context);
            const world = readAuthorityWorld(authority, "At the cottage");
            //  Hazel wanders 1.4 m round her door, past her prompt's reach
            //  from any one spot, so the character stands a step beside her,
            //  toward the door's side, where neither hides the other.
            const hand = world
                .query(VillagerJobTrait)
                .find(isFarmHand)
                ?.get(TransformTrait);
            if (!hand) {
                moveTo(authority, "At the cottage", cottageSidePosition);
                return "The character stands before the cottage's door.";
            }
            const { x, z } = hand.position;
            const side = x > cottageSidePosition[0] ? -0.9 : 0.9;
            moveTo(authority, "At the cottage", [
                x + side,
                cottageSidePosition[1],
                z + 0.2,
            ]);
            return "The character stands a step beside Hazel, at the cottage.";
        },
    },
    clearingAction({
        name: "Clear the lane",
        area: FarmArea.Lane,
        already: "The lane stands cleared already.",
        done: "The lane's enemies are down, so the guide asks for the yard.",
    }),
    clearingAction({
        name: "Clear the yard",
        area: FarmArea.Yard,
        already: "The yard stands cleared already.",
        done: "The lane's and the yard's enemies are down, so the guide asks for the stall.",
    }),
    clearingAction({
        name: "Clear the stall",
        area: FarmArea.Stall,
        already: "The stall stands cleared already.",
        done: "The enemies of the lane, the yard and the stall are down, so the guide asks for the meadow.",
    }),
    clearingAction({
        name: "Clear the meadow",
        area: FarmArea.Meadow,
        already: "The meadow stands cleared already.",
        done: "Every enemy on the farm is down, so the dog leads to the hoe by the home plot, and the mill's site is open.",
    }),
    {
        name: "Craft the sword",
        run: (context) => {
            const authority = requireActionAuthority(context);
            const world = readAuthorityWorld(authority, "Craft the sword");
            if (isSwordCrafted(world)) return "The sword is made already.";
            //  The bench's own craft raises the count, and each character
            //  whose hand is behind it takes the sword, wherever it stands.
            addOrSetTrait(authority, world, SwordCraftedTrait, { crafts: 1 });
            return "The sword is made, and the farmer holds it at the hip: a click or a tap swings it.";
        },
    },
    {
        name: lessonName,
        run: (context) => {
            const authority = requireActionAuthority(context);
            const world = readAuthorityWorld(authority, lessonName);
            const [x, y, z] = gladePlaces.trainingPost;
            startSwordLesson(authority, world, lessonName, [
                x - 0.7,
                y,
                z + 0.9,
            ]);
            return "The glade stands at the sword lesson, the character beside the dummy with the sword: three quick clicks win it.";
        },
    },
    {
        name: lessonsWonName,
        run: (context) => {
            const authority = requireActionAuthority(context);
            const world = readAuthorityWorld(authority, lessonsWonName);
            //  A few steps south of the road, so a walk north crosses it.
            const [x, y, z] = gladePlaces.road;
            startSwordLesson(authority, world, lessonsWonName, [
                x,
                y + 0.5,
                z + 5,
            ]);
            setTrait(authority, world, PostTrainingTrait, {
                chainCuts: postChain.length,
                isComboLanded: true,
                restSeconds: 0,
                ...Object.fromEntries(
                    postSkills.map((skill) => [postSkillFlags[skill], true]),
                ),
            });
            setTrait(authority, world, DummyTrainingTrait, {
                isDodgeLanded: true,
                restSeconds: 0,
            });
            return "The glade's lessons are won and its road to the farm stands open, the character on the path a few steps south of it.";
        },
    },
    {
        name: "Reach the move-in mark",
        run: (context) => {
            const authority = requireActionAuthority(context);
            const world = readAuthorityWorld(
                authority,
                "Reach the move-in mark",
            );
            //  The harbour has a request board of its own.
            const here = world.get(FarmMapTrait)?.map ?? FarmMap.Farm;
            if (here !== FarmMap.Farm)
                throw new Error(
                    `"Reach the move-in mark" raises the farm board's reputation, and the player stands on the ${here}: run "To the farm" first.`,
                );
            if (world.query(boards).length === 0)
                throw new Error(
                    "\"Reach the move-in mark\" raises the farm board's reputation, and the board has not mounted yet: let the farm's scene finish mounting, and run it again.",
                );
            const raised: Entity[] = [];
            readEach(world, boards, ([board], entity) => {
                if (board.reputation < jobRules.reputationMark)
                    raised.push(entity);
            });
            for (const entity of raised)
                setTrait(authority, entity, RequestBoardTrait, {
                    reputation: jobRules.reputationMark,
                });
            return `The board's reputation stands at the mark, ${jobRules.reputationMark}.`;
        },
    },
    ...([CharacterPreset.Captain, CharacterPreset.Scarecrow] as const).map(
        (kind): PlaytestAction => ({
            name: formatDressName(kind),
            run: (context) => {
                const authority = requireActionAuthority(context);
                const world = readAuthorityWorld(
                    authority,
                    formatDressName(kind),
                );
                const character = readLocalCharacter(world);
                if (!character) throw new Error("No character to dress.");
                //  The worn appearance draws over the player's own look,
                //  as an NPC's does, and over the worn outfit too.
                addOrSetTrait(authority, character, AppearanceTrait, {
                    kind,
                    seed: dressSeeds[kind],
                    hat: "",
                });
                return `The farmer wears the ${kind}'s look over the worn outfit, on foot and on the horse, until "Dress as the farmer".`;
            },
        }),
    ),
    {
        name: "Dress as the farmer",
        run: (context) => {
            const authority = requireActionAuthority(context);
            const world = readAuthorityWorld(authority, "Dress as the farmer");
            const character = readLocalCharacter(world);
            if (!character) throw new Error("No character to dress.");
            removeTrait(authority, character, AppearanceTrait);
            return "The farmer wears the worn outfit again.";
        },
    },
    {
        name: "Stock the bag",
        run: (context) => {
            const authority = requireActionAuthority(context);
            const world = readAuthorityWorld(authority, "Stock the bag");
            const character = readLocalCharacter(world);
            if (!character) throw new Error("No character to stock.");
            //  A harvest of each crop, and what the mill and the bakery
            //  make of two, so any request the board pins is covered, the
            //  apples a batch of pies takes, and a seed for each of the
            //  woodlot's spots.
            for (const [item, count] of Object.entries(stock))
                addItem(authority, character, { item, count });
            return "The bag holds a harvest of each crop, flour, bread, apples, each pastry and tree seeds.";
        },
    },
    {
        name: "Stock the mine's finds",
        run: (context) => {
            const authority = requireActionAuthority(context);
            const world = readAuthorityWorld(
                authority,
                "Stock the mine's finds",
            );
            const character = readLocalCharacter(world);
            if (!character) throw new Error("No character to stock.");
            //  What the shops' second steps take, and a few of each find:
            //  six fossils fill the miners' shelf.
            const finds: Partial<Record<FarmItem, number>> = {
                [FarmItem.CopperOre]: 8,
                [FarmItem.Coal]: 12,
                [FarmItem.IronOre]: 16,
                [FarmItem.Glowcaps]: 5,
                [FarmItem.Amethyst]: 6,
                [FarmItem.Ruby]: 2,
                [FarmItem.Fossil]: 6,
            };
            for (const [item, count] of Object.entries(finds))
                addItem(authority, character, { item, count });
            return "The bag holds the iron ore and coal of the shops' second steps, and each of the mine's finds, six fossils among them.";
        },
    },
    {
        name: "Stock the builds",
        run: (context) => {
            const authority = requireActionAuthority(context);
            const world = readAuthorityWorld(authority, "Stock the builds");
            const character = readLocalCharacter(world);
            if (!character) throw new Error("No character to stock.");
            //  The wood, stone and coins the mill, the bakery and the
            //  village's bakery cost.
            for (const { cost } of farmWorkshops) {
                for (const [item, count] of Object.entries(cost.items))
                    addItem(authority, character, { item, count });
                addCoins(
                    authority,
                    findWalletHolder(world, character),
                    cost.coins,
                );
            }
            return "The bag and the wallet hold what the mill, the bakery and the village's bakery cost.";
        },
    },
    {
        name: "Stock the forge",
        run: (context) => {
            const authority = requireActionAuthority(context);
            const world = readAuthorityWorld(authority, "Stock the forge");
            const character = readLocalCharacter(world);
            if (!character) throw new Error("No character to stock.");
            //  The ore and coins of every tool the smith forges.
            for (const { copperOre, coins } of Object.values(forgeOffers)) {
                addItem(authority, character, {
                    item: FarmItem.CopperOre,
                    count: copperOre,
                });
                addCoins(authority, findWalletHolder(world, character), coins);
            }
            return "The bag and the wallet hold the copper ore and coins of the smith's three tools.";
        },
    },
    {
        name: "Open the foundry",
        run: (context) => {
            const authority = requireActionAuthority(context);
            const world = readAuthorityWorld(authority, "Open the foundry");
            setTrait(authority, world, ForgedTrait, {
                tools: Object.values(ForgeTool),
            });
            keepMouthOpen(authority, world, MineDoor.Ledge);
            return "The smith has forged the three tools and the gallery's door stands open, so the foundry's ship may dock and the ores sell.";
        },
    },
    {
        name: "Open the main mouth",
        run: (context) => {
            const authority = requireActionAuthority(context);
            const world = readAuthorityWorld(authority, "Open the main mouth");
            keepMouthOpen(authority, world, MineDoor.Main);
            return "The main mouth's boards are down, and its door leads into the workings.";
        },
    },
    {
        name: "At the main mouth",
        run: (context) => {
            const authority = requireActionAuthority(context);
            const { position } = mineMouths[MineDoor.Main].end;
            moveTo(authority, "At the main mouth", position, FarmMap.Mine);
            return "The character stands before the main mouth.";
        },
    },
    {
        name: "At the workings' rubble",
        run: (context) => {
            const authority = requireActionAuthority(context);
            const name = "At the workings' rubble";
            const world = readAuthorityWorld(authority, name);
            if (requireSettledMap(world, name).map !== FarmMap.MineInside)
                keepMouthOpen(authority, world, MineDoor.Main);
            const [x, y, z] = readRoomPoint(
                MineRoom.Workings,
                workingsSpots.rubble.stance,
            );
            moveTo(authority, name, [x, y + 0.5, z], FarmMap.MineInside);
            return "The character stands at the rubble before the workings' alcove.";
        },
    },
    {
        name: "In the drift",
        run: (context) => {
            moveIntoRoom(requireActionAuthority(context), {
                name: "In the drift",
                room: MineRoom.Drift,
                cell: driftSpots.doorIron.stance,
            });
            return "The character stands in the flooded drift, its west door paid open, by the iron seam at its door.";
        },
    },
    {
        name: "In the gallery",
        run: (context) => {
            moveIntoRoom(requireActionAuthority(context), {
                name: "In the gallery",
                room: MineRoom.Gallery,
                cell: [6, 7],
            });
            return "The character stands on the crystal gallery's lower floor, its ledge door paid open, before the chasm.";
        },
    },
    {
        name: "At the gallery's west stair",
        run: (context) => {
            moveIntoRoom(requireActionAuthority(context), {
                name: "At the gallery's west stair",
                room: MineRoom.Gallery,
                cell: galleryWestStair.foot,
            });
            return "The character stands at the foot of the crystal gallery's west stair, its ledge door paid open.";
        },
    },
    {
        name: "Spend the gallery's vein",
        run: (context) => {
            const authority = requireActionAuthority(context);
            const world = readAuthorityWorld(
                authority,
                "Spend the gallery's vein",
            );
            if (!spendVein(authority, world))
                return "No whole vein stands in the gallery: open the gallery first, or wait for the dawn that regrows it.";
            return "The gallery's vein stands spent, as its last swing leaves it.";
        },
    },
    {
        name: "Ripen the plot",
        run: (context) => {
            const authority = requireActionAuthority(context);
            const world = readAuthorityWorld(authority, "Ripen the plot");
            const ripened: Entity[] = [];
            readEach(world, plots, ([plot], entity) => {
                if (!entity.has(PlotMachine.is.wild)) ripened.push(entity);
            });
            for (const entity of ripened) {
                const plot = entity.get(PlotTrait);
                if (!plot) continue;
                setTrait(authority, entity, PlotTrait, {
                    planted: plot.columns * plot.rows,
                    state: "ripe",
                });
            }
            return `${ripened.length} plots stand ripe.`;
        },
    },
    {
        name: "Open every locked plot",
        run: (context) => {
            const authority = requireActionAuthority(context);
            const world = readAuthorityWorld(
                authority,
                "Open every locked plot",
            );
            const closed: Entity[] = [];
            readEach(world, patches, ([patch], entity) => {
                if (!patch.open) closed.push(entity);
            });
            for (const entity of closed) openPatch(authority, world, entity);
            return `${closed.length} locked plots opened.`;
        },
    },
    {
        name: "Reach the hand-over",
        run: (context) => {
            const authority = requireActionAuthority(context);
            const world = readAuthorityWorld(authority, "Reach the hand-over");
            const here = world.get(FarmMapTrait)?.map ?? FarmMap.Farm;
            if (here !== FarmMap.Farm)
                throw new Error(
                    `"Reach the hand-over" stands the farm at its hand-over, and the player stands on the ${here}: run "To the farm" first.`,
                );
            const missing = [
                ...[mill, bakery]
                    .filter(({ name }) => !findWorkshop(world, name))
                    .map(({ name }) => `the ${name}`),
                ...(world.query(boards).length === 0 ? ["the board"] : []),
            ];
            if (missing.length > 0)
                throw new Error(
                    `"Reach the hand-over" needs the farm's mill, bakery and board, and none of ${missing.join(" or ")} has mounted yet: let the farm's scene finish mounting, or reload the page, and run it again.`,
                );
            //  The mill and the bakery stand, and the board's reputation
            //  reaches the mark, so Hazel moves in and the handshake that
            //  gives her the job opens the road.
            const unbuilt: Entity[] = [];
            readEach(world, workshops, ([workshop], entity) => {
                if (workshop.state === "unbuilt") unbuilt.push(entity);
            });
            for (const entity of unbuilt) {
                setTrait(authority, entity, WorkshopTrait, { state: "idle" });
                const build = entity.get(BuildStageTrait);
                if (build)
                    setTrait(authority, entity, BuildStageTrait, {
                        stage: build.buildStages,
                    });
            }
            const raised: Entity[] = [];
            readEach(world, boards, ([board], entity) => {
                if (board.reputation < jobRules.reputationMark)
                    raised.push(entity);
            });
            for (const entity of raised)
                setTrait(authority, entity, RequestBoardTrait, {
                    reputation: jobRules.reputationMark,
                });
            setTrait(authority, world, GuideTrait, { step: GuideStep.Hire });
            clearPassedAreas(authority, world, GuideStep.Hire);
            return "The mill and the bakery stand and Hazel moves in: shake her hand at the cottage to open the road.";
        },
    },
    createMapJumpAction(FarmMap.Farm),
    createMapJumpAction(FarmMap.Village),
    createMapJumpAction(FarmMap.Harbour),
    createMapJumpAction(FarmMap.Mine),
    createMapJumpAction(FarmMap.MineInside),
    {
        name: "At the quay's gate",
        run: (context) => {
            const authority = requireActionAuthority(context);
            moveTo(
                authority,
                "At the quay's gate",
                harbourPlaces.quayGateSide,
                FarmMap.Harbour,
            );
            return "The character stands before the quay's gate.";
        },
    },
    {
        //  The site raised outright and its first ship docked, as the last
        //  stage does; a quay already built keeps its ships' hours.
        name: "Build the quay",
        run: (context) => {
            const authority = requireActionAuthority(context);
            const world = readAuthorityWorld(authority, "Build the quay");
            const quay = findQuay(world);
            if (!quay)
                throw new Error(
                    '"Build the quay" builds the harbour\'s quay: run "To the harbour" first.',
                );
            if (isQuayBuilt(quay))
                return "The quay stands built already, and its ships keep their hours.";
            setTrait(authority, quay, BuildStageTrait, {
                stage: quayRules.buildStages,
            });
            setTrait(authority, quay, QuayTrait, readOpeningShip(world));
            return "The quay stands built, and its first ship docks for 12 hours.";
        },
    },
    {
        name: "At the quay's berth",
        run: (context) => {
            const authority = requireActionAuthority(context);
            moveTo(
                authority,
                "At the quay's berth",
                harbourPlaces.berthSide,
                FarmMap.Harbour,
            );
            return "The character stands at the pier's head by the ship.";
        },
    },
    {
        //  The bridge's fence taken down and the three houses repaired
        //  outright, as their last stages do, so each villager moves in.
        name: "Open the hill",
        run: (context) => {
            const authority = requireActionAuthority(context);
            const world = readAuthorityWorld(authority, "Open the hill");
            const site = findHillSite(world);
            if (!site)
                throw new Error(
                    '"Open the hill" opens the harbour\'s hill: run "To the harbour" first.',
                );
            setTrait(authority, site, BuildStageTrait, {
                stage: hillRules.buildStages,
            });
            let repaired = 0;
            readEach(world, villageHouses, ([house, build], entity) => {
                if (!isHillHouse(house.house)) return;
                if (build.stage < build.buildStages) repaired += 1;
                setTrait(authority, entity, BuildStageTrait, {
                    stage: build.buildStages,
                });
            });
            return `The hill stands open and ${repaired} of its houses are repaired: Posy, Corin and Isla move in. Build the quay for the store their jobs work from.`;
        },
    },
    {
        name: "Stock the store",
        run: (context) => {
            const authority = requireActionAuthority(context);
            const world = readAuthorityWorld(authority, "Stock the store");
            const store = findLarder(world, LarderKind.Store);
            if (!store)
                throw new Error(
                    '"Stock the store" fills the harbour\'s store, which stands once the quay is built: run "Build the quay" first.',
                );
            //  The store's rules now, the ores among its goods once the
            //  foundry opens.
            const rules = readLarderRules(world, LarderKind.Store);
            const goods: Partial<Record<FarmItem, number>> = {};
            let room = rules.room;
            for (const item of rules.fills) {
                const count = Math.min(storeStockEach, room);
                if (count <= 0) break;
                goods[item] = count;
                room -= count;
            }
            setTrait(authority, store, LarderTrait, { goods });
            return `The store holds ${storeStockEach} of each good the stall buys, the dearest first, as far as its room of ${rules.room} goes.`;
        },
    },
    {
        //  The street's site raised outright, as its last stage leaves it:
        //  its shops open and the smith at the forge.
        name: "Build the craft street",
        run: (context) => {
            const authority = requireActionAuthority(context);
            const world = readAuthorityWorld(
                authority,
                "Build the craft street",
            );
            const street = findCraftStreet(world);
            if (!street)
                throw new Error(
                    '"Build the craft street" builds the harbour\'s craft street: run "To the harbour" first.',
                );
            if (isCraftStreetBuilt(world))
                return "The craft street stands built already.";
            setTrait(authority, street, BuildStageTrait, {
                stage: craftStreetRules.buildStages,
            });
            return "The craft street stands built: its three shops open and the smith is at the forge.";
        },
    },
    {
        name: "At the craft street's gate",
        run: (context) => {
            const authority = requireActionAuthority(context);
            moveTo(
                authority,
                "At the craft street's gate",
                harbourPlaces.craftGateSide,
                FarmMap.Harbour,
            );
            return "The character stands on the square before the craft street's gate.";
        },
    },
    {
        name: "At the cooper's counter",
        run: (context) => {
            const authority = requireActionAuthority(context);
            const [x, y, z] = readLotPoint(craftLots.cooper, 1.8);
            moveTo(
                authority,
                "At the cooper's counter",
                [x, y + 0.5, z],
                FarmMap.Harbour,
            );
            return "The character stands on the lane at the cooper's counter.";
        },
    },
    {
        name: "At the cartwright's counter",
        run: (context) => {
            const authority = requireActionAuthority(context);
            const [x, y, z] = readLotPoint(craftLots.cartwright, 1.8);
            moveTo(
                authority,
                "At the cartwright's counter",
                [x, y + 0.5, z],
                FarmMap.Harbour,
            );
            return "The character stands on the lane at the cartwright's counter.";
        },
    },
    {
        name: "At the forge",
        run: (context) => {
            const authority = requireActionAuthority(context);
            const [x, y, z] = harbourPlaces.forgeAnvil;
            moveTo(
                authority,
                "At the forge",
                [x - 0.5, y + 0.5, z],
                FarmMap.Harbour,
            );
            return "The character stands on the lane at the forge's anvil.";
        },
    },
    {
        name: "At the village houses",
        run: (context) => {
            const authority = requireActionAuthority(context);
            const [x, y, z] = houseRules[VillageHouse.Baker].position;
            moveTo(
                authority,
                "At the village houses",
                [x + 2, y + 0.5, z + 5.3],
                FarmMap.Village,
            );
            return "The character stands on the square before the baker's door, the farmhand's house to the south-west.";
        },
    },
    {
        name: "At the inn",
        run: (context) => {
            const authority = requireActionAuthority(context);
            //  Four metres before the door, a few steps out of its reach.
            const [x, y, z] = readDoorStand(villagePlaces.innDoor, {
                facingRadians: villagePlaces.innFacingRadians,
                metres: 4,
            });
            moveTo(authority, "At the inn", [x, y, z], FarmMap.Village);
            return "The character stands a few steps in front of the inn's door, east of the barn.";
        },
    },
    {
        name: "At the house for sale",
        run: (context) => {
            const authority = requireActionAuthority(context);
            const [x, y, z] = homeRules.position;
            moveTo(
                authority,
                "At the house for sale",
                [x + 2, y + 0.5, z + homeRules.depth / 2 + 2.2],
                FarmMap.Village,
            );
            return "The character stands before the player's house, east of the square, its sign at hand.";
        },
    },
    {
        name: "Own the house",
        run: (context) => {
            const authority = requireActionAuthority(context);
            const home = findHome(
                readAuthorityWorld(authority, "Own the house"),
            );
            if (!home)
                throw new Error(
                    `"Own the house" buys and repairs the player's house, which stands on the village alone: run "To the village" first.`,
                );
            setTrait(authority, home, HomeTrait, { isBought: true });
            setTrait(authority, home, BuildStageTrait, {
                stage: homeRules.buildStages,
            });
            return "The player's house is bought and repaired: from the evening its door sleeps the night for nothing.";
        },
    },
    {
        name: "Repair the village houses",
        run: (context) => {
            const authority = requireActionAuthority(context);
            const world = readAuthorityWorld(
                authority,
                "Repair the village houses",
            );
            if (world.query(villageHouses).length === 0)
                throw new Error(
                    `"Repair the village houses" repairs the village's houses, and none stands here: run "To the village" first.`,
                );
            const boarded: Entity[] = [];
            readEach(world, villageHouses, ([, build], entity) => {
                if (build.stage < build.buildStages) boarded.push(entity);
            });
            for (const entity of boarded) {
                const build = entity.get(BuildStageTrait);
                if (build)
                    setTrait(authority, entity, BuildStageTrait, {
                        stage: build.buildStages,
                    });
            }
            return `${boarded.length} houses repaired: each villager moves in, and a handshake gives the farmhand, the woodcutter and the baker their jobs.`;
        },
    },
    {
        name: "At the village bakery",
        run: (context) => {
            const authority = requireActionAuthority(context);
            const [x, y, z] = villagePlaces.bakery;
            moveTo(
                authority,
                "At the village bakery",
                [x, y + 0.5, z + 0.6],
                FarmMap.Village,
            );
            return "The character stands before the village bakery's door, its larder and the baker's crate to the east.";
        },
    },
    {
        name: "Open the village bakery",
        run: (context) => {
            const authority = requireActionAuthority(context);
            const world = readAuthorityWorld(
                authority,
                "Open the village bakery",
            );
            const oven = findWorkshop(world, villageBakery.name);
            const larder = findLarder(world);
            if (!oven || !larder)
                throw new Error(
                    `"Open the village bakery" builds the village's bakery and stocks its larder, and neither stands here: run "To the village" first.`,
                );
            if (oven.get(WorkshopTrait)?.state === "unbuilt") {
                setTrait(authority, oven, WorkshopTrait, { state: "idle" });
                const build = oven.get(BuildStageTrait);
                if (build)
                    setTrait(authority, oven, BuildStageTrait, {
                        stage: build.buildStages,
                    });
            }
            //  A full batch of every pastry's larder goods, beside what
            //  the farmhand's crate gives of carrots and corn.
            setTrait(authority, larder, LarderTrait, {
                goods: {
                    [FarmItem.Bread]: 6,
                    [FarmItem.Flour]: 18,
                    [FarmItem.Egg]: 12,
                    [FarmItem.Milk]: 12,
                    [FarmItem.Apple]: 12,
                },
            });
            return "The village bakery stands and its larder holds a batch of each pastry's goods: repair the baker's house and shake her hand.";
        },
    },
    {
        name: "Stock the bakery's crate",
        run: (context) => {
            const authority = requireActionAuthority(context);
            const world = readAuthorityWorld(
                authority,
                "Stock the bakery's crate",
            );
            const crate = findJobCrate(world, VillagerJob.Bakery);
            if (!crate)
                throw new Error(
                    `"Stock the bakery's crate" fills the village bakery's crate, and none stands here: run "To the village" first.`,
                );
            setTrait(authority, crate, JobCrateTrait, {
                goods: {
                    [FarmItem.CornMuffin]: 4,
                    [FarmItem.CarrotCake]: 4,
                    [FarmItem.BreadPudding]: 2,
                    [FarmItem.ApplePie]: 2,
                },
            });
            return "The bakery's crate holds four corn muffins, four carrot cakes, two bread puddings and two apple pies, which Rowan's noon and Alder's evening visits buy from.";
        },
    },
    {
        name: "Hire the villagers",
        run: (context) => {
            const authority = requireActionAuthority(context);
            const world = readAuthorityWorld(authority, "Hire the villagers");
            const hired: Entity[] = [];
            let working = 0;
            readEach(world, jobTakers, ([taker], entity) => {
                const job = villagerJobs[taker.job];
                //  Only the villagers of the map whose scene stands are
                //  standing, so each map hires its own. One at work keeps
                //  the job as it stands, as no second handshake hires.
                if (entity.has(LeftMapTrait) || !job.isOpen(world)) return;
                if (entity.has(JobTrait)) working += 1;
                else hired.push(entity);
            });
            //  The handshake's event too, so what listens for a hire,
            //  such as the villager's card, hears it as play does.
            for (const entity of hired) {
                addOrSetTrait(authority, entity, JobTrait, {
                    blocked: null,
                    isClosingTried: false,
                });
                emitEvent(authority, JobGivenEvent, { entity });
            }
            return `${working + hired.length} villagers at work: a villager whose workplace stands takes the job, as a handshake gives it.`;
        },
    },
    {
        name: "Hire Tobin",
        run: (context) => {
            const authority = requireActionAuthority(context);
            const world = readAuthorityWorld(authority, "Hire Tobin");
            const block = readCartHireBlock(world);
            if (block)
                throw new Error(
                    `"Hire Tobin" gives the cart's job as his handshake does, and it cannot be given yet: "${block}" Run "Repair the village houses" on the village, and "Reach the hand-over" with Hazel's handshake on the farm, first.`,
                );
            setTrait(authority, world, CartTrait, {
                isHired: true,
                nextTripAtHours: findNextTripHours(readFarmHours(world)),
                missed: null,
            });
            return "Tobin holds the cart's job: it leaves the farm's crate at each trip's hour.";
        },
    },
    {
        name: "Fill the farm's crate",
        run: (context) => {
            const authority = requireActionAuthority(context);
            const world = readAuthorityWorld(
                authority,
                "Fill the farm's crate",
            );
            if (!fillFarmCrate(authority, world, jobRules.crateLoaves))
                throw new Error(
                    '"Fill the farm\'s crate" fills the crate the farm keeps, and the farm has kept none yet: run "To the farm" first.',
                );
            return `The farm's crate holds ${jobRules.crateLoaves} loaves for the cart.`;
        },
    },
    {
        name: "Fill the larder with bread",
        run: (context) => {
            const authority = requireActionAuthority(context);
            const world = readAuthorityWorld(
                authority,
                "Fill the larder with bread",
            );
            const larder = findLarder(world);
            if (!larder)
                throw new Error(
                    `"Fill the larder with bread" fills the village larder's bread, and no larder stands here: run "To the village" first.`,
                );
            const { goodRoom } = readLarderRules(world);
            setTrait(authority, larder, LarderTrait, {
                //  Bread alone, so the larder stays within its room.
                goods: { [FarmItem.Bread]: goodRoom },
            });
            return `The larder holds ${goodRoom} loaves, its room for bread: the next trip is missed for it.`;
        },
    },
    {
        name: "Send a trip now",
        run: (context) => {
            const authority = requireActionAuthority(context);
            const world = readAuthorityWorld(authority, "Send a trip now");
            if (!world.get(CartTrait)?.isHired)
                throw new Error(
                    `"Send a trip now" sends Tobin's cart, and he holds no job: run "Hire Tobin" first.`,
                );
            setTrait(authority, world, CartTrait, {
                nextTripAtHours: readFarmHours(world),
            });
            return `The cart leaves the farm's crate on the next step, or misses the trip with why, and unloads at the larder ${cartRules.roadHours} game hour on.`;
        },
    },
    {
        //  Elsie's job and the cart's run met as a handshake and an unload
        //  meet them, and the order's goods in the bag, so the press at
        //  Merrow that fills it is the player's.
        name: "Meet the harbour road's steps",
        run: (context) => {
            const name = "Meet the harbour road's steps";
            const authority = requireActionAuthority(context);
            const world = readAuthorityWorld(authority, name);
            //  Every refusal before the first write, so a step that cannot
            //  finish changes nothing.
            if (isMapOpen(world, FarmMap.Harbour))
                throw new Error(
                    `"${name}" readies Merrow's order, and the road to the harbour stands open already, so he offers none: go there with "To the harbour".`,
                );
            const character = readLocalCharacter(world);
            if (!character)
                throw new Error(
                    `"${name}" gives the character the order, and none stands here.`,
                );
            const lacking = readHarbourOrderShort(character);
            if (countItemSpace(character, harbourOrder.item) < lacking)
                throw new Error(
                    `"${name}" tops the bag up to the order's ${harbourOrder.count} bread puddings, and it has no room for ${lacking} more: empty the bag first.`,
                );
            const baker = findEntity(
                world,
                jobTakers,
                (villager) =>
                    villager.get(VillagerJobTrait)?.job ===
                        VillagerJob.Bakery && !villager.has(LeftMapTrait),
            );
            if (!baker || !villagerJobs[VillagerJob.Bakery].isOpen(world))
                throw new Error(
                    `"${name}" gives Elsie the village bakery's job, and she cannot take it here: run "Open the village bakery" and "Repair the village houses" on the village first.`,
                );
            addOrSetTrait(authority, baker, JobTrait, {
                blocked: null,
                isClosingTried: false,
            });
            const cart = world.get(CartTrait);
            const delivered = Math.max(cart?.delivered ?? 0, cartRules.room);
            setTrait(authority, world, CartTrait, {
                isHired: true,
                nextTripAtHours:
                    cart?.nextTripAtHours ??
                    findNextTripHours(readFarmHours(world)),
                delivered,
                seenDelivered: delivered,
            });
            if (lacking > 0)
                addItem(authority, character, {
                    item: harbourOrder.item,
                    count: lacking,
                });
            moveTo(
                authority,
                name,
                villagePlaces.harbourOrder,
                FarmMap.Village,
            );
            return `Elsie holds the bakery's job, Tobin's cart has unloaded once, and the bag holds the order's ${harbourOrder.count} bread puddings: press Merrow's order to open the road to the harbour.`;
        },
    },
    {
        name: "Morning",
        run: (context) => {
            const authority = requireActionAuthority(context);
            setTimeOfDay(authority, morningHour);
            return `The clock stands at ${morningHour}:00.`;
        },
    },
    {
        name: "Evening",
        run: (context) => {
            const authority = requireActionAuthority(context);
            setTimeOfDay(authority, bedtimeHour);
            return `The clock stands at ${bedtimeHour}:00, bedtime: the farmhouse, the inn and the player's house once whole offer a sleep.`;
        },
    },
    weatherAction(FarmWeather.Rain),
    weatherAction(FarmWeather.Snow),
    weatherAction(FarmWeather.Clear),
];

/** Each map's group in the Play tools, which the devtools draw first and
 *  open while the player stands on that map. */
export const mapGroups: Record<FarmMap, string> = {
    [FarmMap.Farm]: "Farm",
    [FarmMap.Village]: "Village",
    [FarmMap.Harbour]: "Harbour",
    [FarmMap.Mine]: "Mine",
    [FarmMap.MineInside]: "Mine inside",
    [FarmMap.Glade]: "Glade",
};

/** The steps under each group and subgroup of the Play tools, by name and
 *  in the order the panel draws them: each map's places, then its set-up,
 *  then the steps that run on any map. The map jumps are in no group, under
 *  their own subgroup, so they head the panel on every map. */
const stepGroups = [
    {
        group: mapGroups[FarmMap.Farm],
        subgroup: "Places",
        names: [
            "Back to start",
            "At the plot",
            "At the hoe",
            "At the meadow patch",
            "At the stall",
            "At the mill",
            "At the bakery",
            "At the board",
            "At the cottage",
        ],
    },
    {
        group: mapGroups[FarmMap.Farm],
        subgroup: "Set-up",
        names: [
            "Clear the lane",
            "Clear the yard",
            "Clear the stall",
            "Clear the meadow",
            "Reach the move-in mark",
            "Reach the hand-over",
        ],
    },
    {
        group: mapGroups[FarmMap.Village],
        subgroup: "Places",
        names: [
            "At the stony patch",
            "At the woodlot",
            "At the village plot",
            "At the barn",
            "At the village houses",
            "At the inn",
            "At the house for sale",
            "At the village bakery",
        ],
    },
    {
        group: mapGroups[FarmMap.Village],
        subgroup: "Set-up",
        names: [
            "Own the house",
            "Repair the village houses",
            "Open the village bakery",
            "Stock the bakery's crate",
            "Fill the larder with bread",
            "Meet the harbour road's steps",
        ],
    },
    {
        group: mapGroups[FarmMap.Harbour],
        subgroup: "Places",
        names: [
            "At the quay's gate",
            "At the quay's berth",
            "At the craft street's gate",
            "At the cooper's counter",
            "At the cartwright's counter",
            "At the forge",
        ],
    },
    {
        group: mapGroups[FarmMap.Harbour],
        subgroup: "Set-up",
        names: [
            "Build the quay",
            "Open the hill",
            "Stock the store",
            "Build the craft street",
        ],
    },
    {
        group: mapGroups[FarmMap.Mine],
        subgroup: "Places",
        names: ["At the main mouth"],
    },
    {
        group: mapGroups[FarmMap.Mine],
        subgroup: "Set-up",
        names: ["Open the main mouth"],
    },
    {
        group: mapGroups[FarmMap.MineInside],
        subgroup: "Places",
        names: [
            "At the workings' rubble",
            "In the drift",
            "In the gallery",
            "At the gallery's west stair",
        ],
    },
    {
        group: mapGroups[FarmMap.MineInside],
        subgroup: "Set-up",
        names: ["Spend the gallery's vein"],
    },
    {
        group: mapGroups[FarmMap.Glade],
        subgroup: "Set-up",
        names: [lessonName, lessonsWonName],
    },
    {
        group: "Anywhere",
        subgroup: "Look",
        names: [
            formatDressName(CharacterPreset.Captain),
            formatDressName(CharacterPreset.Scarecrow),
            "Dress as the farmer",
        ],
    },
    {
        group: "Anywhere",
        subgroup: "Bag",
        names: [
            "Stock the bag",
            "Stock the mine's finds",
            "Stock the builds",
            "Stock the forge",
        ],
    },
    {
        //  Each works on the map in play, or on the farm's kept land from
        //  any map.
        group: "Anywhere",
        subgroup: "Set-up",
        names: [
            "Craft the sword",
            "Ripen the plot",
            "Open every locked plot",
            "Hire the villagers",
            "Hire Tobin",
            "Fill the farm's crate",
            "Send a trip now",
            "Open the foundry",
        ],
    },
    {
        group: "Anywhere",
        subgroup: "Time and weather",
        names: [
            "Morning",
            "Evening",
            "Rain now",
            "Snow now",
            "Clear now",
            christmasAction.name,
        ],
    },
];

/** Each step's group and subgroup, by its name. */
const groupsByName = new Map(
    stepGroups.flatMap(({ group, subgroup, names }) =>
        names.map((name) => [name, { group, subgroup }] as const),
    ),
);

/** Each step's place in `stepGroups`, so the Play tools and the cli list
 *  the steps in the table's order; the map jumps, in no group, come first. */
const orderByName = new Map(
    stepGroups
        .flatMap(({ names }) => names)
        .map((name, index) => [name, index]),
);

export const playtestActions = [...steps]
    .sort(
        (first, second) =>
            (orderByName.get(first.name) ?? -1) -
            (orderByName.get(second.name) ?? -1),
    )
    .map((step) =>
        refuseDuringMapSwitch({ ...step, ...groupsByName.get(step.name) }),
    );

/** The steps while the player stands on each map: every step, the jump to
 *  that map hidden from the Play tools, as it would go nowhere. */
export const playtestActionsByMap: Record<FarmMap, PlaytestAction[]> = {
    [FarmMap.Farm]: hideJumpTo(FarmMap.Farm),
    [FarmMap.Village]: hideJumpTo(FarmMap.Village),
    [FarmMap.Harbour]: hideJumpTo(FarmMap.Harbour),
    [FarmMap.Mine]: hideJumpTo(FarmMap.Mine),
    [FarmMap.MineInside]: hideJumpTo(FarmMap.MineInside),
    [FarmMap.Glade]: hideJumpTo(FarmMap.Glade),
};

function hideJumpTo(map: FarmMap) {
    return playtestActions.map((action) =>
        action.name === formatMapJumpName(map)
            ? { ...action, hidden: true }
            : action,
    );
}
