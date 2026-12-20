import {
    buttonInput,
    definePlugin,
    GamepadButton,
    readInput,
    type Entity,
    type InputHandle,
} from "@spawnite/engine/core";
import { isCoolingDown } from "@spawnite/engine/cooldowns";
import type { WheelPad } from "./radialMenu";
import { SkillCharge, skillRows, type SkillRow } from "./skills";
import { staff } from "./staff";
import { isSkillShown, type WeaponName } from "./weapons";

/** The skills the wheel holds with `held` in hand: the bar's, in its
 *  order, but one a drag is too slow for, such as the dash. */
export const listWheelRows = (held: WeaponName) =>
    skillRows.filter(
        (row) => isSkillShown(row.name, held) && !row.isKeptOnTouch,
    );

/** The row `id` names, if `held` carries it: a pick made before a weapon
 *  swap names a skill the new weapon may not have, or one whose input the
 *  new weapon reads as its own skill. */
export const findWheelRow = (id: string, held: WeaponName) =>
    listWheelRows(held).find((row) => row.name === id);

/** Whether `row` cannot be used now: cooling, or with nothing to spend. */
export const isWheelRowRefused = (row: SkillRow, character: Entity) =>
    isCoolingDown(character, row.cooldown) || row.readLevel?.(character) === 0;

/** Holds `handle` down or lets it go: the page's `setInput`, or a test's
 *  `holdInput`. */
export type HoldInput = (handle: InputHandle<boolean>, isDown: boolean) => void;

/** An input the caster holds: the tick it was pressed on, and the charge
 *  its skill reads, if it is held to charge. */
interface Held {
    handle: InputHandle<boolean>;
    pressedTick: number | undefined;
    readCharge: SkillRow["readCharge"];
    hasCharged: boolean;
}

//  A charge the wheel holds is let go after this many ticks whatever its
//  skill reads, so a charge that never starts holds nothing for good.
const chargeTickCap = 240;

/** Presses a skill's input for the wheel, as its key would be: held for
 *  the step that reads it, or, for a skill held to charge such as the
 *  spin, until the charge is ready, then let go so it fires. */
export class WheelCaster {
    private readonly held: Held[] = [];

    constructor(private readonly hold: HoldInput) {}

    /** Casts `row`'s skill. */
    cast(row: SkillRow) {
        this.press(row.input, row.readCharge);
    }

    private press(
        handle: InputHandle<boolean>,
        readCharge: SkillRow["readCharge"],
    ) {
        this.release(handle);
        this.hold(handle, true);
        this.held.push({
            handle,
            pressedTick: undefined,
            readCharge,
            hasCharged: false,
        });
    }

    /** Lets go of each input once a step has read it: after the first
     *  step, or once a held charge is ready or has dropped. Call it each
     *  frame with the world's tick. */
    update(character: Entity, tick: number) {
        for (const held of [...this.held]) {
            if (held.pressedTick === undefined) {
                held.pressedTick = tick;
                continue;
            }
            if (tick <= held.pressedTick) continue;
            const charge = held.readCharge?.(character) ?? SkillCharge.Ready;
            if (charge === SkillCharge.Charging) held.hasCharged = true;
            const isDropped =
                charge === SkillCharge.None &&
                (held.hasCharged || tick > held.pressedTick + 1);
            if (
                charge === SkillCharge.Ready ||
                isDropped ||
                tick > held.pressedTick + chargeTickCap
            )
                this.release(held.handle);
        }
    }

    /** Lets go of every input it holds, a charge falling unspent. */
    cancel() {
        for (const { handle } of [...this.held]) this.release(handle);
    }

    private release(handle: InputHandle<boolean>) {
        const index = this.held.findIndex((each) => each.handle === handle);
        if (index < 0) return;
        this.held.splice(index, 1);
        this.hold(handle, false);
    }
}

//  ponytail: the farm's hook in the combat code, kept to this switch
//  and its read in SkillBar.tsx: the farm turns it on as it lists and
//  binds the wheel, since the bar's prompt for an input no listed plugin
//  declares throws. Drop it once the farm lists the wheel for good.
/** Whether the game lists `skillWheel` with its button bound, so the
 *  skill bar shows the pad's wheel slot. */
export const padWheel = { isListed: false };

/** The pad's way into the wheel: a held D-pad left opens it, and the
 *  right stick, the staff's aim, picks. */
export const skillWheel = definePlugin(() => ({
    name: "skill-wheel",
    requires: [staff],
    inputs: {
        open: buttonInput({
            gamepad: [GamepadButton.DpadLeft],
            description:
                "Held, opens the skill wheel; the right stick picks a skill and the release casts it.",
        }),
    },
}));

/** Whether `character`'s pad holds the wheel open, and where its stick
 *  points. */
export function readWheelPad(character: Entity): WheelPad {
    const { x, y } = readInput(character, staff.inputs.aim);
    return {
        isHeld: readInput(character, skillWheel.inputs.open),
        stick: { x, y },
    };
}
