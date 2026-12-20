// @vitest-environment node
import { expect, it } from "vitest";
import { Vector3 } from "three";
import { HealthTrait, readUnixSeconds } from "@spawnite/engine/core";
import {
    addPlayer,
    spawnBareCharacter,
    WorldRole,
} from "@spawnite/engine/testing";
import {
    homeFadeAfterSeconds,
    homeFadeSeconds,
    HomeFadeTrait,
    readFadeEdge,
} from "../../src/home/fade";
import { cycleSeconds, nightSeconds } from "../../src/night/clock";
import { columnLeaveSeconds } from "../../src/night/firstDusk";
import { openNight } from "../night/scene";
import { writeStart } from "../night/startNight";

//  A page that joins while a sweep runs out holds the same sweep as the
//  room, so it draws the home's edge where the room's rules stand it.

it("hands a page that joins mid-sweep the room's sweep, its lantern and its clock", async () => {
    const night = await openNight({
        second: cycleSeconds - nightSeconds + 1,
        role: WorldRole.Room,
    });
    const character = spawnBareCharacter(night.world, {
        position: new Vector3(2, 0, 0),
        facing: 0,
        health: HealthTrait.schema,
    });
    const ada = addPlayer(night.world, {
        name: "ada",
        account: "ada",
        controlled: character,
    });
    writeStart(night.world, ada);
    //  The ring lands in a step, its sweep in the next, then on to the
    //  middle of the home's beat.
    night.step(0.1);
    night.jumpUnix(homeFadeAfterSeconds + homeFadeSeconds / 2);
    const fade = night.world.queryFirst(HomeFadeTrait);
    const record = fade?.get(HomeFadeTrait);
    if (!fade || !record?.lantern) throw new Error("No sweep stands.");
    const edge = readFadeEdge(record, readUnixSeconds(night.world));
    expect(edge).toBeGreaterThan(0);
    expect(edge).toBeLessThan(record.radius);

    const page = await night.joinPage({ player: ada });
    page.receive();
    page.step();
    page.receive();
    const held = page.findPageEntity(fade)?.get(HomeFadeTrait);
    expect(held).toMatchObject({
        x: record.x,
        z: record.z,
        radius: record.radius,
        backAtSeconds: -1,
        //  The column's draw back, which the page's default is not.
        backForSeconds: columnLeaveSeconds,
    });
    //  The stream carries the stamp to a tenth of a millisecond.
    expect(held?.outAtSeconds).toBeCloseTo(record.outAtSeconds, 3);
    //  The page holds the lantern itself, so the two references are one
    //  entity and not both missing.
    const pageLantern = page.findPageEntity(record.lantern);
    expect(pageLantern?.isAlive()).toBe(true);
    expect(held?.lantern).toBe(pageLantern);
    //  The page's clock leads the room's by its steps; at any one moment
    //  both read the edge alike.
    if (!held) throw new Error("The page holds no sweep.");
    const pageSeconds = readUnixSeconds(page.world);
    expect(readFadeEdge(held, pageSeconds)).toBeCloseTo(
        readFadeEdge(record, pageSeconds),
        2,
    );
});
