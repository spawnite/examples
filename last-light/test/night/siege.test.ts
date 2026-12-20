// @vitest-environment node
import { BoostStep } from "../../src/night/boost";
import { LessonsSeenTrait } from "../../src/hud/lessons";
import { nightCardLeadSeconds, nightCardMark } from "../../src/night/nightCard";
import { readCommonQuarry } from "../../src/night/beat";
import { readClaimLights } from "../../src/pvp/light";
import { columnLeaveSeconds } from "../../src/night/firstDusk";
import { NightDifficulty } from "../../src/night/difficulty";
import {
    readGroupRestLeft,
    readStakeBack,
    restSeconds,
} from "../../src/night/rest";
import { readHomeRespawn } from "../../src/deep/knockout";
import {
    arenaPastRim,
    bellLeadSeconds,
    startingKnobs,
    ashenSpeeds,
} from "../../src/night/table";
import { describe, expect, it, vi } from "vitest";
import { Quaternion, Vector3 } from "three";
import {
    addOrSetTrait,
    DownedTrait,
    editTrait,
    ApproachSlotsTrait,
    createQuery,
    defineGame,
    dealDamage,
    HealthTrait,
    box,
    ChaseMode,
    ChaseTrait,
    CommandStatus,
    definePrefab,
    destroy,
    findCharacter,
    findCommandResult,
    InteractTrait,
    isHitSpared,
    readInstigator,
    readTickRate,
    readUnixSeconds,
    readGameSeconds,
    requireAuthority,
    seedRandom,
    setTrait,
    spawn,
    TargetableTrait,
    teleportActor,
    TransformTrait,
    writeCommand,
    type Entity,
} from "@spawnite/engine/core";
import {
    setTraitForTest,
    addPlayer,
    removePlayer,
    spawnBareCharacter,
    pressInteract,
} from "@spawnite/engine/testing";
import { addItem, countItem, removeItem } from "@spawnite/engine/inventory";
import {
    cycleSeconds,
    dawnSeconds,
    duskSeconds,
    NightPhase,
    nightSeconds,
    readNightClock,
} from "../../src/night/clock";
import {
    LanternTrait,
    readLightRadius,
    type LanternLevel,
} from "../../src/lantern/lantern";
import { night as nightPlugin } from "../../src/night/night.plugin";
import { RosterRefusal } from "../../src/night/roster";
import {
    createPlayerSaveFixture,
    giveMaterials,
    readMaterials,
} from "./saveFixture";
import { addToPurse, readPurse } from "../../src/gathering/purse";
import { CombatMarkTrait } from "../../src/pvp/mark";
import {
    Material,
    readMaterialStack,
    NodeKind,
    readRiseCost,
} from "../../src/gathering/resources";
import { readSiteId } from "../../src/gathering/bands";
import { GatherSitesTrait } from "../../src/gathering/scatter";
import {
    markDropped,
    oweMaterials,
    readDroppedLevels,
    readOwed,
    rewardsSave,
} from "../../src/night/materials";
import { Spark } from "../../src/lantern/sparks";
import { PieceTrait } from "@spawnite/engine/building";
import { homePieces } from "../../src/home/kit";
import {
    levelMetres,
    readPieceCentre,
    readWallAnchor,
} from "../../src/home/layout";
import { HomePiece } from "../../src/home/pieces";
import {
    createShadeTraits,
    ShadeKind,
    shadeCapsules,
    ShadeTrait,
    TellClockTrait,
} from "../../src/night/shades";
import { createClawTraits, commonBite } from "../../src/night/claw";
import { CastingTrait } from "@spawnite/engine/abilities";
import {
    flaresPerNight,
    createSiegeShadeTrait,
    readSealedAccounts,
    SealedRosterTrait,
    SiegeAccess,
    SiegeRosterTrait,
    SiegeShadeTrait,
    ownNight,
    SiegeStage,
    SiegeTrait,
    findOverlappingRunnerPlace,
    isLastWaveFallen,
} from "../../src/night/siege";
import { readGroundHeight, readSpawnSearches } from "../../src/night/ground";
import { readLanternLights } from "../../src/night/lanterns";
import { readLightField, readWallNight } from "../../src/night/night.plugin";
import { isInLight } from "../../src/night/dark";
import {
    blowSeconds,
    composeNight,
    heldSettleSeconds,
    readHomeLanes,
    readNightAliveCap,
    readNightPot,
    rosterCap,
} from "../../src/night/table";
import { NightOutcome, NightRecordTrait } from "../../src/night/record";
import {
    endWait,
    openNight,
    quickenReleases,
    stepPastReady,
    type NightScene,
} from "./scene";
import { WeaponId } from "../../src/weapons/arms";
import { sustainedFire } from "../../src/weapons/sustainedFire";
import { NightLedgerTrait } from "../../src/night/settlement";
import { game } from "../../src/game";
import { openWorldRecord } from "../world/worldRecord";
import { readTestGroup, setTestGroup } from "../group/fixtures";
import { GroupTrait } from "../../src/group/group";
import { writeStart } from "./startNight";

//  A development world runs these cases about 1.5 times as long as a
//  deployed one: the slowest under this limit takes 5.8 s alone
//  with the development checks and 4 s without, measured on a Linux desktop
//  under load.
vi.setConfig({ testTimeout: 30_000 });

//  These cases run on the engine's 100 m meadow, whose valley has the Pine
//  at its middle, as the night's watchers and the bench read it.
vi.mock("../../src/lantern/valley", async (importOriginal) => {
    const valley =
        await importOriginal<typeof import("../../src/lantern/valley")>();
    return {
        ...valley,
        forestEdgeValley: { ...valley.forestEdgeValley, pine: { x: 0, z: 0 } },
    };
});

const nightStart = cycleSeconds - nightSeconds;
/** The limit of a case that steps a siege's creatures or a night's clock
 *  for tens of seconds of game time, past the default 5 s. Three runs of
 *  this file alone, lending on, at a 1-minute load of 22 to 47, read these
 *  cases at 12 to 20 s each at scale 4, where 5 s scales to 20 s: 10 s
 *  holds the slowest reading at half its limit. */
//  ponytail: read the lent records at their cost before the lending fix.
//  Repeat the measurement once the lending fix lands.
const steppedLimit = 10_000;
const rim = readLightRadius(1);
const sieges = createQuery(SiegeTrait);
const lanterns = createQuery(LanternTrait);
const creatures = createQuery(SiegeShadeTrait, ShadeTrait, TransformTrait);

type Order = "ring" | "enrol";

/** A player whose character stands at `x`, `z` on `ground`'s height, as a
 *  room joins one. */
function joinPlayer(
    night: NightScene,
    name: string,
    x: number,
    z = 0,
    { ground = 0 }: { ground?: number } = {},
) {
    const character = spawnBareCharacter(night.world, {
        position: new Vector3(x, ground, z),
        facing: 0,
        health: HealthTrait.schema,
    });
    return addPlayer(night.world, {
        name,
        account: name,
        controlled: character,
    });
}

/** Writes `player`'s `order`, as the player's key sends it, a bell at
 *  `difficulty`. */
function writeOrder(
    night: NightScene,
    player: Entity,
    order: Order,
    difficulty = NightDifficulty.Standard,
) {
    const authority = requireAuthority(night.world);
    return order === "ring"
        ? writeStart(night.world, player, { difficulty })
        : writeCommand(authority, player, {
              command: nightPlugin.commands[order],
              payload: {},
          });
}

/** `player` asks the night for `order`, as `writeOrder` writes it, and
 *  answers the night's answer. */
function ask(
    night: NightScene,
    player: Entity,
    order: Order,
    difficulty = NightDifficulty.Standard,
) {
    const sent = writeOrder(night, player, order, difficulty);
    night.step(1 / 60);
    return findCommandResult(night.world, player, sent);
}

const readSiege = (night: NightScene) =>
    night.world.queryFirst(sieges)?.get(SiegeTrait);
const readRoster = (night: NightScene) =>
    night.world.queryFirst(sieges)?.get(SiegeRosterTrait);
const readStake = (night: NightScene) =>
    night.world.queryFirst(sieges)?.get(NightRecordTrait)?.stake;
const readDefenders = (night: NightScene) => {
    const siege = night.world.queryFirst(sieges);
    return siege && { accounts: readSealedAccounts(siege) };
};
/** The group record of the scene's lantern: its level and its bell. */
const readLantern = (night: NightScene) => {
    const lantern = night.world.queryFirst(lanterns);
    return lantern && readTestGroup(lantern).get(GroupTrait);
};

/** Seconds the scene's lantern's group still rests its bell. */
const readHomeRestLeft = (night: NightScene) => {
    const group = readLantern(night);
    return group ? readGroupRestLeft(group, readUnixSeconds(night.world)) : 0;
};

/** Moves `entity`'s feet to `x`, `z`. */
function standAt(night: NightScene, entity: Entity, x: number, z: number) {
    const authority = requireAuthority(night.world);
    editTrait(authority, entity, TransformTrait).position.set(x, 0, z);
    teleportActor(authority, entity);
}

/** The authored pot a held night that raises a lantern to `level` pays
 *  each member at standard. */
const readHeldPot = (level: number) =>
    readNightPot(level, NightDifficulty.Standard);

/** `player`'s hit on one of the night's creatures, as the start
 *  revolver's shot lands one: what notes a defender active. */
function hitCreature(night: NightScene, player: Entity) {
    const [creature] = night.world.query(creatures);
    const character = findCharacter(night.world, player);
    if (!creature || !character) return;
    dealDamage(requireAuthority(night.world), creature, {
        amount: 1,
        source: character,
        weapon: WeaponId.Revolver,
    });
}

/** Steps the night second by second to its end, killing every creature
 *  each second and having `striker` land a hit in the last two waves. */
function holdNight(night: NightScene, striker: Entity) {
    quickenReleases(night);
    for (let second = 0; second < 120; second++) {
        endWait(night);
        const siege = readSiege(night);
        if (siege?.stage === SiegeStage.Held) break;
        if (siege && siege.wave >= siege.waves - 1) hitCreature(night, striker);
        killAll(night);
        night.step(1);
    }
}

/** Kills every creature of the night, as a defence that holds would. */
function killAll(night: NightScene) {
    for (const creature of night.world.query(creatures))
        dealDamage(requireAuthority(night.world), creature, { amount: 1000 });
    night.step(1 / 60);
}

/** Fights `night` until `isThere` holds: each second each of `strikers`
 *  lands a hit on a creature, then every creature falls. */
function fightUntil(
    night: NightScene,
    isThere: (siege: NonNullable<ReturnType<typeof readSiege>>) => boolean,
    strikers: readonly Entity[] = [],
) {
    quickenReleases(night);
    for (let second = 0; second < 120; second++) {
        const siege = readSiege(night);
        if (siege && isThere(siege)) return;
        endWait(night);
        for (const striker of strikers) hitCreature(night, striker);
        killAll(night);
        night.step(1);
    }
    throw new Error("The night never got there.");
}

/** Fights `night` to the opening of `wave`, as `fightUntil` fights. */
const fightToWave = (
    night: NightScene,
    wave: number,
    strikers: readonly Entity[] = [],
) =>
    fightUntil(
        night,
        (siege) => siege.wave >= wave && siege.stage === SiegeStage.Wave,
        strikers,
    );

/** The creatures the wave now holds in all: those standing and those
 *  still to come out of the dark. */
function readWaveCreatures(night: NightScene) {
    const siege = readSiege(night);
    const standing = night.world
        .query(creatures)
        .filter((creature) => (creature.get(HealthTrait)?.current ?? 0) > 0);
    return (
        standing.length +
        (siege?.shadesLeft ?? 0) +
        (siege?.castersLeft ?? 0) +
        (siege?.breakersLeft ?? 0) +
        (siege?.runnersLeft ?? 0)
    );
}

/** `caller` asks the night to take `helper` off the roster of the scene's
 *  lantern, as its window sends it, and answers the night's answer. */
function dismiss(night: NightScene, caller: Entity, helper: Entity) {
    const lantern = night.world.queryFirst(lanterns);
    if (!lantern) throw new Error("No lantern.");
    const sent = writeCommand(requireAuthority(night.world), caller, {
        command: nightPlugin.commands.dismiss,
        payload: { lantern, helper },
    });
    night.step(1 / 60);
    return findCommandResult(night.world, caller, sent);
}

/** The scene's lantern, planted by `planter` for `group`. */
function plantFor(night: NightScene, planter: string, group: string[]) {
    const lantern = night.world.queryFirst(lanterns);
    const record = lantern?.get(LanternTrait);
    if (!lantern || !record) throw new Error("No lantern.");
    setTrait(requireAuthority(night.world), lantern, LanternTrait, {
        planter: planter,
    });
    setTestGroup(night.world, lantern, { leader: planter, members: group });
}

/** A siege shade of `siege` at `x`, `z` on the ground, coming for its
 *  lantern by a route as one out of the dark does. */
function spawnSiegeShade(
    night: NightScene,
    siege: Entity,
    { x, z }: { x: number; z: number },
) {
    const lantern = siege.get(SiegeTrait)?.lantern ?? null;
    return spawn(requireAuthority(night.world), {
        position: [x, readGroundHeight(night.world, x, z), z],
        traits: [
            ...createShadeTraits(ShadeKind.Shade, lantern),
            createSiegeShadeTrait(siege, 0),
            ChaseTrait({
                speed: ashenSpeeds.common,
                reach: 1.4,
                target: lantern,
                mode: ChaseMode.Route,
            }),
            HealthTrait({ current: 30, maximum: 30 }),
            TargetableTrait,
        ],
    });
}

describe("a runner's planting spot", () => {
    const at = (x: number, z: number, radius = 0.35) => ({
        x,
        z,
        radius,
    });
    it.each([
        ["alone", at(0, 0), [], true],
        ["itself in the list", at(0, 0), ["self"], true],
        ["two radii apart", at(0, 0), [at(0.7, 0)], true],
        ["two radii apart to a float's error", at(0, 0), [at(0.6995, 0)], true],
        ["inside two radii", at(0, 0), [at(0.69, 0)], false],
        ["on another", at(0, 0), [at(0, 0)], false],
        [
            "clear of one and on another",
            at(0, 0),
            [at(2, 0), at(0, 0.3)],
            false,
        ],
        ["across the line", at(0, 0), [at(0.5, 0.5)], true],
        ["of a wider other", at(0, 0), [at(0.8, 0, 0.5)], false],
    ] as const)("%s", (_name, self, others, isClear) => {
        const list = others.map((other) => (other === "self" ? self : other));
        expect(findOverlappingRunnerPlace(self, list) === undefined).toBe(
            isClear,
        );
    });
});

describe("the bell", () => {
    it("rings a replay at any hour, bringing its own dusk, and opens its first wave after the bell's lead", async () => {
        const night = await openNight({
            second: nightStart - duskSeconds - 2,
            level: 2,
        });
        const ada = joinPlayer(night, "ada", 2);
        //  A keeper back for a replay has met the first night's card.
        addOrSetTrait(requireAuthority(night.world), ada, LessonsSeenTrait, {
            seen: [nightCardMark],
        });
        //  One ember short of the rise to 3, so the bell calls a replay.
        const rise = readRiseCost(3);
        giveMaterials(night.world, ada, {
            ...rise,
            ember: (rise.ember ?? 0) - 1,
        });
        expect(ask(night, ada, "ring")?.status).toBe(CommandStatus.Accepted);
        expect(readSiege(night)).toMatchObject({
            stage: SiegeStage.Ready,
            level: 2,
            night: ownNight,
        });
        expect(readSiege(night)?.duskAtSeconds).toBeGreaterThan(0);
        night.step(bellLeadSeconds + 1);
        expect(readSiege(night)).toMatchObject({
            stage: SiegeStage.Wave,
            wave: 1,
        });
    }, 40_000); //  14 s at a load of 50 to 90 (2026-11-22), on a 30 s lead.
});

describe("a bell whose night has ended", () => {
    it.each([SiegeStage.Held, SiegeStage.Retreat, SiegeStage.Lost])(
        "rings again once its %s night to level 3 is settled and its column has drawn back, since no rest follows it",
        async (stage) => {
            const night = await openNight({ second: nightStart + 1, level: 2 });
            const ada = joinPlayer(night, "ada", 2);
            ask(night, ada, "ring");
            const siege = night.world.queryFirst(sieges);
            const record = siege?.get(SiegeTrait);
            if (!siege || !record) throw new Error("No siege.");
            setTrait(requireAuthority(night.world), siege, SiegeTrait, {
                ...record,
                stage,
                endedAtSeconds: readUnixSeconds(night.world),
                isSettled: true,
            });
            //  Its column draws back first, so the next arrival plays on
            //  clean ground.
            expect(ask(night, ada, "ring")?.status).toBe(CommandStatus.Refused);
            night.jumpUnix(columnLeaveSeconds);
            //  A second on, past the commands' rate.
            night.step(1);
            expect(ask(night, ada, "ring")).toMatchObject({
                status: CommandStatus.Accepted,
            });
            expect(night.world.query(sieges)).toHaveLength(1);
            expect(readSiege(night)?.stage).toBe(SiegeStage.Ready);
        },
    );
});

/** `ringer` opens the scene's lantern's night, each of `helpers` asks
 *  onto its card, and `ringer` rings: the list the bell fixes. */
function ringWith(night: NightScene, ringer: Entity, helpers: Entity[]) {
    const lantern = night.world.queryFirst(lanterns);
    if (!lantern) throw new Error("No lantern.");
    writeCommand(requireAuthority(night.world), ringer, {
        command: nightPlugin.commands.openNight,
        payload: { lantern, isOpen: true },
    });
    night.step(1 / 60);
    for (const helper of helpers)
        expect(ask(night, helper, "enrol")?.status).toBe(
            CommandStatus.Accepted,
        );
    return ask(night, ringer, "ring");
}

/** A crate's fixed collider, 1 m on a side and 2 m high. */
//  The game with its world's record, as a room that holds one keeps it.
const worldGame = defineGame({
    name: "night-siege",
    start: "valley",
    plugins: game.plugins,
    worlds: true,
});

const postCrate = definePrefab("nightTestPostCrate", {
    collider: { shape: box({ size: [1, 2, 1] }) },
});

describe("the list at the bell", () => {
    it("lists the ringer alone where five bystanders stand in the circle of a closed night, and plans the solo night", async () => {
        const night = await openNight({ second: nightStart + 1 });
        const ada = joinPlayer(night, "ada", 2);
        for (const [index, [x, z]] of [
            [1, 1],
            [-2, 0],
            [0, -3],
            [3, 3],
            [-1, -4],
        ].entries())
            joinPlayer(night, `bystander-${index}`, x, z);
        ask(night, ada, "ring");
        expect(readDefenders(night)?.accounts).toEqual(["ada"]);
        endWait(night);
        night.step(1 / 60);
        //  A level 2 rise is the group's first night, on its eased row.
        const plan = composeNight(2, 1, undefined, undefined, true);
        expect(readSiege(night)).toMatchObject({
            defenders: 1,
            lanes: 1,
            aliveCap: readNightAliveCap(2, 1),
            waves: plan.waves.length,
        });
        //  The first wave is the solo table's, out under the solo cap.
        const siege = readSiege(night);
        const out = night.world.query(creatures).length;
        expect(out + (siege?.shadesLeft ?? 0)).toBe(plan.waves[0].shades);
    }, 60_000);

    it("lists the home's members inside the circle at the bell, and none outside it, who joins nothing after", async () => {
        const night = await openNight({ second: nightStart + 1 });
        plantFor(night, "ada", ["ada", "ben", "cal"]);
        const ada = joinPlayer(night, "ada", 2);
        //  Ben stands past the light inside the wall; Cal past the wall.
        joinPlayer(night, "ben", rim + arenaPastRim - 2);
        const cal = joinPlayer(night, "cal", rim + arenaPastRim + 5);
        ask(night, ada, "ring");
        expect(readDefenders(night)?.accounts).toEqual(["ada", "ben"]);
        //  Sized from the list at once, and marked from the bell.
        expect(readSiege(night)).toMatchObject({
            stage: SiegeStage.Ready,
            defenders: 2,
            lanes: readHomeLanes(2, 2),
        });
        //  Cal walks in during the lead: kept out, and the list stays.
        const calCharacter = findCharacter(night.world, cal);
        if (!calCharacter) throw new Error("Cal has no character.");
        standAt(night, calCharacter, 1, 1);
        night.step(1 / 60);
        endWait(night);
        night.step(1 / 60);
        expect(readDefenders(night)?.accounts).toEqual(["ada", "ben"]);
        //  Stood back at the wall, where the landing settles within a
        //  few centimetres of its line, not left inside where Cal walked.
        const feet = calCharacter.get(TransformTrait)?.position;
        const [light] = readLanternLights(night.world);
        expect(
            feet && Math.hypot(feet.x - light.x, feet.z - light.z),
        ).toBeGreaterThan(light.radius + arenaPastRim - 0.1);
        expect(readSiege(night)?.aliveCap).toBe(readNightAliveCap(2, 2));
    }, 60_000);

    it("lists a helper who asked before the bell on an open night, refuses an ask once it rang, and plans every wave for the list", async () => {
        const night = await openNight({ second: nightStart + 1 });
        plantFor(night, "ada", ["ada"]);
        const ada = joinPlayer(night, "ada", 2);
        const ben = joinPlayer(night, "ben", 1);
        const cal = joinPlayer(night, "cal", 1, 1);
        expect(ringWith(night, ada, [ben])?.status).toBe(
            CommandStatus.Accepted,
        );
        expect(readDefenders(night)?.accounts).toEqual(["ada", "ben"]);
        //  The roster every page holds names the list, its record and
        //  whether the night's result is kept, and nothing else.
        expect(readSiege(night)?.sealedRoster?.get(SealedRosterTrait)).toEqual({
            accounts: ["ada", "ben"],
            night: expect.stringContaining("@"),
            isResultKept: false,
        });
        expect(ask(night, cal, "enrol")).toMatchObject({
            status: CommandStatus.Refused,
            reason: "not-now",
        });
        //  Ben stands idle the whole night: the second wave is still the
        //  list's, where the base planned it for the active alone.
        endWait(night);
        night.step(1 / 60);
        fightToWave(night, 2, [ada]);
        expect(readSiege(night)?.defenders).toBe(2);
        const wave = composeNight(2, 2).waves[1];
        expect(readWaveCreatures(night)).toBe(wave.shades + wave.runners);
    }, 120_000);

    it("keeps a disconnected defender's place, and never lets an outsider hit a siege creature", async () => {
        const night = await openNight({ second: nightStart + 1 });
        const ada = joinPlayer(night, "ada", 2);
        const ben = joinPlayer(night, "ben", 1);
        ringWith(night, ada, [ben]);
        stepPastReady(night);
        removePlayer(night.world, ben);
        night.step(1);
        expect(readSiege(night)?.defenders).toBe(2);
        expect(readDefenders(night)?.accounts).toContain("ben");
        const [creature] = night.world.query(creatures);
        if (!creature) throw new Error("No siege creature.");
        const cal = joinPlayer(night, "cal", 1);
        const character = findCharacter(night.world, cal);
        if (!character) throw new Error("No Cal.");
        const health = () => creature.get(HealthTrait)?.current;
        const before = health();
        expect(
            dealDamage(requireAuthority(night.world), creature, {
                amount: 10,
                source: character,
                weapon: WeaponId.Revolver,
            }),
        ).toBe(RosterRefusal.OffRoster);
        expect(health()).toBe(before);
    });

    it("stands a listed player whose character the room made again during the waves at the lantern, down until the wave ends", async () => {
        const night = await openNight({ second: nightStart + 1 });
        const ada = joinPlayer(night, "ada", 2);
        const ben = joinPlayer(night, "ben", 1);
        ringWith(night, ada, [ben]);
        stepPastReady(night);
        //  The room removed Ben's character; Ben comes back far off.
        removePlayer(night.world, ben);
        night.step(1 / 60);
        const back = joinPlayer(night, "ben", rim + arenaPastRim + 30);
        night.step(1 / 60);
        const character = findCharacter(night.world, back);
        const feet = character?.get(TransformTrait)?.position;
        const [light] = readLanternLights(night.world);
        expect(
            feet && Math.hypot(feet.x - light.x, feet.z - light.z),
        ).toBeLessThan(light.radius);
        expect(character?.has(DownedTrait)).toBe(true);
        //  Up again at the wave's end, as any downed defender.
        fightUntil(night, (siege) => siege.stage === SiegeStage.Gap, [ada]);
        night.step(1 / 60);
        expect(character?.has(DownedTrait)).toBe(false);
        //  Gone again and back in the gap: at the lantern, standing.
        removePlayer(night.world, back);
        night.step(1 / 60);
        const again = joinPlayer(night, "ben", rim + arenaPastRim + 30);
        night.step(1 / 60);
        const stood = findCharacter(night.world, again);
        const at = stood?.get(TransformTrait)?.position;
        expect(at && Math.hypot(at.x - light.x, at.z - light.z)).toBeLessThan(
            light.radius,
        );
        expect(stood?.get(HealthTrait)?.current).toBeGreaterThan(0);
        expect(stood?.has(DownedTrait)).toBe(false);
    }, 120_000);

    it("keeps queued ore solids in a returning defender's landing search", async () => {
        const postX = 30;
        const night = await openNight({
            second: nightStart + 1,
            lanterns: [[postX, 0]],
        });
        const ada = joinPlayer(night, "ada", postX);
        const ben = joinPlayer(night, "ben", postX + 1);
        expect(ringWith(night, ada, [ben])?.status).toBe(
            CommandStatus.Accepted,
        );
        removePlayer(night.world, ben);
        removePlayer(night.world, ada);
        night.step(1 / 60);

        // A rock blocks each of the first landings 2 m from the post.
        const sites = Array.from({ length: 8 }, (_, index) => {
            const angle = (index * Math.PI) / 4;
            const x = postX + 2 * Math.cos(angle);
            const z = 2 * Math.sin(angle);
            const kind = NodeKind.OreOutcrop;
            return { id: readSiteId(kind, x, z), kind, x, z };
        });
        addOrSetTrait(
            requireAuthority(night.world),
            night.world,
            GatherSitesTrait,
            {
                sites,
            },
        );
        joinPlayer(night, "visitor", -40);
        night.step(1 / 60);
        const returned = joinPlayer(night, "ben", -40);
        night.step(1 / 60);

        const feet = findCharacter(night.world, returned)?.get(
            TransformTrait,
        )?.position;
        expect(feet?.x).toBeGreaterThan(20);
        expect(feet && Math.hypot(feet.x - postX, feet.z)).toBeGreaterThan(2.5);
    }, 120_000);

    it("stands a listed player who dropped in the bell's lead at the lantern on return, down only once the waves run", async () => {
        const night = await openNight({ second: nightStart + 1 });
        const ada = joinPlayer(night, "ada", 2);
        const ben = joinPlayer(night, "ben", 1);
        ringWith(night, ada, [ben]);
        const [light] = readLanternLights(night.world);
        const readBack = (player: Entity) => {
            const character = findCharacter(night.world, player);
            const feet = character?.get(TransformTrait)?.position;
            return {
                away: feet && Math.hypot(feet.x - light.x, feet.z - light.z),
                isDown: character?.has(DownedTrait),
            };
        };
        //  Ben drops in the lead and comes back far off before the waves:
        //  at the lantern, standing.
        removePlayer(night.world, ben);
        night.step(1 / 60);
        const early = joinPlayer(night, "ben", rim + arenaPastRim + 30);
        night.step(1 / 60);
        expect(readSiege(night)?.stage).toBe(SiegeStage.Ready);
        expect(readBack(early).away).toBeLessThan(light.radius);
        expect(readBack(early).isDown).toBe(false);
        //  Ben drops again in the lead and is back in the first wave: at
        //  the lantern, down.
        removePlayer(night.world, early);
        night.step(1 / 60);
        stepPastReady(night);
        //  Crates stand on every landing 2 m round the post, and a block
        //  0.25 m high, under the arena's own probe, on the next one, 4 m
        //  out: Ben comes back clear of them all.
        const blocks = [{ x: light.x + 4, z: light.z, height: 0.25 }];
        for (let turn = 0; turn < 8; turn++) {
            const angle = (turn / 8) * Math.PI * 2;
            blocks.push({
                x: light.x + 2 * Math.cos(angle),
                z: light.z + 2 * Math.sin(angle),
                height: 2,
            });
        }
        for (const { x, z, height } of blocks)
            spawn(requireAuthority(night.world), postCrate, {
                position: [
                    x,
                    readGroundHeight(night.world, x, z) + height - 1,
                    z,
                ],
            });
        night.step(1 / 60);
        const late = joinPlayer(night, "ben", rim + arenaPastRim + 30);
        night.step(1 / 60);
        const lateFeet = findCharacter(night.world, late)?.get(
            TransformTrait,
        )?.position;
        if (!lateFeet) throw new Error("Ben has no character.");
        //  A crate's half width and a capsule's radius.
        expect(
            Math.min(
                ...blocks.map(({ x, z }) =>
                    Math.max(
                        Math.abs(lateFeet.x - x),
                        Math.abs(lateFeet.z - z),
                    ),
                ),
            ),
        ).toBeGreaterThan(0.75);
        expect(readBack(late).away).toBeLessThan(light.radius);
        expect(readBack(late).isDown).toBe(true);
    }, 120_000);

    it("stands two listed players back on consecutive ticks apart, and everyone down at the night's end apart", async () => {
        const night = await openNight({ second: nightStart + 1 });
        const ada = joinPlayer(night, "ada", 2);
        const ben = joinPlayer(night, "ben", 1);
        const cal = joinPlayer(night, "cal", 3);
        ringWith(night, ada, [ben, cal]);
        stepPastReady(night);
        removePlayer(night.world, ben);
        removePlayer(night.world, cal);
        night.step(1 / 60);
        const players: Entity[] = [ada];
        for (const account of ["ben", "cal"]) {
            players.push(joinPlayer(night, account, rim + arenaPastRim + 30));
            night.step(1 / 60);
        }
        /** The least distance between two of the players' characters. */
        const readLeast = () => {
            const feet = players.map(
                (player) =>
                    findCharacter(night.world, player)?.get(TransformTrait)
                        ?.position,
            );
            const gaps = feet.flatMap((one, index) =>
                feet
                    .slice(index + 1)
                    .map((other) =>
                        one && other
                            ? Math.hypot(one.x - other.x, one.z - other.z)
                            : 0,
                    ),
            );
            return Math.min(...gaps);
        };
        expect(readLeast()).toBeGreaterThanOrEqual(0.95);
        //  Everyone down loses the night, and its end gets them up.
        const character = findCharacter(night.world, ada);
        if (!character) throw new Error("Ada has no character.");
        dealDamage(requireAuthority(night.world), character, {
            amount: 10_000,
        });
        for (let at = 0; at < 10; at++) {
            if (readSiege(night)?.stage === SiegeStage.Lost) break;
            night.step(1 / 60);
        }
        expect(readSiege(night)?.stage).toBe(SiegeStage.Lost);
        for (const player of players)
            expect(findCharacter(night.world, player)?.has(DownedTrait)).toBe(
                false,
            );
        expect(readLeast()).toBeGreaterThanOrEqual(0.95);
    }, 120_000);

    it("notes no activity for a hit that takes no health, as on a creature already fallen", async () => {
        const night = await openNight({ second: nightStart + 1 });
        const ada = joinPlayer(night, "ada", 2);
        ask(night, ada, "ring");
        stepPastReady(night);
        const [creature] = night.world.query(creatures);
        //  Fallen to a hit before this one, not yet reaped.
        setTraitForTest(creature, HealthTrait, { current: 0 });
        hitCreature(night, ada);
        night.step(1 / 60);
        expect(readRoster(night)?.activity.ada).toBeUndefined();
    });

    it("lets a helper on the list strike from the first wave, as a page's aim assist reads it too", async () => {
        const night = await openNight({ second: nightStart + 1 });
        plantFor(night, "ada", ["ada"]);
        const ada = joinPlayer(night, "ada", 2);
        const ben = joinPlayer(night, "ben", 1);
        ringWith(night, ada, [ben]);
        stepPastReady(night);
        const [creature] = night.world.query(creatures);
        const before = creature.get(HealthTrait)?.current ?? 0;
        const benCharacter = findCharacter(night.world, ben);
        if (!benCharacter) throw new Error("Ben has no character.");
        expect(
            isHitSpared(night.world, creature, {
                instigator: readInstigator(night.world, benCharacter),
            }),
        ).toBe(false);
        hitCreature(night, ben);
        expect(creature.get(HealthTrait)?.current).toBeLessThan(before);
    });
});

/** The `index`th place in a ring 1.5 m round the post, in its reach. */
const atPost = (index: number): [number, number] => [
    1.5 * Math.cos(index),
    1.5 * Math.sin(index),
];

describe("a helper's fire", () => {
    it("holds a level-11 helper's heavy refit to the first rifle's 66.3 a second at a level-4 night, and the host's own hit whole", async () => {
        const night = await openNight({ second: nightStart + 1, level: 4 });
        plantFor(night, "ada", ["ada"]);
        const ada = joinPlayer(night, "ada", 2);
        const ben = joinPlayer(night, "ben", 1);
        ringWith(night, ada, [ben]);
        stepPastReady(night);
        expect(readSiege(night)?.level).toBe(4);
        const [creature] = night.world.query(creatures);
        const health = () => creature.get(HealthTrait)?.current ?? 0;
        /** `player`'s heavy refit hit of 10 on the creature: what it took. */
        const shoot = (player: Entity) => {
            const before = health();
            const character = findCharacter(night.world, player);
            if (!character) throw new Error("No character.");
            dealDamage(requireAuthority(night.world), creature, {
                amount: 10,
                source: character,
                weapon: WeaponId.HeartwoodRifle,
            });
            return before - health();
        };
        expect(shoot(ben)).toBeCloseTo(
            (10 * sustainedFire[WeaponId.SingleShotRifle].quick) /
                sustainedFire[WeaponId.HeartwoodRifle].quick,
            5,
        );
        expect(shoot(ada)).toBe(10);
    });
});

describe("the boost's hits", () => {
    it("leaves a hit on the night's creatures whole at the flame's step, and raises it at the steps past", async () => {
        const night = await openNight({ second: nightStart + 1, level: 4 });
        plantFor(night, "ada", ["ada"]);
        const ada = joinPlayer(night, "ada", 2);
        ringWith(night, ada, []);
        stepPastReady(night);
        const siege = night.world.queryFirst(sieges);
        if (!siege) throw new Error("No siege.");
        const [creature] = night.world.query(creatures);
        const health = () => creature.get(HealthTrait)?.current ?? 0;
        const shoot = (boost: BoostStep) => {
            setTraitForTest(siege, SiegeTrait, { boost });
            //  Whole again, so no hit is held to what health is left.
            setTraitForTest(creature, HealthTrait, { current: 100 });
            const before = health();
            const character = findCharacter(night.world, ada);
            if (!character) throw new Error("No character.");
            dealDamage(requireAuthority(night.world), creature, {
                amount: 10,
                source: character,
                weapon: WeaponId.HeartwoodRifle,
            });
            return before - health();
        };
        expect(shoot(BoostStep.None)).toBe(10);
        expect(shoot(BoostStep.Flame)).toBe(10);
        expect(shoot(BoostStep.FlameAndGun)).toBeCloseTo(11.5, 5);
        expect(shoot(BoostStep.More)).toBeCloseTo(13, 5);
    });
});

describe("the card's cap of eight", () => {
    it("refuses the ask that would pass eight on the list, counting the members inside", async () => {
        const night = await openNight({ second: nightStart + 1 });
        plantFor(night, "ada", ["ada", "m1", "m2"]);
        const ada = joinPlayer(night, "ada", ...atPost(0));
        joinPlayer(night, "m1", ...atPost(1));
        joinPlayer(night, "m2", ...atPost(2));
        const helpers = [3, 4, 5, 6, 7, 8].map((index) =>
            joinPlayer(night, `h${index}`, ...atPost(index)),
        );
        expect(ringWith(night, ada, helpers.slice(0, 5))?.status).toBe(
            CommandStatus.Accepted,
        );
        expect(readDefenders(night)?.accounts).toHaveLength(rosterCap);
    }, 60_000);

    it("refuses a ninth on the card as full", async () => {
        const night = await openNight({ second: nightStart + 1 });
        plantFor(night, "ada", ["ada"]);
        const ada = joinPlayer(night, "ada", ...atPost(0));
        const crew = [1, 2, 3, 4, 5, 6, 7].map((index) =>
            joinPlayer(night, `h${index}`, ...atPost(index)),
        );
        const ninth = joinPlayer(night, "h8", ...atPost(8));
        const lantern = night.world.queryFirst(lanterns);
        if (!lantern) throw new Error("No lantern.");
        writeCommand(requireAuthority(night.world), ada, {
            command: nightPlugin.commands.openNight,
            payload: { lantern, isOpen: true },
        });
        night.step(1 / 60);
        for (const helper of crew)
            expect(ask(night, helper, "enrol")?.status).toBe(
                CommandStatus.Accepted,
            );
        expect(ask(night, ninth, "enrol")).toMatchObject({
            status: CommandStatus.Refused,
            reason: "full",
        });
    }, 60_000);
});

describe("a member's removal of a helper", () => {
    it("takes a helper off the card before the bell, refuses the helper's ask again, and refuses a stranger's removal", async () => {
        const night = await openNight({ second: nightStart + 1 });
        plantFor(night, "ada", ["ada", "bo"]);
        const ada = joinPlayer(night, "ada", 2);
        const bo = joinPlayer(night, "bo", 1, 2);
        const ben = joinPlayer(night, "ben", 1);
        const cal = joinPlayer(night, "cal", 1, 1);
        const lantern = night.world.queryFirst(lanterns);
        if (!lantern) throw new Error("No lantern.");
        writeCommand(requireAuthority(night.world), ada, {
            command: nightPlugin.commands.openNight,
            payload: { lantern, isOpen: true },
        });
        night.step(1 / 60);
        ask(night, ben, "enrol");
        ask(night, cal, "enrol");
        expect(dismiss(night, cal, ben)).toMatchObject({
            status: CommandStatus.Refused,
            reason: "not-yours",
        });
        //  Bo is a member who did not ring: any member may.
        expect(dismiss(night, bo, ben)?.status).toBe(CommandStatus.Accepted);
        expect(ask(night, ben, "enrol")).toMatchObject({
            status: CommandStatus.Refused,
            reason: "removed",
        });
        ask(night, ada, "ring");
        expect(readDefenders(night)?.accounts).toEqual(["ada", "bo", "cal"]);
        //  Once rung, the card is closed to changes.
        expect(dismiss(night, ada, cal)).toMatchObject({
            status: CommandStatus.Refused,
            reason: "not-now",
        });
    }, 60_000);

    it("closes the night with every helper off its card, and refuses a stranger's ask on a closed night", async () => {
        const night = await openNight({ second: nightStart + 1 });
        plantFor(night, "ada", ["ada"]);
        const ada = joinPlayer(night, "ada", 2);
        const ben = joinPlayer(night, "ben", 1);
        expect(ask(night, ben, "enrol")).toMatchObject({
            status: CommandStatus.Refused,
            reason: "closed",
        });
        const lantern = night.world.queryFirst(lanterns);
        if (!lantern) throw new Error("No lantern.");
        const setOpen = (isOpen: boolean) => {
            writeCommand(requireAuthority(night.world), ada, {
                command: nightPlugin.commands.openNight,
                payload: { lantern, isOpen },
            });
            night.step(1 / 60);
        };
        setOpen(true);
        expect(ask(night, ben, "enrol")?.status).toBe(CommandStatus.Accepted);
        setOpen(false);
        ask(night, ada, "ring");
        expect(readDefenders(night)?.accounts).toEqual(["ada"]);
        expect(readSiege(night)?.access).toBe(SiegeAccess.GroupOnly);
    }, 60_000);
});

describe("the lanes", () => {
    //  The design's Elites bullet: at least one elite a lane on a night
    //  that has any, so a group meets one on every front.
    const nights: {
        defenders: number;
        lanternLevel: LanternLevel;
        lanes: number;
    }[] = [
        //  Five waves, 17 casters from wave 2 and 11 breakers in the last two.
        { defenders: 7, lanternLevel: 11, lanes: 4 },
        //  Five casters over waves 2 to 4, and three breakers in the last
        //  wave.
        { defenders: 3, lanternLevel: 6, lanes: 3 },
    ];

    it.each(nights)(
        "brings a caster and a breaker down every one of $lanes lanes over the night $defenders defenders hold at a level-$lanternLevel lantern",
        async ({ defenders, lanternLevel, lanes }) => {
            const night = await openNight({
                second: nightStart + 1,
                level: lanternLevel,
                sparks: [Spark.Any],
            });
            //  A ring round the post, each inside the circle to ask.
            const players = Array.from({ length: defenders }, (_, index) => {
                const angle = (index * Math.PI * 2) / defenders;
                return joinPlayer(
                    night,
                    `defender-${index}`,
                    1.5 * Math.cos(angle),
                    1.5 * Math.sin(angle),
                );
            });
            const [ringer] = players;
            giveMaterials(night.world, ringer, readRiseCost(lanternLevel + 1));
            ringWith(night, ringer, players.slice(1));
            //  The case reads the lanes, not the waits: each wait ends at
            //  once, so it steps the waves alone.
            stepPastReady(night);
            const siege = readSiege(night);
            expect(siege).toMatchObject({ defenders, lanes });
            //  Each elite's lane, as it came out of the dark.
            const seen = new Set<Entity>();
            const elitesByLane = {
                [ShadeKind.Caster]: new Array<number>(lanes).fill(0),
                [ShadeKind.Breaker]: new Array<number>(lanes).fill(0),
            };
            quickenReleases(night);
            for (let tenth = 0; tenth < 240 * 10; tenth++) {
                if (readSiege(night)?.stage === SiegeStage.Held) break;
                for (const creature of night.world.query(creatures)) {
                    if (seen.has(creature)) continue;
                    seen.add(creature);
                    const kind = creature.get(ShadeTrait)?.kind;
                    const lane = creature.get(SiegeShadeTrait)?.lane ?? -1;
                    if (kind === ShadeKind.Caster || kind === ShadeKind.Breaker)
                        elitesByLane[kind][lane]++;
                }
                //  The defence holds, every defender's hit landing, so each
                //  wave is planned for them all: whatever came out falls at
                //  once.
                for (const player of players) hitCreature(night, player);
                killAll(night);
                endWait(night);
                night.step(1 / 10);
            }
            expect(readSiege(night)?.stage).toBe(SiegeStage.Held);
            const plan = composeNight(lanternLevel + 1, defenders);
            const total = (kind: "casters" | "breakers") =>
                plan.waves.reduce((sum, wave) => sum + wave[kind], 0);
            expect(sum(elitesByLane[ShadeKind.Caster])).toBe(total("casters"));
            expect(sum(elitesByLane[ShadeKind.Breaker])).toBe(
                total("breakers"),
            );
            //  Each kind takes the lanes in turn: every lane gets one, and
            //  no lane gets a second before every lane has its first.
            for (const counts of Object.values(elitesByLane)) {
                expect(Math.min(...counts)).toBeGreaterThanOrEqual(1);
                expect(Math.max(...counts) - Math.min(...counts)).toBeLessThan(
                    2,
                );
            }
        },
        //  The stream brings a party's hundreds of bodies a few a second.
        180_000,
    );
});

describe("a siege creature's run", () => {
    //  A shade turned to its run meets a shot from the post chest first, so
    //  a share of the shots strike its spark at twice the damage, as
    //  test/night/firstNight.extended.test.ts counts them. The engine's
    //  chase tests prove the flag turns a chaser.
    it("turns every creature the first night sends to face the way it runs", async () => {
        const night = await openNight({ second: nightStart + 1 });
        const ada = joinPlayer(night, "ada", 2);
        ask(night, ada, "ring");
        stepPastReady(night);
        const sent = night.world.query(creatures);
        expect(sent.length).toBeGreaterThan(0);
        for (const creature of sent)
            expect(creature.get(ChaseTrait)?.orientToMovement).toBe(true);
    });
});

describe("the tell clock on a defender", () => {
    it("lets two of the commons on one defender wind up at once at most, their starts the stagger apart", async () => {
        const night = await openNight({ second: nightStart + 1 });
        const ada = joinPlayer(night, "ada", 0.5);
        ask(night, ada, "ring");
        stepPastReady(night);
        killAll(night);
        const siege = night.world.queryFirst(sieges);
        const character = findCharacter(night.world, ada);
        if (!siege || !character) throw new Error("No siege or no Ada.");
        //  On the ground, which stands about 2 m up out here, so a bite's
        //  sight runs to her body over it.
        const authority = requireAuthority(night.world);
        editTrait(authority, character, TransformTrait).position.set(
            rim + 10,
            readGroundHeight(night.world, rim + 10, 0),
            0,
        );
        teleportActor(authority, character);
        addOrSetTrait(authority, siege, ApproachSlotsTrait, { count: 0 });
        //  East of her and either side, so two may come from two sides.
        for (const [x, z] of [
            [rim + 14, 0],
            [rim + 10, 4],
            [rim + 10, -4],
        ] as const)
            spawnSiegeShade(night, siege, { x, z });
        let mostOnHer = 0;
        let mostWindingUp = 0;
        const starts: number[] = [];
        for (let tick = 0; tick < 8 * 60; tick++) {
            night.step(1 / 60);
            let onHer = 0;
            let windingUp = 0;
            for (const creature of night.world.query(creatures)) {
                if (readCommonQuarry(creature) !== character) continue;
                onHer++;
                if (creature.has(CastingTrait)) windingUp++;
            }
            mostOnHer = Math.max(mostOnHer, onHer);
            mostWindingUp = Math.max(mostWindingUp, windingUp);
            const clock = character.get(TellClockTrait);
            if (
                clock &&
                clock.startAtSeconds >= 0 &&
                starts.at(-1) !== clock.startAtSeconds
            )
                starts.push(clock.startAtSeconds);
        }
        expect(mostOnHer).toBeGreaterThan(1);
        expect(mostWindingUp).toBe(2);
        expect(starts.length).toBeGreaterThanOrEqual(2);
        for (let index = 1; index < starts.length; index++)
            expect(
                (starts[index] ?? 0) - (starts[index - 1] ?? 0),
            ).toBeGreaterThanOrEqual(startingKnobs.beat.staggerSeconds - 1e-6);
    }, 60_000);
});

describe("the fixed help", () => {
    it("opens its first wave with no prompt at the post, and wood in the bag feeds no flame", async () => {
        const night = await openNight({ second: nightStart + 1 });
        const ada = joinPlayer(night, "ada", 1);
        ask(night, ada, "ring");
        stepPastReady(night);
        const siege = night.world.queryFirst(sieges);
        const character = findCharacter(night.world, ada);
        if (!siege || !character) throw new Error("No siege or no Ada.");
        expect(readSiege(night)?.wave).toBe(1);
        expect(siege.has(InteractTrait)).toBe(false);
        const record = siege.get(SiegeTrait);
        if (record)
            setTraitForTest(siege, SiegeTrait, { ...record, flame: 50 });
        giveMaterials(night.world, ada, { [Material.Wood]: 1 });
        //  The interact key at the post, as the old feed took it.
        pressInteract(night.world, character, siege);
        night.step(1 / 60);
        expect(readSiege(night)?.flame).toBe(50);
        expect(readMaterials(night.world, ada)[Material.Wood]).toBe(1);
        expect(readRoster(night)?.activity.ada).toBeUndefined();
    });
});

describe("the night's end", () => {
    it("is held once every wave falls with the flame burning: the lantern rises and the active defender gets the pot and the drop", async () => {
        const night = await openNight({ second: nightStart + 1 });
        const ada = joinPlayer(night, "ada", 1);
        ask(night, ada, "ring");
        stepPastReady(night);
        holdNight(night, ada);
        expect(readSiege(night)?.stage).toBe(SiegeStage.Held);
        expect(readLantern(night)?.level).toBe(2);
        //  The night to level 2 drops 2 embers and pays its authored pot of
        //  34, whatever its kills filled.
        expect(readMaterials(night.world, ada)).toMatchObject({
            ember: 2 + readHeldPot(2),
        });
        expect(readHeldPot(2)).toBe(34);
    }, 60_000);

    it("marks its record held on the tick the last wave's last creature falls, before its body is taken away", async () => {
        const night = await openNight({ second: nightStart + 1 });
        const ada = joinPlayer(night, "ada", 1);
        ask(night, ada, "ring");
        stepPastReady(night);
        const waves = readSiege(night)?.waves ?? 0;
        fightToWave(night, waves);
        for (let tick = 0; tick < 600; tick++) {
            if (night.world.query(creatures).length > 0) break;
            night.step(1 / 60);
        }
        const siege = night.world.queryFirst(sieges);
        if (!siege) throw new Error("No siege.");
        //  The creatures out are the last of the wave.
        setTraitForTest(siege, SiegeTrait, {
            shadesLeft: 0,
            castersLeft: 0,
            breakersLeft: 0,
            runnersLeft: 0,
            bitersLeft: 0,
        });
        night.step(1 / 60);
        expect(siege.get(NightRecordTrait)?.outcome).toBe(NightOutcome.Running);
        for (const creature of night.world.query(creatures))
            dealDamage(requireAuthority(night.world), creature, {
                amount: 1000,
            });
        night.step(1 / 60);
        //  What a checkpoint this tick saves: the hold.
        expect(siege.get(NightRecordTrait)?.outcome).toBe(NightOutcome.Held);
    }, 120_000);

    it("decides the hold by one rule: the last wave, nothing to release, nothing standing, the flame burning", () => {
        const fallen = {
            wave: 3,
            waves: 3,
            stage: SiegeStage.Wave,
            shadesLeft: 0,
            castersLeft: 0,
            breakersLeft: 0,
            runnersLeft: 0,
            bitersLeft: 0,
            flame: 40,
            fullFlame: 100,
        };
        const rows: [Partial<typeof fallen>, number, boolean][] = [
            [{}, 0, true],
            [{ stage: SiegeStage.Gap }, 0, true],
            [{}, 1, false],
            [{ wave: 2 }, 0, false],
            [{ runnersLeft: 1 }, 0, false],
            [{ castersLeft: 1 }, 0, false],
            [{ bitersLeft: 1 }, 0, false],
            [{ flame: 0 }, 0, false],
            [{ stage: SiegeStage.Ready }, 0, false],
            [{ waves: 0, wave: 0 }, 0, false],
        ];
        for (const [change, standing, isHeld] of rows)
            expect(
                isLastWaveFallen({ ...fallen, ...change }, standing),
                JSON.stringify(change),
            ).toBe(isHeld);
    });

    it.each([
        ["leaves the flame burning: held", 100, NightOutcome.Held],
        ["puts the flame out: lost", 1, NightOutcome.Lost],
    ])(
        "marks its record in the step the last wave's last runner's fuse ends, where its burst %s",
        async (_, flame, outcome) => {
            const night = await openNight({ second: nightStart + 1 });
            const ada = joinPlayer(night, "ada", 1);
            ask(night, ada, "ring");
            stepPastReady(night);
            fightToWave(night, readSiege(night)?.waves ?? 0);
            for (let tick = 0; tick < 600; tick++) {
                if (night.world.query(creatures).length > 0) break;
                night.step(1 / 60);
            }
            const siege = night.world.queryFirst(sieges);
            if (!siege) throw new Error("No siege.");
            const [last, ...rest] = night.world.query(creatures);
            const authority = requireAuthority(night.world);
            for (const creature of rest) destroy(authority, creature);
            const shade = last.get(SiegeShadeTrait);
            if (!shade) throw new Error("No creature.");
            //  The last creature is a planted runner whose fuse ends in the
            //  coming step.
            setTrait(authority, last, SiegeShadeTrait, {
                ...shade,
                isRunner: true,
                burstAtSeconds: readGameSeconds(night.world),
            });
            setTraitForTest(siege, SiegeTrait, {
                shadesLeft: 0,
                castersLeft: 0,
                breakersLeft: 0,
                runnersLeft: 0,
                bitersLeft: 0,
                flame,
            });
            expect(siege.get(NightRecordTrait)?.outcome).toBe(
                NightOutcome.Running,
            );
            const checkpoint = openWorldRecord(night.world, null, {
                game: worldGame,
            });
            night.step(1 / 60);
            expect(last.isAlive()).toBe(false);
            const pot = siege.get(NightRecordTrait)?.pot ?? 0;
            expect(pot).toBeGreaterThan(0);
            //  A checkpoint after the step, and a restart of it settles the
            //  night as it ended, once over a second restart too.
            let saved: unknown = checkpoint.read();
            for (const restart of ["first", "second"]) {
                const next = await openNight({ second: nightStart + 1 });
                const record = openWorldRecord(next.world, saved, {
                    game: worldGame,
                });
                expect(
                    next.world.get(NightLedgerTrait)?.nights,
                    restart,
                ).toMatchObject(
                    //  Settled at the first restart, and its bell's own
                    //  night over with it.
                    restart === "first" ? [{ outcome, isSettled: false }] : [],
                );
                next.step(1 / 60);
                expect(
                    next.world.get(NightLedgerTrait)?.owed.ada?.ember ?? 0,
                    restart,
                ).toBe(outcome === NightOutcome.Held ? pot : 0);
                saved = record.read();
            }
        },
        120_000,
    );

    it("pays everyone on the list the whole pot and the drop, an idle one included, with no fight credit", async () => {
        const night = await openNight({ second: nightStart + 1 });
        const ada = joinPlayer(night, "ada", 1);
        const ben = joinPlayer(night, "ben", 2);
        const cal = joinPlayer(night, "cal", 3);
        //  A fixture's night has no helpers: Ben and Cal, on its card,
        //  are members of its list.
        ringWith(night, ada, [ben, cal]);
        stepPastReady(night);
        //  Ada alone strikes; Ben and Cal stand idle in the circle.
        holdNight(night, ada);
        expect(readSiege(night)?.stage).toBe(SiegeStage.Held);
        //  Each wins what a solo wins.
        const pot = readHeldPot(2);
        for (const player of [ada, ben, cal])
            expect(readMaterials(night.world, player)).toMatchObject({
                ember: 2 + pot,
            });
    }, 180_000);

    it("numbers a night on the wall's cycle the same in every room: one number from its fall to the next", () => {
        const fall =
            1_800_000_000 - (1_800_000_000 % cycleSeconds) + nightStart;
        const night = readWallNight(fall);
        expect(readWallNight(fall - 1)).toBe(night - 1);
        expect(readWallNight(fall + nightSeconds + 600)).toBe(night);
        expect(readWallNight(fall + cycleSeconds - 1)).toBe(night);
        expect(readWallNight(fall + cycleSeconds)).toBe(night + 1);
    });

    it(
        "is lost when the shades drain the flame: the lantern keeps its light and its level",
        async () => {
            //  Past the first bell, whose own dusk the world's dawn would not end.
            const night = await openNight({ second: nightStart + 1, level: 2 });
            const ada = joinPlayer(night, "ada", 2);
            ask(night, ada, "ring");
            //  The ringer leaves before the wave: nobody defends.
            removePlayer(night.world, ada);
            //  A low flame lets the real channels end the night without
            //  waiting for a full tank to drain.
            const siege = night.world.queryFirst(sieges);
            if (!siege) throw new Error("No siege.");
            setTraitForTest(siege, SiegeTrait, { flame: 1 });
            endWait(night);
            for (let second = 0; second < 20; second++) {
                night.step(1);
                if (readSiege(night)?.stage === SiegeStage.Lost) break;
            }
            expect(readSiege(night)?.stage).toBe(SiegeStage.Lost);
            const lantern = night.world.queryFirst(lanterns);
            const clock = readNightClock(night.world);
            if (!lantern || !clock) throw new Error("No lantern or clock.");
            //  The night to level 3 rests no bell, and nothing puts the
            //  light out: the lit land still holds the lantern's foot.
            expect(readHomeRestLeft(night)).toBe(0);
            expect(isInLight(readLightField(night.world, clock), 0, 0)).toBe(
                true,
            );
            expect(readLantern(night)?.level).toBe(2);
            expect(night.world.query(creatures)).toHaveLength(0);
        },
        steppedLimit,
    );
});

describe("the offering", () => {
    //  The rise to 3 stakes materials and needs no spark.
    const stake = readRiseCost(3);

    it("calls a repeat night at the lantern's level for a ringer short of the rise's materials, staking nothing", async () => {
        const night = await openNight({ second: nightStart + 1, level: 2 });
        const ada = joinPlayer(night, "ada", 2);
        const short = { ...stake, ember: 24 };
        giveMaterials(night.world, ada, short);
        ask(night, ada, "ring");
        expect(readSiege(night)).toMatchObject({
            stage: SiegeStage.Ready,
            level: 2,
        });
        expect(readStake(night)).toEqual({});
        expect(readMaterials(night.world, ada)).toMatchObject(short);
    });

    it("calls a rise from level 3 only on a spark, and a repeat without one", async () => {
        const repeat = await openNight({ second: nightStart + 1, level: 3 });
        const ada = joinPlayer(repeat, "ada", 2);
        giveMaterials(repeat.world, ada, readRiseCost(4));
        ask(repeat, ada, "ring");
        expect(readSiege(repeat)?.level).toBe(3);
        const rise = await openNight({
            second: nightStart + 1,
            level: 3,
            sparks: [Spark.BandOne],
        });
        const bo = joinPlayer(rise, "bo", 2);
        giveMaterials(rise.world, bo, readRiseCost(4));
        ask(rise, bo, "ring");
        expect(readSiege(rise)?.level).toBe(4);
        expect(readStake(rise)).toEqual(readRiseCost(4));
    });

    it("stakes the rise's embers carried first, then banked, and its materials from the bag", async () => {
        const night = await openNight({ second: nightStart + 1, level: 2 });
        const ada = joinPlayer(night, "ada", 2);
        const character = findCharacter(night.world, ada);
        if (!character) throw new Error("Ada has no character.");
        const authority = requireAuthority(night.world);
        addItem(authority, character, { item: Material.Sulfur, count: 6 });
        //  Marked, so the carried haul cannot bank first.
        addOrSetTrait(authority, ada, CombatMarkTrait, {
            untilSeconds: readUnixSeconds(night.world) + 600,
        });
        addItem(authority, character, { item: Material.Ember, count: 3 });
        giveMaterials(night.world, ada, stake);
        addToPurse(authority, ada, 5);
        ask(night, ada, "ring");
        expect(readSiege(night)?.stage).toBe(SiegeStage.Ready);
        expect(countItem(character, Material.Sulfur)).toBe(6);
        //  The 3 carried pay first, so 3 of the banked stake stay banked.
        expect(readPurse(ada)).toBe(5 + 3);
        expect(countItem(character, Material.Ember)).toBe(0);
        expect(countItem(character, Material.Wood)).toBe(0);
        expect(readStake(night)).toEqual(stake);
    });

    it("comes back but for its kept tenth on a lost night, which pays no pot", async () => {
        const night = await openNight({ second: nightStart + 1, level: 2 });
        const ada = joinPlayer(night, "ada", 2);
        giveMaterials(night.world, ada, stake);
        ask(night, ada, "ring");
        stepPastReady(night);
        //  Her shot lands and the first wave falls, which counts kills and
        //  fills no pot: a held night pays its authored one.
        hitCreature(night, ada);
        killAll(night);
        expect(readSiege(night)?.kills).toBeGreaterThan(0);
        expect(readSiege(night)).not.toHaveProperty("pot");
        //  The shades drain the flame to nothing.
        const siege = night.world.queryFirst(sieges);
        const record = siege?.get(SiegeTrait);
        if (siege && record)
            setTraitForTest(siege, SiegeTrait, { ...record, flame: 0 });
        night.step(1);
        expect(readSiege(night)?.stage).toBe(SiegeStage.Lost);
        night.step(5);
        //  A tenth of each material kept, rounded up.
        expect(readMaterials(night.world, ada)).toMatchObject({
            ...readStakeBack(stake),
        });
        expect(readLantern(night)?.level).toBe(2);
    });

    it("is spent on a held night", async () => {
        const night = await openNight({ second: nightStart + 1, level: 2 });
        const ada = joinPlayer(night, "ada", 1);
        giveMaterials(night.world, ada, stake);
        ask(night, ada, "ring");
        stepPastReady(night);
        holdNight(night, ada);
        expect(readSiege(night)?.stage).toBe(SiegeStage.Held);
        expect(readLantern(night)?.level).toBe(3);
        //  None of the stake back: level 3's drop of 5 embers and the pot.
        expect(readMaterials(night.world, ada)).toMatchObject({
            [Material.Wood]: 0,
            ember: 5 + readHeldPot(3),
        });
    }, 60_000);
});

describe("a full bag at the hold", () => {
    it("banks the drop and the pot in the purse, whatever the bag holds, and owes neither", async () => {
        const stake = readRiseCost(3);
        const night = await openNight({ second: nightStart + 1, level: 2 });
        const ada = joinPlayer(night, "ada", 1);
        const character = findCharacter(night.world, ada);
        if (!character) throw new Error("Ada has no character.");
        giveMaterials(night.world, ada, stake);
        ask(night, ada, "ring");
        //  The stake taken, every slot fills with sulfur.
        const authority = requireAuthority(night.world);
        const sulfur = {
            item: Material.Sulfur,
            count: readMaterialStack(Material.Sulfur),
        };
        for (let slot = 0; slot < 64; slot++)
            if (addItem(authority, character, sulfur) === 0) break;
        stepPastReady(night);
        holdNight(night, ada);
        expect(readSiege(night)?.stage).toBe(SiegeStage.Held);
        expect(readPurse(ada)).toBe(5 + readHeldPot(3));
        expect(readOwed(ada)).toEqual({});
    }, 60_000);
});

describe("the night's record of a player", () => {
    it("keeps the levels whose drop the player has had, so a leave pays none twice", () => {
        const first = createPlayerSaveFixture();
        markDropped(requireAuthority(first.world), first.player, 3);
        markDropped(requireAuthority(first.world), first.player, 4);
        markDropped(requireAuthority(first.world), first.player, 3);
        const next = createPlayerSaveFixture(first.read());
        expect(readDroppedLevels(next.player)).toEqual([3, 4]);
        expect(readDroppedLevels(createPlayerSaveFixture().player)).toEqual([]);
    });

    it.each([
        { version: 1, state: { dropDay: 20_833, owed: { resin: 2 } } },
        {
            version: 2,
            state: { droppedAtSeconds: 1_800_000_000, owed: { resin: 2 } },
        },
        {
            version: 3,
            state: {
                droppedAtSeconds: 1_800_000_000,
                dropped: { resin: 6, ember: 1 },
                owed: { resin: 2 },
            },
        },
    ])(
        "loads a version-$version record's rolling drop as no level paid, keeping what it is owed, once",
        ({ version, state }) => {
            const fresh = createPlayerSaveFixture().read() as {
                kits: Record<string, unknown>;
            };
            const moved = createPlayerSaveFixture({
                ...fresh,
                kits: { ...fresh.kits, "night.rewards": { version, state } },
            });
            expect(readDroppedLevels(moved.player)).toEqual([]);
            expect(readOwed(moved.player)).toEqual({ ember: 2 });
            //  Written back at the version now, and read again unchanged.
            const read = moved.read() as { kits: Record<string, unknown> };
            expect(read.kits["night.rewards"]).toEqual({
                version: rewardsSave.version,
                state: {
                    droppedLevels: [],
                    owed: { ember: 2 },
                    owedItems: {},
                },
            });
            const again = createPlayerSaveFixture(read);
            expect(readOwed(again.player)).toEqual({ ember: 2 });
        },
    );

    it("loads a version-10 record with its helper's thank-you stamps dropped, every other field kept", () => {
        const fresh = createPlayerSaveFixture().read() as {
            kits: Record<string, unknown>;
        };
        const moved = createPlayerSaveFixture({
            ...fresh,
            kits: {
                ...fresh.kits,
                "night.rewards": {
                    version: 10,
                    state: {
                        droppedLevels: [3],
                        owed: { ember: 4 },
                        thanks: [1_900_000_000.0167, 1_900_003_600.5],
                        owedItems: { tonic: 1 },
                    },
                },
            },
        });
        expect(readDroppedLevels(moved.player)).toEqual([3]);
        expect(readOwed(moved.player)).toEqual({ ember: 4 });
        const read = moved.read() as { kits: Record<string, unknown> };
        expect(read.kits["night.rewards"]).toEqual({
            version: rewardsSave.version,
            state: {
                droppedLevels: [3],
                owed: { ember: 4 },
                owedItems: { tonic: 1 },
            },
        });
    });

    //  The shape the published build, the engine's v0.1.0-beta.64, wrote:
    //  `rewardsSave` at version 7 in that tag's `src/night/materials.ts`.
    it("loads a player's record the published build wrote, at version 7, with its stone, the Pine's stamp and its thank-yous gone and wood scaled to current units", () => {
        const fresh = createPlayerSaveFixture().read() as {
            kits: Record<string, unknown>;
        };
        const moved = createPlayerSaveFixture({
            ...fresh,
            kits: {
                ...fresh.kits,
                "night.rewards": {
                    version: 7,
                    state: {
                        droppedLevels: [2, 3],
                        owed: { [Material.Wood]: 4, stone: 3, ember: 12 },
                        thanks: [1_763_000_000.25, 1_763_003_600],
                        pineFullAtSeconds: 1_763_000_500,
                        isRehearsed: true,
                    },
                },
            },
        });
        expect(readDroppedLevels(moved.player)).toEqual([2, 3]);
        expect(readOwed(moved.player)).toEqual({
            [Material.Wood]: 16,
            ember: 12,
        });
        const read = moved.read() as { kits: Record<string, unknown> };
        expect(read.kits["night.rewards"]).toEqual({
            version: rewardsSave.version,
            state: {
                droppedLevels: [2, 3],
                owed: { [Material.Wood]: 16, ember: 12 },
                owedItems: {},
            },
        });
    });

    it("keeps what a full bag could not take, so a room's close loses none of it", () => {
        const first = createPlayerSaveFixture();
        const authority = requireAuthority(first.world);
        oweMaterials(authority, first.player, {
            sulfur: 6,
            [Material.Wood]: 1,
        });
        oweMaterials(authority, first.player, { sulfur: 4 });
        const next = createPlayerSaveFixture(first.read());
        expect(readOwed(next.player)).toEqual({
            sulfur: 10,
            [Material.Wood]: 1,
        });
        expect(readOwed(createPlayerSaveFixture().player)).toEqual({});
    });
});

describe("the breaker", () => {
    it("stops and strikes a defender as far off its wide body as a common would", async () => {
        const night = await openNight({ second: nightStart + 1 });
        const ada = joinPlayer(night, "ada", 1);
        ask(night, ada, "ring");
        stepPastReady(night);
        killAll(night);
        const siege = night.world.queryFirst(sieges);
        const character = findCharacter(night.world, ada);
        if (!siege || !character) throw new Error("No siege or no Ada.");
        standAt(night, character, 14, 0);
        //  1.8 m centre to centre: 0.59 m between the two bodies, inside a
        //  common's blow, and out of it measured from the heavy's centre.
        const breaker = spawn(requireAuthority(night.world), {
            position: [15.8, readGroundHeight(night.world, 15.8, 0), 0],
            traits: [
                ...createShadeTraits(
                    ShadeKind.Breaker,
                    siege.get(SiegeTrait)?.lantern ?? null,
                ),
                createSiegeShadeTrait(siege, 0),
                TargetableTrait,
                ChaseTrait({ speed: 0, reach: 1.8 }),
                HealthTrait({ current: 180, maximum: 180 }),
            ],
        });
        night.step(blowSeconds.heavy.windUp + 0.5);
        //  Its stop clears both bodies, so its approach ring stands
        //  outside them.
        expect(breaker.get(ChaseTrait)?.reach).toBeGreaterThan(
            shadeCapsules[ShadeKind.Breaker].radius + 0.35 + 0.2,
        );
        expect(character.get(HealthTrait)?.current).toBeLessThan(100);
    });
});

describe("a creature's way in", () => {
    it("comes out of the dark for a lantern a ring of walls closes off, to reach its rim", async () => {
        const night = await openNight({ second: nightStart + 1 });
        const authority = requireAuthority(night.world);
        //  Close a 12 m x 12 m ring around (0, 0) from real kit walls so each
        //  wall carries both HomeWallTrait and PieceTrait.
        const ringWalls: readonly [
            isAlongX: boolean,
            line: number,
            from: number,
        ][] = [
            [false, -3, -3],
            [false, -3, -1],
            [false, -3, 1],
            [false, 3, -3],
            [false, 3, -1],
            [false, 3, 1],
            [true, -3, -3],
            [true, -3, -1],
            [true, -3, 1],
            [true, 3, -3],
            [true, 3, -1],
            [true, 3, 1],
        ];
        for (const [isAlongX, line, from] of ringWalls) {
            const { cell, quarterTurns } = readWallAnchor(
                2,
                isAlongX,
                line,
                from,
                0,
            );
            const [cx, , cz] = readPieceCentre({
                piece: HomePiece.Wall,
                cell,
                quarterTurns,
            });
            const ground = readGroundHeight(night.world, cx, cz);
            const level = Math.floor(ground / levelMetres);
            spawn(authority, homePieces[HomePiece.Wall], {
                position: [cx, ground, cz],
                rotation: new Quaternion().setFromAxisAngle(
                    new Vector3(0, 1, 0),
                    (quarterTurns * Math.PI) / 2,
                ),
                traits: [
                    PieceTrait({
                        piece: HomePiece.Wall,
                        x: cell[0],
                        y: level,
                        z: cell[2],
                        quarterTurns,
                        variant: "",
                        placedBy: "ada",
                        isStored: false,
                        storedBy: "",
                    }),
                ],
            });
        }
        const ada = joinPlayer(night, "ada", 1);
        ask(night, ada, "ring");
        endWait(night);
        night.step(2);
        expect(night.world.query(creatures).length).toBeGreaterThan(0);
    });
});

describe("a listed player away at the hold", () => {
    const stake = readRiseCost(3);

    it("is owed the whole pot and the drop on return, as a member who left in the last wave", async () => {
        const night = await openNight({ second: nightStart + 1 });
        const ada = joinPlayer(night, "ada", 1);
        const ben = joinPlayer(night, "ben", 2);
        ringWith(night, ada, [ben]);
        stepPastReady(night);
        let isAway = false;
        quickenReleases(night);
        for (let second = 0; second < 120; second++) {
            endWait(night);
            const siege = readSiege(night);
            if (siege?.stage === SiegeStage.Held) break;
            if (siege && siege.wave === siege.waves && !isAway) {
                removePlayer(night.world, ben);
                isAway = true;
            }
            killAll(night);
            night.step(1);
        }
        expect(readSiege(night)?.stage).toBe(SiegeStage.Held);
        const back = joinPlayer(night, "ben", 2);
        night.step(1 / 60);
        //  A fixture's night lists everyone as a member: the whole pot of
        //  a night of 2, and level 2's drop.
        expect(readMaterials(night.world, back)).toMatchObject({
            ember: 2 + readHeldPot(2),
        });
    }, 60_000);

    it("is owed the pot and the drop on return where the staker was away, and the held rise keeps the stake spent", async () => {
        const night = await openNight({ second: nightStart + 1, level: 2 });
        const ada = joinPlayer(night, "ada", 1);
        giveMaterials(night.world, ada, stake);
        ask(night, ada, "ring");
        stepPastReady(night);
        removePlayer(night.world, ada);
        quickenReleases(night);
        for (let second = 0; second < 120; second++) {
            endWait(night);
            if (readSiege(night)?.stage === SiegeStage.Held) break;
            killAll(night);
            night.step(1);
        }
        expect(readSiege(night)?.stage).toBe(SiegeStage.Held);
        expect(readLantern(night)?.level).toBe(3);
        const back = joinPlayer(night, "ada", 1);
        night.step(1 / 60);
        expect(readMaterials(night.world, back)).toMatchObject({
            [Material.Wood]: 0,
            ember: 5 + readHeldPot(3),
        });
    });

    it("is owed what a full bag cannot take until it has room, its embers banked at once", async () => {
        const night = await openNight({ second: nightStart + 1, level: 2 });
        const ada = joinPlayer(night, "ada", 1);
        giveMaterials(night.world, ada, stake);
        ask(night, ada, "ring");
        stepPastReady(night);
        removePlayer(night.world, ada);
        //  Lost while the staker is away: the stake back less its tenth.
        const siege = night.world.queryFirst(sieges);
        if (!siege) throw new Error("No siege.");
        setTraitForTest(siege, SiegeTrait, { flame: 0 });
        night.step(1);
        expect(readSiege(night)?.stage).toBe(SiegeStage.Lost);
        night.step(5);
        const owed = readStakeBack(stake);
        const back = joinPlayer(night, "ada", 1);
        const character = findCharacter(night.world, back);
        if (!character) throw new Error("Ada has no character.");
        //  Back with every slot full of sulfur.
        const authority = requireAuthority(night.world);
        const sulfur = {
            item: Material.Sulfur,
            count: readMaterialStack(Material.Sulfur),
        };
        for (let slot = 0; slot < 64; slot++)
            if (addItem(authority, character, sulfur) === 0) break;
        night.step(1 / 60);
        //  The embers bank at once; what the bag holds waits for a slot.
        expect(readMaterials(night.world, back)).toMatchObject({
            ember: owed[Material.Ember],
            [Material.Wood]: 0,
        });
        //  One slot freed takes one material whole.
        removeItem(authority, character, sulfur);
        night.step(1 / 60);
        expect(readMaterials(night.world, back)).toMatchObject(owed);
    });
});

describe("a knocked-out defender", () => {
    it("is left lying: a creature beside a solo waiting for the get-up holds round it and strikes nothing", async () => {
        const night = await openNight({ second: nightStart + 1 });
        const ada = joinPlayer(night, "ada", 1);
        ask(night, ada, "ring");
        stepPastReady(night);
        killAll(night);
        const siege = night.world.queryFirst(sieges);
        const character = findCharacter(night.world, ada);
        if (!siege || !character) throw new Error("No siege or no Ada.");
        const authority = requireAuthority(night.world);
        standAt(night, character, 14, 0);
        addOrSetTrait(authority, siege, ApproachSlotsTrait, { count: 0 });
        const ground = readGroundHeight(night.world, 17, 0);
        const shade = spawn(authority, {
            position: [17, ground, 0],
            traits: [
                ShadeTrait({
                    kind: ShadeKind.Shade,
                    lantern: siege.get(SiegeTrait)?.lantern ?? null,
                }),
                createSiegeShadeTrait(siege, 0),
                TargetableTrait,
                ...createClawTraits(commonBite),
                ChaseTrait({ speed: 6.5, reach: 1.4 }),
                HealthTrait({ current: 3, maximum: 3 }),
            ],
        });
        night.step(0.2);
        expect(shade.get(ChaseTrait)?.target).toBe(character);
        dealDamage(authority, character, { amount: 100 });
        night.step(0.2);
        //  The drain is the solo down's cost: the creature keeps to the
        //  body at its stand-off, with no wind-up on it or the lantern.
        expect(character.has(DownedTrait)).toBe(true);
        expect(shade.get(ChaseTrait)?.target).toBe(character);
        expect(shade.has(CastingTrait)).toBe(false);
    });

    it("refuses night orders while down", async () => {
        const night = await openNight({ second: nightStart + 1 });
        const ada = joinPlayer(night, "ada", 1);
        ask(night, ada, "ring");
        stepPastReady(night);
        killAll(night);
        const siege = night.world.queryFirst(sieges);
        const character = findCharacter(night.world, ada);
        if (!siege || !character) throw new Error("No siege or no Ada.");
        const authority = requireAuthority(night.world);
        const record = siege.get(SiegeTrait);
        if (record)
            setTraitForTest(siege, SiegeTrait, { ...record, flame: 50 });
        dealDamage(authority, character, { amount: 100 });
        night.step(1 / 60);
        const orders: Order[] = ["ring", "enrol"];
        for (const order of orders) {
            const id = writeOrder(night, ada, order);
            night.step(1);
            expect(
                findCommandResult(night.world, ada, id),
                order,
            ).toMatchObject({
                reason: "downed",
            });
        }
        expect(readSiege(night)?.flame).toBeLessThanOrEqual(50);
    }, 20_000);
});

function sum(values: readonly number[]) {
    return values.reduce((total, value) => total + value, 0);
}

describe("the first bell's dusk", () => {
    //  Noon on the world's clock, a quarter of an hour from its dusk.
    const noon = dawnSeconds + 300;

    /** Holds the flame of the night's siege full, so the night neither
     *  holds nor falls while a case waits on its clock. */
    function fillFlame(night: NightScene) {
        const siege = night.world.queryFirst(sieges);
        const record = siege?.get(SiegeTrait);
        if (siege && record)
            setTraitForTest(siege, SiegeTrait, { ...record, flame: 100 });
    }

    /** Steps tick by tick for `seconds`, holding the flame full, and
     *  answers the last stage its siege stood at: a night on the world's
     *  clock goes the tick after it settles at its dawn, so its end is
     *  read as it ends. */
    function readEnd(night: NightScene, seconds: number) {
        let stage = readSiege(night)?.stage;
        for (let tick = 0; tick < seconds * 60; tick++) {
            fillFlame(night);
            night.step(1 / 60);
            stage = readSiege(night)?.stage ?? stage;
        }
        return stage;
    }

    /** Moves the Unix clock on to `seconds` past the bell of the night's
     *  first dusk, on its own clock. */
    function jumpToOwn(night: NightScene, seconds: number) {
        const duskAt = readSiege(night)?.duskAtSeconds ?? 0;
        night.jumpUnix(duskAt + seconds - readUnixSeconds(night.world));
    }

    /** Whether the lit land holds `x`, `z` now. */
    function isLit(night: NightScene, x: number, z: number) {
        const clock = readNightClock(night.world);
        if (!clock) throw new Error("The night keeps no clock.");
        return isInLight(readLightField(night.world, clock), x, z);
    }

    it("opens a first bell's night at once at noon, on its own clock, and brings its first wave out of the dark after the first night's card, 19.5 s on", async () => {
        const night = await openNight({ second: noon });
        const ada = joinPlayer(night, "ada", 2);
        expect(ask(night, ada, "ring")?.status).toBe(CommandStatus.Accepted);
        expect(readSiege(night)).toMatchObject({
            stage: SiegeStage.Ready,
            level: 2,
        });
        expect(readSiege(night)?.duskAtSeconds).toBeGreaterThan(0);
        expect(nightCardLeadSeconds).toBe(19.5);
        night.step(nightCardLeadSeconds - 1);
        expect(readSiege(night)?.stage).toBe(SiegeStage.Ready);
        night.step(3);
        expect(readSiege(night)).toMatchObject({
            stage: SiegeStage.Wave,
            wave: 1,
        });
        expect(night.world.query(creatures).length).toBeGreaterThan(0);
        //  The world's clock still stands at its day.
        expect(readNightClock(night.world)?.phase).toBe(NightPhase.Day);
    }, 40_000);

    it("belongs to no night of the world's: its siege carries no night's number, and its lantern's bell mark stays as it was", async () => {
        const night = await openNight({ second: noon });
        const ada = joinPlayer(night, "ada", 2);
        ask(night, ada, "ring");
        expect(readSiege(night)?.night).toBe(ownNight);
        expect(readLantern(night)?.bellNight).toBe(-1);
    });

    it("rings a replay at noon with its own dusk, as every home bell does", async () => {
        const night = await openNight({ second: noon, level: 2 });
        const ada = joinPlayer(night, "ada", 2);
        //  One ember short of the rise to 3, so the bell calls a replay.
        giveMaterials(night.world, ada, { ...readRiseCost(3), ember: 24 });
        expect(ask(night, ada, "ring")?.status).toBe(CommandStatus.Accepted);
        expect(readSiege(night)).toMatchObject({ level: 2, night: ownNight });
        expect(readSiege(night)?.duskAtSeconds).toBeGreaterThan(0);
    });

    it("brings its own dusk to a first bell rung in the bell's window too, so the world's dawn ends none of it", async () => {
        const night = await openNight({ second: nightStart + 1 });
        const ada = joinPlayer(night, "ada", 2);
        ask(night, ada, "ring");
        expect(readSiege(night)?.duskAtSeconds).toBeGreaterThan(0);
        expect(readSiege(night)?.night).toBe(ownNight);
        expect(readLantern(night)?.bellNight).toBe(-1);
    });

    it("lays its dark in a column round the lantern at noon, the lantern's light lit inside it and the day past it", async () => {
        const night = await openNight({ second: noon });
        const ada = joinPlayer(night, "ada", 2);
        ask(night, ada, "ring");
        expect(isLit(night, 0, 0)).toBe(true);
        expect(isLit(night, rim + 10, 0)).toBe(false);
        expect(isLit(night, 0, -(rim + 15))).toBe(false);
        expect(isLit(night, rim + 40, 0)).toBe(true);
    });

    it(
        "runs on past the world's dawn and its own night's 8 minutes, its dark with it, while its waves are fought",
        async () => {
            //  Rung late in the world's night, past the window: the world's
            //  dawn comes 3 minutes on.
            const night = await openNight({ second: nightStart + 300 });
            const ada = joinPlayer(night, "ada", 2);
            expect(ask(night, ada, "ring")?.status).toBe(
                CommandStatus.Accepted,
            );
            expect(readSiege(night)?.duskAtSeconds).toBeGreaterThan(0);
            stepPastReady(night);
            //  Ten seconds past the world's dawn.
            night.moveClock(dawnSeconds + 10);
            jumpToOwn(night, nightSeconds - 300 + dawnSeconds + 10);
            expect(readEnd(night, 1)).toBe(SiegeStage.Wave);
            expect(readNightClock(night.world)?.phase).toBe(NightPhase.Day);
            expect(isLit(night, rim + 10, 0)).toBe(false);
            //  Past its own night's length: no dawn ends it, and only its
            //  last wave's fall holds it.
            jumpToOwn(night, nightSeconds + 10);
            expect(readEnd(night, 1)).toBe(SiegeStage.Wave);
            expect(isLit(night, rim + 10, 0)).toBe(false);
        },
        steppedLimit,
    );

    it("holds a night whose last wave falls past its own night's length, once the settle after it runs", async () => {
        const night = await openNight({ second: nightStart + 300 });
        const ada = joinPlayer(night, "ada", 2);
        ask(night, ada, "ring");
        stepPastReady(night);
        const siege = night.world.queryFirst(sieges);
        if (!siege) throw new Error("No siege.");
        for (const creature of night.world.query(creatures))
            destroy(requireAuthority(night.world), creature);
        setTraitForTest(siege, SiegeTrait, (record) => ({
            ...record,
            stage: SiegeStage.Wave,
            wave: record.waves,
            shadesLeft: 0,
            castersLeft: 0,
            breakersLeft: 0,
            runnersLeft: 0,
            bitersLeft: 0,
        }));
        jumpToOwn(night, nightSeconds + 1);
        night.step(1 / 60);
        expect(readSiege(night)?.stage).toBe(SiegeStage.Gap);
        night.step(heldSettleSeconds + 0.1);
        expect(readSiege(night)?.stage).toBe(SiegeStage.Held);
    });

    it("refuses hard on a night never held, raises the lantern to 2 on a hold at standard, and then rings the night to 2 at hard as a replay", async () => {
        const night = await openNight({ second: noon });
        const ada = joinPlayer(night, "ada", 1);
        expect(ask(night, ada, "ring", NightDifficulty.Hard)).toMatchObject({
            //  The pick of hard is refused, so the start names another night.
            status: CommandStatus.Refused,
            reason: "changed",
        });
        expect(readSiege(night)).toBeUndefined();
        ask(night, ada, "ring");
        stepPastReady(night);
        holdNight(night, ada);
        expect(readSiege(night)?.stage).toBe(SiegeStage.Held);
        expect(readLantern(night)?.level).toBe(2);
        expect(readMaterials(night.world, ada)).toMatchObject({
            ember: 2 + readHeldPot(2),
        });
        //  The column draws back at once, with no dawn hold, and the
        //  siege goes with it.
        night.step(columnLeaveSeconds + 1);
        expect(readSiege(night)).toBeUndefined();
        expect(ask(night, ada, "ring", NightDifficulty.Hard)?.status).toBe(
            CommandStatus.Accepted,
        );
        expect(readSiege(night)).toMatchObject({
            level: 2,
            difficulty: NightDifficulty.Hard,
        });
        expect(readStake(night)).toEqual({});
    }, 60_000);

    it(
        "rings a lost night to level 2 again once its column has drawn back, its lantern lit and no rest on its bell",
        async () => {
            const night = await openNight({ second: noon });
            const ada = joinPlayer(night, "ada", 2);
            ask(night, ada, "ring");
            stepPastReady(night);
            const siege = night.world.queryFirst(sieges);
            const record = siege?.get(SiegeTrait);
            if (siege && record)
                setTraitForTest(siege, SiegeTrait, { ...record, flame: 0 });
            night.step(1 / 60);
            expect(readSiege(night)?.stage).toBe(SiegeStage.Lost);
            expect(isLit(night, 0, 0)).toBe(true);
            expect(readHomeRestLeft(night)).toBe(0);
            night.jumpUnix(columnLeaveSeconds);
            //  A second on, past the commands' rate.
            night.step(1);
            expect(ask(night, ada, "ring")?.status).toBe(
                CommandStatus.Accepted,
            );
            expect(night.world.query(sieges)).toHaveLength(1);
            expect(readSiege(night)).toMatchObject({
                stage: SiegeStage.Ready,
                level: 2,
            });
        },
        steppedLimit,
    );

    it(
        "rests the bell 5 minutes after a lost night to level 4, the lantern's light, claim and home respawn whole, then rings it the same evening",
        async () => {
            const night = await openNight({ second: noon, level: 3 });
            plantFor(night, "ada", ["ada"]);
            const lantern = night.world.queryFirst(lanterns);
            if (!lantern) throw new Error("No lantern.");
            setTestGroup(night.world, lantern, { sparks: [Spark.BandOne] });
            const ada = joinPlayer(night, "ada", 2);
            const stake = readRiseCost(4);
            giveMaterials(night.world, ada, stake);
            ask(night, ada, "ring");
            expect(readSiege(night)?.level).toBe(4);
            stepPastReady(night);
            const siege = night.world.queryFirst(sieges);
            const record = siege?.get(SiegeTrait);
            if (siege && record)
                setTraitForTest(siege, SiegeTrait, { ...record, flame: 0 });
            night.step(1);
            expect(readSiege(night)?.stage).toBe(SiegeStage.Lost);
            expect(readMaterials(night.world, ada)).toMatchObject(
                readStakeBack(stake),
            );
            expect(ask(night, ada, "ring")).toMatchObject({
                status: CommandStatus.Refused,
                reason: "resting",
            });
            //  The dim stops the bell and nothing else.
            expect(readHomeRestLeft(night)).toBeCloseTo(restSeconds, -1);
            expect(isLit(night, 0, 0)).toBe(true);
            expect(
                readClaimLights(night.world).some(
                    (light) => "entity" in light && light.entity === lantern,
                ),
            ).toBe(true);
            expect(readHomeRespawn(night.world, ada)?.position).toMatchObject({
                x: 0,
                z: 0,
            });
            //  The settled siege goes with its column, while the group's
            //  rest holds the bell, a second short of 5 minutes too.
            const endedAt = readSiege(night)?.endedAtSeconds ?? 0;
            night.jumpUnix(endedAt + 6 - readUnixSeconds(night.world));
            expect(readSiege(night)).toBeUndefined();
            expect(ask(night, ada, "ring")).toMatchObject({
                status: CommandStatus.Refused,
                reason: "resting",
            });
            night.jumpUnix(endedAt + 298 - readUnixSeconds(night.world));
            night.step(1);
            expect(ask(night, ada, "ring")).toMatchObject({
                status: CommandStatus.Refused,
                reason: "resting",
            });
            night.jumpUnix(endedAt + 301 - readUnixSeconds(night.world));
            night.step(1);
            expect(readSiege(night)).toBeUndefined();
            expect(ask(night, ada, "ring")?.status).toBe(
                CommandStatus.Accepted,
            );
            //  Short of the rise's materials by the kept tenth, it rings
            //  the replay of level 3.
            expect(readSiege(night)).toMatchObject({
                stage: SiegeStage.Ready,
                level: 3,
            });
        },
        steppedLimit,
    );

    it(
        "refuses a second start in the bell's lead, sent for the night just started by a page that has not seen it yet, and one while the night is fought, and spends no flare",
        async () => {
            const night = await openNight({ second: nightStart - 105 });
            const ada = joinPlayer(night, "ada", 1);
            expect(ask(night, ada, "ring")?.status).toBe(
                CommandStatus.Accepted,
            );
            expect(readSiege(night)?.stage).toBe(SiegeStage.Ready);
            expect(ask(night, ada, "ring")).toMatchObject({
                status: CommandStatus.Refused,
                reason: "not-now",
            });
            stepPastReady(night);
            expect(ask(night, ada, "ring")).toMatchObject({
                status: CommandStatus.Refused,
                reason: "fought",
            });
            expect(readSiege(night)?.flares).toBe(flaresPerNight);
            expect(night.world.query(sieges)).toHaveLength(1);
        },
        steppedLimit,
    );

    it(
        "keeps its waves when the world's night falls during it",
        async () => {
            //  Rung a minute before the world's dusk.
            const night = await openNight({ second: nightStart - 105 });
            const ada = joinPlayer(night, "ada", 1);
            ask(night, ada, "ring");
            expect(readSiege(night)?.duskAtSeconds).toBeGreaterThan(0);
            stepPastReady(night);
            night.moveClock(nightStart + 10);
            expect(readEnd(night, 1)).toBe(SiegeStage.Wave);
            expect(readNightClock(night.world)?.phase).toBe(NightPhase.Night);
            expect(night.world.query(sieges)).toHaveLength(1);
        },
        steppedLimit,
    );
});

describe("a siege at a lantern no route reaches", () => {
    //  The hundred bench's homes 24 and 42 on the forest edge, at its
    //  level, whose posts' floor is the lake's island: a spawn on the
    //  shore searches the whole map and fails, at 4 to 9 ms. A
    //  pass that finds no clear point waits, so the siege searches only as
    //  a wave's creatures come out, never every step.
    it("searches only as a wave's creatures come out, never every step", async () => {
        const posts: [number, number][] = [
            [-1.5, 196.5],
            [19, 232],
        ];
        const night = await openNight({
            second: nightStart,
            map: "forest-edge",
            lanterns: posts,
            level: 11,
        });
        seedRandom(requireAuthority(night.world), 1);
        for (const [index, [x, z]] of posts.entries()) {
            const ringer = joinPlayer(night, `ringer-${index}`, x + 1.5, z, {
                ground: readGroundHeight(night.world, x + 1.5, z),
            });
            ask(night, ringer, "ring");
        }
        night.step(bellLeadSeconds);
        const tick = 1 / readTickRate(night.world);
        const searched: number[] = [];
        for (
            let step = 0;
            step < 120 / tick && (readSiege(night)?.wave ?? 0) <= 1;
            step++
        ) {
            //  Every creature falls as it comes out, so the siege keeps
            //  spawning, as the bench's defended night does.
            for (const creature of night.world.query(creatures))
                dealDamage(requireAuthority(night.world), creature, {
                    amount: 1000,
                });
            night.step(tick);
            if (readSpawnSearches() > 0) searched.push(readSpawnSearches());
        }
        expect(readSiege(night)?.wave).toBeGreaterThan(1);
        //  The home's band, from the arena's wall inward, finds the
        //  island's floor, so creatures come out and fall all along: they
        //  searched on 38 of the first wave's steps, at most 4 a step.
        expect(searched.length).toBeLessThanOrEqual(45);
        expect(Math.max(...searched)).toBeLessThanOrEqual(8);
    }, 120_000);
});
