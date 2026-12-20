// @vitest-environment node
import { expect } from "vitest";
import { Vector3 } from "three";
import { addItem, inventory } from "@spawnite/engine/inventory";
import {
    addTrait,
    box,
    definePrefab,
    DownedTrait,
    findCommandResult,
    OneShotClipTrait,
    ItemInHandTrait,
    readTickRate,
    removeTrait,
    requireAuthority,
    stopClip,
    spawn,
    UpperBodyClipTrait,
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
import { GatherRefusal } from "../../src/gathering/gather";
import { gathering } from "../../src/gathering/gathering.plugin";
import { chopClip } from "../../src/gathering/resources";
import { ToolItem } from "../../src/gathering/kinds";
import { Tool } from "../../src/gathering/tool";
import { WeaponId } from "../../src/weapons/arms";
import { arms } from "../../src/weapons/arms.plugin";
import { MagazineTrait } from "../../src/weapons/rules";
import {
    drawSeconds,
    GunAction,
    gunClip,
    stowSeconds,
} from "../../src/weapons/gunClips";
import {
    isReturnInHand,
    isToolCarried,
    isToolShownInHand,
    readMountedTool,
    readToolInView,
    ToolCarryAction,
    ToolCarryTrait,
} from "../../src/woodsman/toolCarry";
import { readShownFinish, ToolFinish } from "../../src/woodsman/toolFinish";
import {
    toolClips,
    toolEquipSeconds,
    toolLetGoSeconds,
    toolTakenSeconds,
} from "../../src/woodsman/toolPose";

const floor = definePrefab("toolCarryTestFloor", {
    collider: { shape: box({ size: [20, 1, 20] }) },
});

interface Ready {
    world: WritableWorld;
    step: (steps?: number) => void;
    character: Entity;
    player: PlayerEntity;
}

/** A keeper on a floor with the revolver, the axe and the pick in his
 *  bag, his hand empty. */
function standReady(createTestWorld: CreateTestWorld): Ready {
    const made = createTestWorld({ plugins: game.plugins });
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
    for (const item of [WeaponId.Revolver, Tool.Axe, Tool.Pick])
        addItem(authority, character, { item, count: 1 });
    made.step();
    return { ...made, character, player };
}

/** Selects the hotbar position that holds `item`, as the player's key
 *  does, or puts the hand's item away for null. */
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
    //  The revolver's own slot, or the empty second weapon slot before the
    //  tools', which puts a gun away.
    const slots = item === WeaponId.Revolver ? [0] : [1, 2, 3, 4];
    for (const hotbarSlot of slots) {
        press(hotbarSlot);
        if (made.character.get(ItemInHandTrait)?.right === item) return;
    }
    throw new Error(`No hotbar slot holds ${item}.`);
}

function stepSeconds(made: Ready, seconds: number) {
    made.step(Math.max(Math.round(seconds * readTickRate(made.world)), 1));
}

const upper = (made: Ready) => made.character.get(UpperBodyClipTrait)?.name;
const carry = (made: Ready) => made.character.get(ToolCarryTrait);

it("takes the hatchet from his belt on its hotbar key and carries it once the equip ends", ({
    createTestWorld,
}) => {
    const made = standReady(createTestWorld);
    select(made, null);
    stepSeconds(made, 1);
    select(made, Tool.Axe);
    expect(carry(made)).toMatchObject({
        tool: Tool.Axe,
        action: ToolCarryAction.Equip,
    });
    expect(upper(made)).toBe(toolClips[Tool.Axe].equip);
    stepSeconds(made, toolEquipSeconds[Tool.Axe] + 0.05);
    expect(carry(made)).toMatchObject({
        tool: Tool.Axe,
        action: ToolCarryAction.Carry,
    });
});

it("stows the revolver first, then takes the hatchet, near Rust's second in all", ({
    createTestWorld,
}) => {
    const made = standReady(createTestWorld);
    select(made, WeaponId.Revolver);
    stepSeconds(made, 1);
    select(made, Tool.Axe);
    stepSeconds(made, 0.1);
    expect(upper(made)).toBe(gunClip(WeaponId.Revolver, GunAction.Stow));
    expect(carry(made)?.tool ?? null).toBeNull();
    stepSeconds(made, stowSeconds);
    expect(upper(made)).toBe(toolClips[Tool.Axe].equip);
    stepSeconds(made, toolEquipSeconds[Tool.Axe]);
    expect(carry(made)?.action).toBe(ToolCarryAction.Carry);
    expect(stowSeconds + toolEquipSeconds[Tool.Axe]).toBeLessThanOrEqual(1.2);
});

it("puts the hatchet back at his belt before the revolver comes out", ({
    createTestWorld,
}) => {
    const made = standReady(createTestWorld);
    select(made, Tool.Axe);
    stepSeconds(made, 1.5);
    select(made, WeaponId.Revolver);
    expect(carry(made)).toMatchObject({
        tool: Tool.Axe,
        action: ToolCarryAction.Unequip,
    });
    expect(upper(made)).toBe(toolClips[Tool.Axe].unequip);
    stepSeconds(made, 0.7);
    expect(carry(made)?.tool ?? null).toBeNull();
    expect(upper(made)).toBe(gunClip(WeaponId.Revolver, GunAction.Draw));
});

it("lowers the hatchet away and raises the pick, one after the other", ({
    createTestWorld,
}) => {
    const made = standReady(createTestWorld);
    select(made, Tool.Axe);
    stepSeconds(made, 1.5);
    select(made, Tool.Pick);
    expect(upper(made)).toBe(toolClips[Tool.Axe].unequip);
    stepSeconds(made, 0.7);
    expect(carry(made)).toMatchObject({
        tool: Tool.Pick,
        action: ToolCarryAction.Equip,
    });
    expect(upper(made)).toBe(toolClips[Tool.Pick].equip);
    stepSeconds(made, toolEquipSeconds[Tool.Pick] + 0.05);
    expect(carry(made)?.action).toBe(ToolCarryAction.Carry);
});

it("finishes the revolver's stow when the hatchet is chosen part-way and then the pick, and takes the pick from an empty hand", ({
    createTestWorld,
}) => {
    const made = standReady(createTestWorld);
    select(made, WeaponId.Revolver);
    stepSeconds(made, 1);
    select(made, Tool.Axe);
    stepSeconds(made, 0.15);
    select(made, Tool.Pick);
    expect(upper(made)).toBe(gunClip(WeaponId.Revolver, GunAction.Stow));
    expect(carry(made)?.tool ?? null).toBeNull();
    stepSeconds(made, stowSeconds);
    expect(carry(made)).toMatchObject({
        tool: Tool.Pick,
        action: ToolCarryAction.Equip,
    });
    expect(upper(made)).toBe(toolClips[Tool.Pick].equip);
});

it("draws the revolver again with no tool when the hotbar goes gun, tool, gun quickly", ({
    createTestWorld,
}) => {
    const made = standReady(createTestWorld);
    select(made, WeaponId.Revolver);
    stepSeconds(made, 1);
    select(made, Tool.Axe);
    stepSeconds(made, 0.1);
    select(made, WeaponId.Revolver);
    for (let tick = 0; tick < readTickRate(made.world); tick++) {
        made.step();
        expect(carry(made)?.tool ?? null).toBeNull();
    }
    expect(upper(made) ?? "").not.toBe(toolClips[Tool.Axe].equip);
});

it("takes the hatchet again when its key is pressed while it goes back to his belt, once its return ends", ({
    createTestWorld,
}) => {
    const made = standReady(createTestWorld);
    select(made, Tool.Axe);
    stepSeconds(made, 1.5);
    select(made, null);
    stepSeconds(made, 0.1);
    expect(carry(made)?.action).toBe(ToolCarryAction.Unequip);
    select(made, Tool.Axe);
    stepSeconds(made, 0.7 + toolEquipSeconds[Tool.Axe] + 0.1);
    expect(carry(made)).toMatchObject({
        tool: Tool.Axe,
        action: ToolCarryAction.Carry,
    });
});

it("takes the hatchet from his belt again where its equip is cut short, never counting it carried", ({
    createTestWorld,
}) => {
    const made = standReady(createTestWorld);
    select(made, Tool.Axe);
    stepSeconds(made, 0.1);
    const cut = carry(made)?.play ?? 0;
    stopClip(requireAuthority(made.world), made.character, { play: cut });
    made.step();
    expect(isToolCarried(made.character, Tool.Axe)).toBe(false);
    stepSeconds(made, 0.1);
    expect(carry(made)).toMatchObject({
        tool: Tool.Axe,
        action: ToolCarryAction.Equip,
    });
    expect(carry(made)?.play).not.toBe(cut);
    expect(upper(made)).toBe(toolClips[Tool.Axe].equip);
    stepSeconds(made, toolEquipSeconds[Tool.Axe] + 0.05);
    expect(carry(made)?.action).toBe(ToolCarryAction.Carry);
});

/** Downs him for `seconds` and wakes him, as a knockout and a revive do. */
function downFor(made: Ready, seconds: number) {
    const authority = requireAuthority(made.world);
    addTrait(authority, made.character, DownedTrait);
    stepSeconds(made, seconds);
    removeTrait(authority, made.character, DownedTrait);
    made.step();
}

it("carries the hatchet once he wakes where its equip ran past its end while he was down", ({
    createTestWorld,
}) => {
    const made = standReady(createTestWorld);
    select(made, null);
    stepSeconds(made, 1);
    select(made, Tool.Axe);
    stepSeconds(made, 0.1);
    downFor(made, toolEquipSeconds[Tool.Axe] + 0.5);
    made.step(2);
    expect(carry(made)).toMatchObject({
        tool: Tool.Axe,
        action: ToolCarryAction.Carry,
    });
});

it("takes the pick once he wakes where the hatchet's return passed its let-go while he was down", ({
    createTestWorld,
}) => {
    const made = standReady(createTestWorld);
    select(made, Tool.Axe);
    stepSeconds(made, toolEquipSeconds[Tool.Axe] + 0.1);
    select(made, Tool.Pick);
    stepSeconds(made, 0.1);
    expect(carry(made)?.action).toBe(ToolCarryAction.Unequip);
    downFor(made, toolEquipSeconds[Tool.Axe] + 0.5);
    made.step(2);
    expect(carry(made)).toMatchObject({
        tool: Tool.Pick,
        action: ToolCarryAction.Equip,
    });
});

it("lets a hatchet still at his belt go with no return where another tool is chosen before the equip's grab", ({
    createTestWorld,
}) => {
    const made = standReady(createTestWorld);
    select(made, null);
    stepSeconds(made, 1);
    select(made, Tool.Axe);
    stepSeconds(made, toolTakenSeconds[Tool.Axe] / 2);
    select(made, Tool.Pick);
    made.step();
    expect(upper(made)).not.toBe(toolClips[Tool.Axe].unequip);
    expect(carry(made)).toMatchObject({
        tool: Tool.Pick,
        action: ToolCarryAction.Equip,
    });
});

it("shows the tool in his hand during its equip only from the equip's grab, and not while the page has no clip for it", () => {
    const equip = { tool: Tool.Axe, action: ToolCarryAction.Equip, play: 7 };
    const clip = toolClips[Tool.Axe].equip;
    expect(isToolShownInHand(equip, undefined)).toBe(false);
    expect(
        isToolShownInHand(equip, { clip: "idle", timeSeconds: 1, play: 7 }),
    ).toBe(false);
    expect(
        isToolShownInHand(equip, {
            clip,
            timeSeconds: toolTakenSeconds[Tool.Axe] - 0.01,
            play: 7,
        }),
    ).toBe(false);
    expect(
        isToolShownInHand(equip, {
            clip,
            timeSeconds: toolTakenSeconds[Tool.Axe],
            play: 7,
        }),
    ).toBe(true);
    //  An earlier equip's play of the same clip, fading out, is not his.
    expect(
        isToolShownInHand(equip, {
            clip,
            timeSeconds: toolTakenSeconds[Tool.Axe],
            play: 4,
        }),
    ).toBe(false);
});

it("keeps the tool in his hand during its return until the page draws the return, and lets it go at the return's let-go", () => {
    const unequip = {
        tool: Tool.Axe,
        action: ToolCarryAction.Unequip,
        play: 7,
    };
    const clip = toolClips[Tool.Axe].unequip;
    expect(isToolShownInHand(unequip, undefined)).toBe(true);
    expect(
        isToolShownInHand(unequip, {
            clip,
            timeSeconds: toolLetGoSeconds[Tool.Axe] - 0.01,
            play: 7,
        }),
    ).toBe(true);
    expect(
        isToolShownInHand(unequip, {
            clip,
            timeSeconds: toolLetGoSeconds[Tool.Axe],
            play: 7,
        }),
    ).toBe(false);
    expect(
        isToolShownInHand(unequip, {
            clip: gunClip(WeaponId.Revolver, GunAction.Draw),
            timeSeconds: 0,
            play: 8,
        }),
    ).toBe(false);
});

it("keeps the tool in his hand on a page still drawing its equip past the grab, its carry or a stroke when the return is chosen", () => {
    const unequip = {
        tool: Tool.Axe,
        action: ToolCarryAction.Unequip,
        play: 9,
    };
    const { equip, carry } = toolClips[Tool.Axe];
    //  The page draws the record a frame or two before the clip, so the
    //  equip, the carry or a stroke is still drawn: the hatchet stays in
    //  hand until the return is, rather than going to the belt and back.
    expect(
        isToolShownInHand(unequip, {
            clip: equip,
            timeSeconds: toolTakenSeconds[Tool.Axe] + 0.05,
            play: 8,
        }),
    ).toBe(true);
    expect(
        isToolShownInHand(unequip, { clip: carry, timeSeconds: 0, play: 8 }),
    ).toBe(true);
    expect(
        isToolShownInHand(unequip, {
            clip: chopClip,
            timeSeconds: 0.4,
            play: 8,
        }),
    ).toBe(true);
    //  An equip drawn short of its grab still has the hatchet at the belt.
    expect(
        isToolShownInHand(unequip, {
            clip: equip,
            timeSeconds: toolTakenSeconds[Tool.Axe] - 0.05,
            play: 8,
        }),
    ).toBe(false);
});

it("keeps each tool in hand on a late page through its own return after the room clears the record, and lets it go at the let-go", () => {
    for (const tool of [Tool.Axe, Tool.Pick]) {
        const unequip = { tool, action: ToolCarryAction.Unequip, play: 7 };
        const cleared = { tool: null, action: ToolCarryAction.Carry, play: 0 };
        const letGo = toolLetGoSeconds[tool];
        const drawn = (timeSeconds: number, play = 7) => ({
            clip: toolClips[tool].unequip,
            timeSeconds,
            play,
        });
        //  The page sees the return chosen while it still draws the carry,
        //  then draws the return.
        let view = readToolInView(unequip, undefined, null);
        expect(view.shown).toBe(tool);
        view = readToolInView(unequip, drawn(0.1), view.follow);
        expect(view.shown).toBe(tool);
        //  The room clears the record at its let-go; the page draws 0.04 s
        //  behind it, so the tool is still in his fist.
        view = readToolInView(cleared, drawn(letGo - 0.04), view.follow);
        expect(view.shown).toBe(tool);
        view = readToolInView(cleared, drawn(letGo), view.follow);
        expect(view.shown).toBeNull();
        expect(view.follow).toBeNull();
        view = readToolInView(cleared, undefined, view.follow);
        expect(view.shown).toBeNull();
        //  The next tool's equip comes before the page has drawn the end of
        //  this one's return: the returning tool stays until its let-go.
        const other = tool === Tool.Axe ? Tool.Pick : Tool.Axe;
        const equipOther = {
            tool: other,
            action: ToolCarryAction.Equip,
            play: 8,
        };
        view = readToolInView(unequip, drawn(0.1), null);
        view = readToolInView(equipOther, drawn(letGo - 0.04), view.follow);
        expect(view.shown).toBe(tool);
        view = readToolInView(
            equipOther,
            { clip: toolClips[other].equip, timeSeconds: 0, play: 8 },
            view.follow,
        );
        expect(view.shown).not.toBe(tool);
        expect(view.follow).toBeNull();
        //  An older return of the same clip, still drawn, is not the one
        //  the record ended: the tool went to his belt at its let-go.
        view = readToolInView(unequip, undefined, null);
        view = readToolInView(cleared, drawn(0.1, 5), view.follow);
        expect(view.shown).toBeNull();
        expect(isToolShownInHand(unequip, drawn(0.1, 5))).toBe(false);
    }
});

it("keeps each tool in hand on a page that skipped its return's record, and lets it go on a page that skipped its return's draw", () => {
    for (const tool of [Tool.Axe, Tool.Pick]) {
        const carried = { tool, action: ToolCarryAction.Carry, play: 0 };
        const unequip = { tool, action: ToolCarryAction.Unequip, play: 7 };
        const cleared = { tool: null, action: ToolCarryAction.Carry, play: 0 };
        const letGo = toolLetGoSeconds[tool];
        const drawn = (timeSeconds: number) => ({
            clip: toolClips[tool].unequip,
            timeSeconds,
            play: 7,
        });
        //  A page that stalled through the whole return record: it goes
        //  from the carry to the room's clear, and draws the return late.
        let view = readToolInView(carried, undefined, null);
        expect(view.shown).toBe(tool);
        view = readToolInView(cleared, drawn(letGo - 0.04), view.follow);
        expect(view.shown).toBe(tool);
        view = readToolInView(cleared, drawn(letGo), view.follow);
        expect(view.shown).toBeNull();
        view = readToolInView(cleared, undefined, view.follow);
        expect(view.shown).toBeNull();
        //  A page that saw the return chosen, then stalled past its end:
        //  it never draws the return, and his hand is empty from then on.
        view = readToolInView(unequip, undefined, null);
        expect(view.shown).toBe(tool);
        view = readToolInView(cleared, undefined, view.follow);
        expect(view.shown).toBeNull();
        expect(view.follow).toBeNull();
        view = readToolInView(cleared, undefined, view.follow);
        expect(view.shown).toBeNull();
    }
});

it("swings nothing while the hatchet's equip plays, on the room", ({
    createTestWorld,
}) => {
    const made = standReady(createTestWorld);
    select(made, Tool.Axe);
    const asked = writeCommand(requireAuthority(made.world), made.player, {
        command: gathering.commands.swingFree,
        payload: {},
        entity: made.character,
    });
    made.step();
    expect(findCommandResult(made.world, made.player, asked)).toMatchObject({
        reason: GatherRefusal.Swinging,
    });
    expect(made.character.get(OneShotClipTrait)?.name ?? "").toBe("");
});

it("stops a reload under way when the hatchet is chosen: the stow wins, the room keeps the rounds it had, then the hatchet comes", ({
    createTestWorld,
}) => {
    const made = standReady(createTestWorld);
    select(made, WeaponId.Revolver);
    stepSeconds(made, 1);
    const loaded = () =>
        made.character.get(MagazineTrait)?.loaded[WeaponId.Revolver];
    const before = loaded();
    writeCommand(requireAuthority(made.world), made.player, {
        command: arms.commands.reload,
        payload: { gun: WeaponId.Revolver, loaded: 0, rounds: 6 },
    });
    stepSeconds(made, 0.1);
    select(made, Tool.Axe);
    stepSeconds(made, 0.1);
    expect(upper(made)).toBe(gunClip(WeaponId.Revolver, GunAction.Stow));
    stepSeconds(made, stowSeconds + toolEquipSeconds[Tool.Axe]);
    expect(carry(made)).toMatchObject({
        tool: Tool.Axe,
        action: ToolCarryAction.Carry,
    });
    //  The room loads a round only on the page's load of it, so a reload
    //  cut short leaves the magazine as it stood.
    expect(loaded()).toBe(before);
});

//  The page's trigger holds while `useIsToolInRightHand` reads a tool in this
//  record (`src/weapons/WoodsmanGuns.tsx`), and draws a gun only once the
//  hotbar's item in hand is one, so these two read the windows of a swap
//  on the records the room keeps, tick by tick.

it("names no gun in his hand from the tick the hatchet is chosen, so the page's trigger has no gun to fire through the revolver's stow", ({
    createTestWorld,
}) => {
    const made = standReady(createTestWorld);
    select(made, WeaponId.Revolver);
    stepSeconds(made, 1);
    select(made, Tool.Axe);
    for (let tick = 0; tick < readTickRate(made.world); tick++) {
        expect(made.character.get(ItemInHandTrait)?.right).toBe(Tool.Axe);
        made.step();
    }
});

it("keeps the hatchet in the room's tool record on every tick of its return, until the revolver's draw starts", ({
    createTestWorld,
}) => {
    const made = standReady(createTestWorld);
    select(made, Tool.Axe);
    stepSeconds(made, 1.5);
    select(made, WeaponId.Revolver);
    const draw = gunClip(WeaponId.Revolver, GunAction.Draw);
    let ticks = 0;
    while (upper(made) !== draw) {
        expect(carry(made)?.tool).toBe(Tool.Axe);
        made.step();
        ticks++;
        expect(ticks).toBeLessThan(readTickRate(made.world));
    }
    expect(ticks).toBeGreaterThanOrEqual(
        Math.floor(toolLetGoSeconds[Tool.Axe] * readTickRate(made.world)),
    );
    expect(carry(made)?.tool ?? null).toBeNull();
});

it("mounts the tool his hand draws, lets it go in the render its record clears unless the page still draws its return, and mounts a new equip only once drawn", () => {
    const carry = { tool: Tool.Axe, action: ToolCarryAction.Carry, play: 0 };
    const cleared = { tool: null, action: ToolCarryAction.Carry, play: 0 };
    const unequip = { ...carry, action: ToolCarryAction.Unequip, play: 9 };
    const drawn = { tool: Tool.Axe, play: 0 };
    expect(readMountedTool(drawn, carry, null)).toBe(Tool.Axe);
    expect(readMountedTool(null, carry, null)).toBe(null);
    //  A page that skipped the stow: the record clears with no return
    //  followed, and the gun mounts in the same render.
    expect(readMountedTool(drawn, cleared, null)).toBe(null);
    expect(readMountedTool(drawn, undefined, null)).toBe(null);
    //  A page that still draws the return keeps the tool to its let-go.
    const { follow } = readToolInView(unequip, undefined, null);
    expect(readMountedTool(drawn, cleared, follow)).toBe(Tool.Axe);
    //  The record names the pick: the hatchet goes as the pick's equip
    //  starts.
    expect(readMountedTool(drawn, { ...carry, tool: Tool.Pick }, null)).toBe(
        null,
    );
    //  The same hatchet equipped again, both records arriving between
    //  two poses: its new play mounts only once the page draws its grab.
    const again = { tool: Tool.Axe, action: ToolCarryAction.Equip, play: 12 };
    expect(readMountedTool(drawn, again, null)).toBe(null);
    expect(readMountedTool({ tool: Tool.Axe, play: 12 }, again, null)).toBe(
        Tool.Axe,
    );
});

it.each<[string, Parameters<typeof isReturnInHand>, boolean]>([
    [
        "carried",
        [
            { tool: Tool.Axe, play: 0 },
            { tool: Tool.Axe, action: ToolCarryAction.Carry, play: 0 },
            null,
        ],
        false,
    ],
    [
        "drawn from its own equip's grab",
        [
            { tool: Tool.Axe, play: 12 },
            { tool: Tool.Axe, action: ToolCarryAction.Equip, play: 12 },
            null,
        ],
        false,
    ],
    [
        "going back as the room records",
        [
            { tool: Tool.Axe, play: 9 },
            { tool: Tool.Axe, action: ToolCarryAction.Unequip, play: 9 },
            null,
        ],
        true,
    ],
    [
        "drawn going back after the room cleared its record",
        [
            { tool: Tool.Axe, play: 9 },
            undefined,
            { tool: Tool.Axe, play: 9, drawn: true },
        ],
        true,
    ],
    [
        "drawn going back while the room equips the same tool again",
        [
            { tool: Tool.Axe, play: 9 },
            { tool: Tool.Axe, action: ToolCarryAction.Equip, play: 12 },
            { tool: Tool.Axe, play: 9, drawn: true },
        ],
        true,
    ],
    [
        "drawn while the room names the other tool",
        [
            { tool: Tool.Axe, play: 0 },
            { tool: Tool.Pick, action: ToolCarryAction.Equip, play: 12 },
            null,
        ],
        true,
    ],
])(
    "reads the tool in his hand as returning where it is %s",
    (_, args, expected) => {
        expect(isReturnInHand(...args)).toBe(expected);
    },
);

it("names the play that put the tool in his hand, so the same tool equipped again while the page still draws its return mounts only from its own grab", () => {
    const unequip = {
        tool: Tool.Axe,
        action: ToolCarryAction.Unequip,
        play: 9,
    };
    const equip = { tool: Tool.Axe, action: ToolCarryAction.Equip, play: 12 };
    let view = readToolInView(unequip, undefined, null);
    expect(view.play).toBe(9);
    //  The room equips it again while the page still draws the return.
    view = readToolInView(
        equip,
        { clip: toolClips[Tool.Axe].unequip, timeSeconds: 0.2, play: 9 },
        view.follow,
    );
    expect(view.shown).toBe(Tool.Axe);
    expect(view.play).toBe(9);
    //  The hatchet the page draws is still play 9's return, so it keeps
    //  the finish the page saw it carried with, not the next equip's, and
    //  an outgoing tier the page never saw draws none.
    const isReturning = isReturnInHand(
        { tool: Tool.Axe, play: view.play },
        equip,
        view.follow,
    );
    expect(isReturning).toBe(true);
    const finishOf = (seen: { tool: Tool; finish: ToolFinish } | null) =>
        readShownFinish({
            rightItem: ToolItem.HeartwoodAxe,
            shownTool: Tool.Axe,
            isReturning,
            seen,
        });
    expect(finishOf(null)).toBe(null);
    expect(finishOf({ tool: Tool.Axe, finish: ToolFinish.Blackwood })).toBe(
        ToolFinish.Blackwood,
    );
    //  The return drawn past, before the new grab: the hatchet goes.
    const drawn = { tool: Tool.Axe, play: view.play };
    view = readToolInView(
        equip,
        { clip: toolClips[Tool.Axe].equip, timeSeconds: 0.05, play: 12 },
        view.follow,
    );
    expect(view.shown).toBe(null);
    expect(readMountedTool(drawn, equip, view.follow)).toBe(null);
});

/** Fires the revolver on the room's next tick, as the player's page sends
 *  a shot, and answers the room's word on it. */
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

//  The room takes a shot only from a drawn gun, as its own pose of the
//  gun records the draw: none while a tool goes back to his belt, none
//  through the draw, and one from the draw's end.

it("refuses on the room a shot sent while the hatchet goes back to his belt", ({
    createTestWorld,
}) => {
    const made = standReady(createTestWorld);
    select(made, Tool.Axe);
    stepSeconds(made, 1.5);
    select(made, WeaponId.Revolver);
    expect(carry(made)?.action).toBe(ToolCarryAction.Unequip);
    expect(fireRevolver(made)).toBe("refused");
});

it("refuses on the room a shot sent on the tick after the revolver comes to hand from an empty hand", ({
    createTestWorld,
}) => {
    const made = standReady(createTestWorld);
    select(made, WeaponId.Revolver);
    expect(upper(made)).toBe(gunClip(WeaponId.Revolver, GunAction.Draw));
    expect(fireRevolver(made)).toBe("refused");
});

it("takes the revolver's shot on the room once its draw ends", ({
    createTestWorld,
}) => {
    const made = standReady(createTestWorld);
    select(made, WeaponId.Revolver);
    stepSeconds(made, drawSeconds);
    expect(fireRevolver(made)).toBe("accepted");
});
