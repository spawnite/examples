// @vitest-environment node
import { expect, it } from "vitest";
import { sendCommand } from "@spawnite/engine";
import {
    addTrait,
    CommandStatus,
    destroy,
    HealthTrait,
    InvulnerableTrait,
    requireAuthority,
} from "@spawnite/engine/core";
import { LandmarkGuardTrait } from "../../src/deep/traits";
import { setCreatorClaim } from "@spawnite/engine/testing";
import { findCampChest, isChestOffered } from "../../src/landmarks/chest";
import { readSiteState, SiteState } from "../../src/landmarks/siteStates";
import { burntCamps, type BurntCampSite } from "../../src/landmarks/sites";
import { PlaytestRefusal } from "../../src/devtools/playtest";
import { playtest } from "../../src/devtools/playtest.plugin";
import { openDeepNight } from "../deep/nightScene";

//  The creator's strike on a guarded site's nearest guard, as the
//  creator's own blow, so the map's states and the camp's chest are
//  reached in a play check without a fight: one health puts the site in
//  a fight, and a clear stands its chest to the creator's credit.

/** The first burnt camp, moved onto the meadow's middle. */
const camp: BurntCampSite = {
    ...burntCamps[0],
    middle: { x: 0, z: 0 },
    gateBearing: 0,
};

it("strikes the nearest guard into a fight, then clears its site to the sender's credit", async () => {
    const scene = await openDeepNight({ second: 600, sites: [camp] });
    const send = async <Result>(sent: Promise<Result>) => {
        scene.step(0.6);
        return await sent;
    };
    const { player, character } = scene.join("ada", 0, 40);
    setCreatorClaim(scene.world, player, true);
    scene.step(1);
    expect(
        await send(
            sendCommand(scene.world, playtest.commands.strikeGuard, {
                clear: false,
            }),
        ),
    ).toMatchObject({ status: CommandStatus.Accepted });
    expect(readSiteState(scene.world, camp.id)?.state).toBe(SiteState.Fight);
    expect(
        await send(
            sendCommand(scene.world, playtest.commands.strikeGuard, {
                clear: true,
            }),
        ),
    ).toMatchObject({ status: CommandStatus.Accepted });
    scene.step(1);
    expect(findCampChest(scene.world, camp.id)).not.toBeNull();
    expect(isChestOffered(scene.world, character, camp.id)).toBe(true);
    expect(readSiteState(scene.world, camp.id)?.state).toBe(
        SiteState.Resetting,
    );
});

it("refuses to clear a site one of whose guards has not stood, and lands no blow", async () => {
    const scene = await openDeepNight({ second: 600, sites: [camp] });
    const send = async <Result>(sent: Promise<Result>) => {
        scene.step(0.6);
        return await sent;
    };
    const { player, character } = scene.join("ada", 0, 35);
    setCreatorClaim(scene.world, player, true);
    scene.step(1);
    //  Every point of the 45 m ring within 40 m of a player, slot 0's
    //  post clear of all of them, slot 1's 27.5 m from the last. Slot 1's
    //  guard gone without a fall, as one that slept, cannot stand again.
    scene.moveTo(character, 0, 48);
    scene.join("bo", 48, 0);
    scene.join("cy", -48, 0);
    scene.join("di", 0, -48);
    scene.join("ed", -35, 0);
    scene.step(1);
    const asleep = scene.world
        .query(LandmarkGuardTrait)
        .find((guard) => guard.get(LandmarkGuardTrait)?.slot === 1);
    if (!asleep) throw new Error("slot 1 has no guard");
    destroy(requireAuthority(scene.world), asleep);
    scene.step(1);
    expect(
        await send(
            sendCommand(scene.world, playtest.commands.strikeGuard, {
                clear: true,
            }),
        ),
    ).toMatchObject({
        status: CommandStatus.Refused,
        reason: PlaytestRefusal.SiteNotClearable,
    });
    const standing = scene.world
        .query(LandmarkGuardTrait)
        .find((guard) => guard.get(LandmarkGuardTrait)?.slot === 0)
        ?.get(HealthTrait);
    expect(standing?.current).toBe(standing?.maximum);
    expect(findCampChest(scene.world, camp.id)).toBeNull();
});

it("lands no blow of a clear when one guard refuses it, so both stand whole and no chest stands", async () => {
    const scene = await openDeepNight({ second: 600, sites: [camp] });
    const send = async <Result>(sent: Promise<Result>) => {
        scene.step(0.6);
        return await sent;
    };
    const { player } = scene.join("ada", 0, 40);
    setCreatorClaim(scene.world, player, true);
    scene.step(1);
    const guards = scene.world
        .query(LandmarkGuardTrait)
        .filter((guard) => (guard.get(LandmarkGuardTrait)?.slot ?? -1) >= 0);
    expect(guards).toHaveLength(2);
    //  The second refuses every blow.
    const refusing = guards.find(
        (guard) => guard.get(LandmarkGuardTrait)?.slot === 1,
    );
    if (!refusing) throw new Error("slot 1 has no guard");
    addTrait(requireAuthority(scene.world), refusing, InvulnerableTrait);
    expect(
        await send(
            sendCommand(scene.world, playtest.commands.strikeGuard, {
                clear: true,
            }),
        ),
    ).toMatchObject({
        status: CommandStatus.Refused,
        reason: PlaytestRefusal.StrikeRefused,
    });
    for (const guard of guards) {
        const health = guard.get(HealthTrait);
        expect(health?.current).toBe(health?.maximum);
    }
    scene.step(1);
    expect(findCampChest(scene.world, camp.id)).toBeNull();
});
