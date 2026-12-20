// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { Color } from "three";
import { knockoutSeconds } from "../../src/deep/knockout";
import {
    ComeBackPlace,
    createFrameGrade,
    createMuffle,
    easeShare,
    knockoutSaturation,
    muffledHertz,
    NightDown,
    openHertz,
    readComeBackPlace,
    readBagMinutesLeft,
    readDownedScreen,
    readMuffleHertz,
} from "../../src/deep/knockoutRead";

//  The knockout's and the homecoming's read on the player's page: the
//  shares that ease the grade and the muffle in and out, the grade laid
//  over the look's own, the low-pass on the effects bus, and the downed
//  panel's lines.

/** The live grade's fields the frame writes, at a look's values. */
function makeGrading(saturation = 0.06) {
    return {
        saturation,
        nightSaturation: undefined as number | undefined,
        tint: new Color("#ffffff"),
    };
}

describe("the shares", () => {
    it("eases a share toward its target at its own pace each way", () => {
        expect(
            easeShare(0, true, 0.4, { inSeconds: 0.8, outSeconds: 0.4 }),
        ).toBe(0.5);
        expect(
            easeShare(0.5, true, 1, { inSeconds: 0.8, outSeconds: 0.4 }),
        ).toBe(1);
        expect(
            easeShare(1, false, 0.2, { inSeconds: 0.8, outSeconds: 0.4 }),
        ).toBe(0.5);
        expect(
            easeShare(0.1, false, 1, { inSeconds: 0.8, outSeconds: 0.4 }),
        ).toBe(0);
    });
});

describe("the grade over the look's own", () => {
    it("greys the frame as the player goes down and gives the look's back as they stand", () => {
        const grading = makeGrading(0.06);
        const grade = createFrameGrade();
        grade.lay(grading, { down: 1 });
        expect(grading.saturation).toBeCloseTo(knockoutSaturation, 5);
        grade.lay(grading, { down: 0.5 });
        expect(grading.saturation).toBeCloseTo(
            (0.06 + knockoutSaturation) / 2,
            5,
        );
        grade.lay(grading, { down: 0 });
        expect(grading.saturation).toBe(0.06);
        expect(grade.isLaid()).toBe(false);
    });

    it("follows a look that changes while it is laid, such as the hour's", () => {
        const grading = makeGrading(0.06);
        const grade = createFrameGrade();
        grade.lay(grading, { down: 1 });
        //  The night's look mounts and writes its own grade.
        grading.saturation = -0.12;
        grade.lay(grading, { down: 0.5 });
        expect(grading.saturation).toBeCloseTo(
            (-0.12 + knockoutSaturation) / 2,
            5,
        );
        grade.lay(grading, { down: 0 });
        expect(grading.saturation).toBe(-0.12);
    });

    it("greys a look's own night saturation too, and leaves one it never set", () => {
        const grading = makeGrading(0.06);
        grading.nightSaturation = -0.3;
        const grade = createFrameGrade();
        grade.lay(grading, { down: 1 });
        expect(grading.nightSaturation).toBeCloseTo(knockoutSaturation, 5);
        grade.lift(grading);
        expect(grading.nightSaturation).toBe(-0.3);

        const unset = makeGrading(0.06);
        createFrameGrade().lay(unset, { down: 1 });
        expect(unset.nightSaturation).toBeUndefined();
    });

    it("gives the look's grade back whole when lifted, as on an unmount", () => {
        const grading = makeGrading(0.06);
        const grade = createFrameGrade();
        grade.lay(grading, { down: 1 });
        grade.lift(grading);
        expect(grading.saturation).toBe(0.06);
        expect(grading.tint.getHexString()).toBe("ffffff");
    });
});

/** A stand-in for the page's mixer: the effects bus's effects and the
 *  low-pass filters it was handed. */
function makeMixer() {
    const effects = new Set<unknown>();
    const filters: {
        type: string;
        frequency: { value: number; setTargetAtTime: (value: number) => void };
    }[] = [];
    const context = {
        currentTime: 0,
        createBiquadFilter() {
            const filter = {
                type: "",
                frequency: {
                    value: 0,
                    setTargetAtTime(value: number) {
                        filter.frequency.value = value;
                    },
                },
            };
            filters.push(filter);
            return filter;
        },
    };
    const addEffect = vi.fn((effect: unknown) => {
        effects.add(effect);
        return () => effects.delete(effect);
    });
    const mixer = { context, buses: { effects: { addEffect } } };
    return { mixer, effects, filters, addEffect };
}

describe("the muffle", () => {
    it("low-passes the effects bus while down, deeper as the share rises, and takes it off at none", () => {
        const { mixer, effects, filters } = makeMixer();
        const muffle = createMuffle(mixer as never);
        muffle.set(0);
        expect(effects.size).toBe(0);
        muffle.set(1);
        expect(effects.size).toBe(1);
        expect(filters[0].type).toBe("lowpass");
        expect(filters[0].frequency.value).toBeCloseTo(muffledHertz, 3);
        muffle.set(0.5);
        expect(effects.size).toBe(1);
        expect(filters[0].frequency.value).toBeGreaterThan(muffledHertz);
        muffle.set(0);
        expect(effects.size).toBe(0);
    });

    it("takes the low-pass off when disposed, as on an unmount", () => {
        const { mixer, effects } = makeMixer();
        const muffle = createMuffle(mixer as never);
        muffle.set(1);
        muffle.dispose();
        expect(effects.size).toBe(0);
    });

    it("does nothing on a page with no mixer", () => {
        const muffle = createMuffle(null);
        expect(() => {
            muffle.set(1);
            muffle.dispose();
        }).not.toThrow();
    });

    it("runs the cutoff evenly in octaves from open to muffled", () => {
        expect(readMuffleHertz(0)).toBe(openHertz);
        expect(readMuffleHertz(1)).toBeCloseTo(muffledHertz, 3);
        expect(readMuffleHertz(0.5)).toBeCloseTo(
            Math.sqrt(openHertz * muffledHertz),
            3,
        );
    });
});

describe("the downed panel", () => {
    const pine = { x: 8, z: 0 };

    it("names where the player comes back, read from the respawn the rules set", () => {
        expect(readComeBackPlace({ position: { x: 40, z: 2 } }, pine)).toBe(
            ComeBackPlace.Home,
        );
        expect(readComeBackPlace({ position: { x: 8.2, z: 0.1 } }, pine)).toBe(
            ComeBackPlace.Pine,
        );
        //  A blocked home's respawn beside the Pine, a ring off its stand.
        expect(
            readComeBackPlace({ position: { x: pine.x, z: pine.z + 7 } }, pine),
        ).toBe(ComeBackPlace.Pine);
        expect(readComeBackPlace(null, pine)).toBe(ComeBackPlace.Spawn);
    });

    it("reads the screen's parts: the title, the clock, the place, the rescue and the bag", () => {
        expect(
            readDownedScreen({
                downerName: null,
                seconds: 165,
                place: ComeBackPlace.Home,
                bagMinutes: 10,
            }),
        ).toEqual({
            title: "Knocked out",
            downer: null,
            clock: "2:45",
            share: 165 / knockoutSeconds,
            place: "Back at your home lantern",
            rescue: "A friend beside you can get you up",
            bag: "Your cargo lies in a bag where you fell, for 10 more minutes",
            crafts: null,
            canGiveUp: true,
        });
    });

    it("offers no give-up and no touch to a defender fallen outside on a ward night", () => {
        const fallen = readDownedScreen({
            downerName: null,
            seconds: 8,
            place: ComeBackPlace.Home,
            bagMinutes: null,
            isFallen: true,
        });
        expect(fallen.canGiveUp).toBe(false);
        //  Its bar counts the 10 s stand down, not the 180 s knockout.
        expect(fallen.share).toBeCloseTo(0.8, 5);
        expect(fallen.title).toBe("Fallen outside the light");
        expect(fallen.rescue).toBe("You stand at home with half your health");
    });

    it("names the Pine's stand and no cause for a player whose fall stands there", () => {
        const fallen = readDownedScreen({
            downerName: null,
            seconds: 8,
            place: ComeBackPlace.Pine,
            bagMinutes: null,
            isFallen: true,
        });
        expect(fallen.canGiveUp).toBe(false);
        //  A fall in the Pine's fight, or one outside whose home went dark
        //  during the wait: the stand alone is known on the page.
        expect(fallen.title).toBe("Fallen");
        expect(fallen.place).toBe("Back at the Pine");
        expect(fallen.rescue).toBe(
            "You stand at the Pine with half your health",
        );
    });

    it("names the Pine and the start, the downer, and leaves the bag out when none fell", () => {
        const pine = readDownedScreen({
            downerName: "Bo",
            seconds: 60,
            place: ComeBackPlace.Pine,
            bagMinutes: null,
        });
        expect(pine.downer).toBe("by Bo");
        expect(pine.place).toBe("Back at the Pine");
        expect(pine.bag).toBeNull();
        const start = readDownedScreen({
            downerName: null,
            seconds: 5,
            place: ComeBackPlace.Spawn,
            bagMinutes: 1,
        });
        expect(start.clock).toBe("0:05");
        expect(start.place).toBe("Back where newcomers start");
        expect(start.bag).toBe(
            "Your cargo lies in a bag where you fell, for 1 more minute",
        );
        expect(start.crafts).toBeNull();
        //  A knockout that cancelled the craft queue says so, with its bag,
        //  once the bag is gone, and while a home night holds the player.
        const crafts = readDownedScreen({
            downerName: null,
            seconds: 5,
            place: ComeBackPlace.Spawn,
            bagMinutes: 2,
            isQueueCancelled: true,
        });
        expect(crafts.crafts).toBe("Your crafts were cancelled");
        expect(crafts.bag).toBe(
            "Your cargo lies in a bag where you fell, for 2 more minutes",
        );
        expect(
            readDownedScreen({
                downerName: null,
                seconds: 5,
                place: ComeBackPlace.Spawn,
                bagMinutes: null,
                isQueueCancelled: true,
            }).crafts,
        ).toBe("Your crafts were cancelled");
        expect(
            readDownedScreen({
                downerName: null,
                seconds: 5,
                place: ComeBackPlace.Home,
                bagMinutes: 3,
                night: NightDown.Group,
                isQueueCancelled: true,
            }).crafts,
        ).toBe("Your crafts were cancelled");
    });
});

describe("the bag this knockout dropped", () => {
    it("names the whole minutes left of the bag, and none once it is gone", () => {
        expect(readBagMinutesLeft(1_000 + 590, 1_000)).toBe(10);
        expect(readBagMinutesLeft(1_000 + 61, 1_000)).toBe(2);
        expect(readBagMinutesLeft(999, 1_000)).toBeNull();
        expect(readBagMinutesLeft(null, 1_000)).toBeNull();
    });
});
