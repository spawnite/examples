// @vitest-environment node
import { readFile } from "node:fs/promises";
import {
    AnimationMixer,
    DoubleSide,
    Mesh,
    MeshBasicMaterial,
    type Object3D,
    Raycaster,
    Vector3,
    type Vector3Like,
} from "three";
import { type GLTF, GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { beforeAll, describe, expect, it } from "vitest";
import { AshenClip, ashenFile, creatureFiles } from "../../src/creatures/kinds";
import { ashenGlow, ashenGlowColours } from "../../src/creatures/ashenGlow";
import {
    bakeShade,
    type ShadeBake,
    type SkinnedPoint,
} from "../../src/creatures/shadeBake";
import { ashenStrikeReach, tellSeconds } from "../../src/night/claw";
import { ShadeKind } from "../../src/night/shades";
import { measureSweep } from "./sweep";

//  The common Ashen: the shade's body by default, its head the weak spot in
//  every clip it stands, moves, notices and flinches in.

let bake: ShadeBake<AshenClip>;
let model: GLTF;

beforeAll(async () => {
    const file = await readFile(
        new URL(`../../public/${ashenFile.file}`, import.meta.url),
    );
    model = await new GLTFLoader().parseAsync(
        file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength),
        "",
    );
    bake = bakeShade(model.scene, model.animations, ashenFile);
});

it("fits the common's poses and walking recoil in a 2048-row texture", () => {
    expect(bake.texture.image.height).toBeLessThanOrEqual(2048);
});

/** `point` carried by the bake's bones at `row`, in the Ashen's own space. */
function carry(point: SkinnedPoint, row: number) {
    const at = new Vector3();
    const width = bake.boneCount * 3;
    const { x, y, z } = point.bind;
    for (let lane = 0; lane < 4; lane++) {
        const weight = point.weights[lane];
        if (weight === 0) continue;
        const first = (row * width + point.bones[lane] * 3) * 4;
        const read = (k: number) => {
            const e = bake.matrices.subarray(first + k * 4, first + k * 4 + 4);
            return e[0] * x + e[1] * y + e[2] * z + e[3];
        };
        at.add(new Vector3(read(0), read(1), read(2)).multiplyScalar(weight));
    }
    return at;
}

/** Frames a second the clips are traced at. */
const traceRate = 60;

/** Where each of `bones` stands through `clip`, frame by frame at
 *  `traceRate`, in the model's space. */
function trace(clip: AshenClip, bones: string[]) {
    const animation = model.animations.find(({ name }) => name === clip);
    if (!animation) throw new Error(`The model carries no ${clip} clip.`);
    const named = new Map<string, Object3D>();
    model.scene.traverse((each) => named.set(each.name, each));
    const mixer = new AnimationMixer(model.scene);
    mixer.clipAction(animation).play();
    const rows: Vector3[][] = [];
    for (let i = 0; i <= Math.round(animation.duration * traceRate); i++) {
        mixer.setTime(i / traceRate);
        model.scene.updateMatrixWorld(true);
        rows.push(
            bones.map((bone) =>
                named.get(bone)!.getWorldPosition(new Vector3()),
            ),
        );
    }
    mixer.stopAllAction();
    mixer.uncacheRoot(model.scene);
    return rows;
}

/** Metres a second `clip`'s planted feet sweep back at. */
function measureClipSweep(clip: AshenClip) {
    const animation = model.animations.find(({ name }) => name === clip);
    if (!animation) throw new Error(`The model carries no ${clip} clip.`);
    return measureSweep(model.scene, animation);
}

describe("the common Ashen", () => {
    it("is the shade's body", () => {
        expect(creatureFiles[ShadeKind.Shade]).toBe(ashenFile);
    });

    it("lands its throw's release, the hand at its fastest, on the night's wind-up", () => {
        const rows = trace(AshenClip.Lunge, ["RightHand"]);
        let fastest = 0;
        let at = 0;
        for (let i = 1; i < rows.length; i++) {
            const speed = rows[i][0].distanceTo(rows[i - 1][0]);
            if (speed > fastest) [fastest, at] = [speed, i / traceRate];
        }
        expect(at).toBeGreaterThan(tellSeconds - 0.07);
        expect(at).toBeLessThan(tellSeconds + 0.04);
    }, 30_000);

    it("reaches its throwing hand as far ahead as the room lands its blow, at the wind-up's end", () => {
        const rows = trace(AshenClip.Lunge, ["RightHand"]);
        const hand = rows[Math.round(tellSeconds * traceRate)][0];
        //  The model's file faces +z, the game's -z.
        expect(hand.z).toBeCloseTo(ashenStrikeReach, 1);
    }, 30_000);

    it.each([
        [AshenClip.Gallop, "gallop"],
        [AshenClip.Stalk, "stalk"],
    ] as const)(
        "keys its %s at the speed its planted feet sweep, so they never skate",
        (clip, gait) => {
            const keyed = ashenFile.gaitSpeeds![gait];
            expect(measureClipSweep(clip) / keyed).toBeCloseTo(1, 1);
        },
        30_000,
    );

    it("rises into its channel over the night's 1.0 s wind-up, ending on the drain's held pose", () => {
        const rise = model.animations.find(
            ({ name }) => name === AshenClip.DrainRise,
        );
        expect(rise?.duration).toBeCloseTo(1, 2);
        const end = trace(AshenClip.DrainRise, ["Head", "LeftHand"]).at(-1)!;
        const held = trace(AshenClip.Drain, ["Head", "LeftHand"])[0];
        expect(end[0].distanceTo(held[0])).toBeLessThan(0.02);
        expect(end[1].distanceTo(held[1])).toBeLessThan(0.02);
    }, 30_000);
});

it("stands the Ashen's glow card at its crack's heart, the body's point and the glow table's alike", () => {
    //  The table's heart is in the bind space, facing +z; the file's point
    //  faces -z, so x turns over.
    expect(ashenFile.glowAtRest?.x).toBeCloseTo(
        -ashenGlow.crack.heart.at[0],
        3,
    );
    expect(ashenFile.glowAtRest?.y).toBeCloseTo(ashenGlow.crack.heart.at[1], 3);
});

it("marks the coat and its lining in green but spares both shins at each detail level", () => {
    for (const geometry of [bake.core, bake.coreFar]) {
        const body = new Mesh(
            geometry,
            new MeshBasicMaterial({ side: DoubleSide }),
        );
        const paint = geometry.getAttribute("color");
        for (const x of [-0.09, 0.09]) {
            //  From behind each leg a ray crosses the coat, its lining,
            //  then the back and front of the leg, all in the tear band.
            const hits = new Raycaster(
                new Vector3(x, 0.57, -1),
                new Vector3(0, 0, 1),
            ).intersectObject(body);
            const marks = hits
                .slice(0, 4)
                .map(({ face }) =>
                    [face!.a, face!.b, face!.c].map((i) => paint.getY(i) > 0.5),
                );
            expect(marks).toEqual([
                [true, true, true],
                [true, true, true],
                [false, false, false],
                [false, false, false],
            ]);
        }
    }
});

/** The z of the near body's front at the bind space's `x` and `y`: the
 *  nearest surface a ray along -z meets from in front of the face. */
function readFront(x: number, y: number) {
    const body = new Mesh(
        bake.core,
        new MeshBasicMaterial({ side: DoubleSide }),
    );
    const [hit] = new Raycaster(
        new Vector3(x, y, 1),
        new Vector3(0, 0, -1),
    ).intersectObject(body);
    return hit.point.z;
}

it("holds an eye's point at full light under the night's lowest bloom threshold, so Low shows it as High does", () => {
    const core = ashenGlowColours.eyeCore.value;
    const luminance =
        (0.2126 * core.x + 0.7152 * core.y + 0.0722 * core.z) *
        ashenGlowColours.eyeLight.value;
    expect(luminance).toBeLessThanOrEqual(0.8);
});

it("sets each eye inside its socket, clear of the socket's floor and under the brow's front", () => {
    expect(ashenFile.eyeSockets).toHaveLength(2);
    for (const [x, y, z] of ashenFile.eyeSockets!) {
        //  In front of the floor by a margin, so the depth test never eats
        //  the eye's middle from the front.
        const floor = readFront(x, y);
        expect(z - floor).toBeGreaterThan(0.003);
        expect(z - floor).toBeLessThan(0.01);
        //  The brow over it stands in front, so it cuts the eye's top as
        //  the head bows: about 1 cm out on the body's flat face.
        expect(readFront(x, y + 0.024) - z).toBeGreaterThan(0.004);
    }
});

it("carries each eye on the head through the notice, as the body carries its skin there", () => {
    expect(bake.sockets).toHaveLength(2);
    const { firstRow, frames } = bake.clips[AshenClip.Notice];
    for (const [i, socket] of bake.sockets.entries()) {
        expect(socket.bind.toArray()).toEqual([...ashenFile.eyeSockets![i]]);
        const apart: number[] = [];
        for (let row = firstRow; row < firstRow + Math.abs(frames); row++)
            apart.push(carry(socket, row).distanceTo(carry(bake.eyes, row)));
        //  Beside the eyes' middle through every frame, as rigid as it.
        expect(Math.max(...apart)).toBeLessThan(0.07);
        expect(Math.max(...apart) - Math.min(...apart)).toBeLessThan(0.005);
    }
});

/** Green and blue as shares of red: the hue a glow's colour draws in. */
const readHue = ({ x, y, z }: Vector3Like) => ({ green: y / x, blue: z / x });

it("gives the crack's core an orange hue and its middle a yellower one, never a cream hue", () => {
    const core = readHue(ashenGlowColours.core.value);
    const centre = readHue(ashenGlowColours.centre.value);
    //  A core with green past about 0.4 of its red went cream past the
    //  tone curve's shoulder at 3 m; the middle is yellower, never white.
    expect(core.green).toBeLessThan(0.4);
    expect(centre.green).toBeGreaterThan(core.green);
    expect(centre.green).toBeLessThan(0.6);
});

it("keeps the chest's glows' blue near 0, so the Deep's grade spares them as it spares the eyes", () => {
    for (const key of [
        "core",
        "centre",
        "lip",
        "halo",
        "ember",
        "card",
    ] as const)
        expect(readHue(ashenGlowColours[key].value).blue).toBeLessThan(0.01);
});

it("holds the halo on the char under the night's lowest bloom threshold at its brightest, so Low shows it as High does", () => {
    const { x, y, z } = ashenGlowColours.halo.value;
    const { life, crack } = ashenGlow;
    const brightest =
        (1 + life.breath + life.flicker) *
        (1 + crack.pulse.tips + crack.pulse.flicker) *
        (1 + crack.tell);
    expect((0.2126 * x + 0.7152 * y + 0.0722 * z) * brightest).toBeLessThan(
        0.8,
    );
});

it("keeps the lip's glow within 1.5 cm at the heart, since its whole widening sums with the core into a pale blob", () => {
    const { crack } = ashenGlow;
    const reach =
        ashenGlowColours.lipReach.value *
        (1 + (crack.heart.width - 1) * crack.lipWiden);
    expect(reach).toBeLessThan(0.015);
});

it("fades the jag in above the crack's bounds and ends it before the crack's lowest tip", () => {
    const { crack, bounds } = ashenGlow;
    expect(crack.jagFoot).toBeGreaterThan(0);
    const lowest = Math.min(...crack.main.flat().map(([, y]) => y));
    expect(bounds.crack.from + crack.jagFoot).toBeLessThan(lowest);
});

/** Light value of a linear colour. */
const readLight = ({ x, y, z }: Vector3Like) =>
    0.2126 * x + 0.7152 * y + 0.0722 * z;

it("lights a compact split at rest and spreads to the whole crack and the arm's vein only with the tell", () => {
    const { crack } = ashenGlow;
    const [hx, hy] = crack.heart.at;
    //  Along the crack as the shader reads it: the arms count further.
    const along = ([x, y]: readonly number[]) =>
        Math.hypot(
            (x - hx) * (x < hx ? crack.heart.left : crack.heart.right),
            y - hy,
        );
    const ends = [
        ...crack.main,
        ...crack.cross,
        ...crack.forks,
        ...crack.hairs,
        ...crack.veins,
    ].flat();
    //  About a hand and a half tall at rest, as the concept's sternum split.
    expect(crack.awake.rest).toBeLessThanOrEqual(0.12);
    //  The whole crack, at its fullest, stays about a hand and a half tall.
    const heights = crack.main.flat().map(([, y]) => y);
    expect(Math.max(...heights) - Math.min(...heights)).toBeLessThanOrEqual(
        0.27,
    );
    expect(crack.awake.tell).toBeGreaterThanOrEqual(
        Math.max(...ends.map(along)),
    );
});

it("draws each eye as a small point no brighter than the chest's core", () => {
    const { eyes } = ashenGlow;
    //  A fresh read called 2 cm by 2.6 cm ovals headlights, and the
    //  generated body's 1.8 cm points two dim amber eyes; at 9 mm it saw
    //  no eyes at rest.
    expect(
        eyes.metres * eyes.wide * ashenGlowColours.eyeSize.value,
    ).toBeLessThanOrEqual(0.018);
    //  Never absent: a fresh read called the head a blank mask at rest.
    expect(eyes.rest).toBeGreaterThanOrEqual(0.25);
    expect(
        readLight(ashenGlowColours.eyeCore.value) *
            ashenGlowColours.eyeLight.value,
    ).toBeLessThanOrEqual(readLight(ashenGlowColours.core.value));
});

it("turns from the compact split to the torso's glow as the card fades, so a far Ashen is never a lone lamp", () => {
    //  A fresh read took a lone glow at 15 m and 25 m for a lantern a
    //  player carries; the torso's glow there finds each Ashen.
    const { card, spill } = ashenGlow;
    expect(card.reach).toBeLessThanOrEqual(10);
    expect(spill.far.light).toBeGreaterThan(spill.light * 3);
});

it("holds the chest's front glow about one and a half times the lit split", () => {
    const { card, crack } = ashenGlow;
    const split = crack.awake.rest * 2;
    expect(card.size).toBeGreaterThanOrEqual(split);
    expect(card.size * (1 + card.grow)).toBeLessThanOrEqual(split * 2);
});
