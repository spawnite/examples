// @vitest-environment node
import { describe, expect, it, onTestFinished, vi } from "vitest";
import type { Entity, World } from "@spawnite/engine/core";
import {
    bruteBreath,
    bruteDeath,
    bruteHurt,
    bruteRoar,
    bruteRumble,
    bruteSlam,
    houndBite,
    houndBreath,
    houndDeath,
    houndGrowl,
    houndSnarl,
    houndYelp,
    wraithBreath,
    wraithDeath,
    wraithGather,
    wraithHurl,
    wraithHurt,
    wraithShriek,
} from "@spawnite/assets/sounds";
import { ShadeKind } from "../../src/night/shades";
import { runnerKind } from "../../src/creatures/kinds";
import {
    admitShadeVoices,
    createShadeVoiceBook,
    findShadeVoiceBook,
    hushShadeVoice,
    mostShadeBreaths,
    mostShadeVoices,
    playArrival,
    readShadeVoiceRecipe,
    readShadeVoiceTally,
    sayShadeVoices,
    shadeVoicePitchSpread,
    readShadeVoiceUrl,
    ShadeVoice,
    voicedKinds,
    type ShadeVoiceAsk,
} from "../../src/creatures/shadeVoices";

//  The creatures' voices on a page: a crowd's few nearest calls, never a
//  breath in a call's place, and nothing past a voice's reach.

//  The one-shots it plays, caught: a game's test has no audio stand-in.
const played = vi.hoisted(
    () =>
        [] as {
            url: string;
            at: unknown;
            options: Record<string, unknown>;
            isStopped: boolean;
        }[],
);
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    playSound: (url: string, options: Record<string, unknown> = {}) => {
        const play = { url, at: options.position, options, isStopped: false };
        played.push(play);
        return {
            stop: () => {
                play.isStopped = true;
            },
            isPlaying: () => !play.isStopped,
        };
    },
    preloadSound: () => undefined,
}));

const listener = { x: 0, y: 0, z: 0 };

it("lets the first arrival sound again when the room clock restarts", () => {
    played.length = 0;
    expect(playArrival([listener], listener, 0.1, 12)).toBe(0.1);
    expect(played).toHaveLength(1);
});

/** An ask of `kind`'s `voice` from `metres` along x, by a creature of its
 *  own. */
function ask(
    kind: ShadeVoiceAsk["kind"],
    voice: ShadeVoice,
    metres: number,
): ShadeVoiceAsk {
    return say(createCreature(), kind, voice, metres);
}

/** An ask of `kind`'s `voice` by `creature`, from `metres` along x. */
function say(
    creature: Entity,
    kind: ShadeVoiceAsk["kind"],
    voice: ShadeVoice,
    metres: number,
): ShadeVoiceAsk {
    return {
        kind,
        voice,
        at: { x: metres, y: 0, z: 0 },
        creature,
        mouth: [0, 1.2, 0],
    };
}

/** A creature's handle, which the book only compares. */
const createCreature = () => ({}) as Entity;

/** The metres each of `asks` stands from the listener, in order. */
const metresOf = (asks: readonly ShadeVoiceAsk[]) => asks.map(({ at }) => at.x);

describe("the voice set", () => {
    it("gives each kind's every voice a file of its own", () => {
        //  A guardian and the warden are bosses on the heavy's rig: their
        //  voices are the heavy's files, pitched down, as a later case holds.
        const urls = voicedKinds
            .filter(
                (kind) =>
                    kind !== ShadeKind.Guardian &&
                    kind !== ShadeKind.Warden &&
                    kind !== runnerKind,
            )
            .flatMap((kind) =>
                Object.values(ShadeVoice)
                    //  A shrug is its wind-up's gasp again, as the next
                    //  case holds.
                    .filter((voice) => voice !== ShadeVoice.Shrug)
                    .map((voice) => readShadeVoiceUrl(kind, voice)),
            );
        expect(new Set(urls).size).toBe(urls.length);
    });

    it("gasps a shrug with each kind's wind-up file, as it carries", () => {
        for (const kind of voicedKinds) {
            const windUp = readShadeVoiceRecipe(kind, ShadeVoice.WindUp);
            expect(readShadeVoiceRecipe(kind, ShadeVoice.Shrug)).toEqual(
                windUp,
            );
        }
    });

    it.each([ShadeKind.Guardian, ShadeKind.Warden] as const)(
        "voices the %s with the heavy's files, pitched down",
        (kind) => {
            for (const voice of Object.values(ShadeVoice)) {
                const heavy = readShadeVoiceRecipe(ShadeKind.Breaker, voice);
                const boss = readShadeVoiceRecipe(kind, voice);
                expect(boss.url).toBe(heavy.url);
                expect(boss.pitch).toBeLessThan(heavy.pitch);
            }
        },
    );

    it("voices the warden lower than a guardian, as it stands taller", () => {
        for (const voice of Object.values(ShadeVoice))
            expect(
                readShadeVoiceRecipe(ShadeKind.Warden, voice).pitch,
            ).toBeLessThan(
                readShadeVoiceRecipe(ShadeKind.Guardian, voice).pitch,
            );
    });

    //  The runner calls in a voice no other kind does, higher and shorter
    //  than the common's roar, so a player hears "runner" before seeing
    //  it; its other voices are the common's, pitched up for its lean
    //  body.
    it("gives the runner a call of its own, pitched apart from every other kind's", () => {
        const call = readShadeVoiceRecipe(runnerKind, ShadeVoice.Notice);
        const common = readShadeVoiceRecipe(ShadeKind.Shade, ShadeVoice.Notice);
        expect(call.url).not.toBe(common.url);
        expect(call.seconds / call.pitch).toBeLessThan(
            common.seconds / common.pitch,
        );
        for (const kind of voicedKinds) {
            if (kind === runnerKind) continue;
            const other = readShadeVoiceRecipe(kind, ShadeVoice.Notice);
            expect(other.url === call.url && other.pitch === call.pitch).toBe(
                false,
            );
        }
        for (const voice of Object.values(ShadeVoice)) {
            if (voice === ShadeVoice.Notice) continue;
            const runner = readShadeVoiceRecipe(runnerKind, voice);
            expect(runner.url).toBe(readShadeVoiceUrl(ShadeKind.Shade, voice));
            expect(runner.pitch).toBeGreaterThan(1);
        }
    });

    it("never plays the asset library's hound, wraith or brute voices for an Ashen", () => {
        const beasts = new Set([
            houndBite,
            houndBreath,
            houndDeath,
            houndGrowl,
            houndSnarl,
            houndYelp,
            wraithBreath,
            wraithDeath,
            wraithGather,
            wraithHurl,
            wraithHurt,
            wraithShriek,
            bruteBreath,
            bruteDeath,
            bruteHurt,
            bruteRoar,
            bruteRumble,
            bruteSlam,
        ]);
        for (const kind of voicedKinds)
            for (const voice of Object.values(ShadeVoice))
                expect(beasts).not.toContain(readShadeVoiceUrl(kind, voice));
    });

    it("lets a call carry farther than a breath, and a death farthest", () => {
        for (const kind of voicedKinds) {
            const reach = (voice: ShadeVoice) =>
                readShadeVoiceRecipe(kind, voice).reachMetres;
            expect(reach(ShadeVoice.Notice)).toBeGreaterThan(
                reach(ShadeVoice.Breath),
            );
            for (const voice of Object.values(ShadeVoice))
                expect(reach(ShadeVoice.Death)).toBeGreaterThanOrEqual(
                    reach(voice),
                );
        }
    });
});

describe("admitShadeVoices", () => {
    it("carries a common's breath farther than a runner's", () => {
        const breath = (kind: ShadeVoiceAsk["kind"], at: number) =>
            ask(kind, ShadeVoice.Breath, at);
        const near = breath(ShadeKind.Shade, 19);
        expect(
            admitShadeVoices(
                createShadeVoiceBook(),
                [breath(runnerKind, 15), near, breath(ShadeKind.Shade, 20)],
                listener,
                0,
            ),
        ).toEqual([near]);
    });

    it("takes one common hurt at a time and rests each mouth for 1.8 s", () => {
        const book = createShadeVoiceBook();
        const near = ask(ShadeKind.Shade, ShadeVoice.Hurt, 3);
        const far = ask(ShadeKind.Shade, ShadeVoice.Hurt, 7);
        const hear = (now: number, ...calls: ShadeVoiceAsk[]) =>
            admitShadeVoices(book, calls, listener, now);
        expect(hear(0, far, near)).toEqual([near]);
        expect(hear(0.2, far)).toEqual([]);
        expect(hear(0.8, near, far)).toEqual([far]);
        expect(hear(1.6, near)).toEqual([]);
        expect(hear(1.8, near)).toEqual([near]);
    });

    it("sounds a crowd's nearest calls, up to the cap", () => {
        const book = createShadeVoiceBook();
        const asks = [
            ask(ShadeKind.Shade, ShadeVoice.Notice, 3),
            ask(ShadeKind.Caster, ShadeVoice.Notice, 1),
            ask(ShadeKind.Breaker, ShadeVoice.Notice, 2),
            ask(ShadeKind.Shade, ShadeVoice.Blow, 4),
            ask(ShadeKind.Caster, ShadeVoice.Blow, 5),
            ask(ShadeKind.Breaker, ShadeVoice.Blow, 8),
            ask(ShadeKind.Shade, ShadeVoice.Death, 6),
            ask(ShadeKind.Caster, ShadeVoice.Death, 7),
        ];
        const admitted = admitShadeVoices(book, asks, listener, 10);
        expect(mostShadeVoices).toBe(6);
        expect(metresOf(admitted)).toEqual([1, 2, 3, 4, 5, 6]);
    });

    it("turns a voice away while the cap still sounds, and takes one as one ends", () => {
        const book = createShadeVoiceBook();
        const calls = [1, 2, 3, 4, 5, 6].map((metres, index) =>
            ask(
                voicedKinds[index % 3] ?? ShadeKind.Shade,
                index < 3 ? ShadeVoice.Notice : ShadeVoice.Death,
                metres,
            ),
        );
        expect(admitShadeVoices(book, calls, listener, 10)).toHaveLength(6);
        const late = [ask(ShadeKind.Shade, ShadeVoice.Blow, 0.5)];
        expect(admitShadeVoices(book, late, listener, 10.1)).toEqual([]);
        //  Past the longest of them, every voice has ended.
        expect(admitShadeVoices(book, late, listener, 20)).toHaveLength(1);
    });

    it("sounds a thrower's shrug while its wind-up's gasps fill their two places", () => {
        const book = createShadeVoiceBook();
        const gasp = [ask(ShadeKind.Caster, ShadeVoice.WindUp, 3)];
        expect(admitShadeVoices(book, gasp, listener, 10)).toHaveLength(1);
        expect(admitShadeVoices(book, gasp, listener, 10.1)).toHaveLength(1);
        const shrug = [ask(ShadeKind.Caster, ShadeVoice.Shrug, 3)];
        expect(admitShadeVoices(book, shrug, listener, 10.2)).toHaveLength(1);
        //  A burst of pellets is one gasp, as it is one cry.
        expect(admitShadeVoices(book, shrug, listener, 10.25)).toEqual([]);
        expect(admitShadeVoices(book, shrug, listener, 10.6)).toHaveLength(1);
    });

    it("sounds two of one kind's voice at once at most", () => {
        const book = createShadeVoiceBook();
        const notices = [1, 2, 3].map((metres) =>
            ask(ShadeKind.Shade, ShadeVoice.Notice, metres),
        );
        expect(metresOf(admitShadeVoices(book, notices, listener, 10))).toEqual(
            [1, 2],
        );
    });

    it("sounds three breaths at most, and never a breath in a call's place", () => {
        const book = createShadeVoiceBook();
        const breaths = [
            ask(ShadeKind.Shade, ShadeVoice.Breath, 1),
            ask(ShadeKind.Caster, ShadeVoice.Breath, 2),
            ask(ShadeKind.Breaker, ShadeVoice.Breath, 3),
            ask(ShadeKind.Shade, ShadeVoice.Breath, 4),
        ];
        expect(mostShadeBreaths).toBe(3);
        expect(metresOf(admitShadeVoices(book, breaths, listener, 10))).toEqual(
            [1, 2, 3],
        );
        //  A call still sounds while the breaths do.
        expect(
            admitShadeVoices(
                book,
                [ask(ShadeKind.Shade, ShadeVoice.Notice, 9)],
                listener,
                10,
            ),
        ).toHaveLength(1);
        //  Calls come first, however near a breath stands.
        const crowd = createShadeVoiceBook();
        const asks = [
            ask(ShadeKind.Shade, ShadeVoice.Breath, 0.5),
            ...[10, 11, 12, 13, 14, 15].map((metres, index) =>
                ask(
                    voicedKinds[index % 3] ?? ShadeKind.Shade,
                    index < 3 ? ShadeVoice.Hurt : ShadeVoice.Death,
                    metres,
                ),
            ),
        ];
        expect(metresOf(admitShadeVoices(crowd, asks, listener, 10))).toEqual([
            10, 11, 12, 13, 14, 15,
        ]);
    });

    it("says nothing past a voice's reach", () => {
        const book = createShadeVoiceBook();
        const breathReach = readShadeVoiceRecipe(
            ShadeKind.Shade,
            ShadeVoice.Breath,
        ).reachMetres;
        const far = breathReach + 1;
        expect(
            admitShadeVoices(
                book,
                [
                    ask(ShadeKind.Shade, ShadeVoice.Breath, far),
                    ask(ShadeKind.Shade, ShadeVoice.Death, far),
                ],
                listener,
                10,
            ).map(({ voice }) => voice),
        ).toEqual([ShadeVoice.Death]);
    });

    it("tallies what each kind said and what the cap turned away, for the tools", () => {
        const book = createShadeVoiceBook();
        admitShadeVoices(
            book,
            [1, 2, 3].map((metres) =>
                ask(ShadeKind.Shade, ShadeVoice.Notice, metres),
            ),
            listener,
            10,
        );
        expect(readShadeVoiceTally(book, ShadeKind.Shade)).toEqual({
            said: { [ShadeVoice.Notice]: 2 },
            turnedAway: { [ShadeVoice.Notice]: 1 },
        });
        expect(readShadeVoiceTally(book, ShadeKind.Caster)).toEqual({
            said: {},
            turnedAway: {},
        });
    });

    it("holds a voice's place for as long as its slowest pitch plays it", () => {
        const book = createShadeVoiceBook();
        const deaths = [1, 2].map((metres) =>
            ask(ShadeKind.Shade, ShadeVoice.Death, metres),
        );
        admitShadeVoices(book, deaths, listener, 10);
        const { seconds, pitch } = readShadeVoiceRecipe(
            ShadeKind.Shade,
            ShadeVoice.Death,
        );
        const slowest = seconds / (pitch * (1 - shadeVoicePitchSpread));
        const third = [ask(ShadeKind.Shade, ShadeVoice.Death, 3)];
        expect(
            admitShadeVoices(book, third, listener, 10 + seconds + 0.01),
        ).toEqual([]);
        expect(
            admitShadeVoices(book, third, listener, 10 + slowest + 0.01),
        ).toHaveLength(1);
    });
});

describe("sayShadeVoices", () => {
    it("ranks every herd's asks of one frame together before the cap", async () => {
        played.length = 0;
        const world = {} as World;
        const nearBreather = createCreature();
        const farBreather = createCreature();
        //  The common Ashen's herd asks first: far calls and near breaths.
        sayShadeVoices(
            world,
            [
                ask(ShadeKind.Shade, ShadeVoice.Notice, 30),
                ask(ShadeKind.Shade, ShadeVoice.Notice, 31),
                ask(ShadeKind.Shade, ShadeVoice.Death, 40),
                ask(ShadeKind.Shade, ShadeVoice.Death, 41),
                say(nearBreather, ShadeKind.Shade, ShadeVoice.Breath, 5),
                say(farBreather, ShadeKind.Shade, ShadeVoice.Breath, 6),
            ],
            listener,
        );
        //  The caster's herd asks after it, in the same frame, from 1 m.
        sayShadeVoices(
            world,
            [ask(ShadeKind.Caster, ShadeVoice.Notice, 1)],
            listener,
        );
        await Promise.resolve();
        expect(played.map(({ url }) => url)).toContain(
            readShadeVoiceUrl(ShadeKind.Caster, ShadeVoice.Notice),
        );
        expect(played).toHaveLength(mostShadeVoices);
        //  A breath gave way to it, the farther of the two.
        const breathers = played.map(({ options }) => options.entity);
        expect(breathers).toContain(nearBreather);
        expect(breathers).not.toContain(farBreather);
    });
});

describe("one voice for each creature", () => {
    /** Plays `asks` on `world`'s page as one frame's. */
    const playFrame = async (world: World, asks: ShadeVoiceAsk[]) => {
        sayShadeVoices(world, asks, listener);
        await Promise.resolve();
    };

    it("cuts a creature's voice off with one as weighty or weightier, and gives its place to it", async () => {
        played.length = 0;
        const world = {} as World;
        const shade = createCreature();
        await playFrame(world, [
            say(shade, ShadeKind.Shade, ShadeVoice.Notice, 3),
        ]);
        await playFrame(world, [
            say(shade, ShadeKind.Shade, ShadeVoice.Hurt, 3),
        ]);
        const [call, hurt] = played;
        expect(call?.isStopped).toBe(true);
        expect(hurt?.isStopped).toBe(false);
        expect(findShadeVoiceBook(world).sounding).toHaveLength(1);
    });

    it("turns a lighter voice away while its creature says a weightier one", () => {
        const book = createShadeVoiceBook();
        const shade = createCreature();
        expect(
            admitShadeVoices(
                book,
                [say(shade, ShadeKind.Shade, ShadeVoice.Hurt, 3)],
                listener,
                10,
            ),
        ).toHaveLength(1);
        expect(
            admitShadeVoices(
                book,
                [say(shade, ShadeKind.Shade, ShadeVoice.Breath, 3)],
                listener,
                10.1,
            ),
        ).toEqual([]);
        expect(readShadeVoiceTally(book, ShadeKind.Shade).turnedAway).toEqual({
            [ShadeVoice.Breath]: 1,
        });
    });

    it("gasps a thrower's shrug over its wind-up by cutting the wind-up off", async () => {
        played.length = 0;
        const world = {} as World;
        const thrower = createCreature();
        await playFrame(world, [
            say(thrower, ShadeKind.Caster, ShadeVoice.WindUp, 3),
        ]);
        await playFrame(world, [
            say(thrower, ShadeKind.Caster, ShadeVoice.Shrug, 3),
        ]);
        const [windUp, shrug] = played;
        expect(windUp?.isStopped).toBe(true);
        expect(shrug?.url).toBe(windUp?.url);
        expect(shrug?.isStopped).toBe(false);
    });

    it("lets a pack's every creature keep its own voice", async () => {
        played.length = 0;
        const world = {} as World;
        const near = createCreature();
        const far = createCreature();
        await playFrame(world, [
            say(near, ShadeKind.Shade, ShadeVoice.Notice, 2),
            say(far, ShadeKind.Shade, ShadeVoice.Notice, 6),
        ]);
        //  The far one's hurt cuts its own call, never the nearest's.
        await playFrame(world, [say(far, ShadeKind.Shade, ShadeVoice.Hurt, 6)]);
        const [nearCall, farCall, farHurt] = played;
        expect(nearCall?.options.entity).toBe(near);
        expect(farCall?.options.entity).toBe(far);
        expect(farHurt?.options.entity).toBe(far);
        expect(nearCall?.isStopped).toBe(false);
        expect(farCall?.isStopped).toBe(true);
    });

    it("follows its creature from its mouth, and cries its death from where it fell", async () => {
        played.length = 0;
        const world = {} as World;
        const shade = createCreature();
        await playFrame(world, [
            say(shade, ShadeKind.Shade, ShadeVoice.Notice, 3),
        ]);
        await playFrame(world, [
            say(shade, ShadeKind.Shade, ShadeVoice.Death, 4),
        ]);
        const [call, death] = played;
        expect(call?.options).toMatchObject({
            entity: shade,
            position: [0, 1.2, 0],
            stopWithEntity: true,
        });
        expect(call?.options.concurrency).toBeDefined();
        //  Its death cuts its call and sounds at the point, following
        //  nothing, since the creature is gone by the time it is heard.
        expect(call?.isStopped).toBe(true);
        expect(death?.options.entity).toBeUndefined();
        expect(death?.options.concurrency).toBeUndefined();
        expect(death?.options.position).toEqual({ x: 4, y: 0, z: 0 });
    });

    it("hushes a creature's voice and gives its place back, and leaves another's", async () => {
        played.length = 0;
        const world = {} as World;
        const struck = createCreature();
        const other = createCreature();
        await playFrame(world, [
            say(struck, ShadeKind.Shade, ShadeVoice.Breath, 2),
            say(other, ShadeKind.Shade, ShadeVoice.Breath, 3),
        ]);
        hushShadeVoice(world, struck);
        const [hushed, kept] = played;
        expect(hushed?.isStopped).toBe(true);
        expect(kept?.isStopped).toBe(false);
        expect(findShadeVoiceBook(world).sounding).toHaveLength(1);
        //  A second hush, with nothing said, does nothing.
        hushShadeVoice(world, struck);
        expect(findShadeVoiceBook(world).sounding).toHaveLength(1);
    });

    it("stops a creature's voice on a hurt or a death the cap turns away", () => {
        const book = createShadeVoiceBook();
        const [first, second, caller] = [
            createCreature(),
            createCreature(),
            createCreature(),
        ];
        const stopped: string[] = [];
        /** Admits `asks` at `now`, giving each its instance as a play does. */
        const admit = (asks: ShadeVoiceAsk[], now: number) => {
            const taken = admitShadeVoices(book, asks, listener, now);
            for (const sounding of book.sounding)
                sounding.instance ??= {
                    stop: () => stopped.push(sounding.key),
                    isPlaying: () => true,
                };
            return taken;
        };
        admit(
            [
                say(first, ShadeKind.Caster, ShadeVoice.WindUp, 3),
                say(second, ShadeKind.Caster, ShadeVoice.WindUp, 4),
            ],
            10,
        );
        //  Two throwers' casts break within the hurt's gap: the second cry
        //  is turned away, and its wind-up stops all the same.
        expect(
            admit([say(first, ShadeKind.Caster, ShadeVoice.Hurt, 3)], 10.1),
        ).toHaveLength(1);
        expect(
            admit([say(second, ShadeKind.Caster, ShadeVoice.Hurt, 4)], 10.12),
        ).toEqual([]);
        expect(stopped).toEqual([
            `${ShadeKind.Caster}:${ShadeVoice.WindUp}`,
            `${ShadeKind.Caster}:${ShadeVoice.WindUp}`,
        ]);
        //  Two death cries of a kind already sound: a calling shade's death
        //  is turned away, and its call stops with it.
        admit([say(caller, ShadeKind.Shade, ShadeVoice.Notice, 5)], 20);
        admit(
            [
                ask(ShadeKind.Shade, ShadeVoice.Death, 6),
                ask(ShadeKind.Shade, ShadeVoice.Death, 7),
            ],
            20,
        );
        stopped.length = 0;
        expect(
            admit([say(caller, ShadeKind.Shade, ShadeVoice.Death, 5)], 20.1),
        ).toEqual([]);
        expect(stopped).toEqual([`${ShadeKind.Shade}:${ShadeVoice.Notice}`]);
    });

    it("gives a voice's place back once the engine ends it, and keeps one that waits", () => {
        const book = createShadeVoiceBook();
        const notices = [3, 4].map((metres) =>
            ask(ShadeKind.Shade, ShadeVoice.Notice, metres),
        );
        admitShadeVoices(book, notices, listener, 10);
        const [ran, waits] = book.sounding;
        if (!ran || !waits) throw new Error("The calls did not sound.");
        //  One ran past its reach and the engine stopped it; the other
        //  still loads its file.
        ran.instance = { stop: () => undefined, isPlaying: () => false };
        waits.instance = { stop: () => undefined, isPlaying: () => true };
        const third = [ask(ShadeKind.Shade, ShadeVoice.Notice, 5)];
        expect(admitShadeVoices(book, third, listener, 10.1)).toHaveLength(1);
        expect(
            admitShadeVoices(
                book,
                [ask(ShadeKind.Shade, ShadeVoice.Notice, 6)],
                listener,
                10.2,
            ),
        ).toEqual([]);
        //  Long past its length, the call that still loads keeps its place,
        //  so its creature's next voice can still stop it.
        expect(
            admitShadeVoices(
                book,
                [ask(ShadeKind.Shade, ShadeVoice.Notice, 6)],
                listener,
                30,
            ),
        ).toHaveLength(1);
        expect(book.sounding).toContain(waits);
    });

    it("leaves a creature's hurt sounding through a second hurt inside the pellets' gap", async () => {
        played.length = 0;
        const world = {} as World;
        const shade = createCreature();
        //  The page's clock, held so the second hurt lands 20 ms after
        //  the first, inside the 80 ms gap, however the test runs.
        const clock = vi.spyOn(performance, "now").mockReturnValue(10_000);
        onTestFinished(() => clock.mockRestore());
        await playFrame(world, [
            say(shade, ShadeKind.Shade, ShadeVoice.Hurt, 3),
        ]);
        clock.mockReturnValue(10_020);
        await playFrame(world, [
            say(shade, ShadeKind.Shade, ShadeVoice.Hurt, 3),
        ]);
        const [first, ...more] = played;
        expect(more).toEqual([]);
        expect(first?.isStopped).toBe(false);
    });
});
