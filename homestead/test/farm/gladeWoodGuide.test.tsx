// @vitest-environment node
import { act } from "react";
import { expect } from "vitest";
import {
    findCharacter,
    requireAuthority,
    sendCommand,
    setTrait,
    stepSeconds,
    type Entity,
} from "@spawnite/engine/core";
import { addItem } from "@spawnite/engine/inventory";
import { addPlayer, type Scene } from "@spawnite/engine/testing";
import {
    GatherableKind,
    GatherableTrait,
} from "../../src/kits/diorama-village";
import {
    BenchWeaponTrait,
    SwordCraftedTrait,
    swordWoodCost,
} from "../../src/farm/benchWeapons";
import { readDogLine } from "../../src/farm/dogLines";
import { DummyTrainingTrait } from "../../src/farm/dummyTraining";
import {
    AxePulledTrait,
    AxeStumpTrait,
    FelledOaksTrait,
    gladeOaksToFell,
} from "../../src/farm/gladeGoals";
import {
    findGuideWaypoint,
    GuideStep,
    readGuideStep,
} from "../../src/farm/guide";
import { farm as farmPlugin } from "../../src/farm/farm.plugin";
import { FarmItem } from "../../src/farm/items";
import { GuideMoment } from "../../src/farm/moments";
import { FarmMap, FarmMapTrait } from "../../src/farm/maps";
import { isOakGoalRung } from "../../src/farm/oakGoalRing";
import { PostTrainingTrait } from "../../src/farm/postTraining";
import { Glade } from "../../src/scenes/Glade";
import {
    findSavedLand,
    it,
    loadFarmWorld,
    openResumedFarm,
    press,
    readRecord,
    readSwingStand,
    requireGatherable,
    standAt,
} from "./farmyard";

/** A new farm's glade, as a new player wakes on it. */
async function openNewGlade(scene: Scene) {
    const { world, session } = loadFarmWorld(null);
    setTrait(requireAuthority(world), world, FarmMapTrait, {
        map: FarmMap.Glade,
    });
    const player = addPlayer(world, { name: "Ada" });
    session.attachPlayer(player, requireAuthority(world));
    const farm = await scene(Glade, world, { name: FarmMap.Glade });
    stepSeconds(farm, 0.5);
    await act(async () => undefined);
    const character =
        findCharacter(world, player) ??
        expect.unreachable("no character on the glade");
    return { farm, character, session };
}

type Glade = Awaited<ReturnType<typeof openNewGlade>>;

/** Pulls the axe and fells the oaks the lesson asks for, the wood they
 *  gave spent or never kept. */
function fellOaks({ farm }: Pick<Glade, "farm">) {
    const authority = requireAuthority(farm.world);
    setTrait(authority, farm.world, AxePulledTrait, { isPulled: true });
    setTrait(authority, farm.world, FelledOaksTrait, {
        count: gladeOaksToFell,
    });
    stepSeconds(farm, 0.2);
}

/** The thing the guide's marker leads to now. */
const readLed = ({ farm }: Pick<Glade, "farm">): Entity =>
    findGuideWaypoint(farm.world)?.entity ??
    expect.unreachable("the guide leads nowhere");

const isOak = (entity: Entity) => entity.has(GatherableTrait);

it("leads a glade save from before the glade kept its lesson to the axe and the oaks, not down the shut road", async ({
    scene,
}) => {
    const glade = await openNewGlade(scene);
    const authority = requireAuthority(glade.farm.world);
    fellOaks(glade);
    setTrait(authority, glade.farm.world, SwordCraftedTrait, { crafts: 1 });
    setTrait(authority, glade.farm.world, PostTrainingTrait, {
        chainCuts: 3,
        isComboLanded: true,
    });
    setTrait(authority, glade.farm.world, DummyTrainingTrait, {
        isDodgeLanded: true,
    });
    stepSeconds(glade.farm, 0.5);
    expect(readGuideStep(glade.farm.world)).toBe(GuideStep.TravelFarm);
    const record = readRecord(glade.session);
    //  A save from before the glade kept its own lesson.
    const land = findSavedLand(record) ?? expect.unreachable("no land");
    const maps = land.maps as Record<string, Record<string, unknown>>;
    delete maps[FarmMap.Glade]?.glade;
    await glade.farm.unmount();

    const back = await openResumedFarm(scene, record);
    expect(readLed(back).has(AxeStumpTrait)).toBe(true);

    setTrait(
        requireAuthority(back.farm.world),
        back.farm.world,
        AxePulledTrait,
        { isPulled: true },
    );
    stepSeconds(back.farm, 0.2);
    expect(isOak(readLed(back))).toBe(true);
}, 120_000);

it("leads the sword's craft to an oak while the bag is short of its wood, with the dog naming the oaks, and to the bench once it holds it", async ({
    scene,
}) => {
    const glade = await openNewGlade(scene);
    const { world } = glade.farm;
    fellOaks(glade);
    void sendCommand(world, farmPlugin.commands.endCue, {
        moment: GuideMoment.ThoughtCraftWeapon,
    });
    stepSeconds(glade.farm, 0.2);
    expect(readGuideStep(world)).toBe(GuideStep.CraftWeapon);
    expect(isOak(readLed(glade))).toBe(true);
    const lineShort = readDogLine(world);

    addItem(requireAuthority(world), glade.character, {
        item: FarmItem.Wood,
        count: swordWoodCost,
    });
    stepSeconds(glade.farm, 0.2);

    expect(lineShort).toBe("oaks");
    expect(readLed(glade).has(BenchWeaponTrait)).toBe(true);
    expect(readDogLine(world)).toBe("bench");
}, 120_000);

/** Ends each of the glade's opening tips and thoughts, as the player's
 *  moves and presses do, a few a step as the command allows. */
async function endOpening({ farm }: Pick<Glade, "farm">) {
    const opening = [
        GuideMoment.Title,
        GuideMoment.Run,
        GuideMoment.ThoughtWake,
        GuideMoment.ThoughtNearAxe,
        GuideMoment.ThoughtFellOaks,
    ];
    for (const moment of opening) {
        void sendCommand(farm.world, farmPlugin.commands.endCue, { moment });
        stepSeconds(farm, 0.3);
    }
    await act(async () => undefined);
}

it("rings the goal plate once the axe is pulled and no other lesson speaks, until the first swing lands on an oak", async ({
    scene,
}) => {
    const glade = await openNewGlade(scene);
    const { farm } = glade;
    const isRungBefore = isOakGoalRung(farm.world);
    setTrait(requireAuthority(farm.world), farm.world, AxePulledTrait, {
        isPulled: true,
    });
    stepSeconds(farm, 0.2);
    await act(async () => undefined);
    const isRungUnderOpening = isOakGoalRung(farm.world);
    await endOpening(glade);
    const isRungAtAxe = isOakGoalRung(farm.world);

    const oak = requireGatherable(glade, GatherableKind.Tree);
    await standAt(glade, readSwingStand(oak));
    press(glade, oak);

    expect(isRungBefore).toBe(false);
    expect(isRungUnderOpening).toBe(false);
    expect(isRungAtAxe).toBe(true);
    expect(isOakGoalRung(farm.world)).toBe(false);
}, 120_000);
