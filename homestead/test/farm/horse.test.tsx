import { afterEach, beforeEach, expect, vi, type MockInstance } from "vitest";
import {
    dealDamage,
    findCharacter,
    holdInput,
    InteractTrait,
    ProductOwnership,
    readMoveSpeed,
    requireAuthority,
    stepSeconds,
    stepUntil,
    writeCommand,
    type Entity,
} from "@spawnite/engine/core";
import {
    readHeldEvents,
    setOwnedProductsForTest,
} from "@spawnite/engine/testing";
import { DebrisClearedEvent } from "../../src/kits/diorama-village";
import { countItem } from "@spawnite/engine/inventory";
import {
    SleepPhase,
    SleepTrait,
    sleepBeats,
} from "../../src/kits/diorama-village/sleep";
import {
    CropSignTrait,
    isActing,
    PlotCropChoiceTrait,
    PlotPartTrait,
} from "../../src/farm/plot";
import { reportSeconds } from "../../src/farm/sleep";
import { farm as farmPlugin } from "../../src/farm/farm.plugin";
import { jobRules } from "../../src/farm/farmJob";
import { farmerSpeeds, mountSpeed } from "../../src/farm/farmer";
import { FarmItem } from "../../src/farm/items";
import { JobCrateTrait } from "../../src/farm/jobs";
import { crateSidePosition } from "../../src/scenes/Farm";
import {
    horseArrivalSeconds,
    horses,
    isMounted,
} from "../../src/farm/horse.plugin";
import { FarmMap, FarmMapTrait, SignpostTrait } from "../../src/farm/maps";
import { MineDoor } from "../../src/farm/mineRooms";
import { signpostPlaces } from "../../src/farm/signposts";
import {
    clear,
    farmRoadPosition,
    findLoosePieces,
    findNearest,
    it,
    mapScenes,
    openFarm,
    openSavedFarm,
    openVillage,
    openResumedFarm,
    press,
    readPlot,
    readPlotSide,
    readPosition,
    readRecord,
    sow,
    standAt,
    standAtDoorAt,
    standBeside,
    findDoor,
    walkRoad,
    type Farmyard,
} from "./farmyard";
import { bringHand, findCrate, openJobFarm } from "./farmJobYard";
import { openMine, openMouth, walkIn } from "./mineYard";
import { walking } from "../../src/farm/walk.plugin";
import { setTrait } from "../writes";

//  The horse a player owns comes at the ride button outdoors, carries the
//  farmer at its canter, and leaves at the button or at any press, which
//  then acts on foot; a signpost and a road keep the farmer mounted.

//  The farm mounted takes up to ten seconds on a cold worker.
const timeout = 30_000;

//  Every ride and dismount here is code that works, so none of them may
//  tell a creator's console otherwise.
let errors: MockInstance<typeof console.error>;

beforeEach(() => {
    errors = vi.spyOn(console, "error");
});

afterEach(() => {
    const said = errors.mock.calls.map(([line]) => String(line));
    errors.mockRestore();
    expect(said.filter((line) => line.startsWith("Prediction check:"))).toEqual(
        [],
    );
});

type Rider = Pick<Farmyard, "farm" | "character" | "player">;

/** Gives the player the horse, as the platform's answer to a purchase. */
const ownHorse = (world: Rider["farm"]["world"], player: Entity) =>
    setOwnedProductsForTest(world, player, {
        horse: ProductOwnership.Bought,
    });

/** One press of the ride button, as H's or the horse button's tap. */
function pressRide({ farm }: Rider) {
    holdInput(farm, horses.inputs.ride, true);
    stepSeconds(farm, 0.05);
    holdInput(farm, horses.inputs.ride, false);
    stepSeconds(farm, 0.05);
}

/** Owns the horse, calls it and waits out its arrival. */
function mount(yard: Rider) {
    ownHorse(yard.farm.world, yard.player);
    pressRide(yard);
    stepSeconds(yard.farm, horseArrivalSeconds);
    if (!isMounted(yard.character)) throw new Error("the farmer did not mount");
}

it(
    "calls the horse only once owned, holds the farmer while it arrives, rides at the canter with no walk, and gets off at the next press",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        const { farm, character } = yard;
        pressRide(yard);
        const unowned = isMounted(character);

        ownHorse(farm.world, yard.player);
        pressRide(yard);
        const arriving = readMoveSpeed(character);
        stepSeconds(farm, horseArrivalSeconds);
        const cantering = readMoveSpeed(character);
        holdInput(farm, walking.inputs.walk, true);
        stepSeconds(farm, 0.2);
        const walkingMounted = readMoveSpeed(character);
        holdInput(farm, walking.inputs.walk, false);
        stepSeconds(farm, 0.05);
        pressRide(yard);

        expect(unowned).toBe(false);
        expect(arriving).toBe(0);
        expect(cantering).toBeCloseTo(mountSpeed);
        expect(walkingMounted).toBeCloseTo(mountSpeed);
        expect(isMounted(character)).toBe(false);
        expect(readMoveSpeed(character)).toBeCloseTo(farmerSpeeds.run);
    },
);

it(
    "calls no horse for a fallen farmer, and throws a rider who falls",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        const { farm, character } = yard;
        mount(yard);
        dealDamage(requireAuthority(farm.world), character, { amount: 999 });
        stepSeconds(farm, 0.1);
        const isRidingFallen = isMounted(character);
        pressRide(yard);
        stepSeconds(farm, horseArrivalSeconds);

        expect(isRidingFallen).toBe(false);
        expect(isMounted(character)).toBe(false);
    },
);

it(
    "gets off at a plot and sows it in the same press",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        const bare = readPlot(yard).state;
        mount(yard);
        await sow(yard);

        expect(isMounted(yard.character)).toBe(false);
        expect(readPlot(yard).state).not.toBe(bare);
    },
);

it(
    "gets off at a loose piece and clears it in the same press",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        const [piece] = findLoosePieces(yard);
        if (!piece) throw new Error("no loose piece on the farm");
        mount(yard);
        await clear(yard, piece);

        expect(isMounted(yard.character)).toBe(false);
        expect(
            readHeldEvents(yard.farm.world, DebrisClearedEvent),
        ).not.toHaveLength(0);
    },
);

it(
    "gets off at a door and sleeps in the same press, and wakes on foot",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        mount(yard);
        await standAtDoorAt(yard, 20);
        press(yard, findDoor(yard));
        const phase = yard.farm.world.get(SleepTrait)?.phase;

        expect(isMounted(yard.character)).toBe(false);
        expect(phase).not.toBe(SleepPhase.Awake);
    },
);

it(
    "keeps the farmer on foot when a press and the ride button land on the same step",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        const bare = readPlot(yard).state;
        mount(yard);
        await standAt(yard, readPlotSide(yard.plot));
        holdInput(yard.farm, horses.inputs.ride, true);
        press(yard, findNearest(yard, PlotPartTrait));
        holdInput(yard.farm, horses.inputs.ride, false);
        stepSeconds(yard.farm, 0.05);

        expect(isMounted(yard.character)).toBe(false);
        expect(readPlot(yard).state).not.toBe(bare);
    },
);

it(
    "calls no horse on the step a press at a crop stake lands, the farmer on foot",
    { timeout },
    async ({ scene }) => {
        const yard = await openVillage(scene);
        ownHorse(yard.farm.world, yard.player);
        const sign = [...yard.farm.world.query(CropSignTrait)].find(
            (entity) => entity.get(CropSignTrait)?.plot === yard.plot,
        );
        if (!sign) throw new Error("the first plot has no sign");
        const at = readPosition(sign);
        await standAt(yard, [at.x + 1.1, at.y + 1.5, at.z + 0.45]);
        const choice = yard.plot.get(PlotCropChoiceTrait)?.choice;
        holdInput(yard.farm, horses.inputs.ride, true);
        press(yard, sign);
        holdInput(yard.farm, horses.inputs.ride, false);
        stepSeconds(yard.farm, 0.05);

        expect(yard.plot.get(PlotCropChoiceTrait)?.choice).not.toBe(choice);
        expect(isMounted(yard.character)).toBe(false);
    },
);

it(
    "calls no horse while a tool act holds the farmer, and calls it once the act ends",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        ownHorse(yard.farm.world, yard.player);
        await sow(yard);
        const acting = isActing(yard.farm.world, yard.character);
        pressRide(yard);
        const mountedMidAct = isMounted(yard.character);
        stepUntil(yard.farm, () => !isActing(yard.farm.world, yard.character), {
            maxSeconds: 5,
        });
        pressRide(yard);

        expect(acting).toBe(true);
        expect(mountedMidAct).toBe(false);
        expect(isMounted(yard.character)).toBe(true);
    },
);

it(
    "calls no horse through the night, and wakes on foot",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        ownHorse(yard.farm.world, yard.player);
        await standAtDoorAt(yard, 20);
        press(yard, findDoor(yard));
        pressRide(yard);
        const mountedFalling = isMounted(yard.character);
        stepSeconds(
            yard.farm,
            sleepBeats.fallSeconds +
                sleepBeats.darkSeconds +
                reportSeconds +
                sleepBeats.riseSeconds +
                0.2,
        );

        expect(mountedFalling).toBe(false);
        expect(yard.farm.world.get(SleepTrait)?.phase).toBe(SleepPhase.Awake);
        expect(isMounted(yard.character)).toBe(false);
    },
);

it(
    "gets off at a villager and shakes hands on foot",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        const hand = await bringHand(yard);
        mount(yard);
        await standBeside(yard, hand);
        press(yard, hand);

        expect(isMounted(yard.character)).toBe(false);
    },
);

it(
    "keeps the farmer mounted across a road, at a signpost's press, and through its travel",
    { timeout },
    async ({ scene }) => {
        const first = await openFarm(scene);
        mount(first);
        const village = await walkRoad(scene, first, farmRoadPosition);
        stepSeconds(village.farm, 0.2);
        const acrossRoad = isMounted(village.character);
        const roadSpeed = readMoveSpeed(village.character);
        const [x, y, z] = signpostPlaces[FarmMap.Village];
        await standAt(village, [x + 0.9, y + 0.5, z]);
        const [sign] = village.farm.world.query(SignpostTrait);
        if (!sign) throw new Error("no signpost in the village");
        const isOpen = sign.has(InteractTrait);
        press(village, sign);
        const atSign = isMounted(village.character);
        writeCommand(requireAuthority(village.farm.world), village.player, {
            command: farmPlugin.commands.travel,
            payload: { to: FarmMap.Farm },
        });
        stepSeconds(village.farm, 0.05);
        const map = village.farm.world.get(FarmMapTrait)?.map;
        await village.farm.unmount();
        const home = await scene(mapScenes[FarmMap.Farm], village.farm.world);
        stepSeconds(home, 0.5);
        const character = findCharacter(home.world, village.player);
        if (!character) throw new Error("no character on the farm");

        expect(acrossRoad).toBe(true);
        expect(roadSpeed).toBeCloseTo(mountSpeed);
        expect(isOpen).toBe(true);
        expect(atSign).toBe(true);
        expect(map).toBe(FarmMap.Farm);
        expect(isMounted(character)).toBe(true);
        expect(readMoveSpeed(character)).toBeCloseTo(mountSpeed);
    },
);

it(
    "ends a ride only through the character whose page sent the end, though a new map's seated character rides from the same arrival",
    { timeout },
    async ({ scene }) => {
        const first = await openFarm(scene);
        mount(first);
        const village = await walkRoad(scene, first, farmRoadPosition);
        stepSeconds(village.farm, 0.2);
        /** Sends the end of the ride arriving at 0, the seated rider's,
         *  through `entity`. */
        const endRide = (entity: Entity) => {
            writeCommand(requireAuthority(village.farm.world), village.player, {
                command: horses.commands.endRide,
                payload: { arrivesAtSeconds: 0 },
                entity,
            });
            stepSeconds(village.farm, 0.1);
            return isMounted(village.character);
        };

        //  The map before's character, late, as its page's end arrives.
        expect(endRide(first.character)).toBe(true);
        expect(endRide(village.character)).toBe(false);
    },
);

it(
    "gets off at a stocked job crate and takes its goods into the bag on foot",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        await openJobFarm(yard);
        setTrait(
            requireAuthority(yard.farm.world),
            findCrate(yard),
            JobCrateTrait,
            {
                goods: { [FarmItem.Bread]: jobRules.crateLoaves },
            },
        );
        await standAt(yard, crateSidePosition);
        mount(yard);
        press(yard, findCrate(yard));
        const pickingUp = isMounted(yard.character);
        stepSeconds(yard.farm, 0.1);

        expect(pickingUp).toBe(false);
        expect(countItem(yard.character, FarmItem.Bread)).toBe(
            jobRules.crateLoaves,
        );
        expect(isMounted(yard.character)).toBe(false);
    },
);

it(
    "takes no horse into the mine: the farmer walks in on foot and calls none there",
    { timeout },
    async ({ scene }) => {
        const yard = await openMine(scene);
        await openMouth(yard, MineDoor.Main);
        mount(yard);
        const inside = await walkIn(scene, yard, MineDoor.Main);
        stepSeconds(inside.farm, 0.1);
        const arrived = isMounted(inside.character);
        pressRide(inside);

        expect(inside.farm.world.get(FarmMapTrait)?.map).toBe(
            FarmMap.MineInside,
        );
        expect(arrived).toBe(false);
        expect(isMounted(inside.character)).toBe(false);
        expect(readMoveSpeed(inside.character)).toBeCloseTo(farmerSpeeds.run);
    },
);

it(
    "opens a save made mounted with the farmer on foot",
    { timeout },
    async ({ scene }) => {
        const first = await openSavedFarm(scene, null);
        mount(first);
        const record = readRecord(first.session);
        await first.farm.unmount();
        const loaded = await openResumedFarm(scene, record);

        expect(isMounted(loaded.character)).toBe(false);
    },
);
