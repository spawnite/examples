// @vitest-environment node
import { expect, it } from "vitest";
import { Vector3 } from "three";
import { createQuery, HealthTrait } from "@spawnite/engine/core";
import { sendCommand } from "@spawnite/engine";
import {
    addPlayer,
    createDevtoolsActionContext,
    setCreatorClaim,
    spawnBareCharacter,
} from "@spawnite/engine/testing";
import { playtestActions } from "../../src/devtools/playtestActions";
import { formatPlaytestActionName } from "@spawnite/devtools";
import { dawnSeconds } from "../../src/night/clock";
import { BoardColumn } from "../../src/board/rules";
import {
    BoardFight,
    BoardRankingTrait,
    PineBoardTrait,
} from "../../src/board/traits";
import { CacheShare } from "../../src/pine/pay";
import { PineEnd } from "../../src/pine/rules";
import { readPostSpot } from "../../src/pine/bell";
import { openNight, type NightScene } from "../night/scene";

//  The Play tools' boards, each run as the Play tools run it on the forest
//  edge by day, and the board it promises read back from the room.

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
    return { night, player };
}

/** Runs the action named `name` with its sends reaching `night`, each
 *  followed by a step, as a page's would, and answers its line. */
async function run(night: NightScene, name: string) {
    const action = playtestActions.find(
        (each) => formatPlaytestActionName(each) === name,
    );
    if (!action) throw new Error(`No action is named ${name}.`);
    const context = createDevtoolsActionContext(night.world, {
        send: (handle, payload, ...options) => {
            const sent = sendCommand(night.world, handle, payload, ...options);
            night.step(0.6);
            return sent;
        },
    });
    const line = await action.run(context);
    night.step(0.1);
    return line;
}

const boards = createQuery(PineBoardTrait);

it("ends the Pine's event held with a full board, and a loss after two waves", async () => {
    const { night, player } = await openAsCreator();

    await run(night, "Night: the Pine's results, a win");
    const won = player.get(BoardRankingTrait);
    expect(won?.results).toMatchObject({
        fight: BoardFight.Pine,
        end: PineEnd.Held,
        counted: 8,
    });
    expect(won?.results?.columns[0].lines).toHaveLength(8);
    expect(won?.own[0]).toMatchObject({
        column: BoardColumn.Damage,
        rank: 2,
    });
    expect(won?.own[1]).toMatchObject({
        column: BoardColumn.Embers,
        rank: 1,
    });
    expect(won?.share).toBe(CacheShare.Full);
    expect(night.world.queryFirst(boards)?.get(PineBoardTrait)?.mark.wins).toBe(
        1,
    );

    await run(night, "Night: the Pine's results, a loss");
    const lost = player.get(BoardRankingTrait);
    expect(lost?.results?.end).toBe(PineEnd.Lost);
    expect(lost?.share).toBe(CacheShare.Loss);
    expect(night.world.queryFirst(boards)?.get(PineBoardTrait)?.mark.wins).toBe(
        1,
    );
}, 90_000);
