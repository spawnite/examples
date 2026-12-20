import { useReducer, useState } from "react";
import {
    button,
    Entity,
    useDevtoolsPanel,
    useQueryFirst,
    useTrait,
    type DevtoolsPanelSchema,
} from "@spawnite/engine";
import { ControlledTrait } from "@spawnite/engine/core";
import { hitEffects, hitFeel, markEffects, runFeel } from "../hitFeel";
import { adventurerMovement } from "../adventurer";
import {
    gateRootHurt,
    GateRootVariant,
    gateRootVariants,
    gateRootWalk,
} from "../gateRoot";
import { worldDamageTuning } from "../worldDamage";
import { comboTuning } from "../combo";
import { restTuning } from "../weapons";
import { skillRows } from "../skills";
import { wheelTuning } from "../radialMenu";
import { staffCasts, staffSwitches, staffTuning } from "../staff";
import { damageNumberTuning } from "../damageNumbers";
import {
    comboRows,
    comboTiming,
    readComboState,
    swings,
    SwordTrait,
    swordTuning,
} from "../swordplay";

/** What `TuningControls` takes: the entity's name, the object whose
 *  numeric fields it tunes and its switches, each written in place, and
 *  what reads out beside them. */
interface TuningControlsProps {
    name: string;
    numbers: object;
    switches: Record<string, boolean>;
    readouts?: () => Record<string, string>;
}

/** One tuning object's numbers and switches as devtools rows, read live by
 *  the next hit, and a reset.
 *  ponytail: rows are declared on an entity, so the panel gets an empty
 *  one by `name` to select, as Pawhold's Look does. */
function TuningControls({
    name,
    numbers,
    switches,
    readouts,
}: TuningControlsProps) {
    const [, redraw] = useReducer((count: number) => count + 1, 0);
    const [tuned] = useState(() =>
        Object.fromEntries(
            Object.entries(numbers).filter(
                (entry): entry is [string, number] =>
                    typeof entry[1] === "number",
            ),
        ),
    );
    const [shown] = useState(() => ({ ...switches }));
    const rows: Record<string, DevtoolsPanelSchema[string]> = {};
    for (const key of Object.keys(switches))
        rows[key] = {
            value: switches[key],
            onChange: (isOn: boolean) => {
                switches[key] = isOn;
                redraw();
            },
        };
    for (const key of Object.keys(tuned))
        rows[key] = {
            value: Reflect.get(numbers, key),
            onChange: (value: number) => {
                Reflect.set(numbers, key, value);
                redraw();
            },
            min: 0,
            //  A number tuned from 0, such as a move's step, gets a metre.
            max: tuned[key] * 4 || 1,
            step: tuned[key] / 20 || 0.05,
        };
    Object.assign(rows, readouts?.());
    rows.reset = button(() => {
        Object.assign(numbers, tuned);
        Object.assign(switches, shown);
        redraw();
    });
    useDevtoolsPanel(rows);
    return <Entity name={name} />;
}

/** The ground the run's feet slide over a second at the full run, at
 *  the tuned cadence: what a slower or a faster leg rate costs. */
const readRunSlide = () => ({
    slide: `${(Math.abs(1 - runFeel.cadence) * adventurerMovement.speed).toFixed(2)} m/s`,
});

/** The combo's timing, the state the player's sword stands in, live,
 *  and each row of its table, from, press and window to the move. */
function ComboControls() {
    const character = useQueryFirst(ControlledTrait);
    const sword = useTrait(character, SwordTrait);
    const readouts = () => ({
        state: sword?.swing
            ? readComboState(sword.swing)
            : `idle after ${readComboState(sword?.lastSwing ?? 0)}`,
        ...Object.fromEntries(
            comboRows.map(({ from, input, windowSeconds, to }) => [
                `${from} + ${input}`,
                Number.isFinite(windowSeconds)
                    ? `${to} within ${windowSeconds} s`
                    : to,
            ]),
        ),
    });
    return (
        <TuningControls
            name="Sword combo"
            numbers={comboTiming}
            switches={{}}
            readouts={readouts}
        />
    );
}

/** The hit feel's, each skill's, the run's, the Gate Root's walk's,
 *  hurt's and each kind's, the marks', each sword move's, the staff's and
 *  each cast's, the combo's and the damage numbers' numbers and switches,
 *  each on its own devtools entity. */
export function HitFeelControls() {
    return (
        <>
            <TuningControls
                name="Hit feel"
                numbers={hitFeel}
                switches={hitEffects}
            />
            <TuningControls
                name="Run"
                numbers={runFeel}
                switches={{}}
                readouts={readRunSlide}
            />
            <TuningControls
                name="Gate Root"
                numbers={gateRootWalk}
                switches={{}}
            />
            <TuningControls
                name="Gate Root hurt"
                numbers={gateRootHurt}
                switches={{}}
            />
            {/* A kind's health and size are read as it is placed, and the
                rest by its next step. */}
            {Object.values(GateRootVariant).map((variant) => (
                <TuningControls
                    key={variant}
                    name={`Gate Root ${variant}`}
                    numbers={gateRootVariants[variant]}
                    switches={{}}
                />
            ))}
            <TuningControls
                name="Sword tempo"
                numbers={swordTuning}
                switches={{}}
            />
            <TuningControls name="Combo" numbers={comboTuning} switches={{}} />
            <TuningControls name="Sheathe" numbers={restTuning} switches={{}} />
            <TuningControls
                name="Skill wheel"
                numbers={wheelTuning}
                switches={{}}
            />
            <TuningControls
                name="Damage numbers"
                numbers={damageNumberTuning}
                switches={{}}
            />
            <TuningControls
                name="Marks"
                numbers={worldDamageTuning}
                switches={markEffects}
            />
            <ComboControls />
            {skillRows.map((row) => (
                <TuningControls
                    key={row.name}
                    name={row.label}
                    numbers={row.tuning}
                    switches={row.effects ?? {}}
                />
            ))}
            {swings.map((swing) => (
                <TuningControls
                    key={swing.name}
                    name={`Sword ${swing.name}`}
                    numbers={swing}
                    switches={{}}
                />
            ))}
            <TuningControls
                name="Staff"
                numbers={staffTuning}
                switches={staffSwitches}
            />
            {staffCasts.map((cast) => (
                <TuningControls
                    key={cast.name}
                    name={`Staff ${cast.name}`}
                    numbers={cast}
                    switches={{}}
                />
            ))}
        </>
    );
}
