import {
    addTrait,
    buttonInput,
    CharacterTrait,
    createQuery,
    definePlugin,
    defineSystem,
    defineTrait,
    DownedTrait,
    GamepadButton,
    isMovementLocked,
    Phase,
    playClip,
    readInput,
    readTrait,
    type BindableKeyCode,
    type ButtonInputDeclaration,
    type Entity,
    type PredictedStep,
} from "@spawnite/engine/core";
import { characters } from "@spawnite/engine/characters";
import type { SkillName } from "./skillHits";

//  Moonlighter keeps two weapons and toggles them in a fight on one key;
//  Hades swaps only between runs (the staff research, 2026-12-06). Number
//  keys pick a weapon outright, as Diablo IV and Path of Exile pick from a
//  bar and Minecraft from its hotbar (from memory). A press swaps at once
//  when the hands are free. A press during an attack waits until the
//  attack ends, so the swap never cuts it short.

/** Each weapon the adventurer carries, by name. */
export enum WeaponName {
    Sword = "sword",
    Staff = "staff",
}

//  Octopath Traveler's field sprites hang a sword at the hip, hilt forward
//  and tip trailing, and A Link to the Past carries it on the back; both
//  from memory. A weapon names where it rests; the view draws the rest.
/** Where a weapon rests while it is put away. */
export enum WeaponRest {
    /** In a scabbard at the left hip. */
    Hip = "hip",
    /** Across the back. */
    Back = "back",
}

/** One weapon: what the shared pieces read of it. Its layer, the
 *  picture drawn over the body, is the view's `weaponLayers` row. Its
 *  moves live in its own file, whose system steps only while it is held: the sword's
 *  `comboRows` and `swings` in swordplay.ts, the staff's `staffCasts` in
 *  staff.ts. A third weapon is one more row and its file. */
export interface WeaponRow {
    name: WeaponName;
    /** The accessible name, which no player reads. */
    label: string;
    /** The bar's icon for it under the game's public folder. */
    icon: string;
    /** Its own skills on the bar, beside the shared ones. Shift is the
     *  held weapon's dodge: the sword's dash cut, the staff's blink. */
    skills: readonly `${SkillName}`[];
    /** Where it rests while it is put away. */
    rest: WeaponRest;
    /** The key that picks it, the number of its place in the table. */
    key: BindableKeyCode;
}

/** Every weapon, in the order the swap walks them and their keys count. */
export const weaponRows: readonly WeaponRow[] = [
    {
        name: WeaponName.Sword,
        label: "Sword",
        icon: "skills/sword.png",
        skills: [
            "dash-cut",
            "rootcleaver",
            "triple-slash",
            "spin",
            "skyfall",
            "hop-strike",
            "combo-burst",
        ],
        rest: WeaponRest.Hip,
        key: "Digit1",
    },
    {
        name: WeaponName.Staff,
        label: "Staff",
        icon: "skills/staff.png",
        skills: ["blink", "fire-bolt", "rune-circle", "chain-bolt"],
        rest: WeaponRest.Back,
        key: "Digit2",
    },
];

/** Whether the bar shows `skill` while `held` is in hand: a skill no
 *  weapon names is shared and shows with every one. */
export function isSkillShown(skill: SkillName, held: WeaponName) {
    const owner = weaponRows.find((row) => row.skills.includes(skill));
    return !owner || owner.name === held;
}

/** The weapon row named `name`. */
export const findWeapon = (name: WeaponName) =>
    weaponRows.find((row) => row.name === name) ?? weaponRows[0];

/** The swap's numbers, in seconds. */
export const swapTuning = {
    /** Seconds a press made in an attack is kept before it is dropped. */
    keepSeconds: 0.6,
    /** Seconds the swap's flourish holds the body. */
    flourishSeconds: 0.22,
};

//  The sword is sheathed at rest. The delay only outlasts a
//  chain's next press. Twilight Princess and Wind Waker wait a few seconds after the
//  last swing, with a flourish and a click (from memory).
/** How long the weapon stays drawn, in seconds. */
export const restTuning = {
    /** Seconds with no attack before the put-away starts. */
    sheatheDelaySeconds: 0.4,
    /** Seconds the put-away takes; an attack in it keeps the weapon out.
     *  The sheathe row plays in it. */
    putAwaySeconds: 0.35,
    /** Seconds the draw row lasts at its own pace. It plays sped up to
     *  fill the first attack's wind-up, so the cut lands on its tick. */
    drawSeconds: 0.2,
};

/** The row the sword is drawn from the hip in: the hand at the hilt, the
 *  blade pulled out, then on guard. */
export const drawClip = "draw";
/** The row the sword goes back in: the blade in, the hand let go. */
export const sheatheClip = "sheathe";

/** Steps `weapon`'s draw by `deltaSeconds`: drawn while `isAttacking`,
 *  then put away once the delay and the put-away's beat have run. */
export function stepRest(
    weapon: Pick<
        WeaponState,
        "isDrawn" | "restSeconds" | "isPuttingAway" | "sheathes"
    >,
    isAttacking: boolean,
    deltaSeconds: number,
) {
    if (isAttacking) {
        weapon.isDrawn = true;
        weapon.restSeconds = 0;
        weapon.isPuttingAway = false;
        return;
    }
    if (!weapon.isDrawn) return;
    weapon.restSeconds += deltaSeconds;
    const { sheatheDelaySeconds, putAwaySeconds } = restTuning;
    weapon.isPuttingAway = weapon.restSeconds > sheatheDelaySeconds + 1e-6;
    if (weapon.restSeconds < sheatheDelaySeconds + putAwaySeconds - 1e-6)
        return;
    weapon.isDrawn = false;
    weapon.isPuttingAway = false;
    weapon.sheathes += 1;
}

/** The row the swap to the sword plays: the spin's first frames, the
 *  blade turned once in the hand. The swap to the staff plays none, as
 *  the spin is a sword's. */
export const swapClip = "spin";

const weaponDefaults = {
    held: WeaponName.Sword,
    isKept: false,
    /** The weapon a kept press picks. */
    kept: WeaponName.Sword,
    keptSeconds: 0,
    swaps: 0,
    isHeld: false,
    /** Seconds left of the flourish, which a kept press waits out. */
    flourishSeconds: 0,
    //  Whether the held weapon is out of its rest, the seconds since its
    //  last attack, whether its put-away plays, and how many it has made,
    //  so a view plays each one's sound once.
    isDrawn: false,
    restSeconds: 0,
    isPuttingAway: false,
    sheathes: 0,
};

/** The fields of `WeaponTrait` a step writes. */
export type WeaponState = typeof weaponDefaults;

/** The weapon a character holds, its kept swap press, how many swaps it
 *  has made, so a view plays each flourish once, and whether it is drawn. */
export const WeaponTrait = defineTrait("weapon", weaponDefaults, {
    predicted: true,
});

/** Whether `character` holds `weapon`; a body with no weapon holds the
 *  sword. */
export const isWeaponHeld = (character: Entity, weapon: WeaponName) =>
    (readTrait(character, WeaponTrait)?.held ?? WeaponName.Sword) === weapon;

/** The weapon after `name` in the table, round to the first. */
export function readNextWeapon(name: WeaponName) {
    const index = weaponRows.findIndex((row) => row.name === name);
    return weaponRows[(index + 1) % weaponRows.length].name;
}

const holders = createQuery(WeaponTrait);

/** The weapon a press this tick picks: its own key's, or the cycle's
 *  next after the weapon held or already picked. */
function readPicked(character: Entity, weapon: WeaponState, isCycled: boolean) {
    for (const row of weaponRows)
        if (readInput(character, weapons.inputs[row.name])) return row.name;
    if (!isCycled) return undefined;
    return readNextWeapon(weapon.isKept ? weapon.kept : weapon.held);
}

/** Steps each character's swap: a press kept until the hands are free,
 *  on the ground, then the picked weapon and its flourish. */
function stepSwaps(step: PredictedStep) {
    step.updateEachPredicted(holders, ([weapon], character) => {
        const isDown = readInput(character, weapons.inputs.swap);
        //  A fallen character keeps no pick, made before the fall or since.
        if (character.has(DownedTrait)) {
            weapon.isHeld = isDown;
            weapon.isKept = false;
            return;
        }
        const picked = readPicked(character, weapon, isDown && !weapon.isHeld);
        weapon.isHeld = isDown;
        if (picked) {
            weapon.isKept = true;
            weapon.kept = picked;
            weapon.keptSeconds = 0;
        }
        weapon.flourishSeconds = Math.max(
            0,
            weapon.flourishSeconds - step.deltaSeconds,
        );
        if (!weapon.isKept) return;
        weapon.keptSeconds += step.deltaSeconds;
        if (weapon.keptSeconds > swapTuning.keepSeconds + 1e-6) {
            weapon.isKept = false;
            return;
        }
        const isGrounded = character.get(CharacterTrait)?.isGrounded ?? true;
        if (
            !isGrounded ||
            weapon.flourishSeconds > 0 ||
            isMovementLocked(step, character)
        )
            return;
        weapon.isKept = false;
        //  The held weapon's own key does nothing.
        if (weapon.kept === weapon.held) return;
        weapon.held = weapon.kept;
        weapon.swaps += 1;
        //  The flourish turns the new weapon in the hand: it is drawn.
        stepRest(weapon, true, 0);
        weapon.flourishSeconds = swapTuning.flourishSeconds;
        if (weapon.held !== WeaponName.Sword) return;
        playClip(step, character, swapClip, {
            lockMovement: true,
            end: swapTuning.flourishSeconds,
        });
    });
}

/** A weapon's key, which picks it outright. */
const pickInput = (name: WeaponName) =>
    buttonInput({ edge: true, keys: [findWeapon(name).key] });

/** The adventurer's weapons: which it holds, a number key for each, and a
 *  gamepad's Select or the bar's weapon icon to swap to the next. */
export const weapons = definePlugin(() => ({
    name: "adventurer-weapons",
    requires: [characters],
    inputs: {
        //  The held weapon's first skill on Q: Rootcleaver with the sword,
        //  the fire bolt with the staff, as Moonlighter's and Diablo's
        //  weapon sets share a key (from memory). The shoulders and
        //  triggers hold the other skills, so a gamepad takes it on the
        //  D-pad's up.
        skill: buttonInput({
            edge: true,
            keys: ["KeyQ"],
            gamepad: [GamepadButton.DpadUp],
        }),
        //  The same two skills by name, with no key, for the bar and the
        //  wheel: a press there casts only the skill it shows, so a swap
        //  in the same tick casts nothing of the next weapon's.
        cleave: buttonInput({ edge: true }),
        fireBolt: buttonInput({ edge: true }),
        //  No key and no touch control of its own: the bar's weapon icon
        //  presses it.
        swap: buttonInput({ gamepad: [GamepadButton.Select] }),
        //  One a weapon, by its name, which the type asks of every weapon.
        ...({
            [WeaponName.Sword]: pickInput(WeaponName.Sword),
            [WeaponName.Staff]: pickInput(WeaponName.Staff),
        } satisfies Record<WeaponName, ButtonInputDeclaration>),
    },
    onCharacterSpawn: ({ writer, character }) => {
        addTrait(writer, character, WeaponTrait);
    },
    systems: [
        defineSystem({
            name: "swap",
            phase: Phase.Input,
            predicted: true,
            run: stepSwaps,
        }),
    ],
}));
