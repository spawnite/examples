import { Vector3 } from "three";
import {
    createQuery,
    HealthTrait,
    readGameSeconds,
    readTickRate,
    readUnixSeconds,
    requireAuthority,
    setTrait,
    type Entity,
    type PlayerEntity,
} from "@spawnite/engine/core";
import {
    addPlayer,
    runAuthoritativeSystemForTest,
    spawnBareCharacter,
} from "@spawnite/engine/testing";
import { dawnSeconds } from "../../src/night/clock";
import { destroySiege, SiegeTrait } from "../../src/night/siege";
import { copyOwed, PineBellTrait, readPostSpot } from "../../src/pine/bell";
import { callPine, findPineSiege } from "../../src/pine/event";
import { openNight, type NightOptions, type NightScene } from "../night/scene";

//  The Pine's plaza as the pay's and the board's room tests open it: the
//  forest edge by day, players by the post, and a ring that opens the
//  first wave at once.

const posts = createQuery(PineBellTrait);
export type PineScene = Pick<NightScene, "world" | "step">;

const tick = (night: PineScene) => night.step(1 / readTickRate(night.world));

export const openPine = ({
    role,
    lanterns = [],
}: Pick<NightOptions, "role" | "lanterns"> = {}) =>
    openNight({
        second: dawnSeconds + 60,
        lanterns,
        pine: true,
        map: "forest-edge",
        role,
    });

/** A player and the character it plays. */
export interface Joined {
    player: PlayerEntity;
    character: Entity;
}

/** Each of `names` joined, standing in the plaza by the Pine's post. */
export function joinPlayers(
    night: Pick<PineScene, "world">,
    names: readonly string[],
): Joined[] {
    const spot = readPostSpot(night.world);
    return names.map((name, index) => {
        const character = spawnBareCharacter(night.world, {
            position: new Vector3(
                spot.x + (index % 20) * 1.2,
                spot.y,
                spot.z + 1 + Math.floor(index / 20),
            ),
            facing: 0,
            health: HealthTrait.schema,
        });
        const player = addPlayer(night.world, {
            name,
            account: name,
            controlled: character,
        });
        return { player, character };
    });
}

export const readPost = (night: Pick<PineScene, "world">) => {
    const post = night.world.queryFirst(posts);
    if (!post) throw new Error("The room stood no post.");
    return post;
};

export const requireSiege = (night: Pick<PineScene, "world">) => {
    const siege = findPineSiege(night.world);
    if (!siege) throw new Error("No Pine's event.");
    return siege;
};

/** Runs `run` as one authoritative step of the night. */
export const runStep = (
    night: PineScene,
    run: Parameters<typeof runAuthoritativeSystemForTest>[1],
) =>
    runAuthoritativeSystemForTest(
        { world: night.world, step: () => tick(night) },
        run,
    );

/** Calls the event for `ringer` with every rest lifted, then opens its
 *  first wave. The bell's clock is tested through its own press. */
export function ring(night: PineScene, ringer: Joined) {
    const ended = findPineSiege(night.world);
    if (ended) runStep(night, (step) => destroySiege(step, ended));
    const post = readPost(night);
    const bell = post.get(PineBellTrait);
    if (!bell) throw new Error("No bell.");
    setTrait(requireAuthority(night.world), post, PineBellTrait, {
        restEndsAtSeconds: readUnixSeconds(night.world),
        ringAgainAtSeconds: {},
        event: null,
        mark: {
            ...bell.mark,
            leaders: bell.mark.leaders.map((leader) => ({ ...leader })),
        },
        owed: copyOwed(bell.owed),
    });
    tick(night);
    runStep(night, (step) => callPine(step, post, ringer.player));
    tick(night);
    tick(night);
    const siege = requireSiege(night);
    const record = siege.get(SiegeTrait);
    if (!record) throw new Error("No siege.");
    setTrait(requireAuthority(night.world), siege, SiegeTrait, {
        ...record,
        stageEndAtSeconds: readGameSeconds(night.world),
    });
    tick(night);
}
