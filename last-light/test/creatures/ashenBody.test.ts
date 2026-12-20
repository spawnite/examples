import { buildNodeShaders, nodeBackends } from "@spawnite/testing/node-build";
import { DataTexture, Mesh, Vector3 } from "three";
import { uniform } from "three/tsl";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
    ashenGlow,
    ashenPaintedFire,
    createAshenGlowMaterial,
    createGlowGeometry,
} from "../../src/creatures/ashenGlow";
import {
    createAshenCoreMaterial,
    wardenBodyLight,
    wardenFace,
} from "../../src/creatures/ashenMaterials";
import {
    createWardenFlameMaterial,
    wardenFlame,
} from "../../src/creatures/wardenFlame";
import { lineRadius } from "../../src/lantern/land";
import { pineYardSpot } from "../../src/pine/bossRules";
import {
    ashenFile,
    ashenGuardianFile,
    ashenHeavyFile,
    ashenRunnerFile,
    ashenThrowerFile,
    ashenWardenFile,
    type CreatureFile,
} from "../../src/creatures/kinds";

describe("the common's charred body", () => {
    it("lets the warden's rim and spill go nearly out in its kneel", () => {
        const { x, y } = wardenBodyLight.rim.value;
        expect(x).toBeGreaterThan(0);
        expect(y).toBeGreaterThanOrEqual(0);
        expect(y).toBeLessThanOrEqual(0.1);
    });

    it("burns the warden's bark only in its darkest grain, its plates dimmed", () => {
        const { x, y, z, w } = wardenBodyLight.seams.value;
        expect(x).toBeGreaterThan(0);
        expect(y).toBeLessThan(z);
        //  The skull's cracks start at 0.085: the seams stay in darker grain.
        expect(z).toBeLessThanOrEqual(0.085);
        expect(w).toBeGreaterThan(0);
        expect(w).toBeLessThan(1);
        expect(wardenBodyLight.plates.value).toBeLessThan(1);
    });

    it("paints the warden's skull round its eyes: sockets, nose and jaw down the face", () => {
        const eyes = ashenWardenFile.eyeSockets ?? [];
        const eyeX = Math.abs(eyes[0]?.[0] ?? 0);
        const eyeY = eyes[0]?.[1] ?? 0;
        const { socket, brow, cheek, nose, jaw, lines, bone } = wardenFace;
        //  Two sockets, not one band: each narrower than the eye's offset.
        expect(socket.value.x).toBeLessThan(eyeX);
        //  The brow's crack stands outside its socket.
        expect(brow.value.x).toBeGreaterThan(1);
        //  The cheekbone, the nasal wedge and the jaw come down the face
        //  in that order, under the eyes.
        expect(cheek.value.y).toBeLessThan(eyeY);
        expect(nose.value.x).toBeLessThan(eyeY);
        expect(nose.value.y).toBeLessThan(nose.value.x);
        expect(jaw.value.x).toBeLessThan(nose.value.y);
        //  The soot keeps less light than the bone, which pales the char.
        expect(socket.value.w).toBeLessThan(0.2);
        expect(bone.value.x).toBeGreaterThan(0);
        expect(bone.value.x).toBeLessThanOrEqual(1);
        //  The skull's grain keeps less of its embers beside the cracks.
        expect(lines.value.z).toBeLessThan(1);
    });

    it("keeps the warden's flames short and on its upper body, most at its outline", () => {
        const { x, y } = wardenFlame.shell.value;
        //  A few centimetres of the body's own metres, under a tenth of
        //  the skull's length, so they lick rather than wrap it.
        expect(x).toBeGreaterThan(0);
        expect(x + y).toBeLessThan(0.1);
        const band = wardenFlame.band.value;
        //  Above the waist's 1.15 m and under the antlers' tips at 1.9.
        expect(band.x).toBeGreaterThan(1.15);
        expect(band.w).toBeLessThan(1.9);
        expect(band.x).toBeLessThan(band.y);
        expect(band.z).toBeLessThan(band.w);
        expect(wardenFlame.burn.value.w).toBeLessThan(1);
        //  The neck's gap spans the eyes' 1.64 m and stops inside the
        //  shoulders, so the eyes stay the brightest thing on the head.
        const gap = wardenFlame.gap.value;
        expect(gap.z).toBeLessThan(1.64);
        expect(gap.w).toBeGreaterThan(1.64);
        expect(gap.y).toBeLessThan(0.3);
        //  Up close they thin but stay, and are whole by the 7 m view.
        const near = wardenFlame.near.value;
        expect(near.z).toBeGreaterThan(0);
        expect(near.y).toBeLessThan(7);
        //  Whole in the Pine's yard, where its boss stands; gone at the
        //  line, so the Deep's guardian keeps its seams alone.
        expect(pineYardSpot + 20).toBeLessThan(lineRadius - 10);
    });

    it("keeps the warden's skull darker than its bark under its own light", () => {
        const { x, y } = wardenBodyLight.skull.value;
        for (const share of [x, y]) {
            expect(share).toBeGreaterThan(0);
            expect(share).toBeLessThan(0.5);
        }
    });

    it("smoulders brighter and tighter to its outline at range than near", () => {
        const { x, y, z, w } = ashenPaintedFire.outline.value;
        expect(y).toBeGreaterThan(x);
        expect(w).toBeGreaterThanOrEqual(z);
    });

    it("lights its face faintly near and more at range, never as a glow", () => {
        const { x, y } = ashenPaintedFire.face.value;
        expect(x).toBeLessThan(y);
        expect(y).toBeLessThan(1);
    });

    it("tears its hem above the body's own and burns its ends brighter and wider at range", () => {
        const { x, y, z, w } = ashenPaintedFire.hem.value;
        //  The generated coat ends 0.25 to 0.3 m up, so every strip's end
        //  is a torn edge the smoulder lines.
        expect(x).toBeGreaterThan(0.3);
        expect(y).toBeGreaterThanOrEqual(0);
        expect(w).toBeGreaterThan(z);
        const embers = ashenPaintedFire.hemEmbers.value;
        expect(embers.y).toBeGreaterThan(embers.x);
        expect(embers.w).toBeGreaterThan(embers.z);
    });

    it("stands only the common's eyes apart at range", () => {
        expect(ashenGlow.eyes.spread.most).toBeGreaterThan(1);
        for (const file of [
            ashenRunnerFile,
            ashenThrowerFile,
            ashenHeavyFile,
            ashenWardenFile,
        ])
            expect(file.eyePoint?.spread).toBeUndefined();
    });

    describe.each(nodeBackends)("built on %s", (_, webgl) => {
        //  The warden's flames build over the draw's own skinning, standing
        //  off the skin by their shell and burning by their noise.
        it("builds the warden's flames on its skinning", () => {
            wardenFlame.shell.setName("wardenFlameShell");
            wardenFlame.burn.setName("wardenFlameBurn");
            const bones = new DataTexture();
            const material = createWardenFlameMaterial(bones, ashenWardenFile);
            try {
                const built = buildNodeShaders(material, { webgl });
                expect(built.vertex).toContain("wardenFlameShell");
                expect(built.fragment).toContain("wardenFlameBurn");
                //  Added light takes no blend toward the fog's colour, which
                //  would lay fog over every unlit fragment of the shell.
                expect(material.fog).toBe(false);
            } finally {
                material.dispose();
                bones.dispose();
                wardenFlame.shell.setName("");
                wardenFlame.burn.setName("");
            }
        });

        //  Named for the read only, and unnamed again after.
        beforeAll(() => {
            ashenPaintedFire.outline.setName("ashenOutline");
            ashenPaintedFire.face.setName("ashenFace");
            ashenPaintedFire.hem.setName("ashenHem");
        });
        afterAll(() => {
            ashenPaintedFire.outline.setName("");
            ashenPaintedFire.face.setName("");
            ashenPaintedFire.hem.setName("");
        });

        const fragment = (file: CreatureFile, withCrack: boolean) => {
            const bones = new DataTexture();
            const map = new DataTexture();
            const crack = { map: new DataTexture(), ready: uniform(0) };
            const material = createAshenCoreMaterial(
                bones,
                map,
                file,
                withCrack ? crack : null,
            );
            const built = buildNodeShaders(material, { webgl });
            material.dispose();
            bones.dispose();
            map.dispose();
            crack.map.dispose();
            return built.fragment;
        };

        //  The common's eyes read their pair's other eye on the head's
        //  bones to stand apart at range, built with the draw's own two
        //  sockets, so every attribute the vertex stage reads is there.
        it.each([
            ["the common", ashenGlow.eyes],
            ["the warden", ashenWardenFile.eyePoint],
        ])("builds %s's eyes on the draw's own sockets", (_, eyePoint) => {
            const bones = new DataTexture();
            const material = createAshenGlowMaterial(
                bones,
                1,
                undefined,
                undefined,
                eyePoint,
            );
            const sockets = [-0.025, 0.025].map((x) => ({
                bones: [0, 0, 0, 0] as [number, number, number, number],
                weights: [1, 0, 0, 0] as [number, number, number, number],
                bind: new Vector3(x, 1.672, 0.086),
            }));
            const geometry = createGlowGeometry(sockets);
            const built = buildNodeShaders(material, {
                webgl,
                object: new Mesh(geometry, material),
            });
            geometry.dispose();
            material.dispose();
            bones.dispose();
            expect(built.vertex).toContain("ashenEyeBind");
        });

        it("draws the outline's embers, the face's light and the torn hem on the common", () => {
            const common = fragment(ashenFile, true);
            expect(common).toContain("ashenOutline");
            expect(common).toContain("ashenFace");
            expect(common).toContain("ashenHem");
        });

        it.each([
            ["runner", ashenRunnerFile],
            ["thrower", ashenThrowerFile],
            ["heavy", ashenHeavyFile],
            ["warden", ashenWardenFile],
        ])(
            "draws neither on the %s, whose paint is not its fire",
            (_, file) => {
                const other = fragment(file, false);
                expect(other).not.toContain("ashenOutline");
                expect(other).not.toContain("ashenFace");
                expect(other).not.toContain("ashenHem");
            },
        );

        //  The warden's fire lights its own body: an edge on the bark and
        //  the antlers, and the bed's light on the arms and the face.
        describe("the warden's own light on its body", () => {
            beforeAll(() => {
                wardenBodyLight.rim.setName("wardenBodyRim");
                wardenBodyLight.spill.setName("wardenBodySpill");
                wardenBodyLight.skull.setName("wardenBodySkull");
                wardenBodyLight.seams.setName("wardenBodySeams");
                wardenBodyLight.plates.setName("wardenBodyPlates");
                wardenFace.socket.setName("wardenFaceSocket");
                wardenFace.lines.setName("wardenFaceLines");
                wardenFace.bone.setName("wardenFaceBone");
            });
            afterAll(() => {
                wardenBodyLight.rim.setName("");
                wardenBodyLight.spill.setName("");
                wardenBodyLight.skull.setName("");
                wardenBodyLight.seams.setName("");
                wardenBodyLight.plates.setName("");
                wardenFace.socket.setName("");
                wardenFace.lines.setName("");
                wardenFace.bone.setName("");
            });

            it("draws the rim and the bed's spill on the warden, dimmed on its skull", () => {
                const warden = fragment(ashenWardenFile, false);
                expect(warden).toContain("wardenBodyRim");
                expect(warden).toContain("wardenBodySpill");
                expect(warden).toContain("wardenBodySkull");
                expect(warden).toContain("wardenBodySeams");
                expect(warden).toContain("wardenBodyPlates");
                expect(warden).toContain("wardenFaceSocket");
                expect(warden).toContain("wardenFaceLines");
                expect(warden).toContain("wardenFaceBone");
            });

            it.each([
                ["common", ashenFile],
                ["runner", ashenRunnerFile],
                ["thrower", ashenThrowerFile],
                ["heavy", ashenHeavyFile],
                ["guardian", ashenGuardianFile],
            ])("draws neither on the %s", (_, file) => {
                const other = fragment(file, file === ashenFile);
                expect(other).not.toContain("wardenBodyRim");
                expect(other).not.toContain("wardenBodySpill");
                expect(other).not.toContain("wardenBodySkull");
                expect(other).not.toContain("wardenBodySeams");
                expect(other).not.toContain("wardenBodyPlates");
                expect(other).not.toContain("wardenFaceSocket");
                expect(other).not.toContain("wardenFaceLines");
                expect(other).not.toContain("wardenFaceBone");
            });
        });

        //  The warden's skull glows through its skin's darkest grain, and a
        //  skin still loading binds an empty texture that reads black
        //  everywhere, so the glow waits on the skin's load.
        const skullFragment = (file: CreatureFile, withMap: boolean) => {
            const bones = new DataTexture();
            const map = new DataTexture();
            const ready = uniform(0).setName("skinReady");
            const material = createAshenCoreMaterial(
                bones,
                withMap ? map : null,
                file,
                null,
                ready,
            );
            const built = buildNodeShaders(material, { webgl });
            material.dispose();
            bones.dispose();
            map.dispose();
            return built.fragment;
        };

        it("waits on the warden's skin to load before its skull glows", () => {
            expect(skullFragment(ashenWardenFile, true)).toContain("skinReady");
        });

        it("draws no skull glow on a warden with no skin, nor on the common", () => {
            expect(skullFragment(ashenWardenFile, false)).not.toContain(
                "skinReady",
            );
            expect(skullFragment(ashenFile, true)).not.toContain("skinReady");
        });
    });
});

//  The warden's brow stands over its eyes at three times the common's size,
//  so a far eye stands further out of it, out past the wall-walk's 25 m.
describe("the warden's eyes at range", () => {
    it("stand further out of its brow than the common's, out to the wall-walk", () => {
        const eyes = ashenWardenFile.eyePoint;
        expect(eyes?.pull).toBeGreaterThan(ashenGlow.eyes.farPull);
        expect(eyes?.pullTo?.[0]).toBeGreaterThanOrEqual(25);
        //  By distance, whole by the wall-walk's 20 m.
        expect(eyes?.pullFrom?.[1]).toBeLessThanOrEqual(20);
    });

    it("burn white-hot in orange, never the yellow that reads green at night", () => {
        const core = ashenWardenFile.eyePoint?.colours?.core ?? [0, 0, 0];
        expect(core[1] / core[0]).toBeLessThan(0.6);
    });

    it("hold their size on screen from 14 m out past the wall-walk's 20 m", () => {
        const hold = ashenWardenFile.eyePoint?.hold;
        expect(hold?.[0]).toBeLessThanOrEqual(14);
        expect(hold?.[1]).toBeGreaterThanOrEqual(20);
    });

    it("cool through the kneel below a common's eye at rest, near and far", () => {
        const eyes = ashenWardenFile.eyePoint;
        const kept =
            (eyes?.coal ?? ashenGlow.eyes.coal) *
            (eyes?.light ?? 1) *
            Math.max(eyes?.far ?? 1, 1);
        expect(kept).toBeLessThan(ashenGlow.eyes.rest);
    });
});
