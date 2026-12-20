// @vitest-environment node
import { join } from "node:path";
import { NodeIO } from "@gltf-transform/core";
import { Vector3 } from "three";
import { beforeAll, describe, expect, it } from "vitest";
import { revolverModel, rifleModel } from "../../src/weapons/gunModels";
import { rifleParts } from "../../src/weapons/rifleFits";
import { bolt, readBoltKnob, readBoltTurn } from "../../src/weapons/gunParts";
import holds from "../../src/weapons/gunHolds.json";
import { boundsOf, readPart, regionOf, sliceOf } from "./readGunPart";
import { WeaponId } from "../../src/weapons/arms";
import { readRevolverRefits } from "../../src/weapons/HeldRevolver";

//  Each gun's parts are model files, and the view stands each one with
//  its origin at its pivot in the gun's axes. These read the files as the
//  engine stands them, turned half round with their lowest point lifted
//  to the floor, then moved to the part's pivot, and check that the shot
//  leaves from the muzzle the file draws and each hand holds the wood.

describe("the revolver's model", () => {
    let frame: Awaited<ReturnType<typeof readPart>>;
    let barrel: Awaited<ReturnType<typeof readPart>>;
    let hammer: Awaited<ReturnType<typeof readPart>>;
    beforeAll(async () => {
        frame = await readPart(revolverModel.frame);
        barrel = await readPart(revolverModel.barrelAssembly);
        hammer = await readPart(revolverModel.hammer);
    });

    it("draws the hammer as a part of its own on its pin, its spur back over the grip, and the frame without it", () => {
        const iron = boundsOf(hammer, "revolver-iron");
        expect(iron.isEmpty()).toBe(false);
        const pin = new Vector3(...revolverModel.hammer.at);
        //  The pin inside the hammer's foot, and the spur well behind it.
        expect(iron.containsPoint(pin)).toBe(true);
        expect(iron.max.z - pin.z).toBeGreaterThan(0.02);
        expect(iron.max.y - pin.y).toBeGreaterThan(0.03);
        //  Thin across, inside the frame's width.
        expect(iron.max.x - iron.min.x).toBeLessThan(0.01);
        //  No part of the frame stands where the spur rises.
        const spur = boundsOf(
            frame,
            "revolver-iron",
            (at) => at.z > pin.z + 0.018 && at.y > pin.y + 0.025,
        );
        expect(spur.isEmpty()).toBe(true);
    });

    it("shrouds the barrel to the muzzle, a solid lug under it, as a heavy hand cannon", () => {
        //  The iron within 1.5 cm behind the muzzle: a squared shroud and
        //  its lug, deep under the bore and as wide as the frame.
        const muzzle = new Vector3(...revolverModel.muzzle);
        const front = boundsOf(
            barrel,
            "revolver-shroud-iron",
            (at) => at.z < muzzle.z + 0.015,
        );
        expect(muzzle.y - front.min.y).toBeGreaterThan(0.025);
        expect(front.max.x - front.min.x).toBeGreaterThan(0.022);
        //  The shroud's top runs level with the strap over the cylinder.
        expect(front.max.y).toBeGreaterThan(
            revolverModel.cylinderBack[1] + 0.02,
        );
    });

    it("carries an amber bead on its front sight, over the bore near the muzzle", () => {
        const muzzle = new Vector3(...revolverModel.muzzle);
        const bead = boundsOf(
            barrel,
            "revolver-resin",
            (at) => at.z < muzzle.z + 0.04,
        );
        expect(bead.isEmpty()).toBe(false);
        expect(Math.abs(bead.getCenter(new Vector3()).x)).toBeLessThan(0.001);
        expect(bead.min.y).toBeGreaterThan(muzzle.y + 0.012);
    });

    it("draws no wood and no brass but its case heads, in the picked concept's steel and polymer", () => {
        for (const part of [frame, hammer])
            for (const { material } of part) {
                expect(material).not.toMatch(/-wood$/);
                expect(material).not.toMatch(/brass/);
            }
        for (const { material, at } of barrel) {
            expect(material).not.toMatch(/-wood$/);
            if (material === "revolver-brass")
                expect(at.z).toBeGreaterThan(
                    revolverModel.cylinderBack[2] - 0.01,
                );
        }
    });

    it("fires from the bore its barrel draws, with the hinge shut", () => {
        const bore = boundsOf(barrel, "revolver-bore");
        expect(bore.isEmpty()).toBe(false);
        const muzzle = new Vector3(...revolverModel.muzzle);
        expect(bore.getCenter(new Vector3()).distanceTo(muzzle)).toBeLessThan(
            0.002,
        );
    });

    it("puts the right hand's palm inside the grip's polymer", () => {
        const palm = new Vector3(...holds.guns.revolver.right.at);
        const slice = sliceOf(frame, "revolver-grip", "y", palm.y);
        expect(slice.isEmpty()).toBe(false);
        expect(slice.containsPoint(palm)).toBe(true);
    });

    it("steps the shroud in to a narrower shoulder ahead of the cylinder, so barrel and cylinder meet at a joint", () => {
        //  The cylinder is the break's steel; the shroud's steel crossing a
        //  plane 2 mm ahead of it, against its crossing at mid length.
        const front = boundsOf(barrel, "revolver-steel").min.z;
        const muzzle = new Vector3(...revolverModel.muzzle);
        const shoulder = sliceOf(
            barrel,
            "revolver-shroud-iron",
            "z",
            front - 0.002,
        );
        const shroud = sliceOf(
            barrel,
            "revolver-shroud-iron",
            "z",
            (front + muzzle.z) / 2,
        );
        expect(shoulder.isEmpty()).toBe(false);
        expect(shroud.isEmpty()).toBe(false);
        const width = (box: typeof shroud) => box.max.x - box.min.x;
        expect(width(shoulder)).toBeLessThan(width(shroud) * 0.8);
    });

    it("leaves a shadow gap between the cylinder's front and the shroud's shoulder", () => {
        //  The aim camera sees the gun from behind, where a gap under a
        //  millimetre closed and the cylinder merged into the barrel.
        const front = boundsOf(barrel, "revolver-steel").min.z;
        const shoulder = boundsOf(barrel, "revolver-shroud-iron").max.z;
        expect(front - shoulder).toBeGreaterThan(0.0015);
    });

    it("steps the strap over the cylinder down from the shroud's top, and narrower than it", () => {
        //  Where the break's iron crosses the plane through the cylinder's
        //  middle above its axis, the strap, against where the shroud's
        //  crosses a plane 2.5 cm ahead of the cylinder.
        const front = boundsOf(barrel, "revolver-steel").min.z;
        const [, axis, back] = revolverModel.cylinderBack;
        const strap = sliceOf(
            barrel,
            "revolver-iron",
            "z",
            (front + back) / 2,
            regionOf({ y: [axis, Infinity] }),
        );
        const shroud = sliceOf(
            barrel,
            "revolver-shroud-iron",
            "z",
            front - 0.025,
        );
        expect(strap.isEmpty()).toBe(false);
        expect(shroud.isEmpty()).toBe(false);
        expect(strap.max.y).toBeLessThan(shroud.max.y - 0.001);
        const width = (box: typeof strap) => box.max.x - box.min.x;
        expect(width(strap)).toBeLessThan(width(shroud) * 0.65);
    });

    it("sinks each flank window inside a dark steel lip", () => {
        for (const side of [1, -1]) {
            const window = boundsOf(
                barrel,
                "revolver-vent-bore",
                (at) => side * at.x > 0.005,
            );
            expect(window.isEmpty()).toBe(false);
            //  The shroud's steel crossing the plane through the window's
            //  middle, outside the window, just above and just below it.
            const middle = (window.min.z + window.max.z) / 2;
            const outer = side > 0 ? window.max.x : -window.min.x;
            for (const [low, high] of [
                [window.max.y, window.max.y + 0.0015],
                [window.min.y - 0.0015, window.min.y],
            ]) {
                const lip = sliceOf(
                    barrel,
                    "revolver-shroud-iron",
                    "z",
                    middle,
                    regionOf({
                        x: side > 0 ? [0, Infinity] : [-Infinity, 0],
                        y: [low, high],
                    }),
                );
                expect(lip.isEmpty()).toBe(false);
                const proud = side > 0 ? lip.max.x : -lip.min.x;
                expect(proud).toBeGreaterThan(outer + 0.0007);
            }
        }
    });

    it("closes the cylinder on the standing breech, axis on axis", () => {
        //  The case heads at the cylinder's back, and the round shield
        //  behind it, wider than the frame: both round the same axis, and
        //  the case heads against the shield's face. The case heads are the
        //  brass at the cylinder's back, past the hinge's brass pin head.
        const cases = boundsOf(
            barrel,
            "revolver-brass",
            (at) => at.z > revolverModel.cylinderBack[2] - 0.01,
        );
        //  The shield is the frame's iron past the side plates, which stand
        //  17 mm out from the middle.
        const shield = boundsOf(
            frame,
            "revolver-iron",
            (at) => Math.abs(at.x) > 0.019,
        );
        const casesMiddle = cases.getCenter(new Vector3());
        const shieldMiddle = shield.getCenter(new Vector3());
        expect(Math.abs(casesMiddle.x - shieldMiddle.x)).toBeLessThan(0.0005);
        expect(Math.abs(casesMiddle.y - shieldMiddle.y)).toBeLessThan(0.0005);
        expect(cases.max.z).toBeGreaterThan(shield.min.z - 0.002);
        expect(cases.max.z).toBeLessThan(shield.min.z + 0.0015);
    });
});

describe("the long gun's model", () => {
    let body: Awaited<ReturnType<typeof readPart>>;
    let boltPart: Awaited<ReturnType<typeof readPart>>;
    let sight: Awaited<ReturnType<typeof readPart>>;
    let refits: Awaited<ReturnType<typeof readPart>>[];
    let refit: Record<
        (typeof rifleParts)[number],
        Awaited<ReturnType<typeof readPart>>
    >;
    beforeAll(async () => {
        body = await readPart(rifleModel.body);
        boltPart = await readPart(rifleModel.bolt);
        sight = await readPart(rifleModel.scope);
        refits = await Promise.all(
            rifleParts.map((part) => readPart(rifleModel[part])),
        );
        refit = Object.fromEntries(
            rifleParts.map((part, index) => [part, refits[index]]),
        ) as typeof refit;
    });

    it("fires from the bore its barrel draws", () => {
        const bore = boundsOf(body, "blackwood-rifle-bore");
        expect(bore.isEmpty()).toBe(false);
        const muzzle = new Vector3(...rifleModel.muzzle);
        expect(bore.getCenter(new Vector3()).distanceTo(muzzle)).toBeLessThan(
            0.002,
        );
    });

    it("puts the right hand's palm inside the wrist of the stock", () => {
        const palm = new Vector3(...holds.guns["blackwood-rifle"].right.at);
        const slice = sliceOf(body, "blackwood-rifle-stock", "z", palm.z);
        expect(slice.containsPoint(palm)).toBe(true);
    });

    it("stands the left hand's socket inside the fore-end it closes round", () => {
        const socket = new Vector3(...holds.guns["blackwood-rifle"].left.at);
        const slice = sliceOf(body, "blackwood-rifle-stock", "z", socket.z);
        expect(slice.isEmpty()).toBe(false);
        expect(Math.abs(socket.x)).toBeLessThan(slice.max.x);
        //  Up the fore-end's side, 1 cm over its belly, where the curled
        //  fingers lay on the slab.
        expect(socket.y).toBeGreaterThan(slice.min.y);
        expect(socket.y).toBeLessThan(slice.max.y);
    });

    it("draws no wood, and brass only as bands round the barrel's shroud", () => {
        const by = rifleModel.muzzle[1];
        for (const part of [body, boltPart, ...refits])
            for (const { material } of part)
                expect(material).not.toMatch(/-wood$/);
        //  Each brass point lies ahead of the receiver, round the bore.
        const brass = boundsOf(body, "blackwood-rifle-brass");
        expect(brass.isEmpty()).toBe(false);
        expect(brass.max.z).toBeLessThan(-0.15);
        expect(brass.min.y).toBeLessThan(by - 0.015);
        expect(brass.max.y).toBeGreaterThan(by + 0.015);
    });

    it("wraps the stock in canvas under a strap, and ends it in a rubber pad", () => {
        const canvas = boundsOf(body, "blackwood-rifle-canvas");
        const strap = boundsOf(body, "blackwood-rifle-strap");
        const pad = boundsOf(body, "blackwood-rifle-rubber");
        for (const box of [canvas, strap, pad])
            expect(box.isEmpty()).toBe(false);
        //  The strap crosses the canvas, and the pad is the stock's end.
        expect(strap.min.z).toBeGreaterThan(canvas.min.z);
        expect(strap.max.z).toBeLessThan(canvas.max.z);
        const stock = boundsOf(body, "blackwood-rifle-stock");
        expect(pad.max.z).toBeGreaterThan(stock.max.z);
    });

    it("draws the scope's amber lenses over the receiver's front ring, on the bore's line", () => {
        const lens = boundsOf(sight, "blackwood-rifle-lens");
        expect(lens.isEmpty()).toBe(false);
        const middle = lens.getCenter(new Vector3());
        expect(Math.abs(middle.x)).toBeLessThan(0.001);
        expect(middle.y).toBeGreaterThan(rifleModel.muzzle[1] + 0.02);
        //  Over the receiver's front ring, clear ahead of the open action.
        const [front, openFront] = [-0.115, -0.062];
        expect(middle.z).toBeGreaterThan(front);
        expect(middle.z).toBeLessThan(openFront);
    });

    it("adds each refit's part on the gun's origin, the magazine standing proud under the stock and the heavy shroud round the barrel to the same muzzle", async () => {
        const box = boundsOf(refit.magazine, "blackwood-rifle-iron");
        //  Proud of the stock's belly by more than 3 cm, under the action.
        const belly = sliceOf(body, "blackwood-rifle-stock", "z", -0.06);
        expect(belly.min.y - box.min.y).toBeGreaterThan(0.03);
        expect(box.max.z).toBeLessThan(0.02);
        //  The loading kit's rounds and the brace on the shooter's side.
        const cuff = boundsOf(refit.loadingKit, "blackwood-rifle-case");
        expect(cuff.isEmpty()).toBe(false);
        expect(cuff.min.x).toBeGreaterThan(0.02);
        expect(
            boundsOf(refit.brace, "blackwood-rifle-iron").max.x,
        ).toBeGreaterThan(0.02);
        //  The heavy shroud ends on the body's muzzle and encloses its pipe.
        const heavy = refit.heavyBarrel;
        const bore = boundsOf(heavy, "blackwood-rifle-bore");
        const muzzle = new Vector3(...rifleModel.muzzle);
        expect(bore.getCenter(new Vector3()).distanceTo(muzzle)).toBeLessThan(
            0.002,
        );
        const shroud = boundsOf(heavy, "blackwood-rifle-iron");
        const pipe = boundsOf(
            body,
            "blackwood-rifle-iron",
            (at) => at.z < -0.13 && at.z > muzzle.z + 0.07,
        );
        expect(shroud.max.y).toBeGreaterThan(pipe.max.y);
        expect(shroud.min.x).toBeLessThan(pipe.min.x);
        expect(shroud.max.x).toBeGreaterThan(pipe.max.x);
        //  Its inlays are the lit resin, in the top flute the shoulder camera
        //  looks down on and on the shooter's side, none on the far side.
        const inlays = boundsOf(heavy, "blackwood-rifle-resin");
        expect(inlays.max.y).toBeGreaterThan(rifleModel.muzzle[1] + 0.022);
        expect(inlays.min.x).toBeGreaterThan(-0.004);
    });

    it("marks each refit on the gun's top line the shoulder camera sees, ahead of his hands", () => {
        const { chargerBridge, loadingKit, secondBand, magazine } = refit;
        const by = rifleModel.muzzle[1];
        const top = by + 0.0165;
        //  The rifled refit's brass hood stands on the slim barrel's top
        //  near the muzzle, over the front sight's blade.
        const hood = boundsOf(
            secondBand,
            "blackwood-rifle-brass",
            (at) => at.z < -0.3,
        );
        expect(hood.isEmpty()).toBe(false);
        expect(hood.max.y).toBeGreaterThan(by + 0.025);
        expect(hood.getCenter(new Vector3()).z).toBeLessThan(-0.4);
        //  The magazine refit's window shows its rounds on the pipe's upper
        //  right ahead of the receiver, turned up to the shoulder camera,
        //  and every tier's brass charger bridge arches over the action's
        //  rear.
        const window = boundsOf(
            magazine,
            "blackwood-rifle-case",
            (at) => at.z < -0.115,
        );
        expect(window.isEmpty()).toBe(false);
        expect(window.min.x).toBeGreaterThan(0.01);
        expect(window.max.y).toBeGreaterThan(by + 0.015);
        expect(window.max.z).toBeLessThan(-0.115);
        //  The bridge's brass stands above the bore.
        const bridge = boundsOf(
            chargerBridge,
            "blackwood-rifle-brass",
            (at) => at.y > by,
        );
        expect(bridge.isEmpty()).toBe(false);
        expect(bridge.min.y).toBeGreaterThan(top - 0.009);
        expect(bridge.max.y).toBeGreaterThan(top + 0.01);
        //  Each of its feet runs down into the bridge's top chamfer, which
        //  falls 4.5 mm from the flat top, so neither stands off it.
        for (const side of [1, -1]) {
            const foot = boundsOf(
                chargerBridge,
                "blackwood-rifle-brass",
                (at) => at.y > by && side * at.x > 0.01,
            );
            expect(foot.isEmpty()).toBe(false);
            expect(foot.min.y).toBeLessThan(top - 0.0045);
        }
        expect(Math.abs(bridge.getCenter(new Vector3()).x)).toBeLessThan(0.001);
        //  The loading kit's shell holder shows its rounds on the fore-end's
        //  right under the magazine's window, clear of the left hand's
        //  fingers, which close 5 cm either side of its palm.
        const holder = boundsOf(
            loadingKit,
            "blackwood-rifle-case",
            (at) => at.z < -0.13,
        );
        expect(holder.isEmpty()).toBe(false);
        expect(holder.min.x).toBeGreaterThan(0.02);
        expect(holder.min.z).toBeGreaterThan(
            holds.guns["blackwood-rifle"].left.at[2] + 0.07,
        );
        //  The loading kit's brass peep stands on the bridge, on the bore's
        //  line.
        const peep = boundsOf(loadingKit, "blackwood-rifle-brass");
        expect(peep.isEmpty()).toBe(false);
        expect(peep.min.y).toBeGreaterThan(top - 0.002);
        expect(Math.abs(peep.getCenter(new Vector3()).x)).toBeLessThan(0.001);
    });

    it("slims the barrel ahead of the short pipe, so the heavy shroud is a step", () => {
        const muzzle = new Vector3(...rifleModel.muzzle);
        const ahead = sliceOf(body, "blackwood-rifle-iron", "z", -0.55);
        expect(ahead.isEmpty()).toBe(false);
        expect(ahead.max.y - muzzle.y).toBeLessThan(0.014);
        const pipe = sliceOf(body, "blackwood-rifle-iron", "z", -0.3);
        expect(pipe.isEmpty()).toBe(false);
        expect(pipe.max.x).toBeGreaterThan(0.022);
    });

    it("turns its bolt about the bore, its knob where the hand works it", () => {
        expect(rifleModel.bolt.at).toEqual(bolt.at);
        //  The knob is the bolt's point farthest from its axis.
        const rest = readBoltTurn(0);
        let knob = new Vector3();
        for (const { at } of boltPart) {
            const turned = at
                .clone()
                .sub(new Vector3(...bolt.at))
                .applyAxisAngle(new Vector3(0, 0, 1), rest)
                .add(new Vector3(...bolt.at));
            if (
                Math.hypot(turned.x - bolt.at[0], turned.y - bolt.at[1]) >
                Math.hypot(knob.x - bolt.at[0], knob.y - bolt.at[1])
            )
                knob = turned;
        }
        expect(knob.distanceTo(readBoltKnob(new Vector3(), 0))).toBeLessThan(
            0.012,
        );
    });
});

describe("the guns' baked finish", () => {
    it("bakes each part's finish: a colour map and a metal and roughness map on UVs inside the tile", async () => {
        //  A corner colour and one roughness a material plateaued the finish;
        //  each part carries its maps, every material but the resin, which
        //  the game draws lit.
        for (const part of [
            revolverModel.frame,
            revolverModel.barrelAssembly,
            revolverModel.hammer,
            rifleModel.body,
            rifleModel.bolt,
            ...rifleParts.map((part) => rifleModel[part]),
            ...readRevolverRefits(WeaponId.HeartwoodRevolver),
        ]) {
            const document = await new NodeIO().read(
                join(
                    import.meta.dirname,
                    `../../public/assets/${part.model}.glb`,
                ),
            );
            for (const mesh of document.getRoot().listMeshes())
                for (const primitive of mesh.listPrimitives()) {
                    const material = primitive.getMaterial()!;
                    const name = `${part.model} ${material.getName()}`;
                    if (/-(resin|lens)$/.test(material.getName())) {
                        //  The resin and the sight's lens keep their amber
                        //  as their colour, so the file reads right without
                        //  the game's own material.
                        const [red, green, blue] =
                            material.getBaseColorFactor();
                        expect(red - blue, name).toBeGreaterThan(0.3);
                        expect(green, name).toBeLessThan(red);
                        continue;
                    }
                    expect(material.getBaseColorTexture(), name).not.toBeNull();
                    expect(
                        material.getMetallicRoughnessTexture(),
                        name,
                    ).not.toBeNull();
                    //  No corner colours, which a loader would multiply in.
                    expect(primitive.getAttribute("COLOR_0"), name).toBeNull();
                    const uvs = primitive.getAttribute("TEXCOORD_0")!;
                    expect(
                        uvs.getMin([]).every((v) => v >= 0),
                        name,
                    ).toBe(true);
                    expect(
                        uvs.getMax([]).every((v) => v <= 1),
                        name,
                    ).toBe(true);
                }
        }
    });
});
