// @vitest-environment node
import { describe, expect, it } from "vitest";
import { dealDamage, requireAuthority, setTrait } from "@spawnite/engine/core";
import { countRestoringEmbers } from "../../src/night/embers";
import {
    noteReviverActive,
    SiegeShadeTrait,
    SiegeTrait,
} from "../../src/night/siege";
import { BoardTallyTrait, reviveSeconds } from "../../src/board/tally";
import {
    joinPlayers,
    openPine,
    requireSiege,
    ring,
    runStep,
} from "../pine/pineScene";

//  What a fight adds up for its board, on the Pine's event: the health a
//  hit removed, the embers that restored flame, and a revive once a
//  revived player in 60 s (R2-7). A home night's siege tallies through the
//  same calls.

describe("the board's tally", () => {
    it("counts the health a player's hits removed, never past the creature's health, and no hit without a player", async () => {
        const night = await openPine();
        const [ada] = joinPlayers(night, ["ada"]);
        ring(night, ada);
        const siege = requireSiege(night);
        for (
            let tick = 0;
            tick < 40 && night.world.query(SiegeShadeTrait).length === 0;
            tick++
        )
            night.step(0.1);
        const [creature] = night.world.query(SiegeShadeTrait);
        if (!creature) throw new Error("No creature came out.");
        const authority = requireAuthority(night.world);
        dealDamage(authority, creature, { amount: 5 });
        dealDamage(authority, creature, {
            amount: 10,
            source: ada.character,
        });
        night.step(1 / 60);
        expect(siege.get(BoardTallyTrait)?.players.ada?.damage.value).toBe(10);
        dealDamage(authority, creature, {
            amount: 1_000,
            source: ada.character,
        });
        night.step(1 / 60);
        //  A common holds 30: 5 went to no player, 10 then 15 to Ada.
        expect(siege.get(BoardTallyTrait)?.players.ada?.damage.value).toBe(25);
    });

    it("credits a creature to the player whose hit downed it, and one nobody downed to the night alone", async () => {
        const night = await openPine();
        const [ada, ben] = joinPlayers(night, ["ada", "ben"]);
        ring(night, ada);
        const siege = requireSiege(night);
        for (
            let tick = 0;
            tick < 80 && night.world.query(SiegeShadeTrait).length < 2;
            tick++
        )
            night.step(0.1);
        const [shared, unclaimed] = night.world.query(SiegeShadeTrait);
        if (!shared || !unclaimed)
            throw new Error("Two creatures did not come out.");
        const authority = requireAuthority(night.world);
        //  Ben's hit wounds it, Ada's downs it: the kill is Ada's alone.
        dealDamage(authority, shared, { amount: 10, source: ben.character });
        dealDamage(authority, shared, { amount: 1_000, source: ada.character });
        dealDamage(authority, unclaimed, { amount: 1_000 });
        night.step(1 / 60);
        night.step(1 / 60);
        const tally = siege.get(BoardTallyTrait);
        expect(tally?.kills).toEqual({ ada: 1 });
        expect(siege.get(SiegeTrait)?.kills).toBe(2);
    });

    it("counts a revive once for each revived player in 60 s", async () => {
        const night = await openPine();
        const [ada] = joinPlayers(night, ["ada", "ben", "cy"]);
        ring(night, ada);
        const siege = requireSiege(night);
        const revives = () =>
            siege.get(BoardTallyTrait)?.players.ada?.revives.value;
        runStep(night, (step) => noteReviverActive(step, "ada", "ben"));
        runStep(night, (step) => noteReviverActive(step, "ada", "ben"));
        expect(revives()).toBe(1);
        runStep(night, (step) => noteReviverActive(step, "ada", "cy"));
        expect(revives()).toBe(2);
        //  60 s on, as the tally reads the moment Ben was revived.
        const tally = siege.get(BoardTallyTrait);
        if (!tally) throw new Error("No tally.");
        setTrait(requireAuthority(night.world), siege, BoardTallyTrait, {
            players: Object.fromEntries(
                Object.entries(tally.players).map(([account, each]) => [
                    account,
                    {
                        damage: { ...each.damage },
                        embers: { ...each.embers },
                        revives: { ...each.revives },
                    },
                ]),
            ),
            order: [...tally.order],
            names: { ...tally.names },
            kills: { ...tally.kills },
            revives: tally.revives.map((revive) => ({
                ...revive,
                atSeconds: revive.atSeconds - reviveSeconds,
            })),
        });
        runStep(night, (step) => noteReviverActive(step, "ada", "ben"));
        expect(revives()).toBe(3);
    });

    it("counts the embers that restore flame, none into a full flame", () => {
        const options = { flame: 90, fullFlame: 100, perEmber: 8 };
        expect(countRestoringEmbers({ ...options, count: 1 })).toBe(1);
        //  Two fill the 10 left; the third restores nothing.
        expect(countRestoringEmbers({ ...options, count: 3 })).toBe(2);
        expect(countRestoringEmbers({ ...options, flame: 100, count: 3 })).toBe(
            0,
        );
    });
});
