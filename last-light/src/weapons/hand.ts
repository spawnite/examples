import { WeaponReadiness } from "@spawnite/engine";
import {
    CommandStatus,
    isAuthoritative,
    type World,
} from "@spawnite/engine/core";
import { createSpreadBloom, type SpreadBloom } from "@spawnite/engine/weapons";
import {
    isLoadedInOneMotion,
    weaponData,
    LoadKind,
    RoundKind,
    roundKinds,
    WeaponId,
} from "./arms";

//  A gun in the player's hand, as the page holds it: the rounds loaded,
//  when the next shot may fire, a reload under way and the spread's
//  bloom, for the moment-to-moment feel. The room keeps its own count
//  (`MagazineTrait` in `rules.ts`), takes each round from the bag as it
//  enters and spends one on each shot it accepts, and the page takes the
//  room's count back where the two part. Every time is in seconds on the
//  page's own clock.

/** A reload under way: whether it loads a whole clip, a speedloader or a
 *  round at a time, when it starts, which a press inside the gun's cycle
 *  leaves for the cycle's end, and when the next round, the clip or the
 *  speedloader enters. */
export interface HandReload {
    load: LoadKind;
    startAt: number;
    nextAt: number;
    /** The rounds in as it starts, so its ring runs from empty over the
     *  rounds it loads. */
    from: number;
}

/** One gun in hand. */
export interface GunHand {
    gun: WeaponId;
    loaded: number;
    /** The kind of round loaded: a magazine holds one kind. */
    kind: RoundKind;
    /** When the next shot may fire: a press before it does nothing. */
    readyAt: number;
    reload: HandReload | null;
    /** The magazines the hand has held, counted: a load of another kind
     *  or a speedloader's cylinder empties one, so the refusal of an
     *  earlier magazine's rounds takes none of a later one's. */
    magazine: number;
    /** What the last shots bloomed the spread by, which `addSpreadShot`
     *  writes and `readSpreadRadians` reads with the gun's spread. */
    bloom: SpreadBloom;
    /** Shots fired with it, which seeds each shot's way in the cone. */
    shots: number;
}

/** What a pull of the trigger did. */
export enum PullResult {
    Fired = "fired",
    /** The bolt or the action has not come round: nothing. */
    Cycling = "cycling",
    /** No round loaded: nothing, as a dry click. */
    Empty = "empty",
}

/** A gun of `gun`, empty, ready to load. */
export function createHand(gun: WeaponId): GunHand {
    return {
        gun,
        loaded: 0,
        kind: RoundKind.Plain,
        readyAt: -Infinity,
        reload: null,
        magazine: 0,
        bloom: createSpreadBloom(),
        shots: 0,
    };
}

/** Seconds a time may fall short of another and still count as it: the
 *  page's clock and the rounds' times are sums that drift by a float's
 *  last digit. */
const timeSlack = 1e-9;

/** Pulls the trigger at `now`: fires where a round is loaded and the
 *  action has come round. A press during a reload closes it on what is
 *  loaded and fires, as a hand-loaded revolver does. A press on the frame
 *  the cycle ends fires, though the page's clock, summed frame by frame,
 *  reads it a float's last digit short. */
export function pullTrigger(hand: GunHand, now: number): PullResult {
    if (now + timeSlack < hand.readyAt) return PullResult.Cycling;
    if (hand.loaded <= 0) return PullResult.Empty;
    hand.reload = null;
    const { cycleSeconds } = weaponData[hand.gun];
    hand.loaded--;
    hand.shots++;
    hand.readyAt = now + cycleSeconds;
    return PullResult.Fired;
}

/** The rounds a reload of `gun` with `loaded` in takes from a bag of
 *  `inBag`: a speedloader's whole cylinder, or what the gun has room
 *  for. */
export function readReloadCount(gun: WeaponId, loaded: number, inBag: number) {
    const { rounds } = weaponData[gun];
    return Math.min(
        rounds.load === LoadKind.Speedloader
            ? rounds.magazine
            : rounds.magazine - loaded,
        inBag,
    );
}

/** When a reload of `hand` asked for at `now` starts: on the press where
 *  it fills an empty magazine in one motion, as the gun's cycle ends
 *  otherwise (`isLoadedInOneMotion`). */
export function readHandReloadStart(hand: GunHand, now: number) {
    return hand.loaded === 0 && isLoadedInOneMotion(hand.gun)
        ? now
        : Math.max(now, hand.readyAt);
}

/** What the page holds as it reads whether an empty gun reloads by
 *  itself: whether the magazine is confirmed empty, the room's count of it
 *  at none, `isRoomCountEmpty`; whether the gun is
 *  drawn on the page; whether a tool or an item holds the hand; the kind
 *  it would load and the spare rounds of it; and whether a reload asked
 *  for now would start now rather than at the cycle's end. */
export interface EmptyReloadScene {
    isConfirmedEmpty: boolean;
    isDrawn: boolean;
    isHandBusy: boolean;
    kind: RoundKind;
    inBag: number;
    isDue: boolean;
}

/** The emptying whose reload the page last asked for by itself, by the
 *  gun and the shots it had fired, which no load changes, and each kind
 *  it asked to load for it, or none since the gun was last drawn. */
export interface EmptyReloadMemory {
    tried: { gun: WeaponId; shots: number; kinds: RoundKind[] } | null;
}

/** A memory of no emptying tried. */
export const createEmptyReloadMemory = (): EmptyReloadMemory => ({
    tried: null,
});

/** Forgets what the page asked, as the gun leaves the hand, so an empty
 *  gun drawn again reloads. */
export function forgetEmptyReload(memory: EmptyReloadMemory) {
    memory.tried = null;
}

/** Whether `hand`'s empty magazine starts its reload by itself now: no
 *  round in and no reload under way, the room's count confirming it, spare
 *  rounds in the bag, the gun drawn and the hand free, the reload due to
 *  start this frame, and no reload of this kind asked for this emptying
 *  already, which a load the room refused would otherwise ask again every
 *  frame. A kind that comes to hand since, as the plain round once a
 *  crafted spare is gone, asks afresh. Asked
 *  on the frame it starts, after the hand has followed the hotbar, so a
 *  swap inside the cycle starts nothing. Battlefield's and Apex Legends'
 *  empty guns reload by themselves (from memory). */
export function isEmptyReloadEligible(
    hand: GunHand,
    memory: EmptyReloadMemory,
    {
        isConfirmedEmpty,
        isDrawn,
        isHandBusy,
        kind,
        inBag,
        isDue,
    }: EmptyReloadScene,
) {
    const { tried } = memory;
    const isTried =
        tried !== null &&
        tried.gun === hand.gun &&
        tried.shots === hand.shots &&
        tried.kinds.includes(kind);
    return (
        hand.loaded === 0 &&
        hand.reload === null &&
        inBag > 0 &&
        isConfirmedEmpty &&
        isDrawn &&
        !isHandBusy &&
        isDue &&
        !isTried
    );
}

/** Notes that the page asked for `hand`'s reload of `kind` by itself,
 *  beside the kinds it asked for this emptying. */
export function noteEmptyReloadTried(
    hand: GunHand,
    memory: EmptyReloadMemory,
    kind: RoundKind,
) {
    const { tried } = memory;
    if (tried?.gun === hand.gun && tried.shots === hand.shots)
        tried.kinds.push(kind);
    else memory.tried = { gun: hand.gun, shots: hand.shots, kinds: [kind] };
}

/** What a page holds of the room's count of a magazine: whether its first
 *  count has come, the shots and the loads sent and not seen through, and
 *  the rounds the room counts in it. */
export interface RoomCount {
    isCounted: boolean;
    shots: ShotLedger;
    loads: LoadLedger;
    roomLoaded: number;
}

/** Whether the room's count confirms a magazine empty: counted at none
 *  with no shot awaiting its answer and every load the room took already
 *  in the count. An acceptance can arrive ahead of the magazine's update,
 *  and the old zero it leaves would ask a load the room refuses. */
export function isRoomCountEmpty({
    isCounted,
    shots,
    loads,
    roomLoaded,
}: RoomCount) {
    return (
        isCounted &&
        shots.size === 0 &&
        loads.loads.every((load) => load.isApplied) &&
        roomLoaded === 0
    );
}

/** The kind a held reload steps to from `from`, the kind loaded as the
 *  key went down: the next after it, in the order plain, charcoal,
 *  heart-charcoal and back to plain, of which `readInBag` counts rounds in
 *  the bag. Null where none other is held. */
export function readSteppedKind(
    from: RoundKind,
    readInBag: (kind: RoundKind) => number,
): RoundKind | null {
    const at = roundKinds.indexOf(from);
    const next = [...roundKinds.slice(at + 1), ...roundKinds.slice(0, at)].find(
        (kind) => readInBag(kind) > 0,
    );
    return next ?? null;
}

/** The kind loaded in a gun as the reload key went down, and which gun. */
export interface ReloadPress {
    gun: WeaponId;
    kind: RoundKind;
}

/** The kind a hold of the reload key steps `hand` from: the kind `press`
 *  kept where it was read from this gun, and the kind loaded now where the
 *  drawn gun changed inside the hold or no press was kept. */
export function readStepFromKind(press: ReloadPress | null, hand: GunHand) {
    return press?.gun === hand.gun ? press.kind : hand.kind;
}

/** The kind a tap's reload of `hand` loads, or a trigger pulled on it
 *  empty: `chosen`, its family's choice, while the bag or the magazine
 *  holds it, plain otherwise, which never runs out. */
export function readTapKind(
    hand: GunHand,
    chosen: RoundKind,
    readInBag: (kind: RoundKind) => number,
): RoundKind {
    const isHeld =
        (hand.kind === chosen && hand.loaded > 0) || readInBag(chosen) > 0;
    return isHeld ? chosen : RoundKind.Plain;
}

/** Starts a reload of `kind` asked for at `now` with `inBag` rounds of
 *  that kind in the bag: a speedloader whole, a clip where the gun loads
 *  one and is empty, a round at a time otherwise, from
 *  `readHandReloadStart`. A kind other than the one loaded empties the
 *  magazine first, as the room does. False where the gun is full, the bag
 *  holds none, a speedloader would leave no more in than it threw out, or
 *  a reload is under way. */
export function startReload(
    hand: GunHand,
    now: number,
    inBag: number,
    kind = hand.kind,
) {
    const { rounds } = weaponData[hand.gun];
    const loaded = kind === hand.kind ? hand.loaded : 0;
    if (hand.reload || loaded >= rounds.magazine || inBag <= 0) return false;
    if (
        rounds.load === LoadKind.Speedloader &&
        readReloadCount(hand.gun, loaded, inBag) <= loaded
    )
        return false;
    //  Timed from the magazine as it stood, so emptying it to change the
    //  kind never starts a reload inside the cycle.
    const startAt = readHandReloadStart(hand, now);
    if (kind !== hand.kind) hand.magazine++;
    hand.loaded = loaded;
    hand.kind = kind;
    const span = { startAt, from: loaded };
    if (rounds.load === LoadKind.Speedloader) {
        hand.reload = {
            load: LoadKind.Speedloader,
            ...span,
            nextAt: startAt + rounds.loaderSeconds,
        };
        return true;
    }
    hand.reload =
        rounds.load === LoadKind.Clip && hand.loaded === 0
            ? {
                  load: LoadKind.Clip,
                  ...span,
                  nextAt: startAt + rounds.clipSeconds,
              }
            : {
                  load: LoadKind.ByHand,
                  ...span,
                  nextAt: startAt + rounds.roundSeconds,
              };
    return true;
}

/** Runs `hand`'s reload to `now` with `inBag` rounds in the bag, and
 *  answers the rounds that entered since the last call, for the room to
 *  take from the bag. The reload ends once the gun is full or the bag is
 *  out. */
export function advanceReload(hand: GunHand, now: number, inBag: number) {
    const { rounds } = weaponData[hand.gun];
    let entered = 0;
    //  The speedloader throws out what is in and seats a cylinder from the
    //  bag at once, unless the bag no longer holds more than is in.
    if (
        hand.reload?.load === LoadKind.Speedloader &&
        now + timeSlack >= hand.reload.nextAt
    ) {
        hand.reload = null;
        const count = readReloadCount(hand.gun, hand.loaded, inBag);
        if (count <= hand.loaded) return 0;
        hand.loaded = count;
        hand.magazine++;
        return count;
    }
    while (hand.reload && now + timeSlack >= hand.reload.nextAt) {
        const left = inBag - entered;
        const room = rounds.magazine - hand.loaded;
        const count =
            hand.reload.load === LoadKind.Clip
                ? Math.min(room, left)
                : Math.min(1, room, left);
        hand.loaded += count;
        entered += count;
        if (
            hand.reload.load === LoadKind.Clip ||
            hand.loaded >= rounds.magazine ||
            inBag - entered <= 0
        )
            hand.reload = null;
        else hand.reload.nextAt += rounds.roundSeconds;
    }
    return entered;
}

/** What `undoLoad` takes: the rounds a refused load put in, the rounds
 *  it threw out, a speedloader's cylinder or none, the hand's magazine and
 *  reload as the load was sent, and whether the room refused it as early,
 *  for its timing. */
export interface UndoLoadOptions {
    count: number;
    displaced: number;
    magazine: number;
    reload: HandReload | null;
    isEarly: boolean;
}

/** Takes back a load the room refused: the rounds it put in out, and the
 *  rounds it threw out back in, so a shot since keeps its round spent,
 *  where the hand holds the magazine they went into. A refusal for the
 *  room's timing leaves the reload to retry the round, as the room's time
 *  catches up. Any other ends the reload the round was loaded for, so the
 *  hand takes the room's count back (`settleHand`): such a refusal holds
 *  for every round, as a magazine the room holds fuller than the page
 *  counts, after shots it never spent, and the reload would never fill. */
export function undoLoad(
    hand: GunHand,
    { count, displaced, magazine, reload, isEarly }: UndoLoadOptions,
) {
    if (hand.magazine === magazine)
        hand.loaded = Math.max(0, hand.loaded - count + displaced);
    if (!isEarly && reload !== null && hand.reload === reload)
        hand.reload = null;
}

/** The shots a page sent the room and has no answer to yet: the page's
 *  number for each, with the game seconds of the last spend the page had
 *  seen as it sent it. The room answers each with its verdict, its
 *  refusal, or the round its magazine spent on it, and judges a page's
 *  shots in the order sent. */
export type ShotLedger = Map<number, number>;

/** The magazine's record of the last shot it spent a round on: the
 *  page's number for it and the game seconds it landed at. */
export interface SpentShot {
    id: number;
    landedAtSeconds: number;
}

/** An empty ledger. */
export function createShotLedger(): ShotLedger {
    return new Map();
}

/** Notes `shot` sent while the page's magazine showed `seen` as its last
 *  spend. A number no higher than one waiting means a new connection
 *  numbers its shots from 0 again, so the old ones are dropped: that
 *  connection's room answers none. */
export function noteShotSent(
    ledger: ShotLedger,
    shot: number,
    seen: SpentShot | null,
) {
    for (const waiting of ledger.keys())
        if (waiting >= shot) {
            ledger.clear();
            break;
        }
    ledger.set(shot, seen?.landedAtSeconds ?? -Infinity);
}

/** Notes the room's verdict or refusal on `shot`, which answers every shot
 *  sent before it too. */
export function answerShot(ledger: ShotLedger, shot: number) {
    for (const waiting of ledger.keys())
        if (waiting <= shot) ledger.delete(waiting);
}

/** Notes the magazine's last spent shot, which answers every shot up to
 *  it. Only a spend newer than the one the page saw as it sent a shot
 *  answers it: a page joins with every spend of an earlier connection
 *  already in its snapshot, so one of those never answers a new shot under
 *  a number it reuses. */
export function noteShotSpent(ledger: ShotLedger, spent: SpentShot | null) {
    if (!spent) return;
    for (const [waiting, seen] of ledger)
        if (waiting <= spent.id && spent.landedAtSeconds > seen)
            ledger.delete(waiting);
}

/** Seconds the page waits, once every shot and round is answered, before
 *  it takes the step's count of the rounds loaded: a room's snapshot can
 *  land a frame or two after its answer. */
export const settleSeconds = 0.3;

/** What `answerHandShots` reads beside the ledger: whether the page's room
 *  holds it, and the magazine's record of its last spent shot. */
export interface HandShotsOptions {
    isJoined: boolean;
    lastShot: SpentShot | null;
}

/** Answers the page's shots in flight from the step's word. On a page in a
 *  room, it drops them where the room dropped the page, which answers
 *  none, and answers each the magazine spent a round on. Alone, each
 *  shot's own send answers it, and the magazine's last shot names a fire
 *  command's request id, so neither runs. */
export function answerHandShots(
    world: World,
    ledger: ShotLedger,
    { isJoined, lastShot }: HandShotsOptions,
) {
    if (isAuthoritative(world)) return;
    if (!isJoined) ledger.clear();
    noteShotSpent(ledger, lastShot);
}

/** When the hand last had something in flight, on the page's clock in
 *  seconds, which `settleHand` keeps. */
export interface HandSettle {
    settledAt: number;
}

/** What `settleHand` reads: the step's count of the hand's gun and the
 *  kind it holds, whether a shot, a round or a reload is in flight, and
 *  the page's clock. */
export interface HandSettleOptions {
    counted: number;
    countedKind?: RoundKind;
    isInFlight: boolean;
    now: number;
}

/** Takes the step's count and kind of the hand's gun back where the two
 *  part and nothing has been in flight for `settleSeconds`, in a room and
 *  alone alike, as after a restart, a refused shot or a gun new to the
 *  bag, which comes loaded. */
export function settleHand(
    hand: GunHand,
    settle: HandSettle,
    { counted, countedKind = hand.kind, isInFlight, now }: HandSettleOptions,
) {
    if (isInFlight) settle.settledAt = now;
    if (
        (counted !== hand.loaded || countedKind !== hand.kind) &&
        now - settle.settledAt > settleSeconds
    ) {
        hand.loaded = counted;
        hand.kind = countedKind;
    }
}

/** The magazine's record of the last load it took rounds from the bag
 *  for: the page's number for the load and the game seconds it landed at,
 *  in the same update as the bag it took them from. */
export interface AppliedLoad {
    id: number;
    loadedAtSeconds: number;
}

/** Rounds a page sent the room to take from the bag as they went into
 *  the gun: the page's number for the load, the rounds' bag item and how
 *  many, the game seconds of the last load the page had seen as it sent
 *  it, and whether the room's record and its answer came. */
export interface SentLoad {
    id: number;
    item: string;
    count: number;
    seenAtSeconds: number;
    isApplied: boolean;
    isAnswered: boolean;
}

/** The loads a page sent and has not seen through, oldest first, and the
 *  number the next takes. The room's answer and its update of the bag
 *  reach the page on different frames, in either order, so the bag is
 *  read beside the magazine's record of the last load, which the same
 *  update carries: `readBagRounds`. */
export interface LoadLedger {
    loads: SentLoad[];
    nextId: number;
}

/** An empty ledger. */
export function createLoadLedger(): LoadLedger {
    return { loads: [], nextId: 1 };
}

/** Notes `count` rounds of `item` sent for the room to take, while the
 *  magazine showed `seen` as its last load; answers the note, whose `id`
 *  the command carries. */
export function noteLoadSent(
    ledger: LoadLedger,
    item: string,
    count: number,
    seen: AppliedLoad | null,
): SentLoad {
    const load = {
        id: ledger.nextId,
        item,
        count,
        seenAtSeconds: seen?.loadedAtSeconds ?? -Infinity,
        isApplied: false,
        isAnswered: false,
    };
    ledger.nextId += 1;
    ledger.loads.push(load);
    return load;
}

/** Notes the room's answer to `load`. A refused load took nothing, and
 *  one a lost room left unknown has no record to wait on, so the bag's own
 *  count holds its rounds again. */
export function answerLoad(
    ledger: LoadLedger,
    load: SentLoad,
    status: CommandStatus,
) {
    load.isAnswered = true;
    const index = ledger.loads.indexOf(load);
    if (index >= 0 && (status !== CommandStatus.Accepted || load.isApplied))
        ledger.loads.splice(index, 1);
}

/** Rounds of `item` sent and not yet answered: what a round fired before
 *  the room took it waits on. */
export function countUnansweredRounds(ledger: LoadLedger, item: string) {
    let count = 0;
    for (const load of ledger.loads)
        if (load.item === item && !load.isAnswered) count += load.count;
    return count;
}

/** Rounds of `item` the page may still load from a bag the room says
 *  holds `bag`, beside `applied`, the magazine's record of the last load,
 *  read from the same update: the bag less the rounds of each load sent
 *  that the record does not cover. Only a record newer than the one the
 *  page saw as it sent a load covers it, so an earlier connection's
 *  record never covers a new load that reuses its number. */
export function readBagRounds(
    ledger: LoadLedger,
    item: string,
    bag: number,
    applied: AppliedLoad | null,
) {
    let held = 0;
    for (let index = 0; index < ledger.loads.length; index++) {
        const load = ledger.loads[index];
        if (
            applied &&
            load.id <= applied.id &&
            applied.loadedAtSeconds > load.seenAtSeconds
        )
            load.isApplied = true;
        if (load.isApplied && load.isAnswered) ledger.loads.splice(index--, 1);
        else if (load.item === item && !load.isApplied) held += load.count;
    }
    return Math.max(0, bag - held);
}

/** What the crosshair shows of `hand` at `now`: reloading through a
 *  reload, empty with no round loaded, cooling down through its action's
 *  cycle, and ready otherwise. */
export function readHandReadiness(hand: GunHand, now: number) {
    if (hand.reload !== null) return WeaponReadiness.Reloading;
    if (hand.loaded <= 0) return WeaponReadiness.Empty;
    if (now + timeSlack < hand.readyAt) return WeaponReadiness.Cooldown;
    return WeaponReadiness.Ready;
}

/** How far `hand`'s reload has come at `now`, from 0 to 1, for the
 *  crosshair's reload ring: a clip by its time, a round at a time by the
 *  rounds this reload has put in with the next one's share, over the
 *  rounds it loads in all with `inBag` still in the bag, as
 *  `advanceReload` loads them. So a reload after two shots starts empty
 *  and fills in two rounds. Undefined with no reload. */
export function readReloadShare(hand: GunHand, now: number, inBag = Infinity) {
    const reload = hand.reload;
    if (reload === null) return undefined;
    const { rounds } = weaponData[hand.gun];
    const seconds =
        rounds.load === LoadKind.Clip && reload.load === LoadKind.Clip
            ? rounds.clipSeconds
            : rounds.load === LoadKind.Speedloader
              ? rounds.loaderSeconds
              : rounds.roundSeconds;
    const next = Math.min(1, Math.max(0, 1 - (reload.nextAt - now) / seconds));
    //  No ring where the bag can load no more, as the loader counts it.
    if (reload.load === LoadKind.Speedloader)
        return readReloadCount(hand.gun, hand.loaded, inBag) > hand.loaded
            ? next
            : undefined;
    const until = Math.min(rounds.magazine, hand.loaded + inBag);
    if (until <= hand.loaded) return undefined;
    if (reload.load !== LoadKind.ByHand) return next;
    return Math.min(
        1,
        Math.max(0, (hand.loaded - reload.from + next) / (until - reload.from)),
    );
}

/** What the crosshair shows of `hand` at `now` while the character
 *  sprints or has put the gun down for a swing or a holster: a reload's
 *  ring stays through a sprint, as the reload runs on, and goes with the
 *  gun put down; otherwise either puts it down. */
export function readCrosshairReadiness(
    hand: GunHand,
    now: number,
    { isSprinting, isPutDown }: { isSprinting: boolean; isPutDown: boolean },
) {
    if (isPutDown) return WeaponReadiness.Unavailable;
    if (isSprinting && hand.reload === null) return WeaponReadiness.Unavailable;
    return readHandReadiness(hand, now);
}

/** Seconds `gun`'s whole reload takes from empty: its clip, its
 *  speedloader, or each round by hand. */
export function measureFullReloadSeconds(gun: WeaponId) {
    const { rounds } = weaponData[gun];
    if (rounds.load === LoadKind.Clip) return rounds.clipSeconds;
    if (rounds.load === LoadKind.Speedloader) return rounds.loaderSeconds;
    return rounds.magazine * rounds.roundSeconds;
}

/** Seconds from the first of `hits` shots of `gun` to the last, as the
 *  balance counts a time to kill: a cycle between two shots, and a whole
 *  reload where the magazine runs out between them, the hand load's six
 *  rounds, a speedloader or the rifle's clip. */
export function measureTimeToKill(gun: WeaponId, hits: number) {
    const { cycleSeconds, rounds } = weaponData[gun];
    const reloadSeconds = measureFullReloadSeconds(gun);
    let seconds = 0;
    for (let shot = 1; shot < hits; shot++)
        seconds += shot % rounds.magazine === 0 ? reloadSeconds : cycleSeconds;
    return seconds;
}
