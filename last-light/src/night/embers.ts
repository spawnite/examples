import { noteEmbersTaken } from "../board/tally";
import {
    addOrSetTrait,
    cosine,
    createQuery,
    defineEvent,
    defineTrait,
    destroy,
    DownedTrait,
    emitEvent,
    findCharacter,
    findCharacterPlayer,
    measureLength,
    randomRange,
    readEach,
    readField,
    readGameSeconds,
    readGameSecondsAfter,
    readPlayerId,
    readPlayers,
    readSecondsUntil,
    Reach,
    removeTrait,
    setTrait,
    sine,
    spawn,
    TransformTrait,
    WhenAbsent,
    type AuthoritativeStep,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import { isInLights, readClaimLights, type ClaimLight } from "../pvp/light";
import { checkLanding, readGroundHeight, SpawnCheck } from "./ground";
import { readNightKnobs } from "./knobs";
import { ashenKinds } from "./shades";
import {
    isAtBuilding,
    isEncounterRunning,
    isRunning,
    noteActive,
    readEncounterLantern,
    readBaseFlame,
    readFallenCreatures,
    readSealedAccounts,
    SiegeStage,
    SiegeTrait,
    type FallenCreature,
    type SiegeAnchor,
} from "./siege";
import { emberHealShare } from "./table";
import { isPineSiege } from "../pine/eventTrait";
import { isInPineFight } from "../pine/reach";

//  A home night's embers lie where the kill fell, until its wave ends: a
//  defender who walks over one heals the flame at once, and the wave's
//  end collects the rest into the lantern, each healing the same. No
//  ember pays: a held night pays its authored pot. The Pine keeps the
//  ward's drops below.
//
//  The ember drops of a ward night (N2-06 to N2-10, M-44): each kill
//  throws its embers 4 to 8 m past the rim on its own bearing from the
//  post; a roster member walks over one with feet outside every ward to
//  carry it, up to three, gun in hand; and crossing back into the light
//  of the lantern whose night dropped them banks them, each restoring
//  flame. A carrier knocked out drops them where they
//  fall, and one who leaves loses them with the character. A drop's life
//  is computed from its stamps, never ticked. Every value is a knob of
//  `src/night/knobs.ts`. The Deep's ember coal is another thing and stays
//  as it is (M-31).

/** An ember drop: the siege whose kill threw it, where it flew from, and
 *  the game seconds it lands at, starts to flash at and goes at. Where it
 *  lands is its transform. Every page near it reads it to draw it. */
export const EmberDropTrait = defineTrait(
    "nightEmberDrop",
    {
        siege: null as Entity | null,
        fromX: 0,
        fromY: 0,
        fromZ: 0,
        landsAtSeconds: 0,
        flashAtSeconds: 0,
        goneAtSeconds: 0,
    },
    {
        entities: ["siege"],
        types: {
            landsAtSeconds: "float64",
            flashAtSeconds: "float64",
            goneAtSeconds: "float64",
        },
    },
);

/** A bench probe that exercises the drop search without taking an ember. */
export const EmberBenchProbeTrait = defineTrait(
    "emberBenchProbe",
    {},
    { reach: Reach.Authority },
);

/** On a player's character carrying embers: the siege they came from and
 *  how many. Not a bag item, so a leave loses them and a knockout drops
 *  them. Every page that holds the character reads it to draw them. */
export const EmberCarryTrait = defineTrait(
    "nightEmberCarry",
    { siege: null as Entity | null, count: 0 },
    { entities: ["siege"], types: { count: "uint8" } },
);

/** A player took an ember drop, at the drop's spot. */
export const EmberTakenEvent = defineEvent(
    "nightEmberTaken",
    () => ({ by: null as Entity | null, x: 0, y: 0, z: 0 }),
    { entities: { by: WhenAbsent.Null } },
);

/** A carrier banked `count` embers into the siege's lantern, from where
 *  the carrier stood, `by` naming the carrier's character; emitted on the
 *  siege, which stands on the post. */
export const EmberBankedEvent = defineEvent(
    "nightEmberBanked",
    () => ({ by: null as Entity | null, count: 0, x: 0, y: 0, z: 0 }),
    { entities: { by: WhenAbsent.Null } },
);

/** An ember drop went out where it lay, its life spent; emitted on its
 *  siege. */
export const EmberOutEvent = defineEvent("nightEmberOut", () => ({
    x: 0,
    y: 0,
    z: 0,
}));

/** Seconds an ember's arc from the body takes at the least and the most,
 *  and the seconds a metre of it adds: estimates, short enough that a
 *  runner never waits on one, long enough to follow. */
const flight = { leastSeconds: 0.4, mostSeconds: 1.2, secondsPerMetre: 0.03 };

/** Seconds an ember's arc over `metres` takes, on the room and a page. */
export const readEmberFlightSeconds = (metres: number) =>
    Math.min(
        Math.max(flight.leastSeconds, metres * flight.secondsPerMetre),
        flight.mostSeconds,
    );
/** Metres apart a dropped pocket's embers lie round the carrier's feet,
 *  so each draws apart. */
const pocketSpread = 0.35;
/** Turns off its bearing, in radians, and steps along it, in metres, a
 *  drop's landing tries in order where its own point is not floor a
 *  route joins to the lantern. */
const landingTurns = [0, 0.12, -0.12, 0.25, -0.25];
const landingSteps = [0, -0.5, 0.5, -1, 1];
/** Landing checks one kill's embers make at the most, together: each is a
 *  route search the step's budget does not count, 0.06 ms on the forest
 *  edge, so a heavy on blocked ground costs at most about 1.5 ms. */
const landingChecksPerKill = 25;

const drops = createQuery(EmberDropTrait, TransformTrait);
const carriers = createQuery(EmberCarryTrait, TransformTrait);

/** The lantern a siege is fought round, of `lanterns`. */
function findAnchor(
    siege: Entity,
    lanterns: readonly SiegeAnchor[],
): SiegeAnchor | undefined {
    const lantern = readEncounterLantern(siege);
    return lantern
        ? lanterns.find(({ entity }) => entity === lantern)
        : undefined;
}

//  Where a drop's landing search ends, the way it is thrown, the last
//  point one kill's search found, and the checks the kill has left,
//  written in place.
const landing = { x: 0, z: 0 };
const heading = { x: 1, z: 0 };
const killLanding = { x: 0, z: 0, isFound: false };
let checksLeft = 0;

/** Writes into `landing` where a drop thrown `pastRim` metres past
 *  `lantern`'s rim along `heading`, a way of length 1, lands: there where
 *  floor a route joins to the lantern, outside every lit ward, else at the
 *  nearest such point the search tries inside the band. With none, or the
 *  kill's checks spent, it lands where its kill's last drop did, else on
 *  its own point unchecked, so a drop never goes missing.
 *  ponytail: that last point may lie on floor no route joins or inside a
 *  neighbour's light, where nobody takes it; a joined-floor query of the
 *  navmesh round the band would lift it. */
function findLanding(
    step: AuthoritativeStep,
    lantern: SiegeAnchor,
    heading: { x: number; z: number },
    pastRim: number,
    band: { minPastRim: number; maxPastRim: number },
) {
    const world = step.world;
    const isEndJoined = (end: { x: number; z: number }) =>
        isAtBuilding(world, end, lantern);
    for (const turn of landingTurns) {
        const wayX = heading.x * cosine(turn) - heading.z * sine(turn);
        const wayZ = heading.x * sine(turn) + heading.z * cosine(turn);
        for (const along of landingSteps) {
            if (checksLeft <= 0) break;
            checksLeft--;
            const out =
                lantern.radius +
                Math.min(
                    Math.max(pastRim + along, band.minPastRim),
                    band.maxPastRim,
                );
            landing.x = lantern.x + wayX * out;
            landing.z = lantern.z + wayZ * out;
            const check = checkLanding(world, {
                x: landing.x,
                z: landing.z,
                to: lantern,
                isEndJoined,
            });
            if (
                check === SpawnCheck.Clear &&
                !isInStepLight(step, landing.x, landing.z)
            ) {
                killLanding.x = landing.x;
                killLanding.z = landing.z;
                killLanding.isFound = true;
                return;
            }
        }
    }
    if (killLanding.isFound) {
        landing.x = killLanding.x;
        landing.z = killLanding.z;
        return;
    }
    landing.x = lantern.x + heading.x * (lantern.radius + pastRim);
    landing.z = lantern.z + heading.z * (lantern.radius + pastRim);
}

//  Every claim's light, read on the embers' step's first ask and kept for
//  the rest of it, so a step reads it once however many landings and
//  runners test it. Nothing the step writes changes a light: a bank
//  writes its siege's flame, never its stage, and a drop or a
//  pocket is no light. Cleared at the step's head, so each step of each
//  world reads its own.
//  Any write in the step that changes a claim's light must clear it.
const stepLights: ClaimLight[] = [];
let isStepLightRead = false;

/** Whether `x`, `z` stands inside a burning claim's light on `step`. */
function isInStepLight(step: AuthoritativeStep, x: number, z: number) {
    if (!isStepLightRead) {
        readClaimLights(step, stepLights);
        isStepLightRead = true;
    }
    return isInLights(stepLights, x, z);
}

/** Spawns one ember drop of `siege` landing at `x`, `z` after `flySeconds`
 *  from `from`, with its whole life ahead of it. */
function spawnDrop(
    step: AuthoritativeStep,
    siege: Entity,
    { x, z }: { x: number; z: number },
    from: { x: number; y: number; z: number },
    flySeconds: number,
) {
    const { embers } = readNightKnobs(step.world);
    const landsAtSeconds = readGameSecondsAfter(step, flySeconds);
    isWalkFresh = false;
    spawn(step, {
        position: [x, readGroundHeight(step.world, x, z), z],
        traits: [
            EmberDropTrait({
                siege,
                fromX: from.x,
                fromY: from.y,
                fromZ: from.z,
                landsAtSeconds,
                flashAtSeconds:
                    landsAtSeconds + embers.lifeSeconds - embers.flashSeconds,
                goneAtSeconds: landsAtSeconds + embers.lifeSeconds,
            }),
        ],
    });
}

/** Lays the Warden's strike embers on the open side of its feet, away
 *  from the trunk and inside its slam. The normal drop and bank take over. */
export function addPineStrikeEmbers(
    step: AuthoritativeStep,
    siege: Entity,
    tree: SiegeAnchor,
    at: { x: number; y: number; z: number },
    { count, reach }: { count: number; reach: number },
) {
    const bearing = Math.atan2(at.z - tree.z, at.x - tree.x);
    for (let index = 0; index < count; index++) {
        const angle = bearing + ((index + 0.5) / count - 0.5) * Math.PI;
        const x = at.x + cosine(angle) * reach;
        const z = at.z + sine(angle) * reach;
        spawnDrop(step, siege, { x, z }, at, readEmberFlightSeconds(reach));
    }
}

/** Whether `siege` is a home night's, whose embers lie where the kill
 *  fell and heal at a touch. */
const isHomeNight = (siege: Entity | null): siege is Entity =>
    !!siege?.has(SiegeTrait) && !isPineSiege(siege);

/** Metres apart a home kill's embers lie round the body, and the seconds
 *  one lies at the most: its wave's end collects it long before. */
export const homeSpread = 0.45;
export const homeLifeSeconds = 600;

/** Lays a home kill's embers round where `body` fell. */
function dropAtBody(
    step: AuthoritativeStep,
    body: FallenCreature,
    count: number,
) {
    for (let index = 0; index < count; index++) {
        const turn = (index / Math.max(count, 1)) * 2 * Math.PI;
        const spread = count > 1 ? homeSpread : 0;
        const x = body.x + cosine(turn) * spread;
        const z = body.z + sine(turn) * spread;
        const landsAtSeconds = readGameSecondsAfter(step, flight.leastSeconds);
        isWalkFresh = false;
        spawn(step, {
            position: [x, readGroundHeight(step.world, x, z), z],
            traits: [
                EmberDropTrait({
                    siege: body.siege,
                    fromX: body.x,
                    fromY: body.y,
                    fromZ: body.z,
                    landsAtSeconds,
                    flashAtSeconds: landsAtSeconds + homeLifeSeconds,
                    goneAtSeconds: landsAtSeconds + homeLifeSeconds,
                }),
            ],
        });
    }
}

/** Throws each ward kill's embers this step: its kind's count, each on
 *  the night's seeded stream 4 to 8 m past the rim on the body's bearing
 *  from the post, wherever the body fell (M-44). A home night's lie where
 *  the body fell. */
function dropKills(step: AuthoritativeStep, lanterns: readonly SiegeAnchor[]) {
    const { embers } = readNightKnobs(step.world);
    for (const body of readFallenCreatures()) {
        if (isHomeNight(body.siege)) {
            dropAtBody(step, body, embers.drops[ashenKinds[body.kind]]);
            continue;
        }
        const lantern = findAnchor(body.siege, lanterns);
        if (!lantern) continue;
        //  The body's bearing from the post; one on the post itself
        //  throws along +x.
        const away = measureLength(body.x - lantern.x, body.z - lantern.z);
        heading.x = away > 0 ? (body.x - lantern.x) / away : 1;
        heading.z = away > 0 ? (body.z - lantern.z) / away : 0;
        const count = embers.drops[ashenKinds[body.kind]];
        checksLeft = landingChecksPerKill;
        killLanding.isFound = false;
        for (let index = 0; index < count; index++) {
            const pastRim = randomRange(
                step,
                embers.minPastRim,
                embers.maxPastRim,
            );
            findLanding(step, lantern, heading, pastRim, embers);
            const flown = measureLength(landing.x - body.x, landing.z - body.z);
            spawnDrop(
                step,
                body.siege,
                landing,
                body,
                readEmberFlightSeconds(flown),
            );
        }
    }
}

//  Scratch, written in place each step.
const ended: Entity[] = [];

/** One drop as the step's walk of the drops read it. */
interface LyingDrop {
    entity: Entity;
    siege: Entity | null;
    x: number;
    y: number;
    z: number;
    landsAtSeconds: number;
    goneAtSeconds: number;
}

//  The drops lying, in the walk's order, read once a step and read again
//  only after a drop is spawned or destroyed here, since a destroy moves
//  the query's last member into its place and a spawn adds one: the cap,
//  the end and the filing each read the order a walk of their own reads.
const lying: LyingDrop[] = [];
let lyingCount = 0;
let isWalkFresh = false;

/** Reads every drop into `lying`, in the walk's order. */
function walkDrops(world: World) {
    lyingCount = 0;
    readEach(world, drops, ([drop, { position }], entity) => {
        const record = (lying[lyingCount] ??= {
            entity,
            siege: null,
            x: 0,
            y: 0,
            z: 0,
            landsAtSeconds: 0,
            goneAtSeconds: 0,
        });
        record.entity = entity;
        record.siege = drop.siege;
        record.x = position.x;
        record.y = position.y;
        record.z = position.z;
        record.landsAtSeconds = drop.landsAtSeconds;
        record.goneAtSeconds = drop.goneAtSeconds;
        lyingCount++;
    });
    isWalkFresh = true;
}

/** Destroys `entity`, a drop, which changes the walk's order. */
function destroyDrop(step: AuthoritativeStep, entity: Entity) {
    isWalkFresh = false;
    destroy(step, entity);
}

/** Puts out the oldest drops while the room holds more than its cap,
 *  over every night, the first to go first, so a crowded room shortens
 *  the oldest drops' lives rather than growing its count. */
function capDrops(step: AuthoritativeStep, cap: number) {
    walkDrops(step.world);
    if (lyingCount <= cap) return;
    const over = lying.slice(0, lyingCount);
    over.sort((first, second) => first.goneAtSeconds - second.goneAtSeconds);
    for (let index = 0; index < lyingCount - cap; index++) {
        const { entity, siege, x, y, z } = over[index];
        if (siege)
            emitEvent(step, EmberOutEvent, { x, y, z }, { entity: siege });
        destroyDrop(step, entity);
    }
}
const outAt: { x: number; y: number; z: number; siege: Entity | null }[] = [];
//  Whether each night is still fought, read once a step.
const isFought = new Map<Entity, boolean>();

/** Takes away each drop whose life is spent, which goes out where it
 *  lay, and each whose night is no longer fought, with every pocket of
 *  such a night. */
function endDrops(step: AuthoritativeStep) {
    ended.length = 0;
    outAt.length = 0;
    isFought.clear();
    if (!isWalkFresh) walkDrops(step.world);
    for (let index = 0; index < lyingCount; index++) {
        const { entity, siege, x, y, z, goneAtSeconds } = lying[index];
        let isOver = !siege?.isAlive();
        if (siege && !isOver) {
            let fought = isFought.get(siege);
            if (fought === undefined) {
                fought = isEncounterRunning(siege);
                isFought.set(siege, fought);
            }
            isOver = !fought;
        }
        if (!isOver && readSecondsUntil(step, goneAtSeconds) > 0) continue;
        ended.push(entity);
        if (!isOver) outAt.push({ x, y, z, siege });
    }
    isFought.clear();
    for (const entity of ended) destroyDrop(step, entity);
    for (const { siege, ...at } of outAt)
        if (siege) emitEvent(step, EmberOutEvent, at, { entity: siege });
    ended.length = 0;
    readEach(step.world, carriers, ([carry], entity) => {
        if (!carry.siege?.isAlive() || !isEncounterRunning(carry.siege))
            ended.push(entity);
    });
    for (const entity of ended) removeTrait(step, entity, EmberCarryTrait);
}

/** Drops the pocket of each carrier knocked out this step where the
 *  carrier lies, each drop with its whole life ahead. */
function dropPockets(step: AuthoritativeStep) {
    ended.length = 0;
    readEach(step.world, carriers, (_, entity) => {
        if (entity.has(DownedTrait)) ended.push(entity);
    });
    for (const character of ended) {
        //  Read before the clear, which ends the pocket's record.
        const siege = character.get(EmberCarryTrait)?.siege ?? null;
        const count = character.get(EmberCarryTrait)?.count ?? 0;
        const at = character.get(TransformTrait)?.position;
        const feet = at ? { x: at.x, y: at.y, z: at.z } : null;
        removeTrait(step, character, EmberCarryTrait);
        if (!siege || !feet) continue;
        for (let index = 0; index < count; index++) {
            const turn = (index / count) * 2 * Math.PI;
            const spread = count > 1 ? pocketSpread : 0;
            spawnDrop(
                step,
                siege,
                {
                    x: feet.x + cosine(turn) * spread,
                    z: feet.z + sine(turn) * spread,
                },
                feet,
                0,
            );
        }
    }
}

/** A landed drop filed by place: its night and its place in the filing,
 *  which breaks a tie of distance as the walk's order does. */
interface FiledDrop {
    entity: Entity;
    siege: Entity;
    x: number;
    z: number;
    order: number;
}

/** One drop a player reaches, with what orders it among the rest. */
interface ReachedDrop {
    entity: Entity;
    siege: Entity;
    away: number;
    night: number;
    order: number;
}

//  The drops one player reaches, their records pooled; every landed drop,
//  filed once a step in cells of `cellMetres` by where it lies; and the
//  nights each account defends.
const reached: ReachedDrop[] = [];
let reachedCount = 0;
const cellMetres = 2;
const filed = new Map<number, FiledDrop[]>();
const spareLists: FiledDrop[][] = [];
const filedRecords: FiledDrop[] = [];
const runners = new Map<string, Entity[]>();
const spareSieges: Entity[][] = [];
const sieges = createQuery(SiegeTrait);
//  The drops taken this step, so two runners never take one.
const taken = new Set<Entity>();

/** The key of the cell that holds `x`, `z`. */
const readCellKey = (cellX: number, cellZ: number) =>
    (cellX + 0x8000) * 0x10000 + (cellZ + 0x8000);

/** Files every landed drop by the cell it lies in, in the walk's order,
 *  so a runner reads only the drops round its feet. */
function fileDrops(world: World, now: number) {
    for (const list of filed.values()) {
        list.length = 0;
        spareLists.push(list);
    }
    filed.clear();
    if (!isWalkFresh) walkDrops(world);
    let order = 0;
    for (let index = 0; index < lyingCount; index++) {
        const { entity, siege, x, z, landsAtSeconds } = lying[index];
        if (!siege || now < landsAtSeconds) continue;
        const key = readCellKey(
            Math.floor(x / cellMetres),
            Math.floor(z / cellMetres),
        );
        let list = filed.get(key);
        if (!list) {
            list = spareLists.pop() ?? [];
            filed.set(key, list);
        }
        const record = (filedRecords[order] ??= {
            entity,
            siege,
            x,
            z,
            order,
        });
        record.entity = entity;
        record.siege = siege;
        record.x = x;
        record.z = z;
        record.order = order++;
        list.push(record);
    }
}

/** Whether `first` comes before `second`: the nearer, then the earlier of
 *  the player's nights, then the earlier filed, the order a test of every
 *  drop of each night in turn gives. */
const isBefore = (first: ReachedDrop, second: ReachedDrop) =>
    first.away !== second.away
        ? first.away < second.away
        : first.night !== second.night
          ? first.night < second.night
          : first.order < second.order;

/** Writes into `reached` the landed drops of `nights` within `reach` of
 *  `feet`, nearest first, and answers how many. Reads the cells round the
 *  feet, a cell wider each way than the reach needs. */
function findReached(
    nights: readonly Entity[],
    feet: { x: number; z: number },
    reach: number,
) {
    reachedCount = 0;
    const fromX = Math.floor((feet.x - reach) / cellMetres) - 1;
    const toX = Math.floor((feet.x + reach) / cellMetres) + 1;
    const fromZ = Math.floor((feet.z - reach) / cellMetres) - 1;
    const toZ = Math.floor((feet.z + reach) / cellMetres) + 1;
    for (let cellX = fromX; cellX <= toX; cellX++)
        for (let cellZ = fromZ; cellZ <= toZ; cellZ++) {
            const list = filed.get(readCellKey(cellX, cellZ));
            if (!list) continue;
            for (const { entity, siege, x, z, order } of list) {
                const night = nights.indexOf(siege);
                if (night < 0) continue;
                const away = measureLength(x - feet.x, z - feet.z);
                if (away > reach) continue;
                const record = (reached[reachedCount] ??= {
                    entity,
                    siege,
                    away,
                    night,
                    order,
                });
                record.entity = entity;
                record.siege = siege;
                record.away = away;
                record.night = night;
                record.order = order;
                reachedCount++;
            }
        }
    //  Nearest first, by insertion: a player reaches a few at the most.
    for (let index = 1; index < reachedCount; index++)
        for (
            let back = index;
            back > 0 && isBefore(reached[back], reached[back - 1]);
            back--
        ) {
            const swap = reached[back];
            reached[back] = reached[back - 1];
            reached[back - 1] = swap;
        }
    return reachedCount;
}

/** Files the running ward nights each account defends into `runners`. */
function gatherRunners(world: World) {
    for (const list of runners.values()) {
        list.length = 0;
        spareSieges.push(list);
    }
    runners.clear();
    readEach(world, sieges, (_records, siege) => {
        if (!isRunning(siege)) return;
        if (isPineSiege(siege)) {
            for (const player of readPlayers(world)) {
                const character = findCharacter(world, player);
                if (character && isInPineFight(siege, character))
                    fileRunner(readPlayerId(player), siege);
            }
        } else {
            for (const account of readSealedAccounts(siege))
                fileRunner(account, siege);
        }
    });
}

/** Files `siege` among the nights `account` runs embers for. */
function fileRunner(account: string, siege: Entity) {
    let nights = runners.get(account);
    if (!nights) {
        nights = spareSieges.pop() ?? [];
        runners.set(account, nights);
    }
    nights.push(siege);
}

/** A defender in the Pine's fight can take embers in the light or out.
 *  A carrier in the fight banks them at the tree's light. Home embers
 *  still restore flame as soon as a listed defender touches them. */
function takeAndBank(
    step: AuthoritativeStep,
    lanterns: readonly SiegeAnchor[],
) {
    const world = step.world;
    const { embers } = readNightKnobs(world);
    const now = readGameSeconds(step);
    //  A Pine carrier banks while in its fight.
    ended.length = 0;
    readEach(world, carriers, ([carry, { position }], character) => {
        if (!carry.siege || carry.count <= 0 || character.has(DownedTrait))
            return;
        if (isPineSiege(carry.siege) && !isInPineFight(carry.siege, character))
            return;
        const lantern = findAnchor(carry.siege, lanterns);
        if (lantern && isInLights([lantern], position.x, position.z))
            ended.push(character);
    });
    for (const character of ended) {
        const player = findCharacterPlayer(world, character);
        if (player) bank(step, { character, account: readPlayerId(player) });
    }
    //  With no drop landed, no player reaches one: the nights each
    //  account runs go unread.
    fileDrops(world, now);
    if (filed.size === 0) return;
    gatherRunners(world);
    if (runners.size === 0) return;
    taken.clear();
    for (const player of readPlayers(world)) {
        //  The cheapest test first: most of a world's players run for no
        //  ward night.
        const account: string = readPlayerId(player);
        const nights = runners.get(account);
        if (!nights) continue;
        const character = findCharacter(world, player);
        const feet = character?.get(TransformTrait)?.position;
        if (!character || !feet || character.has(DownedTrait)) continue;
        const carry = character.get(EmberCarryTrait);
        let found = findReached(nights, feet, embers.pickupReach);
        if (found === 0) continue;
        //  A home night's ember heals at a touch, whatever the bag carries.
        found = healTouched(step, character, account, found);
        if (found === 0) continue;
        if ((carry?.count ?? 0) >= embers.carry) continue;
        let siege = carry?.siege ?? null;
        let count = carry?.count ?? 0;
        for (let index = 0; index < found; index++) {
            const drop = reached[index];
            if (count >= embers.carry) break;
            if (siege && drop.siege !== siege) continue;
            if (drop.entity.has(EmberBenchProbeTrait) || taken.has(drop.entity))
                continue;
            taken.add(drop.entity);
            siege = drop.siege;
            count++;
            const at = drop.entity.get(TransformTrait)?.position;
            if (at)
                emitEvent(
                    step,
                    EmberTakenEvent,
                    { by: character, x: at.x, y: at.y, z: at.z },
                    { entity: character },
                );
            destroyDrop(step, drop.entity);
        }
        if (siege && count !== (carry?.count ?? 0))
            addOrSetTrait(step, character, EmberCarryTrait, { siege, count });
    }
}

/** Heals the flame of each home night whose drop of `reached`'s first
 *  `found` `character` stands over, each drop once, and answers how many
 *  of the rest, the Pine's, stay for the carry, kept at
 *  the head of `reached`. */
function healTouched(
    step: AuthoritativeStep,
    character: Entity,
    account: string,
    found: number,
) {
    let kept = 0;
    for (let index = 0; index < found; index++) {
        const drop = reached[index];
        if (!isHomeNight(drop.siege)) {
            reached[index] = reached[kept];
            reached[kept++] = drop;
            continue;
        }
        if (taken.has(drop.entity)) continue;
        taken.add(drop.entity);
        const at = drop.entity.get(TransformTrait)?.position;
        if (at)
            emitEvent(
                step,
                EmberTakenEvent,
                { by: character, x: at.x, y: at.y, z: at.z },
                { entity: character },
            );
        destroyDrop(step, drop.entity);
        healFlame(step, drop.siege, 1, account);
        emitBank(step, { siege: drop.siege, character, count: 1 });
    }
    return kept;
}

/** Heals `siege`'s flame by `count` embers' share of its full flame, up to
 *  full; `account`, where a defender took them, counts active in the wave
 *  and on the board. */
function healFlame(
    step: AuthoritativeStep,
    siege: Entity,
    count: number,
    account: string | null,
) {
    const record = siege.get(SiegeTrait);
    if (!record || count === 0) return;
    const perEmber = readBaseFlame(record) * emberHealShare;
    setTrait(step, siege, SiegeTrait, {
        ...record,
        flame: Math.min(record.flame + count * perEmber, record.fullFlame),
    });
    if (!account) return;
    noteActive(step, siege, account);
    noteEmbersTaken(step, siege, account, count);
}

//  The home drops a wave's end collects, by siege.
const collected = new Map<Entity, number>();

/** Collects every drop lying for a home night whose wave has ended, a gap
 *  or a held night: each flies into the lantern from where it lay,
 *  healing the flame as a touch does. */
function collectWaveEnds(step: AuthoritativeStep) {
    if (!isWalkFresh) walkDrops(step.world);
    ended.length = 0;
    collected.clear();
    for (let index = 0; index < lyingCount; index++) {
        const { entity, siege, x, y, z } = lying[index];
        if (!isHomeNight(siege)) continue;
        const stage = readField(siege, SiegeTrait, "stage");
        if (stage !== SiegeStage.Gap && stage !== SiegeStage.Held) continue;
        ended.push(entity);
        collected.set(siege, (collected.get(siege) ?? 0) + 1);
        emitEvent(
            step,
            EmberBankedEvent,
            { by: null, count: 1, x, y, z },
            { entity: siege },
        );
    }
    for (const entity of ended) destroyDrop(step, entity);
    for (const [siege, count] of collected) healFlame(step, siege, count, null);
}

/** What `bank` reads beside the step. */
interface Carrier {
    character: Entity;
    account: string;
}

/** What `countRestoringEmbers` reads. */
export interface RestoringEmbersOptions {
    count: number;
    /** The flame before the bank, and its full measure. */
    flame: number;
    fullFlame: number;
    /** The flame one ember restores. */
    perEmber: number;
}

/** R2-7: how many of `count` embers banked at once restore flame, the
 *  Pine board's count: each until the flame is full, none into a full
 *  flame. A home night counts every ember picked up instead. */
export function countRestoringEmbers({
    count,
    flame,
    fullFlame,
    perEmber,
}: RestoringEmbersOptions) {
    const room = fullFlame - flame;
    if (!(room > 0) || !(perEmber > 0)) return 0;
    return Math.min(count, Math.ceil(room / perEmber));
}

/** Banks `character`'s pocket into its night: each ember restores the
 *  ember's flame up to the full flame, and the carrier
 *  counts active in the wave (N2-06, N2-21, N2-23). */
function bank(step: AuthoritativeStep, { character, account }: Carrier) {
    //  Read before the clear, which ends the pocket's record.
    const siege = character.get(EmberCarryTrait)?.siege ?? null;
    const count = character.get(EmberCarryTrait)?.count ?? 0;
    removeTrait(step, character, EmberCarryTrait);
    const record = siege?.get(SiegeTrait);
    if (!siege || !record || count === 0) return;
    const { embers } = readNightKnobs(step.world);
    setTrait(step, siege, SiegeTrait, {
        ...record,
        flame: Math.min(record.flame + count * embers.flame, record.fullFlame),
    });
    noteActive(step, siege, account);
    noteEmbersTaken(
        step,
        siege,
        account,
        countRestoringEmbers({
            count,
            flame: record.flame,
            fullFlame: record.fullFlame,
            perEmber: embers.flame,
        }),
    );
    emitBank(step, { siege, character, count });
}

/** Emits `character`'s bank of `count` embers into `siege`'s lantern, from
 *  where the carrier stands. */
function emitBank(
    step: AuthoritativeStep,
    {
        siege,
        character,
        count,
    }: { siege: Entity; character: Entity; count: number },
) {
    const feet = character.get(TransformTrait)?.position;
    emitEvent(
        step,
        EmberBankedEvent,
        {
            by: character,
            count,
            x: feet?.x ?? 0,
            y: feet?.y ?? 0,
            z: feet?.z ?? 0,
        },
        { entity: siege },
    );
}

/** The ember drops' step, after the sieges counted this step's kills:
 *  each ward kill throws its embers, a spent drop goes out, a knocked-out
 *  carrier's pocket falls, the drops in reach are taken and the pockets
 *  carried home are banked. Nothing runs on a night with no ward. */
export function tendEmbers(
    step: AuthoritativeStep,
    lanterns: readonly SiegeAnchor[],
) {
    isStepLightRead = false;
    isWalkFresh = false;
    dropKills(step, lanterns);
    if (!step.world.queryFirst(drops) && !step.world.queryFirst(carriers))
        return;
    capDrops(step, readNightKnobs(step.world).embers.roomCap);
    //  Before the end, which puts out a held night's drops unpaid.
    collectWaveEnds(step);
    endDrops(step);
    dropPockets(step);
    takeAndBank(step, lanterns);
}
