// @vitest-environment node
import { afterEach, expect, it } from "vitest";
import {
    readLocalCharacter,
    readPlayerId,
    setTrait,
    spawn,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import { PieceTrait } from "@spawnite/engine/building";
import { readWritableWorld } from "@spawnite/engine/testing";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test runs a room, as the room's testing entry serves it
import { startTestRoom, type TestRoom } from "@spawnite/room/testing";
import { game } from "../../src/game";
import { homePieces } from "../../src/home/kit";
import { readPieceCentre, type HomeCell } from "../../src/home/layout";
import { HomePiece } from "../../src/home/pieces";
import { RoofOwnerTrait } from "../../src/home/traits";
import { LanternTrait } from "../../src/lantern/lantern";
import { LanternPieceTrait } from "../../src/lantern/save";
import { spawnTestLantern } from "../group/fixtures";

//  RoofOwnerTrait crosses the real room-to-page link: a non-placing player's
//  page receives the lantern planter's resolved owner on the roof itself,
//  updates when the lantern's planter changes, and a player joining later sees
//  the current owner in the initial snapshot.

let room: TestRoom | undefined;
afterEach(async () => {
    await room?.close();
    room = undefined;
});

function findGableRoof(world: World): Entity | undefined {
    return world
        .query(PieceTrait)
        .find((piece) => piece.get(PieceTrait)?.piece === HomePiece.GableRoof);
}

it(
    "replicates RoofOwnerTrait across the room-to-page link on placement, update, and late join",
    { timeout: 120_000 },
    async () => {
        room = await startTestRoom({ game, scene: () => null });
        const [ben, cara] = await room.joinPages([
            { name: "Ben" },
            { name: "Cara" },
        ]);
        if (!ben || !cara) throw new Error("Expected Ben and Cara to join.");
        await room.playUntil(
            () =>
                readLocalCharacter(ben.world) !== null &&
                readLocalCharacter(cara.world) !== null,
            { maxSeconds: 5 },
        );

        const placerId = readPlayerId(ben.player);
        expect(placerId).not.toBe("ada");
        const cell: HomeCell = [2, 6, 0];
        const roomWorld = readWritableWorld(room.world);
        let lantern!: Entity;
        await room.runAuthoritativeSystem((step) => {
            lantern = spawnTestLantern(roomWorld, {
                position: [4, 0, 0],
                level: 3,
                planter: "ada",
            });
            spawn(step, homePieces[HomePiece.GableRoof], {
                position: readPieceCentre({
                    piece: HomePiece.GableRoof,
                    cell,
                    quarterTurns: 0,
                }),
                traits: [
                    PieceTrait({
                        piece: HomePiece.GableRoof,
                        x: cell[0],
                        y: cell[1],
                        z: cell[2],
                        quarterTurns: 0,
                        variant: "",
                        placedBy: placerId,
                        isStored: false,
                        storedBy: "",
                    }),
                    LanternPieceTrait({ lantern }),
                ],
            });
        });

        await room.playUntil(
            () =>
                findGableRoof(cara.world)?.get(RoofOwnerTrait)?.owner ===
                    "ada" &&
                findGableRoof(ben.world)?.get(RoofOwnerTrait)?.owner === "ada",
            { maxSeconds: 5 },
        );
        //  Non-placing player Cara sees the planter ("ada"), not the placer.
        expect(findGableRoof(cara.world)?.get(PieceTrait)?.placedBy).toBe(
            placerId,
        );
        expect(findGableRoof(cara.world)?.get(RoofOwnerTrait)?.owner).toBe(
            "ada",
        );

        //  Planter changes on the room -> replicates to connected pages.
        await room.runAuthoritativeSystem((step) => {
            setTrait(step, lantern, LanternTrait, { planter: "dina" });
        });
        await room.playUntil(
            () =>
                findGableRoof(cara.world)?.get(RoofOwnerTrait)?.owner ===
                    "dina" &&
                findGableRoof(ben.world)?.get(RoofOwnerTrait)?.owner === "dina",
            { maxSeconds: 5 },
        );

        //  Late joiner receives the current owner on initial snapshot.
        const eva = await room.joinPage({ name: "Eva" });
        await room.playUntil(
            () =>
                findGableRoof(eva.world)?.get(RoofOwnerTrait)?.owner === "dina",
            { maxSeconds: 5 },
        );
        expect(findGableRoof(eva.world)?.get(RoofOwnerTrait)?.owner).toBe(
            "dina",
        );
    },
);
