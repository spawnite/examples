// @vitest-environment node
import { Group, LatheGeometry, Mesh } from "three";
import { expect, it, vi } from "vitest";
import { courtColors } from "../../../src/views/court/courtMaterials";
import {
    createPlumeMaterial,
    createStockPlumes,
    flameFlow,
    isBeadLaying,
    readPlumeFacing,
    liftPlumeGeometry,
    plumeGeometry,
    setPlumes,
} from "../../../src/views/carEffects/Plumes";
import { readNodeSlots } from "../programKeys";

it.each([courtColors.orange, courtColors.blue] as const)(
    "copies %s's warmed stock jets without building another cone",
    (color) => {
        const warm = createStockPlumes(color);
        expect(warm.boost.attributes).toEqual(
            plumeGeometry(0.105, color).attributes,
        );
        expect(warm.lift.attributes).toEqual(
            liftPlumeGeometry(0.14, color).attributes,
        );
        const build = vi.spyOn(LatheGeometry.prototype, "toNonIndexed");
        try {
            plumeGeometry(0.105, color);
            expect(build).toHaveBeenCalled();
            build.mockClear();
            const car = createStockPlumes(color);
            expect(build).not.toHaveBeenCalled();
            for (const jet of ["boost", "lift"] as const) {
                expect(car[jet]).not.toBe(warm[jet]);
                expect(car[jet].attributes).toEqual(warm[jet].attributes);
                expect(car[jet].getAttribute("position").array).not.toBe(
                    warm[jet].getAttribute("position").array,
                );
            }
        } finally {
            build.mockRestore();
        }
    },
);

function makePlumes() {
    return {
        boost: new Mesh(plumeGeometry(0.11)),
        lift: new Mesh(plumeGeometry(0.12)),
        liftMount: new Group(),
        thrust: { boost: 0, lift: 0 },
    };
}

/** Each of the boost's cones' length as a share of the plume's, from
 *  Plumes.tsx. */
const coneLengths = [0.95, 1, 0.5];

it("draws the boost as a narrow jet from its base at the exit to a black tip a unit along +y", () => {
    const geometry = plumeGeometry(0.1);
    geometry.computeBoundingBox();
    const box = geometry.boundingBox!;
    expect(box.min.y).toBeCloseTo(0);
    expect(box.max.y).toBeCloseTo(1);
    //  The outer glow, a radius at its widest, drawn with 14 sides: no
    //  wider than the nozzle's flame, so it reads as a jet and not a ball.
    expect(box.max.x).toBeGreaterThan(0.09);
    expect(box.max.x).toBeLessThanOrEqual(0.1 + 1e-6);
    const position = geometry.getAttribute("position");
    const colour = geometry.getAttribute("color");
    for (let index = 0; index < position.count; index++) {
        if (position.getY(index) > 0.999)
            expect(colour.getX(index)).toBeCloseTo(0);
    }
    const atBase = [...Array(position.count).keys()].filter(
        (index) => position.getY(index) < 1e-6,
    );
    //  The core burns past white at the exit, which the bloom takes.
    const hottest = atBase.reduce((most, index) =>
        colour.getY(index) > colour.getY(most) ? index : most,
    );
    expect(colour.getY(hottest)).toBeGreaterThan(1.2);
    expect(colour.getZ(hottest) / colour.getX(hottest)).toBeGreaterThan(0.6);
});

it("keeps every plume colour finite and from 0 up, with each cone black at its tip", () => {
    for (const radius of [0.11, 0.12]) {
        const geometry = plumeGeometry(radius, "#ff7a1c");
        const position = geometry.getAttribute("position");
        const colour = geometry.getAttribute("color");
        const tips = coneLengths.map(() => 0);
        for (let index = 0; index < position.count; index++) {
            for (const channel of [0, 1, 2]) {
                const value = colour.getComponent(index, channel);
                expect(Number.isFinite(value)).toBe(true);
                expect(value).toBeGreaterThanOrEqual(0);
            }
            coneLengths.forEach((length, cone) => {
                if (
                    Math.abs(position.getY(index) - length) < 1e-4 &&
                    Math.hypot(position.getX(index), position.getZ(index)) <
                        1e-4
                ) {
                    tips[cone]++;
                    expect(colour.getX(index)).toBeCloseTo(0);
                }
            });
        }
        for (const count of tips) expect(count).toBeGreaterThan(0);
    }
});

it("draws the outer glow in the side's own hue", () => {
    const geometry = plumeGeometry(0.11, "#ff7a1c");
    const position = geometry.getAttribute("position");
    const colour = geometry.getAttribute("color");
    let glowBase = 0;
    for (let index = 0; index < position.count; index++) {
        const across = Math.hypot(position.getX(index), position.getZ(index));
        if (position.getY(index) > 1e-6 || across < 0.11 * 0.5) continue;
        glowBase++;
        expect(colour.getX(index)).toBeGreaterThan(colour.getZ(index) * 20);
    }
    expect(glowBase).toBeGreaterThan(0);
});

it("hides both plumes when neither exit pushes", () => {
    const plumes = makePlumes();
    setPlumes(plumes, { boost: 0, lift: 0 });
    expect(plumes.boost.visible).toBe(false);
    expect(plumes.lift.visible).toBe(false);
    expect(plumes.thrust).toEqual({ boost: 0, lift: 0 });
});

it("stretches each plume with its own thrust, up to its full length", () => {
    const plumes = makePlumes();
    setPlumes(plumes, { boost: 1, lift: 0.5 });
    expect(plumes.boost.visible).toBe(true);
    //  The boost's solid jet is short, about 0.4 of the car's length, as
    //  Rocket League's is: its chain of puffs carries the rest.
    expect(plumes.boost.scale.y).toBeCloseTo(0.55);
    expect(plumes.lift.visible).toBe(true);
    expect(plumes.lift.scale.y).toBeCloseTo(1 * (0.3 + 0.7 * 0.5));
    expect(plumes.thrust).toEqual({ boost: 1, lift: 0.5 });
    setPlumes(plumes, { boost: 3, lift: 0 });
    expect(plumes.boost.scale.y).toBeCloseTo(0.55);
    expect(plumes.lift.visible).toBe(false);
    expect(plumes.thrust).toEqual({ boost: 1, lift: 0 });
});

it("flickers a lit plume by a few percent as the seconds run", () => {
    const plumes = makePlumes();
    const lengths = [0, 0.01, 0.02, 0.03].map((seconds) => {
        setPlumes(plumes, { boost: 1, lift: 1, seconds });
        return plumes.boost.scale.y;
    });
    expect(new Set(lengths).size).toBeGreaterThan(1);
    for (const length of lengths)
        expect(Math.abs(length / 0.55 - 1)).toBeLessThan(0.15);
});

/** The widest the shells reach at each of `rings` bands down a plume a
 *  unit long, one band a ring of its longest shell. */
function readWidths(geometry: ReturnType<typeof plumeGeometry>, rings: number) {
    const position = geometry.getAttribute("position");
    const widths = Array<number>(rings).fill(0);
    for (let index = 0; index < position.count; index++) {
        const band = Math.min(
            Math.floor(position.getY(index) * rings),
            rings - 1,
        );
        widths[band] = Math.max(
            widths[band] ?? 0,
            Math.hypot(position.getX(index), position.getZ(index)),
        );
    }
    return widths;
}

/** How many times `widths` turns from narrowing to swelling, by a tenth
 *  or more, past where one shell's rings fall between another's. */
function countNecks(widths: readonly number[]) {
    let necks = 0;
    for (let index = 1; index < widths.length - 1; index++) {
        const [before, here, after] = [
            widths[index - 1] ?? 0,
            widths[index] ?? 0,
            widths[index + 1] ?? 0,
        ];
        if (here < 0.9 * before && here < 0.9 * after) necks++;
    }
    return necks;
}

it("draws the lift's solid jet short and unpinched, its licks carrying its length", () => {
    //  The boost's shells hold 10 rings, and the lift's 30.
    expect(countNecks(readWidths(plumeGeometry(0.1), 10))).toBe(0);
    expect(countNecks(readWidths(liftPlumeGeometry(0.1), 30))).toBe(0);
    //  No spike: the shells end within 0.6 of the jet's length.
    const position = liftPlumeGeometry(0.1).getAttribute("position");
    let longest = 0;
    for (let index = 0; index < position.count; index++)
        longest = Math.max(longest, position.getY(index));
    expect(longest).toBeLessThanOrEqual(0.6);
});

it("draws the lift's jet paler than the boost's at the exit", () => {
    const whiteness = (geometry: ReturnType<typeof plumeGeometry>) => {
        const position = geometry.getAttribute("position");
        const colour = geometry.getAttribute("color");
        let least = Infinity;
        for (let index = 0; index < position.count; index++) {
            if (position.getY(index) > 1e-6) continue;
            const [red, green, blue] = [
                colour.getX(index),
                colour.getY(index),
                colour.getZ(index),
            ];
            const most = Math.max(red, green, blue);
            if (most > 0)
                least = Math.min(least, Math.min(red, green, blue) / most);
        }
        return least;
    };
    expect(whiteness(liftPlumeGeometry(0.1, "#f2700f"))).toBeGreaterThan(
        whiteness(plumeGeometry(0.1, "#f2700f")) + 0.15,
    );
});

it("burns a warm side's core yellow-white, as fire does, not pink", () => {
    const geometry = plumeGeometry(0.1, "#ff7a1c");
    const position = geometry.getAttribute("position");
    const colour = geometry.getAttribute("color");
    let hottest = 0;
    for (let index = 0; index < position.count; index++)
        if (
            position.getY(index) < 1e-6 &&
            colour.getY(index) > colour.getY(hottest)
        )
            hottest = index;
    const [red, green, blue] = [
        colour.getX(hottest),
        colour.getY(hottest),
        colour.getZ(hottest),
    ];
    expect(green / red).toBeGreaterThan(0.75);
    expect(blue / red).toBeLessThan(0.65);
});

it("adds little light round the boost's core, so the jet keeps its orange over the sand", () => {
    //  Added light over an orange or pale sand turns peach: past the core's
    //  own width at the exit, each shell adds at most 0.6 on any channel,
    //  and the flame's licks, which cover, carry the jet's orange.
    const radius = 0.1;
    const geometry = plumeGeometry(radius, "#ff7a1c");
    const position = geometry.getAttribute("position");
    const colour = geometry.getAttribute("color");
    const coreExit = radius * 0.35 * 0.6;
    let outside = 0;
    for (let index = 0; index < position.count; index++) {
        const across = Math.hypot(position.getX(index), position.getZ(index));
        if (position.getY(index) > 1e-6 || across <= coreExit * 1.01) continue;
        outside++;
        for (const channel of [colour.getX, colour.getY, colour.getZ])
            expect(channel.call(colour, index)).toBeLessThanOrEqual(0.6);
    }
    expect(outside).toBeGreaterThan(0);
});

it("burns the lift's jet bright at its exit, a thruster and not a fog", () => {
    const geometry = liftPlumeGeometry(0.1, "#ff7a1c");
    const position = geometry.getAttribute("position");
    const colour = geometry.getAttribute("color");
    let brightest = 0;
    for (let index = 0; index < position.count; index++)
        if (position.getY(index) < 1e-6)
            brightest = Math.max(brightest, colour.getZ(index));
    expect(brightest).toBeGreaterThanOrEqual(1.8);
});

it("draws the lift's jet cool, blue-white beside the boost's fire", () => {
    /** The exit's colour summed over its shells. */
    const readExit = (geometry: ReturnType<typeof plumeGeometry>) => {
        const position = geometry.getAttribute("position");
        const colour = geometry.getAttribute("color");
        const sum = [0, 0, 0];
        for (let index = 0; index < position.count; index++) {
            if (position.getY(index) > 1e-6) continue;
            sum[0] += colour.getX(index);
            sum[1] += colour.getY(index);
            sum[2] += colour.getZ(index);
        }
        return sum as [number, number, number];
    };
    for (const side of ["#ff7a1c", "#2e8bff"]) {
        const [red, , blue] = readExit(liftPlumeGeometry(0.1, side));
        expect(blue).toBeGreaterThan(red);
    }
});

it("lays the boost's beads while the boost grows or holds, none as it dies, and none across a set-down", () => {
    //  Lit and growing, and held full, the nozzle moving at driving speed.
    expect(isBeadLaying(0.4, 0, 0.4)).toBe(true);
    expect(isBeadLaying(0.7, 0.4, 0.4)).toBe(true);
    expect(isBeadLaying(1, 1, 0.4)).toBe(true);
    //  Released: the plume shrinks over its last moment, and lays none.
    expect(isBeadLaying(0.8, 1, 0.4)).toBe(false);
    expect(isBeadLaying(0.1, 0.3, 0.4)).toBe(false);
    //  Out.
    expect(isBeadLaying(0, 0, 0)).toBe(false);
    //  Set down 3 m or more away within a frame, as a reset or a serve
    //  puts the car: that stretch is no path the car drove.
    expect(isBeadLaying(1, 1, 3)).toBe(false);
    expect(isBeadLaying(1, 1, 20)).toBe(false);
});

it("fades each shell to nothing at its outline, with no ribbon edge, and keeps its light overall", () => {
    //  Square to the eye, a shell is brightest; at its outline, where the
    //  eye grazes it, it draws nothing.
    expect(readPlumeFacing(0)).toBe(0);
    expect(readPlumeFacing(0.2)).toBeLessThan(0.15);
    expect(readPlumeFacing(1)).toBeGreaterThan(1);
    //  Over the disc a shell covers on the screen, its mean light is what
    //  it drew before it faded at its outline.
    const steps = 2000;
    let sum = 0;
    for (let step = 0; step < steps; step++) {
        const reach = (step + 0.5) / steps;
        sum += readPlumeFacing(Math.sqrt(1 - reach * reach)) * 2 * reach;
    }
    expect(sum / steps).toBeCloseTo(1, 2);
});

it("keys every car's plume of one kind as one program", () => {
    expect(readNodeSlots(createPlumeMaterial())).toEqual(
        readNodeSlots(createPlumeMaterial()),
    );
    expect(readNodeSlots(createPlumeMaterial(flameFlow))).toEqual(
        readNodeSlots(createPlumeMaterial(flameFlow)),
    );
    expect(readNodeSlots(createPlumeMaterial(flameFlow))).not.toEqual(
        readNodeSlots(createPlumeMaterial()),
    );
});
