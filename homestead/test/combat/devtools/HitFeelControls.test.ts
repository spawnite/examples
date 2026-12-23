import { holdTestTempo } from "../tempo";
import { isValidElement } from "react";
import { describe, expect, it } from "vitest";
import { HitFeelControls } from "../../../src/combat/devtools/HitFeelControls";
import {
    staffCasts,
    staffSwitches,
    staffTuning,
} from "../../../src/combat/staff";
import { wheelTuning } from "../../../src/combat/radialMenu";
import {
    GateRootVariant,
    gateRootVariants,
} from "../../../src/combat/gateRoot";

holdTestTempo();

interface RowProps {
    name: string;
    numbers: object;
    switches: Record<string, boolean>;
}

/** Each devtools row HitFeelControls lays out, by its entity's name. */
const readRows = () => {
    const rows = new Map<string, RowProps>();
    const visit = (node: unknown): void => {
        if (Array.isArray(node)) return node.forEach(visit);
        if (!isValidElement<Partial<RowProps>>(node)) return;
        const { props } = node;
        if (props.name && props.numbers)
            rows.set(props.name, props as RowProps);
    };
    visit(HitFeelControls().props.children);
    return rows;
};

describe("the devtools' staff rows", () => {
    it("tune the staff's numbers and its pointer aim on a Staff row", () => {
        const staff = readRows().get("Staff");
        expect(staff?.numbers).toBe(staffTuning);
        expect(staff?.switches).toBe(staffSwitches);
        expect(staffSwitches).toHaveProperty("aimAtPointer");
    });

    it("tune each cast on a row of its own, as each sword swing has", () => {
        const rows = readRows();
        for (const cast of staffCasts)
            expect(rows.get(`Staff ${cast.name}`)?.numbers).toBe(cast);
    });
});

describe("the devtools' skill wheel row", () => {
    it("tunes the drag that opens the wheel", () => {
        expect(readRows().get("Skill wheel")?.numbers).toBe(wheelTuning);
    });
});

describe("the devtools' Gate Root kind rows", () => {
    it("tune each kind's numbers on a row of its own", () => {
        const rows = readRows();
        for (const variant of Object.values(GateRootVariant))
            expect(rows.get(`Gate Root ${variant}`)?.numbers).toBe(
                gateRootVariants[variant],
            );
    });
});
