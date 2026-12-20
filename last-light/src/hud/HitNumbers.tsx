import { useRef } from "react";
import { Vector3 } from "three";
import {
    isMotionReduced,
    SettingKind,
    SettingRow,
    SettingsTab,
    useDeviceSetting,
    useFloatingText,
    useSettings,
    useShotOutcome,
} from "@spawnite/engine";
import {
    readHitNumber,
    readHitNumberLook,
    ShownHitNumbers,
} from "./hitNumberRules";

/** Metres over the wound it starts, so the burst at the wound stays clear,
 *  and how far to either side at random, so two shots never print over
 *  each other. */
const lift = 0.25;
const spread = 0.15;

//  Written in place for each number: the pool copies it.
const at = new Vector3();

/** Floats the damage of each of the player's own shots at the wound, from
 *  the room's word on it, and adds the row that turns the numbers off.
 *  Mount it once in a scene with a `<FloatingText />`. */
export function HitNumbers() {
    const floating = useFloatingText();
    const [isShown, setShown] = useDeviceSetting("damageNumbers", true);
    const shown = useRef(new ShownHitNumbers());
    useShotOutcome((outcome) => {
        if (!isShown) return;
        const number = readHitNumber(outcome);
        if (number === null) return;
        const look = readHitNumberLook(
            number,
            isMotionReduced(useSettings.getState()),
        );
        at.set(
            number.at.x + (Math.random() - 0.5) * 2 * spread,
            number.at.y + lift,
            number.at.z + (Math.random() - 0.5) * 2 * spread,
        );
        shown.current.place(number.target, () =>
            floating.show({ at, text: String(number.amount), ...look }),
        );
    });
    return (
        <SettingRow
            kind={SettingKind.Toggle}
            tab={SettingsTab.Interface}
            label="Damage numbers"
            description="Shows the damage each of your shots deals where it hits, in gold on a weak spot."
            value={isShown}
            defaultValue={true}
            onChange={setShown}
        />
    );
}
