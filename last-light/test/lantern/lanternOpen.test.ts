// @vitest-environment node
import { describe, expect, it } from "vitest";
import { Vector3 } from "three";
import {
    createQuery,
    HealthTrait,
    InteractTrait,
    requireAuthority,
    spawn,
} from "@spawnite/engine/core";
import {
    addPlayer,
    pressInteract,
    readHeldEvents,
    runAuthoritativeSystemForTest,
    spawnBareCharacter,
} from "@spawnite/engine/testing";
import { readLanternLights } from "../../src/night/lanterns";
import { askToJoin, setNightOpen } from "../../src/night/list";
import { LanternTrait } from "../../src/lantern/lantern";
import {
    LanternOpenedEvent,
    mayOpenLantern,
} from "../../src/lantern/lanternOpen";
import { isHomeOf } from "../../src/lantern/windowState";
import { SiegeStage, SiegeTrait } from "../../src/night/siege";
import { GroupTrait } from "../../src/group/group";
import {
    readTestGroup,
    setTestGroup,
    spawnTestLantern,
} from "../group/fixtures";
import { openNight, type NightScene } from "../night/scene";

//  The lantern's window on the interact key: the room's prompt on the
//  lantern and its answer to a member's press.

const lanterns = createQuery(LanternTrait);
const noon = 600;

/** A player whose character stands at `x`. */
function joinPlayer(night: NightScene, name: string, x: number) {
    const character = spawnBareCharacter(night.world, {
        position: new Vector3(x, 0, 0),
        facing: 0,
        health: HealthTrait.schema,
    });
    addPlayer(night.world, { name, account: name, controlled: character });
    return character;
}

/** Ada's home at the origin, Ada and the stranger Bo beside it. */
async function openHome() {
    const night = await openNight({ second: noon });
    const lantern = night.world.queryFirst(lanterns);
    if (!lantern) throw new Error("No lantern.");
    setTestGroup(night.world, lantern, { leader: "ada", members: ["ada"] });
    const ada = joinPlayer(night, "ada", 1);
    const bo = joinPlayer(night, "bo", -1);
    night.step(0.1);
    return { night, lantern, ada, bo };
}

describe("the lantern's prompt", () => {
    it("stands on a group's lantern by day and gives way to the post's while its night is fought", async () => {
        const { night, lantern } = await openHome();
        expect(lantern.get(InteractTrait)?.prompt).toBe("Open the lantern");
        spawn(requireAuthority(night.world), {
            traits: [
                SiegeTrait({
                    lantern,
                    night: 3,
                    stage: SiegeStage.Wave,
                    level: 1,
                    wave: 1,
                    waves: 3,
                }),
            ],
        });
        night.step(0.1);
        expect(lantern.has(InteractTrait)).toBe(false);
    });

    it("opens a fixture's window on Interact for a player with no group", async () => {
        const night = await openNight({ second: noon });
        const lantern = night.world.queryFirst(lanterns);
        if (!lantern) throw new Error("No fixture.");
        const character = joinPlayer(night, "ada", 1);
        night.step(0.1);
        pressInteract(night.world, character, lantern, { clicked: true });
        night.step(1 / 60);
        expect(
            readHeldEvents(night.world, LanternOpenedEvent, {
                entity: lantern,
            }),
        ).toHaveLength(1);
    });

    it("agrees with the window for fixtures, occupied homes and homes that emptied", async () => {
        const night = await openNight({ second: noon });
        for (const { leader, members, canOpen } of [
            { leader: "", members: [], canOpen: true },
            { leader: "ada", members: ["ada"], canOpen: false },
            { leader: "ada", members: [], canOpen: false },
        ]) {
            const lantern = spawnTestLantern(night.world, { leader, members });
            const record = lantern.get(LanternTrait);
            const group = readTestGroup(lantern).get(GroupTrait);
            if (!record || !group) throw new Error("No home.");
            expect(mayOpenLantern(record, "bo")).toBe(canOpen);
            expect(isHomeOf(group, "bo")).toBe(canOpen);
        }
    });

    it("tells a member's page to open the window, and nobody for a stranger's press", async () => {
        const { night, lantern, ada, bo } = await openHome();
        pressInteract(night.world, bo, lantern, { clicked: true });
        night.step(1 / 60);
        expect(readHeldEvents(night.world, LanternOpenedEvent)).toEqual([]);
        night.step(1);
        pressInteract(night.world, ada, lantern, { clicked: true });
        night.step(1 / 60);
        expect(
            readHeldEvents(night.world, LanternOpenedEvent, {
                entity: lantern,
            }),
        ).toHaveLength(1);
    });

    it("tells a helper on the home's card to open its window", async () => {
        const { night, lantern, bo } = await openHome();
        runAuthoritativeSystemForTest(
            { world: night.world, step: () => night.step(1 / 60) },
            (step) => {
                const light = readLanternLights(night.world).find(
                    ({ entity }) => entity === lantern,
                );
                if (!light) throw new Error("No light.");
                setNightOpen(step, light, true);
                askToJoin(step, light, "bo");
            },
        );
        pressInteract(night.world, bo, lantern, { clicked: true });
        night.step(1 / 60);
        expect(
            readHeldEvents(night.world, LanternOpenedEvent, {
                entity: lantern,
            }),
        ).toHaveLength(1);
    });
});
