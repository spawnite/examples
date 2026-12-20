import {
    findEntityWorld,
    GamepadStick,
    isPlayingAlone,
    type BindableKeyCode,
    type BindingOptions,
    type CharacterSpawnHook,
    type Plugin,
} from "@spawnite/engine/core";
import { farmPadButtons } from "./padLayout";
import { blink } from "../combat/blink";
import { chainBolt } from "../combat/chainBolt";
import { comboBurst } from "../combat/comboBurst";
import { dashCut } from "../combat/dashCut";
import { enemyGroups } from "../combat/enemyGroups";
import { gateRoots } from "../combat/gateRoot";
import { hayknots } from "../combat/hayknots";
import { hopStrike } from "../combat/hopStrike";
import { mouseGuide } from "../combat/mouseGuide";
import { projectiles } from "../combat/projectiles";
import { rootcleaver } from "../combat/rootcleaver";
import { runeCircle } from "../combat/runeCircle";
import { comboLock } from "../combat/combo";
import { burns, SkillName } from "../combat/skillHits";
import { padWheel, skillWheel } from "../combat/skillWheel";
import { skyfall } from "../combat/skyfall";
import { staff } from "../combat/staff";
import { comboChain, comboStacks, swordplay } from "../combat/swordplay";
import { tripleSlash } from "../combat/tripleSlash";
import { weapons } from "../combat/weapons";
import { worldDamage } from "../combat/worldDamage";
import { giveSword, isSwordCrafted, swordStances } from "./benchWeapons";

/** The body the player's character wears on the farm. */
export enum PlayerBody {
    Farmer = "farmer",
    Adventurer = "adventurer",
}

/** What of the combat in src/combat the farm switches on: the sword's swing, the
 *  training dummy, and the bench card's sword skills `skills` lists, on
 *  their keys and bar. The
 *  staff and the Gate Roots are listed as plugins that no scene places;
 *  the farm's snap peas stand in their groups. */
export const combatSwitches = {
    body: PlayerBody.Adventurer,
    trainingPost: true,
    /** The wheel takes the left button, so the sword's click gives way. */
    skillWheel: false,
    /** Off, the counter is not drawn and the sword carries no combo
     *  stacks, so the slash and its sparks keep the sword's plain colours. */
    comboCount: true,
    /** The highest level the combo reaches: 0 white, 1 gold, 2 ember and
     *  3 violet. The count, the damage bonus and every colour stop at its
     *  last stack: 4 stacks and a point more a hit at white. */
    comboLevel: 0,
    /** The training dummy teaches the sword's string, so a press inside a
     *  move's window chains the next move. */
    comboChain: true,
    /** The bench card's skills that work on the maps `skillMaps` in
     *  skillLesson.ts holds, where the slash's lesson teaches them. A skill
     *  left out does nothing on its key, its pad button or the bar.
     *  ponytail: the dash cut stays out, since the farm's dash is a dodge
     *  that deals no damage, as decided. Adding it here makes the dash
     *  the bench card's cut. */
    skills: [SkillName.TripleSlash, SkillName.Spin] as readonly SkillName[],
    /** The dash, on Shift, the pad's East and its own button on the bar,
     *  on every map from the farm on, where its lesson teaches it: a dodge
     *  that cuts nothing while `skills` leaves the dash cut out. The glade
     *  teaches stepping away. */
    dash: true,
};

comboChain.isOn = combatSwitches.comboChain;
comboStacks.isOn = combatSwitches.comboCount;
comboLock.level = combatSwitches.comboLevel;
padWheel.isListed = true;

/** A spawn hook that runs only on a player's character in a game played
 *  alone, so the town's room and the villagers carry no combat. */
const runAloneForPlayers =
    (hook: CharacterSpawnHook): CharacterSpawnHook =>
    (context) => {
        const world = findEntityWorld(context.character);
        if (context.player && world && isPlayingAlone(world)) hook(context);
    };

//  The combat's slash sits on E, which orbits the farm's camera, so it
//  moves to F; the dash keeps the combat's Shift and the spin its R. The
//  pad keeps the combat's buttons.
/** The farm's key for each sword skill the bench's card shows, in the
 *  card's order. */
export const farmSkillKeys = {
    [SkillName.TripleSlash]: "KeyF",
    [SkillName.Spin]: "KeyR",
    [SkillName.DashCut]: "ShiftLeft",
} as const satisfies Partial<Record<SkillName, BindableKeyCode>>;

/** A sword skill the farm binds. */
export type FarmSkill = keyof typeof farmSkillKeys;

/** Whether the farm binds `skill`, so its bar shows it. */
export const isFarmSkill = (skill: SkillName): skill is FarmSkill =>
    skill in farmSkillKeys;

/** `skill`'s key as its icon's corner shows it, such as `F` or `Shift`. */
export const readFarmSkillGlyph = (skill: FarmSkill) =>
    farmSkillKeys[skill].replace(/^Key/, "").replace(/(Left|Right)$/, "");

/** The keys and pad buttons the farm gives one of a plugin's inputs, in
 *  place of none, or the pad's stick it gives a two-axis input. */
type FarmBinding =
    Pick<BindingOptions, "keys" | "gamepad"> | { gamepad: GamepadStick };

/** An input handle with no key, pad button, stick or touch control: only
 *  a view's `setInput` holds it. */
const unbindInput = (handle: object) => {
    const {
        keys,
        gamepad: _gamepad,
        touch: _touch,
        stickPress: _stickPress,
        ...rest
    } = handle as {
        keys?: unknown;
        gamepad?: unknown;
        touch?: unknown;
        stickPress?: unknown;
    };
    return Object.freeze({ ...rest, ...(Array.isArray(keys) && { keys: [] }) });
};

//  ponytail: a game-side patch over two engine gaps. `controls()` moves
//  only the engine's and page actions' keys, never a plugin input's, and
//  no plugin option gates it to play alone. A copy of each plugin with its
//  inputs bound as the farm names and its spawn hook gated stands in. The
//  engine's input rebinding for plugins and a per-scene plugin list would
//  lift it.
/** `plugin` with each input unbound but where `bindings` binds it, and its
 *  spawn hook run only on a player's character played alone. */
function keepToFarm<Made extends Plugin>(
    plugin: Made,
    bindings: Partial<Record<keyof Made["inputs"], FarmBinding>> = {},
): Made {
    const inputs = Object.freeze(
        Object.fromEntries(
            Object.entries(plugin.inputs).map(([key, handle]) => [
                key,
                Object.freeze({
                    ...unbindInput(handle),
                    ...bindings[key as keyof Made["inputs"]],
                }),
            ]),
        ),
    );
    const { onCharacterSpawn } = plugin as {
        onCharacterSpawn?: CharacterSpawnHook;
    };
    //  The copy keeps the plugin's symbol-keyed systems and brand, which a
    //  spread carries; its handle records keep their typed keys.
    return {
        ...plugin,
        inputs,
        ...(onCharacterSpawn && {
            onCharacterSpawn: runAloneForPlayers(onCharacterSpawn),
        }),
    };
}

/** The combat's swordplay, its traits held back until the bench makes the
 *  sword, which hands them over, so no key or button swings a sword the
 *  player does not have. With the chain off the combo's stacks stay out
 *  too, as `giveSword` leaves them. */
function farmSwordplay() {
    const made = keepToFarm(swordplay(), {
        //  The left click swings through `SwordClick`, which also draws
        //  the touch button.
        attack: { gamepad: [farmPadButtons.attack] },
        spin: {
            keys: [farmSkillKeys[SkillName.Spin]],
            gamepad: [farmPadButtons.spin],
        },
    });
    return {
        ...made,
        onCharacterSpawn: runAloneForPlayers(({ writer, character }) => {
            const world = findEntityWorld(character);
            if (world && isSwordCrafted(world)) giveSword(writer, character);
        }),
    } as typeof made;
}

/** The combat as the farm lists it, every input unbound but the
 *  swing, the bench card's three skills and the pad's skill wheel, which
 *  `skillsSwitch` refuses where `skills` leaves them out, then the click's stance
 *  on G.
 *  Its jumps and diagonal stops stay out, as they change the farmer's
 *  walk. */
export const farmCombat = () => [
    keepToFarm(weapons()),
    keepToFarm(mouseGuide()),
    farmSwordplay(),
    keepToFarm(burns()),
    keepToFarm(projectiles()),
    //  The right stick steers the pad's skill wheel.
    keepToFarm(staff(), { aim: { gamepad: GamepadStick.Right } }),
    keepToFarm(rootcleaver()),
    keepToFarm(dashCut(), {
        dash: {
            keys: [farmSkillKeys[SkillName.DashCut], "ShiftRight"],
            gamepad: [farmPadButtons.dash],
        },
    }),
    keepToFarm(blink()),
    keepToFarm(runeCircle()),
    keepToFarm(chainBolt()),
    keepToFarm(tripleSlash(), {
        slash: {
            keys: [farmSkillKeys[SkillName.TripleSlash]],
            gamepad: [farmPadButtons.slash],
        },
    }),
    keepToFarm(skyfall()),
    keepToFarm(hopStrike()),
    keepToFarm(comboBurst()),
    keepToFarm(skillWheel(), {
        open: { gamepad: [farmPadButtons.skillWheel] },
    }),
    keepToFarm(gateRoots()),
    keepToFarm(hayknots()),
    keepToFarm(enemyGroups()),
    keepToFarm(worldDamage()),
    swordStances(),
];
