// @vitest-environment node
import { expect, it } from "vitest";
import {
    addTrait,
    destroy,
    readAudience,
    readAudienceMembers,
    readTickIndex,
    readWorldTick,
    requireAuthority,
    type AudienceEntity,
} from "@spawnite/engine/core";
import { addPlayer, readWritableWorld } from "@spawnite/engine/testing";
import { NightRole } from "../../src/night/record";
import { NightResultTrait } from "../../src/night/result";
import { spawnSealedRoster } from "../../src/night/siege";
import { openDeepNight } from "../deep/nightScene";

//  Who a night's result reaches: its listed players' pages alone, kept as
//  a listed player joins after the settlement, and ended with its roster.

it("reaches its listed players on the write and refresh ticks, and ends with its roster", async () => {
    const scene = await openDeepNight({ second: 600, tickRate: 20 });
    const { world } = scene;
    const writable = readWritableWorld(world);
    const ada = addPlayer(writable, { name: "Ada", account: "ada" });
    addPlayer(writable, { name: "Fay", account: "fay" });
    const authority = requireAuthority(writable);
    const tick = readTickIndex(readWorldTick(world));
    const untilBoundary = (5 - (tick % 5)) % 5;
    if (untilBoundary > 0) scene.step(untilBoundary / 20);
    const roster = spawnSealedRoster(authority, ["ada", "ben"]);
    const listed = (account: string) => ({
        account,
        name: account,
        role: NightRole.Member,
        creatures: 1,
        damage: 30,
        flame: 0,
        revives: 0,
        leads: [],
    });
    addTrait(authority, roster, NightResultTrait, {
        rows: [listed("ada"), listed("ben")],
    });
    const members = () => {
        const audience = readAudience(world, roster);
        return typeof audience === "string"
            ? []
            : readAudienceMembers(world, audience as AudienceEntity);
    };
    //  Made in the step the result is written, whatever the clock.
    scene.step(1 / 20);
    expect(members()).toEqual([ada]);
    const ben = addPlayer(writable, { name: "Ben", account: "ben" });
    scene.step(2 / 20);
    expect(members()).toEqual([ada]);
    scene.step(1 / 20);
    expect(members()).toEqual([ada, ben]);
    const audience = readAudience(world, roster);
    destroy(authority, roster);
    scene.step(1 / 20);
    expect(typeof audience !== "string" && audience.isAlive()).toBe(false);
});
