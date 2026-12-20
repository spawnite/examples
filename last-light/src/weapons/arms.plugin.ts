import {
    anchorIfPresent,
    buttonInput,
    defineCommand,
    definePlugin,
    defineSystem,
    integer,
    oneOf,
    pageAction,
    Phase,
    Refusal,
    registerWeapon,
    type MuzzleFlashOptions,
    defineItemHold,
    findItemHold,
} from "@spawnite/engine/core";
import { abilities } from "@spawnite/engine/abilities";
import { behaviours } from "@spawnite/engine/behaviours";
import { characters } from "@spawnite/engine/characters";
import { weapons } from "@spawnite/engine/weapons";
import {
    GunCheckStage,
    GunFamily,
    readFamily,
    weaponData,
    weaponIds,
    RoundKind,
    WeaponId,
    GunRefusal,
} from "./arms";
import {
    ammoRule,
    addHitZones,
    holdGuns,
    slowAim,
    takeGunOrders,
} from "./rules";
import { writeAshenRecords } from "./ashenRecords";
import { takeRoundChoices } from "./roundChoice";
import { clearDroppedCheck, clearLeavingCheck, takeCheckOrders } from "./check";
import { drawnRule, poseGuns } from "./gunPoses";
//  Registers the weapons' clips with their marks, which the room reads.
import "./gunClips";
import { magazineSave } from "./save";
import { findBarrel, findBarrelDirection } from "./pageGuns";
import { muzzleFlash, revolverFlash } from "../particles/effectFiles";

//  The guns: each registered with the room, which judges each shot, the
//  aim's slow, the rounds a reload takes from the bag, and the creatures'
//  cores. The gun in hand is the hotbar's, the inventory's item in hand.
//  The trigger, the reload's count, the spread, the kick and the crosshair
//  are each page's, in `WoodsmanGuns`; the flash is the engine's.

/** The keys the weapons bind, each free of every other binding the game
 *  holds, which the world checks as it is made: 1 to 5 are the hotbar's,
 *  Q quick use, F the lamp, the brackets the hammer's palette, Y and K the
 *  hammer's, X, L and M the lantern's, C the crouch, E the interact, V
 *  and B the engine's talk keys, and Shift the sprint. So R reloads, as
 *  every shooter's does, and turns the hammer's piece with no gun drawn. */
const reloadKey = "KeyR";

//  Every gun takes the engine's muzzle flash at the tip of the barrel its
//  page draws, which rides the kick, and turned along that barrel, so the
//  flame stays on the muzzle and points where it points as the gun flips;
//  the shot itself leaves from the trigger's own muzzle.
//  The game's own flame: a fireball about 0.3 m across for about 50 ms, as
//  the Anvil's and Hunt's revolvers flash for two frames and light what is
//  round the shooter in gameplay video. Its light keeps the
//  engine's colour, reach and stand ahead of the muzzle, and burns
//  brighter and longer at night; by day a quarter of it, since 60% lit the
//  whole shooter orange from 8 m.
const gunFlash: MuzzleFlashOptions = {
    effect: muzzleFlash,
    light: { intensity: 16, dayShare: 0.25, durationSeconds: 0.07 },
};

//  Arc Raiders' Anvil flashes one frame as a tongue along the barrel's
//  line, three to four times longer than wide, round a small hot core,
//  then a thinner, dimmer tongue in frames at 60 a second. A
//  revolver also spits at its cylinder's gap. The rifle keeps its soft
//  orange star, whose shot already reads.
/** A revolver's flame: a tongue along the barrel round a near-white core,
 *  with spurts at the cylinder's gap and the rifle's light. It turns with
 *  the kicked barrel on every page, as Unreal's and Unity's sample shooters
 *  turn a flash with the gun's muzzle socket. */
const revolverGunFlash: MuzzleFlashOptions = {
    ...gunFlash,
    effect: revolverFlash,
};

/** The flash each gun's family takes. */
const familyFlashes: Record<GunFamily, MuzzleFlashOptions> = {
    [GunFamily.Revolver]: revolverGunFlash,
    [GunFamily.Rifle]: gunFlash,
};

/** Keeps each gun's magazine to the bag, before the weapon's clips read
 *  the gun in hand. */
const keepGunsSystem = defineSystem({
    name: "keepGuns",
    phase: Phase.Rules,
    //  Before the reap, so a creature spawned this step has its
    //  core before any shot meets it.
    before: [anchorIfPresent(behaviours.systems.reapDead)],
    answers: ["standCheck"],
    description:
        "Holds each player to the guns the bag carries, answers each draw, and gives every creature its core.",
    run: (step) => {
        holdGuns(step);
        takeCheckOrders(step);
        addHitZones(step);
    },
});

/** Answers the loads after the step's shots, so a load sent in a shot's
 *  own step lands after it, as a room judges a shot before its tick's
 *  commands. */
const loadGunsSystem = defineSystem({
    name: "loadGuns",
    phase: Phase.Rules,
    after: [weapons.systems.takeFireCommands, keepGunsSystem],
    answers: ["load"],
    description:
        "Takes each reload's rounds from the bag into the gun, after the step's shots.",
    run: takeGunOrders,
});

/** Answers the ammo slot's choices after the step's loads, so a choice
 *  sent beside a load reads the magazine the load left. */
const chooseRoundsSystem = defineSystem({
    name: "chooseRounds",
    phase: Phase.Rules,
    after: [loadGunsSystem],
    answers: ["chooseRounds"],
    description:
        "Writes the round kind each gun's family loads next, as its ammo slot asks.",
    run: takeRoundChoices,
});

export const arms = definePlugin(() => ({
    name: "arms",
    description:
        "The guns: the room judges each shot, keeps each gun's magazine to the bag, takes each reload's rounds from it and gives the creatures their cores.",
    requires: [weapons, characters],
    saves: { magazine: magazineSave },
    inputs: {
        /** Held while the player aims, from the right button or the touch
         *  Aim, which the page sets: the step slows the walk on its tick,
         *  and every page raises the player's gun from its low ready. */
        aiming: buttonInput({
            description: "Aim the gun in hand",
            seenByAll: true,
        }),
        /** Held while the player holds the trigger, which the page sets:
         *  a press ends a sprint, so the gun comes up before it fires. */
        trigger: buttonInput({
            description: "Hold the trigger of the gun in hand",
        }),
    },
    actions: {
        reload: pageAction({
            keys: [reloadKey],
            touch: { label: "Reload" },
            description: "Reloads the gun in hand from the bag.",
        }),
        //  No key: the left button fires, as the right aims.
        fire: pageAction({
            keys: [],
            touch: { label: "Fire" },
            description: "Fires the gun in hand.",
        }),
        aim: pageAction({
            keys: [],
            touch: { label: "Aim" },
            description: "Aims the gun in hand while held.",
        }),
    },
    commands: {
        /** "These rounds of `kind` went into my gun": the room takes them
         *  from the bag as the page's reload loads them, a plain round from
         *  nowhere, empties a magazine of another kind first, and records
         *  the page's number `id` for the load in the same update. */
        load: defineCommand(
            {
                gun: oneOf(WeaponId),
                count: integer(1, 6),
                id: integer(1, Number.MAX_SAFE_INTEGER),
                kind: oneOf(RoundKind),
            },
            {
                refusals: [
                    GunRefusal.NotHeld,
                    GunRefusal.NoRounds,
                    GunRefusal.BagFull,
                    GunRefusal.StillLoading,
                    GunRefusal.MagazineFull,
                    GunRefusal.NoCharacter,
                    Refusal.Downed,
                ],
                perSecond: 10,
                burst: 10,
            },
        ),
        /** "Load `kind` in `gun` from now on": its ammo slot's choice, or
         *  a held reload key's step, through the character the player
         *  controls. The room writes it as the kind the gun's family loads
         *  next where the bag holds the gun and the kind is plain, in the
         *  bag or loaded, and the page reloads `gun` to it once. */
        chooseRounds: defineCommand(
            { gun: oneOf(WeaponId), kind: oneOf(RoundKind) },
            {
                entity: true,
                refusals: [
                    GunRefusal.NotHeld,
                    GunRefusal.NoRounds,
                    Refusal.Downed,
                ],
                perSecond: 4,
                burst: 4,
            },
        ),
        /** "I start a reload of `rounds` with `loaded` in", or with no
         *  rounds, "my reload stopped": the room plays its clip, or the
         *  hold, on the upper body, which every page draws. */
        reload: defineCommand(
            {
                gun: oneOf(WeaponId),
                loaded: integer(0, 6),
                rounds: integer(0, 6),
            },
            {
                refusals: [
                    GunRefusal.NotHeld,
                    GunRefusal.NoCharacter,
                    Refusal.Downed,
                ],
                perSecond: 4,
                burst: 4,
            },
        ),
        /** The play check's world, stood from the devtools: the creator's
         *  alone, as a world tool is. */
        standCheck: defineCommand(
            { stage: oneOf(GunCheckStage) },
            { creator: true, refusals: [GunRefusal.NoCharacter] },
        ),
    },
    onPlayerDisconnect: clearDroppedCheck,
    onPlayerLeave: clearLeavingCheck,
    setup: (_world, writer) => {
        const removals = weaponIds.map((gun) =>
            registerWeapon(writer, gun, {
                ...weaponData[gun].weapon,
                //  The draw's rule first: the ammo rule spends a round on a
                //  shot every other rule let through.
                rules: { drawn: drawnRule, ammo: ammoRule },
                muzzle: findBarrel,
                muzzleDirection: findBarrelDirection,
                muzzleFlash: familyFlashes[readFamily(gun)],
            }),
        );
        return () => {
            for (const remove of removals) remove();
        };
    },
    systems: [
        keepGunsSystem,
        loadGunsSystem,
        chooseRoundsSystem,
        defineSystem({
            name: "poseGuns",
            phase: Phase.Rules,
            //  After the guns are held, so a draw the bag refused plays no
            //  clip.
            after: [keepGunsSystem],
            answers: ["reload"],
            description:
                "Plays the weapon's draw, stow, reload and rechamber clips on each keeper's upper body, and holds the weapon's pose between them.",
            run: poseGuns,
        }),
        defineSystem({
            name: "writeAshenRecords",
            phase: Phase.Rules,
            //  After the cast, so a flinch that cancels a wind-up ends its
            //  blow on the same tick; before the reap, so a killing hit
            //  still finds its creature.
            after: [anchorIfPresent(abilities.systems.cast)],
            before: [anchorIfPresent(behaviours.systems.reapDead)],
            description:
                "Writes each common Ashen's and each thrower's loops, one-shot clips and stagger, which the room poses a shot's moment from and every page draws it from.",
            run: writeAshenRecords,
        }),
        defineSystem({
            name: "slowAim",
            phase: Phase.Rules,
            predicted: true,
            //  In the rules, which run before the physics' movement.
            description:
                "Slows each character holding the aim to 0.55 of its walk.",
            run: slowAim,
        }),
    ],
}));

//  Each gun on a held pose raises on the step from the page's aim, the
//  plugin's own input, so every page draws the raise from the step's
//  record, a page that joins mid-raise too. Declared here, since the
//  items' module cannot import the plugin that imports it.
for (const id of weaponIds) {
    const hold = findItemHold(id);
    if (hold?.heldPose)
        defineItemHold(id, { ...hold, raiseInput: arms.inputs.aiming });
}
