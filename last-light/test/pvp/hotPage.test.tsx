// @vitest-environment node
import { expect, it, onTestFinished, vi } from "vitest";
import {
    CharacterSpawn,
    createGameWorld,
    defineGame,
    Landscape,
    mountHeadlessScene,
    stepSeconds,
} from "@spawnite/engine";
import {
    addOrSetTrait,
    dealDamage,
    findCharacter,
    isHitSpared,
    readInstigator,
    readPlayerId,
    holdInput,
    readUnixSeconds,
    removeTrait,
    requireAuthority,
    teleport,
    TransformTrait,
    type Entity,
    type PlayerEntity,
    type World,
} from "@spawnite/engine/core";
import {
    addPlayer,
    joinPage,
    readWritableWorld,
    setUnixSeconds,
    setWorldRole,
    WorldRole,
} from "@spawnite/engine/testing";
import { characters } from "@spawnite/engine/characters";
import { game } from "../../src/game";
import {
    combatMarkSeconds,
    CombatMarkTrait,
    readCombatMarkSeconds,
} from "../../src/pvp/mark";
import { WeaponId } from "../../src/weapons/arms";
import { PvpRefusal, readPvpRefusal } from "../../src/pvp/rule";
import { start } from "../deep/scene";
import { spawnTestGroup, spawnTestLantern } from "../group/fixtures";
import { hotCases, place, type CaseSide } from "./hotCases";

//  The page predicts what the room decides, by the same rule: every case
//  of `hot.test.ts` asked on the room and on the page of Eve, who stands
//  by, and a fight followed on the shooter's own page through a hit, a
//  chase out of the zone, a second hit and the mark's end. The meadow is
//  mounted as a room and the page joins it. A teleport on the room does
//  not move the page's own predicted character, so the cases move the
//  fighters on a bystander's page, and the shooter walks on her own. The zone is the same stand-in: the zone
//  every x from 20, past the home line every x from -20.
vi.mock("../../src/pvp/zone", () => ({
    isInPvpZone: (at: { x: number }) => at.x >= 20,
    isPastHomeLine: (at: { x: number }) => at.x >= -20,
}));

function Scene() {
    return (
        <Landscape map="meadow">
            <CharacterSpawn position={[-30, 0, -30]} />
        </Landscape>
    );
}

/** The meadow mounted on a new world of `role`, closed when the case
 *  ends. */
async function mount(role: WorldRole) {
    const world = createGameWorld(
        defineGame({
            name: game.name,
            start: game.start,
            plugins: game.plugins,
        }),
    );
    setWorldRole(readWritableWorld(world), role);
    const mounted = await mountHeadlessScene(Scene, world);
    onTestFinished(async () => {
        await mounted.unmount();
        mounted.world.destroy();
    });
    return mounted;
}

/** The rule's answer on `world` to `from`'s hit on `to`: its refusal,
 *  and whether the engine's own question spares it. */
function ask(world: World, from: Entity, to: Entity) {
    return {
        refusal: readPvpRefusal(world, from, to),
        isSpared: isHitSpared(world, to, {
            instigator: readInstigator(world, from),
        }),
    };
}

/** A meadow room with a level-1 light 16 m round (40, 25), Ada, Bo, Cy in
 *  Ada's group, and Eve, each standing at the spawn but Ada at `adaAt`,
 *  and the page of the player `viewer` names joined to it. */
async function openRoom(
    viewer: "ada" | "eve",
    adaAt: { x: number; z: number } = { x: 30, z: 0 },
) {
    const room = await mount(WorldRole.Room);
    const writable = readWritableWorld(room.world);
    setUnixSeconds(writable, start);
    spawnTestLantern(writable, {
        position: [40, 0, 25],
        emptyAtSeconds: start + 86_400,
        planter: "cy",
    });
    const players = {
        ada: addPlayer(writable, { name: "ada" }),
        bo: addPlayer(writable, { name: "bo" }),
        cy: addPlayer(writable, { name: "cy" }),
        eve: addPlayer(writable, { name: "eve" }),
    };
    spawnTestGroup(writable, {
        leader: readPlayerId(players.ada),
        members: [readPlayerId(players.ada), readPlayerId(players.cy)],
    });
    const characterOf = (player: PlayerEntity) => {
        const character = findCharacter(room.world, player);
        if (!character) throw new Error("A player has no character.");
        return character;
    };
    /** Stands `player`'s character at `at`, on the room. */
    const moveTo = (player: PlayerEntity, at: { x: number; z: number }) =>
        teleport(requireAuthority(writable), characterOf(player), {
            position: { x: at.x, y: 0.5, z: at.z },
            keepVelocity: false,
        });
    //  The viewer's own character stands where it starts before the page
    //  joins, since the page predicts it after.
    moveTo(players.ada, adaAt);
    stepSeconds(room, 0.5);
    const page = await mount(WorldRole.Page);
    const joined = joinPage(room.world, readWritableWorld(page.world), {
        player: players[viewer],
    });
    joined.receive();
    /** The room steps and the page takes what it sent. */
    const sync = () => {
        for (let tick = 0; tick < 10; tick++) {
            stepSeconds(room, 0.05);
            joined.receive();
            joined.step();
        }
    };
    /** `player`'s character on the room and on the page. */
    const sides = (player: PlayerEntity) => {
        const onRoom = characterOf(player);
        const onPage = joined.findPageEntity(onRoom);
        if (!onPage) throw new Error("The page holds no such character.");
        return { onRoom, onPage };
    };
    /** The rule's answer to `from`'s hit on `to` on the room and on the
     *  page. */
    const askBoth = (from: PlayerEntity, to: PlayerEntity) => {
        const [dealer, target] = [sides(from), sides(to)];
        return {
            onRoom: ask(room.world, dealer.onRoom, target.onRoom),
            onPage: ask(page.world, dealer.onPage, target.onPage),
        };
    };
    return { room, writable, page, joined, players, moveTo, sync, askBoth };
}

it("predicts on a bystander's page every answer the room gives", async () => {
    const { writable, room, players, moveTo, sync, askBoth } =
        await openRoom("eve");
    /** Stands `player` as `side` has it, on the room. */
    const stand = (player: PlayerEntity, side: CaseSide, isTarget: boolean) => {
        moveTo(player, place(side, isTarget));
        if (side.isMarked)
            addOrSetTrait(requireAuthority(writable), player, CombatMarkTrait, {
                untilSeconds: readUnixSeconds(room.world) + combatMarkSeconds,
            });
        else if (player.has(CombatMarkTrait))
            removeTrait(requireAuthority(writable), player, CombatMarkTrait);
    };
    expect(hotCases.length).toBeGreaterThan(10);
    for (const row of hotCases) {
        stand(players.ada, row.dealer, false);
        stand(players.bo, row.target, true);
        sync();
        const { onRoom, onPage } = askBoth(players.ada, players.bo);
        expect({ name: row.name, ...onRoom }).toEqual({
            name: row.name,
            refusal: row.refusal,
            isSpared: row.refusal !== null,
        });
        expect({ name: row.name, ...onPage }).toEqual({
            name: row.name,
            ...onRoom,
        });
    }
    //  Ada's groupmate Cy, both in the zone.
    stand(players.ada, hotCases[0].dealer, false);
    stand(players.cy, hotCases[0].target, true);
    sync();
    const grouped = askBoth(players.ada, players.cy);
    expect(grouped.onRoom.refusal).toBe(PvpRefusal.SameGroup);
    expect(grouped.onPage).toEqual(grouped.onRoom);
}, 60_000);

it("predicts on the shooter's own page through a hit, a chase out of the zone, a second hit and the mark's end", async () => {
    const { room, writable, page, joined, players, moveTo, sync, askBoth } =
        await openRoom("ada");
    const { ada, bo } = players;
    moveTo(bo, { x: 36, z: 0 });
    sync();
    /** `entity` as the page holds it. */
    const onPage = <Found extends Entity>(entity: Found) => {
        const found = joined.findPageEntity(entity);
        if (!found) throw new Error("The page holds no such entity.");
        return found;
    };
    /** The seconds of each fighter's mark, as the page reads them. */
    const marks = () => ({
        ada: readCombatMarkSeconds(page.world, onPage(ada)),
        bo: readCombatMarkSeconds(page.world, onPage(bo)),
    });
    const [adaCharacter, boCharacter] = [ada, bo].map((player) => {
        const character = findCharacter(room.world, player);
        if (!character) throw new Error("A fighter has no character.");
        return character;
    });
    /** A mark just started, read through the page's clock, which runs
     *  about a second behind the room's. */
    const expectWhole = (seconds: number) =>
        expect(Math.abs(seconds - combatMarkSeconds)).toBeLessThan(2);
    /** Moves the room's Unix clock `seconds` on; the page's follows it
     *  within about a second of the room's steps. */
    const jump = (seconds: number) => {
        setUnixSeconds(writable, readUnixSeconds(room.world) + seconds);
        for (let round = 0; round < 3; round++) sync();
    };
    /** Ada's revolver hit on Bo on the room: its refusal. */
    const hit = () => {
        const refusal = dealDamage(requireAuthority(writable), boCharacter, {
            amount: 20,
            source: adaCharacter,
            weapon: WeaponId.Revolver,
        });
        sync();
        return refusal;
    };
    //  Both in the zone: the page predicts the hit, and reads both marks.
    expect(askBoth(ada, bo).onPage.refusal).toBeNull();
    expect(hit()).toBeNull();
    expectWhole(marks().ada);
    expectWhole(marks().bo);
    //  Bo runs out of the zone: marked, he can still be fought.
    moveTo(bo, { x: 0, z: 0 });
    jump(10);
    expect(marks().bo).toBeLessThan(combatMarkSeconds - 9);
    expect(askBoth(ada, bo)).toEqual({
        onRoom: { refusal: null, isSpared: false },
        onPage: { refusal: null, isSpared: false },
    });
    //  Ada follows him out on her own page, as her held move walks it, and
    //  the room stands her where her page did; marked, she is hot there.
    holdInput(joined, characters.inputs.move, { x: -1, y: 0 });
    const ownCharacter = onPage(adaCharacter);
    for (let tick = 0; tick < 600; tick++) {
        stepSeconds(room, 1 / 60);
        joined.receive();
        joined.step();
        if ((ownCharacter.get(TransformTrait)?.position.x ?? 0) < 14) break;
    }
    holdInput(joined, characters.inputs.move, { x: 0, y: 0 });
    const walked = ownCharacter.get(TransformTrait)?.position;
    if (!walked) throw new Error("Ada's page holds no place for her.");
    expect(walked.x).toBeLessThan(20);
    moveTo(ada, { x: walked.x, z: walked.z });
    sync();
    //  Outside the zone on both copies as the rule is asked.
    expect(ownCharacter.get(TransformTrait)?.position.x).toBeLessThan(20);
    expect(adaCharacter.get(TransformTrait)?.position.x).toBeLessThan(20);
    expect(askBoth(ada, bo)).toEqual({
        onRoom: { refusal: null, isSpared: false },
        onPage: { refusal: null, isSpared: false },
    });
    //  The second hit starts both marks again.
    expect(hit()).toBeNull();
    expectWhole(marks().ada);
    expectWhole(marks().bo);
    //  The marks clear, and Bo outside the zone can no longer be fought.
    jump(combatMarkSeconds + 5);
    expect(marks()).toEqual({ ada: 0, bo: 0 });
    const cleared = { refusal: PvpRefusal.OutsidePvp, isSpared: true };
    expect(askBoth(ada, bo)).toEqual({ onRoom: cleared, onPage: cleared });
}, 60_000);
