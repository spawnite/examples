import { BoostStep } from "./boost";
import { readGroupRestLeft } from "./rest";
import {
    destroy,
    boolean,
    integer,
    oneOf,
    readPlayers,
    defineCommand,
    entity,
    findCharacter,
    readCommands,
    readPlayerId,
    readUnixSeconds,
    isPlayer,
    Refusal,
    TransformTrait,
    type AuthoritativeStep,
    type DeclaredRefusalOf,
    type Entity,
    type PlayerEntity,
    type World,
} from "@spawnite/engine/core";
import { readStandingCommands } from "../deep/downed";
import { isBellGated, mayRingBell } from "../lantern/bell";
import { LanternTrait } from "../lantern/lantern";
import { readLanternGroup, type LanternLight } from "./lanterns";
import {
    callSiege,
    destroySiege,
    findSiege,
    isBellHeld,
    isRunning,
    SiegeStage,
    SiegeTrait,
} from "./siege";
import {
    AskRefusal,
    askToJoin,
    clearCard,
    findCircleLantern,
    isInCircle,
    isNightOpen,
    isPickOpen,
    readCardHelpers,
    readStartList,
    removeHelper,
    setNightOpen,
    setPick,
} from "./list";
import { readListAccounts } from "./record";
import { night } from "./night.plugin";
import { arenaRiseClear, bellOfferSeconds } from "./table";
import { GroupTrait } from "../group/group";
import { isHomeWaking } from "../home/returning";
import { EmberSource, paidFields } from "../gathering/materials";
import { Material } from "../gathering/resources";
import { addEmbers, readDue, type LanternPut } from "./deposit";
import { NightDifficulty } from "./difficulty";
import {
    isSamePick,
    readPickedCall,
    readPickedLevel,
    type BellCall,
    type NightPick,
    type PickRefusal,
} from "./ringing";
import {
    putIn,
    PutRefusal,
    readNightPick,
    readPickBoostBill,
    readPuts,
    returnOffList,
    spendBoost,
    spendDeposit,
    takeBack,
    TakeRefusal,
    trimDeposit,
    writeBills,
} from "./setup";
import {
    BellWaitTrait,
    findBellWait,
    hasBellWaits,
    isNightAdmitted,
    isWaitOffered,
    queueBellRing,
    readBellQueue,
    readRingAnswer,
    RingAnswer,
    stepBellQueue,
    writeBellStep,
} from "./admission";
import { isPineHoldingBells } from "./pineHold";

//  What a player asks of the night, each a command the room answers: put
//  something into the home's lantern or take it back, set up its night, open
//  or close it, start it, ask to join an open night before
//  it starts, and take a helper off the card.

/** A night's pick, as a command carries it. */
const pickFields = {
    isRise: boolean(),
    difficulty: oneOf(NightDifficulty),
    boost: integer(BoostStep.None, BoostStep.More),
};

/** The most of one thing a put or a take names: past any bag's. */
const mostPut = 9_999;
/** An amount of one material, as a command carries it. */
const amountFields = {
    material: oneOf(Material),
    count: integer(1, mostPut),
};

/** The night's commands, which its plugin declares. Each key is the
 *  placeholder's; a creator sets the game's own. */
export const nightCommands = {
    /** "I start this night" at the home `lantern`, the pick its window
     *  showed: a night at any hour, bringing its own dusk, its list fixed
     *  now from the home's card and its ring, and paid from what the list
     *  put in. A start that lacks anything spends nothing and starts
     *  nothing: `short` where the lantern holds too little, `no-spark`,
     *  `changed` where the home picked another night since, `resting` while
     *  the bell rests after a lost night, `not-open` for a night the home
     *  has none of, `already-rung` where the day's hold used it up, `at-top`
     *  for a rise at the level cap,
     *  `waiting` at a home that waits its turn for a place, and `no-room`
     *  where the list is larger than the place held. */
    start: defineCommand(
        { lantern: entity(), ...pickFields },
        {
            refusals: [
                "not-now",
                "already-rung",
                "at-top",
                "resting",
                "not-open",
                "no-lantern",
                "too-far",
                "not-yours",
                "changed",
                "short",
                "no-spark",
                "fought",
                Refusal.Downed,
                "first-bandages",
                RingAnswer.Waiting,
                RingAnswer.NoRoom,
            ],
        },
    ),
    /** "I put this into our lantern": up to `count` of `material`, as much
     *  as the next level still lacks and the player holds. Embers come from
     *  `from`: the carried stack or the bank a drag named, or either, the
     *  carried first. */
    putIn: defineCommand(
        { lantern: entity(), ...amountFields, from: oneOf(EmberSource) },
        {
            refusals: [
                "not-now",
                "not-yours",
                PutRefusal.TooFar,
                PutRefusal.Full,
                PutRefusal.NotNeeded,
                PutRefusal.TooFew,
                Refusal.Downed,
            ],
            returns: paidFields,
            perSecond: 8,
            burst: 8,
        },
    ),
    /** "I take back what I put in": up to `count` of `material`, as far as
     *  the bag has room. */
    takeBack: defineCommand(
        { lantern: entity(), ...amountFields },
        {
            refusals: [
                "not-now",
                "not-yours",
                TakeRefusal.TooFar,
                TakeRefusal.NoneIn,
                TakeRefusal.BagFull,
                Refusal.Downed,
            ],
            perSecond: 8,
            burst: 8,
        },
    ),
    /** "Set up this night": the lantern's window sends it for any member of
     *  the home, and every member's window then shows it. `not-open` for a
     *  difficulty or a replay the home has not opened. */
    pickNight: defineCommand(
        { lantern: entity(), ...pickFields },
        {
            refusals: ["not-now", "not-yours", "not-open", Refusal.Downed],
            perSecond: 8,
            burst: 8,
        },
    ),
    /** "I stop waiting" for the ring `wait` the lantern's window shows,
     *  left waiting while the room's bound is full. It touches nothing
     *  else, so a night that started a moment before stays rung and a
     *  newer wait stands. Refused `no-wait` where that wait is gone, and
     *  `not-yours` to a player whose ring the bell would refuse. */
    stopWaiting: defineCommand(
        { wait: entity() },
        { refusals: ["no-wait", "not-yours", Refusal.Downed] },
    ),
    /** "I ask to join this night", from inside the circle of a home that
     *  opened it, before its bell: puts the helper on its card. Refused
     *  `first-night` until the home's group has rung its first bell,
     *  `closed` where the home has not opened it, `removed` to a helper a
     *  member took off the card, `full` once the members inside and the
     *  helpers on the card inside the circle fill the list, and `not-now`
     *  once it is rung. A member of the home is on the card already, and
     *  asks nothing. */
    enrol: defineCommand(
        {},
        {
            refusals: [
                "not-now",
                "too-far",
                AskRefusal.Closed,
                AskRefusal.Removed,
                AskRefusal.Full,
                AskRefusal.FirstNight,
                Refusal.Downed,
            ],
            keys: ["KeyN"],
            touch: { label: "Ask to join" },
        },
    ),
    /** "Take this helper off our card": the lantern's window sends it for
     *  any member of the home, before its bell. `helper` is the helper's
     *  player. */
    dismiss: defineCommand(
        { lantern: entity(), helper: entity() },
        {
            refusals: ["not-now", "not-yours", "not-a-helper", Refusal.Downed],
        },
    ),
    /** "Open our night to helpers", or close it: the lantern's window
     *  sends it for any member of the home, before its bell. Closing takes
     *  every helper off the card. */
    openNight: defineCommand(
        { lantern: entity(), isOpen: boolean() },
        { refusals: ["not-now", "not-yours", Refusal.Downed] },
    ),
};

/** The home of `lanterns` that `lantern` names, or undefined. */
const findHomeLight = (lanterns: readonly LanternLight[], lantern: Entity) =>
    lanterns.find(({ entity }) => entity === lantern);

/** Why `account` may not change `lantern`'s card now, or null: a player
 *  outside its group, or a night rung there that still runs. A fixture's
 *  lantern has no group, and anyone sets its card, as anyone rings it. */
function readCardRefusal(
    world: World,
    lantern: LanternLight | undefined,
    account: string,
    nightNumber: number,
): "not-now" | "not-yours" | null {
    if (!lantern) return "not-now";
    const group = readLanternGroup(lantern.entity);
    if (group.length > 0 && !group.includes(account)) return "not-yours";
    const siege = findSiege(world, lantern.entity, nightNumber);
    return siege && isRunning(siege) ? "not-now" : null;
}

/** Why the bell at `lantern` refuses `player`'s ring, or undefined: a
 *  player outside its group, as the lantern's own rule says, or one whose
 *  group's first bell waits for the ringer's bandages. */
function readBellRefusal(
    step: AuthoritativeStep,
    lantern: LanternLight,
    player: PlayerEntity,
    character: Entity,
): "not-yours" | "first-bandages" | undefined {
    const record = lantern.entity.get(LanternTrait);
    if (record && !mayRingBell(record, readPlayerId(player)))
        return "not-yours";
    const callers = record?.group?.get(GroupTrait);
    if (callers && isBellGated(callers, character)) return "first-bandages";
    return undefined;
}

/** What a start at `lantern` calls for `pick`, once the bell is the
 *  starter's, or why it calls nothing: the bell rests after a lost night, an
 *  ended night waits to settle, or the pick is none to start now. */
function readStart(
    step: AuthoritativeStep,
    lantern: LanternLight,
    siege: Entity | undefined,
    pick: NightPick,
): { call: BellCall } | PickRefusal | { refusal: "resting" | "not-now" } {
    const nowSeconds = readUnixSeconds(step);
    const held = lantern.entity.get(LanternTrait)?.group?.get(GroupTrait);
    //  A lost night from level 4 rests the bell on its group.
    if (held && readGroupRestLeft(held, nowSeconds) > 0)
        return { refusal: "resting" };
    //  A night that ended frees the bell once it is settled and its column
    //  has drawn back.
    const ended = siege?.get(SiegeTrait);
    if (ended && isBellHeld(ended, nowSeconds)) return { refusal: "not-now" };
    if (!held) return { refusal: "not-now" };
    return readPickedCall(held, pick, nowSeconds);
}

/** Answers a start: the night called and paid for, the home's wait queued,
 *  or why neither, with nothing spent. */
function startNight(
    step: AuthoritativeStep,
    lantern: LanternLight,
    {
        player,
        character,
        pick,
        nightNumber,
    }: {
        player: PlayerEntity;
        character: Entity;
        pick: NightPick;
        nightNumber: number;
    },
): DeclaredRefusalOf<typeof night.commands.start> | null {
    const world = step.world;
    const nowSeconds = readUnixSeconds(step);
    const account = readPlayerId(player);
    if (!lantern.isLit) return "no-lantern";
    if (!isInCircle(world, lantern, account)) return "too-far";
    const siege = findSiege(world, lantern.entity, nightNumber);
    if (siege && isRunning(siege))
        //  A second start for the night just started, from a page that has
        //  not seen it yet, changes nothing.
        return siege.get(SiegeTrait)?.stage === SiegeStage.Ready
            ? "not-now"
            : "fought";
    //  The bell is its group's, and any member rings it, as the lantern's
    //  own rule says; a group's first bell waits for the starter's
    //  bandages, the first hour's step before it.
    const refusal = readBellRefusal(step, lantern, player, character);
    if (refusal) return refusal;
    //  A home standing again from its sleep meets no night half built.
    if (isHomeWaking(world, lantern.entity)) return "not-now";
    //  A start at a bell that waits starts nothing, and only Stop waiting
    //  ends the wait, until a place is offered to it: then a member's start
    //  calls the night on the list as it stands at this press.
    const wait = findBellWait(world, lantern.entity);
    //  From the Pine's first wave to its end, no place is offered and a
    //  ring starts no night.
    const isHeld = isPineHoldingBells(world);
    const isOffered =
        !isHeld &&
        wait !== undefined &&
        isWaitOffered(
            wait.get(BellWaitTrait) ?? { offeredUntilSeconds: -1 },
            nowSeconds,
        );
    if (wait && !isOffered) return RingAnswer.Waiting;
    const picked = readNightPick(world, lantern.entity);
    const answer = readStart(step, lantern, siege, pick);
    //  A stale rise press can reach the bell after its default has moved
    //  on to the replay. Tell the player what stopped the rise.
    if (
        pick.isRise &&
        picked?.isRise === false &&
        "refusal" in answer &&
        (answer.refusal === "already-rung" || answer.refusal === "at-top")
    )
        return answer.refusal;
    if (!picked || !isSamePick(picked, pick)) return "changed";
    if ("refusal" in answer) return answer.refusal;
    const list = readStartList(world, lantern, account);
    const accounts = readListAccounts(list);
    const group = lantern.entity.get(LanternTrait)?.group;
    const { call } = answer;
    //  The bill: the rise's stake, and the boost a head for the list.
    const record = group?.get(GroupTrait);
    const boost = record ? readPickBoostBill(record, pick, accounts.length) : 0;
    const bill = addEmbers(call.stake, boost);
    if (Object.keys(readDue(bill, readPuts(group), accounts)).length > 0)
        return "short";
    //  The room's bound full for it, or a home already waiting before it,
    //  the home waits at its bell, first come first served.
    const ringing = readRingAnswer({
        isOffered,
        isQueueEmpty: !hasBellWaits(world),
        fits: isNightAdmitted(world, {
            level: call.level,
            defenders: list.length,
        }),
        isHeld,
    });
    if (ringing === RingAnswer.NoRoom) return ringing;
    if (ringing === RingAnswer.Queue) {
        queueBellRing(step, {
            lantern: lantern.entity,
            position: [lantern.x, lantern.y, lantern.z],
        });
        return null;
    }
    //  Only a night that starts writes the deposit: what the list put in
    //  pays for a rise and its boost, no more than the bill and all of it.
    //  A replay spends its boost alone, latest first, and keeps the rest of
    //  the list's for the rise. Either gives back the puts of everyone off
    //  the list.
    let puts: LanternPut[];
    if (call.isRising) {
        trimDeposit(step, lantern, account);
        puts = spendDeposit(step, lantern, accounts);
    } else {
        returnOffList(step, lantern, accounts);
        puts = spendBoost(step, lantern, accounts, boost);
    }
    callSiege(step, lantern, {
        night: nightNumber,
        level: call.level,
        stake: call.stake,
        staker: player,
        puts,
        boost: { step: pick.boost, embers: boost },
        list,
        isOpen: isNightOpen(world, lantern.entity),
        difficulty: call.difficulty,
        //  Every home bell brings its own dusk round its lantern, at any
        //  hour, so no night turns on the shared clock.
        firstDusk: true,
    });
    if (siege) destroySiege(step, siege);
    if (wait) destroy(step, wait);
    clearCard(step, lantern.entity);
    return null;
}

/** Steps the queue at the bells, `stepBellQueue`: a freed place is offered
 *  to the wait at its head for `bellOfferSeconds`, and a member's ring on
 *  the offer starts the night, as `takeOrders` answers it. */
export function admitBellWaits(
    step: AuthoritativeStep,
    nightNumber: number,
    lanterns: readonly LanternLight[],
) {
    const world = step.world;
    //  An idle room lists and allocates nothing.
    if (!hasBellWaits(world)) return;
    const { queue, dropped } = stepBellQueue(
        readBellQueue(world, ({ lantern }) =>
            isWaitStanding(
                world,
                lanterns.find(({ entity }) => entity === lantern),
                nightNumber,
            ),
        ),
        {
            nowSeconds: readUnixSeconds(step),
            offerSeconds: bellOfferSeconds,
            isHeld: isPineHoldingBells(world),
            //  Read the home's current pick and roster. A start on the
            //  offer checks both again.
            fits: (wait) => {
                const held = wait.get(BellWaitTrait)?.lantern;
                const lantern = lanterns.find(({ entity }) => entity === held);
                if (!lantern) return false;
                const pick = readNightPick(world, lantern.entity);
                if (!pick) return false;
                return isNightAdmitted(world, {
                    level: readPickedLevel(lantern, pick),
                    defenders: Math.max(
                        readStartList(world, lantern, "").length,
                        1,
                    ),
                });
            },
        },
    );
    for (const wait of dropped) destroy(step, wait);
    for (const stepped of queue) writeBellStep(step, stepped);
}

/** Whether a home's wait at `lantern` stands: the lantern lit, no night of
 *  it running, and a member of its group in the room, or anyone at a
 *  fixture's. Who may ring, with what bag, is the ring's to answer. */
function isWaitStanding(
    world: World,
    lantern: LanternLight | undefined,
    nightNumber: number,
) {
    if (!lantern?.isLit) return false;
    const siege = findSiege(world, lantern.entity, nightNumber);
    if (siege && isRunning(siege)) return false;
    const group = readLanternGroup(lantern.entity);
    return readPlayers(world).some(
        (player) => group.length === 0 || group.includes(readPlayerId(player)),
    );
}

/** Metres past a rung night's wall an ask is still refused as late: the
 *  arena's stand-out while the wall rises, and a step's walk. */
const askPastWall = arenaRiseClear + 1;

export function takeOrders(
    step: AuthoritativeStep,
    nightNumber: number,
    lanterns: readonly LanternLight[],
) {
    const world = step.world;
    for (const order of readStandingCommands(step, [
        night.commands.start,
        night.commands.putIn,
        night.commands.takeBack,
        night.commands.pickNight,
        night.commands.enrol,
        night.commands.dismiss,
        night.commands.openNight,
        night.commands.stopWaiting,
    ])) {
        const character = findCharacter(world, order.player);
        const feet = character?.get(TransformTrait)?.position;
        const account: string = readPlayerId(order.player);
        if (order.key === "stopWaiting") {
            const { wait } = order.payload;
            const held = wait.isAlive() ? wait.get(BellWaitTrait) : undefined;
            const record = held?.lantern?.get(LanternTrait);
            if (!held) order.refuse("no-wait");
            else if (record && !mayRingBell(record, account))
                order.refuse("not-yours");
            else {
                destroy(step, wait);
                order.accept();
            }
            continue;
        }
        if (order.key === "dismiss" || order.key === "openNight") {
            const light = findHomeLight(lanterns, order.payload.lantern);
            const refused = readCardRefusal(world, light, account, nightNumber);
            if (refused || !light) order.refuse(refused ?? "not-now");
            else if (order.key === "openNight") {
                setNightOpen(step, light, order.payload.isOpen);
                order.accept();
            } else {
                const { helper } = order.payload;
                if (
                    isPlayer(helper) &&
                    removeHelper(step, light, readPlayerId(helper))
                )
                    order.accept();
                else order.refuse("not-a-helper");
            }
            continue;
        }
        if (
            order.key === "putIn" ||
            order.key === "takeBack" ||
            order.key === "pickNight"
        ) {
            const light = findHomeLight(lanterns, order.payload.lantern);
            //  A helper on the card puts into and takes from their own spot.
            const isHelping =
                order.key !== "pickNight" &&
                !!light &&
                readCardHelpers(world, light.entity).includes(account);
            const refused = readCardRefusal(world, light, account, nightNumber);
            if (
                (refused && !(refused === "not-yours" && isHelping)) ||
                !light
            ) {
                order.refuse(refused ?? "not-now");
                continue;
            }
            if (order.key === "pickNight") {
                const { isRise, difficulty, boost } = order.payload;
                const pick = { isRise, difficulty, boost: boost as BoostStep };
                if (isPickOpen(light, pick)) {
                    setPick(step, light, pick);
                    order.accept();
                } else order.refuse("not-open");
            } else if (order.key === "putIn") {
                const put = putIn(step, light, order.player, order.payload);
                if (typeof put === "string") order.refuse(put);
                else order.accept(put);
            } else {
                const refusal = takeBack(
                    step,
                    light,
                    order.player,
                    order.payload,
                );
                if (refusal) order.refuse(refusal);
                else order.accept();
            }
            writeBills(step, light);
            continue;
        }
        if (!character || !feet) {
            //  Every refusal list holds one of these.
            order.refuse("too-far");
            continue;
        }
        switch (order.key) {
            case "start": {
                const { lantern, ...pick } = order.payload;
                const light = findHomeLight(lanterns, lantern);
                const refused = light
                    ? startNight(step, light, {
                          player: order.player,
                          character,
                          pick,
                          nightNumber,
                      })
                    : "no-lantern";
                if (refused) order.refuse(refused);
                else order.accept();
                if (light && !refused) writeBills(step, light);
                break;
            }
            case "enrol": {
                const isRung = (each: LanternLight) => {
                    const siege = findSiege(world, each.entity, nightNumber);
                    return siege !== undefined && isRunning(siege);
                };
                //  The nearest circle whose bell has yet to ring takes the
                //  ask. The arena stands whoever is off a rung night's list
                //  just outside its wall, so an ask from there is late.
                const lantern = findCircleLantern(
                    lanterns.filter((each) => !isRung(each)),
                    feet,
                );
                if (lantern) {
                    const refused = askToJoin(step, lantern, account);
                    if (refused) order.refuse(refused);
                    else order.accept();
                } else if (
                    findCircleLantern(
                        lanterns.filter(isRung),
                        feet,
                        askPastWall,
                    )
                )
                    order.refuse("not-now");
                else order.refuse("too-far");
                break;
            }
        }
    }
}

/** Refuses every order where the scene keeps no night, such as a lobby:
 *  nothing there to ring. */
export function refuseOrders(step: AuthoritativeStep) {
    for (const order of readCommands(step, [
        night.commands.start,
        night.commands.putIn,
        night.commands.takeBack,
        night.commands.pickNight,
        night.commands.enrol,
        night.commands.dismiss,
        night.commands.openNight,
        night.commands.stopWaiting,
    ]))
        if (order.key === "stopWaiting") order.refuse("no-wait");
        else order.refuse("not-now");
}
