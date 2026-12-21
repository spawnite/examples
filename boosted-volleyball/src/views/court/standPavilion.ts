import { placePavilion } from "../venue/FestivalRig";
import { measureEndStands, cheekFrame } from "./standLayout";
import {
    surfaceMottle,
    timberGrain,
    palette,
    createEndBuilder,
} from "./standBatch";

/** A continuous shaded deck and two flights up from the beach. */
export function addPavilion(
    stand: ReturnType<typeof measureEndStands>,
    { box, beam }: ReturnType<typeof createEndBuilder>,
) {
    const { front, total, quietTop: floor } = stand;
    const masts = placePavilion(stand);

    const edge = total / 2;
    // The extended camera can travel five metres past the boards.
    // Recess the concourse into the tiers so even the landings
    // leave the walk clear.
    const { lip, wall } = masts;
    const girder = floor - 0.52;
    const bayWidth = total / 9;
    const { post } = masts;
    const timber = "#c5814d";
    const cedar = "#edb371";
    const shade = "#5c4b49";
    // Close the middle seven bays. Leave the ends open to side
    // light beneath the stairs and carry the deck across both openings.
    const panelEnd = (masts.edge * 7) / 9;
    box(
        wall,
        wall + 0.3,
        -0.2,
        floor,
        -panelEnd,
        panelEnd,
        "#726166",
        0,
        {},
        { mottle: surfaceMottle, sandBounce: 0.22 },
    );
    box(wall - 0.12, wall, -0.1, 0.6, -panelEnd, panelEnd, "#785949");
    box(lip, wall + 0.3, floor - 0.24, floor, -edge, edge, timber, 0, {
        under: true,
    });
    box(lip - 0.06, lip + 0.34, girder, floor - 0.24, -edge, edge, shade, 0, {
        under: true,
    });
    box(lip - 0.08, lip, floor - 0.18, floor, -edge, edge, cedar);
    for (let bay = 0; bay <= 9; bay++) {
        const z = -edge + post / 2 + ((total - post) * bay) / 9;
        const x = masts.front;
        box(
            x - post / 2,
            x + post / 2,
            0.03,
            girder,
            z - post / 2,
            z + post / 2,
            timber,
            0,
            {},
            { footShade: 0.48 },
        );
        box(
            x - post * 0.61,
            x + post * 0.61,
            girder - 0.28,
            girder,
            z - post * 0.61,
            z + post * 0.61,
            "#775343",
        );
        box(
            x - post / 2,
            wall,
            girder - 0.13,
            floor - 0.24,
            z - post * 0.35,
            z + post * 0.35,
            shade,
            0,
            { under: true },
        );
        if (bay === 9) break;
        const next = z + (total - post) / 9;
        const span = Math.min(1.22, (next - z) * 0.35);
        for (const side of [-1, 1]) {
            const joint = side === 1 ? z : next;
            beam({
                from: [x, girder - span, joint],
                to: [x, girder, joint + side * span],
                width: post * 0.62,
                color: timber,
            });
        }
        if (bay === 0 || bay === 8) continue;
        // Long, low openings give the shaded arcade a human scale.
        const inset = bayWidth * (bay % 2 ? 0.12 : 0.18);
        // Open the shutters by the stairs, leaving the three central
        // bays dark behind the ball. The outer bays catch the evening light.
        const open = bay < 3 || bay > 5;
        box(
            wall - 0.04,
            wall,
            1.18,
            girder - 0.64,
            z + inset,
            next - inset,
            open ? "#d98746" : "#433136",
            0,
            {},
            {
                sandBounce: 0.12,
                mottle: open ? 0 : surfaceMottle,
                footShade: open ? 0.28 : 1,
            },
        );
        box(
            wall - 0.18,
            wall,
            1.08,
            1.18,
            z + inset * 0.75,
            next - inset * 0.75,
            timber,
        );
        for (let slat = 0; slat < 4; slat++) {
            const y = girder - 0.78 - slat * (open ? 0.14 : 0.33);
            box(
                wall - 0.09,
                wall - 0.04,
                y - 0.13,
                y,
                z + inset,
                next - inset,
                open ? "#634033" : "#b4845a",
                0,
                {},
                { footShade: 0.55, mottle: timberGrain },
            );
        }
    }
    // The rail turns around two landings. Keep each flight inside
    // the width of the stand, even on a court with deep corner cuts.
    const { flight, turn } = masts;
    const rail = floor + 1.05;
    const apron = front - 0.15;
    const banister = (x: number, [start, end]: [number, number]) => {
        const count = Math.ceil(Math.abs(end - start) / 1.8);
        for (let index = 0; index <= count; index++) {
            const z = start + ((end - start) * index) / count;
            box(x - 0.055, x + 0.055, floor, rail, z - 0.055, z + 0.055, shade);
        }
        for (const y of [rail - 0.49, rail]) {
            box(
                x - 0.08,
                x + 0.08,
                y,
                y + 0.085,
                start,
                end,
                y === rail ? cedar : timber,
            );
        }
    };
    banister(lip + 0.1, [-turn, turn]);
    box(lip - 0.04, lip + 0.24, floor, floor + 0.31, -turn, turn, "#815944");
    box(lip - 0.07, lip + 0.26, floor + 0.31, floor + 0.4, -turn, turn, cedar);
    box(
        lip - 0.055,
        lip - 0.04,
        floor + 0.13,
        floor + 0.2,
        -turn,
        turn,
        palette.riserLight,
        0.12,
        {},
        { mottle: 0 },
    );
    for (const side of [-1, 1]) {
        const inner = side * turn;
        const top = side * (edge - flight);
        const foot = side * edge;
        box(apron, lip, floor - 0.4, floor, inner, top, timber, 0, {
            under: true,
        });
        box(apron - 0.05, apron, floor - 0.15, floor, inner, top, cedar);
        banister(apron + 0.08, [inner, top]);
        banister(lip + 0.1, [top, foot]);
        // Turn the rail back from the corner mast to the stepped cheek.
        const end = side * (edge - 0.05);
        for (const y of [rail - 0.49, rail])
            box(
                masts.front,
                masts.seatsStart + cheekFrame,
                y,
                y + 0.085,
                end - 0.075,
                end + 0.075,
                y === rail ? cedar : timber,
            );
        for (const z of [inner, top]) {
            box(
                apron + 0.04,
                apron + 0.33,
                0.03,
                floor - 0.4,
                z - 0.145,
                z + 0.145,
                timber,
            );
            beam({
                from: [apron + 0.18, floor - 1.75, z],
                to: [lip + 0.08, girder, z],
                width: 0.21,
                color: timber,
            });
        }
        for (const y of [rail, rail - 0.49])
            box(
                apron,
                lip + 0.16,
                y,
                y + 0.085,
                inner - 0.07,
                inner + 0.07,
                cedar,
            );
        // Two stringers carry the treads and the sloping rails.
        const steps = Math.ceil(floor / 0.22);
        const drop = (floor - 0.03) / steps;
        const run = (foot - top) / steps;
        for (let step = 0; step < steps; step++) {
            const y = floor - (step + 1) * drop;
            const z = top + step * run;
            box(
                apron,
                lip,
                y - 0.11,
                y,
                z,
                z + run,
                step % 2 ? timber : cedar,
                0,
                { under: true },
            );
        }
        for (const x of [apron + 0.11, lip - 0.11]) {
            beam({
                from: [x, floor - 0.25, top],
                to: [x, -0.1, foot],
                width: 0.24,
                color: shade,
            });
            beam({
                from: [x, rail, top],
                to: [x, 1.08, foot],
                width: 0.135,
                color: cedar,
            });
            for (let index = 1; index <= 4; index++) {
                const z = top + ((foot - top) * index) / 4;
                const y = floor - ((floor - 0.03) * index) / 4;
                box(
                    x - 0.06,
                    x + 0.06,
                    y - 0.17,
                    y + 1.05,
                    z - 0.06,
                    z + 0.06,
                    timber,
                );
            }
        }
    }
    // Seat the four masts in collars over the arcade posts.
    for (const side of [-1, 1]) {
        const cap = masts.bar;
        const first = side * masts.inner;
        const last = side * masts.edge;
        const span = masts.braceSpan;
        const x = masts.front;
        beam({
            from: [x + 0.19, cap, first],
            to: [x + 0.19, cap, last],
            width: 0.22,
            color: timber,
        });
        for (const offset of [masts.edge, masts.inner]) {
            const z = side * offset;
            const direction = offset === masts.inner ? side : -side;
            beam({
                from: [x + 0.11, cap - span, z],
                to: [x + 0.19, cap, z + direction * span],
                width: 0.19,
                color: cedar,
            });
            box(
                lip - 0.02,
                lip + 0.4,
                floor,
                floor + 0.58,
                z - 0.21,
                z + 0.21,
                shade,
            );
            box(
                lip - 0.08,
                lip + 0.45,
                floor + 0.41,
                floor + 0.57,
                z - 0.25,
                z + 0.25,
                timber,
            );
            // Keep these braces in the rail, clear of the concourse.
            beam({
                from: [x, floor + 1.75, z],
                to: [x, rail, z + direction * Math.min(0.78, span)],
                width: 0.16,
                color: timber,
            });
        }
    }
}
