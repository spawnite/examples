// @vitest-environment node
import { expect, it } from "vitest";
import { Vector3 } from "three";
import {
    createQuery,
    DownedTrait,
    HealthTrait,
    InteractTrait,
    measureLength,
    removeTrait,
    requireAuthority,
    setTrait,
    TransformTrait,
} from "@spawnite/engine/core";
import {
    addPlayer,
    setCreatorClaim,
    spawnBareCharacter,
} from "@spawnite/engine/testing";
import { dawnSeconds } from "../../src/night/clock";
import { SiegeStage, SiegeTrait } from "../../src/night/siege";
import { PineBellTrait, readPostSpot } from "../../src/pine/bell";
import { findPineSiege } from "../../src/pine/event";
import {
    PineBossTrait,
    PineEnd,
    PineEventTrait,
} from "../../src/pine/eventTrait";
import { findPineBoss } from "../../src/pine/boss";
import { pineBossFloor } from "../../src/pine/bossRules";
import { pineDarkRadius, pineWard } from "../../src/pine/rules";
import { findPlaytestPlace, PlaytestPlace } from "../../src/devtools/playtest";
import { openNight } from "../night/scene";
import { runPlayAction } from "./playAction";

//  The Play tools' Pine actions, each run as the Play tools run it on the
//  forest edge by day, with the Pine's bell resting as a new world's does,
//  and the state it promises read back from the room.

/** The forest edge by day with the Pine's plaza, and Ada joined as the
 *  game's creator off the plaza. */
async function openAsCreator() {
    const night = await openNight({
        second: dawnSeconds + 60,
        lanterns: [],
        pine: true,
        map: "forest-edge",
    });
    const spot = readPostSpot(night.world);
    const character = spawnBareCharacter(night.world, {
        position: new Vector3(spot.x + 120, spot.y, spot.z),
        facing: 0,
        health: HealthTrait.schema,
    });
    const player = addPlayer(night.world, {
        name: "ada",
        account: "ada",
        controlled: character,
    });
    setCreatorClaim(night.world, player, true);
    night.step(0.5);
    return { night, player, character };
}

const posts = createQuery(PineBellTrait);

it("stands the character in the Pine's plaza, rings its rested bell, opens its first wave, and ends it held or lost", async () => {
    const { night, character } = await openAsCreator();

    await runPlayAction(night, "Place: the Pine's plaza");
    //  In the post's reach, as the engine's own pass marks it, so its
    //  prompt shows.
    night.step(0.5);
    expect(night.world.queryFirst(posts)?.get(InteractTrait)?.near).toBe(true);
    const feet = character.get(TransformTrait)?.position;
    const spot = readPostSpot(night.world);
    expect(feet && measureLength(feet.x - spot.x, feet.z - spot.z)).toBeCloseTo(
        2,
        0,
    );

    //  A new world's bell rests, and the action rings it anyway.
    expect(
        night.world.queryFirst(posts)?.get(PineBellTrait)?.restEndsAtSeconds,
    ).toBeGreaterThan(0);
    expect(
        await runPlayAction(night, "Night: ring the Pine's bell now"),
    ).toMatch(/gathers for 8 game minutes, then the first wave opens/);
    expect(findPineSiege(night.world)?.get(SiegeTrait)?.stage).toBe(
        SiegeStage.Ready,
    );
    await expect(
        Promise.resolve(
            runPlayAction(night, "Night: ring the Pine's bell now"),
        ),
    ).rejects.toThrow(/runs already/);

    //  Its first wave opens as the gather ends, the room's bound full or
    //  not.
    await runPlayAction(night, "Night: room's bound full");
    await runPlayAction(night, "Night: finish the Pine's gather");
    night.step(0.1);
    expect(findPineSiege(night.world)?.get(SiegeTrait)).toMatchObject({
        stage: SiegeStage.Wave,
        wave: 1,
    });

    await runPlayAction(night, "Night: the Pine's event held now");
    expect(findPineSiege(night.world)?.get(PineEventTrait)?.end).toBe(
        PineEnd.Held,
    );
    await expect(
        Promise.resolve(
            runPlayAction(night, "Night: the Pine's event lost now"),
        ),
    ).rejects.toThrow(/No Pine's event/);
}, 90_000);

it("ends the Pine's event lost, and rings a new one while it fades", async () => {
    const { night } = await openAsCreator();
    await runPlayAction(night, "Place: the Pine's plaza");
    await runPlayAction(night, "Night: ring the Pine's bell now");
    await runPlayAction(night, "Night: the Pine's event lost now");
    expect(findPineSiege(night.world)?.get(PineEventTrait)?.end).toBe(
        PineEnd.Lost,
    );
    //  Rung again while the lost event draws its dark back: the new
    //  event is the one every read finds.
    await runPlayAction(night, "Night: ring the Pine's bell now");
    await runPlayAction(night, "Night: the Pine's first wave now");
    night.step(0.1);
    expect(findPineSiege(night.world)?.get(SiegeTrait)).toMatchObject({
        stage: SiegeStage.Wave,
        wave: 1,
    });
    expect(night.world.query(PineEventTrait)).toHaveLength(1);
}, 90_000);

it("bleeds the character out in the Pine's fight, and stands it as a newcomer at the spawn outside its dark, each only while the event runs", async () => {
    const { night, player, character } = await openAsCreator();
    await expect(
        Promise.resolve(
            runPlayAction(
                night,
                "Place: join as a newcomer during the Pine's event",
            ),
        ),
    ).rejects.toThrow(/No Pine's event/);
    await runPlayAction(night, "Place: the Pine's plaza");
    await runPlayAction(night, "Night: ring the Pine's bell now");
    await runPlayAction(night, "Night: the Pine's first wave now");
    const anchor = findPineSiege(night.world)?.get(TransformTrait)?.position;
    if (!anchor) throw new Error("No event.");
    const fromPine = () => {
        const feet = character.get(TransformTrait)?.position;
        return feet
            ? measureLength(feet.x - anchor.x, feet.z - anchor.z)
            : Infinity;
    };

    await runPlayAction(night, "Night: bleed out at the Pine");
    night.step(0.5);
    expect(character.has(DownedTrait)).toBe(true);
    expect(fromPine()).toBeGreaterThan(pineWard.radius.start);
    expect(fromPine()).toBeLessThan(pineDarkRadius);

    //  Stood up again, as the Play tools' state reset does.
    removeTrait(requireAuthority(night.world), character, DownedTrait);
    setTrait(requireAuthority(night.world), character, HealthTrait, {
        current: 100,
    });
    await runPlayAction(
        night,
        "Place: join as a newcomer during the Pine's event",
    );
    const spawn = findPlaytestPlace(night.world, player, PlaytestPlace.Spawn);
    const transform = character.get(TransformTrait);
    if (!spawn || !transform) throw new Error("No spawn or no feet.");
    expect(transform.position.x).toBeCloseTo(spawn.x, 1);
    expect(transform.position.z).toBeCloseTo(spawn.z, 1);
    expect(
        new Vector3(0, 0, -1)
            .applyQuaternion(transform.rotation)
            .angleTo(
                new Vector3(
                    -Math.sin(spawn.facing),
                    0,
                    -Math.cos(spawn.facing),
                ),
            ),
    ).toBeLessThan(0.01);
    expect(fromPine()).toBeGreaterThan(pineDarkRadius);
}, 90_000);

it("jumps through the Pine's waves, the Warden's rise and its kneel", async () => {
    const { night } = await openAsCreator();
    await expect(
        Promise.resolve(runPlayAction(night, "Night: the Pine's boss now")),
    ).rejects.toThrow(/No Pine's event/);
    await runPlayAction(night, "Place: the Pine's plaza");
    await runPlayAction(night, "Night: ring the Pine's bell now");
    await expect(
        Promise.resolve(
            runPlayAction(night, "Night: the Pine's boss at its next kneel"),
        ),
    ).rejects.toThrow(/No Pine's Warden/);
    for (const [index, name] of ["first", "second", "third"].entries()) {
        await runPlayAction(night, `Night: the Pine's ${name} wave now`);
        night.step(0.1);
        expect(findPineSiege(night.world)?.get(SiegeTrait)?.wave).toBe(
            index + 1,
        );
    }
    expect(await runPlayAction(night, "Night: the Pine's boss now")).toMatch(
        /Warden starts to rise at the tree/,
    );
    expect(
        findPineSiege(night.world)?.get(PineEventTrait)?.bossArrivesAtSeconds,
    ).toBeGreaterThan(0);
    for (let tick = 0; tick < 50 && !findPineBoss(night.world); tick++)
        night.step(0.1);
    const siege = findPineSiege(night.world);
    expect(siege?.get(SiegeTrait)).toMatchObject({
        stage: SiegeStage.Gap,
        wave: 3,
    });
    expect(siege?.get(PineEventTrait)?.wavesDone).toBe(3);
    expect(siege?.get(PineEventTrait)?.end).toBe("");
    const boss = findPineBoss(night.world);
    expect(boss?.get(PineBossTrait)?.kneels).toBe(0);

    await runPlayAction(night, "Night: the Pine's boss at its next kneel");
    night.step(0.1);
    expect(boss?.get(PineBossTrait)?.kneels).toBe(1);
    expect(boss?.get(PineBossTrait)?.kneelEndsAtSeconds).toBeGreaterThan(0);
    //  On its knee no meter stands, and the action is refused.
    expect(boss?.get(HealthTrait)).toEqual({
        current: pineBossFloor,
        maximum: pineBossFloor,
    });
    await expect(
        Promise.resolve(
            runPlayAction(night, "Night: the Pine's boss at its next kneel"),
        ),
    ).rejects.toThrow(/kneels now/);
    expect(boss?.get(PineBossTrait)?.kneels).toBe(1);
}, 90_000);
