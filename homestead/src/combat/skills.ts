import {
    readTrait,
    type Entity,
    type ButtonInputHandle,
} from "@spawnite/engine/core";
import type { CooldownKey } from "@spawnite/engine/cooldowns";
import { blink, blinkCooldown, blinkTuning } from "./blink";
import {
    chainBolt,
    chainBoltClip,
    chainBoltCooldown,
    chainBoltTuning,
} from "./chainBolt";
import { dashClip, dashCooldown, dashCut, dashTuning } from "./dashCut";
import { cleaveEffects, cleaveFeel } from "./hitFeel";
import { fireBoltTuning } from "./projectiles";
import { cleaveClip, cleaveCooldown } from "./rootcleaver";
import {
    runeCircle,
    runeCircleClip,
    runeCircleCooldown,
    runeCircleTuning,
} from "./runeCircle";
import { SkillName } from "./skillHits";
import {
    CastName,
    findCast,
    fireBoltCooldown,
    readCastClips,
    StaffClip,
    staffTuning,
} from "./staff";
import { weapons } from "./weapons";
import {
    measureCuts,
    tripleCooldown,
    tripleCuts,
    tripleSlash,
    tripleTuning,
} from "./tripleSlash";
import {
    burstCooldown,
    burstTuning,
    comboBurst,
    readBurstContactSeconds,
} from "./comboBurst";
import {
    skyfall,
    skyfallClip,
    skyfallCooldown,
    skyfallTuning,
} from "./skyfall";
import {
    hopStrike,
    hopStrikeCooldown,
    hopStrikeRow,
    hopStrikeTuning,
    readHopStrikeBuildUpSeconds,
} from "./hopStrike";
import {
    findSwing,
    spinCooldown,
    spinTuning,
    SwingName,
    swordplay,
    swordTuning,
    SwordTrait,
} from "./swordplay";
import { ComboTrait, readComboLevel } from "./combo";

/** The numbers every skill's tuning holds, beside its own. */
export interface SkillTuning {
    /** Seconds before the next. */
    cooldownSeconds: number;
    /** Health a blow takes before the combo's stacks add theirs. */
    damage: number;
}

/** The weapon a skill belongs to, whose bar shows it. */
export enum SkillWeapon {
    Sword = "sword",
    Staff = "staff",
}

/** Where a skill held to charge stands, as the wheel reads it. */
export enum SkillCharge {
    /** Not charging. */
    None = "none",
    Charging = "charging",
    /** Charged: a let-go fires it. */
    Ready = "ready",
}

//  Hades' and Diablo IV's skills each read a wind-up before the blow, a
//  short one for a quick skill (from memory): every attack and skill shows
//  a build-up before its hit on every input, including the wheel. The build-up
//  can be short.
/** Seconds no skill's build-up falls under: six frames at 60 a second. */
export const skillBuildUpFloorSeconds = 0.1;

/** What a skill shows before its first blow, however it is started. */
export interface SkillBuildUp {
    /** Seconds from its start to its first blow, read live from its
     *  tuning, never under `skillBuildUpFloorSeconds`. */
    readSeconds: () => number;
    /** The drawn clips that show through it: rows of the adventurer's
     *  sheet or clips of the staff's or the sword's effects. */
    clips: readonly string[];
}

/** One skill on the bar: its press, its cooldown, its numbers and its
 *  icon. A new skill is one more row and its own file. */
export interface SkillRow {
    name: SkillName;
    /** The weapon whose bar shows it; left out, every weapon's. */
    weapon?: SkillWeapon;
    /** The accessible name, which no player reads on the bar. */
    label: string;
    /** The key glyph drawn on the icon, hidden on a touch screen. */
    keyGlyph: string;
    input: ButtonInputHandle;
    /** The input a pad presses for it, which the bar's cap names on a pad,
     *  where `input` has no pad control, such as the D-pad's up for a
     *  skill only the bar presses by name. Left out, `input`. */
    padInput?: ButtonInputHandle;
    cooldown: CooldownKey;
    /** The numbers the devtools' skill row tunes, read live by the skill. */
    tuning: SkillTuning;
    /** Its effects' switches, which the devtools' row shows beside. */
    effects?: Record<string, boolean>;
    /** The icon under the game's public folder. */
    icon: string;
    buildUp: SkillBuildUp;
    /** The level a press would spend, such as the burst's from the combo's
     *  stacks: 0 refuses it, and 1 to 3 colour its icon. Left out, it is
     *  always usable and has no level. */
    readLevel?: (character: Entity) => number;
    /** Where its charge stands, for a skill held to charge and let go to
     *  fire, such as the spin: the wheel holds its input until it reads
     *  ready. Left out, a press fires it. */
    readCharge?: (character: Entity) => SkillCharge;
    /** Whether it is left off the wheel and its button stays on a touch
     *  screen's bar, for a skill a drag is too slow for, such as the dash. */
    isKeptOnTouch?: boolean;
}

//  Keys round W, A, S and D, as Hades' dash, attack and special sit
//  round them (from memory): Shift darts, Q, E, R, F, C and V each a skill.
//  On a gamepad the face buttons West and North are the sword's, South the
//  jump's, so the dash takes East, the skills the shoulders and
//  triggers, the held weapon's skill the D-pad's up and the dive its down,
//  and its left holds the skill wheel open.
/** Every skill, in the bar's order. */
export const skillRows: readonly SkillRow[] = [
    {
        name: SkillName.DashCut,
        label: "Dash cut",
        weapon: SkillWeapon.Sword,
        keyGlyph: "⇧",
        input: dashCut.inputs.dash,
        cooldown: dashCooldown,
        tuning: dashTuning,
        icon: "skills/dash-cut.png",
        buildUp: {
            //  The dart is its build-up: the cut lands as it ends.
            readSeconds: () => dashTuning.dashSeconds,
            clips: [dashClip],
        },
        isKeptOnTouch: true,
    },
    {
        name: SkillName.Blink,
        label: "Blink",
        weapon: SkillWeapon.Staff,
        keyGlyph: "⇧",
        input: blink.inputs.blink,
        padInput: dashCut.inputs.dash,
        cooldown: blinkCooldown,
        tuning: blinkTuning,
        icon: "skills/blink.png",
        buildUp: {
            //  The rune left behind draws itself, then bursts.
            readSeconds: () => blinkTuning.runeSeconds,
            clips: ["blink-vanish"],
        },
        isKeptOnTouch: true,
    },
    {
        name: SkillName.Rootcleaver,
        label: "Rootcleaver",
        weapon: SkillWeapon.Sword,
        keyGlyph: "Q",
        input: weapons.inputs.cleave,
        padInput: weapons.inputs.skill,
        cooldown: cleaveCooldown,
        tuning: cleaveFeel,
        effects: cleaveEffects,
        icon: "skills/rootcleaver.png",
        buildUp: {
            readSeconds: () => cleaveFeel.windupSeconds / swordTuning.tempo,
            clips: [cleaveClip],
        },
    },
    {
        name: SkillName.TripleSlash,
        label: "Multi slash",
        weapon: SkillWeapon.Sword,
        keyGlyph: "E",
        input: tripleSlash.inputs.slash,
        cooldown: tripleCooldown,
        tuning: tripleTuning,
        icon: "skills/triple-slash.png",
        buildUp: {
            readSeconds: () => measureCuts().contacts[0] / swordTuning.tempo,
            clips: [tripleCuts[0].swing].map(
                (name) => findSwing(name)?.clip ?? name,
            ),
        },
    },
    {
        name: SkillName.FireBolt,
        label: "Fire bolt",
        weapon: SkillWeapon.Staff,
        keyGlyph: "Q",
        input: weapons.inputs.fireBolt,
        padInput: weapons.inputs.skill,
        cooldown: fireBoltCooldown,
        tuning: fireBoltTuning,
        icon: "skills/fire-bolt.png",
        buildUp: {
            readSeconds: () =>
                findCast(CastName.FireBolt).windupSeconds / staffTuning.tempo,
            clips: [...readCastClips(StaffClip.FireBolt), "fire-gather"],
        },
    },
    {
        name: SkillName.RuneCircle,
        label: "Rune circle",
        weapon: SkillWeapon.Staff,
        keyGlyph: "R",
        input: runeCircle.inputs.channel,
        padInput: swordplay.inputs.spin,
        cooldown: runeCircleCooldown,
        tuning: runeCircleTuning,
        icon: "skills/rune-circle.png",
        buildUp: {
            readSeconds: () => runeCircleTuning.drawSeconds,
            clips: [runeCircleClip, "rune-streak"],
        },
    },
    {
        name: SkillName.ChainBolt,
        label: "Chain bolt",
        weapon: SkillWeapon.Staff,
        keyGlyph: "E",
        input: chainBolt.inputs.chain,
        padInput: tripleSlash.inputs.slash,
        cooldown: chainBoltCooldown,
        tuning: chainBoltTuning,
        icon: "skills/chain-bolt.png",
        buildUp: {
            readSeconds: () => chainBoltTuning.gatherSeconds,
            clips: [...readCastClips(chainBoltClip), "arcane-gather"],
        },
    },
    {
        name: SkillName.Spin,
        label: "Spin",
        weapon: SkillWeapon.Sword,
        keyGlyph: "R",
        input: swordplay.inputs.spin,
        cooldown: spinCooldown,
        tuning: spinTuning,
        icon: "skills/spin.png",
        buildUp: {
            //  The charge, then the turn's own wind-up.
            readSeconds: () => {
                const spin = findSwing(SwingName.Spin);
                return (
                    (spin?.chargeSeconds ?? 0) +
                    (spin?.windupSeconds ?? 0) / swordTuning.tempo
                );
            },
            clips: ["spin"],
        },
        readCharge: (character) => {
            const sword = readTrait(character, SwordTrait);
            if (sword?.isSpinReady) return SkillCharge.Ready;
            return sword?.isCharging ? SkillCharge.Charging : SkillCharge.None;
        },
    },
    {
        name: SkillName.Skyfall,
        label: "Skyfall",
        weapon: SkillWeapon.Sword,
        keyGlyph: "C",
        input: skyfall.inputs.fall,
        cooldown: skyfallCooldown,
        tuning: skyfallTuning,
        icon: "skills/skyfall.png",
        buildUp: {
            readSeconds: () => skyfallTuning.tellSeconds / swordTuning.tempo,
            clips: [skyfallClip],
        },
    },
    {
        name: SkillName.HopStrike,
        label: "Hop strike",
        weapon: SkillWeapon.Sword,
        keyGlyph: "V",
        input: hopStrike.inputs.strike,
        cooldown: hopStrikeCooldown,
        tuning: hopStrikeTuning,
        icon: "skills/hop-strike.png",
        buildUp: {
            readSeconds: readHopStrikeBuildUpSeconds,
            clips: [hopStrikeRow.clip],
        },
    },
    {
        name: SkillName.ComboBurst,
        label: "Combo burst",
        weapon: SkillWeapon.Sword,
        keyGlyph: "F",
        input: comboBurst.inputs.burst,
        cooldown: burstCooldown,
        tuning: burstTuning,
        icon: "skills/combo-burst.png",
        buildUp: {
            //  The shortest of its three levels'.
            readSeconds: () =>
                Math.min(
                    readBurstContactSeconds(1),
                    readBurstContactSeconds(2),
                    readBurstContactSeconds(3),
                ),
            clips: ["plunge", "spin"],
        },
        readLevel: (character) =>
            readComboLevel(readTrait(character, ComboTrait)?.stacks ?? 0),
    },
];
