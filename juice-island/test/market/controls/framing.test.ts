import { OrthographicCamera } from "three";
import { it, expect } from "vitest";
import {
    createFraming,
    readFrameHeight,
    readGroundStep,
} from "../../../src/market/controls/framing";
import { MarketSite } from "../../../src/market/market";
import { marketSites, marketSpots } from "../../../src/market/layout";

it.each([1280 / 720, 852 / 393, 3])(
    "holds every opening site inside both ends of the follow at aspect %f",
    (aspect) => {
        const height = readFrameHeight(aspect);
        const width = height * aspect;
        const frame = createFraming();
        for (const x of [-22.25, -6]) {
            frame.follow({
                x,
                z: x === -6 ? -6 : 6,
                deltaSeconds: 3,
                isMoving: true,
            });
            for (const [east, south] of [
                ...Object.values(marketSites).slice(
                    0,
                    Object.values(MarketSite).indexOf(MarketSite.OrangeBin),
                ),
                marketSpots.compost,
                marketSpots.hopper,
                marketSpots.spout,
            ]) {
                expect(Math.abs(east - frame.focus.x) + 0.9).toBeLessThan(
                    width / 2,
                );
                expect(
                    (Math.abs(south + frame.focus.y) + 0.9) *
                        Math.sin((40 * Math.PI) / 180),
                ).toBeLessThan(height / 2);
            }
        }
    },
);
const portrait = 390 / 844;

it("frames a full-sized carrier moving between both shores in portrait", () => {
    const span = readFrameHeight(portrait) * portrait;
    const height = (390 / span) * 2 * Math.cos((40 * Math.PI) / 180);
    expect(height).toBeGreaterThan(55);
    const frame = createFraming();
    for (const direction of [1, -1]) {
        for (let step = 0; step <= 195; step++) {
            const x = -14.125 + direction * (step / 12 - 8.125);
            frame.follow({
                x,
                z: 4.5,
                aspect: portrait,
                isMoving: true,
                deltaSeconds: step ? 1 / 60 : 2,
            });
            expect(Math.abs(x - frame.focus.x) + 1.2).toBeLessThan(span / 2);
        }
    }
});

it("shows where the shopper goes as the first limes reach the shelf", () => {
    const frame = createFraming();
    const span = readFrameHeight(portrait) * portrait;
    for (const [x, z] of [marketSpots.tree, marketSpots.shelf]) {
        frame.follow({
            x,
            z,
            aspect: portrait,
            deltaSeconds: 1,
            isMoving: true,
        });
        expect(Math.abs(x - frame.focus.x) + 1.3).toBeLessThan(span / 2);
        expect(
            Math.abs(marketSpots.shelf[0] - frame.focus.x) + 1.5,
        ).toBeLessThan(span / 2);
    }
    expect(Math.abs(marketSpots.till[0] - frame.focus.x) + 1.7).toBeLessThan(
        span / 2,
    );
});

it("holds inside the dead zone then eases only the excess at each half life", () => {
    const frame = createFraming();
    frame.follow({ x: -13, z: 1, deltaSeconds: 1, isMoving: true });
    expect(frame.focus.x).toBeCloseTo(-14.2);
    expect(frame.focus.y).toBe(0);
    frame.follow({ x: -12.6, z: 1.8, deltaSeconds: 0.12, isMoving: true });
    expect(frame.focus.x).toBeCloseTo(-14.15);
    expect(frame.focus.y).toBeCloseTo(-0.4);
});
it("glances only at a newly offered site and cancels on movement", () => {
    const frame = createFraming();
    const input = { x: -14.2, z: 0, deltaSeconds: 0.3, isMoving: false };
    frame.follow({ ...input, offer: marketSpots.till });
    expect(frame.focus.y).toBe(0);
    frame.follow({ ...input, offer: marketSpots.tree });
    expect(frame.focus.y).toBeLessThan(-0.1);
    frame.follow({ ...input, isMoving: true, offer: marketSpots.tree });
    expect(Math.abs(frame.focus.y)).toBeLessThan(0.1);
    frame.follow({ ...input, offer: marketSpots.tree });
    expect(Math.abs(frame.focus.y)).toBeLessThan(0.1);
});

it("aims a mouse step from the feet through the tilted lens, including the canvas offset", () => {
    const camera = new OrthographicCamera(-10, 10, 6, -6);
    camera.rotation.x = -Math.PI / 6;
    camera.position.set(-14, 10.8, Math.sqrt(300));
    camera.updateMatrixWorld();
    const step = readGroundStep({
        camera,
        rect: { left: 50, top: 10, width: 1000, height: 600 },
        pointer: { clientX: 650, clientY: 260 },
        feet: { x: -13, z: 1 },
    });
    expect(step.x).toBeCloseTo(1);
    expect(step.y).toBeCloseTo(3);
});

it("frames the whole market on the first wide frame after a turn at the grove", () => {
    const frame = createFraming();
    const [x, z] = marketSpots.tree;
    frame.follow({ x, z, aspect: portrait, isMoving: false, deltaSeconds: 2 });
    const aspect = 852 / 393;
    frame.follow({ x, z, aspect, isMoving: false, deltaSeconds: 1 / 60 });
    const initial = frame.focus.clone();
    frame.follow({ x, z, aspect, isMoving: false, deltaSeconds: 2 });
    expect(initial.distanceTo(frame.focus)).toBeLessThan(0.25);
});

it.each([390 / 844, 0.75, 1280 / 720, 852 / 393])(
    "shows a player and the work at both ends of the open shore at aspect %f",
    (aspect) => {
        const span = readFrameHeight(aspect) * aspect;
        const frame = createFraming();
        for (const x of [-24.2, -24, -9, -4, 0, 5, 11.3, 12]) {
            for (let step = 0; step < 90; step++)
                frame.follow({
                    x,
                    z: 1,
                    aspect,
                    isMoving: true,
                    isShoreOpen: true,
                    deltaSeconds: 1 / 30,
                });
            expect(Math.abs(x - frame.focus.x) + 1.3, `${x}`).toBeLessThan(
                span / 2,
            );
        }
    },
);

it.each([
    [852, 393, 44],
    [667, 375, 0],
])(
    "keeps the freezer out from under the upgrade button at %d px",
    (width, height, inset) => {
        const aspect = width / height;
        const span = readFrameHeight(aspect) * aspect;
        const frame = createFraming();
        for (const [x, z] of [
            marketSpots.popCase,
            marketSpots.freezerOut,
            marketSpots.freezerIn,
        ]) {
            frame.follow({
                x,
                z,
                aspect,
                deltaSeconds: 2,
                isMoving: false,
                isShoreOpen: true,
            });
            const left = width * (0.5 + (-26.2 - frame.focus.x) / span);
            expect(left).toBeGreaterThan(inset + 164);
            expect(frame.focus.x + span / 2).toBeGreaterThan(-7);
        }
    },
);

const besidePrice = {
    x: -6.5,
    z: -2.1,
    aspect: portrait,
    deltaSeconds: 1 / 30,
    isMoving: false,
};

function openShore(input = besidePrice) {
    const frame = createFraming();
    for (let step = 0; step < 60; step++)
        frame.follow({ ...input, isShoreOpen: false });
    const from = frame.focus.x;
    for (let step = 0; step < 50; step++)
        frame.follow({ ...input, isShoreOpen: true });
    return { frame, from };
}

it("follows the wave to the new coast and returns to the player", () => {
    const { frame, from } = openShore();
    expect(frame.focus.x).toBeGreaterThan(4);
    for (let step = 0; step < 90; step++)
        frame.follow({ ...besidePrice, isShoreOpen: true });
    expect(Math.abs(frame.focus.x - from)).toBeLessThan(2.5);
});

it.each([marketSpots.till, marketSpots.rack, [-5.5, -2.15] as const])(
    "keeps the nearby worker at %f, %f in view during a friend's purchase",
    (x, z) => {
        const { frame } = openShore({ ...besidePrice, x, z });
        expect(Math.abs(frame.focus.x - x)).toBeLessThan(4);
    },
);

it("limits the reveal to the payment margin around the price", () => {
    const look = (x: number) =>
        openShore({ ...besidePrice, x, z: -2.15 }).frame.focus.x;
    expect([look(-7.45) > 4, look(-7.47) > 4]).toEqual([true, false]);
});

it("hands the view back smoothly as soon as the player steers", () => {
    const { frame } = openShore();
    let previous = frame.focus.x;
    for (let step = 0; step < 30; step++) {
        frame.follow({ ...besidePrice, isMoving: true, isShoreOpen: true });
        expect(Math.abs(frame.focus.x - previous)).toBeLessThan(4);
        previous = frame.focus.x;
    }
    expect(Math.abs(previous + 6.5)).toBeLessThan(2.5);
});

it("leaves a friend's view alone, and one that asks for less motion", () => {
    for (const input of [
        { ...besidePrice, x: -18.4 },
        { ...besidePrice, isMoving: true },
    ]) {
        const { frame, from } = openShore(input);
        expect(Math.abs(frame.focus.x - from)).toBeLessThan(2.6);
    }
});

it("starts on an island whose shore is already open without a pan", () => {
    const frame = createFraming();
    for (let step = 0; step < 40; step++)
        frame.follow({ ...besidePrice, isShoreOpen: true });
    expect(frame.focus.x).toBeLessThan(-4);
});

it.each([390 / 844, 0.75])(
    "keeps the entire freezer and both labels visible while feeding in portrait at %f",
    (aspect) => {
        const span = readFrameHeight(aspect) * aspect;
        const frame = createFraming();
        for (const [x, z] of [marketSpots.freezerIn, marketSpots.freezerOut]) {
            frame.follow({
                x: x + 0.96,
                z,
                aspect,
                deltaSeconds: 2,
                isMoving: false,
                isShoreOpen: true,
            });
            expect(frame.focus.x - span / 2).toBeLessThan(-26.85);
            expect(frame.focus.x + span / 2).toBeGreaterThan(-20);
        }
    },
);
