import {
    addTrait,
    ClipSlot,
    createQuery,
    defineTrait,
    findCharacter,
    isClipPlayCurrent,
    playClip,
    readEach,
    readEvents,
    readReachedMarks,
    readGameSeconds,
    readGameSecondsAfter,
    readSecondsSince,
    setTrait,
    ShotJudgedEvent,
    stopClip,
    type AuthoritativeStep,
    type Entity,
    type ShotRule,
    type TraitRecord,
    UpperBodyClipTrait,
    ItemInHandTrait,
} from "@spawnite/engine/core";
import { readStandingCommands } from "../deep/downed";
import { isToolInRightHand } from "../woodsman/axeCarry";
import { GunRefusal, isGunId, WeaponId } from "./arms";
import { arms } from "./arms.plugin";
import {
    chamberedMark,
    drawSeconds,
    GunAction,
    gunClip,
    loadedMark,
    readCyclePlay,
    readReloadPlay,
    stowedMark,
    stowSeconds,
} from "./gunClips";
import { readGunInHand } from "./rules";
import { readHealInUse } from "../deep/heals";

//  The weapon's clips on the keeper's upper body, played by the room so
//  every page draws the same: the draw as a weapon comes to hand, the stow
//  as it is put away, a reload as the player starts one, the rifle's
//  rechamber after each shot the room takes, and between them the hold:
//  no clip, the upper body left to the gun's held pose, the weapon at its
//  low ready (`keeperHolds.ts`). A tool in the right hand, the hatchet or
//  the pick, owns it from its equip to its unequip's let-go, so the
//  weapon's clip stops through it, with no stow, and the draw plays once
//  the tool is back at his belt, as Rust puts one item away before the
//  next comes out (`../woodsman/toolCarry.ts`).

/** The weapon the keeper's upper body shows, and the play that shows it:
 *  the room's own record of its clips. */
export const GunPoseTrait = defineTrait("gunPose", {
    gun: null as WeaponId | null,
    /** The number `playClip` returned for the clip it plays now. */
    play: 0,
    action: GunAction.Draw,
    /** The rounds the reload it plays loads, which every page's hand
     *  carries; none outside a reload. */
    rounds: 0,
    /** The game seconds the weapon's last draw began at. No rule reads
     *  it: a test or a dump reads the draw's start and length from it. */
    drawnFromSeconds: 0,
    /** The game seconds that draw ends at, a tick's time: the weapon fires
     *  from the tick at or past it, on the room and on the player's page
     *  alike, as `isGunDrawnAt` reads it. A hold, a reload or a rechamber
     *  of the same weapon keeps both. */
    drawnAtSeconds: 0,
});

//  The shooters of the shots the room took since the last step, kept and
//  cleared each step, so a step makes no set.
const shooters = new Set<Entity>();

/** The weapon `character`'s right hand shows: the one in hand, or none
 *  while a tool is in it, from its equip to its unequip's let-go. */
function readShownGun(step: AuthoritativeStep, character: Entity) {
    if (isToolInRightHand(step, character)) return null;
    return readGunInHand(character);
}

/** What `GunPoseTrait` holds. */
type GunPoseRecord = TraitRecord<typeof GunPoseTrait>;

/** What a write of the pose names: its draw's moments only for a new
 *  draw, kept from the record where the weapon stays the same. */
type PoseWrite = Pick<GunPoseRecord, "gun" | "play" | "action"> &
    Partial<
        Pick<GunPoseRecord, "rounds" | "drawnFromSeconds" | "drawnAtSeconds">
    >;

function writePose(
    step: AuthoritativeStep,
    character: Entity,
    pose: PoseWrite,
) {
    const before = character.get(GunPoseTrait);
    const kept = before?.gun === pose.gun ? before : undefined;
    //  A weapon held with no draw on record, which no path writes today,
    //  counts as drawn from now.
    const now = readGameSeconds(step);
    const value: GunPoseRecord = {
        rounds: 0,
        drawnFromSeconds: kept?.drawnFromSeconds ?? now,
        drawnAtSeconds: kept?.drawnAtSeconds ?? now,
        ...pose,
    };
    if (character.has(GunPoseTrait))
        setTrait(step, character, GunPoseTrait, value);
    else addTrait(step, character, GunPoseTrait, value);
}

/** The share of the way from the holster to the hold `character`'s
 *  upper body stands at on `step`'s tick, from 0 to 1: how far into its
 *  draw, or how far back from the end of its stow; at the hold for any
 *  other play. */
function readDrawShare(
    step: AuthoritativeStep,
    character: Entity,
    pose: GunPoseRecord,
) {
    const upper = character.get(UpperBodyClipTrait);
    if (!upper || !isClipPlayCurrent(character, pose.play)) return 1;
    const seconds =
        upper.start + readSecondsSince(step, upper.atSeconds) * upper.speed;
    if (pose.action === GunAction.Draw)
        return Math.min(1, seconds / drawSeconds);
    if (pose.action === GunAction.Stow)
        return Math.max(0, 1 - seconds / stowSeconds);
    return 1;
}

/** Plays `gun`'s draw on `character` from `share` of the way out of its
 *  holster, held on its last frame until the hold takes over, and writes
 *  the pose. */
function playDraw(
    step: AuthoritativeStep,
    character: Entity,
    gun: WeaponId,
    share = 0,
) {
    const start = Math.min(share, 1) * drawSeconds;
    const play = playClip(step, character, gunClip(gun, GunAction.Draw), {
        slot: ClipSlot.UpperBody,
        start,
        hold: true,
    });
    writePose(step, character, {
        gun,
        play,
        action: GunAction.Draw,
        drawnFromSeconds: readGameSeconds(step),
        drawnAtSeconds: readGameSecondsAfter(step, drawSeconds - start),
    });
}

/** Whether `pose`, a keeper's `GunPoseTrait`, holds `gun` drawn at
 *  `atSeconds`: the weapon in it, not put away, and its draw at its end.
 *  The one answer the room's `drawnRule` and the player's page's trigger
 *  both read, so the two never part by a tick. */
export function isGunDrawnAt(
    pose: Readonly<GunPoseRecord> | undefined,
    gun: WeaponId,
    atSeconds: number,
) {
    return (
        pose !== undefined &&
        pose.gun === gun &&
        pose.action !== GunAction.Stow &&
        atSeconds >= pose.drawnAtSeconds
    );
}

/** Refuses a shot from a weapon the room's pose of it does not hold
 *  drawn at the tick the shot names, as a gun put away is refused: one
 *  sent through its draw, or while a tool goes back to the belt before
 *  it. The room judges a shot after its step before that tick, so a shot
 *  that arrives in time reads the record as it stood then. A late one is
 *  judged as it lands, before any command its page sent after it, so the
 *  record still answers its page's choices up to the shot. */
export const drawnRule: ShotRule = ({ shooter, claim, tickAtSeconds }) => {
    if (!isGunId(claim.weapon)) return undefined;
    if (isGunDrawnAt(shooter.get(GunPoseTrait), claim.weapon, tickAtSeconds))
        return undefined;
    return `The shooter's ${claim.weapon} is not drawn at tick ${claim.tick}.`;
};

/** Lets `character`'s upper body go from what `pose` plays to `gun`'s held
 *  pose, the weapon at its low ready, and writes the hold: the draw's
 *  action with no play. The body eases from the clip into the pose. */
function holdGun(
    step: AuthoritativeStep,
    character: Entity,
    pose: GunPoseRecord | undefined,
    gun: WeaponId,
) {
    if (pose && pose.play !== 0) stopClip(step, character, { play: pose.play });
    writePose(step, character, { gun, play: 0, action: GunAction.Draw });
}

/** Plays `gun`'s stow on `character` from `share` of the way out of its
 *  holster, held on its last frame until its mark lets the upper body go,
 *  and writes the pose. */
function playStow(
    step: AuthoritativeStep,
    character: Entity,
    gun: WeaponId,
    share: number,
) {
    const play = playClip(step, character, gunClip(gun, GunAction.Stow), {
        slot: ClipSlot.UpperBody,
        start: (1 - share) * stowSeconds,
        hold: true,
    });
    writePose(step, character, { gun, play, action: GunAction.Stow });
}

/** Lets `character`'s upper body go from the weapon's play of `pose`. */
function letGo(
    step: AuthoritativeStep,
    character: Entity,
    pose: GunPoseRecord,
) {
    stopClip(step, character, { play: pose.play });
    writePose(step, character, {
        gun: null,
        play: 0,
        action: GunAction.Draw,
    });
}

//  Made on the first step: a query made as this module loads would take
//  the inventory's trait before the plugin is listed.
const makePosed = () => createQuery(ItemInHandTrait);
let posed: ReturnType<typeof makePosed> | undefined;

/** Answers each reload's start with its clip, and keeps each keeper's
 *  upper body on the weapon in hand: the draw, the hold, the rechamber
 *  after a shot the room took, the hold again at a reload's or the
 *  rechamber's mark, and the stow as it is put away. */
export function poseGuns(step: AuthoritativeStep) {
    const world = step.world;
    //  The shots the room took since the last step, by shooter. A game
    //  played alone judges no shot as a room does, so it plays no
    //  rechamber: the page's hand draws the bolt from its own shots.
    shooters.clear();
    for (const { record } of readEvents(step, ShotJudgedEvent))
        if (record.shooter && isGunId(record.weapon))
            shooters.add(record.shooter);
    posed ??= makePosed();
    readEach(world, posed, (_, character) => {
        const pose = character.get(GunPoseTrait);
        const gun = readShownGun(step, character);
        const isStowing = pose?.action === GunAction.Stow;
        if (gun === null) {
            if (!pose || pose.gun === null) return;
            //  A tool or a heal's use takes the hand at once; a weapon put
            //  away stows, then lets go at its mark, or once something
            //  else, such as a respawn, took the upper body.
            if (isToolInRightHand(step, character) || readHealInUse(character))
                letGo(step, character, pose);
            else if (!isStowing)
                playStow(
                    step,
                    character,
                    pose.gun,
                    readDrawShare(step, character, pose),
                );
            else if (
                readReachedMarks(step, character, {
                    play: pose.play,
                }).includes(stowedMark) ||
                !isClipPlayCurrent(character, pose.play)
            )
                letGo(step, character, pose);
            return;
        }
        if (!pose || gun !== pose.gun || isStowing) {
            //  A weapon drawn again as it is put away comes out from
            //  where its stow stands.
            const share =
                pose && gun === pose.gun
                    ? readDrawShare(step, character, pose)
                    : 0;
            playDraw(step, character, gun, share);
            return;
        }
        if (shooters.size > 0 && shooters.has(character)) {
            const cycle = readCyclePlay(gun);
            if (cycle) {
                const play = playClip(step, character, cycle.clip, {
                    slot: ClipSlot.UpperBody,
                    speed: cycle.speed,
                    hold: true,
                });
                writePose(step, character, {
                    gun,
                    play,
                    action: GunAction.Rechamber,
                });
                return;
            }
            //  A fire press closes a hand reload on what is in.
            if (pose.action !== GunAction.Draw) {
                holdGun(step, character, pose, gun);
                return;
            }
        }
        const marks = readReachedMarks(step, character, { play: pose.play });
        if (marks.includes(loadedMark) || marks.includes(chamberedMark)) {
            holdGun(step, character, pose, gun);
            return;
        }
        //  The draw at its end, or something else that took the upper body,
        //  such as a respawn: the held pose holds.
        if (
            pose.play !== 0 &&
            (!isClipPlayCurrent(character, pose.play) ||
                (pose.action === GunAction.Draw &&
                    readDrawShare(step, character, pose) >= 1))
        )
            holdGun(step, character, pose, gun);
    });
    for (const order of readStandingCommands(step, arms.commands.reload)) {
        const character = findCharacter(world, order.player);
        if (!character) {
            order.refuse(GunRefusal.NoCharacter);
            continue;
        }
        //  The page's own count chooses the clip, so a game played alone,
        //  which keeps no room count, plays the same.
        const { gun, loaded, rounds } = order.payload;
        if (readShownGun(step, character) !== gun) {
            order.refuse(GunRefusal.NotHeld);
            continue;
        }
        //  A reload a fire press closed: the hold again, while the reload
        //  still plays, and not over the rechamber the same shot started.
        if (rounds === 0) {
            const action = character.get(GunPoseTrait)?.action;
            if (action === GunAction.Reload || action === GunAction.TopUp)
                holdGun(step, character, character.get(GunPoseTrait), gun);
            order.accept();
            continue;
        }
        const reload = readReloadPlay(gun, loaded, rounds);
        const play = playClip(step, character, reload.clip, {
            slot: ClipSlot.UpperBody,
            start: reload.start,
            speed: reload.speed,
            hold: true,
        });
        writePose(step, character, {
            gun,
            play,
            action:
                reload.clip === gunClip(gun, GunAction.TopUp)
                    ? GunAction.TopUp
                    : GunAction.Reload,
            rounds,
        });
        order.accept();
    }
}
