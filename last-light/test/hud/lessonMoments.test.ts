// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    it as worldIt,
    joinPage,
    setWorldRole,
    WorldRole,
} from "@spawnite/engine/testing";
import {
    addOrSetTrait,
    addTrait,
    ChaseTrait,
    DownedTrait,
    dealDamage,
    destroy,
    readGameSeconds,
    readPlayerId,
    readUnixSeconds,
    requireAuthority,
    setTrait,
    spawn,
    teleport,
    type Entity,
} from "@spawnite/engine/core";
import { CastingTrait } from "@spawnite/engine/abilities";
import { PieceTrait } from "@spawnite/engine/building";
import { addItem } from "@spawnite/engine/inventory";
import { addToPurse, bankIntoPurse } from "../../src/gathering/purse";
import { Material } from "../../src/gathering/resources";
import { Vector3 } from "three";
import { GroupTrait } from "../../src/group/group";
import { HomePiece } from "../../src/home/pieces";
import {
    biterWarnLeadSeconds,
    isBiterIncoming,
    isBiterNear,
    readLessonMoments,
    type CountLessons,
    type HeldGun,
    type KindRoles,
} from "../../src/hud/lessonMoments";
import { Lesson } from "../../src/hud/lessons";
import {
    burntCamps,
    LandmarkSitesTrait,
    type LandmarkSite,
} from "../../src/landmarks/sites";
import { LanternTrait } from "../../src/lantern/lantern";
import { ShadeKind, ShadeTrait } from "../../src/night/shades";
import { LanternPieceTrait } from "../../src/lantern/save";
import { SiegeShadeTrait, SiegeStage, SiegeTrait } from "../../src/night/siege";
import { readStreamPace } from "../../src/night/stream";
import {
    firstNightLevel,
    readNightRowFor,
    startingKnobs,
} from "../../src/night/table";
import { CombatMarkTrait } from "../../src/pvp/combatMark";
import { craftedRoundItems, RoundKind, WeaponId } from "../../src/weapons/arms";
import { GunFamily } from "../../src/weapons/gunFamily";
import { spawnTestLantern } from "../group/fixtures";
import { joinKeeper } from "../join";
import { openNight } from "../night/scene";

//  The moments by day and of the player's own body: the gun, the hurt, the
//  light, the kiln and the levels. The night's own creatures' moments are
//  the line's test's.

const timeout = 30_000;
const noGun: HeldGun = { drawn: null, loaded: undefined };
const revolver: HeldGun = { drawn: WeaponId.Revolver, loaded: 6 };

/** A player in their level-`level` home's light, their moments read there. */
async function joinAtHome(level: 1 | 2 | 3 | 4 | 7 = 1) {
    const night = await openNight({ second: 300, lanterns: [[80, 80]] });
    const { world } = night;
    const { player, character } = joinKeeper(world, { name: "ada" });
    const authority = requireAuthority(world);
    const playerId = readPlayerId(player);
    const home = spawnTestLantern(world, {
        leader: playerId,
        level,
        position: [0, 0, 0],
    });
    night.step(1);
    let siege: Entity | null = null;
    return {
        world,
        authority,
        player,
        character,
        home,
        playerId,
        step: (seconds: number) => night.step(seconds),
        hurt() {
            dealDamage(authority, character, { amount: 30 });
            night.step(1 / 60);
        },
        /** Puts the player there with no step between, so a night they are
         *  not on sets them out of nothing. */
        put(x: number, z: number) {
            teleport(authority, character, {
                position: new Vector3(x, 0, z),
                keepVelocity: false,
            });
        },
        standAt(x: number, z: number) {
            this.put(x, z);
            night.step(0.5);
        },
        /** Rings the night of `lantern`, the player's home by default. */
        startNight(lantern: Entity = home) {
            siege = spawn(authority, {
                traits: [
                    SiegeTrait({
                        lantern,
                        level: 2,
                        stage: SiegeStage.Wave,
                        //  Past this test's end.
                        stageEndAtSeconds: 1e9,
                    }),
                ],
            });
            night.step(0.2);
        },
        readSiege: () => siege,
        /** The moments with `gun` drawn, `taught` known, and `planted` as
         *  the player's home, theirs by default. */
        read: (
            gun: HeldGun = noGun,
            taught: readonly Lesson[] = [],
            planted: Entity | null = home,
        ) =>
            readLessonMoments(
                world,
                {
                    player,
                    character,
                    group:
                        home.get(LanternTrait)?.group?.get(GroupTrait) ?? null,
                    home: planted,
                    siege,
                    gun,
                },
                new Set(taught),
            ),
    };
}

//  The guard the kinds' lines rest on: a kind the game gains, or a count
//  the night's table gains, fails the typecheck until it has its role and
//  its line. Each line below is a mapping missing one, which the typecheck
//  refuses.
// @ts-expect-error: a kind with no role
export const missingRole: KindRoles = { [ShadeKind.Shade]: "hunter" };
// @ts-expect-error: a count with no line
export const missingLine: CountLessons = { runners: Lesson.Runner };

describe("a lesson's moment", () => {
    it(
        "tells the bank to a player carrying embers in their home's light who never banked, never past it or in a night",
        { timeout },
        async () => {
            const scene = await joinAtHome();
            scene.standAt(0, 3);
            expect(scene.read()).toEqual([]);
            addItem(scene.authority, scene.character, {
                item: Material.Ember,
                count: 4,
            });
            expect(scene.read()).toEqual([Lesson.Bank]);
            expect(scene.read(noGun, [Lesson.Bank])).toEqual([]);
            scene.standAt(60, 0);
            expect(scene.read()).toEqual([]);
            scene.standAt(0, 3);
            scene.startNight();
            expect(scene.read()).not.toContain(Lesson.Bank);
        },
    );

    it(
        "tells no bank to a player who has banked before, though a night's pay fills the purse",
        { timeout },
        async () => {
            const scene = await joinAtHome();
            scene.standAt(0, 3);
            addItem(scene.authority, scene.character, {
                item: Material.Ember,
                count: 4,
            });
            addToPurse(scene.authority, scene.player, 20);
            expect(scene.read()).toEqual([Lesson.Bank]);
            bankIntoPurse(scene.authority, scene.player, 2);
            expect(scene.read()).toEqual([]);
        },
    );

    it(
        "tells the walk before the player's home stands, never past it, in their own night or knocked out",
        { timeout },
        async () => {
            const scene = await joinAtHome();
            scene.standAt(40, 0);
            expect(scene.read(noGun, [], null)).toEqual([Lesson.Move]);
            expect(scene.read(noGun, [Lesson.Move], null)).toEqual([]);
            expect(scene.read()).toEqual([]);
            scene.startNight();
            expect(scene.read(noGun, [], null)).not.toContain(Lesson.Move);
        },
    );

    it(
        "tells nothing of the walk to a knocked-out player",
        { timeout },
        async () => {
            const scene = await joinAtHome();
            addTrait(scene.authority, scene.character, DownedTrait);
            expect(scene.read(noGun, [], null)).toEqual([]);
        },
    );

    it(
        "tells the light's heal to a hurt player near a light by day, never inside it, far from one or in a night",
        { timeout },
        async () => {
            const scene = await joinAtHome();
            scene.standAt(0, 3);
            scene.hurt();
            expect(scene.read()).toEqual([]);
            scene.standAt(25, 0);
            expect(scene.read()).toEqual([Lesson.LightHeals]);
            scene.standAt(60, 0);
            expect(scene.read()).toEqual([]);
            scene.standAt(25, 0);
            scene.startNight();
            expect(scene.read()).not.toContain(Lesson.LightHeals);
        },
    );

    it(
        "tells the flame-biter's line as the night's first flame-biter comes, and not for a hunter or a runner",
        { timeout },
        async () => {
            const scene = await joinAtHome();
            scene.startNight();
            const spawnCreature = (record: {
                isRunner?: boolean;
                isFlameBiter?: boolean;
            }) =>
                spawn(scene.authority, {
                    position: [8, 0, 0],
                    traits: [
                        ShadeTrait({ kind: ShadeKind.Shade }),
                        SiegeShadeTrait({
                            siege: scene.readSiege(),
                            ...record,
                        }),
                        ChaseTrait({ target: scene.home }),
                    ],
                });
            scene.put(0, 2);
            spawnCreature({});
            spawnCreature({ isRunner: true });
            expect(scene.read()).not.toContain(Lesson.FlameBiter);
            spawnCreature({ isFlameBiter: true });
            expect(scene.read()).toContain(Lesson.FlameBiter);
        },
    );

    it(
        "warns of the flame-biter within its lead window before it spawns, never at wave open or in a gap",
        { timeout },
        async () => {
            const scene = await joinAtHome();
            scene.startNight();
            const siege = scene.readSiege();
            const record = siege?.get(SiegeTrait);
            if (!siege || !record) throw new Error("No night.");
            const now = readGameSeconds(scene.world);
            expect(scene.read()).not.toContain(Lesson.FlameBiter);
            //  Wave opens with hunters still ahead of the threat share: no warning.
            setTrait(scene.authority, siege, SiegeTrait, {
                ...record,
                stage: SiegeStage.Wave,
                huntersPlanned: 6,
                shadesLeft: 4,
                bitersLeft: 1,
                threatsPlanned: 1,
                alive: 2,
                aliveCap: 3,
                releaseAtSeconds: now + 1,
                threatAtSeconds: -1,
            });
            expect(scene.read()).not.toContain(Lesson.FlameBiter);
            //  Threat share is due (4 of 6 hunters out, past threatFrom 0.6),
            //  but release is still past the lead window.
            setTrait(scene.authority, siege, SiegeTrait, {
                ...record,
                stage: SiegeStage.Wave,
                huntersPlanned: 6,
                shadesLeft: 2,
                bitersLeft: 1,
                threatsPlanned: 1,
                alive: 2,
                aliveCap: 3,
                releaseAtSeconds: now + biterWarnLeadSeconds + 1,
                threatAtSeconds: -1,
            });
            expect(scene.read()).not.toContain(Lesson.FlameBiter);
            //  Within the lead window before the biter spawns: warning fires.
            setTrait(scene.authority, siege, SiegeTrait, {
                ...record,
                stage: SiegeStage.Wave,
                huntersPlanned: 6,
                shadesLeft: 2,
                bitersLeft: 1,
                threatsPlanned: 1,
                alive: 2,
                aliveCap: 3,
                releaseAtSeconds: now + biterWarnLeadSeconds - 0.2,
                threatAtSeconds: -1,
            });
            expect(scene.read()).toContain(Lesson.FlameBiter);
            //  Between waves, nothing is coming yet.
            setTrait(scene.authority, siege, SiegeTrait, {
                ...record,
                stage: SiegeStage.Gap,
                huntersPlanned: 6,
                shadesLeft: 2,
                bitersLeft: 1,
                threatsPlanned: 1,
                alive: 2,
                aliveCap: 3,
                releaseAtSeconds: now + 1,
                threatAtSeconds: -1,
            });
            expect(scene.read()).not.toContain(Lesson.FlameBiter);
        },
    );

    it("projects short-cadence party releases and gates on cap, elites, falling bodies and retry clock", () => {
        const soloPace = readStreamPace(1, startingKnobs, 2, { wave: 2 });
        const base = {
            stage: SiegeStage.Wave,
            bitersLeft: 1,
            breakersLeft: 0,
            castersLeft: 0,
            runnersLeft: 0,
            runnersPlanned: 0,
            huntersPlanned: 6,
            shadesLeft: 2,
            threatsPlanned: 1,
            aliveCap: 3,
            eliteCap: 1,
            releaseAtSeconds: 20,
            threatAtSeconds: -1,
            spawnAtSeconds: 0,
            isCapHeld: false,
        };
        const soloAt = (
            nowSeconds: number,
            overrides: { living?: number; elites?: number } = {},
        ) => ({
            nowSeconds,
            living: overrides.living ?? 2,
            elites: overrides.elites ?? 0,
            pace: soloPace,
        });
        expect(
            isBiterIncoming(base, soloAt(20 - biterWarnLeadSeconds - 0.1)),
        ).toBe(false);
        expect(isBiterIncoming(base, soloAt(20 - biterWarnLeadSeconds))).toBe(
            true,
        );
        //  Alive cap full: biter waits for an unpredictable kill.
        expect(isBiterIncoming(base, soloAt(19, { living: 3 }))).toBe(false);
        //  Blocked spawn retry delays the release past the lead window.
        expect(
            isBiterIncoming({ ...base, spawnAtSeconds: 24.5 }, soloAt(19.5)),
        ).toBe(false);
        //  Threat gap holds the biter past the lead window.
        expect(
            isBiterIncoming({ ...base, threatAtSeconds: 25 }, soloAt(19)),
        ).toBe(false);
        expect(
            isBiterIncoming({ ...base, threatAtSeconds: 21 }, soloAt(19.5)),
        ).toBe(true);
        //  Two-clock advance on a nearly empty queue (no hunters left, both
        //  releaseAtSeconds and threatAtSeconds ahead within the horizon).
        expect(
            isBiterIncoming(
                {
                    ...base,
                    shadesLeft: 0,
                    releaseAtSeconds: 100.8,
                    threatAtSeconds: 102,
                },
                soloAt(100),
            ),
        ).toBe(true);
        //  Held gap with an intervening caster ahead of a second biter:
        //  `markPlaceFreed` moves the clock to 114 on the caster release at
        //  114, placing the biter at 114 + 4 = 118 (not 104 + 4 = 108).
        const heldGapCaster = {
            ...base,
            huntersPlanned: 6,
            shadesLeft: 0,
            castersLeft: 1,
            bitersLeft: 1,
            threatsPlanned: 3,
            aliveCap: 3,
            eliteCap: 1,
            releaseAtSeconds: 104,
            threatAtSeconds: 114,
            isCapHeld: true,
        };
        const standardSoloPace = {
            opening: 2,
            cadenceSeconds: 4,
            threatGapSeconds: 14,
        };
        //  Before the caster releases at 114, the biter is still 5.5 s away.
        expect(
            isBiterIncoming(heldGapCaster, {
                nowSeconds: 112.5,
                living: 1,
                elites: 0,
                pace: standardSoloPace,
            }),
        ).toBe(false);
        //  If the caster itself is delayed to 116, releasing it resets the
        //  held clock to 116 and pushes the biter a cadence on, to 121, past
        //  the 120 horizon.
        expect(
            isBiterIncoming(heldGapCaster, {
                nowSeconds: 116,
                living: 1,
                elites: 0,
                pace: { ...standardSoloPace, cadenceSeconds: 5 },
            }),
        ).toBe(false);
        //  Once the caster released on time at 114 (`releaseAtSeconds: 118`,
        //  `isCapHeld: false`), the biter reaches its lead's boundary at 114.
        expect(
            isBiterIncoming(
                {
                    ...heldGapCaster,
                    castersLeft: 0,
                    releaseAtSeconds: 118,
                    isCapHeld: false,
                },
                {
                    nowSeconds: 118 - biterWarnLeadSeconds,
                    living: 2,
                    elites: 1,
                    pace: standardSoloPace,
                },
            ),
        ).toBe(true);
        //  Small wave with a short cadence where one hunter and the biter
        //  both fall inside the horizon.
        expect(
            isBiterIncoming(
                {
                    ...base,
                    huntersPlanned: 2,
                    shadesLeft: 1,
                    bitersLeft: 1,
                    threatsPlanned: 1,
                    aliveCap: 3,
                    releaseAtSeconds: 10,
                },
                {
                    nowSeconds: 9.6,
                    living: 1,
                    elites: 0,
                    pace: { ...soloPace, cadenceSeconds: 1.5 },
                },
            ),
        ).toBe(true);
        //  A breaker or caster ahead of the biter under eliteCap releases first.
        expect(
            isBiterIncoming(
                { ...base, breakersLeft: 1, threatsPlanned: 2 },
                soloAt(19),
            ),
        ).toBe(false);
        expect(
            isBiterIncoming(
                { ...base, castersLeft: 1, threatsPlanned: 2 },
                soloAt(19, { elites: 0 }),
            ),
        ).toBe(false);
        //  With elites already at eliteCap (including a falling elite body),
        //  the biter is next.
        expect(
            isBiterIncoming(
                {
                    ...base,
                    castersLeft: 1,
                    threatsPlanned: 2,
                    shadesLeft: 0,
                },
                soloAt(19, { elites: 1 }),
            ),
        ).toBe(true);

        //  4-defender level-3 wave (cadence 1.23 s, under the lead): projects
        //  through the share-crossing hunter so the warning keeps its lead.
        const fourPace = readStreamPace(4, startingKnobs, 3, { wave: 2 });
        const fourParty = {
            ...base,
            huntersPlanned: 20,
            //  11 out, 12 needed for 0.6 share -> next release is a hunter,
            //  the release after that (+1.23 s) is the biter.
            shadesLeft: 9,
            aliveCap: 16,
            releaseAtSeconds: 10,
        };
        const fourBiterAt = 10 + fourPace.cadenceSeconds;
        expect(
            isBiterIncoming(fourParty, {
                nowSeconds: fourBiterAt - biterWarnLeadSeconds - 0.1,
                living: 4,
                elites: 0,
                pace: fourPace,
            }),
        ).toBe(false);
        expect(
            isBiterIncoming(fourParty, {
                nowSeconds: fourBiterAt - biterWarnLeadSeconds,
                living: 4,
                elites: 0,
                pace: fourPace,
            }),
        ).toBe(true);

        //  8-defender level-3 wave (cadence 0.64 s): projects across multiple
        //  intervening hunters for the full lead.
        const eightPace = readStreamPace(8, startingKnobs, 3, { wave: 2 });
        const eightParty = {
            ...base,
            huntersPlanned: 40,
            //  22 out, 24 needed -> 2 hunters then biter at 10 + 2 * 0.64 s.
            shadesLeft: 18,
            aliveCap: 31,
            releaseAtSeconds: 10,
        };
        const eightBiterAt = 10 + 2 * eightPace.cadenceSeconds;
        expect(
            isBiterIncoming(eightParty, {
                nowSeconds: eightBiterAt - biterWarnLeadSeconds - 0.1,
                living: 10,
                elites: 0,
                pace: eightPace,
            }),
        ).toBe(false);
        expect(
            isBiterIncoming(eightParty, {
                nowSeconds: eightBiterAt - biterWarnLeadSeconds,
                living: 10,
                elites: 0,
                pace: eightPace,
            }),
        ).toBe(true);
    });

    worldIt(
        "reads the flame-biter forecast on the replicated siege's clock rather than a predicted page's lead",
        ({ createTestWorld }) => {
            const room = createTestWorld({ plugins: [] });
            const page = createTestWorld({ plugins: [] });
            setWorldRole(room.world, WorldRole.Room);
            setWorldRole(page.world, WorldRole.Page);
            room.step(60);
            const roomNow = readGameSeconds(room.world);
            //  4-defender level-3 wave (cadence ~1.23 s): one hunter at
            //  roomNow + 3.0, then biter at roomNow + 4.2307 s.
            const siege = spawn(requireAuthority(room.world), {
                traits: [
                    SiegeTrait({
                        stage: SiegeStage.Wave,
                        level: 3,
                        wave: 2,
                        defenders: 4,
                        huntersPlanned: 20,
                        shadesLeft: 9,
                        bitersLeft: 1,
                        threatsPlanned: 1,
                        alive: 4,
                        aliveCap: 16,
                        releaseAtSeconds: roomNow + 3,
                        threatAtSeconds: -1,
                    }),
                ],
            });
            const joined = joinPage(room.world, page.world);
            joined.receive();
            //  Step the page 30 ticks (0.5 s) ahead of the room: the page's
            //  predicted world clock is already inside the 4 s window, but the
            //  replicated siege clock is still 4.23 s before the biter.
            joined.step(30);
            const pageSiege = joined.findPageEntity(siege);
            if (!pageSiege) throw new Error("Page did not receive siege.");
            const readPageMoments = () =>
                readLessonMoments(
                    page.world,
                    {
                        player: null,
                        character: null,
                        group: null,
                        home: null,
                        siege: pageSiege,
                        gun: noGun,
                    },
                    new Set(),
                );
            expect(readPageMoments()).not.toContain(Lesson.FlameBiter);
            //  Advance the room 60 ticks (1 s, clearing the heartbeat floor on
            //  a quiet spectator room) so the replicated siege clock crosses
            //  inside the lead window before the biter.
            room.step(60);
            joined.receive();
            expect(readPageMoments()).toContain(Lesson.FlameBiter);
        },
    );

    it("eases no flame-biter wave on the first-night row, so the page's table pace matches the room", () => {
        const firstNight = readNightRowFor(firstNightLevel, true);
        const regular = readNightRowFor(firstNightLevel, false);
        const easedCount = Math.max(
            firstNight.openings?.length ?? 0,
            firstNight.releaseScales?.length ?? 0,
        );
        for (let waveIndex = 0; waveIndex < easedCount; waveIndex++) {
            expect(firstNight.flameBiters?.[waveIndex] ?? 0).toBe(0);
            expect(regular.flameBiters?.[waveIndex] ?? 0).toBe(0);
        }
    });

    it(
        "counts a falling elite body awaiting reap as occupying eliteCap and adds held falling bodies to unheld standing alive",
        { timeout },
        async () => {
            const scene = await joinAtHome();
            scene.startNight();
            const siege = scene.readSiege();
            const record = siege?.get(SiegeTrait);
            if (!siege || !record) throw new Error("No night.");
            const now = readGameSeconds(scene.world);
            //  Falling caster (health 0) still occupies eliteCap = 1, so the
            //  next scheduled threat is the biter rather than castersLeft.
            const fallingCaster = spawn(scene.authority, {
                position: [12, 0, 0],
                traits: [
                    ShadeTrait({ kind: ShadeKind.Caster }),
                    SiegeShadeTrait({ siege }),
                ],
            });
            setTrait(scene.authority, siege, SiegeTrait, {
                ...record,
                stage: SiegeStage.Wave,
                level: 2,
                wave: 2,
                defenders: 1,
                huntersPlanned: 6,
                shadesLeft: 0,
                castersLeft: 1,
                bitersLeft: 1,
                threatsPlanned: 2,
                alive: 1,
                aliveCap: 3,
                eliteCap: 1,
                releaseAtSeconds: now + 1,
                threatAtSeconds: -1,
            });
            expect(scene.read()).toContain(Lesson.FlameBiter);
            //  Partial interest: two standing bodies outside the page's
            //  interest (`alive: 2`) plus the one held falling caster already
            //  fill `aliveCap: 3`, holding the biter back until a place frees.
            setTrait(scene.authority, siege, SiegeTrait, {
                ...record,
                stage: SiegeStage.Wave,
                level: 2,
                wave: 2,
                defenders: 1,
                huntersPlanned: 6,
                shadesLeft: 0,
                castersLeft: 1,
                bitersLeft: 1,
                threatsPlanned: 2,
                alive: 2,
                aliveCap: 3,
                eliteCap: 1,
                releaseAtSeconds: now + 1,
                threatAtSeconds: -1,
            });
            expect(scene.read()).not.toContain(Lesson.FlameBiter);
            destroy(scene.authority, fallingCaster);
        },
    );

    it(
        "keeps a flame-biter near while one comes in the wave or stands on the night, whatever the player was taught",
        { timeout },
        async () => {
            const scene = await joinAtHome();
            scene.startNight();
            const siege = scene.readSiege();
            const record = siege?.get(SiegeTrait);
            if (!siege || !record) throw new Error("No night.");
            expect(isBiterNear(scene.world, siege)).toBe(false);
            expect(isBiterNear(scene.world, null)).toBe(false);
            setTrait(scene.authority, siege, SiegeTrait, {
                ...record,
                bitersLeft: 1,
            });
            expect(isBiterNear(scene.world, siege)).toBe(true);
            //  The last one out stands on the night, though none is left
            //  to come.
            setTrait(scene.authority, siege, SiegeTrait, {
                ...record,
                bitersLeft: 0,
            });
            const biter = spawn(scene.authority, {
                position: [8, 0, 0],
                traits: [
                    ShadeTrait({ kind: ShadeKind.Shade }),
                    SiegeShadeTrait({ siege, isFlameBiter: true }),
                    ChaseTrait({ target: scene.home }),
                ],
            });
            expect(isBiterNear(scene.world, siege)).toBe(true);
            destroy(scene.authority, biter);
            expect(isBiterNear(scene.world, siege)).toBe(false);
        },
    );

    it(
        "tells the mark while the player carries one, and nothing once it clears",
        { timeout },
        async () => {
            const scene = await joinAtHome();
            scene.standAt(40, 0);
            const markFor = (seconds: number) =>
                addOrSetTrait(scene.authority, scene.player, CombatMarkTrait, {
                    untilSeconds: readUnixSeconds(scene.world) + seconds,
                });
            markFor(30);
            expect(scene.read()).toEqual([Lesson.Mark]);
            expect(scene.read(noGun, [Lesson.Mark])).toEqual([]);
            //  A first hit that knocks the player out marks them too, and
            //  the line waits under the knockout screen.
            addTrait(scene.authority, scene.character, DownedTrait);
            expect(scene.read()).toEqual([Lesson.Mark]);
            markFor(-1);
            expect(scene.read()).toEqual([]);
        },
    );

    it(
        "tells each kind the night sends as it comes, and a hunter's tell of a hunter alone",
        { timeout },
        async () => {
            const scene = await joinAtHome();
            scene.startNight();
            scene.put(0, 2);
            const before = scene.read();
            const spawnKind = (kind: ShadeKind) =>
                spawn(scene.authority, {
                    position: [2, 0, 2],
                    traits: [
                        ShadeTrait({ kind }),
                        SiegeShadeTrait({ siege: scene.readSiege() }),
                        CastingTrait,
                    ],
                });
            spawnKind(ShadeKind.Caster);
            expect(scene.read()).toEqual([...before, Lesson.Caster]);
            spawnKind(ShadeKind.Breaker);
            //  The Pine's boss brings no line, and its blow is no tell.
            spawnKind(ShadeKind.Guardian);
            expect(scene.read()).toEqual([
                ...before,
                Lesson.Caster,
                Lesson.Heavy,
            ]);
            //  A hunter's wind-up in reach is the tell.
            spawnKind(ShadeKind.Shade);
            expect(scene.read()).toContain(Lesson.Tell);
        },
    );

    it(
        "tells the rounds' swap with a crafted kind for the gun in hand",
        { timeout },
        async () => {
            const scene = await joinAtHome();
            addItem(scene.authority, scene.character, {
                item: craftedRoundItems[GunFamily.Rifle][RoundKind.Charcoal]
                    .item,
                count: 3,
            });
            expect(scene.read(revolver)).toEqual([]);
            addItem(scene.authority, scene.character, {
                item: craftedRoundItems[GunFamily.Revolver][RoundKind.Charcoal]
                    .item,
                count: 6,
            });
            expect(scene.read(revolver)).toEqual([Lesson.Rounds]);
            expect(scene.read()).toEqual([]);
        },
    );

    /** Lays a `piece` placed by `placedBy` on the land of `lantern`, the
     *  player's home by default. */
    const layPiece = (
        scene: Awaited<ReturnType<typeof joinAtHome>>,
        piece: HomePiece,
        placedBy: string = scene.playerId,
        lantern: Entity | null = scene.home,
    ) =>
        spawn(scene.authority, {
            traits: [
                PieceTrait({
                    piece,
                    x: 1,
                    y: 0,
                    z: 0,
                    quarterTurns: 0,
                    variant: "",
                    placedBy,
                    isStored: false,
                    storedBy: "",
                }),
                ...(lantern ? [LanternPieceTrait({ lantern })] : []),
            ],
        });

    it(
        "tells the take-down at the first wall of the player's home, by day, and never for a wall of no home of theirs",
        { timeout },
        async () => {
            const scene = await joinAtHome();
            layPiece(scene, HomePiece.Floor);
            //  A wall the player built on no land of their home.
            layPiece(scene, HomePiece.Wall, scene.playerId, null);
            expect(scene.read()).toEqual([]);
            layPiece(scene, HomePiece.Doorway);
            expect(scene.read()).toEqual([Lesson.TakeDown]);
            expect(scene.read(noGun, [Lesson.TakeDown])).toEqual([]);
        },
    );

    it(
        "tells at the first bell of a home with walls that it returns at dawn, and at none with no walls",
        { timeout },
        async () => {
            const scene = await joinAtHome(2);
            const taught = [Lesson.TakeDown];
            scene.standAt(0, 2);
            scene.startNight();
            layPiece(scene, HomePiece.Chest);
            expect(scene.read(noGun, taught)).not.toContain(Lesson.HomeReturns);
            layPiece(scene, HomePiece.Wall, "someone-else");
            expect(scene.read(noGun, taught)).toContain(Lesson.HomeReturns);
        },
    );

    it(
        "never tells a helper at another home's bell that their own home returns",
        { timeout },
        async () => {
            const scene = await joinAtHome(2);
            const taught = [Lesson.TakeDown];
            const neighbour = spawnTestLantern(scene.world, {
                leader: "bea",
                level: 2,
                position: [30, 0, 0],
            });
            layPiece(scene, HomePiece.Wall);
            layPiece(scene, HomePiece.Wall, "bea", neighbour);
            scene.standAt(28, 2);
            scene.startNight(neighbour);
            expect(scene.read(noGun, taught)).not.toContain(Lesson.HomeReturns);
        },
    );

    it.for([
        { level: 1, lines: [] },
        { level: 2, lines: [] },
        { level: 4, lines: [Lesson.Iron] },
        { level: 7, lines: [Lesson.Iron, Lesson.HeartCharcoal] },
    ] as const)(
        "tells what level $level opens at the kiln, if anything, at home by day alone",
        { timeout },
        async ({ level, lines }) => {
            const scene = await joinAtHome(level);
            expect(scene.read()).toEqual(lines);
            scene.standAt(60, 0);
            expect(scene.read()).toEqual([]);
            scene.standAt(0, 2);
            scene.startNight();
            expect(
                scene.read().filter((each) => lines.includes(each as never)),
            ).toEqual([]);
        },
    );

    it(
        "tells the crouch with a gun drawn near a guarded site",
        { timeout },
        async () => {
            const scene = await joinAtHome();
            //  The test's ground ends 50 m out, so the camp stands at its edge.
            const sites = [
                { ...burntCamps[0], middle: { x: -45, z: 0 } },
            ] satisfies readonly LandmarkSite[];
            addOrSetTrait(scene.authority, scene.world, LandmarkSitesTrait, {
                sites,
            });
            scene.standAt(10, 0);
            expect(scene.read(revolver)).toEqual([Lesson.Crouch]);
            expect(scene.read()).toEqual([]);
            scene.standAt(20, 0);
            expect(scene.read(revolver)).toEqual([]);
        },
    );
});
