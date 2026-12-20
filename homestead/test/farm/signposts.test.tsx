import { act } from "react";
import { expect } from "vitest";
import {
    addOrSetTrait,
    findCharacter,
    InteractChoiceTrait,
    InteractTrait,
    measureLength,
    requireAuthority,
    stepSeconds,
    TeleportRefusal,
    writeCommand,
} from "@spawnite/engine/core";
import { readBoundKeys, type Position } from "@spawnite/engine";
import { readHeldEvents, type Scene } from "@spawnite/engine/testing";
import { farm as farmPlugin } from "../../src/farm/farm.plugin";
import {
    FarmMap,
    FarmMapTrait,
    roads,
    signpostMaps,
    SignpostTrait,
} from "../../src/farm/maps";
import { readTickRate } from "@spawnite/engine/core";
import { roadRadius } from "../../src/farm/Road";
import { SavedLandTrait } from "../../src/farm/save";
import { pickActions } from "../../src/farm/Signpost";
import {
    listSignpostMaps,
    readSignpostArrival,
    signpostPlaces,
    signpostReach,
    TownTripRefusedEvent,
} from "../../src/farm/signposts";
import type { SignpostMap } from "../../src/farm/maps";
import { TownDoorTrait } from "../../src/farm/townDoorTrait";
import {
    farmRoadPosition,
    loadFarmWorld,
    findSavedLand,
    it,
    mapScenes,
    openFarm,
    openMap,
    openResumedFarm,
    openSavedFarm,
    readPosition,
    readRecord,
    standAt,
    walkRoad,
    type Farmyard,
} from "./farmyard";

//  A signpost at each outdoor map's first road takes the player to any
//  outdoor map they have stood on, through a walked map change.

type Yard = Omit<Farmyard, "plot">;

/** Stands the character a step east of `map`'s signpost, in its reach. */
async function standAtSignpost(yard: Yard, map: SignpostMap) {
    const [x, y, z] = signpostPlaces[map];
    const at: Position = [x + 0.9, y + 0.5, z];
    await standAt(yard, at);
}

/** Picks `to` at the signpost, then mounts the map the step names, as the
 *  page's switch does, and returns the yard there. */
async function travel(scene: Scene, yard: Yard, to: FarmMap) {
    pick(yard, to);
    stepSeconds(yard.farm, 0.05);
    const map = yard.farm.world.get(FarmMapTrait)?.map;
    if (map !== to) return { ...yard, map };
    await yard.farm.unmount();
    const farm = await scene(mapScenes[to], yard.farm.world);
    stepSeconds(farm, 0.5);
    await act(async () => undefined);
    const character = findCharacter(farm.world, yard.player);
    if (!character) throw new Error(`no character on the ${to}`);
    return { ...yard, farm, character, map };
}

/** Writes a pick of `to` at the signpost the player stands at. */
function pick({ farm, player }: Yard, to: FarmMap) {
    writeCommand(requireAuthority(farm.world), player, {
        command: farmPlugin.commands.travel,
        payload: { to },
    });
}

/** Metres between two places across the ground. */
const measureAcross = ([ax, , az]: Position, [bx, , bz]: Position) =>
    measureLength(ax - bx, az - bz);

/** The farmer's capsule, which reaches a press with its side. */
const farmerRadius = 0.3;

/** The signpost entity of the scene that stands. */
function requireSignpost({ farm }: Yard) {
    const [signpost] = farm.world.query(SignpostTrait);
    if (!signpost) throw new Error("no signpost on the map");
    return signpost;
}

it("lists no other map until the player has stood on a second map, and offers no press with nothing to list", async ({
    scene,
}) => {
    const yard = await openFarm(scene);

    expect(yard.farm.world.get(FarmMapTrait)?.visited).toEqual([FarmMap.Farm]);
    expect(listSignpostMaps(yard.farm.world, FarmMap.Farm)).toEqual([]);
    //  A test's page has no app to take the player to the town, so the
    //  signpost has nothing to list and offers no press.
    expect(requireSignpost(yard).has(InteractTrait)).toBe(false);
}, 60_000);

it("sends a pick of the town into the town's room from anywhere, as the menu's row does, and plays the refusal where none takes the player", async ({
    scene,
}) => {
    //  The game's own world, as the page makes it, whose room the pick
    //  names.
    const { world } = loadFarmWorld(null);
    const yard = await openFarm(scene, undefined, { world });
    const goToTown = () =>
        writeCommand(requireAuthority(yard.farm.world), yard.player, {
            command: farmPlugin.commands.goToTown,
            payload: {},
        });

    //  Away from the signpost, the page sends the player, and a test's
    //  page has no app to take them: the refusal, which answers the
    //  move's, plays at the farmer, who stays on the farm.
    const [x, y, z] = signpostPlaces[FarmMap.Farm];
    await standAt(yard, [x + 6, y + 0.5, z]);
    goToTown();
    stepSeconds(yard.farm, 0.1);
    await act(async () => undefined);
    //  One tick, since a step keeps only its own tick's events.
    stepSeconds(yard.farm, 1 / readTickRate(yard.farm.world));
    expect(
        readHeldEvents(yard.farm.world, TownTripRefusedEvent),
    ).toContainEqual({
        by: yard.character,
        reason: TeleportRefusal.Unavailable,
    });
    expect(yard.farm.world.get(FarmMapTrait)?.map).toBe(FarmMap.Farm);
}, 60_000);

it("takes the player from a signpost to a map they stood on, to its signpost", async ({
    scene,
}) => {
    const village = await walkRoad(
        scene,
        await openFarm(scene),
        farmRoadPosition,
    );
    //  The harbour's road stands open, but the player never walked it.
    openMap(village, FarmMap.Harbour);
    expect(listSignpostMaps(village.farm.world, FarmMap.Village)).toEqual([
        FarmMap.Farm,
    ]);
    expect(requireSignpost(village).has(InteractTrait)).toBe(true);
    await standAtSignpost(village, FarmMap.Village);

    const harbour = await travel(scene, village, FarmMap.Harbour);
    expect(harbour.map).toBe(FarmMap.Village);

    const farm = await travel(scene, village, FarmMap.Farm);
    expect(farm.map).toBe(FarmMap.Farm);
    const arrival = readSignpostArrival(FarmMap.Farm).position;
    const at = readPosition(farm.character);
    expect(at.x).toBeCloseTo(arrival[0], 0);
    expect(at.z).toBeCloseTo(arrival[2], 0);
    //  The map left is kept as a road keeps it.
    expect(farm.farm.world.get(FarmMapTrait)?.from).toBe(FarmMap.Village);
    //  The farmer lands at the farm's signpost, its press at hand.
    expect(farm.player.get(InteractChoiceTrait)?.interactable).toBe(
        requireSignpost(farm),
    );
}, 90_000);

it("gives every card a key, the town's among them, with every other map stood on", () => {
    //  Each other map with a signpost, then the town: as many cards as
    //  there are signposts.
    const cards = Object.keys(signpostPlaces).length;
    const keys = pickActions.slice(0, cards).map(readBoundKeys);
    expect(keys).toHaveLength(cards);
    //  Each card's own key, the town's the last of them.
    for (const bound of keys) expect(bound).toHaveLength(1);
    expect(new Set(keys.flat()).size).toBe(cards);
});

it("lands each signpost's pick inside its reach and off every road", () => {
    for (const map of signpostMaps) {
        const landing = readSignpostArrival(map).position;
        expect(
            measureAcross(landing, signpostPlaces[map]),
            `the ${map}'s landing`,
        ).toBeLessThan(signpostReach);
        for (const road of roads.filter(({ from }) => from === map))
            expect(
                measureAcross(landing, road.position),
                `the ${map}'s landing from its road to the ${road.to}`,
            ).toBeGreaterThan(roadRadius + farmerRadius);
    }
});

it("refuses a second pick while the first one's map has not mounted", async ({
    scene,
}) => {
    const village = await walkRoad(
        scene,
        await openFarm(scene),
        farmRoadPosition,
    );
    await standAtSignpost(village, FarmMap.Village);
    const farm = await travel(scene, village, FarmMap.Farm);
    const kept = structuredClone(
        farm.farm.world.get(SavedLandTrait)?.maps[FarmMap.Village],
    );

    pick(farm, FarmMap.Village);
    pick(farm, FarmMap.Farm);
    stepSeconds(farm.farm, 0.05);

    expect(farm.farm.world.get(FarmMapTrait)).toMatchObject({
        map: FarmMap.Village,
        requested: FarmMap.Village,
        from: FarmMap.Farm,
    });
    expect(farm.farm.world.get(SavedLandTrait)?.maps[FarmMap.Village]).toEqual(
        kept,
    );
}, 90_000);

it("refuses a pick away from a signpost", async ({ scene }) => {
    const village = await walkRoad(
        scene,
        await openFarm(scene),
        farmRoadPosition,
    );
    await standAt(village, [4.5, 1.5, -3]);

    const stayed = await travel(scene, village, FarmMap.Farm);

    expect(stayed.map).toBe(FarmMap.Village);
}, 90_000);

it("refuses a pick while a load to town waits on its answer, as the farm stands still from Go", async ({
    scene,
}) => {
    const village = await walkRoad(
        scene,
        await openFarm(scene),
        farmRoadPosition,
    );
    await standAtSignpost(village, FarmMap.Village);
    addOrSetTrait(
        requireAuthority(village.farm.world),
        village.player,
        TownDoorTrait,
        {
            id: "door-out",
            asks: 1,
            unanswered: 1,
            isSettling: false,
            isUnsent: false,
        },
    );

    const stayed = await travel(scene, village, FarmMap.Farm);

    expect(stayed.map).toBe(FarmMap.Village);
}, 90_000);

/** `record` with its visited maps taken out, as a save from before the
 *  signposts wrote it. */
function dropVisited(record: unknown) {
    const land = findSavedLand(record);
    if (!land) throw new Error("the record keeps no land");
    delete land.visited;
    return record;
}

it("loads a save from before the signposts with every outdoor map whose road it opened", async ({
    scene,
}) => {
    const first = await openSavedFarm(scene, null);
    const village = await walkRoad(scene, first, farmRoadPosition);
    for (const map of [FarmMap.Harbour, FarmMap.Mine, FarmMap.MineInside])
        openMap(village, map);
    const record = readRecord(first.session);
    expect(findSavedLand(record)?.visited).toEqual([
        FarmMap.Farm,
        FarmMap.Village,
    ]);
    await village.farm.unmount();

    const loaded = await openResumedFarm(scene, dropVisited(record));

    expect(loaded.map).toBe(FarmMap.Village);
    expect(loaded.farm.world.get(FarmMapTrait)?.visited).toEqual(signpostMaps);
}, 90_000);
