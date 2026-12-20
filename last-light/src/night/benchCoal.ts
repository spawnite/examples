import {
    createQuery,
    dumpKey,
    hashNumbers,
    HealthTrait,
    InteractChoiceTrait,
    InteractTrait,
    measureLength,
    readEach,
    TransformTrait,
    type BotPoint,
    type BotTurn,
    type CharacterBotTurn,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import { EmberCoalTrait } from "../deep/traits";
import { ShadeTrait } from "./shades";

//  The bench's coals: a bench bot takes the ember coals the Deep's kills
//  drop, as players do, so a bench room holds the coals a night of players
//  leaves rather than every coal. The share picks a coal by its spot, the
//  same answer on every bot. A bot of the Deep's, or a hunter, walks to a
//  picked coal near it once no shade stands close, and presses E on the
//  coal the room chooses for it, as the page's key does; a bot at a post
//  holds it.

/** The share of coals players are expected to take, an estimate: a coal
 *  is ember, the night's fuel, lying where the player's own kill fell, so
 *  most are taken. The rest stands for the coals of a fight a player left,
 *  and of a party whose members each leave one. */
export const benchCoalTakeDefault = 0.8;

/** Metres from a bot within which it walks to a picked coal, an estimate:
 *  half the revolver's 50 m range, so the coals of a fight at middle
 *  distance, and not a far camp's. */
export const coalDetourRadius = 25;

/** Metres within which a living shade holds a bot's walk to a coal: the
 *  engine bot's 12 m, where it starts strafing a target, so a bot takes a
 *  coal once the fight on it is over, as a player does. */
export const coalFightRadius = 12;

/** Seconds a bot walks to one coal before it leaves it: a coal it cannot
 *  reach, or a full bag the room refuses, never holds it. */
export const coalGiveUpSeconds = 10;

/** Seconds between two presses of the same coal, under the room's limit
 *  of a few commands a second. */
const coalPressGapSeconds = 0.5;

/** The share of the Deep's coals the bench's bots take, from the bots'
 *  `BENCH_COAL_TAKE`, a number from 0 to 1: `benchCoalTakeDefault` where it
 *  names none. 0 takes none, the bench before the bots took coals. The
 *  bots read it in their own process, where a bot's hooks run. */
export function readBenchCoalTake(): number {
    const value =
        typeof process === "undefined"
            ? undefined
            : process.env.BENCH_COAL_TAKE;
    if (value === undefined) return benchCoalTakeDefault;
    const share = /^\d+(\.\d+)?$/.test(value) ? Number(value) : Number.NaN;
    if (!(share >= 0 && share <= 1))
        throw new Error(
            `BENCH_COAL_TAKE=${value} names no share of coals: give a number from 0 to 1, such as BENCH_COAL_TAKE=0.8, or 0 for none.`,
        );
    return share;
}

/** Whether the share picks the coal at `x`, `z`: its spot to the
 *  decimetre, so every bot that sees the coal answers alike. */
export function isPickedCoal(x: number, z: number, share: number) {
    return hashNumbers(0xc0a1, Math.round(x * 10), Math.round(z * 10)) < share;
}

/** One coal's presses by one bot: the bot's seconds at its first and
 *  its last. */
interface CoalPresses {
    first: number;
    last: number;
}

/** One bot's coals: the seconds of its moves so far, its character, the
 *  coal it walks to and the seconds it has walked to it, each coal it
 *  pressed, and the coals it left. */
interface CoalWalk {
    clock: number;
    character: Entity | null;
    coal: Entity | null;
    walked: number;
    presses: Map<Entity, CoalPresses>;
    left: Set<Entity>;
}

//  Each bot's coals, by its player, by world: an entity is a number, so the
//  world is the weak key.
const walks = new WeakMap<World, Map<Entity, CoalWalk>>();

function readWalk(world: World, player: Entity): CoalWalk {
    let byBot = walks.get(world);
    if (!byBot) walks.set(world, (byBot = new Map()));
    let walk = byBot.get(player);
    if (!walk)
        byBot.set(
            player,
            (walk = {
                clock: 0,
                character: null,
                coal: null,
                walked: 0,
                presses: new Map(),
                left: new Set(),
            }),
        );
    return walk;
}

const coals = createQuery(EmberCoalTrait, InteractTrait, TransformTrait);
const shades = createQuery(ShadeTrait, TransformTrait);

/** Whether `coal` lies and takes its press: a coal still unravelling has
 *  no Interact yet. */
function isStanding(coal: Entity) {
    return (
        coal.isAlive() && coal.has(EmberCoalTrait) && coal.has(InteractTrait)
    );
}

/** Whether a living shade stands within `coalFightRadius` of `feet`. */
export function isFightNear(world: World, feet: { x: number; z: number }) {
    let isNear = false;
    readEach(world, shades, ([, { position }], shade) => {
        if (isNear) return;
        const health = shade.get(HealthTrait);
        if (health && health.current <= 0) return;
        if (
            measureLength(position.x - feet.x, position.z - feet.z) <=
            coalFightRadius
        )
            isNear = true;
    });
    return isNear;
}

/** The nearest coal the share picks within `coalDetourRadius` of `feet`
 *  that `walk` has not left: none where no such coal lies. */
function findPickedCoal(
    world: World,
    feet: { x: number; z: number },
    walk: CoalWalk,
    share: number,
) {
    let nearest: Entity | null = null;
    let nearestMetres = coalDetourRadius;
    readEach(world, coals, ([, , { position }], coal) => {
        const metres = measureLength(position.x - feet.x, position.z - feet.z);
        if (metres > nearestMetres || walk.left.has(coal)) return;
        if (!isPickedCoal(position.x, position.z, share)) return;
        nearest = coal;
        nearestMetres = metres;
    });
    return nearest as Entity | null;
}

/** The coal a bench bot walks to on this move, at its spot: the nearest
 *  the share picks within `coalDetourRadius`, once no shade stands within
 *  `coalFightRadius`. None while the share is 0, while a shade is close or
 *  where no picked coal lies near. It leaves a coal after
 *  `coalGiveUpSeconds` of moves spent walking to it, and drops one that
 *  now lies past the detour, as after a retreat or a respawn. */
export function readCoalDestination(
    turn: CharacterBotTurn,
): BotPoint | undefined {
    const { world, player, character } = turn;
    const share = readBenchCoalTake();
    if (share === 0 || !player) return undefined;
    const feet = character.get(TransformTrait)?.position;
    if (!feet) return undefined;
    const walk = readWalk(world, player);
    if (walk.character !== character) {
        walk.character = character;
        walk.coal = null;
    }
    if (walk.coal && (!isStanding(walk.coal) || walk.left.has(walk.coal)))
        walk.coal = null;
    if (walk.coal && walk.walked >= coalGiveUpSeconds) {
        walk.left.add(walk.coal);
        walk.coal = null;
    }
    const at = walk.coal?.get(TransformTrait)?.position;
    if (at && measureLength(at.x - feet.x, at.z - feet.z) > coalDetourRadius)
        walk.coal = null;
    if (isFightNear(world, feet)) return undefined;
    if (!walk.coal) {
        walk.coal = findPickedCoal(world, feet, walk, share);
        walk.walked = 0;
    }
    const goal = walk.coal?.get(TransformTrait)?.position;
    if (!goal) return undefined;
    //  Only the moves it walks to the coal count toward its give-up.
    walk.walked += turn.moveSeconds;
    return [goal.x, goal.y, goal.z];
}

/** Presses E on the coal the room chose for a bench bot's player, where
 *  the share picks it, through the body the room chose, as the page's key
 *  sends the press: once each `coalPressGapSeconds` while the coal lies,
 *  and no more once it first pressed it `coalGiveUpSeconds` ago, such as a
 *  coal a full bag refuses. Counts the bot's seconds, which its presses
 *  read. */
export function pressBenchCoal(turn: BotTurn) {
    const { world, player, send } = turn;
    if (!player) return;
    const walk = readWalk(world, player);
    walk.clock += turn.moveSeconds;
    const share = readBenchCoalTake();
    if (share === 0) return;
    //  A gone coal's entity may come back as another's, on this path too,
    //  for a bot whose walk another destination replaces.
    for (const coal of walk.presses.keys())
        if (!coal.isAlive()) walk.presses.delete(coal);
    for (const left of walk.left) if (!left.isAlive()) walk.left.delete(left);
    const choice = player.get(InteractChoiceTrait);
    const coal = choice?.interactable;
    const presser = choice?.presser;
    if (!coal || !presser || !isStanding(coal) || walk.left.has(coal)) return;
    const at = coal.get(TransformTrait)?.position;
    if (!at || !isPickedCoal(at.x, at.z, share)) return;
    let presses = walk.presses.get(coal);
    if (!presses)
        walk.presses.set(
            coal,
            (presses = { first: walk.clock, last: -Infinity }),
        );
    if (walk.clock - presses.first >= coalGiveUpSeconds) {
        walk.left.add(coal);
        return;
    }
    if (walk.clock - presses.last < coalPressGapSeconds - 1e-9) return;
    presses.last = walk.clock;
    send(
        "behaviours.interact",
        { target: dumpKey(world, coal), clicked: false },
        { entity: presser },
    );
}
