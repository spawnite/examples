// @vitest-environment node
import { Color, Group, Vector3 } from "three";
import { describe, expect, it, vi } from "vitest";
import {
    cycleSeconds,
    dawnSeconds,
    duskSeconds,
    nightSeconds,
    readCycleClock,
    readLampShare,
} from "../../src/night/clock";
import {
    lanternLight,
    placeGlint,
    writeCarriedLight,
} from "../../src/lantern/PackLantern";

//  The carried lantern's light follows the lamp's share of its light:
//  out all day, so it holds no light slot, and whole all night. A page
//  writes it once a frame.

const fps = 60;
const duskStart = cycleSeconds - nightSeconds - duskSeconds;

/** The light after a page's frames from `from` to `to`, cycle seconds. */
function walkFrames(from: number, to: number) {
    const light = { intensity: -1, visible: true };
    let written = -1;
    for (let frame = 0; frame <= (to - from) * fps; frame++)
        written = writeCarriedLight(light, {
            night: readLampShare(readCycleClock(from + frame / fps)),
            written,
        });
    return light;
}

describe("the carried lantern's light", () => {
    it("is out 200 s past sunrise, at no strength and hidden", () => {
        const light = walkFrames(
            cycleSeconds - 1,
            cycleSeconds + dawnSeconds + 201,
        );
        expect(light.intensity).toBe(0);
        expect(light.visible).toBe(false);
    });

    it("is whole a minute into the night, as it burns with no clock", () => {
        const whole = { intensity: -1, visible: false };
        writeCarriedLight(whole, {
            night: readLampShare(undefined),
            written: -1,
        });
        const light = walkFrames(duskStart - 1, duskStart + duskSeconds + 60);
        expect(light.intensity).toBe(whole.intensity);
        expect(light.intensity).toBeGreaterThan(0);
        expect(light.visible).toBe(true);
    });
});

describe("the carried lantern's light in a crowd", () => {
    it("gives its crowd share of the night's light, and is hidden past the nearest few, so it holds no slot", () => {
        const light = { intensity: -1, visible: true };
        let written = writeCarriedLight(light, {
            night: 1,
            crowd: 0.5,
            written: -1,
        });
        expect(light.intensity).toBeCloseTo(lanternLight.intensity / 2);
        expect(light.visible).toBe(true);
        written = writeCarriedLight(light, {
            night: 1,
            crowd: 0,
            written,
        });
        expect(written).toBe(0);
        expect(light.intensity).toBe(0);
        expect(light.visible).toBe(false);
    });
});

describe("the carried lantern's place in the light pool", () => {
    it("ranks ahead of every other cue light on the valley, so a lamp the crowd lights never goes dark by the pool's rank", async () => {
        const { carriedLightPriority } =
            await import("../../src/lantern/PackLantern");
        const { designMapValley } = await import("../../src/lantern/valley");
        //  The engine counts a step of priority as 1.5 m nearer; the lowest
        //  other priority the game gives a light is -1.
        const diagonal = designMapValley.halfSize * 2 * Math.SQRT2;
        expect((-1 - carriedLightPriority) * 1.5).toBeGreaterThan(diagonal);
    });
});

/** three's point light at `metres`: an inverse power of the distance,
 *  times the window that takes it to none at its reach. */
function readFalloff(metres: number, decay: number, distance: number) {
    const window = Math.max(1 - (metres / distance) ** 4, 0) ** 2;
    return window / Math.max(metres ** decay, 0.01);
}

describe("the carried lantern's falloff", () => {
    it("falls off faster than linearly, so the window at its reach cuts only a faint tail and draws no ring", () => {
        //  From the last quarter of its reach, where the window bites, the
        //  light keeps under a tenth of what it lays 2 m out: at 10 over
        //  7 m with a linear falloff it kept 0.18 there.
        const { decay, distance } = lanternLight;
        expect(
            readFalloff(0.75 * distance, decay, distance) /
                readFalloff(2, decay, distance),
        ).toBeLessThan(0.1);
    });
});

describe("the lantern's light on its carrier", () => {
    //  The old light, which lit his sleeve brighter than the noon sun: an
    //  ivory #ffb878 at 15, decay 1.5, reaching 12 m from 30 cm ahead of
    //  the glass.
    const old = {
        color: "#ffb878",
        intensity: 15,
        decay: 1.5,
        distance: 12,
        at: [-0.3, -0.3, -0.3],
    };
    type Light = typeof old;
    const now = async (): Promise<Light> => {
        const { lightAt } = await import("../../src/lantern/PackLantern");
        return { ...lanternLight, at: lightAt };
    };
    /** The ground, one plane for both lights: on a page the old light
     *  stood about 0.7 m over it. */
    const groundY = old.at[1] - 0.7;

    /** The luminance a light lays at a place, in the hang's axes from the
     *  glass's middle: x his right, -z ahead. On the ground, lit at the
     *  angle the light meets it. */
    function measureIncidentLuminance(
        { color, intensity, decay, distance, at }: Light,
        place: number[],
        ground = false,
    ) {
        const { r, g, b } = new Color(color);
        const metres = Math.hypot(
            ...place.map((value, axis) => value - at[axis]),
        );
        const facing = ground ? (at[1] - place[1]) / metres : 1;
        return (
            (0.2126 * r + 0.7152 * g + 0.0722 * b) *
            intensity *
            facing *
            readFalloff(metres, decay, distance)
        );
    }
    /** The new light over the old on the ground `metres` from under the
     *  glass, every 15 degrees round it. */
    async function readRing(metres: number) {
        const light = await now();
        return Array.from({ length: 24 }, (_, step) => {
            const turn = (step * Math.PI) / 12;
            const place = [
                metres * Math.sin(turn),
                groundY,
                -metres * Math.cos(turn),
            ];
            return (
                measureIncidentLuminance(light, place, true) /
                measureIncidentLuminance(old, place, true)
            );
        });
    }

    it("is an oil flame's colour, with no blue to wash his coat pink", () => {
        //  A flame of 1,900 to 2,600 K, in linear red, green and blue: green
        //  0.24 to 0.45 of red and blue under a tenth. The old #ffb878, about
        //  2,900 K, held blue at 0.19 and burned his coat a pale peach.
        const { r, g, b } = new Color(lanternLight.color);
        expect(g / r).toBeGreaterThan(0.24);
        expect(g / r).toBeLessThan(0.45);
        expect(b / r).toBeLessThan(0.1);
    });

    it("lays a third of the old light on his coat, so it never clips to a pale peach", async () => {
        //  His sleeve stands about 30 cm to the glass's right, level with
        //  it. The old light there clipped 57% of the sleeve's pixels on a
        //  page; a third of it clips about 2%.
        const sleeve = [0.3, 0, 0];
        expect(
            measureIncidentLuminance(await now(), sleeve) /
                measureIncidentLuminance(old, sleeve),
        ).toBeLessThan(0.4);
    });

    it("reaches nowhere the old light did not, though it stands further ahead", async () => {
        //  Its sphere of reach lies inside the old one's, so the pool's
        //  forward edge stands where it stood and no light reaches past it.
        const light = await now();
        const apart = Math.hypot(
            ...light.at.map((value, axis) => value - old.at[axis]),
        );
        expect(apart + light.distance).toBeLessThanOrEqual(old.distance);
    });

    it("lights the ground round him about as the old light did, never past a third brighter within 4 m", async () => {
        //  The light stands further ahead, so its pool leans ahead of him:
        //  dimmer at his feet, brighter on the ground he walks toward, never
        //  past a third over the old within 4 m, and its reach ends inside
        //  the old one's. The ground from 2 to 4 m keeps most of its light,
        //  and his feet keep a pool.
        const rings = await Promise.all([0.5, 1, 2, 3, 4].map(readRing));
        expect(Math.max(...rings.flat().filter(Number.isFinite))).toBeLessThan(
            1.3,
        );
        const mean = (ratios: number[]) =>
            ratios.reduce((sum, ratio) => sum + ratio, 0) / ratios.length;
        expect(mean(rings.slice(2, 5).flat())).toBeGreaterThan(0.8);
        expect(mean(rings[0])).toBeGreaterThan(0.25);
    });
});

describe("the lantern's light on the pack", () => {
    it("stands out from his coat, to his left and ahead of the glass, about as far as the hand carry held it", async () => {
        const { lightAt } = await import("../../src/lantern/PackLantern");
        //  Out to his left, x below 0, and ahead, -z, of the glass's middle.
        expect(lightAt[0]).toBeLessThan(-0.1);
        expect(lightAt[2]).toBeLessThan(-0.05);
        expect(Math.hypot(lightAt[0], lightAt[2])).toBeGreaterThan(0.35);
    });
});

describe("the carried lantern's glint", () => {
    /** A glass under a carrier, walked once as the last frame's render
     *  walked it, and the carrier moved since. */
    function carry() {
        const carrier = new Group();
        const glass = new Group();
        glass.position.set(0.2, 1.1, 0);
        carrier.add(glass);
        carrier.updateMatrixWorld(true);
        carrier.position.set(5, 0, -90);
        return { carrier, glass };
    }

    it("stands where the glass does this frame while it shows", () => {
        const { glass } = carry();
        const glint = { position: new Vector3(), intensity: 2 };
        placeGlint(glint, glass);
        expect(glint.position.toArray()).toEqual([5.2, 1.1, -90]);
    });

    it("walks no parent of its glass while it has no strength, as all day", () => {
        const { carrier, glass } = carry();
        const walks = vi.spyOn(carrier, "updateMatrix");
        const glint = { position: new Vector3(), intensity: 0 };
        placeGlint(glint, glass);
        expect(walks).not.toHaveBeenCalled();
    });
});
