import { isSprinting } from "@spawnite/engine/sprinting";
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useRef } from "react";
import { Raycaster, Vector2, Vector3 } from "three";
import {
    aimShot,
    findAcoustics,
    readShotOrigin,
    CommandStatus,
    findCameraFreeLook,
    isAimingThroughCrosshair,
    setCameraFreeLook,
    isAuthoritative,
    isCursorCaptured,
    findCharacter,
    readLocalCharacter,
    readLocalPlayer,
    sendCommand,
    setInput,
    ShotJudgedEvent,
    useAction,
    CrosshairStyle,
    useCrosshairWeapon,
    useEvent,
    useRoom,
    RoomStatus,
    useViewWriter,
    useWorld,
    readAimDepth,
    useSettings,
    type Entity,
    type World,
} from "@spawnite/engine";
import {
    addRecoil,
    addSpreadShot,
    advanceRecoil,
    createRecoilState,
    readSpreadBloomRadians,
    readSpreadRadians,
    readSpreadStance,
    turnBySpread,
    weapons,
} from "@spawnite/engine/weapons";
import { useHammer } from "../home/toolStore";
import { usePlantTool } from "../lantern/toolStore";
import {
    GunRefusal,
    LoadKind,
    readRoundKey,
    RoundKind,
    weaponData,
    WeaponId,
} from "./arms";
import { readHipLensDegrees, writeAim } from "./aim";
import { arms } from "./arms.plugin";
import { GunAction, gunClip, readReloadPlay } from "./gunClips";
import {
    isClickTaken,
    isTriggerPressHeld,
    readTakenButtons,
} from "./triggerHold";
import {
    countRounds,
    MagazineTrait,
    readLoaded,
    readLoadedKind,
    readSelectedKind,
} from "./rules";
import {
    answerLoad,
    answerShot,
    countUnansweredRounds,
    createLoadLedger,
    createShotLedger,
    answerHandShots,
    noteLoadSent,
    noteShotSent,
    advanceReload,
    readReloadCount,
    PullResult,
    pullTrigger,
    readBagRounds,
    readCrosshairReadiness,
    readReloadShare,
    readStepFromKind,
    readSteppedKind,
    readTapKind,
    createEmptyReloadMemory,
    forgetEmptyReload,
    isEmptyReloadEligible,
    isRoomCountEmpty,
    noteEmptyReloadTried,
    readHandReloadStart,
    settleHand,
    startReload,
    undoLoad,
    type GunHand,
    type HandSettle,
    type ReloadPress,
    type UndoLoadOptions,
} from "./hand";
import {
    advancePageSeconds,
    followItemInHand,
    isDrawnOnPage,
    markGunShot,
    readHands,
    readPageSeconds,
    takeFirstCount,
} from "./pageGuns";
import { useGunPage } from "./gunStore";
import { createKindReloads, noteKindChoices, takeKindReload } from "./kindSwap";
import {
    noteShotLeft,
    playGunSound,
    playShot,
    readBoltLockAt,
    drySounds,
    readCycleSounds,
    readEjectSeconds,
    reloadSounds,
    roundSounds,
} from "./sounds";

//  The player's trigger, from the page: the left button fires the gun in
//  hand through the crosshair and the right holds the aim over the
//  shoulder, as Holdfast's trigger reads them; F reloads, J and K draw,
//  and on a touch screen the Fire, Aim, Reload and draw buttons do the
//  same. Each shot leaves the muzzle inside the spread's cone, seeded by
//  its number, and goes to the room, which judges it and trusts its
//  direction; the recoil climbs the view and returns, and the engine's
//  crosshair draws the spread and the gun's readiness from what the
//  trigger writes it each frame. The engine's hit marker and tracers show
//  where the shot went and sound its hit past the report. Nothing fires
//  while the hammer or the lantern's planting is in hand.

/** The touch Fire button's name, which its element carries. */
const fireLabel = arms.actions.fire.touch?.label ?? "Fire";
/** Seconds the reload key is held before the press steps the round kind,
 *  as Hunt: Showdown's held reload swaps its ammunition (from memory). An
 *  estimate for the play check.
 *  ponytail: the engine's page actions give a press and a release alone,
 *  so the trigger times the hold until the action API exposes a hold. */
const kindHoldSeconds = 0.4;
/** Seconds a tap, a trigger press let go before the drawn gun's draw
 *  ends, waits for it from the click: it fires on the first tick the draw
 *  ends, and is dropped past this. A press still held has no clock, and
 *  fires on the draw's end however long the link takes. So a tap counts
 *  only in the draw's last quarter second, and an earlier one fires
 *  nothing. The clock runs to the page's read of the draw's end, which a
 *  slow link delays: at 20 ticks a second a tap 0.2 s before the end is
 *  lost on a 300 ms link (test/weapons/drawPress.room.test.tsx). A
 *  starting value for the play check, tuned here, not in the draw's
 *  rule. */
const drawPressSeconds = 0.25;
/** Seconds a press made with no gun in hand waits for one, as a click in
 *  the same frame as a gun's key comes before the page steps the pick: it
 *  is kept for the gun that comes to hand within this, then waits for its
 *  draw. Provisional for the play check: a quick key and click that still
 *  feels lost is tuned here. */
const pickPressSeconds = 0.1;

//  Written in place for each shot and frame.
const middle = new Vector2(0, 0);
const raycaster = new Raycaster();
const muzzle = new Vector3();
const way = new Vector3();
const crosshairMuzzle = new Vector3();

/** What a shot does a moment after it leaves, such as the bolt's sound,
 *  and when on the page's clock. */
interface LaterEffect {
    at: number;
    run: () => void;
}

/** Whether a tool that takes the left button is in hand. */
function isToolInHand() {
    return useHammer.getState().isHolding || usePlantTool.getState().isHolding;
}

/** What the crosshair reads of `hand`'s cone at `now`, as `character`
 *  stands, aiming or not, `aimShare` of the way in: its half-angle in
 *  radians, whether the shooter moves, and the shots' bloom in it. */
function readHandSpread(
    character: Entity,
    hand: GunHand,
    now: number,
    { isAimed, aimShare }: { isAimed: boolean; aimShare: number },
) {
    const { spread } = weaponData[hand.gun];
    const stance = readSpreadStance(character, {
        aimed: isAimed,
        aimShare,
    });
    const bloomRadians = readSpreadBloomRadians(spread, {
        bloom: hand.bloom,
        nowSeconds: now,
    });
    return {
        spreadRadians: readSpreadRadians(spread, {
            bloom: hand.bloom,
            nowSeconds: now,
            stance,
        }),
        isMoving: !!stance.isWalking || !!stance.isInAir,
        isBlooming: bloomRadians > 0,
        bloomRadians,
    };
}

/** How far the camera's aim has come in, from the hip at 0 to aimed at 1,
 *  so the cone closes and opens with the eye, as the Anvil's ring closes
 *  over its 0.5 s into an aim (00:29:57) and opens over its release
 *  (11:27:30). */
function readAimShare(world: World) {
    const { shoulderWeight, sightsWeight } = readAimDepth(world);
    return Math.min(1, shoulderWeight + sightsWeight);
}

/** What `Trigger` takes: whether the hatchet holds the right hand, from
 *  its draw to its stow, when nothing fires and no aim holds. */
export interface TriggerProps {
    isHandBusy: boolean;
}

export function Trigger({ isHandBusy }: TriggerProps) {
    const world = useWorld();
    const writer = useViewWriter();
    const readThree = useThree((state) => state.get);
    const refusedShot = useRoom((state) => state.refusedShot);
    const drawn = useGunPage((state) => state.drawn);
    //  Read by the handlers as they run.
    const handBusyRef = useRef(isHandBusy);
    handBusyRef.current = isHandBusy;
    const recoilRef = useRef(createRecoilState());
    //  What a shot or a reload does a moment later on the page's clock:
    //  the bolt's sounds.
    const laterRef = useRef<LaterEffect[]>([]);
    const writeCrosshair = useCrosshairWeapon();
    //  The pointer whose press holds the trigger, or null: the first
    //  accepted, let go with the trigger's release or a cancel.
    const triggerPointerRef = useRef<number | null>(null);
    //  Whether the trigger is held, which a press that waited for the
    //  draw reads: a held press fires on the draw's end, a tap only within
    //  `drawPressSeconds` of its click.
    const triggerHeldRef = useRef(false);
    //  A press made before the drawn gun's draw ended: which gun, null
    //  while it waits for one to come to hand, its click on the page's
    //  clock, and for one with no gun, the mouse's press it came from;
    //  null for none.
    const drawPressRef = useRef<{
        gun: WeaponId | null;
        at: number;
        click: Event | null;
    } | null>(null);
    const aimHeldRef = useRef(false);
    //  Every shot the page fires, across the guns, which the crosshair's
    //  pulse reads.
    const shotsFiredRef = useRef(0);
    const aimedRef = useRef<{
        gun: WeaponId | null;
        hipDegrees: number;
    }>({ gun: null, hipDegrees: 0 });
    //  Rounds sent to the room to take from the bag, which the bag the
    //  page reads may still hold.
    const loadsRef = useRef(createLoadLedger());
    //  The shots sent and not yet answered by the room, and when the page
    //  last had anything unanswered, on its clock.
    const ledgerRef = useRef(createShotLedger());
    //  The page's own number for each shot sent alone.
    const aloneShotsRef = useRef(0);
    const settleRef = useRef<HandSettle>({ settledAt: 0 });
    //  The guns whose hands hold the room's count, which the card shows.
    const countedRef = useRef(new Set<WeaponId>());
    //  The room's counted round choices the page has acted on.
    const kindReloadsRef = useRef(createKindReloads());
    //  The emptying whose reload the page asked for by itself.
    const emptyReloadRef = useRef(createEmptyReloadMemory());

    /** The gun in hand's hand, or null. */
    const readDrawnHand = (): GunHand | null => {
        const gun = useGunPage.getState().drawn;
        return gun === null ? null : readHands(world)[gun];
    };

    //  When the reload key went down on the page's clock, while it is held
    //  and has not yet stepped the kind; null otherwise.
    const reloadHeldAtRef = useRef<number | null>(null);
    //  The kind loaded as the reload key went down, and in which gun.
    const pressRef = useRef<ReloadPress | null>(null);

    /** Rounds of `gun`'s loaded kind sent to the room and not yet
     *  answered. */
    const readUnconfirmed = (gun: WeaponId) =>
        countUnansweredRounds(
            loadsRef.current,
            readRoundKey(gun, readHands(world)[gun].kind),
        );

    /** Rounds of `kind` for `gun` in the local bag the page may still
     *  load, the hand's own kind where left out: endless for a plain
     *  round. */
    const readInBag = (
        character: Entity,
        gun: WeaponId,
        kind = readHands(world)[gun].kind,
    ) =>
        readBagRounds(
            loadsRef.current,
            readRoundKey(gun, kind),
            countRounds(character, gun, kind),
            character.get(MagazineTrait)?.lastLoad ?? null,
        );

    /** The kind a tap's reload of `hand` loads, or a trigger pulled on it
     *  empty: `readTapKind`. */
    const readReloadKind = (character: Entity, hand: GunHand) =>
        readTapKind(hand, readSelectedKind(character, hand.gun), (kind) =>
            readInBag(character, hand.gun, kind),
        );

    /** The reload key's press: a reload of the family's chosen kind. The
     *  kind loaded as the key went down is kept, which a hold steps from. */
    const pressReload = () => {
        reloadHeldAtRef.current = readPageSeconds();
        const character = readLocalCharacter(world);
        const hand = readDrawnHand();
        if (!character || !hand) return;
        pressRef.current = { gun: hand.gun, kind: hand.kind };
        reload(readReloadKind(character, hand));
    };

    /** The reload key held: the next kind the bag holds after the one
     *  loaded, in the order plain, charcoal, heart-charcoal and back, is
     *  sent as the family's choice, as the ammo slot's pick is, and once
     *  the room accepts it the magazine empties and loads it, whatever
     *  reload the press began. */
    const stepKind = () => {
        const character = readLocalCharacter(world);
        const hand = readDrawnHand();
        if (!character || !hand) return;
        const next = readSteppedKind(
            readStepFromKind(pressRef.current, hand),
            (kind) => readInBag(character, hand.gun, kind),
        );
        if (next === null) return;
        //  The room's choice reloads the gun once it is accepted, as the
        //  ammo slot's does; the tap's reload runs on until then.
        void sendCommand(
            world,
            arms.commands.chooseRounds,
            { gun: hand.gun, kind: next },
            { entity: character },
        );
    };

    const reload = (kind?: RoundKind) => {
        const character = readLocalCharacter(world);
        const hand = readDrawnHand();
        if (!character || !hand) return;
        const loadKind = kind ?? hand.kind;
        const inBag = readInBag(character, hand.gun, loadKind);
        const now = readPageSeconds();
        if (!startReload(hand, now, inBag, loadKind) || !hand.reload) return;
        const started = hand.reload;
        //  A reload asked for inside the cycle starts as it ends: its
        //  clip and its sounds start with it.
        if (started.startAt <= now) beginReload(hand, inBag);
        else
            laterRef.current.push({
                at: started.startAt,
                run: () => {
                    if (readHands(world)[hand.gun].reload !== started) return;
                    if (useGunPage.getState().drawn !== hand.gun) return;
                    beginReload(hand, inBag);
                },
            });
    };

    /** Plays the start of `hand`'s reload, as it starts: its opening and
     *  its cases' sounds, the bolt's lock timed ahead, and the clip every
     *  page draws, which the room plays. */
    const beginReload = (hand: GunHand, inBag: number) => {
        if (!hand.reload) return;
        const now = hand.reload.startAt;
        const loaded = hand.loaded;
        const { magazine, roundSeconds } = weaponData[hand.gun].rounds;
        const action = reloadSounds[hand.gun];
        playGunSound(action.open);
        //  The cases thrown out as the clip throws the ones it draws.
        const ejectSeconds = readEjectSeconds(
            hand.gun,
            readReloadPlay(
                hand.gun,
                loaded,
                readReloadCount(hand.gun, loaded, inBag),
            ).speed,
        );
        if (action.eject && ejectSeconds !== null) {
            const { gun, reload: started } = hand;
            const sound = action.eject;
            laterRef.current.push({
                at: now + ejectSeconds,
                run: () => {
                    //  A put-away or a new reload took its place.
                    if (readHands(world)[gun].reload !== started) return;
                    if (useGunPage.getState().drawn !== gun) return;
                    playGunSound(sound);
                },
            });
        }
        //  The bolt's lock as the clip runs the bolt home: the last round's
        //  time is known as the reload starts.
        if (action.closesAhead) {
            const { gun, reload: started } = hand;
            const isClip = hand.reload.load === LoadKind.Clip;
            const rounds = Math.min(magazine - loaded, inBag);
            const endsAt = isClip
                ? hand.reload.nextAt
                : hand.reload.nextAt + (rounds - 1) * roundSeconds;
            const clip = gunClip(
                gun,
                isClip ? GunAction.Reload : GunAction.TopUp,
            );
            laterRef.current.push({
                at: readBoltLockAt(
                    clip,
                    endsAt,
                    readReloadPlay(gun, loaded, rounds).speed,
                ),
                run: () => {
                    //  A fire press, a put-away or a new reload took its place.
                    if (readHands(world)[gun].reload !== started) return;
                    if (useGunPage.getState().drawn !== gun) return;
                    playGunSound(action.close);
                },
            });
        }
        //  The room plays the reload's clip, which every page draws.
        void sendCommand(world, arms.commands.reload, {
            gun: hand.gun,
            loaded,
            rounds: readReloadCount(hand.gun, loaded, inBag),
        });
    };

    /** Sends `count` rounds of `gun`'s that went into it for the room to
     *  take from the bag; a refusal takes them back out, puts back the
     *  `displaced` rounds a speedloader threw out for them, and ends the
     *  reload they were loaded for unless it was for the room's timing
     *  (`undoLoad`). */
    const takeFromBag = (
        gun: WeaponId,
        kind: RoundKind,
        { count, displaced }: Pick<UndoLoadOptions, "count" | "displaced">,
    ) => {
        const { reload, magazine } = readHands(world)[gun];
        const load = noteLoadSent(
            loadsRef.current,
            readRoundKey(gun, kind),
            count,
            readLocalCharacter(world)?.get(MagazineTrait)?.lastLoad ?? null,
        );
        void sendCommand(world, arms.commands.load, {
            gun,
            count,
            id: load.id,
            kind,
        }).then((result) => {
            answerLoad(loadsRef.current, load, result.status);
            //  The bag held fewer than the page counted: they never went
            //  in.
            if (result.status === CommandStatus.Refused)
                undoLoad(readHands(world)[gun], {
                    count,
                    displaced,
                    magazine,
                    reload,
                    isEarly: result.reason === GunRefusal.StillLoading,
                });
        });
    };

    /** The local character and the weapon in hand, where a press may
     *  shoot: no tool in hand, no loading screen up, and the cursor
     *  captured or the touch lock holding the crosshair. A press that
     *  waits for the draw, `isDrawWaited`, may come while a tool goes back
     *  to the belt before the gun. */
    const readShooter = (isDrawWaited = false) => {
        const character = readLocalCharacter(world);
        const hand = readDrawnHand();
        if (
            !character ||
            !hand ||
            isToolInHand() ||
            (handBusyRef.current && !isDrawWaited) ||
            isTriggerPressHeld()
        )
            return null;
        const { gl } = readThree();
        //  A free look's view is no aim he holds, so it fires nothing.
        if (
            findCameraFreeLook(world) !== null ||
            (!isCursorCaptured(gl.domElement) &&
                !isAimingThroughCrosshair(world))
        )
            return null;
        return { character, hand };
    };

    /** Sends the shot `hand` just fired from `character`, inside the gun's
     *  spread as the shooter stands, and plays its recoil and its sound. */
    const shoot = (character: Entity, hand: GunHand, now: number) => {
        shotsFiredRef.current += 1;
        const gun = weaponData[hand.gun];
        const { offset } = addSpreadShot(gun.spread, {
            bloom: hand.bloom,
            nowSeconds: now,
            stance: readSpreadStance(character, {
                aimed: aimHeldRef.current,
                aimShare: readAimShare(world),
            }),
            seed: hand.shots,
        });
        raycaster.setFromCamera(middle, readThree().camera);
        const aimed = aimShot(world, {
            character,
            pointer: raycaster.ray,
            weapon: gun.weapon,
            throughCrosshair: true,
            //  From the step's aim and the hold's muzzle, never a drawn
            //  bone, so no pose moves a shot.
            muzzle: readShotOrigin(character, muzzle) ?? undefined,
        });
        if (!aimed) return;
        const direction = turnBySpread(way.copy(aimed.direction), offset);
        const isAlone = isAuthoritative(world);
        //  On the hit marker's clock, which times the shot's hit from its
        //  send in a room and from the step's word alone: the kill follows.
        noteShotLeft(hand.gun, isAlone ? null : performance.now() / 1000);
        if (isAlone) {
            //  Alone, the shot's own send answers it, as a room's verdict
            //  does, so the hand takes the step's count back only once
            //  every shot is answered.
            const shot = ++aloneShotsRef.current;
            noteShotSent(ledgerRef.current, shot, null);
            void sendCommand(
                world,
                weapons.commands.fire,
                {
                    weapon: hand.gun,
                    from: aimed.origin,
                    toward: direction,
                    throughCrosshair: false,
                    //  Aimed and turned by the spread already: the step
                    //  deals it as sent, as the room takes it.
                    resolved: true,
                },
                { entity: character },
            ).then(() => answerShot(ledgerRef.current, shot));
        } else {
            const shot = useRoom.getState().sendShot({
                weapon: hand.gun,
                origin: aimed.origin.toArray(),
                direction: direction.toArray(),
            });
            if (shot !== null) {
                noteShotSent(
                    ledgerRef.current,
                    shot,
                    character.get(MagazineTrait)?.lastShot ?? null,
                );
            }
        }
        addRecoil(writer, recoilRef.current, {
            settings: gun.recoil,
            seed: hand.shots,
            nowSeconds: now,
        });
        markGunShot(character, hand.gun, now);
        playShot(hand.gun, findAcoustics(world));
        //  The rifle's bolt, and a single action's hammer cocked.
        for (const { sound, atSeconds } of readCycleSounds(hand.gun))
            laterRef.current.push({
                at: now + atSeconds,
                run: () => playGunSound(sound),
            });
    };

    /** The trigger's press: the gun in hand fires. */
    const pressTrigger = () => {
        //  A press under a free look fires nothing and ends the look, so
        //  it holds no trigger and ends no sprint.
        if (findCameraFreeLook(world)) {
            setCameraFreeLook(writer, false);
            return;
        }
        //  Held for the step, which ends a sprint on it.
        setInput(arms.inputs.trigger, true);
        triggerHeldRef.current = true;
        const shooter = readShooter(true);
        if (!shooter) return;
        const { character, hand } = shooter;
        //  A press while sprinting ends the sprint rather than firing from
        //  the lowered gun, as Arc Raiders' and Hunt's sprints do (from
        //  memory): the next press fires.
        if (isSprinting(character)) return;
        //  The gun fires from its draw's end, as the room's pose of it
        //  records the draw, and once the page's tool has left the hand:
        //  a press before either waits for both.
        if (!isDrawnOnPage(world, character, hand.gun) || handBusyRef.current) {
            drawPressRef.current = {
                gun: hand.gun,
                at: readPageSeconds(),
                click: null,
            };
            return;
        }
        pressDrawn(character, hand);
    };

    /** A click with no gun drawn, as one made in the same frame as a
     *  gun's key, before the page steps the pick: kept for the gun that
     *  comes to hand, and with no trigger input, so it ends no sprint. */
    const pressWithNoGun = (click: Event) => {
        if (findCameraFreeLook(world) || !canWaitForGun()) return;
        triggerHeldRef.current = true;
        drawPressRef.current = { gun: null, at: readPageSeconds(), click };
    };

    /** A press on a drawn gun: it fires, or clicks dry and reloads. */
    const pressDrawn = (character: Entity, hand: GunHand) => {
        drawPressRef.current = null;
        const now = readPageSeconds();
        //  A round the room has not yet taken from the bag waits for it: a
        //  shot reaches the room ahead of the step that loads it.
        if (hand.loaded > 0 && readUnconfirmed(hand.gun) >= hand.loaded) return;
        const wasReloading = hand.reload !== null;
        const pulled = pullTrigger(hand, now);
        if (pulled === PullResult.Empty) {
            playGunSound(drySounds[hand.gun]);
            reload(readReloadKind(character, hand));
            return;
        }
        if (pulled !== PullResult.Fired) return;
        //  A press that closes a reload sounds no close: the report is the
        //  sound of that moment, and a close's lock would land after it.
        shoot(character, hand, now);
        //  The press closed the reload on what is in: the room holds the
        //  weapon again, alone too, where no judged shot tells it.
        if (wasReloading)
            void sendCommand(world, arms.commands.reload, {
                gun: hand.gun,
                loaded: hand.loaded,
                rounds: 0,
            });
    };

    /** Lets the trigger go with nothing fired, and drops a press that
     *  waits, as a lost capture or a lost focus does. */
    const cancelPress = () => {
        //  A release the player did not make, so a lost focus or capture
        //  never leaves the trigger held and the sprint refused.
        setInput(arms.inputs.trigger, false, { canceled: true });
        triggerPointerRef.current = null;
        triggerHeldRef.current = false;
        drawPressRef.current = null;
    };

    /** The trigger's release, where a press may no longer shoot: it drops
     *  the press that waits, unless that press still may. */
    const releaseTrigger = () => {
        setInput(arms.inputs.trigger, false);
        triggerPointerRef.current = null;
        triggerHeldRef.current = false;
        if (readShooter()) return;
        //  A gun's press that waits for its draw outlives its release
        //  while a tool goes back to the belt before the gun, and so does a
        //  press that waits for a gun to come to hand.
        const waited = drawPressRef.current;
        cancelPress();
        if (waited !== null && (waited.gun === null || readShooter(true)))
            drawPressRef.current = waited;
    };

    /** Whether a press with no gun in hand may wait for one: no other
     *  use of the button in hand, no loading screen, and the crosshair
     *  held, as a shot's press needs. A click a tool's swing or a pluck
     *  takes is dropped later, as `fireWaitedPress` reads it. */
    const canWaitForGun = () => {
        if (
            !readLocalCharacter(world) ||
            readDrawnHand() !== null ||
            isToolInHand() ||
            handBusyRef.current ||
            isTriggerPressHeld()
        )
            return false;
        const { gl } = readThree();
        return (
            isCursorCaptured(gl.domElement) || isAimingThroughCrosshair(world)
        );
    };

    /** Fires the press that waited for the drawn gun's draw, on the
     *  first frame the gun is drawn at the tick the page steps next and
     *  the page's tool has left the hand, where a press would fire then, a
     *  tap or a hold alike. A press made with no gun in hand
     *  takes the gun that comes within `pickPressSeconds`, unless another
     *  use took its click. Drops it once the drawn gun changes or, let go,
     *  `drawPressSeconds` pass from its click, and once anything
     *  comes that a press would not fire through: a free look, a sprint,
     *  the loading screen, a hammer or a planting tool, or another use
     *  taking its click, so the press never fires after it ends. */
    const fireWaitedPress = (character: Entity, now: number) => {
        const waited = drawPressRef.current;
        if (waited === null) return;
        const drop = () => {
            drawPressRef.current = null;
        };
        //  What a press would not fire through, in either wait.
        if (
            findCameraFreeLook(world) !== null ||
            isSprinting(character) ||
            isTriggerPressHeld() ||
            isToolInHand() ||
            (waited.click !== null && isClickTaken(waited.click))
        )
            return drop();
        const hand = readDrawnHand();
        if (waited.gun === null) {
            if (now - waited.at > pickPressSeconds) return drop();
            if (hand === null) return;
            waited.gun = hand.gun;
        }
        //  A held press waits for the draw's end; a tap, from its click.
        //  The page's clock sums frame deltas, so a tap the whole window
        //  before reads a hair over it.
        if (
            hand?.gun !== waited.gun ||
            (!triggerHeldRef.current &&
                now - waited.at > drawPressSeconds + 1e-6)
        )
            return drop();
        if (!isDrawnOnPage(world, character, hand.gun) || handBusyRef.current)
            return;
        drawPressRef.current = null;
        const shooter = readShooter();
        if (!shooter || isSprinting(shooter.character)) return;
        pressDrawn(shooter.character, shooter.hand);
    };

    const setAimHeld = (held: boolean) => {
        aimHeldRef.current = held;
    };

    const isDrawn = drawn !== null;
    useAction(arms.actions.reload, {
        onPress: pressReload,
        onRelease: () => {
            reloadHeldAtRef.current = null;
        },
        enabled: isDrawn,
    });
    useAction(arms.actions.fire, {
        onPress: pressTrigger,
        onRelease: releaseTrigger,
        enabled: isDrawn,
    });
    //  A weapon put away or changed lets the trigger go, so a press this
    //  view never hears released leaves no sprint refused.
    useEffect(
        () => () => setInput(arms.inputs.trigger, false, { canceled: true }),
        [drawn],
    );
    useAction(arms.actions.aim, {
        onPress: () => setAimHeld(true),
        onRelease: () => setAimHeld(false),
        enabled: isDrawn,
    });

    //  The room's word on a shot answers it in the ledger the rounds'
    //  count waits on.
    useEvent(ShotJudgedEvent, ({ record: { shooter, shot } }) => {
        const player = readLocalPlayer(world);
        if (!player || shooter === null) return;
        if (shooter !== findCharacter(world, player)) return;
        if (shot !== undefined) answerShot(ledgerRef.current, shot);
    });
    //  A refused shot is answered too.
    useEffect(() => {
        if (refusedShot) answerShot(ledgerRef.current, refusedShot.shot);
    }, [refusedShot]);

    //  The mouse: the left button fires on its press, the right holds the
    //  aim, from the canvas or anywhere while the cursor is captured. A
    //  second button pressed while one is held reaches the page as a move,
    //  so every pointer event is read for the bits it changed.
    useEffect(() => {
        const canvas = readThree().gl.domElement;
        let held = 0;

        const read = (event: PointerEvent) => {
            if (event.pointerType === "touch") return;
            const isOnCanvas =
                canvas.ownerDocument.pointerLockElement === canvas ||
                event.target === canvas;
            //  A button the quick wheel took presses nothing after it
            //  closes, and one beside it does.
            const pressed = event.buttons & ~held & ~readTakenButtons(event);
            const released = held & ~event.buttons;
            held = event.buttons;
            if (released & 2) setAimHeld(false);
            if (released & 1) releaseTrigger();
            if (!isOnCanvas) return;
            if (useGunPage.getState().drawn === null) {
                if (pressed & 1) {
                    triggerPointerRef.current ??= event.pointerId;
                    pressWithNoGun(event);
                }
                return;
            }
            if (pressed & 1) {
                triggerPointerRef.current ??= event.pointerId;
                pressTrigger();
            }
            if (pressed & 2) setAimHeld(true);
        };
        const letGo = () => {
            held = 0;
            setAimHeld(false);
            cancelPress();
        };
        //  A cancelled pointer lets its buttons go with nothing fired. On
        //  the window's capture, ahead of a touch button's own handler,
        //  which reads a cancel as its release.
        //  Only the pointer that pressed the trigger lets it go:
        //  the mouse's or pen's on the canvas, or the finger on Fire, never
        //  a finger turning the view or holding Aim.
        const noteFireFinger = (event: PointerEvent) => {
            //  The primary button alone, as the button itself accepts.
            if (
                event.button === 0 &&
                event.target instanceof Element &&
                event.target.closest(`[aria-label="${fireLabel}"]`) !== null
            )
                //  The first finger on Fire holds it, as the button takes
                //  the first and ignores a second.
                triggerPointerRef.current ??= event.pointerId;
        };
        const cancel = (event: PointerEvent) => {
            if (event.pointerId !== triggerPointerRef.current) return;
            triggerPointerRef.current = null;
            if (event.type === "pointercancel" && event.pointerType !== "touch")
                letGo();
            else cancelPress();
        };
        const loseCapture = () => {
            if (canvas.ownerDocument.pointerLockElement !== canvas) letGo();
        };
        //  The right button aims, and opens no page menu.
        const keepMenu = (event: MouseEvent) => event.preventDefault();
        window.addEventListener("pointerdown", read);
        window.addEventListener("pointermove", read);
        window.addEventListener("pointerup", read);
        window.addEventListener("blur", letGo);
        window.addEventListener("pointerdown", noteFireFinger, {
            capture: true,
        });
        window.addEventListener("pointercancel", cancel, { capture: true });
        //  A touch button reads a lost capture as its release too, for a
        //  finger, a pen or a mouse; a release proper comes as a pointerup
        //  first.
        window.addEventListener("lostpointercapture", cancel, {
            capture: true,
        });
        canvas.addEventListener("contextmenu", keepMenu);
        canvas.ownerDocument.addEventListener("pointerlockchange", loseCapture);
        return () => {
            //  The held buttons this listener knew of go with it.
            setInput(arms.inputs.trigger, false, { canceled: true });
            window.removeEventListener("pointerdown", read);
            window.removeEventListener("pointermove", read);
            window.removeEventListener("pointerup", read);
            window.removeEventListener("blur", letGo);
            window.removeEventListener("pointerdown", noteFireFinger, {
                capture: true,
            });
            window.removeEventListener("pointercancel", cancel, {
                capture: true,
            });
            window.removeEventListener("lostpointercapture", cancel, {
                capture: true,
            });
            canvas.removeEventListener("contextmenu", keepMenu);
            canvas.ownerDocument.removeEventListener(
                "pointerlockchange",
                loseCapture,
            );
        };
        //  The trigger reads the page's state as it runs.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [readThree, world]);

    useFrame((_, deltaSeconds) => {
        advancePageSeconds(deltaSeconds);
        const character = readLocalCharacter(world);
        const now = readPageSeconds();
        const later = laterRef.current;
        for (let index = later.length - 1; index >= 0; index--)
            if (later[index].at <= now) later.splice(index, 1)[0].run();
        const page = useGunPage.getState();
        const hand = readDrawnHand();
        //  The aim: held, a gun drawn, no tool in hand.
        const isAiming =
            aimHeldRef.current &&
            hand !== null &&
            !isToolInHand() &&
            !handBusyRef.current;
        const aimGun = isAiming && hand ? hand.gun : null;
        //  The hip lens in use, so the aim keeps its own angle when the
        //  player's Field of view changes the hip's.
        const hipDegrees = readHipLensDegrees(
            useSettings.getState().fieldOfView,
        );
        const aimed = aimedRef.current;
        if (aimGun !== aimed.gun || hipDegrees !== aimed.hipDegrees) {
            if (aimGun !== aimed.gun)
                setInput(arms.inputs.aiming, aimGun !== null);
            aimed.gun = aimGun;
            aimed.hipDegrees = hipDegrees;
            writeAim(writer, aimGun, hipDegrees);
        }
        //  The recoil: each shot's climb and its return, taken as the
        //  change since the last frame, so the player's own turn keeps its
        //  own.
        advanceRecoil(writer, recoilRef.current, { nowSeconds: now });
        //  The gun drawn is the hotbar's item in hand, as the page has
        //  selected it: a select, a pickup into the selected slot, or a
        //  refit at the bench that took the gun each change it.
        if (character) followItemInHand(world, character);
        if (character) fireWaitedPress(character, now);
        if (character) noteKindChoices(kindReloadsRef.current, character);
        if (!character || !hand) {
            writeCrosshair(null);
            if (page.inBag !== 0) useGunPage.setState({ inBag: 0 });
            return;
        }
        //  The step's count wins where the two part with nothing in
        //  flight: no reload under way, every round and every
        //  shot answered, and the step's word settled a moment since, as
        //  after a refused shot. In a room a shot's answer is its verdict,
        //  its refusal or the round the magazine spent on it, and a room
        //  that dropped the page answers none. Alone the step counts too,
        //  and each shot's own send answers it.
        answerHandShots(world, ledgerRef.current, {
            isJoined: useRoom.getState().status === RoomStatus.Joined,
            lastShot: character.get(MagazineTrait)?.lastShot ?? null,
        });
        //  The reload key held long enough steps the round kind, once a
        //  hold.
        const heldAt = reloadHeldAtRef.current;
        if (heldAt !== null && now - heldAt >= kindHoldSeconds) {
            reloadHeldAtRef.current = null;
            stepKind();
        }
        const isInFlight =
            readUnconfirmed(hand.gun) > 0 ||
            ledgerRef.current.size > 0 ||
            hand.reload !== null;
        //  The room's count of a gun new to the page goes in at once, so
        //  the card shows it from the frame it lands; none before.
        const isCounted = takeFirstCount(hand, countedRef.current, {
            counted: character.get(MagazineTrait)?.loaded[hand.gun],
            countedKind: readLoadedKind(character, hand.gun),
            isInFlight,
        });
        settleHand(hand, settleRef.current, {
            counted: readLoaded(character, hand.gun),
            countedKind: readLoadedKind(character, hand.gun),
            isInFlight,
            now,
        });
        //  A choice the room accepted, from the ammo slot or a held reload
        //  key, once the page holds the gun's count: the drawn gun
        //  reloads to it.
        const swap = isCounted
            ? takeKindReload(
                  kindReloadsRef.current,
                  character,
                  hand.gun,
                  hand.kind,
              )
            : null;
        if (swap !== null) {
            hand.reload = null;
            reload(swap);
        }
        //  The reload: each round that enters is taken from the bag.
        const wasReloading = hand.reload !== null;
        const isSpeedloading = hand.reload?.load === LoadKind.Speedloader;
        const before = hand.loaded;
        const entered = advanceReload(
            hand,
            now,
            readInBag(character, hand.gun),
        );
        if (entered > 0) {
            playGunSound(roundSounds[hand.gun]);
            takeFromBag(hand.gun, hand.kind, {
                count: entered,
                displaced: isSpeedloading ? before : 0,
            });
        }
        const action = reloadSounds[hand.gun];
        if (wasReloading && hand.reload === null && !action.closesAhead)
            playGunSound(action.close);
        //  An empty magazine starts its reload by itself, as soon as the
        //  shot's cycle allows and the room confirms it empty, and an empty
        //  gun drawn again does too.
        const isDrawn = isDrawnOnPage(world, character, hand.gun);
        if (!isDrawn) forgetEmptyReload(emptyReloadRef.current);
        const emptyKind = readReloadKind(character, hand);
        if (
            isEmptyReloadEligible(hand, emptyReloadRef.current, {
                isConfirmedEmpty: isRoomCountEmpty({
                    isCounted,
                    shots: ledgerRef.current,
                    loads: loadsRef.current,
                    roomLoaded: readLoaded(character, hand.gun),
                }),
                isDrawn,
                isHandBusy: handBusyRef.current || isToolInHand(),
                kind: emptyKind,
                inBag: readInBag(character, hand.gun, emptyKind),
                isDue: readHandReloadStart(hand, now) <= now,
            })
        ) {
            noteEmptyReloadTried(hand, emptyReloadRef.current, emptyKind);
            reload(emptyKind);
        }
        //  The crosshair: the cone the next shot leaves inside as a ring,
        //  closing and opening with the aim's blend, the gun's readiness,
        //  and where its shot leaves, which its blocked-shot cue fires
        //  from. The axe's swing and a sprint's low carry put the gun down,
        //  though a reload's ring stays through the sprint it runs on in.
        writeCrosshair({
            weapon: hand.gun,
            style: CrosshairStyle.Ring,
            ...readHandSpread(character, hand, now, {
                isAimed: isAiming,
                aimShare: readAimShare(world),
            }),
            isAimed: isAiming,
            shotCount: shotsFiredRef.current,
            muzzle: readShotOrigin(character, crosshairMuzzle) ?? undefined,
            readiness: readCrosshairReadiness(hand, now, {
                isSprinting: isSprinting(character),
                isPutDown:
                    handBusyRef.current ||
                    !isDrawnOnPage(world, character, hand.gun),
            }),
            reloadShare: readReloadShare(
                hand,
                now,
                readInBag(character, hand.gun),
            ),
        });
        const loaded = page.loaded[hand.gun];
        const shownLoaded = isCounted ? hand.loaded : undefined;
        const inBag = readInBag(character, hand.gun);
        const isReloading = hand.reload !== null;
        if (
            loaded !== shownLoaded ||
            inBag !== page.inBag ||
            hand.kind !== page.kind ||
            isReloading !== page.isReloading ||
            isAiming !== page.isAiming
        )
            useGunPage.setState({
                loaded: { ...page.loaded, [hand.gun]: shownLoaded },
                inBag,
                kind: hand.kind,
                isReloading,
                isAiming,
            });
    });
    return null;
}
