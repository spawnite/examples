// @vitest-environment node
import { afterEach, expect, it } from "vitest";
import {
    dealDamage,
    definePlugin,
    FiredShotsTrait,
    defineSystem,
    HealthTrait,
    Phase,
    readControlled,
    readLocalCharacter,
    readTickIndex,
    requireAuthority,
    sendCommand,
    setTrait,
    TransformTrait,
    type Entity,
} from "@spawnite/engine/core";
import { inventory } from "@spawnite/engine/inventory";
import { readWritableWorld } from "@spawnite/engine/testing";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test runs a room, as the room's testing entry serves it
import {
    startTestRoom,
    type TestPage,
    type TestRoom,
} from "@spawnite/room/testing";
import { game } from "../../src/game";
import { startGetUpGrace } from "../../src/night/grace";
import { WeaponId } from "../../src/weapons/arms";
import { useGunPage } from "../../src/weapons/gunStore";
import { followItemInHand } from "../../src/weapons/pageGuns";
import { MagazineTrait } from "../../src/weapons/rules";

//  The get-up grace over a real room: a hit inside each of the room's
//  steps meets the grace until the room takes the keeper's shot, which it
//  judges as the step before the tick the shot names ends, and lands from
//  that tick on. A dry pull ends nothing. test/night/soloDown.test.ts holds the grace's other rules on
//  one world.

let room: TestRoom | undefined;
afterEach(async () => {
    await room?.close();
    room = undefined;
});

/** A room on the default ground and one page: about 10 s on a quiet
 *  machine, so a busy one needs room past vitest's default. */
const roomTestMilliseconds = 180_000;

const loaded = (keeper: Entity) =>
    keeper.get(MagazineTrait)?.loaded[WeaponId.Revolver] ?? 0;

/** The keeper each room step hits, and what each hit met: the room's tick
 *  it came in, and whether it landed. */
const hits = {
    keeper: null as Entity | null,
    log: [] as { tick: number; isLanded: boolean }[],
};

/** Hits `hits.keeper` for 10 inside each of the room's steps, among the
 *  game's rules, then gives the health back, so the keeper never falls. */
const hitter = definePlugin(() => ({
    name: "test-grace-hitter",
    systems: [
        defineSystem({
            name: "hitKeeper",
            phase: Phase.Rules,
            run: (step) => {
                const keeper = hits.keeper;
                if (!step.authoritative || !keeper?.isAlive()) return;
                const health = keeper.get(HealthTrait);
                if (!health) return;
                dealDamage(step, keeper, { amount: 10 });
                const after = keeper.get(HealthTrait)?.current ?? 0;
                hits.log.push({
                    tick: readTickIndex(step.tick),
                    isLanded: after < health.current,
                });
                setTrait(step, keeper, HealthTrait, health);
            },
        }),
    ],
}));

/** Sends a revolver shot from Ada's page, straight up from her eyes,
 *  stamped `tick` where given; answers its number. */
function shoot(ada: TestPage, own: Entity, tick?: number) {
    const feet = own.get(TransformTrait)?.position;
    if (!feet) throw new Error("Ada's keeper stands nowhere.");
    return ada.sendShot({
        weapon: WeaponId.Revolver,
        origin: [feet.x, feet.y + 1.5, feet.z],
        direction: [0, 1, 0],
        ...(tick !== undefined && { tick }),
    });
}

/** Sets the revolver's rounds on `keeper` in the room. */
function setLoaded(opened: TestRoom, keeper: Entity, count: number) {
    const record = keeper.get(MagazineTrait);
    if (!record) throw new Error("No magazine.");
    setTrait(
        requireAuthority(readWritableWorld(opened.world)),
        keeper,
        MagazineTrait,
        { loaded: { ...record.loaded, [WeaponId.Revolver]: count } },
    );
}

it(
    "refuses every hit inside the room's steps before the tick the keeper's shot names, a dry pull ending nothing, and lands each one from it",
    { timeout: roomTestMilliseconds },
    async () => {
        hits.keeper = null;
        hits.log.length = 0;
        room = await startTestRoom({
            game,
            scene: () => null,
            tickRate: 20,
            testPlugins: [hitter()],
        });
        const opened = room;
        const [ada] = await opened.joinPages([{ name: "Ada" }]);
        const [keeper] = readControlled(opened.world, ada.player);
        if (!keeper) throw new Error("Ada has no keeper.");
        await opened.playUntil(() => readLocalCharacter(ada.world) !== null, {
            maxSeconds: 5,
        });
        const own = readLocalCharacter(ada.world);
        if (!own) throw new Error("Ada's page has no own keeper.");
        useGunPage.setState({ drawn: null });
        ada.onStep(() => followItemInHand(ada.world, own));
        const picked = sendCommand(
            ada.world,
            inventory.commands.select,
            { hotbarSlot: 0 },
            { entity: own },
        );
        expect((await opened.playUntil(picked)).status).toBe("accepted");
        await opened.play(1.5);
        expect(loaded(keeper)).toBe(6);
        startGetUpGrace(opened.world, keeper, 60);
        hits.keeper = keeper;
        //  A dry pull: the room refuses it, and the grace holds.
        setLoaded(opened, keeper, 0);
        const dry = shoot(ada, own);
        await opened.play(0.5);
        expect(loaded(keeper)).toBe(0);
        //  The room judged it and refused it under the ammo rule.
        expect(
            keeper.get(FiredShotsTrait)?.recent.find((shot) => shot.id === dry),
        ).toMatchObject({ refusal: { rule: "ammo" } });
        setLoaded(opened, keeper, 6);
        //  Stamped for a tick ahead, which the room holds it to.
        const stamped = (hits.log.at(-1)?.tick ?? 0) + 10;
        shoot(ada, own, stamped);
        await opened.playUntil(() => loaded(keeper) === 5, { maxSeconds: 3 });
        await opened.play(0.3);
        hits.keeper = null;
        //  The room takes a shot as the step before the tick it names
        //  ends, so the hit in that tick lands, and every hit before it
        //  meets the grace.
        const before = hits.log.filter((hit) => hit.tick < stamped);
        const after = hits.log.filter((hit) => hit.tick >= stamped);
        expect(before.at(-1)?.tick).toBe(stamped - 1);
        expect(after[0]?.tick).toBe(stamped);
        expect(after.length).toBeGreaterThan(2);
        expect(before.filter((hit) => hit.isLanded)).toEqual([]);
        expect(after.filter((hit) => !hit.isLanded)).toEqual([]);
    },
);
