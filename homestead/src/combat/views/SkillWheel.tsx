import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import {
    Hud,
    readLocalCharacter,
    readTickIndex,
    readTrait,
    readWorldTick,
    registerClickClaim,
    setInput,
    useWorld,
} from "@spawnite/engine";
import {
    findCooldown,
    readCooldownRemainingSeconds,
} from "@spawnite/engine/cooldowns";
import { WheelPointer, type WheelPad } from "../radialMenu";
import {
    findWheelRow,
    isWheelRowRefused,
    listWheelRows,
    readWheelPad,
    WheelCaster,
} from "../skillWheel";
import { swordplay } from "../swordplay";
import { WeaponName, WeaponTrait } from "../weapons";
import { RadialMenu, type RadialMenuSlotState } from "./RadialMenu";

//  A left-button drag opens the wheel to cut the HUD's clutter. Mass
//  Effect's power wheel and GTA V's weapon wheel open on a held button
//  instead, and both slow time where this one does not (the skill wheel
//  research).

const padAtRest: WheelPad = { isHeld: false, stick: { x: 0, y: 0 } };

/** The held weapon's skills on a wheel that a left-button or finger drag
 *  on the play area opens, or a held D-pad left with the right stick. The left button's press is the attack, held
 *  from the press as its key held it, until the wheel opens. */
export function SkillWheel() {
    const world = useWorld();
    const canvas = useThree((state) => state.gl.domElement);
    const [held, setHeld] = useState(WeaponName.Sword);
    const casterRef = useRef<WheelCaster>(null);
    casterRef.current ??= new WheelCaster((handle, isDown) =>
        setInput(handle, isDown),
    );
    useFrame(() => {
        const character = readLocalCharacter(world);
        if (!character) return;
        const weapon = readTrait(character, WeaponTrait)?.held;
        if (weapon && weapon !== held) setHeld(weapon);
        casterRef.current?.update(
            character,
            readTickIndex(readWorldTick(world)),
        );
    });
    //  A left click was the attack's, which kept it from walking to what
    //  it landed on; the wheel holds the button now, so it keeps the claim.
    useEffect(
        () =>
            registerClickClaim(
                world,
                (_ray, { pointerType }) => pointerType === "mouse",
            ),
        [world],
    );
    const rows = useMemo(() => listWheelRows(held), [held]);
    const slots = useMemo(
        () =>
            rows.map((row) => ({
                id: row.name,
                label: row.label,
                icon: `${import.meta.env.BASE_URL}${row.icon}`,
            })),
        [rows],
    );
    const readSlot = useCallback(
        (id: string): RadialMenuSlotState => {
            const character = readLocalCharacter(world);
            const row = rows.find((each) => each.name === id);
            if (!character || !row)
                return { cooldownShare: 0, isRefused: true };
            const cooldown = findCooldown(character, row.cooldown);
            const remaining = cooldown
                ? readCooldownRemainingSeconds(character, row.cooldown)
                : 0;
            return {
                cooldownShare:
                    cooldown && cooldown.seconds > 0
                        ? remaining / cooldown.seconds
                        : 0,
                isRefused: isWheelRowRefused(row, character),
            };
        },
        [rows, world],
    );
    const readPad = useCallback(() => {
        const character = readLocalCharacter(world);
        return character ? readWheelPad(character) : padAtRest;
    }, [world]);
    return (
        <Hud>
            <RadialMenu
                target={canvas}
                slots={slots}
                readSlot={readSlot}
                readPad={readPad}
                onPress={(pointer) => {
                    //  A finger's press on the play area attacks nothing:
                    //  the touch controls hold the attack.
                    if (pointer === WheelPointer.Mouse)
                        setInput(swordplay.inputs.attack, true);
                }}
                onRelease={(pointer, isCanceled) => {
                    if (pointer === WheelPointer.Mouse)
                        setInput(swordplay.inputs.attack, false, {
                            canceled: isCanceled,
                        });
                }}
                onOpen={(pointer) => {
                    //  No further attack comes from a press that opened it.
                    if (pointer === WheelPointer.Mouse)
                        setInput(swordplay.inputs.attack, false, {
                            canceled: true,
                        });
                }}
                onPick={(id) => {
                    const character = readLocalCharacter(world);
                    const now =
                        character && readTrait(character, WeaponTrait)?.held;
                    const row = now && findWheelRow(id, now);
                    if (row) casterRef.current?.cast(row);
                }}
            />
        </Hud>
    );
}
