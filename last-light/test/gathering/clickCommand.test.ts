// @vitest-environment node
import { Ray, Vector3 } from "three";
import { afterEach, expect } from "vitest";
import { addItem, inventory } from "@spawnite/engine/inventory";
import {
    box,
    definePrefab,
    ItemInHandTrait,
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
import { game } from "../../src/game";
import {
    readClickCommand,
    readPressedClick,
    readReadySwingTool,
} from "../../src/gathering/SwingClick";
import { readPastReachNote } from "../../src/gathering/GatheringNodes";
import { GatherRefusal } from "../../src/gathering/gather";
import type { PlacedSite } from "../../src/gathering/forestSites";
import { NodeKind, nodeHealth } from "../../src/gathering/resources";
import { Tool } from "../../src/gathering/tool";
import { WeaponId } from "../../src/weapons/arms";
import { useGunPage } from "../../src/weapons/gunStore";

//  What a click sends from the player's page, by the node it aims at and
//  the hand: a swing with a tool
//  carried, and a swing at the air where the pick's point cannot meet the
//  stone.

const floor = definePrefab("clickCommandTestFloor", {
    collider: { shape: box({ size: [20, 1, 20] }) },
});

interface Ready {
    world: WritableWorld;
    step: (steps?: number) => void;
    character: Entity;
    player: PlayerEntity;
}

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

/** Takes `item` in hand from the hotbar, or empties the hand for null,
 *  and steps past its equip. */
function hold(made: Ready, item: string | null) {
    const press = (hotbarSlot: number) => {
        writeCommand(requireAuthority(made.world), made.player, {
            command: inventory.commands.select,
            payload: { hotbarSlot },
            entity: made.character,
        });
        made.step();
    };
    if (item === null) press(-1);
    else
        for (let hotbarSlot = 0; hotbarSlot < 6; hotbarSlot++) {
            press(hotbarSlot);
            if (made.character.get(ItemInHandTrait)?.right === item) break;
        }
    made.step(Math.round(2 * readTickRate(made.world)));
    useGunPage.setState({
        drawn: item === WeaponId.Revolver ? WeaponId.Revolver : null,
    });
}

//  The gun page is the page's store, which the next file in a worker reads.
afterEach(() => useGunPage.setState(useGunPage.getInitialState(), true));

const site = (kind: NodeKind, x: number, z: number): PlacedSite => ({
    id: `${kind}:${x}:${z}`,
    kind,
    x,
    y: 0,
    z,
    reach: 1.5,
});

it("swings the tool carried at the node, at the air with no node, and sends nothing with no tool", ({
    createTestWorld,
}) => {
    const made = standReady(createTestWorld);
    const tree = site(NodeKind.MarkedTree, 0, -1);
    hold(made, null);
    expect(readClickCommand(made.character, tree)).toBeNull();
    expect(readClickCommand(made.character, null)).toBeNull();
    hold(made, WeaponId.Revolver);
    expect(readClickCommand(made.character, tree)).toBeNull();
    hold(made, Tool.Axe);
    expect(readClickCommand(made.character, tree)).toBe("swing");
    expect(readClickCommand(made.character, null)).toBe("swingFree");
});

it("swings the pick at the air where its point cannot meet the stone's face, and at the stone where it can", ({
    createTestWorld,
}) => {
    const made = standReady(createTestWorld);
    hold(made, Tool.Pick);
    expect(
        readClickCommand(made.character, {
            ...site(NodeKind.OreOutcrop, 0, -6),
        }),
    ).toBe("swingFree");
    expect(
        readClickCommand(made.character, {
            ...site(NodeKind.OreOutcrop, 0, -1),
        }),
    ).toBe("swing");
});

it("takes a click on the node it aims at or the prompt chose before a stone past the reach, and says why a click at the air missed one by the tool in hand", ({
    createTestWorld,
}) => {
    const made = standReady(createTestWorld);
    const near = site(NodeKind.SulfurVein, 0, -1);
    const far = site(NodeKind.SulfurVein, 0, -6);
    const eyes = new Vector3(0, 1.5, 0);
    const atFar = new Ray(eyes, new Vector3(0, -1, -6).normalize());
    const atNear = new Ray(eyes, new Vector3(0, -1, -1).normalize());
    const overhead = new Ray(eyes, new Vector3(0, 1, -1).normalize());
    const press = (
        aimed: PlacedSite | null,
        chosen: PlacedSite | null,
        ray: Ray,
    ) => {
        const {
            command,
            site: pressed,
            note,
        } = readPressedClick(made.character, aimed, chosen, () =>
            readPastReachNote(
                [near, far],
                ray,
                { x: 0, y: 0, z: 0 },
                readReadySwingTool(made.character) ?? undefined,
                () => nodeHealth,
            ),
        );
        return { command, site: pressed?.id ?? null, note };
    };
    for (const [tool, pastReach] of [
        [Tool.Pick, GatherRefusal.OutOfReach],
        [Tool.Axe, GatherRefusal.WrongTool],
    ] as const) {
        hold(made, tool);
        //  The prompt's node, the crosshair level over it on a far stone.
        expect(press(null, near, atFar)).toEqual({
            command: "swing",
            site: near.id,
            note: null,
        });
        expect(press(near, null, atNear)).toEqual({
            command: "swing",
            site: near.id,
            note: null,
        });
        expect(press(null, null, atFar)).toEqual({
            command: "swingFree",
            site: null,
            note: pastReach,
        });
        expect(press(null, null, overhead)).toEqual({
            command: "swingFree",
            site: null,
            note: null,
        });
    }
});
