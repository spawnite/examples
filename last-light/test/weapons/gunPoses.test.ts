// @vitest-environment node
import { describe, expect } from "vitest";
import { Vector3 } from "three";
import {
    findClipMarks,
    findCommandResult,
    emitEvent,
    ShotJudgedEvent,
    HealthTrait,
    requireAuthority,
    UpperBodyClipTrait,
    writeCommand,
    type Entity,
} from "@spawnite/engine/core";
import {
    addPlayer,
    it,
    spawnBareCharacter,
    WorldRole,
} from "@spawnite/engine/testing";
import { addItem } from "@spawnite/engine/inventory";
import { WeaponId } from "../../src/weapons/arms";
import { arms } from "../../src/weapons/arms.plugin";
import {
    chamberedMark,
    drawSeconds,
    GunAction,
    gunClip,
    loadedMark,
    readReloadPlay,
    stowedMark,
    stowSeconds,
} from "../../src/weapons/gunClips";
import { GunPoseTrait } from "../../src/weapons/gunPoses";
import { openNight } from "../night/scene";
import { selectGun } from "./inHand";

//  The keeper's weapon clips: their marks land at the gun's own seconds,
//  and the room plays the draw, the reload and the rechamber on his upper
//  body, and holds the weapon's pose between them, on every page alike.

const noon = 300;

/** A room at noon, or a game played alone where `isRoom` is false, with
 *  a keeper carrying every weapon and their rounds, held long enough to
 *  load a whole reload. */
async function openKeeper(isRoom = true) {
    const night = await openNight({
        second: noon,
        lanterns: [[80, 80]],
        role: isRoom ? WorldRole.Room : undefined,
    });
    const character = spawnBareCharacter(night.world, {
        position: new Vector3(0, 0, 0),
        facing: Math.PI,
        health: HealthTrait.schema,
    });
    const player = addPlayer(night.world, {
        name: "ann",
        account: "ann",
        controlled: character,
    });
    const authority = requireAuthority(night.world);
    //  A gun's plain rounds never run out.
    for (const gun of [WeaponId.Revolver, WeaponId.Rifle])
        addItem(authority, character, { item: gun, count: 1 });
    //  A keeper joins with the gun on 1 drawn; these cases start empty-handed.
    selectGun(night.world, { player, character }, null);
    night.step(3.5);
    return { night, player, character };
}

type Keeper = Awaited<ReturnType<typeof openKeeper>>;

/** Takes `gun` in hand through the hotbar, or none, and steps a tick. */
function sendDraw(
    { night, player, character }: Keeper,
    gun: WeaponId | "none",
) {
    selectGun(night.world, { player, character }, gun === "none" ? null : gun);
    night.step(1 / 30);
}

/** Starts a reload of `rounds` of `gun` with `loaded` in, and steps a
 *  tick; answers the request's id. */
function sendReload(
    { night, player }: Keeper,
    gun: WeaponId,
    loaded: number,
    rounds: number,
) {
    const request = writeCommand(requireAuthority(night.world), player, {
        command: arms.commands.reload,
        payload: { gun, loaded, rounds },
    });
    night.step(1 / 30);
    return request;
}

const readUpper = (character: Entity) => character.get(UpperBodyClipTrait);

/** Draws `gun` and steps past the draw. */
function draw(keeper: Keeper, gun: WeaponId) {
    sendDraw(keeper, gun);
    keeper.night.step(drawSeconds);
}

/** That `character`'s upper body plays nothing for `gun`, so its held
 *  pose holds it lowered, and the pose's record says the hold. */
function expectHold(character: Entity, gun: WeaponId) {
    expect(readUpper(character)?.name ?? "").toBe("");
    expect(character.get(GunPoseTrait)).toMatchObject({
        gun,
        play: 0,
        action: GunAction.Draw,
    });
}

describe("the keeper's weapon clips", () => {
    it("mark a reload's end and the rechamber's at the guns' own seconds", () => {
        const marks = (gun: WeaponId, action: GunAction) =>
            findClipMarks(gunClip(gun, action));
        //  The design's table: six rounds a round each 0.4 s, 2.4 s for six;
        //  five by a stripper clip in 3 s, or a round each 0.5 s; a 1.3 s
        //  bolt cycle.
        expect(marks(WeaponId.Revolver, GunAction.Reload)?.[loadedMark]).toBe(
            2.4000000000000004,
        );
        expect(marks(WeaponId.Rifle, GunAction.Reload)?.[loadedMark]).toBe(3);
        expect(marks(WeaponId.Rifle, GunAction.TopUp)?.[loadedMark]).toBe(2.5);
        expect(
            marks(WeaponId.Rifle, GunAction.Rechamber)?.[chamberedMark],
        ).toBe(1.3);
        //  The weapons round's 0.4 s for the stow, each gun's.
        for (const gun of [WeaponId.Revolver, WeaponId.Rifle])
            expect(marks(gun, GunAction.Stow)?.[stowedMark]).toBe(0.4);
    });

    it("plays a reload of a few rounds from the clip's tail, so its end mark lands as the last goes in", () => {
        expect(readReloadPlay(WeaponId.Revolver, 4, 2)).toEqual({
            clip: gunClip(WeaponId.Revolver, GunAction.Reload),
            start: expect.closeTo(1.6, 9),
        });
        //  The rifle's, keyed for 3 s and 0.5 s, at its loading kit's rate.
        expect(readReloadPlay(WeaponId.Rifle, 0, 5)).toEqual({
            clip: gunClip(WeaponId.Rifle, GunAction.Reload),
            start: 0,
            speed: 3 / 2.25,
        });
        expect(readReloadPlay(WeaponId.Rifle, 3, 2)).toEqual({
            clip: gunClip(WeaponId.Rifle, GunAction.TopUp),
            start: expect.closeTo(1.5, 9),
            speed: 0.5 / 0.375,
        });
    });

    it.each(
        [WeaponId.BlackwoodRevolver, WeaponId.HeartwoodRevolver].flatMap(
            (gun) => [0, 2].map((loaded) => ({ gun, loaded })),
        ),
    )(
        "plays the $gun's speedloader through 1.2 s from $loaded rounds, its loaded mark as it ends",
        async ({ gun, loaded }) => {
            const keeper = await openKeeper();
            addItem(requireAuthority(keeper.night.world), keeper.character, {
                item: gun,
                count: 1,
            });
            draw(keeper, gun);
            sendReload(keeper, gun, loaded, 6);
            const reload = readUpper(keeper.character)?.name;
            expect(reload, gun).toBe(gunClip(gun, GunAction.Reload));
            keeper.night.step(1.05);
            expect(readUpper(keeper.character)?.name, gun).toBe(reload);
            keeper.night.step(0.2);
            expectHold(keeper.character, gun);
        },
    );

    it("draws a weapon onto the upper body, then leaves it to the gun's held pose", async () => {
        const keeper = await openKeeper();
        sendDraw(keeper, WeaponId.Revolver);
        expect(readUpper(keeper.character)).toMatchObject({
            name: gunClip(WeaponId.Revolver, GunAction.Draw),
            start: 0,
            hold: true,
        });
        keeper.night.step(1);
        expectHold(keeper.character, WeaponId.Revolver);
        sendDraw(keeper, "none");
        expect(readUpper(keeper.character)).toMatchObject({
            name: gunClip(WeaponId.Revolver, GunAction.Stow),
            start: 0,
            hold: true,
        });
    });

    it("puts a weapon away with its stow and lets go of the upper body at its stowed mark", async () => {
        const keeper = await openKeeper();
        draw(keeper, WeaponId.Rifle);
        sendDraw(keeper, "none");
        keeper.night.step(stowSeconds - 0.1);
        expect(readUpper(keeper.character)?.name).toBe(
            gunClip(WeaponId.Rifle, GunAction.Stow),
        );
        keeper.night.step(0.15);
        expect(readUpper(keeper.character)?.name).toBe("");
    });

    it("draws a weapon put away again before its stow ends", async () => {
        const keeper = await openKeeper();
        draw(keeper, WeaponId.Revolver);
        sendDraw(keeper, "none");
        keeper.night.step(0.1);
        sendDraw(keeper, WeaponId.Revolver);
        //  From where the stow stood, about a third of the way down.
        expect(readUpper(keeper.character)).toMatchObject({
            name: gunClip(WeaponId.Revolver, GunAction.Draw),
            hold: true,
            start: expect.closeTo(drawSeconds - 0.1 - 1 / 30, 1),
        });
        keeper.night.step(stowSeconds);
        expectHold(keeper.character, WeaponId.Revolver);
    });

    it("puts a weapon away mid-draw from where its draw stands, and lets go as it reaches the holster", async () => {
        const keeper = await openKeeper();
        sendDraw(keeper, WeaponId.Rifle);
        keeper.night.step(0.1);
        sendDraw(keeper, "none");
        expect(readUpper(keeper.character)).toMatchObject({
            name: gunClip(WeaponId.Rifle, GunAction.Stow),
            start: expect.closeTo(stowSeconds - 0.1 - 1 / 30, 1),
        });
        keeper.night.step(0.2);
        expect(readUpper(keeper.character)?.name).toBe("");
    });

    it("plays a reload as it starts and leaves the gun to its held pose at its loaded mark", async () => {
        const keeper = await openKeeper();
        draw(keeper, WeaponId.Revolver);
        sendReload(keeper, WeaponId.Revolver, 4, 2);
        expect(readUpper(keeper.character)).toMatchObject({
            name: gunClip(WeaponId.Revolver, GunAction.Reload),
            start: expect.closeTo(1.6, 9),
        });
        keeper.night.step(0.6);
        expect(readUpper(keeper.character)?.name).toBe(
            gunClip(WeaponId.Revolver, GunAction.Reload),
        );
        keeper.night.step(0.3);
        expectHold(keeper.character, WeaponId.Revolver);
    });

    it("keeps the rounds a reload loads, so every page shows the clip it holds", async () => {
        const keeper = await openKeeper();
        draw(keeper, WeaponId.Rifle);
        sendReload(keeper, WeaponId.Rifle, 0, 2);
        expect(keeper.character.get(GunPoseTrait)).toMatchObject({
            action: GunAction.Reload,
            rounds: 2,
        });
        keeper.night.step(3.1);
        expect(keeper.character.get(GunPoseTrait)?.rounds).toBe(0);
    });

    it("refuses a reload of a weapon not in hand", async () => {
        const keeper = await openKeeper();
        draw(keeper, WeaponId.Revolver);
        const request = sendReload(keeper, WeaponId.Rifle, 0, 5);
        expect(
            findCommandResult(keeper.night.world, keeper.player, request),
        ).toMatchObject({ reason: "not-held" });
        expectHold(keeper.character, WeaponId.Revolver);
    });

    it("rechambers the rifle after each shot the room takes, and leaves it to its held pose at its chambered mark", async () => {
        const keeper = await openKeeper();
        draw(keeper, WeaponId.Rifle);
        //  As the room's judge raises it between two steps.
        emitEvent(requireAuthority(keeper.night.world), ShotJudgedEvent, {
            shooter: keeper.character,
            weapon: WeaponId.Rifle,
            origin: new Vector3(0, 1.6, 0),
            end: new Vector3(0, 1.6, 20),
            hits: [],
        });
        keeper.night.step(1 / 30);
        expect(readUpper(keeper.character)).toMatchObject({
            name: gunClip(WeaponId.Rifle, GunAction.Rechamber),
            start: 0,
        });
        keeper.night.step(1.2);
        expect(readUpper(keeper.character)?.name).toBe(
            gunClip(WeaponId.Rifle, GunAction.Rechamber),
        );
        keeper.night.step(0.15);
        expectHold(keeper.character, WeaponId.Rifle);
    });

    it("closes a hand reload on a shot, as a fire press does", async () => {
        const keeper = await openKeeper();
        draw(keeper, WeaponId.Revolver);
        sendReload(keeper, WeaponId.Revolver, 1, 5);
        emitEvent(requireAuthority(keeper.night.world), ShotJudgedEvent, {
            shooter: keeper.character,
            weapon: WeaponId.Revolver,
            origin: new Vector3(0, 1.6, 0),
            end: new Vector3(0, 1.6, 20),
            hits: [],
        });
        keeper.night.step(1 / 30);
        expectHold(keeper.character, WeaponId.Revolver);
    });

    it("holds again as the page says a fire press closed its reload, alone too", async () => {
        const keeper = await openKeeper(false);
        draw(keeper, WeaponId.Revolver);
        sendReload(keeper, WeaponId.Revolver, 1, 5);
        expect(readUpper(keeper.character)?.name).toBe(
            gunClip(WeaponId.Revolver, GunAction.Reload),
        );
        sendReload(keeper, WeaponId.Revolver, 2, 0);
        expectHold(keeper.character, WeaponId.Revolver);
    });

    it("keeps the rechamber a shot starts as its fire press closes a top-up", async () => {
        const keeper = await openKeeper();
        draw(keeper, WeaponId.Rifle);
        sendReload(keeper, WeaponId.Rifle, 3, 2);
        expect(readUpper(keeper.character)?.name).toBe(
            gunClip(WeaponId.Rifle, GunAction.TopUp),
        );
        //  The judged shot and the page's word in the same step.
        emitEvent(requireAuthority(keeper.night.world), ShotJudgedEvent, {
            shooter: keeper.character,
            weapon: WeaponId.Rifle,
            origin: new Vector3(0, 1.6, 0),
            end: new Vector3(0, 1.6, 20),
            hits: [],
        });
        sendReload(keeper, WeaponId.Rifle, 2, 0);
        expect(readUpper(keeper.character)?.name).toBe(
            gunClip(WeaponId.Rifle, GunAction.Rechamber),
        );
    });
});
