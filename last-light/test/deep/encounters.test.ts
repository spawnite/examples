// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    createQuery,
    dealDamage,
    destroy,
    HealthTrait,
    measureLength,
    requireAuthority,
    spawnCharacter,
    TransformTrait,
    type Entity,
    readTickRate,
    readGameSeconds,
    type World,
} from "@spawnite/engine/core";
import { readDeepEncounters } from "../../src/deep/encounters";
import {
    DeepShadeState,
    DeepShadeTrait,
    passSeconds,
    readCellCentre,
    readDeepCell,
    spawnDeepShade,
    wakeReach,
} from "../../src/deep/population";
import { Band, readBand } from "../../src/gathering/bands";
import { ShadeKind, ShadeTrait } from "../../src/night/shades";
import { pastLine } from "../pastLine";
import { openDeepNight, type DeepNightScene } from "./nightScene";

/** Steps into the Deep's pass over the cells that `world` stands at, 0 on
 *  the pass's own step. */
const readPassStep = (world: World) =>
    Math.round(
        ((readGameSeconds(world) + 1e-9) % passSeconds) * readTickRate(world),
    );

//  The Deep's encounters as a bench reads them: the camps a player came
//  within notice of, the Deep's own wake distance, and the camps emptied,
//  each by band.

const daySecond = 600;
const walkDegrees = 225;
const deepShades = createQuery(DeepShadeTrait, ShadeTrait, HealthTrait);

/** The encounters as they stand, copied. */
function readCounts(scene: DeepNightScene) {
    const { met, found, cleared } = readDeepEncounters(scene.world);
    return { met: [...met], found: [...found], cleared: [...cleared] };
}

/** The cells of bands 1 to 4 a living Deep shade stands in. */
function readStandingCells(scene: DeepNightScene) {
    const cells = new Set<number>();
    for (const shade of scene.world.query(deepShades)) {
        const kind = shade.get(ShadeTrait)?.kind;
        const health = shade.get(HealthTrait)?.current ?? 0;
        const cell = shade.get(DeepShadeTrait)?.cell;
        if (cell === undefined || kind === ShadeKind.Watcher || health <= 0)
            continue;
        const centre = readCellCentre(cell);
        const band = readBand(centre.x, centre.z);
        if (band >= Band.First) cells.add(cell);
    }
    return cells;
}

/** The standing camps whose middle lies within `wakeReach` of
 *  `character`, by band less one. */
function readCampsInNotice(scene: DeepNightScene, character: Entity) {
    const feet = character.get(TransformTrait)?.position;
    if (!feet) throw new Error("The character has no place.");
    const byBand = [
        new Set<number>(),
        new Set<number>(),
        new Set<number>(),
        new Set<number>(),
    ];
    for (const cell of readStandingCells(scene)) {
        const centre = readCellCentre(cell);
        if (measureLength(centre.x - feet.x, centre.z - feet.z) > wakeReach)
            continue;
        byBand[readBand(centre.x, centre.z) - 1].add(cell);
    }
    return byBand;
}

/** Walks `character` out from 10 m inside the line to `depth` metres past
 *  it, reading the encounters at each stride, and gathers every standing
 *  camp that came within notice of the character on the way. */
function walkOut(
    scene: DeepNightScene,
    character: Entity,
    depth: number,
    seen = [
        new Set<number>(),
        new Set<number>(),
        new Set<number>(),
        new Set<number>(),
    ],
) {
    for (let past = -10; past <= depth; past += 2.5) {
        const at = pastLine(walkDegrees, past);
        scene.moveTo(character, at.x, at.z);
        scene.step(0.5);
        readDeepEncounters(scene.world);
        readCampsInNotice(scene, character).forEach((cells, index) => {
            for (const cell of cells) seen[index].add(cell);
        });
    }
    return seen;
}

describe("the Deep's encounters", () => {
    it("meets each standing camp that comes within notice once a player, by band", async () => {
        const scene = await openDeepNight({
            second: daySecond,
            map: "forest-edge",
        });
        const inside = pastLine(walkDegrees, -10);
        const ada = scene.join("ada", inside.x, inside.z);
        const seen = walkOut(scene, ada.character, 40);
        const met = seen.map((cells) => cells.size);
        expect(met[0]).toBeGreaterThan(0);
        expect(readCounts(scene)).toEqual({
            met,
            found: met,
            cleared: [0, 0, 0, 0],
        });

        //  Standing on, she meets none of them again.
        scene.step(5);
        expect(readCounts(scene).met).toEqual(met);

        //  A second player beside her meets each camp in notice once
        //  more.
        const feet = ada.character.get(TransformTrait)?.position;
        if (!feet) throw new Error("Ada has no place.");
        const bo = scene.join("bo", feet.x, feet.z);
        //  Read the step after he joins: an approach that lasts one
        //  step counts.
        const joined = readCounts(scene).met;
        scene.step(1);
        expect(readCounts(scene).met).toEqual(joined);
        const beside = readCampsInNotice(scene, bo.character).map(
            (cells) => cells.size,
        );
        expect(beside[0]).toBeGreaterThan(0);
        expect(readCounts(scene).met).toEqual(
            met.map((count, index) => count + beside[index]),
        );
    }, 120_000);

    it("meets a camp anew once it stopped standing and stands again", async () => {
        const scene = await openDeepNight({
            second: daySecond,
            map: "forest-edge",
        });
        const inside = pastLine(walkDegrees, -10);
        const { character } = scene.join("ada", inside.x, inside.z);
        walkOut(scene, character, 40);
        const before = readCounts(scene).met;
        //  Far inside the line, every camp goes.
        const far = pastLine(walkDegrees, -150);
        scene.moveTo(character, far.x, far.z);
        scene.step(2);
        readDeepEncounters(scene.world);
        expect(readStandingCells(scene).size).toBe(0);
        const seen = walkOut(scene, character, 40);
        const after = readCounts(scene).met;
        expect(after[0]).toBeGreaterThan(before[0]);
        expect(after).toEqual(
            before.map((count, index) => count + seen[index].size),
        );
    }, 120_000);

    it("meets a standing camp once a player, through a new character", async () => {
        const scene = await openDeepNight({
            second: daySecond,
            map: "forest-edge",
        });
        const inside = pastLine(walkDegrees, -10);
        const { player, character } = scene.join("ada", inside.x, inside.z);
        walkOut(scene, character, 40);
        const before = readCounts(scene);
        expect(before.met[0]).toBeGreaterThan(0);
        const feet = character.get(TransformTrait)?.position;
        if (!feet) throw new Error("Ada has no place.");
        //  As a game that spawns a player a new body does.
        const replaced = spawnCharacter(requireAuthority(scene.world), player);
        scene.moveTo(replaced, feet.x, feet.z);
        scene.step(1);
        readDeepEncounters(scene.world);
        expect(readCounts(scene)).toEqual(before);
    }, 120_000);

    it("finds a camp that went and stood again beside a player who stayed once, and meets it anew", async () => {
        const scene = await openDeepNight({
            second: daySecond,
            map: "forest-edge",
        });
        const inside = pastLine(walkDegrees, -10);
        const { character } = scene.join("ada", inside.x, inside.z);
        walkOut(scene, character, 40);
        const before = readCounts(scene);
        expect(before.found).toEqual(before.met);
        const feet = character.get(TransformTrait)?.position;
        if (!feet) throw new Error("Ada has no place.");
        //  Her farthest band-1 camp, whose shades stand again out of
        //  her sight.
        const distance = (cell: number) => {
            const centre = readCellCentre(cell);
            return measureLength(centre.x - feet.x, centre.z - feet.z);
        };
        const camp = [...readCampsInNotice(scene, character)[0]]
            .sort((a, b) => distance(b) - distance(a))
            .at(0);
        if (camp === undefined) throw new Error("No band-1 camp stood.");
        //  Taken away as the ceiling takes a camp to make room, on a
        //  tick that runs no pass over the cells, so none stands it.
        while (readPassStep(scene.world) !== 1) scene.step(1 / 60);
        for (const shade of scene.world.query(deepShades)) {
            const record = shade.get(DeepShadeTrait);
            if (record?.cell !== camp) continue;
            if (record.den?.isAlive())
                destroy(requireAuthority(scene.world), record.den);
            destroy(requireAuthority(scene.world), shade);
        }
        scene.step(1 / 60);
        readDeepEncounters(scene.world);
        expect(readStandingCells(scene).has(camp)).toBe(false);
        for (
            let waited = 0;
            waited < 20 && !readStandingCells(scene).has(camp);
            waited += 0.5
        ) {
            scene.step(0.5);
            readDeepEncounters(scene.world);
        }
        expect(readStandingCells(scene).has(camp)).toBe(true);
        const after = readCounts(scene);
        expect(after.met).toEqual([
            before.met[0] + 1,
            before.met[1],
            before.met[2],
            before.met[3],
        ]);
        expect(after.found).toEqual(before.found);

        //  Gone far inside the line and back, she finds each anew.
        const far = pastLine(walkDegrees, -150);
        scene.moveTo(character, far.x, far.z);
        scene.step(2);
        readDeepEncounters(scene.world);
        const seen = walkOut(scene, character, 40);
        expect(readCounts(scene).found).toEqual(
            after.found.map((count, index) => count + seen[index].size),
        );
    }, 120_000);

    it("meets and finds a camp once while it stands, however often the player walks out of its reach and back", async () => {
        const scene = await openDeepNight({
            second: daySecond,
            map: "forest-edge",
        });
        const inside = pastLine(walkDegrees, -10);
        const ada = scene.join("ada", inside.x, inside.z);
        walkOut(scene, ada.character, 40);
        const feet = ada.character.get(TransformTrait)?.position;
        if (!feet) throw new Error("Ada has no place.");
        const at = { x: feet.x, z: feet.z };
        //  Bo stays, so her camps stand while she is gone.
        scene.join("bo", at.x, at.z);
        scene.step(1);
        readDeepEncounters(scene.world);
        const before = readCounts(scene);
        const far = pastLine(walkDegrees, -150);
        scene.moveTo(ada.character, far.x, far.z);
        scene.step(2);
        readDeepEncounters(scene.world);
        scene.moveTo(ada.character, at.x, at.z);
        scene.step(1);
        readDeepEncounters(scene.world);
        expect(readCounts(scene)).toEqual(before);
    }, 120_000);

    it("clears a camp once as its last shade falls, in its band", async () => {
        const scene = await openDeepNight({
            second: daySecond,
            map: "forest-edge",
        });
        const inside = pastLine(walkDegrees, -10);
        const { character } = scene.join("ada", inside.x, inside.z);
        walkOut(scene, character, 40);
        const camp = [...readStandingCells(scene)].find((cell) => {
            const centre = readCellCentre(cell);
            return readBand(centre.x, centre.z) === Band.First;
        });
        if (camp === undefined) throw new Error("No band-1 camp stood.");
        const { met, found } = readCounts(scene);
        for (const shade of scene.world.query(deepShades))
            if (shade.get(DeepShadeTrait)?.cell === camp)
                dealDamage(requireAuthority(scene.world), shade, {
                    amount: 1000,
                });
        scene.step(0.5);
        expect(readCounts(scene)).toEqual({
            met,
            found,
            cleared: [1, 0, 0, 0],
        });
        //  It stays emptied, and counts once.
        scene.step(2);
        expect(readCounts(scene).cleared).toEqual([1, 0, 0, 0]);
    }, 120_000);
});

//  What a player meets of the Deep each step, as the guard of a change to
//  the ceilings reads it: the camps round each player, the camps that
//  stood, and the shades that hunt.
describe("the Deep's coverage", () => {
    it("reads each player's standing camps within notice, summed over the players, and the players with none", async () => {
        const scene = await openDeepNight({
            second: daySecond,
            map: "forest-edge",
        });
        const inside = pastLine(walkDegrees, -10);
        const ada = scene.join("ada", inside.x, inside.z);
        walkOut(scene, ada.character, 40);
        const bo = scene.join("bo", inside.x, inside.z);
        scene.step(1);
        const inNotice = (character: Entity) =>
            readCampsInNotice(scene, character).reduce(
                (sum, cells) => sum + cells.size,
                0,
            );
        const { nearby, players, bare } = readDeepEncounters(scene.world);
        expect(players).toBe(2);
        expect(bare).toBe(
            [ada.character, bo.character].filter(
                (character) => inNotice(character) === 0,
            ).length,
        );
        expect(inNotice(ada.character)).toBeGreaterThan(0);
        expect(nearby).toBe(inNotice(ada.character) + inNotice(bo.character));
    }, 120_000);

    it("counts each camp of bands 1 to 3 as it stands, once until it stops standing", async () => {
        const scene = await openDeepNight({
            second: daySecond,
            map: "forest-edge",
        });
        const inside = pastLine(walkDegrees, -10);
        const { character } = scene.join("ada", inside.x, inside.z);
        //  The first read counts every camp standing then.
        readDeepEncounters(scene.world);
        walkOut(scene, character, 40);
        scene.step(2);
        const byBand = [0, 0, 0, 0];
        for (const cell of readStandingCells(scene)) {
            const centre = readCellCentre(cell);
            byBand[readBand(centre.x, centre.z) - 1]++;
        }
        expect(byBand[0]).toBeGreaterThan(0);
        //  None went, so every camp that stood still stands.
        expect([...readDeepEncounters(scene.world).stood]).toEqual(byBand);
        scene.step(3);
        expect([...readDeepEncounters(scene.world).stood]).toEqual(byBand);
    }, 120_000);

    it("counts the Deep's shades that chase a player, and the players they chase", async () => {
        const scene = await openDeepNight({
            second: daySecond,
            map: "forest-edge",
        });
        const inside = pastLine(walkDegrees, -10);
        const { character } = scene.join("ada", inside.x, inside.z);
        walkOut(scene, character, 40);
        const feet = character.get(TransformTrait)?.position;
        if (!feet) throw new Error("Ada has no place.");
        //  One beside her, inside the dark's 5 m of notice.
        const beside = spawnDeepShade(requireAuthority(scene.world), {
            kind: ShadeKind.Shade,
            band: Band.First,
            cell: readDeepCell(feet.x + 4.5, feet.z),
            at: { x: feet.x + 4.5, y: feet.y, z: feet.z },
        });
        scene.step(1);
        expect(beside.get(DeepShadeTrait)?.state).toBe(DeepShadeState.Chasing);
        const chasing = [...scene.world.query(deepShades)].filter(
            (shade) =>
                shade.get(DeepShadeTrait)?.state === DeepShadeState.Chasing,
        ).length;
        expect(chasing).toBeGreaterThan(0);
        expect(readDeepEncounters(scene.world).chasing).toBe(chasing);
        //  She is the one player, and a shade chases her.
        expect(readDeepEncounters(scene.world).hunted).toBe(1);
    }, 120_000);
});
