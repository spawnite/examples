import {
    addOrSetTrait,
    addSpeedModifier,
    addTrait,
    ControlledTrait,
    createAdded,
    createChanged,
    createQuery,
    createRemoved,
    defineTrait,
    findCharacter,
    HitZonesTrait,
    ModelTrait,
    Or,
    readField,
    removeTrait,
    readEach,
    readInput,
    isRoomWorld,
    readGameSeconds,
    readSecondsSince,
    readSecondsUntil,
    ReadOnly,
    Reach,
    removeSpeedModifier,
    setTrait,
    TransformTrait,
    With,
    type AuthoritativeStep,
    type Authority,
    type Damage,
    type Entity,
    type HitZone,
    type PredictedStep,
    type ShotRule,
    type World,
    ItemInHandTrait,
} from "@spawnite/engine/core";
import {
    addItem,
    countItem,
    countItemSpace,
    countStacks,
    InventoryTrait,
    removeItem,
} from "@spawnite/engine/inventory";
import { readStandingCommands } from "../deep/downed";
import {
    isHeavyBodied,
    ShadeKind,
    ShadeNoticeTrait,
    ShadeTrait,
} from "../night/shades";
import { isFlinching, ShadeHitTrait } from "../creatures/flinch";
import { HitSide } from "../creatures/shadeHits";
import { readStepClawSeconds } from "../night/claw";
import { readShadeClipSeconds } from "../night/siege";
import {
    KindPose,
    readKindBlowPose,
    readKindGait,
    readKindNoticePose,
    isHitSince,
    readKindRoarPose,
    readKindZones,
    hasKindTimeline,
    isKindZonedAt,
    KindTimeline,
    readKindTimelinePose,
    type KindHead,
    type RiggedKind,
    readHitZones,
} from "./cores";
import {
    measureFullReloadSeconds,
    type AppliedLoad,
    type SpentShot,
} from "./hand";
import {
    aimSlow,
    aimSlowMore,
    weaponData,
    weaponIds,
    GunRefusal,
    isGunId,
    LoadKind,
    readFamily,
    readReloadStart,
    readRoundItem,
    retiredRoundItems,
    RoundKind,
    roundKinds,
    type GunFamily,
    type WeaponId,
} from "./arms";
import { arms } from "./arms.plugin";
import { endGetUpGrace } from "../night/grace";
import { PineBossTrait, PineBossTurnTrait } from "../pine/eventTrait";
import { pineBossBetween, pineKneel } from "../pine/bossRules";
import { PineBossBrandTrait, readThrowClipSeconds } from "../pine/brand";
import {
    ashenModelName,
    runnerModelName,
    throwerModelName,
} from "./ashenNames";

//  The guns' rules in the room: each gun's magazine, the rounds a reload
//  takes from the bag, the creatures' cores and the aim's slow. The gun in
//  hand is the hotbar's: the inventory arms the character with the item in
//  hand alone. The roster's rule on a hit is the game's hit rule's, in
//  `../night/roster.ts`.

/** The gun in `character`'s hand, the hotbar's item in hand where it is a
 *  gun, on every page; null for none. */
export function readGunInHand(character: Entity): WeaponId | null {
    const item = character.get(ItemInHandTrait)?.right;
    return item && isGunId(item) ? item : null;
}

const holders = createQuery(With(InventoryTrait, ControlledTrait));
const shades = createQuery(ShadeTrait);

/** No weapon's number: an empty magazine's start. */
const noRounds: Partial<Record<WeaponId, number>> = {};

/** No weapon's kind: every magazine holds plain rounds. */
const noKinds: Partial<Record<WeaponId, RoundKind>> = {};

/** No family's choice: every family loads plain rounds. */
const noChoices: Partial<Record<GunFamily, RoundKind>> = {};
/** The reload a family's last choice asks for: the count of choices
 *  written so far, the gun whose slot chose, and the kind. No gun where
 *  the write chose for none, as the bench's first craft does, which asks
 *  no reload and ends any it follows. */
export interface ChoiceReload {
    count: number;
    gun: WeaponId | null;
    kind: RoundKind;
}

const noReloads: Partial<Record<GunFamily, ChoiceReload>> = {};

/** Each weapon's rounds loaded, as the room counts them, where its
 *  loading stands on the room's clock, and the page's number for the last
 *  shot a round was spent on. The loading's second is the one the next
 *  rounds' timing counts from: moved on by each load by exactly the seconds
 *  its rounds take, set by each shot as `spendRound` says, and none while the
 *  weapon is out of the bag. The room's own magazine, which a shot spends
 *  and a reload fills no faster than the weapon loads, so a page's slack
 *  never adds up. The page holds its own count for the hand, takes this
 *  one back where they part, and reads `lastShot`, the page's number for
 *  the shot and the room's step it landed at, as its shots' answer, and
 *  `lastLoad` the load's number and game seconds, beside the bag it took from.
 *  A game played alone counts on its step the same way; there `lastShot`
 *  names the fire command's request id, and each shot's own send answers
 *  it on the page. */
export const MagazineTrait = defineTrait(
    "armsMagazine",
    {
        loaded: () => ({ ...noRounds }),
        loadFromAtSeconds: () => ({ ...noRounds }),
        lastShot: (): SpentShot | null => null,
        lastLoad: (): AppliedLoad | null => null,
        /** The kind of round each weapon's magazine holds, plain where
         *  left out: a magazine holds one kind. */
        kind: () => ({ ...noKinds }),
        /** The kind each gun family's next reload loads, plain where left
         *  out: the kind the player chose, or the kind a first craft chose.
         *  A load never writes it. */
        selected: () => ({ ...noChoices }),
        /** The reload each gun family's last choice asks for, written
         *  with `selected` and never saved: the player's page reloads the
         *  named gun once for each count. */
        choiceReload: () => ({ ...noReloads }),
        /** The kind of round each weapon's last shot spent, whose tier its
         *  hit deals. */
        shotKind: () => ({ ...noKinds }),
    },
    { reach: Reach.Owner },
);

const Added = createAdded();
const Changed = createChanged();
const Removed = createRemoved();
const writtenHolders = createQuery(
    Or(
        Added(InventoryTrait, ControlledTrait, MagazineTrait),
        Changed(InventoryTrait, MagazineTrait),
        Removed(MagazineTrait),
    ),
    With(InventoryTrait, ControlledTrait),
);
const holdersWithMagazines = createQuery(
    ReadOnly(MagazineTrait),
    With(InventoryTrait, ControlledTrait),
);
const startedGuns = new WeakSet<World>();
const pendingGuns = new Set<Entity>();

/** The second each weapon's last accepted load was due, which a shot's
 *  timing starts no earlier than, so a load taken early leaves its slack
 *  out of the next. Only the world that decides outcomes keeps it. */
const LoadDueTrait = defineTrait(
    "armsLoadDue",
    { dueAtSeconds: () => ({ ...noRounds }) },
    { reach: Reach.Authority },
);

/** The kind of round `gun`'s magazine on `character` holds, as the room
 *  counts it. */
export function readLoadedKind(character: Entity, gun: WeaponId) {
    return character.get(MagazineTrait)?.kind[gun] ?? RoundKind.Plain;
}

/** The kind `gun`'s family loads next on `character`: the kind chosen
 *  or first crafted. */
export function readSelectedKind(character: Entity, gun: WeaponId) {
    return (
        character.get(MagazineTrait)?.selected[readFamily(gun)] ??
        RoundKind.Plain
    );
}

/** Spends a round of `gun`'s magazine on `character` and records its kind,
 *  which the hit deals: the ammo rule as it takes a shot, in a room and
 *  alone. The loading's timing starts where a reload asked for at the shot
 *  would start (`readReloadStart`), counted from the last load's due second
 *  where the shot came before it. */
function spendRound(
    writer: Authority,
    character: Entity,
    gun: WeaponId,
    landedAtSeconds: number,
    lastShot: SpentShot | null,
) {
    const left = readLoaded(character, gun) - 1;
    const due = character.get(LoadDueTrait)?.dueAtSeconds[gun];
    writeMagazine(
        writer,
        character,
        gun,
        left,
        readReloadStart(
            gun,
            due === undefined
                ? landedAtSeconds
                : Math.max(landedAtSeconds, due),
            left,
        ),
        lastShot,
    );
    const held = character.get(MagazineTrait);
    if (held)
        setTrait(writer, character, MagazineTrait, {
            shotKind: {
                ...held.shotKind,
                [gun]: readLoadedKind(character, gun),
            },
        });
}

/** The kind of round behind a hit's damage: the ammo rule spends the
 *  shot's round as it takes the shot, in a room and alone, and records its
 *  kind. Plain for every hit not a gun's. */
export function readHitKind(damage: Damage): RoundKind {
    const gun = damage.weapon;
    const shooter = damage.source;
    if (!gun || !isGunId(gun) || !shooter) return RoundKind.Plain;
    return shooter.get(MagazineTrait)?.shotKind[gun] ?? RoundKind.Plain;
}

/** Rounds of `kind` for `gun` in `character`'s bag: endless for a gun's
 *  plain round. */
export function countRounds(
    character: Entity,
    gun: WeaponId,
    kind: RoundKind = RoundKind.Plain,
) {
    const item = readRoundItem(gun, kind);
    return item === null ? Infinity : countItem(character, item);
}

/** Every counted round for `gun` in `character`'s bag: its crafted
 *  tiers. A gun's plain round never runs out, so it counts none. */
export function countRoundsInBag(character: Entity, gun: WeaponId) {
    let count = 0;
    for (const kind of roundKinds) {
        const item = readRoundItem(gun, kind);
        if (item !== null) count += countItem(character, item);
    }
    return count;
}

/** Rounds of `gun` loaded in `character`'s weapon, as the room counts
 *  them. */
export function readLoaded(character: Entity, gun: WeaponId) {
    return character.get(MagazineTrait)?.loaded[gun] ?? 0;
}

/** Seconds a load may land ahead of the weapon's timing, for a page's
 *  frames and its link's jitter: a quarter of a second, given once, since
 *  each load moves the timing on by the rounds' own seconds and a shot's
 *  timing starts no earlier than the last load's due second
 *  (`LoadDueTrait`). */
const loadSlackSeconds = 0.25;

/** Writes `gun`'s loaded rounds and its loading's second on `character`,
 *  none for a weapon out of the bag, and the last shot spent where given. */
function writeMagazine(
    authority: Authority,
    character: Entity,
    gun: WeaponId,
    loaded: number,
    loadFromAtSeconds: number | undefined,
    lastShot?: SpentShot | null,
) {
    const held = character.get(MagazineTrait);
    const value = {
        loaded: { ...held?.loaded, [gun]: loaded },
        loadFromAtSeconds: {
            ...held?.loadFromAtSeconds,
            [gun]: loadFromAtSeconds,
        },
        lastShot: lastShot === undefined ? (held?.lastShot ?? null) : lastShot,
    };
    if (held) setTrait(authority, character, MagazineTrait, value);
    else addTrait(authority, character, MagazineTrait, value);
}

/** Records the load `id` as the last whose rounds `character`'s bag gave,
 *  at `step`'s game seconds: in the step that takes them, so the page reads the
 *  record in the same update as the bag. */
function writeLastLoad(step: AuthoritativeStep, character: Entity, id: number) {
    const held = character.get(MagazineTrait);
    const lastLoad = { id, loadedAtSeconds: readGameSeconds(step) };
    if (held) setTrait(step, character, MagazineTrait, { ...held, lastLoad });
    else addTrait(step, character, MagazineTrait, { lastLoad });
}

/** Seconds `count` rounds of `gun` take to go in with `loaded` already
 *  in: a speedloader whole, a clip into an empty gun whole, else a round
 *  each `roundSeconds`, as the page's hand loads them. */
function measureLoadSeconds(gun: WeaponId, count: number, loaded: number) {
    const { rounds } = weaponData[gun];
    if (rounds.load === LoadKind.Speedloader) return rounds.loaderSeconds;
    return rounds.load === LoadKind.Clip && loaded === 0
        ? rounds.clipSeconds
        : rounds.roundSeconds * count;
}

/** Refuses a shot from a weapon the step counts empty, and spends a round
 *  of its count on one that passes, in a room and alone: last among the
 *  weapon's rules, so a shot another rule refuses spends none. A round
 *  spent ends the shooter's get-up grace (`../night/grace.ts`). A shot
 *  restarts the weapon's loading timing, as it breaks off a reload, from
 *  the cycle's end unless the gun fills an empty magazine in one motion. */
export const ammoRule: ShotRule = ({
    world,
    authority,
    shooter,
    claim,
    landedAtSeconds,
}) => {
    if (!isGunId(claim.weapon)) return undefined;
    if (readLoaded(shooter, claim.weapon) <= 0)
        return "The shooter's weapon holds no round.";
    spendRound(
        authority,
        shooter,
        claim.weapon,
        landedAtSeconds,
        claim.id === undefined ? null : { id: claim.id, landedAtSeconds },
    );
    endGetUpGrace(world, shooter);
    return undefined;
};

/** Whether any rounds have no loading timing, as after a refused return. */
export function hasUntimedRounds(
    loaded: Partial<Record<WeaponId, number>>,
    timing: Partial<Record<WeaponId, number>>,
): boolean {
    for (const gun of weaponIds)
        if ((loaded[gun] ?? 0) > 0 && timing[gun] === undefined) return true;
    return false;
}

/** Reconciles holders that gained control or whose bag or magazine changed.
 *  Retries each tick while a removed gun still has rounds to return. */
export function holdGuns(step: AuthoritativeStep) {
    const world = step.world;
    pendingGuns.clear();
    if (!startedGuns.has(world)) {
        startedGuns.add(world);
        readEach(world, holders, (_, character) => pendingGuns.add(character));
    } else {
        // ponytail: A game system cannot see a checkpoint restore. Rebuild
        // pending returns from current holders each tick. An engine restore
        // signal would let us keep the set between ticks.
        readEach(world, holdersWithMagazines, ([magazine], character) => {
            if (hasUntimedRounds(magazine.loaded, magazine.loadFromAtSeconds))
                pendingGuns.add(character);
        });
    }
    readEach(world, writtenHolders, (_, character) =>
        pendingGuns.add(character),
    );
    let wroteInputs = false;
    for (const character of pendingGuns) {
        const wrote = reconcileGuns(step, character);
        wroteInputs ||= wrote;
    }
    pendingGuns.clear();
    // Consume the bag and magazine writes we just reconciled. Trait
    // listeners and later systems run after this drain, so their writes
    // still reach the next pass.
    if (wroteInputs) readEach(world, writtenHolders, () => undefined);
}

/** Keeps one holder's magazines to its bag and reports writes. */
function reconcileGuns(step: AuthoritativeStep, character: Entity) {
    const stacks = readField(character, InventoryTrait, "stacks");
    if (!stacks) return false;
    let wroteInputs = false;
    for (const item of retiredRoundItems) {
        const count = countStacks(stacks, item);
        if (count > 0 && removeItem(step, character, { item, count }) > 0)
            wroteInputs = true;
    }
    //  On both paths, a room and alone. A weapon taken into the bag
    //  starts its loading timing now; one that left it gives its loaded
    //  rounds back, as many as the bag takes, the rest kept for a later
    //  step, and has no timing until it comes back.
    const now = readGameSeconds(step);
    //  One copy of the record a character, taken again only after a
    //  write, since a gun's check reads what the writes before it left.
    let magazine = character.get(MagazineTrait);
    for (const gun of weaponIds) {
        const loaded = magazine?.loaded[gun];
        const loadFromAtSeconds = magazine?.loadFromAtSeconds[gun];
        if (countStacks(stacks, gun) > 0) {
            if (loaded === undefined) {
                writeMagazine(
                    step,
                    character,
                    gun,
                    weaponData[gun].rounds.magazine,
                    now,
                );
                magazine = character.get(MagazineTrait);
                wroteInputs = true;
            } else if (loadFromAtSeconds === undefined) {
                writeMagazine(step, character, gun, loaded ?? 0, now);
                magazine = character.get(MagazineTrait);
                wroteInputs = true;
            }
            continue;
        }
        //  A gun gone from the bag ends the reload a choice asked of it,
        //  so it reloads nothing should it come back.
        const family = readFamily(gun);
        const asked = magazine?.choiceReload[family];
        if (asked?.gun === gun) {
            setTrait(step, character, MagazineTrait, {
                choiceReload: {
                    ...magazine?.choiceReload,
                    [family]: endChoiceReload(asked),
                },
            });
            magazine = character.get(MagazineTrait);
        }
        if (loaded === undefined) continue;
        //  `readLoadedKind`'s answer, from the copy held.
        const item = readRoundItem(gun, magazine?.kind[gun] ?? RoundKind.Plain);
        const returned =
            item === null
                ? loaded
                : loaded > 0
                  ? addItem(step, character, { item, count: loaded })
                  : 0;
        if (returned > 0 || loadFromAtSeconds !== undefined) {
            writeMagazine(step, character, gun, loaded - returned, undefined);
            magazine = character.get(MagazineTrait);
            wroteInputs = true;
        }
    }
    return wroteInputs;
}

/** Gives every creature its zones, the 2x core and the parts of its look
 *  past its capsule, on whichever path spawned it: the watchers', the
 *  siege's or a stand-in's; and sets each heavy's head to its pose. A
 *  creature wearing its model holds none: the engine judges it on its
 *  bones. */
export function addHitZones(step: AuthoritativeStep) {
    let samples = ashenFeet.get(step.world);
    if (!samples) {
        samples = { now: createFeetBuffer(), before: createFeetBuffer() };
        ashenFeet.set(step.world, samples);
    }
    const before = samples.now;
    const now = samples.before;
    samples.before = before;
    samples.now = now;
    now.positions.clear();
    now.count = 0;
    ashenFeetBefore = before.positions;
    ashenFeetNow = now;
    readEach(step.world, shades, ([shade], entity) => {
        const zones = entity.get(HitZonesTrait);
        if (isModelled(shade.kind, entity)) {
            //  The engine judges the common and the thrower on their
            //  model's fitted shapes, the head on its `Head` bone, posed
            //  from their records.
            if (zones) removeTrait(step, entity, HitZonesTrait);
        } else if (isHeavyBodied(shade.kind)) {
            const pose = readKindStepPose(step, entity, shade.kind);
            if (!zones || !isKindZonedAt(shade.kind, zones, pose))
                writeZones(
                    step,
                    entity,
                    readKindZones(shade.kind, pose),
                    !zones,
                );
        } else if (!zones)
            writeZones(step, entity, readHitZones(shade.kind), true);
    });
}

/** Whether `entity`, a creature of `kind`, is a common Ashen, a runner or
 *  a thrower wearing its model, which the engine judges on its bones. */
function isModelled(kind: ShadeKind, entity: Entity) {
    const model = readField(entity, ModelTrait, "name");
    if (kind === ShadeKind.Shade)
        return model === ashenModelName || model === runnerModelName;
    if (kind === ShadeKind.Caster) return model === throwerModelName;
    return false;
}

interface AshenFeet {
    x: number;
    z: number;
}

interface FeetBuffer {
    positions: Map<Entity, AshenFeet>;
    pool: AshenFeet[];
    count: number;
}

interface FeetSamples {
    now: FeetBuffer;
    before: FeetBuffer;
}

function createFeetBuffer(): FeetBuffer {
    return { positions: new Map(), pool: [], count: 0 };
}

//  A world swaps two buffers so the current step cannot overwrite the
//  previous one while it measures speed.
const ashenFeet = new WeakMap<World, FeetSamples>();
let ashenFeetNow = createFeetBuffer();
let ashenFeetBefore = ashenFeetNow.positions;

/** Metres a second an Ashen covered since the step before, and its feet
 *  kept for the next. */
function readAshenSpeed(step: AuthoritativeStep, entity: Entity) {
    const at = entity.get(TransformTrait)?.position;
    const before = ashenFeetBefore.get(entity);
    if (at) {
        let feet = ashenFeetNow.positions.get(entity);
        if (!feet) {
            feet = ashenFeetNow.pool[ashenFeetNow.count++] ??= { x: 0, z: 0 };
            ashenFeetNow.positions.set(entity, feet);
        }
        feet.x = at.x;
        feet.z = at.z;
    }
    return at && before && step.deltaSeconds > 0
        ? Math.hypot(at.x - before.x, at.z - before.z) / step.deltaSeconds
        : 0;
}

/** Whether `entity`'s notice is the Pine's Warden's roar: the Pine's
 *  boss, of a kind with a roar. */
const isPineRoar = (kind: RiggedKind, entity: Entity) =>
    hasKindTimeline(kind, KindTimeline.Roar) && entity.has(PineBossTrait);

/** The pose a heavy's head stands in this step, in the order the herd
 *  picks their clips: its blow's moment; its flinch, frame by frame on the
 *  side struck since its last hit where its kind follows one; the Pine's
 *  boss's kneel, frame by frame from its start; outside a flinch, the
 *  Pine's Warden's roar for the roar's own length unless a hit cut it, or
 *  another's notice through its 0.4 s; its turn in place; then its speed.
 *  The Pine's boss's throw of its brand follows its blow, ahead of all. */
function readKindStepPose(
    step: AuthoritativeStep,
    entity: Entity,
    kind: RiggedKind,
): KindHead {
    const speed = readAshenSpeed(step, entity);
    const blow = readKindBlowPose(kind, readStepBlowClipSeconds(step, entity));
    if (blow !== null) return blow;
    //  The Pine's boss's throw of its brand, which a hit never flinches.
    const thrown = readStepThrowPose(step, entity, kind);
    if (thrown) return thrown;
    const isSided = hasKindTimeline(kind, KindTimeline.FlinchLeft);
    const hit = entity.get(ShadeHitTrait);
    if (isSided && hit && hit.atSeconds >= 0) {
        const flinch = readKindTimelinePose(
            kind,
            hit.side === HitSide.Left
                ? KindTimeline.FlinchLeft
                : KindTimeline.FlinchRight,
            readSecondsSince(step, hit.atSeconds),
        );
        if (flinch) return flinch;
    }
    //  The Pine's boss's kneel outranks its roar and a notice, as a hit
    //  that meets its meter mid-roar drops it there.
    const kneelEnds = entity.get(PineBossTrait)?.kneelEndsAtSeconds ?? -1;
    const kneel =
        kneelEnds >= 0
            ? readKindTimelinePose(
                  kind,
                  KindTimeline.Kneel,
                  pineKneel.seconds - readSecondsUntil(step, kneelEnds),
              )
            : null;
    if (kneel) return kneel;
    if (isFlinching(step, entity)) {
        //  A flinch with no hit, a lamp's flare, plays no flinch's clip,
        //  so a kind with sided flinches stands where its gait draws it.
        if (!isSided) return KindPose.Upright;
    } else {
        const noticeAt = entity.get(ShadeNoticeTrait)?.atSeconds ?? -1;
        if (noticeAt >= 0) {
            //  The Pine's Warden's notice is its roar, for the roar's own
            //  length, and a hit since it began cuts it for good, as every
            //  page's notice cue does. The Heart's guardian notices as any
            //  heavy does.
            const since = readSecondsSince(step, noticeAt);
            const isCut = isHitSince(hit?.atSeconds ?? -1, noticeAt);
            const notice = isPineRoar(kind, entity)
                ? isCut
                    ? null
                    : readKindRoarPose(kind, since)
                : readKindNoticePose(kind, since);
            if (notice !== null) return notice;
        }
    }
    //  The Pine's boss's turn in place, each quarter one turn clip whole.
    const turn = entity.get(PineBossTurnTrait);
    if (turn && turn.atSeconds >= 0) {
        const since = readSecondsSince(step, turn.atSeconds);
        const quarter = pineBossBetween.quarterSeconds;
        if (since >= 0 && since < Math.abs(turn.quarters) * quarter) {
            const pose = readKindTimelinePose(
                kind,
                turn.quarters > 0
                    ? KindTimeline.TurnLeft
                    : KindTimeline.TurnRight,
                since % quarter,
            );
            if (pose) return pose;
        }
    }
    return readKindGait(kind, speed);
}

/** Adds `zones` to `entity`, or sets them where it holds some. */
function writeZones(
    step: AuthoritativeStep,
    entity: Entity,
    zones: HitZone[],
    isNew: boolean,
) {
    if (isNew) addTrait(step, entity, HitZonesTrait, zones);
    else setTrait(step, entity, HitZonesTrait, zones);
}

/** The pose of the Pine's boss's throw this step, null while it throws
 *  none. */
function readStepThrowPose(
    step: AuthoritativeStep,
    entity: Entity,
    kind: RiggedKind,
) {
    const brand = entity.get(PineBossBrandTrait);
    //  A kneel outranks a throw whose brand has left the hand.
    const isKneeling =
        (entity.get(PineBossTrait)?.kneelEndsAtSeconds ?? -1) >= 0;
    const seconds =
        brand && brand.atSeconds >= 0 && !isKneeling
            ? readThrowClipSeconds(readSecondsSince(step, brand.atSeconds))
            : null;
    return seconds === null
        ? null
        : readKindTimelinePose(kind, KindTimeline.Throw, seconds);
}

/** Whether a heavy's blow clip, or the Pine's boss's throw, plays this
 *  step, in the window the herd plays it (`stepBlow` in `ShadeHerd.tsx`)
 *  and its zones follow: a hit then plays no flinch. */
export const isKindBlowShown = (
    step: AuthoritativeStep,
    shade: Entity,
    kind: RiggedKind,
) =>
    readKindBlowPose(kind, readStepBlowClipSeconds(step, shade)) !== null ||
    readStepThrowPose(step, shade, kind) !== null;

/** Seconds into `shade`'s blow clip this step, as the herd plays it
 *  (`readShadeClipSeconds`). */
const readStepBlowClipSeconds = (step: AuthoritativeStep, shade: Entity) =>
    readShadeClipSeconds(
        shade,
        readStepClawSeconds(step, shade),
        readGameSeconds(step),
    );

/** Answers each load, in the order the step took them, in a room and
 *  alone: after the step's shots, so a load sent in a shot's own step
 *  lands after it, as a room judges a shot before its tick's commands. A
 *  load of a kind other than the magazine's empties it first, the crafted
 *  rounds back into the bag, since a magazine holds one kind. */
export function takeGunOrders(step: AuthoritativeStep) {
    const world = step.world;
    for (const order of readStandingCommands(step, arms.commands.load)) {
        const character = findCharacter(world, order.player);
        if (!character) {
            order.refuse(GunRefusal.NoCharacter);
            continue;
        }
        const { gun, count, id, kind } = order.payload;
        if (countItem(character, gun) === 0) {
            order.refuse(GunRefusal.NotHeld);
            continue;
        }
        if (countRounds(character, gun, kind) < count) {
            order.refuse(GunRefusal.NoRounds);
            continue;
        }
        //  A speedloader throws out the rounds in, so its rounds replace
        //  them, as does a load of another kind; any other load adds to
        //  them.
        const { rounds } = weaponData[gun];
        const loaded = readLoaded(character, gun);
        const isSwap = loaded > 0 && readLoadedKind(character, gun) !== kind;
        const kept =
            rounds.load === LoadKind.Speedloader || isSwap ? 0 : loaded;
        if (kept + count > rounds.magazine) {
            order.refuse(GunRefusal.MagazineFull);
            continue;
        }
        //  The rounds' timing counts from where the last load left it, or
        //  from a whole reload ago for a weapon left idle longer, and moves
        //  on by the rounds' own seconds: the slack is given once.
        const now = readGameSeconds(step);
        const loadFromAtSeconds =
            character.get(MagazineTrait)?.loadFromAtSeconds[gun];
        const from =
            loadFromAtSeconds === undefined
                ? now
                : loadFromAtSeconds +
                  Math.max(
                      0,
                      readSecondsSince(step, loadFromAtSeconds) -
                          measureFullReloadSeconds(gun),
                  );
        const due = from + measureLoadSeconds(gun, count, kept);
        //  The timing guards a remote page's clock: alone, the page's hand
        //  times its own reload on the same clock as the step.
        if (
            isRoomWorld(world) &&
            readSecondsUntil(step, due) > loadSlackSeconds
        ) {
            order.refuse(GunRefusal.StillLoading);
            continue;
        }
        //  The new kind's rounds leave first, which may free the slot the
        //  old kind's go back into; a bag that cannot take them all back
        //  refuses the swap, so no crafted round is lost.
        const item = readRoundItem(gun, kind);
        if (item !== null) removeItem(step, character, { item, count });
        const out = isSwap
            ? readRoundItem(gun, readLoadedKind(character, gun))
            : null;
        if (out !== null && countItemSpace(character, out) < loaded) {
            if (item !== null) addItem(step, character, { item, count });
            order.refuse(GunRefusal.BagFull);
            continue;
        }
        if (out !== null)
            addItem(step, character, { item: out, count: loaded });
        writeMagazine(step, character, gun, kept + count, due);
        const dueAtSeconds = {
            ...character.get(LoadDueTrait)?.dueAtSeconds,
            [gun]: due,
        };
        addOrSetTrait(step, character, LoadDueTrait, { dueAtSeconds });
        //  A load chooses nothing: only `chooseRounds` and the bench's
        //  first craft write the family's choice, so no reload, however
        //  late its rounds land, undoes the player's pick.
        writeKind(step, character, gun, kind);
        writeLastLoad(step, character, id);
        order.accept();
    }
}

/** Records that `gun`'s magazine on `character` holds `kind`. */
function writeKind(
    step: AuthoritativeStep,
    character: Entity,
    gun: WeaponId,
    kind: RoundKind,
) {
    const held = character.get(MagazineTrait);
    if (!held) return;
    setTrait(step, character, MagazineTrait, {
        kind: { ...held.kind, [gun]: kind },
    });
}

/** `asked` ended: a new count that asks no gun, so a page that saw the
 *  old count reloads nothing for it. */
export const endChoiceReload = (asked: ChoiceReload): ChoiceReload => ({
    count: asked.count + 1,
    gun: null,
    kind: asked.kind,
});

/** Each of `reloads` ended, as a restore ends them. */
export function endChoiceReloads(
    reloads: Partial<Record<GunFamily, ChoiceReload>> | undefined,
): Partial<Record<GunFamily, ChoiceReload>> {
    const ended: Partial<Record<GunFamily, ChoiceReload>> = {};
    for (const [family, asked] of Object.entries(reloads ?? {}))
        if (asked) ended[family as GunFamily] = endChoiceReload(asked);
    return ended;
}

/** Writes `kind` as the kind `family` loads next on `character`, and
 *  the reload it asks `gun` for, in one write. */
function writeChoice(
    step: AuthoritativeStep,
    character: Entity,
    family: GunFamily,
    kind: RoundKind,
    gun: WeaponId | null,
) {
    const held = character.get(MagazineTrait);
    const count = (held?.choiceReload[family]?.count ?? 0) + 1;
    const values = {
        selected: { ...held?.selected, [family]: kind },
        choiceReload: { ...held?.choiceReload, [family]: { count, gun, kind } },
    };
    if (held) setTrait(step, character, MagazineTrait, values);
    else addTrait(step, character, MagazineTrait, values);
}

/** Chooses `kind` for `gun`'s family on `character`, as the player chose
 *  it in `gun`'s slot, so the player's page reloads `gun` to it once. */
export function chooseKind(
    step: AuthoritativeStep,
    character: Entity,
    gun: WeaponId,
    kind: RoundKind,
) {
    writeChoice(step, character, readFamily(gun), kind, gun);
}

/** The reload `gun`'s family's last choice on `character` asks for, or
 *  null before any. */
export function readChoiceReload(
    character: Entity,
    gun: WeaponId,
): ChoiceReload | null {
    return character.get(MagazineTrait)?.choiceReload[readFamily(gun)] ?? null;
}

/** Chooses `kind` as the kind `family` loads next on `character`, for no
 *  gun, so no page reloads for it and a reload an earlier choice asked
 *  for ends: what the bench's first craft of a kind does. */
export function selectKind(
    step: AuthoritativeStep,
    character: Entity,
    family: GunFamily,
    kind: RoundKind,
) {
    writeChoice(step, character, family, kind, null);
}

const aimers = createQuery(ControlledTrait, TransformTrait);

/** Slows each character holding the aim to its aimed walk, on the tick
 *  the player pressed it: a predicted system, as the press is. */
export function slowAim(step: PredictedStep) {
    step.readEachPredicted(aimers, (_, character) => {
        if (readInput(character, arms.inputs.aiming))
            addSpeedModifier(step, character, {
                key: aimSlow,
                more: aimSlowMore,
            });
        else removeSpeedModifier(step, character, aimSlow);
    });
}
