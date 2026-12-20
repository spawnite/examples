import {
    createQuery,
    core,
    definePlugin,
    definePrefab,
    defineSystem,
    defineTrait,
    findEntity,
    pageAction,
    Phase,
    setTrait,
    readUnixSeconds,
    type AuthoritativeStep,
    type Entity,
    type World,
    type TraitRecord,
    Relevance,
} from "@spawnite/engine/core";
import { behaviours } from "@spawnite/engine/behaviours";
import { characters } from "@spawnite/engine/characters";
import { abilities } from "@spawnite/engine/abilities";
import { weapons } from "@spawnite/engine/weapons";
import { noteClawRests } from "./claw";
import {
    cycleSeconds,
    keepNightClock,
    NightPhase,
    nightSeconds,
    readNightClock,
    readSecondsToBell,
    readWardClock,
    WallClockTrait,
    type NightClock,
} from "./clock";
import {
    readDayRadius,
    type LightCircle,
    type LampLight,
    type LightField,
} from "./dark";
import { readFirstDusks, type FirstDusk } from "./firstDusk";
import { readLanternLights, type LanternLight } from "./lanterns";
import { rewardsSave } from "./materials";
import {
    nightCommands,
    admitBellWaits,
    refuseOrders,
    takeOrders,
} from "./orders";
import {
    advanceSieges,
    noteSiegeStrikes,
    markHeldNights,
    gatherWards,
    startSieges,
    tendCreatures,
    readSiegeSpeed,
} from "./siege";
import { removeOrphanCards } from "./list";
import { tendSetups } from "./setup";
import { keepNightPays } from "./pay";
import { returnListed } from "./returns";
import { readNightKnobs } from "./knobs";
import { readPineAliveCap } from "./table";
import { holdArena, steerArena } from "./arena";
import { tendNightDowns } from "./downs";
import {
    advancePine,
    finishPineAfterProjectiles,
    openDuePineWave,
    readPineAnchors,
} from "../pine/event";
import { settlePine } from "../pine/settle";
import { owedNightHelpSave, playerCountsSave } from "../board/playerCounts";
import type { SiegeAnchor } from "./siege";
import {
    ledgerSave,
    resumeIdleFuel,
    settleNights,
    settleRestarts,
} from "./settlement";
import { keepResultAudiences } from "./result";
import { startSpawnSearches } from "./ground";
import { keepNightLights, readCarriedLamps } from "./light";
import {
    advanceDeep,
    deepBudget,
    holdNoticing,
    readDeepShadeSpeed,
    type DeepBudget,
} from "../deep/population";
import { releaseShadeDraw } from "../creatures/anchors";
import {
    flinchShades,
    keepCommonStride,
    slowCommons,
} from "../creatures/flinch";
import { isKindBlowShown } from "../weapons/rules";
import { lungeOnRelease, pressTells, stepCommonBeats } from "./beat";
import { holdOutsideWards, noteWardStarts } from "./ward";
import { tendEmbers } from "./embers";
import { readClaimLights, type ClaimLight } from "../pvp/light";
import { addTellClock, settleTellClocks, paceShades } from "./shades";

//  The night: the cycle on the world's day clock, the pour, and the shades
//  that gather at every lantern's edge. A scene has a night where it
//  places the night's entity, `<Entity prefab={nightPrefab} />`, as the
//  engine's lairs keep the prowlers to their scene, so a lobby or a menu
//  never sees one.

/** The night's state, on its one entity: how many nights have fallen, and
 *  the phase the last step stood in. Pages read the phase from the clock
 *  themselves; the number says which night a bell was rung on. */
export const NightTrait = defineTrait("night", {
    number: 0,
    phase: NightPhase.Day,
});

/** The number of the night a bell calls now, `record`'s night count at
 *  `clock`: on a ward night rung in the dusk, the coming night's, since
 *  the count turns only at the nightfall. */
export const readBellNumber = (
    record: Pick<TraitRecord<typeof NightTrait>, "number">,
    clock: NightClock,
) => (clock.phase === NightPhase.Dusk ? record.number + 1 : record.number);

/** The number of the night a bell calls now, as `readBellNumber` reads it
 *  from the night's entity; undefined where the scene has no night. On the
 *  room or a page. */
export function readBellNight(world: World): number | undefined {
    const record = world.queryFirst(nights)?.get(NightTrait);
    const clock = readNightClock(world);
    return record && clock ? readBellNumber(record, clock) : undefined;
}

/** The world's clock with the bell's window through the dusk. On the
 *  room or a page. */
export function readBellClock(world: World): NightClock | undefined {
    const clock = readNightClock(world);
    return clock ? readWardClock(clock) : clock;
}

/** Seconds until the bell's window opens on the world's clock, by its
 *  night's rule, 0 while it is open; null where the scene has no night.
 *  On the room or a page. */
export function readBellOpensIn(world: World): number | null {
    const clock = readNightClock(world);
    if (!clock) return null;
    return readSecondsToBell(clock);
}

/** The night's entity a scene places. On every page whatever the
 *  distance, since a page draws the night's sky, dark and shades from it. */
export const nightPrefab = definePrefab("night", {
    traits: [NightTrait],
    relevance: Relevance.Always,
});

const nights = createQuery(NightTrait);
//  Written in place each step.
const lanterns: LanternLight[] = [];
const fieldLanterns: LanternLight[] = [];
const pineAnchors: SiegeAnchor[] = [];
const anchors: SiegeAnchor[] = [];

/** Reads into `anchors` this step's lanterns and the Pine's anchor. */
function readAnchors(world: World, lanterns: readonly LanternLight[]) {
    anchors.length = 0;
    for (const lantern of lanterns) anchors.push(lantern);
    for (const anchor of readPineAnchors(world, pineAnchors))
        anchors.push(anchor);
}
const claimLights: ClaimLight[] = [];
const spawnClaimLights: ClaimLight[] = [];
const lights: LightCircle[] = [];
const lamps: LampLight[] = [];
const dusks: FirstDusk[] = [];
const field: LightField = {
    lights,
    lamps,
    darks: dusks,
    dayRadius: 0,
};

/** The lit land at `clock`, from the lanterns' lights and each first
 *  bell's column of dark, written in place: read it before the next
 *  call. */
export function readLightField(world: World, clock: NightClock): LightField {
    readLanternLights(world, fieldLanterns);
    lights.length = 0;
    for (const lantern of fieldLanterns)
        if (lantern.isLit) lights.push(lantern);
    readCarriedLamps(world, lamps);
    readFirstDusks(world, dusks);
    field.dayRadius = readDayRadius(clock);
    return field;
}

const wallClocks = createQuery(WallClockTrait);

/** The number of the night that last fell by `unixSeconds` on the wall's
 *  cycle: nights since the Unix epoch, the same in every room, so a
 *  restart neither counts again from one nor rings a bell twice. */
export function readWallNight(unixSeconds: number) {
    return (
        Math.floor(
            (unixSeconds - (cycleSeconds - nightSeconds)) / cycleSeconds,
        ) + 1
    );
}

/** Counts each night as it falls and keeps the phase the step stands in: on
 *  the wall's cycle, the wall's night; on a scene's own clock, from one. */
function turnNight(step: AuthoritativeStep, night: Entity, clock: NightClock) {
    const record = night.get(NightTrait);
    if (!record) return;
    const isTurned =
        record.phase !== clock.phase && clock.phase === NightPhase.Night;
    const number = findEntity(step.world, wallClocks)
        ? readWallNight(readUnixSeconds(step))
        : record.number + (isTurned ? 1 : 0);
    if (record.phase === clock.phase && record.number === number) return;
    setTrait(step, night, NightTrait, { number, phase: clock.phase });
}

/** The night's whole step, in order: the cycle, the pour's field, the
 *  players' orders, the sieges, their settlements and their creatures,
 *  the watchers, the Deep's own shades and every shade's
 *  pace. */
function advanceNight(step: AuthoritativeStep, budget: DeepBudget) {
    const world = step.world;
    const night = findEntity(world, nights);
    const worldClock = night && readNightClock(world);
    if (!night || !worldClock) {
        refuseOrders(step);
        return;
    }
    startSpawnSearches();
    turnNight(step, night, worldClock);
    const number = night.get(NightTrait)?.number ?? 0;
    //  The night a bell calls, and whose siege an order looks up.
    const bellNumber = readBellNumber({ number }, worldClock);
    const clock = readWardClock(worldClock);
    //  Before the light's snapshot, so a lantern a restart left paused reads
    //  its fuel as it stands from the first step.
    resumeIdleFuel(step);
    const field = readLightField(world, clock);
    //  Before the orders and the bells: a night a restart left is settled,
    //  and tonight's ended nights stand again, so none rings twice.
    settleRestarts(
        step,
        { number, isNight: clock.phase === NightPhase.Night },
        fieldLanterns,
    );
    //  A Pine whose gather is over opens before the step's rings, so none
    //  of them starts a night beside its first wave.
    openDuePineWave(step);
    takeOrders(step, bellNumber, fieldLanterns);
    removeOrphanCards(step);
    tendSetups(step, fieldLanterns);
    //  A freed place is offered to the ring the room's bound held.
    admitBellWaits(step, bellNumber, fieldLanterns);
    //  Read again: an order may have rung a bell.
    let currentLanterns = readLanternLights(world, lanterns);
    if (startSieges(step, clock, bellNumber, currentLanterns)) {
        readLightField(world, clock);
        currentLanterns = fieldLanterns;
    }
    //  Before any blow, a siege's or the Deep's.
    settleTellClocks(step);
    //  A ward night's spawns refuse every ward's light, this step's, so a
    //  room continued into a wave reads them on its first step.
    gatherWards(readClaimLights(step, spawnClaimLights));
    // Hits must reach the board before an ending Pine clears its creatures.
    noteSiegeStrikes(step);
    //  Its step before the nights', so its count of kills is the siege's.
    advancePine(step, {
        field,
        aliveCap: readPineAliveCap(readNightKnobs(world)),
    });
    advanceSieges(step, clock, currentLanterns, field);
    settlePine(step);
    //  A listed player back in a new character stands at the lantern,
    //  down in the waves, before the downs read who lies there.
    returnListed(step);
    //  After the waves' ends, before the embers' collection.
    tendNightDowns(step);
    //  The lanterns and the Pine's anchor, which the embers and the
    //  creatures find their siege's anchor among.
    readAnchors(world, currentLanterns);
    //  After the kills are counted, before an ended night is settled.
    tendEmbers(step, anchors);
    settleNights(step, currentLanterns);
    keepNightPays(step);
    //  After the settlement writes a night's result, so it reaches its
    //  listed players in the same step.
    keepResultAudiences(step);
    //  A ward is every claim's light, the road posts' with the lanterns',
    //  as the ward's hit rule reads it; read only on a ward night.
    readClaimLights(step, claimLights);
    tendCreatures(step, anchors, claimLights);
    //  After every kill, burst and removal of the step, so a checkpoint
    //  after it saves a hold however the last creature went.
    markHeldNights(step);
    keepNightLights(
        step,
        night,
        currentLanterns,
        (lantern) => lantern.isLit,
        field.dayRadius,
    );
    advanceDeep(step, field, clock, budget);
    const { commonSpeed } = readNightKnobs(step.world);
    paceShades(step, readDeepShadeSpeed, (entity) =>
        readSiegeSpeed(entity, commonSpeed),
    );
    //  A hit's flinch first, so the beat picks no common it flinches this
    //  tick. After the hunts and the pace, before a notice's hold stands a
    //  common still over the beat's speed.
    flinchShades(step, isKindBlowShown);
    stepCommonBeats(step);
    holdNoticing(step);
    slowCommons(step);
}

//  Apart from the night's step, which runs only in a scene with nights, so
//  every Landscape of the game opens on the wall clock.
const keepNightClockSystem = defineSystem({
    name: "keepNightClock",
    phase: Phase.Rules,
    description:
        "Runs the day clock as the night's 28-minute cycle, from the second the wall clock stands at in it.",
    run: keepNightClock,
});

/** The night's settings. */
export interface NightOptions {
    /** The Deep's ceilings of camps per band and its refill: the game's
     *  `deepBudget` where left out. */
    deep?: DeepBudget;
}

/** The night: list it in the game's plugins, and place `nightPrefab` in a
 *  scene that has nights. */
export const night = definePlugin((options: NightOptions = {}) => ({
    name: "night",
    options: { ...options },
    description:
        "The 28-minute day and night, the dark's pour at dusk, the shades at every lantern's edge, and the siege a lantern's bell calls.",
    commands: nightCommands,
    actions: {
        result: pageAction({
            keys: ["KeyG"],
            //  Drawn only while the result can reopen, as `useAction` in
            //  src/hud/DayTrack.tsx enables it.
            touch: { label: "Result" },
            description: "Reopens the last held night's result.",
        }),
    },
    onEntityDestroy: ({ entity }) => releaseShadeDraw(entity),
    onCharacterSpawn: ({ writer, character }) =>
        addTellClock(writer, character),
    saves: {
        rewards: rewardsSave,
        ledger: ledgerSave,
        counts: playerCountsSave,
        owedNightHelp: owedNightHelpSave,
    },
    systems: [
        keepNightClockSystem,
        //  Every creature's rest after a blow, for the pages, on the tick
        //  the engine's cast released it, in any scene.
        defineSystem({
            name: "noteClawRests",
            phase: Phase.Rules,
            after: [abilities.systems.cast],
            description:
                "Writes each creature's rest after its claw's blow where every page reads it.",
            run: noteClawRests,
        }),
        //  On the engine's released bites alone, so a tell a hit or
        //  anything else cancelled never lunges, on the release's own tick.
        defineSystem({
            name: "lungeCommons",
            phase: Phase.Rules,
            after: [abilities.systems.cast],
            description:
                "Lunges each common on the beat at its player on the tick the engine released its bite.",
            run: lungeOnRelease,
        }),
        //  Over the chase's stand, before the engine's cast judges a
        //  release.
        defineSystem({
            name: "pressTells",
            phase: Phase.Rules,
            after: [behaviours.systems.chase],
            description:
                "Walks each telling common on along the way it faces, up to its coil.",
            run: pressTells,
        }),
        defineSystem({
            name: "advanceNight",
            phase: Phase.Rules,
            //  After the clock, so a room's first step reads the wall's
            //  hour and not the Landscape's opening one, which counted a
            //  night and brought the watchers out for a tick by day.
            after: [keepNightClockSystem],
            //  Before the reap, so a creature a hit killed still stands when
            //  the hit's event is read and its ember counted; and before
            //  the engine's cast, so a flinch or a leash that cancels a
            //  wind-up wins on its release tick.
            before: [
                behaviours.systems.chase,
                behaviours.systems.reapDead,
                abilities.systems.cast,
            ],
            answers: [
                "start",
                "putIn",
                "takeBack",
                "pickNight",
                "enrol",
                "dismiss",
                "openNight",
                "stopWaiting",
            ],
            description:
                "Counts the nights, pours the dark, answers the players' orders, runs each siege's waves and creatures, settles each night that ended, keeps the Deep's shades round its players and hunts with them.",
            run: (step) => advanceNight(step, options.deep ?? deepBudget),
        }),
        defineSystem({
            name: "keepCommonStride",
            phase: Phase.Rules,
            //  The room writes every hit play before it reaps the dead.
            after: [behaviours.systems.reapDead],
            description: "Keeps a common walking through an ordinary hit.",
            run: keepCommonStride,
        }),
        defineSystem({
            name: "finishPineAfterProjectiles",
            phase: Phase.Rules,
            after: [weapons.systems.flyProjectiles],
            description:
                "Settles the Pine where a projectile fells its last wave's last creature, and keeps falls on its final step.",
            run: finishPineAfterProjectiles,
        }),
        defineSystem({
            name: "noteWardStarts",
            phase: Phase.Physics,
            before: [characters.systems.npcMovement],
            description:
                "Notes where each ward night's creature stands before the creatures' move.",
            run: noteWardStarts,
        }),
        defineSystem({
            name: "holdOutsideWards",
            phase: Phase.Physics,
            //  After the physics too, so a shove from the crowd that
            //  settles a creature over the rim is held as well.
            after: [characters.systems.npcMovement, core.systems.physics],
            description:
                "Stands each ward night's creature that crossed into a claim's light, a lantern's or a road post's, back at its rim, walking round toward its target, and walks out one a light lit round.",
            run: (step) => holdOutsideWards(step),
        }),
        //  The home night's arena, on the player's page and the room alike:
        //  a move into its wall stops at the wall, and a character on the
        //  wrong side after the move is stood back.
        defineSystem({
            name: "steerArena",
            phase: Phase.Physics,
            predicted: true,
            before: [characters.systems.movement, core.systems.physics],
            description:
                "Takes out of each home night's held character's move the part that would cross its arena's wall, so the move stops at the wall.",
            run: steerArena,
        }),
        defineSystem({
            name: "holdArena",
            phase: Phase.Physics,
            predicted: true,
            after: [characters.systems.movement],
            before: [core.systems.physics],
            description:
                "Stands each defender of a home night who crossed out of its arena back at the wall, and each player the night does not admit back outside it.",
            run: holdArena,
        }),
    ],
}));
