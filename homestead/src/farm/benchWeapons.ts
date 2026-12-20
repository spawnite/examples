import {
    buttonInput,
    createQuery,
    defineCommand,
    defineEvent,
    definePlugin,
    defineSystem,
    defineTrait,
    emitEvent,
    findCharacter,
    findEntity,
    findEntityWorld,
    isPlayingAlone,
    measureLength,
    oneOf,
    Phase,
    playClip,
    readCommands,
    readInput,
    setTrait,
    TransformTrait,
    addTrait,
    WhenAbsent,
    type AuthoritativeStep,
    type Entity,
    type EntityAuthority,
    type Position,
    type PredictedEntity,
    type PredictedStep,
    type World,
} from "@spawnite/engine/core";
import { characters } from "@spawnite/engine/characters";
import { countItem, removeItem } from "@spawnite/engine/inventory";
import { ComboTrait } from "../combat/combo";
import {
    AimTargetTrait,
    comboStacks,
    HurtTrait,
    swordplay,
    SwordTrait,
} from "../combat/swordplay";
import {
    drawClip,
    restTuning,
    WeaponName,
    weapons,
    WeaponTrait,
} from "../combat/weapons";
import { runAlone } from "./alone";
import { FarmItem } from "./items";
import { kitPressReach } from "./prompt";

//  Albion Online and Dragon Quest Builders 2 each have the player make a
//  first weapon at a bench before the first fight (from memory). The
//  glade's workbench holds the two first weapons; the sword is made from
//  the wood the oaks give, and the staff waits on the staff's skills.

/** The wood a wooden sword takes at the workbench. */
export const swordWoodCost = 3;

/** Metres from a weapon on the bench within which its name tag shows. */
export const benchTagReach = 4;

/** Where a weapon is pressed from, as metres from where it lies, and the
 *  press's reach in metres. */
interface BenchPress {
    press: Position;
    reach: number;
}

//  The sword is pressed from anywhere along the bench's 2 m front and
//  round its west end, at the reach of the oaks and the axe's stump just
//  before it, so the card opens where a player stops, as at a tree. Its
//  press point stands at the front's middle, so its reach covers both
//  ends. The staff's stands before its rack's west half, between it and
//  the crates, so the staff stands clear on the character's east.
/** Each weapon's press point and reach. */
export const benchPresses: Record<WeaponName, BenchPress> = {
    [WeaponName.Sword]: { press: [0, 0, 0.3], reach: kitPressReach },
    [WeaponName.Staff]: { press: [-0.45, 0, 0.75], reach: 0.55 },
};

/** Metres past a press's reach within which a craft is still taken: a
 *  body's radius, which an Interact's reach meets the edge of, and a
 *  step's slack. */
const craftSlack = 0.6;

/** One weapon lying on the workbench. */
export const BenchWeaponTrait = defineTrait("benchWeapon", {
    weapon: WeaponName.Sword,
});

/** How many wooden swords the player has made at the bench, on the world
 *  as the glade's axe is, so the bench stays bare of the sword when its
 *  scene mounts again, and a new farm sets it back. A count rather than a
 *  flag, so the hand-over below runs once for each. */
export const SwordCraftedTrait = defineTrait("swordCrafted", { crafts: 0 });

/** The words the bench's button makes the sword with, which the glade's
 *  shut gate says too. */
export const swordCraftWords = "Craft wooden sword";

/** What the glade's shut gate says in place of the craft while the bag
 *  is short of the sword's wood. */
export const swordWoodWords = "Chop oaks for wood";

/** A weapon made at the bench, on the bench's weapon, and by whom. */
export const WeaponCraftedEvent = defineEvent(
    "weaponCrafted",
    () => ({ by: null as Entity | null }),
    { entities: { by: WhenAbsent.Null } },
);

/** The crafts a character has taken into its hand, so each is drawn
 *  once. */
const SwordInHandTrait = defineTrait(
    "swordInHand",
    { crafts: 0 },
    { predicted: true },
);

/** Why the bench turned a craft away. */
export enum CraftRefusal {
    NoCharacter = "no-character",
    NotYet = "not-yet",
    Crafted = "crafted",
    TooFar = "too-far",
    ShortWood = "short-wood",
}

/** Whether the wooden sword has been made, so it no longer lies on the
 *  bench. */
export const isSwordCrafted = (world: World) =>
    (world.get(SwordCraftedTrait)?.crafts ?? 0) > 0;

// ponytail: the staff is shown and not made until its skills come over,
// as the plan page orders it; its card says Coming soon until then.
/** Whether the bench makes `weapon`: the wooden sword alone today. */
export const isWeaponCraftable = (weapon: WeaponName) =>
    weapon === WeaponName.Sword;

/** Whether `character`'s bag covers the sword and it is not made yet. */
export const canCraftSword = (world: World, character: Entity | undefined) =>
    !!character &&
    !isSwordCrafted(world) &&
    countItem(character, FarmItem.Wood) >= swordWoodCost;

const benchWeapons = createQuery(BenchWeaponTrait, TransformTrait);

/** Makes `weapon` for `crafter` at the bench: the sword alone, not made
 *  yet, the crafter at its press point, and the bag covering its wood.
 *  Returns the refusal, or null once made. */
function craftWeapon(
    step: AuthoritativeStep,
    crafter: Entity,
    weapon: WeaponName,
): CraftRefusal | null {
    if (!isWeaponCraftable(weapon)) return CraftRefusal.NotYet;
    if (isSwordCrafted(step.world)) return CraftRefusal.Crafted;
    const at = crafter.get(TransformTrait)?.position;
    const { press, reach } = benchPresses[weapon];
    const near = findEntity(step.world, benchWeapons, (entity) => {
        const lying = entity.get(TransformTrait)?.position;
        return (
            entity.get(BenchWeaponTrait)?.weapon === weapon &&
            !!at &&
            !!lying &&
            measureLength(
                at.x - lying.x - press[0],
                at.z - lying.z - press[2],
            ) <=
                reach + craftSlack
        );
    });
    if (!near) return CraftRefusal.TooFar;
    if (countItem(crafter, FarmItem.Wood) < swordWoodCost)
        return CraftRefusal.ShortWood;
    removeItem(step, crafter, { item: FarmItem.Wood, count: swordWoodCost });
    setTrait(step, step.world, SwordCraftedTrait, {
        crafts: (step.world.get(SwordCraftedTrait)?.crafts ?? 0) + 1,
    });
    emitEvent(step, WeaponCraftedEvent, { by: crafter }, { entity: near });
    return null;
}

/** Takes each craft a player asks for at the bench. */
function takeCrafts(step: AuthoritativeStep) {
    for (const command of readCommands(step, bench.commands.craft)) {
        const crafter = findCharacter(step.world, command.player);
        const refusal = crafter
            ? craftWeapon(step, crafter, command.payload.weapon)
            : CraftRefusal.NoCharacter;
        if (refusal) command.refuse(refusal);
        else command.accept();
    }
}

/** Whether the player's left click swings the sword rather than walking
 *  and pressing, as the stance key and the craft set it. */
export const SwordStanceTrait = defineTrait(
    "swordStance",
    { isReady: false },
    { predicted: true },
);

const stances = createQuery(SwordStanceTrait, WeaponTrait, SwordTrait);

//  Skyrim draws and sheathes on R (from memory); the spin holds R, so the
//  stance takes G, which neither uses.
/** Turns the click's swing on and off on the stance key, drawing the sword
 *  as it turns on, which the sword's rest then sheathes. */
function stepStances(step: PredictedStep) {
    step.updateEachPredicted(stances, ([stance, weapon], character) => {
        if (!readInput(character, swordStances.inputs.stance)) return;
        stance.isReady = !stance.isReady;
        if (!stance.isReady || weapon.held !== WeaponName.Sword) return;
        weapon.isDrawn = true;
        weapon.restSeconds = 0;
        weapon.isPuttingAway = false;
        playClip(step, character, drawClip, {
            end: restTuning.drawSeconds,
            stopOnMove: true,
        });
    });
}

//  ponytail: the click's stance stands in for a left button that always
//  swings, as Gatewick's skill wheel binds it, because the engine keeps its interactable pick
//  from a ray to itself, so a claim cannot leave a click on a thing to
//  the walk and swing at the ground. Exporting that pick lifts it.
/** The left click's sword stance on G, on the farm alone. */
export const swordStances = definePlugin(() => ({
    name: "sword-stances",
    requires: [characters, weapons, swordplay],
    inputs: {
        stance: buttonInput({ edge: true, keys: ["KeyG"] }),
    },
    //  A character spawned after the craft, such as on the farm after the
    //  glade, takes the sword's click at once, as the hand-over gives it.
    onCharacterSpawn: ({ writer, character, player }) => {
        if (!player) return;
        const world = findEntityWorld(character);
        addTrait(writer, character, SwordStanceTrait, {
            isReady: !!world && isSwordCrafted(world),
        });
    },
    systems: [
        defineSystem({
            name: "stance",
            phase: Phase.Rules,
            predicted: true,
            after: [swordplay.systems.rest],
            run: stepStances,
        }),
    ],
}));

const holders = createQuery(SwordInHandTrait, SwordStanceTrait, WeaponTrait);

/** Puts each sword made since a character last looked into its hand,
 *  sheathed at the hip as the adventurer carries it, with the
 *  click's stance on so the next click swings it. The traits every sword
 *  move reads come with it, so no key swings a sword before the bench
 *  makes one. */
function handOverSwords(step: PredictedStep) {
    const crafts = step.world.get(SwordCraftedTrait)?.crafts ?? 0;
    step.updateEachPredicted(holders, ([hand, stance, weapon], character) => {
        if (hand.crafts >= crafts) return;
        hand.crafts = crafts;
        stance.isReady = true;
        weapon.held = WeaponName.Sword;
        giveSword(step, character);
    });
}

/** Gives `character` the traits every sword move reads, where it lacks
 *  them: the combo's stacks only while they are on, so with them off no
 *  blow escalates or tints the slash. */
export function giveSword(
    writer: PredictedStep | EntityAuthority,
    character: PredictedEntity,
) {
    if (!character.has(SwordTrait)) addTrait(writer, character, SwordTrait);
    if (!character.has(HurtTrait)) addTrait(writer, character, HurtTrait);
    if (!character.has(AimTargetTrait))
        addTrait(writer, character, AimTargetTrait);
    if (comboStacks.isOn && !character.has(ComboTrait))
        addTrait(writer, character, ComboTrait);
}

/** The workbench's craft, and the made sword handed to the crafter. */
export const bench = definePlugin(() => ({
    name: "bench",
    requires: [swordStances],
    commands: {
        /** Makes a weapon at the glade's workbench, from the bag's wood. */
        craft: defineCommand(
            { weapon: oneOf(WeaponName) },
            {
                refusals: Object.values(CraftRefusal),
                perSecond: 4,
                burst: 4,
            },
        ),
    },
    setup(world, writer) {
        if (!isPlayingAlone(world)) return;
        addTrait(writer, world, SwordCraftedTrait);
    },
    //  A character spawned after the craft, such as on the next map, holds
    //  it already, so it is not drawn again.
    onCharacterSpawn: ({ writer, character, player }) => {
        const crafts =
            findEntityWorld(character)?.get(SwordCraftedTrait)?.crafts ?? 0;
        if (player) addTrait(writer, character, SwordInHandTrait, { crafts });
    },
    systems: [
        defineSystem({
            name: "takeCrafts",
            phase: Phase.Rules,
            answers: ["craft"],
            description:
                "Makes a wooden sword at the glade's workbench for the player who stands at it with the wood.",
            run: runAlone(takeCrafts),
        }),
        defineSystem({
            name: "handOverSwords",
            phase: Phase.Rules,
            predicted: true,
            before: [swordStances.systems.stance],
            description:
                "Puts a sword made at the bench into its maker's hand, sheathed at the hip.",
            run: handOverSwords,
        }),
    ],
}));
