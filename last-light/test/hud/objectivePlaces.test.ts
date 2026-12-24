// @vitest-environment node
import { afterEach, describe, expect, it, onTestFinished } from "vitest";
import {
    destroy,
    readPlayerId,
    readUnixSeconds,
    requireAuthority,
    addOrSetTrait,
    spawn,
    TransformTrait,
} from "@spawnite/engine/core";
import { Vector3 } from "three";
import {
    runAuthoritativeSystemForTest,
    writePredictedForTest,
} from "@spawnite/engine/testing";
import { InputStampTrait, idleSeconds } from "../../src/group/idle";
import { packHome, PackTrigger } from "../../src/lantern/pack";
import { smallTreeHeight } from "../../src/gathering/clearing";
import { Material, NodeKind } from "../../src/gathering/resources";
import type { NodeSite } from "../../src/gathering/bands";
import {
    createNodeScatter,
    keepPageScatter,
} from "../../src/gathering/scatter";
import {
    chooseStand,
    refreshObjectivePlace,
    woodLeaveRadius,
    woodReachRadius,
    useObjectivePlace,
    type StandHold,
} from "../../src/hud/objectivePlaces";
import { findCurrentStep } from "../../src/hud/starterChain";
import { StepPlace } from "../../src/hud/stepPlace";
import { findFirstCamp } from "../../src/hud/stepSites";
import { PieceTrait } from "@spawnite/engine/building";
import { addItem } from "@spawnite/engine/inventory";
import { setGroupRecord } from "../../src/group/group";
import { HomePiece } from "../../src/home/pieces";
import { BenchItem } from "../../src/lantern/bench";
import { LanternTrait } from "../../src/lantern/lantern";
import { readLandmarkSites } from "../../src/landmarks/sites";
import { spawnTestGroup, spawnTestLantern } from "../group/fixtures";
import { spawnCoveredTable } from "../lantern/coveredTable";
import { joinKeeper } from "../join";
import { openNight } from "../night/scene";

//  The wood step's place: the nearest stand of wood, chosen once and
//  held until it is cut, or until the player reached it and walked on, so
//  the marker never flickers between two stands.

function tree(id: string, x: number, z: number): NodeSite {
    return { id, kind: NodeKind.MarkedTree, x, z };
}

const none: ReadonlySet<string> = new Set();

describe("the nearest stand of wood", () => {
    it("chooses the nearest marked tree that stands, never a rock or a stump", () => {
        const sites = [
            { id: "rock", kind: NodeKind.OreOutcrop, x: 2, z: 0 },
            tree("stump", 4, 0),
            tree("far", 30, 0),
            tree("near", 0, 12),
        ];
        const chosen = chooseStand({
            sites,
            felled: new Set(["stump"]),
            from: { x: 0, z: 0 },
            held: null,
        });
        expect(chosen?.siteId).toBe("near");
    });

    it("breaks a tie between two stands by their id, so it never alternates", () => {
        const sites = [tree("b", 10, 0), tree("a", -10, 0)];
        for (const order of [sites, [...sites].reverse()])
            expect(
                chooseStand({
                    sites: order,
                    felled: none,
                    from: { x: 0, z: 0 },
                    held: null,
                })?.siteId,
            ).toBe("a");
    });

    it("holds its stand as the player walks nearer another", () => {
        const sites = [tree("first", 20, 0), tree("second", -24, 0)];
        let held = chooseStand({
            sites,
            felled: none,
            from: { x: 0, z: 0 },
            held: null,
        });
        expect(held?.siteId).toBe("first");
        //  Now the second is nearer by far.
        held = chooseStand({
            sites,
            felled: none,
            from: { x: -20, z: 0 },
            held,
        });
        expect(held?.siteId).toBe("first");
    });

    it("lets go of a stand once it is cut, for the nearest left", () => {
        const sites = [tree("first", 5, 0), tree("second", 0, 9)];
        const held: StandHold = { siteId: "first", isReached: true };
        const next = chooseStand({
            sites,
            felled: new Set(["first"]),
            from: { x: 5, z: 1 },
            held,
        });
        expect(next).toEqual({ siteId: "second", isReached: false });
    });

    it("marks a stand reached, and chooses again only once the player walks on past it", () => {
        const sites = [tree("first", 0, 0), tree("second", 30, 0)];
        let held: StandHold | null = { siteId: "first", isReached: false };
        held = chooseStand({
            sites,
            felled: none,
            from: { x: woodReachRadius - 0.5, z: 0 },
            held,
        });
        expect(held).toEqual({ siteId: "first", isReached: true });
        //  Still within the leave radius: held.
        held = chooseStand({
            sites,
            felled: none,
            from: { x: woodLeaveRadius - 1, z: 0 },
            held,
        });
        expect(held?.siteId).toBe("first");
        //  Walked on toward the second, past the leave radius.
        held = chooseStand({
            sites,
            felled: none,
            from: { x: woodLeaveRadius + 4, z: 0 },
            held,
        });
        expect(held).toEqual({ siteId: "second", isReached: false });
    });

    it("lets go of a stand that is no longer among the sites", () => {
        const next = chooseStand({
            sites: [tree("other", 8, 0)],
            felled: none,
            from: { x: 0, z: 0 },
            held: { siteId: "gone", isReached: false },
        });
        expect(next?.siteId).toBe("other");
    });

    it("answers null where no stand stands", () => {
        expect(
            chooseStand({
                sites: [tree("stump", 1, 1)],
                felled: new Set(["stump"]),
                from: { x: 0, z: 0 },
                held: null,
            }),
        ).toBeNull();
    });
});

describe("the current step's place on a page", () => {
    afterEach(() => useObjectivePlace.setState({ shown: null, stand: null }));

    it(
        "is the home for the bell, the nearest stand while wood is the step, the home for the pieces, then the first trip's camp",
        { timeout: 30_000 },
        async () => {
            const night = await openNight({
                second: 300,
                lanterns: [[80, 80]],
            });
            const { player, character } = joinKeeper(night.world, {
                name: "ada",
            });
            night.step(1 / 60);
            const at = character.get(TransformTrait)!.position;
            const place = (x: number, z: number, id: string) => ({
                id,
                kind: NodeKind.MarkedTree,
                x: at.x + x,
                y: 0,
                z: at.z + z,
                reach: 2,
            });
            const stopKeeping = keepPageScatter(
                night.world,
                createNodeScatter([place(30, 0, "far"), place(0, 12, "near")]),
            );
            //  Before the home stands, planting names open ground.
            refreshObjectivePlace(night.world);
            expect(useObjectivePlace.getState().shown?.place).toBe(
                StepPlace.Plot,
            );

            const playerId = readPlayerId(player);
            const home = spawnTestLantern(night.world, {
                leader: playerId,
                position: [at.x - 20, 0, at.z],
            });
            night.step(1 / 60);
            refreshObjectivePlace(night.world);
            const homeAt = home.get(TransformTrait)!.position;
            expect(useObjectivePlace.getState()).toMatchObject({
                shown: {
                    place: StepPlace.Home,
                    x: Math.round(homeAt.x),
                    z: Math.round(homeAt.z),
                },
                stand: null,
            });

            //  The first night held: the first build's wood leads.
            const group = home.get(LanternTrait)?.group;
            if (!group) throw new Error("The home has no group.");
            const authority = requireAuthority(night.world);
            setGroupRecord(authority, group, { level: 2 });
            night.step(1 / 60);
            refreshObjectivePlace(night.world);
            expect(useObjectivePlace.getState().shown).toMatchObject({
                place: StepPlace.Wood,
                x: at.x,
                z: at.z + 12,
            });

            //  Wood in the bag: the chest, at the home, leads.
            addItem(authority, character, {
                item: Material.Wood,
                count: 64,
            });
            night.step(1 / 60);
            refreshObjectivePlace(night.world);
            expect(useObjectivePlace.getState()).toMatchObject({
                shown: { place: StepPlace.Home },
                stand: null,
            });

            //  The chest and the kiln stand: the charcoal leads, at home,
            //  then the roof over the table, at home too, and with a covered
            //  table and the first rounds made the camp.
            for (const piece of [HomePiece.Chest, HomePiece.Kiln])
                spawn(authority, {
                    traits: [
                        PieceTrait({
                            piece,
                            x: 0,
                            y: 0,
                            z: 0,
                            quarterTurns: 0,
                            variant: "",
                            placedBy: playerId,
                            isStored: false,
                            storedBy: "",
                        }),
                    ],
                });
            night.step(1 / 60);
            refreshObjectivePlace(night.world);
            expect(useObjectivePlace.getState()).toMatchObject({
                shown: { place: StepPlace.Home },
            });
            addItem(authority, character, {
                item: BenchItem.RevolverCharcoalRounds,
                count: 24,
            });
            night.step(1 / 60);
            refreshObjectivePlace(night.world);
            expect(useObjectivePlace.getState()).toMatchObject({
                shown: { place: StepPlace.Home },
            });
            spawnCoveredTable(night.world, home, { placedBy: playerId });
            night.step(1 / 60);
            refreshObjectivePlace(night.world);
            const camp = findFirstCamp(readLandmarkSites(night.world), {
                x: homeAt.x,
                z: homeAt.z,
            });
            expect(camp).not.toBeNull();
            expect(useObjectivePlace.getState()).toMatchObject({
                shown: {
                    place: StepPlace.Camp,
                    x: camp?.middle.x,
                    z: camp?.middle.z,
                },
                stand: null,
            });
            stopKeeping();
        },
    );

    it(
        "shows open ground to a player past the list whose home is gone and who may plant it again",
        { timeout: 30_000 },
        async () => {
            const night = await openNight({
                second: 300,
                lanterns: [[80, 80]],
            });
            const { player, character } = joinKeeper(night.world, {
                name: "ada",
            });
            night.step(1 / 60);
            const at = character.get(TransformTrait)!.position;
            const home = spawnTestLantern(night.world, {
                leader: readPlayerId(player),
                position: [at.x - 20, 0, at.z],
                level: 3,
            });
            night.step(1 / 60);
            refreshObjectivePlace(night.world);
            //  Its step names no place while the home stands.
            expect(useObjectivePlace.getState().shown).toBeNull();
            //  The home packed: its group keeps no lantern standing, and
            //  the list's planting is long done.
            destroy(requireAuthority(night.world), home);
            night.step(1 / 60);
            refreshObjectivePlace(night.world);
            expect(useObjectivePlace.getState().shown?.place).toBe(
                StepPlace.Plot,
            );
        },
    );

    it(
        "shows a packed party lantern's open ground to a member only once the leader is idle, as the plant tool lets them plant",
        { timeout: 30_000 },
        async () => {
            const night = await openNight({
                second: 300,
                lanterns: [[80, 80]],
            });
            //  Bea joins first, so the page reads her.
            const bea = joinKeeper(night.world, { name: "bea" });
            const ada = joinKeeper(night.world, { name: "ada" });
            night.step(1 / 60);
            const at = bea.character.get(TransformTrait)!.position;
            //  The party's first lantern, before it stands: any member
            //  may plant it.
            const group = spawnTestGroup(night.world, {
                leader: readPlayerId(ada.player),
                members: [readPlayerId(ada.player), readPlayerId(bea.player)],
            });
            night.step(1 / 60);
            refreshObjectivePlace(night.world);
            expect(useObjectivePlace.getState().shown?.place).toBe(
                StepPlace.Plot,
            );
            //  Its home stands, runs dry, and packs: the first hour's
            //  planting leads again, and the leader plants while active.
            const home = spawnTestLantern(night.world, {
                group,
                position: [at.x - 20, 0, at.z],
                emptyAtSeconds: 0,
            });
            night.step(1 / 60);
            runAuthoritativeSystemForTest(
                { world: night.world, step: () => night.step(1 / 60) },
                (step) => {
                    expect(
                        packHome(step, home, PackTrigger.ByHand, "ada"),
                    ).toHaveProperty("packed");
                },
            );
            night.step(1 / 60);
            useObjectivePlace.setState({ shown: null, stand: null });
            refreshObjectivePlace(night.world);
            expect(useObjectivePlace.getState().shown).toBeNull();
            //  The leader idle past the window: any member may plant.
            addOrSetTrait(
                requireAuthority(night.world),
                ada.player,
                InputStampTrait,
                {
                    atSeconds: readUnixSeconds(night.world) - idleSeconds - 1,
                    angles: [],
                },
            );
            night.step(1 / 60);
            refreshObjectivePlace(night.world);
            expect(useObjectivePlace.getState().shown?.place).toBe(
                StepPlace.Plot,
            );
        },
    );

    it(
        "leads a level 2 party's list with the plant for whoever may plant its packed home, and with the former step for the rest and once a home stands",
        { timeout: 30_000 },
        async () => {
            const night = await openNight({
                second: 300,
                lanterns: [[80, 80]],
            });
            //  Bea joins first, so the page reads her.
            const bea = joinKeeper(night.world, { name: "bea" });
            const ada = joinKeeper(night.world, { name: "ada" });
            night.step(1 / 60);
            const at = bea.character.get(TransformTrait)!.position;
            const stopKeeping = keepPageScatter(
                night.world,
                createNodeScatter([
                    {
                        id: "near",
                        kind: NodeKind.MarkedTree,
                        x: at.x,
                        y: 0,
                        z: at.z + 12,
                        reach: 2,
                    },
                ]),
            );
            onTestFinished(stopKeeping);
            /** The leading step and the mark, once the room has written the
             *  members' views of their group. */
            const readLead = () => {
                for (let each = 0; each < 30; each++) night.step(1 / 60);
                refreshObjectivePlace(night.world);
                return [
                    findCurrentStep(night.world)?.key,
                    useObjectivePlace.getState().shown?.place,
                ];
            };
            const group = spawnTestGroup(night.world, {
                level: 2,
                leader: readPlayerId(ada.player),
                members: [readPlayerId(ada.player), readPlayerId(bea.player)],
            });
            const home = spawnTestLantern(night.world, {
                group,
                position: [at.x - 20, 0, at.z],
                emptyAtSeconds: 0,
            });
            expect(readLead()).toEqual(["build-wood", StepPlace.Wood]);
            runAuthoritativeSystemForTest(
                { world: night.world, step: () => night.step(1 / 60) },
                (step) => {
                    expect(
                        packHome(step, home, PackTrigger.ByHand, "ada"),
                    ).toHaveProperty("packed");
                },
            );
            //  The leader plants it while active, so Bea is asked for
            //  nothing she would be refused.
            expect(readLead()).toEqual(["build-wood", StepPlace.Wood]);
            addOrSetTrait(
                requireAuthority(night.world),
                ada.player,
                InputStampTrait,
                {
                    atSeconds: readUnixSeconds(night.world) - idleSeconds - 1,
                    angles: [],
                },
            );
            expect(readLead()).toEqual(["plant", StepPlace.Plot]);
            spawnTestLantern(night.world, {
                group,
                position: [at.x - 20, 0, at.z],
            });
            expect(readLead()).toEqual(["build-wood", StepPlace.Wood]);
        },
    );

    it(
        "never names a small tree a home's land cleared, and lets go of a held one once a home clears it",
        { timeout: 30_000 },
        async () => {
            const night = await openNight({
                second: 300,
                lanterns: [[80, 80]],
            });
            const { player, character } = joinKeeper(night.world, {
                name: "ada",
            });
            night.step(1 / 60);
            const at = character.get(TransformTrait)!.position;
            const standTree = (
                x: number,
                z: number,
                id: string,
                height: number,
            ) => ({
                id,
                kind: NodeKind.MarkedTree,
                x: at.x + x,
                y: 0,
                z: at.z + z,
                reach: 2,
                tree: { height, age: height / 24, pick: 0.5 },
                struckFirst: { yield: 4 },
            });
            const stopKeeping = keepPageScatter(
                night.world,
                createNodeScatter([
                    standTree(-8, 0, "small", smallTreeHeight - 4),
                    standTree(0, 20, "large", smallTreeHeight + 8),
                ]),
            );
            //  Past its first night, so the first build's wood leads; its
            //  land lies off both trees.
            spawnTestLantern(night.world, {
                leader: readPlayerId(player),
                position: [at.x + 30, 0, at.z],
                level: 2,
            });
            night.step(1 / 60);
            refreshObjectivePlace(night.world);
            expect(useObjectivePlace.getState().stand?.siteId).toBe("small");
            //  Another group's home clears the small tree it held.
            spawnTestLantern(night.world, {
                leader: "bea",
                position: [at.x - 8, 0, at.z],
            });
            night.step(1 / 60);
            refreshObjectivePlace(night.world);
            expect(useObjectivePlace.getState().stand?.siteId).toBe("large");
            //  And a fresh search passes it too.
            useObjectivePlace.setState({ shown: null, stand: null });
            refreshObjectivePlace(night.world);
            expect(useObjectivePlace.getState().stand?.siteId).toBe("large");
            stopKeeping();
        },
    );

    it(
        "lets go of a reached stand the player walks on from, for the nearest then",
        { timeout: 30_000 },
        async () => {
            const night = await openNight({
                second: 300,
                lanterns: [[80, 80]],
            });
            const { player, character } = joinKeeper(night.world, {
                name: "ada",
            });
            night.step(1 / 60);
            const at = character.get(TransformTrait)!.position;
            const start = { x: at.x, z: at.z };
            const tree = (x: number, z: number, id: string) => ({
                id,
                kind: NodeKind.MarkedTree,
                x: start.x + x,
                y: 0,
                z: start.z + z,
                reach: 2,
            });
            const stopKeeping = keepPageScatter(
                night.world,
                createNodeScatter([
                    tree(0, 12, "first"),
                    tree(30, 0, "second"),
                ]),
            );
            //  Past its first night, so the first build's wood leads.
            spawnTestLantern(night.world, {
                leader: readPlayerId(player),
                position: [start.x - 20, 0, start.z],
                level: 2,
            });
            night.step(1 / 60);
            const standAt = (x: number, z: number) => {
                writePredictedForTest(
                    character,
                    TransformTrait,
                    (previous) => ({
                        ...previous,
                        position: new Vector3(start.x + x, at.y, start.z + z),
                    }),
                );
                refreshObjectivePlace(night.world);
                return useObjectivePlace.getState().stand;
            };
            expect(standAt(0, 0)).toEqual({
                siteId: "first",
                isReached: false,
            });
            expect(standAt(0, 10)).toEqual({
                siteId: "first",
                isReached: true,
            });
            //  Past the leave radius, and nearer the second.
            expect(standAt(14, 0)).toEqual({
                siteId: "second",
                isReached: false,
            });
            stopKeeping();
        },
    );
});
