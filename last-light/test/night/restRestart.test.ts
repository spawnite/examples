// @vitest-environment node
import { expect, it } from "vitest";
import { Vector3 } from "three";
import {
    CommandStatus,
    createQuery,
    defineGame,
    findCommandResult,
    HealthTrait,
    readUnixSeconds,
    type Entity,
} from "@spawnite/engine/core";
import {
    addPlayer,
    runAuthoritativeSystemForTest,
    setTraitForTest,
    spawnBareCharacter,
} from "@spawnite/engine/testing";
import { game } from "../../src/game";
import { type LanternLevel } from "../../src/lantern/lantern";
import { lanternSave } from "../../src/lantern/save";
import { packedLanternSave } from "../../src/lantern/packed";
import { Spark } from "../../src/lantern/sparks";
import { groupRosterSave, groupSave } from "../../src/group/save";
import { GroupTrait } from "../../src/group/group";
import { readRiseCost } from "../../src/gathering/resources";
import { cycleSeconds, dawnSeconds, nightSeconds } from "../../src/night/clock";
import { readBellNight } from "../../src/night/night.plugin";
import { nightBench } from "../../src/night/bench";
import { endSiege, SiegeStage, SiegeTrait } from "../../src/night/siege";
import { readTestGroup, spawnTestLantern } from "../group/fixtures";
import { openWorldRecord } from "../world/worldRecord";
import { giveMaterials, readMaterials } from "./saveFixture";
import { openNight, stepPastReady, type NightScene } from "./scene";
import { writeStart } from "./startNight";

//  A lost night's rest across a room's restart, on a real night and the
//  world's real record: the chain whose links `test/night/siege.test.ts`
//  (the rest after a loss) and `test/lantern/save.test.ts` (the group's
//  fields through a restart) each hold.

const worldGame = defineGame({
    name: "rest-world",
    start: "valley",
    plugins: game.plugins,
    worlds: true,
    worldSaves: {
        lanterns: lanternSave,
        packedLanterns: packedLanternSave,
        groups: groupSave,
        groupRosters: groupRosterSave,
    },
});

const noon = dawnSeconds + 300;
const sieges = createQuery(SiegeTrait);

/** Ada in `night`, her character standing at `x` beside the lantern. */
function joinAda(night: NightScene, x: number) {
    const character = spawnBareCharacter(night.world, {
        position: new Vector3(x, 0, 0),
        facing: 0,
        health: HealthTrait.schema,
    });
    return addPlayer(night.world, {
        name: "ada",
        account: "ada",
        controlled: character,
    });
}

/** What the room answers Ada's ring at standard: accepted, or its
 *  refusal's reason. */
function ringAsAda(night: NightScene, ada: Entity) {
    const sent = writeStart(night.world, ada);
    night.step(1 / 60);
    const answer = findCommandResult(night.world, ada, sent);
    return answer?.status === CommandStatus.Refused
        ? answer.reason
        : answer?.status;
}

it("keeps a lost night's rest through a room's restart from the world's record: refused at 6 s and 298 s after the loss, rung at 301 s", async () => {
    const first = await openNight({ second: noon, lanterns: [] });
    const record = openWorldRecord(first.world, null, { game: worldGame });
    const lantern = spawnTestLantern(first.world, {
        level: 3 as LanternLevel,
        planter: "ada",
        members: ["ada"],
        sparks: [Spark.BandOne],
        emptyAtSeconds: readUnixSeconds(first.world) + 2 * 86_400,
        isPrefab: true,
    });
    first.step(0.1);
    const ada = joinAda(first, 2);
    giveMaterials(first.world, ada, readRiseCost(4));
    expect(ringAsAda(first, ada)).toBe(CommandStatus.Accepted);
    const siege = first.world.queryFirst(sieges);
    if (!siege) throw new Error("No siege.");
    expect(siege.get(SiegeTrait)?.level).toBe(4);
    //  Past the bell's lead the flame runs out: the staked night to 4 lost.
    stepPastReady(first);
    setTraitForTest(siege, SiegeTrait, { flame: 0 });
    first.step(1);
    const ended = siege.get(SiegeTrait);
    expect(ended).toMatchObject({ stage: SiegeStage.Lost, isSettled: true });
    const endedAt = ended?.endedAtSeconds ?? 0;
    expect(
        readTestGroup(lantern).get(GroupTrait)?.restEndsAtSeconds,
    ).toBeGreaterThan(endedAt);
    //  The next room starts from the saved record, Ada back beside it.
    const next = await openNight({ second: noon, lanterns: [] });
    openWorldRecord(next.world, record.read(), { game: worldGame });
    next.step(0.1);
    const again = joinAda(next, 2);
    const answers: (string | undefined)[] = [];
    for (const after of [6, 298, 301]) {
        next.jumpUnix(endedAt + after - readUnixSeconds(next.world));
        next.step(0.1);
        answers.push(ringAsAda(next, again));
    }
    expect(answers).toEqual(["resting", "resting", CommandStatus.Accepted]);
}, 60_000);

it.each([
    ["its night in flight in the ledger", true],
    ["no ledger entry, as its ended night was unsettled", false],
])(
    "starts no night nobody pressed from the bell's stamp a published build saved, with %s",
    async (_, isInFlight) => {
        const dusk = cycleSeconds - nightSeconds - 20;
        const first = await openNight({ second: dusk, lanterns: [] });
        const record = openWorldRecord(first.world, null, { game: worldGame });
        const number = readBellNight(first.world) ?? 0;
        spawnTestLantern(first.world, {
            level: 2 as LanternLevel,
            planter: "ada",
            members: ["ada"],
            emptyAtSeconds: readUnixSeconds(first.world) + 2 * 86_400,
            bellNight: number,
            isPrefab: true,
        });
        first.step(0.1);
        const kept = record.read() as { kits?: Record<string, unknown> };
        const next = await openNight({ second: dusk, lanterns: [] });
        openWorldRecord(
            next.world,
            {
                ...kept,
                kits: {
                    ...kept.kits,
                    "night.ledger": {
                        version: 4,
                        state: {
                            owed: {},
                            drops: {},
                            debts: {},
                            restores: [],
                            retreats: isInFlight
                                ? [
                                      {
                                          night: number,
                                          x: 0,
                                          z: 0,
                                          staker: "ada",
                                          stake: { ember: 45 },
                                          pot: 30,
                                          wave: 0,
                                          accounts: ["ada"],
                                          activity: {},
                                          late: [],
                                          members: ["ada"],
                                          struck: [],
                                          fallen: [],
                                      },
                                  ]
                                : [],
                            ended: [],
                        },
                    },
                },
            },
            { game: worldGame },
        );
        const ada = joinAda(next, 2);
        //  The stamped night falls.
        next.step(25);
        expect(readMaterials(next.world, ada)).toMatchObject({
            ember: isInFlight ? 45 : 0,
        });
        expect(next.world.queryFirst(sieges)).toBeUndefined();
    },
    60_000,
);

it("counts a home whose settled night a restart brings back as rung, so the bench sets up and rings neither it nor a home past its sieges", async () => {
    const dark = cycleSeconds - nightSeconds + 1;
    const openBench = () =>
        openNight({
            second: dark,
            lanterns: [],
            plugins: [nightBench({ sieges: 1, level: 11 })],
        });
    const first = await openBench();
    const record = openWorldRecord(first.world, null, { game: worldGame });
    joinAda(first, 2);
    const home = {
        level: 3 as LanternLevel,
        emptyAtSeconds: readUnixSeconds(first.world) + 2 * 86_400,
        isPrefab: true,
    };
    spawnTestLantern(first.world, { ...home, planter: "ada" });
    first.step(0.5);
    const siege = first.world.queryFirst(sieges);
    if (!siege) throw new Error("No siege.");
    runAuthoritativeSystemForTest(
        { world: first.world, step: () => first.step(1) },
        (step) => endSiege(step, siege, SiegeStage.Held),
    );
    expect(siege.get(SiegeTrait)?.isSettled).toBe(true);
    const readLevels = (night: NightScene) =>
        night.world
            .query(createQuery(GroupTrait))
            .map((group) => group.get(GroupTrait)?.level);
    expect(readLevels(first)).toEqual([12]);
    spawnTestLantern(first.world, {
        ...home,
        planter: "ben",
        position: [40, 0, 0],
    });
    first.step(0.1);
    const next = await openBench();
    openWorldRecord(next.world, record.read(), { game: worldGame });
    const ada = joinAda(next, 2);
    const bag = readMaterials(next.world, ada);
    next.step(1);
    expect(
        next.world.query(sieges).map((each) => each.get(SiegeTrait)?.stage),
    ).toEqual([SiegeStage.Held]);
    expect(readLevels(next)).toEqual([12, 3]);
    expect(readMaterials(next.world, ada)).toEqual(bag);
}, 60_000);
