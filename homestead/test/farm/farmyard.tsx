import { act } from "react";
import { expect, onTestFinished, vi, type Mock } from "vitest";
import {
    addCoins,
    createGameWorld,
    DayClockTrait,
    createSaveSession,
    findCharacter,
    findNavMeshPoint,
    findTimeOfDay,
    hasTrait,
    InactiveTrait,
    quaternionToYaw,
    readGameSeconds,
    readTickRate,
    requireAuthority,
    setTimeOfDay,
    stepSeconds,
    stepUntil,
    teleport,
    TransformTrait,
    WalletTrait,
    writeCommand,
    type Entity,
    type HeadlessGame,
    type PlayerEntity,
    type SaveSession,
    type World,
} from "@spawnite/engine/core";
import { addItem } from "@spawnite/engine/inventory";
import type { SaveEntry } from "@spawnite/schema";
import {
    addPlayer,
    test,
    type Scene,
    pressInteract,
    setUnixSeconds,
} from "@spawnite/engine/testing";
import {
    NavMeshReachability,
    readNavMeshReachability,
    type Position,
} from "@spawnite/engine";
import {
    BuildStageTrait,
    DebrisTrait,
    FieldAct,
    GatherableKind,
    GatherableTrait,
    isGrowingCropStage,
    measureFieldAct,
    readVillagerDay,
    RequestBoardTrait,
    swingBeats,
    usePickups,
    VillagerTrait,
    WorkshopMachine,
    type WorkshopRecipe,
    WorkshopTrait,
} from "../../src/kits/diorama-village";
import { farmRequests, requestWaitSeconds } from "../../src/farm/requests";
import { HoeState, HoeTrait } from "../../src/farm/hoe";
import { cropChoices, FarmCrop, farmCrops } from "../../src/farm/crops";
import { farmDaySeconds } from "../../src/farm/closedTime";
import { jobHours } from "../../src/farm/days";
import { FarmItem } from "../../src/farm/items";
import {
    countCrateGoods,
    JobCrateTrait,
    JobHeldTrait,
    VillagerJob,
    VillagerJobTrait,
} from "../../src/farm/jobs";
import {
    houseRules,
    HouseRepairTrait,
    type VillageHouse,
} from "../../src/farm/houses";
import { SavedLandTrait } from "../../src/farm/save";
import {
    isActing,
    openPatch,
    PatchSignTrait,
    PatchTrait,
    plotCropStages,
    PlotPartTrait,
    PlotCropChoiceTrait,
    PlotMachine,
    PlotTrait,
    StallTrait,
} from "../../src/farm/plot";
import { game } from "../../src/game";
import { plotColumns, plotRows } from "../../src/farm/plot";
import { GuideStep, GuideTrait } from "../../src/farm/guide";
import { mill } from "../../src/farm/workshops";
import { readDoorStand, SleepDoorTrait } from "../../src/farm/sleep";
import { meadowPosition, plotPosition } from "../../src/maps/farmPlaces";
import { Farm, plotSidePosition } from "../../src/scenes/Farm";
import { Village, villagePlotPosition } from "../../src/scenes/Village";
import { Harbour } from "../../src/scenes/Harbour";
import { Mine } from "../../src/scenes/Mine";
import { Glade } from "../../src/scenes/Glade";
import { MineInside } from "../../src/scenes/MineInside";
import { FarmMap, FarmMapTrait, requireRoad, roads } from "../../src/farm/maps";
import { skillMaps } from "../../src/farm/skillLesson";
import { clearArea, FarmArea } from "../../src/farm/areas";
import { newFarm } from "../../src/farm/newFarm";
import { runInAct } from "../runInAct";
import { setTrait } from "../writes";

//  The farm mounted headless with its player's character, and the steps a
//  player takes on it, which the farm's test files share.

export const readPosition = (entity: Entity) =>
    entity.get(TransformTrait)?.position ??
    expect.unreachable("the entity has no transform");

export const it = test.extend("plugins", () => game.plugins);

export { meadowPosition };

/** The entity of `trait` whose middle stands at `position`. */
export function findAt(
    farm: HeadlessGame,
    trait: typeof PlotTrait | typeof PatchTrait,
    [x, , z]: Position,
) {
    return [...farm.world.query(trait)].find((entity) => {
        const at = readPosition(entity);
        return at.x === x && at.z === z;
    });
}

/** Each map's first plot, which a yard's `plot` names. */
const firstPlots = new Map<() => React.ReactNode, Position>([
    [Farm, plotPosition],
    [Village, villagePlotPosition],
]);

export type OpenFarmOptions = {
    /** A world to mount on, such as one a save loaded into first. */
    world?: Parameters<Scene>[1];
    /** Runs on the player after the harness join, its ready hooks
     *  included, and before the first step. */
    afterPlayerJoin?: (player: PlayerEntity) => void;
    /** The first of the farm's areas its enemies hold, those before it
     *  cleared before the first step: the lane, as a new player meets the
     *  farm, or none, the default, for a case past its fights. */
    heldFrom?: FarmArea;
};

/** The farm, or another map's scene, with its player's character and
 *  its first plot. */
export async function openFarm(
    scene: Scene,
    Scene: () => React.ReactNode = Farm,
    { world, afterPlayerJoin, heldFrom }: OpenFarmOptions = {},
) {
    const farm = await scene(Scene, world, nameMap(Scene));
    //  The player joins as a page's does, and plays the character
    //  characters() spawns for them, whose coins go in the player's wallet.
    const authority = requireAuthority(farm.world);
    const player = runInAct(() => {
        const joined = addPlayer(farm.world, { name: "Ada" });
        afterPlayerJoin?.(joined);
        return joined;
    });
    runInAct(() => {
        for (const area of Object.values(FarmArea)) {
            if (area === heldFrom) break;
            clearArea(authority, farm.world, area);
        }
        //  A case past its fights is a farm past the farming lesson too: the
        //  hoe kept, as an older save keeps it, and the home plot dug.
        if (heldFrom) return;
        if (farm.world.get(HoeTrait)?.state === HoeState.Standing)
            setTrait(authority, farm.world, HoeTrait, {
                state: HoeState.Kept,
            });
        for (const plot of farm.world.query(PlotTrait)) {
            const { value, context } = PlotMachine.read(plot);
            if (context.name === "home" && value === "fallow")
                setTrait(authority, plot, PlotTrait, { state: "tilled" });
        }
    });
    stepSeconds(farm, 0.1);
    const character = findCharacter(farm.world, player);
    //  A scene that wraps a map's, as a test's with extra characters
    //  does, finds the map's first plot by trying each.
    const plot =
        findAt(farm, PlotTrait, firstPlots.get(Scene) ?? plotPosition) ??
        [...firstPlots.values()]
            .map((position) => findAt(farm, PlotTrait, position))
            .find((found) => found);
    if (!character || !plot) throw new Error("no farm");
    return { farm, character, player, plot };
}

export type Farmyard = Awaited<ReturnType<typeof openFarm>>;

/** Puts the farm's hoe in the player's hands, as its pull does. */
export function giveHoe({ farm }: Pick<Farmyard, "farm">) {
    setTrait(requireAuthority(farm.world), farm.world, HoeTrait, {
        state: HoeState.Taken,
    });
    stepSeconds(farm, 0.1);
}

/** The village with its player's character and its first plot. */
export const openVillage = (scene: Scene, world?: Parameters<Scene>[1]) =>
    openFarm(scene, Village, { world });

/** Stands the character at `position`, settled, its last field act
 *  played out, as a player's walk to the next spot takes longer. */
export async function standAt(
    { farm, character }: Pick<Farmyard, "farm" | "character">,
    [x, y, z]: Position,
) {
    teleport(requireAuthority(farm.world), character, {
        position: { x, y, z },
        keepVelocity: false,
    });
    stepSeconds(farm, 0.3);
    stepUntil(farm, () => !isActing(farm.world, character), { maxSeconds: 5 });
    //  The scene draws its prompts again from what the step changed.
    await act(async () => undefined);
}

/** The entity of `trait` nearest the character. */
export function findNearest(
    { farm, character }: Farmyard,
    trait: typeof PlotPartTrait | typeof StallTrait,
) {
    const at = readPosition(character);
    const distance = (entity: Entity) => readPosition(entity).distanceTo(at);
    return [...farm.world.query(trait)].sort(
        (a, b) => distance(a) - distance(b),
    )[0];
}

/** One press of `target`, as the room takes it from the player's page. */
export function press(
    yard: Pick<Farmyard, "farm" | "character">,
    target: Entity,
) {
    pressInteract(yard.farm.world, yard.character, target);
    stepSeconds(yard.farm, 0.05);
}

export const readPlot = ({ plot }: Farmyard) =>
    plot.get(PlotTrait) ?? expect.unreachable("the plot has no plot trait");

/** The sheaves a plot's harvest gives: one a cell. */
export const harvestCount = plotColumns * plotRows;

/** The sheaves the first harvest's sale sells: the harvest less the mill's
 *  first grind, which the stall leaves in the bag until the mill stands. */
export const firstSaleCount = harvestCount - mill.input.count;

/** The seconds a sown plot takes to ripen. */
export const ripeSeconds = Object.values(
    farmCrops[FarmCrop.Wheat].growSeconds,
).reduce((sum, seconds) => sum + seconds, 0);

/** Sets `plot`'s sign to sow `crop`, as a choice at its stake does. */
export function chooseCrop(
    { farm }: Pick<Farmyard, "farm">,
    plot: Entity,
    crop: FarmCrop,
) {
    setTrait(requireAuthority(farm.world), plot, PlotCropChoiceTrait, {
        choice: cropChoices[crop],
    });
}

/** Sows the yard's plot, the home plot on the farm, from its east side. */
export async function sow(yard: Farmyard) {
    await pressFromPath(yard, yard.plot);
}

/** Checks a wait's `start` fell within the last half second: set, not
 *  in the future, not stale, as a stage's entry sets it. */
export function expectWaitBegun({ farm }: Farmyard, start: number | null) {
    expect(start).toBeTypeOf("number");
    //  The clock's own seconds: `readSecondsSince` reads a start ahead
    //  of the clock as no wait at all.
    const waited = readGameSeconds(farm.world) - (start ?? Infinity);
    expect(waited).toBeGreaterThanOrEqual(0);
    expect(waited).toBeLessThan(0.5);
}

/** Grows a sown `plot` to ripe through each stage left, its wait written
 *  to a second short of the stage's seconds and the last second stepped:
 *  plot.test's "grows" test checks each wait from its stage's entry. */
export function growRipe(yard: Farmyard, plot: Entity) {
    stepCropStages(yard, plot);
    expect(plot.get(PlotTrait)?.state).toBe("ripe");
}

/** Steps a sown `plot` across each growing stage left, its wait written
 *  to a second short of the stage's seconds and the last second stepped,
 *  until it stands in a stage that does not grow. */
export function stepCropStages({ farm }: Pick<Farmyard, "farm">, plot: Entity) {
    //  Three stages at most, so a stage that never ends fails its caller.
    for (let stage = 0; stage < 3; stage++) {
        const record =
            plot.get(PlotTrait) ?? expect.unreachable("no plot trait");
        const cropStage = plotCropStages[record.state];
        if (!isGrowingCropStage(cropStage)) return;
        setTrait(requireAuthority(farm.world), plot, PlotTrait, {
            waitStartAtSeconds:
                readGameSeconds(farm.world) -
                farmCrops[record.crop].growSeconds[cropStage] +
                1,
        });
        stepSeconds(farm, 1.1);
    }
}

/** Sows the yard's plot and writes it ripe: plot.test steps the
 *  growth. */
export async function ripen(yard: Farmyard) {
    await sow(yard);
    setTrait(requireAuthority(yard.farm.world), yard.plot, PlotTrait, {
        state: "ripe",
        waitStartAtSeconds: null,
    });
    await standAt(yard, readPlotSide(yard.plot));
}

/** Writes a planted tree grown: woodlot.test steps the growth. */
export function growWhole({ farm }: Farmyard, spot: Entity) {
    setTrait(requireAuthority(farm.world), spot, GatherableTrait, {
        state: "whole",
        waitStartAtSeconds: null,
    });
    stepSeconds(farm, 0.1);
}

/** The locked plot whose middle stands at `position`. */
export function findPatchAt({ farm }: Farmyard, position: Position) {
    const patch = findAt(farm, PatchTrait, position);
    if (!patch) throw new Error(`no patch at ${position.join()}`);
    return patch;
}

/** The meadow patch and its plot. */
export function findMeadow(yard: Farmyard) {
    const plot = findAt(yard.farm, PlotTrait, meadowPosition);
    if (!plot) throw new Error("no meadow plot");
    return { patch: findPatchAt(yard, meadowPosition), plot };
}

/** The loose rocks and stumps lying on the map. */
export const findLoosePieces = ({ farm }: Farmyard) => [
    ...farm.world.query(DebrisTrait),
];

/** Stands on `piece`, so it is the nearest, and presses it. */
export async function clear(yard: Farmyard, piece: Entity) {
    const { x, y, z } = readPosition(piece);
    await standAt(yard, [x, y + 0.5, z]);
    press(yard, piece);
}

/** The sign of the locked plot at `position`. */
export function findPatchSign({ farm }: Farmyard, position: Position) {
    const patch = findAt(farm, PatchTrait, position);
    const sign = [...farm.world.query(PatchSignTrait)].find(
        (entity) => entity.get(PatchSignTrait)?.patch === patch,
    );
    if (!sign) throw new Error(`no sign for the patch at ${position.join()}`);
    return sign;
}

/** Buys the locked plot at `position` as a player does: its price in the
 *  wallet, a press at its sign. Returns the patch. */
export async function openPatchAt(yard: Farmyard, position: Position) {
    const patch = findPatchAt(yard, position);
    give(yard, {}, patch.get(PatchTrait)?.price ?? 0);
    const sign = findPatchSign(yard, position);
    const { x, y, z } = readPosition(sign);
    await standAt(yard, [x + 0.6, y + 0.5, z]);
    press(yard, sign);
    stepSeconds(yard.farm, 0.1);
    await act(async () => undefined);
    return patch;
}

/** Writes the locked plot at `position` open, as the playtest's "Clear
 *  every patch" does: plot.test buys one at its sign. */
export async function writePatchOpen(yard: Farmyard, position: Position) {
    const { world } = yard.farm;
    runInAct(() =>
        openPatch(requireAuthority(world), world, findPatchAt(yard, position)),
    );
    stepSeconds(yard.farm, 0.1);
    await act(async () => undefined);
}

/** Opens the meadow patch, tills its plot from the path, and returns the
 *  plot. */
export async function openMeadow(yard: Farmyard) {
    await writePatchOpen(yard, meadowPosition);
    const { plot } = findMeadow(yard);
    await pressFromPath(yard, plot);
    return plot;
}

/** Metres from a plot's middle east to where a player stands beside it,
 *  as the home plot's path stands. */
const plotSideOffset = plotSidePosition[0] - plotPosition[0];

/** Where a player stands beside `plot`'s east edge. */
export function readPlotSide(plot: Entity): Position {
    const { x, z } = readPosition(plot);
    return [x + plotSideOffset, plotSidePosition[1], z];
}

/** Stands on the path beside `plot`'s east edge and presses it. */
export async function pressFromPath(yard: Farmyard, plot: Entity) {
    await standAt(yard, readPlotSide(plot));
    press(yard, findNearest(yard, PlotPartTrait));
}

export const readCoins = ({ player }: Pick<Farmyard, "player">) =>
    player.get(WalletTrait)?.coins ?? 0;

/** Puts `items` in the character's bag and `coins` in the player's
 *  wallet, as the farm would have earned them. */
export function give(
    {
        farm,
        character,
        player,
    }: Pick<Farmyard, "farm" | "character" | "player">,
    items: Partial<Record<FarmItem, number>>,
    coins = 0,
) {
    const authority = requireAuthority(farm.world);
    runInAct(() => {
        for (const [item, count] of Object.entries(items))
            if (count) addItem(authority, character, { item, count });
        if (coins) addCoins(authority, player, coins);
    });
}

/** The land in `record`, wherever the save files it. */
export function findSavedLand(record: unknown): Record<string, unknown> | null {
    if (typeof record !== "object" || record === null) return null;
    if ("maps" in record) return record;
    for (const value of Object.values(record)) {
        const land = findSavedLand(value);
        if (land) return land;
    }
    return null;
}

/** A world with `record` loaded into it, as a page loads its save before
 *  its scene mounts, and the session that loaded it. */
export function loadFarmWorld(record: unknown) {
    //  The page plays the farm alone; the town alone runs in a room.
    const world = createGameWorld(game, { alone: true });
    const session = createSaveSession(world, {
        game,
        account: () => ({ id: "ada" }),
    });
    //  A page loads at its device's clock, and a test's world starts at one
    //  fixed date, so the load stands as long after its save as the test
    //  closed it for.
    const savedAtSeconds = findSavedLand(record)?.savedAtSeconds;
    if (typeof savedAtSeconds === "number")
        setUnixSeconds(world, savedAtSeconds + readClosedFor(record));
    expect(session.load(record)).toMatchObject({ ok: true });
    return { world, session };
}

/** The player joined to a mounted scene's `world`, `session`'s save of
 *  theirs attached. */
export function joinWithSave(
    world: ReturnType<typeof createGameWorld>,
    session: SaveSession,
) {
    return runInAct(() => {
        const player = addPlayer(world, { name: "Ada" });
        session.attachPlayer(player, requireAuthority(world));
        return player;
    });
}

/** The map a page opens a load on: the scene the game's `resumeScene`
 *  names from the restored world and player, or the start where it names
 *  none. */
export function readResumedMap(world: World, player: PlayerEntity) {
    const name = game.resumeScene?.({ world, player }) ?? game.start;
    const map = Object.values(FarmMap).find((each) => each === name);
    if (!map) throw new Error(`resumeScene names "${name}", which is no map`);
    return map;
}

/** A load of `record` as a page opens it: the save loaded, the player
 *  joined and restored, and only then the scene of the map the game's
 *  `resumeScene` names mounted, the character's saved place restoring as
 *  it spawns. */
export async function openResumedFarm(scene: Scene, record: unknown) {
    const { world, session } = loadFarmWorld(record);
    const player = addPlayer(world, { name: "Ada" });
    session.attachPlayer(player, requireAuthority(world));
    const map = readResumedMap(world, player);
    const farm = await scene(mapScenes[map], world, { name: map });
    stepSeconds(farm, 0.5);
    await act(async () => undefined);
    const character = findCharacter(world, player);
    if (!character) throw new Error(`no character on the ${map}`);
    return { farm, map, character, player, session };
}

/** The farm, or another map's scene, on a world `record` loaded into
 *  before the scene mounted, as a page loads its save, its player's save
 *  attached after the harness join and before the first step. */
export async function openSavedFarm(
    scene: Scene,
    record: unknown,
    Scene: () => React.ReactNode = Farm,
    { heldFrom }: Pick<OpenFarmOptions, "heldFrom"> = {},
) {
    const { world, session } = loadFarmWorld(record);
    const yard = await openFarm(scene, Scene, {
        world,
        heldFrom,
        afterPlayerJoin: (player) =>
            session.attachPlayer(player, requireAuthority(world)),
    });
    await act(async () => undefined);
    return { ...yard, session };
}

/** The harbour's scene on a world `record` loaded into first, as a page
 *  opened on the harbour's address loads its save, its player joined and
 *  its save attached. The harbour has no plot to find. */
export async function openSavedHarbour(scene: Scene, record: unknown) {
    const { world, session } = loadFarmWorld(record);
    const farm = await scene(Harbour, world, { name: FarmMap.Harbour });
    const player = joinWithSave(world, session);
    stepSeconds(farm, 0.1);
    await act(async () => undefined);
    const character = findCharacter(world, player);
    if (!character) throw new Error("no character on the harbour");
    return { farm, character, player, session };
}

/** The record the session holds now, as a write stores it. */
export function readRecord(session: SaveSession): unknown {
    const read = session.read();
    if (!read?.ok)
        throw new Error(`The save did not read: ${JSON.stringify(read)}`);
    return JSON.parse(JSON.stringify(read.record));
}

/** The farm's request board. */
export function findBoard({ farm }: Farmyard): Entity {
    const [board] = farm.world.query(RequestBoardTrait);
    if (!board) throw new Error("no request board on the farm");
    return board;
}

/** The request board's trait. */
export const readBoard = (yard: Farmyard) =>
    findBoard(yard).get(RequestBoardTrait) ??
    expect.unreachable("the board has no board trait");

/** Runs every emptied slot's wait on to `leftSeconds` short of its end,
 *  its end where none is given, and steps the board's draw. */
export function passBoardWait(yard: Farmyard, leftSeconds = 0) {
    const { world } = yard.farm;
    const slots = readBoard(yard).slots.map((slot) =>
        slot.waitStartAtSeconds === null
            ? slot
            : {
                  ...slot,
                  waitStartAtSeconds:
                      readGameSeconds(world) - requestWaitSeconds + leftSeconds,
              },
    );
    setTrait(requireAuthority(world), findBoard(yard), RequestBoardTrait, {
        slots,
    });
    stepSeconds(yard.farm, 0.1);
}

/** The request pinned in `slot`, from the farm's list. */
export function readRequest(yard: Farmyard, slot: number) {
    const name = readBoard(yard).slots[slot]?.request;
    const request = farmRequests.find((row) => row.name === name);
    if (!request) throw new Error(`slot ${slot} holds no request`);
    return request;
}

/** The workshop that works `recipe`'s name. */
export function findWorkshop(
    { farm }: Pick<Farmyard, "farm">,
    name: string,
): Entity {
    const found = [...farm.world.query(WorkshopTrait)].find(
        (entity) => entity.get(WorkshopTrait)?.recipe === name,
    );
    if (!found) throw new Error(`no ${name} on the farm`);
    return found;
}

/** Stands the workshop named `name` built and idle, as its last stage
 *  leaves it. */
export function standWorkshopBuilt(yard: Pick<Farmyard, "farm">, name: string) {
    const authority = requireAuthority(yard.farm.world);
    const workshop = findWorkshop(yard, name);
    runInAct(() => {
        WorkshopMachine.send(authority, workshop, "build");
        setTrait(authority, workshop, BuildStageTrait, {
            stage: workshop.get(BuildStageTrait)?.buildStages ?? 1,
        });
    });
}

/** The farm's first gatherable of `kind`, west first, by its place, so a
 *  reloaded farm finds the same one. */
export function requireGatherable(
    { farm }: Pick<Farmyard, "farm">,
    kind: GatherableKind,
): Entity {
    const found = [...farm.world.query(GatherableTrait)]
        .filter((entity) => entity.get(GatherableTrait)?.kind === kind)
        .sort((a, b) => readPosition(a).x - readPosition(b).x)[0];
    if (!found) throw new Error(`no ${kind} on the farm`);
    return found;
}

/** Where the farmer stands to swing at `gatherable` with no walk first:
 *  a tree's west side, since a press from before or behind a trunk walks
 *  the farmer to its side, and anything else's south, the side a player
 *  walks up from. */
export function readSwingStand(gatherable: Entity): Position {
    const { x, y, z } = readPosition(gatherable);
    return gatherable.get(GatherableTrait)?.kind === GatherableKind.Tree
        ? [x - 1.2, y + 0.5, z]
        : [x, y + 0.5, z + 1.5];
}

/** Seconds from one swing's press to past its end. */
export const swingSeconds = swingBeats.swingSeconds + 0.05;

/** Gives the player exactly `recipe`'s cost, and presses its site once
 *  for each of its stages, each past the last swing, and lets the last
 *  stage's swing play out, so the next press is taken. */
export async function build(
    yard: Farmyard,
    recipe: WorkshopRecipe,
    side: Position,
) {
    give(yard, recipe.cost.items, recipe.cost.coins);
    await standAt(yard, side);
    for (let stage = 0; stage < (recipe.buildStages ?? 1); stage += 1) {
        stepSeconds(yard.farm, swingSeconds);
        press(yard, findWorkshop(yard, recipe.name));
    }
    stepSeconds(yard.farm, swingSeconds);
}

/** Stands the guide past the first sale, as the farm's first loop leaves
 *  it, so the board shows its cards and its prompt. */
export async function passFirstSale({ farm }: Farmyard) {
    setTrait(requireAuthority(farm.world), farm.world, GuideTrait, {
        step: GuideStep.Gather,
    });
    stepSeconds(farm, 0.05);
    await act(async () => undefined);
}

/** The land's owner in a record: its version and its state. */
export function findLandOwner(record: unknown): SaveEntry | null {
    if (typeof record !== "object" || record === null) return null;
    if (
        "state" in record &&
        "version" in record &&
        findSavedLand(record.state) === record.state
    )
        return record as SaveEntry;
    for (const value of Object.values(record)) {
        const owner = findLandOwner(value);
        if (owner) return owner;
    }
    return null;
}

/** The map's door to sleep at: the farmhouse's on the farm, the inn's
 *  on the village. */
export function findDoor({ farm }: Pick<Farmyard, "farm">): Entity {
    const [door] = farm.world.query(SleepDoorTrait);
    if (!door) throw new Error("no door to sleep at on this map");
    return door;
}

/** Where the farmer stands to sleep at the map's door, and wakes. */
export const readDoorStandOf = (yard: Pick<Farmyard, "farm">) => {
    const { x, y, z } = readPosition(findDoor(yard));
    return readDoorStand([x, y, z]);
};

/** Puts the farm's day at `hour` and stands the farmer at the map's door. */
export async function standAtDoorAt(
    yard: Pick<Farmyard, "farm" | "character">,
    hour: number,
) {
    setTimeOfDay(requireAuthority(yard.farm.world), hour);
    await standAt(yard, readDoorStandOf(yard));
}

/** Each `animate` the page's elements were asked for, which jsdom lacks,
 *  and the pickups cleared once the test ends. */
export function watchAnimations(): Mock {
    const animate = vi.fn();
    Object.defineProperty(Element.prototype, "animate", {
        value: animate,
        configurable: true,
    });
    onTestFinished(() => {
        Reflect.deleteProperty(Element.prototype, "animate");
        usePickups.setState({ flights: [], run: null });
    });
    return animate;
}

/** Where the character stands on the road from `from` to `to`. */
export const onRoad = (from: FarmMap, to: FarmMap): Position => {
    const [x, y, z] = requireRoad(from, to).position;
    return [x, y + 0.5, z];
};
export const farmRoadPosition = onRoad(FarmMap.Farm, FarmMap.Village);
export const villageRoadPosition = onRoad(FarmMap.Village, FarmMap.Farm);

/** Each map's scene. */
export const mapScenes = {
    [FarmMap.Farm]: Farm,
    [FarmMap.Village]: Village,
    [FarmMap.Harbour]: Harbour,
    [FarmMap.Mine]: Mine,
    [FarmMap.MineInside]: MineInside,
    [FarmMap.Glade]: Glade,
};

/** The mount's options that name `Scene` by its map, as the page's
 *  `<Scene name>` does, so a place saved on another map is dropped. */
const nameMap = (Scene: () => React.ReactNode) => {
    const found = Object.values(FarmMap).find(
        (map) => mapScenes[map] === Scene,
    );
    return found && { name: found };
};

/** Opens `map` as a road's rule opens it. */
export function openMap({ farm }: Pick<Farmyard, "farm">, map: FarmMap) {
    const at = farm.world.get(FarmMapTrait);
    if (at?.opened.includes(map)) return;
    runInAct(() =>
        setTrait(requireAuthority(farm.world), farm.world, FarmMapTrait, {
            opened: [...(at?.opened ?? []), map],
        }),
    );
}

/** Opens the road to the village, as Hazel's job does: gate.test opens
 *  it by the job. */
export function openRoad(yard: Pick<Farmyard, "farm">) {
    openMap(yard, FarmMap.Village);
}

/** Walks the character onto `road`, the map it leads to opened first,
 *  then mounts the scene of that map on the same world, as the page's
 *  switch does once the step has named the map, and returns the yard
 *  there, with no plot, which the harbour has none of. */
export async function walkRoad(
    scene: Scene,
    yard: Omit<Farmyard, "plot">,
    road: Position,
) {
    const from = yard.farm.world.get(FarmMapTrait)?.map;
    const leads = roads.find(
        (each) =>
            each.from === from &&
            each.position[0] === road[0] &&
            each.position[2] === road[2],
    );
    if (!leads) throw new Error(`no road from the ${from} at ${road.join()}`);
    openMap(yard, leads.to);
    await standAt(yard, road);
    const map = yard.farm.world.get(FarmMapTrait)?.map;
    expect(yard.farm.world.get(FarmMapTrait)).toMatchObject({
        map: leads.to,
        requested: leads.to,
    });
    if (!map) throw new Error("the world names no map");
    await yard.farm.unmount();
    const farm = await scene(mapScenes[map], yard.farm.world, { name: map });
    stepSeconds(farm, 0.1);
    await act(async () => undefined);
    const character = findCharacter(farm.world, yard.player);
    if (!character) throw new Error(`no character on the ${map}`);
    return { ...yard, farm, character, map };
}

/** Expects `yard`'s character at the end of `yard.map`'s road from `from`,
 *  facing the way that end names, as a page stands it on arrival. */
export function expectArrived(
    { character, map }: Pick<Farmyard, "character"> & { map: FarmMap },
    from: FarmMap,
) {
    const { position, facing } = requireRoad(map, from).end;
    const at = readPosition(character);
    expect([at.x, at.z]).toEqual([
        expect.closeTo(position[0], 1),
        expect.closeTo(position[2], 1),
    ]);
    const rotation = character.get(TransformTrait)?.rotation;
    if (!rotation) throw new Error("the character has no rotation");
    const turn = quaternionToYaw(rotation) - facing;
    expect(Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn)))).toBeLessThan(
        0.01,
    );
}

/** Walks the character onto `road` as `walkRoad` does, onto a map with
 *  plots, and returns the yard there with its first plot. */
export async function travel(scene: Scene, yard: Farmyard, road: Position) {
    const there = await walkRoad(scene, yard, road);
    const plotAt =
        there.map === FarmMap.Farm ? plotPosition : villagePlotPosition;
    const plot = findAt(there.farm, PlotTrait, plotAt);
    if (!plot) throw new Error(`no plot on the ${there.map}`);
    return { ...there, plot };
}

/** Stands the character beside `villager`, in reach of a press. */
export async function standBeside(
    yard: Pick<Farmyard, "farm" | "character">,
    villager: Entity,
) {
    const at = readPosition(villager);
    await standAt(yard, [at.x + 0.9, at.y + 0.5, at.z + 0.6]);
}

/** Stands the farmer a step from `villager`, wherever their work took
 *  them, presses them through the handshake, and walks the farmer to
 *  `away`, since a villager waits for a player on their way. */
export async function shakeWith(
    yard: Pick<Farmyard, "farm" | "character">,
    villager: Entity,
    away: Position,
) {
    await standBeside(yard, villager);
    press(yard, villager);
    stepSeconds(yard.farm, measureFieldAct(FieldAct.HandOver).seconds + 0.1);
    await standAt(yard, away);
}

/** Repairs the village's `house` outright, as its last stage leaves it,
 *  lets its villager move in, and returns them once they reach their
 *  post, where they take a job. */
export async function repairHouse({ farm }: Farmyard, house: VillageHouse) {
    const home = farm.world
        .query(HouseRepairTrait)
        .find((entity) => entity.get(HouseRepairTrait)?.house === house);
    if (!home) throw new Error(`no ${house} house on the village`);
    runInAct(() =>
        setTrait(requireAuthority(farm.world), home, BuildStageTrait, {
            stage: houseRules[house].buildStages,
        }),
    );
    stepSeconds(farm, 0.5);
    await act(async () => undefined);
    const job = houseRules[house].job;
    const villager = farm.world
        .query(VillagerJobTrait)
        .find((entity) => entity.get(VillagerJobTrait)?.job === job);
    if (villager && readVillagerDay(villager)) standAtPost(farm, villager);
    return villager;
}

/** Stands `villager` at their day's stop, once they are out of any door
 *  they come through, and steps until they count it reached. The jobs, not
 *  the walk there, are what a yard tests. */
export const standAtPost = (farm: Farmyard["farm"], villager: Entity) =>
    stepStanding(
        { farm },
        villager,
        () => !!readVillagerDay(villager)?.isAtScheduledStop,
        60,
    );

/** `job`'s crate. */
export function findJobCrate(
    { farm }: Pick<Farmyard, "farm">,
    job: VillagerJob,
): Entity {
    const crate = farm.world
        .query(JobCrateTrait)
        .find((entity) => entity.get(JobCrateTrait)?.job === job);
    if (!crate) throw new Error(`no ${job} crate on the map`);
    return crate;
}

/** Moves the game seconds `map` was left at back by `seconds`, as time
 *  spent on the other map. */
export function leaveEarlier(
    { farm }: Pick<Farmyard, "farm">,
    map: FarmMap,
    seconds: number,
) {
    const land = farm.world.get(SavedLandTrait);
    const part = land?.maps[map];
    if (!part || part.leftAtSeconds === null)
        throw new Error(`the ${map} was never left`);
    setTrait(requireAuthority(farm.world), farm.world, SavedLandTrait, {
        maps: {
            ...land.maps,
            [map]: { ...part, leftAtSeconds: part.leftAtSeconds - seconds },
        },
    });
}

/** What `spendAwayFrom` takes: the map left, and the seconds away. */
export interface AwayOptions {
    map: FarmMap;
    seconds: number;
}

/** Walks off `map` by its road and back, `seconds` away from it. */
export async function spendAwayFrom(
    scene: Scene,
    yard: Farmyard,
    { map, seconds }: AwayOptions,
) {
    // ponytail: two maps, so the road leads to the other; a third map
    // would name the one to wait on.
    const other = map === FarmMap.Farm ? FarmMap.Village : FarmMap.Farm;
    const there = await travel(scene, yard, onRoad(map, other));
    leaveEarlier(there, map, seconds);
    const back = await travel(scene, there, onRoad(other, map));
    stepSeconds(back.farm, 0.1);
    return back;
}

/** What `compareWaitedAndAway` takes: the map, how to open it with its
 *  job working from a fresh save, what to count of the job's goods, and
 *  the seconds the map is waited on or left. */
export interface PaceOptions extends AwayOptions {
    open: (scene: Scene) => Promise<Farmyard>;
    count: (yard: Farmyard) => number;
}

/** What a time away gave, held to the same world waited on: the wait must
 *  hold `atLeast` by `bySeconds` after its start. */
export interface AwayRow {
    /** What a failure names the row by. */
    name: string;
    atLeast: number;
    bySeconds: number;
    /** What to count for this row alone.
     *  @defaultValue the wait's own `count` */
    count?: () => number;
    /** The most the wait may hold past `atLeast` at `bySeconds`, where the
     *  time away must also give nearly what waiting does.
     *  @defaultValue no most: the wait goes no further than `atLeast` */
    within?: number;
}

/** What `holdToWait` takes: the farm waited on, what to count of it, and
 *  the rows held to it. */
export interface HoldToWaitOptions extends Pick<Farmyard, "farm"> {
    count: () => number;
    rows: AwayRow[];
    /** Whether the clock jumps the hours of the night in which nobody
     *  works, counted as waited.
     *  @defaultValue false */
    isNightJumped?: boolean;
}

/** The hours no villager works or walks to work in: from the last bag
 *  stacked past the day's end to the first one's way out. */
const stillNight = { from: jobHours.end + 0.5, until: 5.5 };

/** Jumps the clock to the still night's end where it stands in one, six
 *  hours a step at most so the calendar meets its midnight, and returns the
 *  seconds jumped. */
function jumpStillNight(farm: Farmyard["farm"]) {
    const hour = findTimeOfDay(farm.world);
    if (hour === undefined || hour < stillNight.from) return 0;
    const hours = 24 - hour + stillNight.until;
    for (const passed of [hours / 2, hours]) {
        setTimeOfDay(requireAuthority(farm.world), hour + passed);
        stepSeconds(farm, 1 / readTickRate(farm.world));
    }
    return (hours * farmDaySeconds) / 24;
}

/** Steps `farm` once through the spans of all its `rows`, each no further
 *  than it needs: a time away gave no more than waiting once `count` holds
 *  as much and keeps it for a second, so the rest of that span has nothing
 *  left to show. */
export function holdToWait({
    farm,
    count: countAll,
    rows,
    isNightJumped = false,
}: HoldToWaitOptions) {
    let from = readGameSeconds(farm.world);
    const inOrder = [...rows].sort(
        (one, other) => one.bySeconds - other.bySeconds,
    );
    for (const row of inOrder) from -= holdRow(row);

    /** Steps through the rest of a row's span and returns the seconds of
     *  night jumped in it. */
    function holdRow({
        name,
        atLeast,
        bySeconds,
        within,
        count = countAll,
    }: AwayRow) {
        let heldFrom: number | null = null;
        let jumped = 0;
        stepUntil(
            farm,
            () => {
                if (isNightJumped) jumped += jumpStillNight(farm);
                const passed = readGameSeconds(farm.world) - from + jumped;
                //  Half a tick early, for a span that is no whole tick.
                if (passed >= bySeconds - 0.5 / readTickRate(farm.world))
                    return true;
                heldFrom = count() < atLeast ? null : (heldFrom ?? passed);
                return (
                    within === undefined &&
                    heldFrom !== null &&
                    passed - heldFrom >= 1
                );
            },
            { maxSeconds: bySeconds + 1 },
        );
        const waited = count();
        expect.soft(waited, name).toBeGreaterThanOrEqual(atLeast);
        if (within !== undefined)
            expect.soft(waited, name).toBeLessThanOrEqual(atLeast + within);
        return jumped;
    }
}

/** What a job gives through `seconds` waited on `map` and through
 *  `seconds` spent away from it, each opened fresh by `open` and counted
 *  by `count`. */
export async function compareWaitedAndAway(scene: Scene, options: PaceOptions) {
    const { open, count, seconds } = options;
    const stayed = await openPaceWait(scene, open);
    stepSeconds(stayed.farm, seconds);
    const waited = count(stayed);
    await stayed.farm.unmount();
    return { waited, away: await readPaceAway(scene, options) };
}

/** The world `open` stands as the villagers' work starts, to wait on beside
 *  `readPaceAway` and `readPaceClosed`, so the seconds compared are their
 *  hours and not their night. */
export async function openPaceWait(scene: Scene, open: PaceOptions["open"]) {
    const stayed = await open(scene);
    setTimeOfDay(requireAuthority(stayed.farm.world), jobHours.start);
    return stayed;
}

/** What a job gives through `seconds` spent away from `map` from the start
 *  of the villagers' work, opened fresh by `open` and counted by `count`. */
export async function readPaceAway(
    scene: Scene,
    { open, count, map, seconds }: PaceOptions,
) {
    const left = await open(scene);
    const day = left.farm.world.queryFirst(DayClockTrait)?.get(DayClockTrait);
    if (!day) throw new Error("no day clock");
    //  The time away ends at the hour a wait as long does, so both span the
    //  same hours of the villagers' day.
    setTimeOfDay(
        requireAuthority(left.farm.world),
        jobHours.start + (seconds * 24) / day.dayLengthSeconds,
    );
    const back = await spendAwayFrom(scene, left, { map, seconds });
    const away = count(back);
    await back.farm.unmount();
    return away;
}

/** The seconds each record's game stands closed before its next load. */
const closedFor = new WeakMap<object, number>();
const readClosedFor = (record: unknown) =>
    (typeof record === "object" && record && closedFor.get(record)) || 0;

/** Closes the game `record` was read from for `seconds`: its next load by
 *  `loadFarmWorld` stands that long after the moment the land keeps, or
 *  before it where they are negative, as on a clock set back. */
export function closeSaveFor(record: unknown, seconds: number) {
    if (typeof findSavedLand(record)?.savedAtSeconds !== "number")
        throw new Error("the record keeps no clock");
    closedFor.set(record as object, seconds);
}

/** What `readPaceClosed` takes: as `readPaceAway`, with
 *  `map` opened on a save the page keeps. */
export interface ClosedPaceOptions extends Omit<PaceOptions, "open"> {
    open: (scene: Scene) => Promise<Farmyard & { session: SaveSession }>;
}

/** What a job gives through `seconds` the game stood closed with the
 *  player on `map` from the start of the villagers' work, opened fresh by
 *  `open` and counted by `count`, and the load that followed, which the
 *  caller unmounts. */
export async function readPaceClosed(
    scene: Scene,
    { open, count, map, seconds }: ClosedPaceOptions,
) {
    const left = await open(scene);
    //  The closed time runs on from the hour the save read, as the wait
    //  runs on from the hour it starts at, so both span the same hours of
    //  the villagers' day.
    setTimeOfDay(requireAuthority(left.farm.world), jobHours.start);
    const record = readRecord(left.session);
    await left.farm.unmount();
    closeSaveFor(record, seconds);
    const back = await openSavedFarm(scene, record, mapScenes[map]);
    stepSeconds(back.farm, 0.1);
    return { closed: count(back), back };
}

/** What `compareFirstLanding` takes: the map, how to open it with its
 *  job working at the span's start, from a fresh save, and the job whose
 *  crate it counts. */
export interface FirstLandingOptions {
    map: FarmMap;
    open: (scene: Scene) => Promise<Farmyard>;
    job: VillagerJob;
}

/** Seconds of live play `spendAwayFrom` steps on the map before it is
 *  left, which `compareFirstLanding` takes off the time away so the two
 *  spans match. */
export const leavingSeconds = 0.5;

/** The seconds a job's crate first gains goods waited on `map` from the
 *  world `open` stands, what it held then, and what it holds once the
 *  same world spends those seconds away, a second short: through it the
 *  time away has landed nothing, since it never lands a batch sooner
 *  than waiting. */
export async function compareFirstLanding(
    scene: Scene,
    { map, open, job }: FirstLandingOptions,
) {
    /** Every unit of the job's goods its crate holds. */
    const count = (yard: Farmyard) => countCrateGoods(findJobCrate(yard, job));
    const stayed = await open(scene);
    const held = count(stayed);
    const from = readGameSeconds(stayed.farm.world);
    stepUntil(stayed.farm, () => count(stayed) > held, { maxSeconds: 900 });
    const waitedSeconds = readGameSeconds(stayed.farm.world) - from;
    await stayed.farm.unmount();
    const left = await open(scene);
    const { world } = left.farm;
    const day = world.queryFirst(DayClockTrait)?.get(DayClockTrait);
    const hour = findTimeOfDay(world);
    if (!day || hour === undefined) throw new Error("no day clock");
    const seconds = waitedSeconds - 1;
    //  The time away ends at the hour the wait would, so both start at the
    //  hour `open` stood.
    setTimeOfDay(
        requireAuthority(world),
        hour + (seconds * 24) / day.dayLengthSeconds,
    );
    const back = await spendAwayFrom(scene, left, {
        map,
        seconds: seconds - leavingSeconds,
    });
    const away = count(back);
    await back.farm.unmount();
    return { waitedSeconds, held, away };
}

/** A time away's start and end, in seconds after the first leaving. */
interface AwaySpan {
    from: number;
    until: number;
}

/** What `openReturned` takes: the map, how to open it from a fresh save,
 *  the seconds from its opening to the return, and those to a first return
 *  from which the player leaves again at once. */
export interface OpenReturnedOptions extends Pick<
    FirstLandingOptions,
    "map" | "open"
> {
    awaySeconds: number;
    /** @defaultValue none: one time away */
    leaveAgainAtSeconds?: number;
}

/** The world `open` stands, left at once and back `awaySeconds` later. */
export async function openReturned(
    scene: Scene,
    { map, open, awaySeconds, leaveAgainAtSeconds }: OpenReturnedOptions,
) {
    const left = await open(scene);
    const { world } = left.farm;
    const day = world.queryFirst(DayClockTrait)?.get(DayClockTrait);
    const hour = findTimeOfDay(world);
    if (!day || hour === undefined) throw new Error("no day clock");
    /** Leaves `yard` now, `from` seconds after the first leaving, and
     *  returns `until` seconds after it. */
    const leaveUntil = (yard: Farmyard, { from, until }: AwaySpan) => {
        setTimeOfDay(
            requireAuthority(yard.farm.world),
            hour + (until * 24) / day.dayLengthSeconds,
        );
        return spendAwayFrom(scene, yard, {
            map,
            seconds: until - from - leavingSeconds,
        });
    };
    if (leaveAgainAtSeconds === undefined)
        return leaveUntil(left, { from: 0, until: awaySeconds });
    const between = await leaveUntil(left, {
        from: 0,
        until: leaveAgainAtSeconds,
    });
    //  The return stepped on 0.1 s past the arrival.
    return leaveUntil(between, {
        from: leaveAgainAtSeconds + 0.1,
        until: awaySeconds,
    });
}

/** What `compareMidBakeReturn` takes: as `compareFirstLanding`, with the
 *  workshop that bakes the job's batch, how many seconds before waiting's
 *  landing the time away ends, the units the crate gains by that landing,
 *  and what to read of each world once it has. */
export interface MidBakeReturnOptions<
    Totals,
    AtReturn = undefined,
> extends FirstLandingOptions {
    recipe: string;
    earlySeconds: number;
    /** @defaultValue 1, the first landing */
    gain?: number;
    /** The seconds after the leaving of a first return, from which the
     *  player leaves again at once.
     *  @defaultValue none: one time away */
    leaveAgainAtSeconds?: number;
    readTotals?: (yard: Farmyard) => Totals;
    /** What to read of the returned world as it arrives. */
    readAtReturn?: (yard: Farmyard) => AtReturn;
    /** Where given, the time away is the first of those this many seconds
     *  apart, from `earlySeconds` before waiting's landing on, whose
     *  return finds `recipe`'s workshop working, held by the job: the
     *  run's own bake, where its pace differs from live play's.
     *  @defaultValue none: `earlySeconds` before waiting's landing */
    probeSeconds?: number;
}

/** The seconds of work `workshop`'s batch has left, or null where none
 *  works. */
export function readWorkLeft(world: World, workshop: Entity) {
    const record = workshop.get(WorkshopTrait);
    if (record?.state !== "working" || record.waitStartAtSeconds === null)
        return null;
    return (
        record.seconds - (readGameSeconds(world) - record.waitStartAtSeconds)
    );
}

/** A second a crate's count changed at, from the leaving, and the units it
 *  then held past those it held as the player left. */
export interface CrateGain {
    seconds: number;
    units: number;
}

/** The units its crate held past the leaving's at the last read, the
 *  seconds of this one, and the changes read so far. */
interface ReadGainOptions extends CrateGain {
    gains: CrateGain[];
}

/** The seconds a job's crate gains `gain` units waited on `map` from the
 *  world `open` stands, and the seconds it gains them when the same world
 *  spends the time away until `earlySeconds` before that and is then
 *  played on, with `readTotals` of each then. Also what the time away
 *  left: whether that landing had come, and `recipe`'s workshop's state,
 *  holder and work left at the return, beside the seconds from then until
 *  waiting's batch came ready, 0 where it was ready by then, the time
 *  away, and `readAtReturn` of the return. `waitedGains` and
 *  `returnedGains` are each change of the crate the farm played through,
 *  waited and after the return. */
export async function compareMidBakeReturn<Totals, AtReturn = undefined>(
    scene: Scene,
    {
        map,
        open,
        job,
        recipe,
        earlySeconds,
        gain = 1,
        leaveAgainAtSeconds,
        readTotals,
        readAtReturn,
        probeSeconds,
    }: MidBakeReturnOptions<Totals, AtReturn>,
) {
    const count = (yard: Farmyard) => countCrateGoods(findJobCrate(yard, job));
    const stayed = await open(scene);
    const held = count(stayed);
    const from = readGameSeconds(stayed.farm.world);
    const stayedWorkshop = findWorkshop(stayed, recipe);
    /** Adds the crate's units past `held` to `gains` where they changed
     *  from `units`, and returns them. */
    const readGain = (
        yard: Farmyard,
        { gains, units, seconds }: ReadGainOptions,
    ) => {
        const now = count(yard) - held;
        if (now !== units) gains.push({ seconds, units: now });
        return now;
    };
    const waitedGains: CrateGain[] = [];
    let waitedUnits = 0;
    /** The seconds waited its batch last came ready at, by that landing. */
    let readyAtSeconds: number | null = null;
    let wasWorking = false;
    stepUntil(
        stayed.farm,
        () => {
            const state = stayedWorkshop.get(WorkshopTrait)?.state;
            if (wasWorking && state === "ready")
                readyAtSeconds = readGameSeconds(stayed.farm.world) - from;
            wasWorking = state === "working";
            waitedUnits = readGain(stayed, {
                gains: waitedGains,
                units: waitedUnits,
                seconds: readGameSeconds(stayed.farm.world) - from,
            });
            return waitedUnits >= gain;
        },
        { maxSeconds: 900 },
    );
    const waitedSeconds = readGameSeconds(stayed.farm.world) - from;
    const waitedTotals = readTotals?.(stayed);
    await stayed.farm.unmount();
    const returnAfter = (awaySeconds: number) =>
        openReturned(scene, { map, open, awaySeconds, leaveAgainAtSeconds });
    let seconds = waitedSeconds - earlySeconds;
    let back = await returnAfter(seconds);
    const isBaking = () => {
        const workshop = findWorkshop(back, recipe);
        return (
            workshop.get(WorkshopTrait)?.state === "working" &&
            workshop.get(JobHeldTrait)?.job === job
        );
    };
    if (probeSeconds !== undefined)
        while (!isBaking()) {
            if (seconds > waitedSeconds + 900)
                throw new Error(`no return finds the ${recipe} baking`);
            await back.farm.unmount();
            seconds += probeSeconds;
            back = await returnAfter(seconds);
        }
    //  The return stepped on 0.1 s past the arrival, which the waited
    //  read takes too.
    const readSeconds = seconds + 0.1;
    const workshop = findWorkshop(back, recipe);
    const atReturn = {
        isLanded: count(back) >= held + gain,
        state: workshop.get(WorkshopTrait)?.state,
        heldBy: workshop.get(JobHeldTrait)?.job ?? null,
    };
    const leftSeconds = readWorkLeft(back.farm.world, workshop);
    const readAt = readAtReturn?.(back);
    const waitedLeftSeconds =
        readyAtSeconds === null
            ? null
            : Math.max(0, readyAtSeconds - readSeconds);
    const backFrom = readGameSeconds(back.farm.world) - 0.1;
    const returnedGains: CrateGain[] = [];
    let returnedUnits = count(back) - held;
    stepUntil(
        back.farm,
        () => {
            returnedUnits = readGain(back, {
                gains: returnedGains,
                units: returnedUnits,
                seconds: seconds + readGameSeconds(back.farm.world) - backFrom,
            });
            return returnedUnits >= gain;
        },
        { maxSeconds: 900 },
    );
    const returnedSeconds =
        seconds + readGameSeconds(back.farm.world) - backFrom;
    const returnedTotals = readTotals?.(back);
    await back.farm.unmount();
    return {
        waitedSeconds,
        awaySeconds: seconds,
        returnedSeconds,
        waitedGains,
        returnedGains,
        atReturn,
        readAt,
        leftSeconds,
        waitedLeftSeconds,
        waitedTotals,
        returnedTotals,
    };
}

/** Stands `villager` on the floor at `place`, once the navmesh shows a
 *  route there from where it stands, so a gap the walk would stall at
 *  still fails. `walk` names the walk in the failure. */
export function standOnFloorAt(
    { farm: { world } }: Pick<Farmyard, "farm">,
    villager: Entity,
    place: Readonly<{ x: number; y: number; z: number }>,
    walk: string,
) {
    const from = findNavMeshPoint(world, readPosition(villager)).point?.clone();
    const { point } = findNavMeshPoint(world, place);
    if (!from || !point) throw new Error(`no floor for ${walk}`);
    expect(readNavMeshReachability(world, { from, to: point }), walk).toBe(
        NavMeshReachability.Reachable,
    );
    teleport(requireAuthority(world), villager, {
        position: { x: point.x, y: point.y + 0.5, z: point.z },
        keepVelocity: false,
    });
}

/** Stands `villager` at the stop its schedule now sends it to, as
 *  `standOnFloorAt` does. */
export function standAtStop(yard: Pick<Farmyard, "farm">, villager: Entity) {
    const record = villager.get(VillagerTrait);
    if (!record) throw new Error("no villager");
    const { homeX: x, homeZ: z, key, place } = record;
    const { y } = readPosition(villager);
    standOnFloorAt(yard, villager, { x, y, z }, `${key} to ${place}`);
}

/** Steps until `isDone`, standing `villager` at each stop its schedule
 *  names the step it sets out there out of doors, in place of the walk.
 *  The schedule's choice of stop and the arrival stay live. */
export function stepStanding(
    { farm }: Pick<Farmyard, "farm">,
    villager: Entity,
    isDone: () => boolean,
    maxSeconds = 120,
) {
    let stoodAt = -1;
    stepUntil(
        farm,
        () => {
            const stop = villager.get(VillagerTrait)?.stopIndex ?? -1;
            if (
                stop !== stoodAt &&
                stop >= 0 &&
                !hasTrait(villager, InactiveTrait) &&
                !readVillagerDay(villager)?.isAtScheduledStop
            ) {
                stoodAt = stop;
                standAtStop({ farm }, villager);
            }
            return isDone();
        },
        { maxSeconds },
    );
}

/** A new farm's glade, as a new player wakes on it. */
export async function openNewGlade(scene: Scene) {
    const { world, session } = loadFarmWorld(null);
    setTrait(requireAuthority(world), world, FarmMapTrait, {
        map: FarmMap.Glade,
    });
    const player = addPlayer(world, { name: "Ada" });
    session.attachPlayer(player, requireAuthority(world));
    const farm = await scene(Glade, world, { name: FarmMap.Glade });
    stepSeconds(farm, 0.5);
    await act(async () => undefined);
    return { farm, player, session };
}

/** The menu's New farm, pressed twice: the command, then the scene's
 *  reload a room or a page runs in the step after. */
export async function startNewFarm(yard: Pick<Farmyard, "farm" | "player">) {
    writeCommand(requireAuthority(yard.farm.world), yard.player, {
        command: newFarm.commands.start,
        payload: {},
    });
    stepSeconds(yard.farm, 0.05);
    const { reload } = yard.farm;
    if (!reload) throw new Error("the farm's mount cannot reload");
    await reload();
    stepSeconds(yard.farm, 0.1);
    await act(async () => undefined);
}

/** Turns the bench card's skills on for the farm, which no map holds
 *  yet, so a test drives them there. Returns the call that turns them
 *  off again, for `beforeEach` or `onTestFinished`. */
export function holdSkillsOnFarm() {
    skillMaps.add(FarmMap.Farm);
    return () => void skillMaps.delete(FarmMap.Farm);
}
