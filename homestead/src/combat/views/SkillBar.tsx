import { Fragment, useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import {
    Button,
    Hud,
    Image,
    type ButtonInputHandle,
    InputPrompt,
    InputType,
    Panel,
    readLocalCharacter,
    readTickIndex,
    readTrait,
    readWorldTick,
    setInput,
    Slot,
    Tap,
    Text,
    usePreferredInput,
    useWorld,
    useWorldRead,
} from "@spawnite/engine";
import {
    findCooldown,
    readCooldownRemainingSeconds,
} from "@spawnite/engine/cooldowns";
import { skillRows } from "../skills";
import { padWheel, skillWheel, WheelCaster } from "../skillWheel";
import { isSkillShown, WeaponName, WeaponTrait } from "../weapons";
//  ponytail: the farm's hooks in the combat code, kept to this import,
//  the read of `hasSword`, the `skills` and dash switches with their
//  return and the dash alone while the skills are off, the dash's class
//  the farm's lesson finds it by, the bar's three skills on the farm's
//  keys and the weapon swap left out:
//  the farm binds the bench card's skills alone, on keys of its own, and
//  holds one weapon.
import { dashSwitch, skillsSwitch } from "../swordplay";
import { SkillName } from "../skillHits";
import { isFarmSkill, readFarmSkillGlyph } from "../../farm/combat";
import { isSwordCrafted } from "../../farm/benchWeapons";
//  ponytail: the farm's hook too: the farm's Attack after the dash.
import {
    AttackInBar,
    skillPlateClass,
    useIsRespawning,
} from "../../farm/SwordClick";

//  Hades, Children of Morta and MapleStory each draw a skill as an icon
//  that darkens while it cools, with a sweep back to ready and a flash as
//  it comes back (from memory). Here the icons sit in a row at the bottom
//  centre, with no names, each with its key on a corner: with no box under
//  a mouse, and on the farm's wooden plate on a touch screen, as Archero's
//  and Diablo Immortal's thumb buttons each stand on a plate, so a picture
//  reads over the busy grass.

/** A cooldown as the Tap sweeps it. */
interface ShownCooldown {
    seconds: number;
    remainingSeconds: number;
}

/** What one slot shows: the cooldown it started on, while it runs,
 *  whether its skill can be used, and how many times it came back. */
interface SlotShown {
    cooldown: ShownCooldown | undefined;
    isUsable: boolean;
    /** The level a press would spend, 0 where the row has none. */
    level: number;
    readies: number;
}

const unshown = (): SlotShown[] =>
    skillRows.map(() => ({
        cooldown: undefined,
        isUsable: true,
        level: 0,
        readies: 0,
    }));

/** The class on the dash's button, which the farm's dodge lesson rings. */
/** The dash's button's name while it is the farm's dodge. */
const dodgeLabel = "Dash";

export const dashSlotClass = "skill-slot-dash";

/** The class on the bar's row, under which the bag's tray stops. */
export const skillBarClass = "skill-bar";

/** The class on the multi slash's button, which the farm's slash lesson
 *  rings. */
export const slashSlotClass = "skill-slot-slash";

/** What `PadCap` takes: the input a pad presses for the skill. */
interface PadCapProps {
    input: ButtonInputHandle;
}

/** A skill's pad control on its cap, or no cap where no pad button casts
 *  it: `InputPrompt` would draw the keyboard key there, which names a
 *  control the pad has not got. A declaration may leave `gamepad` out or
 *  empty, so both mean none. */
function PadCap({ input }: PadCapProps) {
    //  ponytail: reads the declaration's pad buttons, not the live key
    //  table, since `InputPrompt` cannot draw nothing for a device with no
    //  binding. An option to hide unbound prompts would replace this check.
    if (!input.gamepad?.length) return null;
    return <InputPrompt input={input} className="skill-key" />;
}

/** What `SkillBar` takes: whether the view that opens the skill wheel is
 *  mounted, so the pad's wheel slot stands beside the skills. */
interface SkillBarProps {
    isWheelShown?: boolean;
}

/** Bit `index` of a mask, one a row of `skillRows`. */
const rowBit = (index: number) => 1 << index;

/** The skill bar: one icon a skill along the bottom, dim and sweeping its
 *  rim while it cools, dim while it cannot be used, and flashing as it
 *  comes back. A press on an icon uses its skill, as its key does. React
 *  draws it again only as a slot starts or ends a cooldown or turns usable:
 *  each frame reads the cooldowns and writes nothing otherwise, and the
 *  Tap sweeps its rim on its own. */
export function SkillBar({ isWheelShown = false }: SkillBarProps) {
    const world = useWorld();
    const [shown, setShown] = useState(unshown);
    const [held, setHeld] = useState(WeaponName.Sword);
    const hasSword = useWorldRead(() => isSwordCrafted(world));
    const isDashOn = useWorldRead(() => dashSwitch.isOn(world));
    //  The rows `skillsSwitch` holds on, one bit each, so the read compares
    //  a number and allocates nothing.
    const onRows = useWorldRead(() => {
        let mask = 0;
        for (let index = 0; index < skillRows.length; index += 1)
            if (skillsSwitch.isOn(world, skillRows[index].name))
                mask |= rowBit(index);
        return mask;
    });
    //  Each Tap stays mounted and hidden while the farmer is down, so the
    //  engine's own touch button for its input stays away too.
    const isRespawning = useIsRespawning();
    const seenRef = useRef(unshown());
    const isPad = usePreferredInput() === InputType.Gamepad;
    const casterRef = useRef<WheelCaster>(null);
    casterRef.current ??= new WheelCaster((handle, isDown) =>
        setInput(handle, isDown),
    );
    useFrame(() => {
        const character = readLocalCharacter(world);
        if (!character) return;
        casterRef.current?.update(
            character,
            readTickIndex(readWorldTick(world)),
        );
        const weapon = readTrait(character, WeaponTrait)?.held;
        if (weapon && weapon !== held) setHeld(weapon);
        let isChanged = false;
        const seen = seenRef.current;
        for (let index = 0; index < skillRows.length; index += 1) {
            const row = skillRows[index];
            const slot = seen[index];
            const cooldown = findCooldown(character, row.cooldown);
            const remaining = cooldown
                ? readCooldownRemainingSeconds(character, row.cooldown)
                : 0;
            const isCooling = remaining > 0;
            const level = row.readLevel?.(character) ?? -1;
            const isUsable = level !== 0;
            const wasCooling = slot.cooldown !== undefined;
            //  A new cooldown, or one started again before the last ended.
            const isStarted =
                isCooling &&
                (!slot.cooldown ||
                    remaining > slot.cooldown.remainingSeconds + 0.05);
            if (isStarted && cooldown)
                slot.cooldown = {
                    seconds: cooldown.seconds,
                    remainingSeconds: remaining,
                };
            else if (slot.cooldown) slot.cooldown.remainingSeconds = remaining;
            if (!isCooling) slot.cooldown = undefined;
            const isReady =
                isUsable && !isCooling && (wasCooling || !slot.isUsable);
            if (isReady) slot.readies += 1;
            if (
                isStarted ||
                isReady ||
                isUsable !== slot.isUsable ||
                Math.max(0, level) !== slot.level ||
                (wasCooling && !isCooling)
            )
                isChanged = true;
            slot.isUsable = isUsable;
            slot.level = Math.max(0, level);
        }
        //  A copy only on a change, so a frame with none allocates nothing.
        if (isChanged)
            setShown(
                seen.map((slot) => ({
                    ...slot,
                    cooldown: slot.cooldown && { ...slot.cooldown },
                })),
            );
    });
    if (!hasSword || !(onRows || isDashOn)) return null;
    //  The dash with its cut switched off is the farm's dodge, which cuts
    //  nothing.
    const dashIndex = skillRows.findIndex(
        (row) => row.name === SkillName.DashCut,
    );
    const isDodge = !(onRows & rowBit(dashIndex));
    return (
        <Hud>
            <Panel slot={Slot.Bottom} className={`${skillBarClass} flex-row`}>
                {skillRows.map((row, index) => {
                    const slot = shown[index];
                    if (
                        !isSkillShown(row.name, held) ||
                        !isFarmSkill(row.name) ||
                        !(
                            onRows & rowBit(index) ||
                            (row.name === SkillName.DashCut && isDashOn)
                        )
                    )
                        return null;
                    const isRefused = !slot.isUsable || !!slot.cooldown;
                    const tap = (
                        <Tap
                            key={row.name}
                            input={row.input}
                            inline
                            label={
                                isDodge && row.name === SkillName.DashCut
                                    ? dodgeLabel
                                    : row.label
                            }
                            cooldown={slot.cooldown}
                            disabled={isRefused}
                            hidden={isRespawning}
                            className={
                                row.name === SkillName.DashCut
                                    ? `skill-slot skill-slot-direct ${dashSlotClass}`
                                    : row.name === SkillName.TripleSlash
                                      ? `skill-slot ${slashSlotClass}`
                                      : row.isKeptOnTouch
                                        ? "skill-slot skill-slot-direct"
                                        : row.readCharge
                                          ? "skill-slot skill-slot-held"
                                          : "skill-slot"
                            }
                        >
                            <Text as="span" className={skillPlateClass}>
                                <Image
                                    key={slot.readies}
                                    src={`${import.meta.env.BASE_URL}${row.icon}`}
                                    label=""
                                    className={`skill-icon skill-level-${slot.level}${slot.readies > 0 ? " skill-ready" : ""}`}
                                />
                            </Text>
                            {isPad ? (
                                <PadCap input={row.padInput ?? row.input} />
                            ) : (
                                <Text as="span" className="skill-key">
                                    {readFarmSkillGlyph(row.name)}
                                </Text>
                            )}
                        </Tap>
                    );
                    if (!row.readCharge || isRespawning) return tap;
                    //  ponytail: a Tap's keyboard or switch press lets go at
                    //  once, which drops a charge, so on a touch screen a
                    //  button that only those reach charges it as the wheel
                    //  does. Charge support in the engine's Tap would replace this.
                    return (
                        <Fragment key={row.name}>
                            {tap}
                            <Button
                                className="skill-slot skill-slot-cast"
                                label={row.label}
                                disabled={isRefused}
                                onPress={() => casterRef.current?.cast(row)}
                            >
                                <Text as="span" className={skillPlateClass}>
                                    <Image
                                        src={`${import.meta.env.BASE_URL}${row.icon}`}
                                        label=""
                                        className={`skill-icon skill-level-${slot.level}`}
                                    />
                                </Text>
                            </Button>
                        </Fragment>
                    );
                })}
                {isPad &&
                    isWheelShown &&
                    padWheel.isListed &&
                    !isRespawning && (
                        //  The wheel's button, on a pad alone: a small wheel
                        //  with the button's glyph on its corner, as the keys'.
                        <Text as="span" className="skill-slot wheel-slot">
                            <Text as="span" className="wheel-glyph">
                                {null}
                            </Text>
                            <InputPrompt
                                input={skillWheel.inputs.open}
                                className="skill-key wheel-key"
                            />
                        </Text>
                    )}
                <AttackInBar hidden={isRespawning} />
            </Panel>
        </Hud>
    );
}
