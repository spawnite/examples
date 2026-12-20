// @vitest-environment node
import { expect } from "vitest";
import { Vector3 } from "three";
import { addItem, inventory } from "@spawnite/engine/inventory";
import {
    box,
    definePrefab,
    findCommandResult,
    ItemInHandTrait,
    readGameSeconds,
    readTickRate,
    requireAuthority,
    spawn,
    writeCommand,
    type Entity,
    type PlayerEntity,
} from "@spawnite/engine/core";
import {
    addPlayer,
    it,
    spawnBareCharacter,
    type CreateTestWorld,
    type WritableWorld,
} from "@spawnite/engine/testing";
import { weapons } from "@spawnite/engine/weapons";
import { game } from "../../src/game";
import { Tool } from "../../src/gathering/tool";
import { WeaponId } from "../../src/weapons/arms";
import { drawSeconds } from "../../src/weapons/gunClips";
import { GunPoseTrait, isGunDrawnAt } from "../../src/weapons/gunPoses";
import { MagazineTrait } from "../../src/weapons/rules";

//  The room's rule and the page's trigger read one record of the gun's
//  draw: a shot sent on the first tick the record reads the gun drawn, at
//  the tick the page steps next, is taken, and every shot before it is
//  refused, at 20 and 60 ticks a second, from an empty hand, from the
//  hatchet and across a swap away and back mid-draw. On one world played
//  alone, where a fire command runs on the tick the page steps next, as a
//  room judges a shot after the step before the tick it names.
//  test/weapons/drawnShot.room.test.ts holds the same edge over a room's
//  link, its streamed record and a late shot.

const floor = definePrefab("drawnShotTestFloor", {
    collider: { shape: box({ size: [20, 1, 20] }) },
});

interface Ready {
    world: WritableWorld;
    step: (steps?: number) => void;
    character: Entity;
    player: PlayerEntity;
}

/** A keeper on a floor at `tickRate` ticks a second with the revolver and
 *  the hatchet in his bag, his hand empty. */
function standReady(createTestWorld: CreateTestWorld, tickRate: 20 | 60) {
    const made = createTestWorld({
        plugins: game.plugins,
        //  Each rate has its own shape of the room's settings.
        room: tickRate === 20 ? { tickRate: 20 } : { tickRate: 60 },
        worlds: true,
    });
    const authority = requireAuthority(made.world);
    spawn(authority, floor, { position: [0, -0.5, 0] });
    const character = spawnBareCharacter(made.world, {
        position: { x: 0, y: 0, z: 0 },
        facing: 0,
        health: { current: 100, maximum: 100 },
    });
    const player = addPlayer(made.world, {
        name: "Ada",
        controlled: character,
    });
    for (const item of [WeaponId.Revolver, Tool.Axe])
        addItem(authority, character, { item, count: 1 });
    made.step();
    return { ...made, character, player };
}

/** Presses the hotbar position that holds `item`, or puts the hand's item
 *  away for null, a step after each press, as the player's key does. */
function select(made: Ready, item: string | null) {
    const press = (hotbarSlot: number) => {
        writeCommand(requireAuthority(made.world), made.player, {
            command: inventory.commands.select,
            payload: { hotbarSlot },
            entity: made.character,
        });
        made.step();
    };
    if (item === null) return press(-1);
    for (let hotbarSlot = 0; hotbarSlot < 6; hotbarSlot++) {
        press(hotbarSlot);
        if (made.character.get(ItemInHandTrait)?.right === item) return;
    }
    throw new Error(`No hotbar slot holds ${item}.`);
}

function stepSeconds(made: Ready, seconds: number) {
    made.step(Math.max(Math.round(seconds * readTickRate(made.world)), 1));
}

/** Fires the revolver on the tick the world steps next and steps it,
 *  answering the room's word on the shot. */
function fireRevolver(made: Ready) {
    const shot = writeCommand(requireAuthority(made.world), made.player, {
        command: weapons.commands.fire,
        payload: {
            weapon: WeaponId.Revolver,
            from: new Vector3(0, 1.5, 0),
            toward: new Vector3(0, 0, -1),
            throughCrosshair: true,
            resolved: false,
        },
        entity: made.character,
    });
    made.step();
    return findCommandResult(made.world, made.player, shot)?.status;
}

/** Whether the page's read of the record opens the trigger now: the
 *  revolver drawn at the tick the world steps next. */
const isOpen = (made: Ready) =>
    isGunDrawnAt(
        made.character.get(GunPoseTrait),
        WeaponId.Revolver,
        readGameSeconds(made.world),
    );

/** Fires on every tick until the room takes a shot, checking that each
 *  refused shot was sent while the record read the gun not drawn and the
 *  taken one on the first tick it reads drawn. Answers the game seconds
 *  of the tick the room took it on. */
function fireUntilTaken(made: Ready) {
    for (let tick = 0; tick < 3 * readTickRate(made.world); tick++) {
        const isDrawn = isOpen(made);
        const at = readGameSeconds(made.world);
        const status = fireRevolver(made);
        expect(status).toBe(isDrawn ? "accepted" : "refused");
        if (status === "accepted") return at;
    }
    throw new Error("The room took no shot in three seconds.");
}

it.for([20, 60] as const)(
    "takes a shot on the first tick the record reads the revolver drawn, %i ticks a second, from an empty hand, and refuses each before it",
    (tickRate, { createTestWorld }) => {
        const made = standReady(createTestWorld, tickRate);
        expect(readTickRate(made.world)).toBe(tickRate);
        select(made, WeaponId.Revolver);
        const pose = made.character.get(GunPoseTrait);
        if (!pose) throw new Error("The room drew no revolver.");
        expect(pose.drawnAtSeconds - pose.drawnFromSeconds).toBeCloseTo(
            drawSeconds,
            9,
        );
        expect(fireUntilTaken(made)).toBe(pose.drawnAtSeconds);
    },
);

it.for([20, 60] as const)(
    "takes a shot from the revolver's draw's end after the hatchet goes back to his belt, %i ticks a second",
    (tickRate, { createTestWorld }) => {
        const made = standReady(createTestWorld, tickRate);
        select(made, Tool.Axe);
        stepSeconds(made, 1.5);
        select(made, WeaponId.Revolver);
        const takenAt = fireUntilTaken(made);
        const pose = made.character.get(GunPoseTrait);
        expect(takenAt).toBe(pose?.drawnAtSeconds);
        expect(takenAt - (pose?.drawnFromSeconds ?? 0)).toBeCloseTo(
            drawSeconds,
            9,
        );
    },
);

it.for([20, 60] as const)(
    "follows the record across a swap away and back mid-draw, %i ticks a second, with no window at the first draw's end",
    (tickRate, { createTestWorld }) => {
        const made = standReady(createTestWorld, tickRate);
        select(made, WeaponId.Revolver);
        const first = made.character.get(GunPoseTrait)?.drawnAtSeconds ?? 0;
        stepSeconds(made, drawSeconds / 2);
        select(made, null);
        stepSeconds(made, 0.1);
        select(made, WeaponId.Revolver);
        const takenAt = fireUntilTaken(made);
        expect(takenAt).toBeGreaterThan(first);
        expect(takenAt).toBe(made.character.get(GunPoseTrait)?.drawnAtSeconds);
    },
);

it.for([20, 60] as const)(
    "follows the record across a swap to the hatchet and back mid-draw, %i ticks a second",
    (tickRate, { createTestWorld }) => {
        const made = standReady(createTestWorld, tickRate);
        select(made, WeaponId.Revolver);
        const first = made.character.get(GunPoseTrait)?.drawnAtSeconds ?? 0;
        stepSeconds(made, drawSeconds / 2);
        select(made, Tool.Axe);
        stepSeconds(made, 0.1);
        select(made, WeaponId.Revolver);
        const takenAt = fireUntilTaken(made);
        expect(takenAt).toBeGreaterThan(first);
        expect(takenAt).toBe(made.character.get(GunPoseTrait)?.drawnAtSeconds);
    },
);

it("keeps the draw's end through the hold, so a shot after it is taken and the record stays drawn", ({
    createTestWorld,
}) => {
    const made = standReady(createTestWorld, 20);
    select(made, WeaponId.Revolver);
    const drawnAt = made.character.get(GunPoseTrait)?.drawnAtSeconds;
    stepSeconds(made, 1);
    expect(made.character.get(GunPoseTrait)?.drawnAtSeconds).toBe(drawnAt);
    expect(isOpen(made)).toBe(true);
    expect(fireRevolver(made)).toBe("accepted");
});

it.for([20, 60] as const)(
    "refuses, spending no round, a shot that lands with a return on the room's tick after its put-away, then takes the next press a tick on, %i ticks a second",
    (tickRate, { createTestWorld }) => {
        const made = standReady(createTestWorld, tickRate);
        select(made, WeaponId.Revolver);
        stepSeconds(made, 1);
        const old = made.character.get(GunPoseTrait)?.drawnAtSeconds ?? 0;
        const rounds =
            made.character.get(MagazineTrait)?.loaded[WeaponId.Revolver];
        expect(rounds).toBe(6);
        //  An upload stall let go across a tick's edge: the put-away runs
        //  on one room tick, and the return with the shot the page fired on
        //  the old draw, as its stream showed it, on the next, where the
        //  record still shows the put-away.
        writeCommand(requireAuthority(made.world), made.player, {
            command: inventory.commands.select,
            payload: { hotbarSlot: -1 },
            entity: made.character,
        });
        made.step();
        writeCommand(requireAuthority(made.world), made.player, {
            command: inventory.commands.select,
            payload: { hotbarSlot: 0 },
            entity: made.character,
        });
        expect(fireRevolver(made)).toBe("refused");
        const next = readGameSeconds(made.world);
        expect(made.character.get(ItemInHandTrait)?.right).toBe(
            WeaponId.Revolver,
        );
        expect(
            made.character.get(MagazineTrait)?.loaded[WeaponId.Revolver],
        ).toBe(rounds);
        //  The draw over the put-away's first tick comes out from where it
        //  stands, at its end, so the next press, a tick on, fires.
        const pose = made.character.get(GunPoseTrait);
        expect(pose?.drawnAtSeconds).toBeGreaterThan(old);
        expect(pose?.drawnAtSeconds).toBe(pose?.drawnFromSeconds);
        expect(fireUntilTaken(made)).toBe(next);
    },
);
