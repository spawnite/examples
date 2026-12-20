// @vitest-environment node
import { expect } from "vitest";
import {
    CommandStatus,
    findCharacter,
    readPlayerId,
    readTickRate,
    requireAuthority,
    sendCommand,
    setTrait,
    spawn,
    type Entity,
} from "@spawnite/engine/core";
import { SiegeTrait, spawnSealedRoster } from "../../src/night/siege";
import { addItem, countItem } from "@spawnite/engine/inventory";
import {
    addPlayer,
    it,
    setUnixSeconds,
    spawnBareCharacter,
    type CreateTestWorld,
} from "@spawnite/engine/testing";
import { game } from "../../src/game";
import { addToPurse, readPurse } from "../../src/gathering/purse";
import { Material } from "../../src/gathering/resources";
import {
    emberSeconds,
    FeedRefusal,
    LanternTrait,
    lanternLevels,
    readTankSeconds,
    type LanternLevel,
} from "../../src/lantern/lantern";
import { lanterns } from "../../src/lantern/lanterns.plugin";
import { spawnTestLantern } from "../group/fixtures";

const start = 1_800_000_000;
const hour = 3_600;
/** Two days of room left in a level-4 tank. */
const emptyAt = start + readTankSeconds(4) - 48 * hour;

/** Ada standing at `x` with `embers` in her purse, beside a lantern of her
 *  own at the origin at `level`, with `emptyAtSeconds` its tank's end. */
function setUp(
    createTestWorld: CreateTestWorld,
    embers: number,
    x = 2,
    { level = 4, emptyAtSeconds = emptyAt }: SetUpOptions = {},
) {
    const made = createTestWorld({ plugins: game.plugins });
    setUnixSeconds(made.world, start);
    const ada = addPlayer(made.world, {
        name: "Ada",
        controlled: spawnBareCharacter(made.world, {
            position: { x, y: 0, z: 0 },
            facing: 0,
            health: { current: 100, maximum: 100 },
        }),
    });
    const authority = requireAuthority(made.world);
    const lantern = spawnTestLantern(made.world, {
        level,
        emptyAtSeconds,
        planter: readPlayerId(ada),
    });
    const character = findCharacter(made.world, ada);
    if (!character) throw new Error("Ada has no character.");
    addToPurse(authority, ada, embers);
    const readEmptyAt = () => lantern.get(LanternTrait)?.emptyAtSeconds;
    const readHeld = () => readPurse(ada);
    /** Presses the feed with `offered` embers on its button. */
    const feed = (offered: number, fed: Entity | null = lantern) =>
        sendCommand(made.world, lanterns.commands.feed, {
            lantern: fed,
            embers: offered,
        });
    return { ...made, ada, character, lantern, readEmptyAt, readHeld, feed };
}

/** The lantern `setUp` plants beside Ada. */
interface SetUpOptions {
    level?: LanternLevel;
    emptyAtSeconds?: number;
}

it("feeds the lantern the embers in the purse, twelve hours each", async ({
    createTestWorld,
}) => {
    const { step, readEmptyAt, readHeld, feed } = setUp(createTestWorld, 3);
    const fed = feed(3);
    step();
    expect(await fed).toMatchObject({ status: CommandStatus.Accepted });
    expect(readEmptyAt()).toBe(emptyAt + 3 * emberSeconds);
    expect(readHeld()).toBe(0);
});

it("takes only what the tank holds, and leaves the rest in the purse", async ({
    createTestWorld,
}) => {
    const { world, step, readEmptyAt, readHeld, feed } = setUp(
        createTestWorld,
        10,
    );
    const fed = feed(10);
    step();
    expect(await fed).toMatchObject({ status: CommandStatus.Accepted });
    expect(readEmptyAt()).toBe(start + readTankSeconds(4));
    //  Two days of room is four embers.
    expect(readHeld()).toBe(6);
    const full = feed(6);
    step(readTickRate(world));
    expect(await full).toMatchObject({ reason: FeedRefusal.Full });
    expect(readHeld()).toBe(6);
});

it("spends no more than the button offered, and feeds no lantern but the one it named", async ({
    createTestWorld,
}) => {
    //  One ember was offered a second before the tank made room for two.
    const made = setUp(createTestWorld, 5, 2, {
        emptyAtSeconds: start + readTankSeconds(4) - 12 * hour - 60,
    });
    const fed = made.feed(1);
    made.step();
    expect(await fed).toMatchObject({ status: CommandStatus.Accepted });
    expect(made.readHeld()).toBe(4);
    expect(made.readEmptyAt()).toBe(start + readTankSeconds(4) - 60);
    //  A stale window that names another group's lantern, standing beside
    //  Ada's, feeds neither.
    const stranger = spawnTestLantern(made.world, {
        position: [3, 0, 0],
        emptyAtSeconds: emptyAt,
        planter: "bo",
    });
    setTrait(requireAuthority(made.world), made.lantern, LanternTrait, {
        emptyAtSeconds: emptyAt,
    });
    made.step(readTickRate(made.world));
    const stale = made.feed(1, stranger);
    made.step();
    expect(await stale).toMatchObject({ reason: FeedRefusal.NoLantern });
    expect(made.readHeld()).toBe(4);
    expect(made.readEmptyAt()).toBe(emptyAt);
    expect(stranger.get(LanternTrait)?.emptyAtSeconds).toBe(emptyAt);
    //  A bench's bot names none, and feeds the one it stands at.
    const bot = made.feed(1, null);
    made.step();
    expect(await bot).toMatchObject({ status: CommandStatus.Accepted });
    expect(made.readHeld()).toBe(3);
    expect(made.readEmptyAt()).toBe(emptyAt + 12 * hour);
    expect(stranger.get(LanternTrait)?.emptyAtSeconds).toBe(emptyAt);
});

it("refuses a feed with an empty purse, or away from the lantern", async ({
    createTestWorld,
}) => {
    const empty = setUp(createTestWorld, 0);
    const none = empty.feed(1);
    empty.step();
    expect(await none).toMatchObject({ reason: FeedRefusal.NoEmbers });
    expect(empty.readEmptyAt()).toBe(emptyAt);

    const far = setUp(createTestWorld, 3, 40);
    const away = far.feed(3);
    far.step();
    expect(await away).toMatchObject({ reason: FeedRefusal.NoLantern });
    expect(far.readEmptyAt()).toBe(emptyAt);
    expect(far.readHeld()).toBe(3);
});

it("takes one ember for twelve hours at every level, level 1 included, lit or dry", async ({
    createTestWorld,
}) => {
    for (const level of lanternLevels) {
        const emptyAtSeconds = start + readTankSeconds(level) - 48 * hour;
        const made = setUp(createTestWorld, 1, 2, { level, emptyAtSeconds });
        const fed = made.feed(1);
        made.step();
        expect(await fed).toMatchObject({ status: CommandStatus.Accepted });
        expect(made.readEmptyAt()).toBe(emptyAtSeconds + 12 * hour);
        expect(made.readHeld()).toBe(0);
    }
    const dry = setUp(createTestWorld, 1, 2, {
        level: 1,
        emptyAtSeconds: start - hour,
    });
    const fed = dry.feed(1);
    dry.step();
    expect(await fed).toMatchObject({ status: CommandStatus.Accepted });
    expect(dry.readEmptyAt()).toBe(start + 12 * hour);
});

it("feeds carried embers first, then banked, and answers how many of each it took", async ({
    createTestWorld,
}) => {
    const made = setUp(createTestWorld, 5);
    addItem(requireAuthority(made.world), made.character, {
        item: Material.Ember,
        count: 2,
    });
    //  Two days of room is four embers: the 2 carried, then 2 banked.
    const fed = made.feed(5);
    made.step();
    expect(await fed).toMatchObject({
        status: CommandStatus.Accepted,
        value: { carried: 2, banked: 2 },
    });
    expect(countItem(made.character, Material.Ember)).toBe(0);
    expect(made.readHeld()).toBe(3);
});

it("refuses a feed from a player with no embers, carried or banked", async ({
    createTestWorld,
}) => {
    const made = setUp(createTestWorld, 0);
    const fed = made.feed(3);
    made.step();
    expect(await fed).toMatchObject({ reason: FeedRefusal.NoEmbers });
});

it("refuses a feed while the lantern's ward night stands, since its tank's clock stands still till settlement", async ({
    createTestWorld,
}) => {
    const made = setUp(createTestWorld, 3);
    const authority = requireAuthority(made.world);
    const ada = made.lantern.get(LanternTrait)!.planter;
    const siege = spawn(authority, {
        traits: [
            SiegeTrait({
                lantern: made.lantern,
                sealedRoster: spawnSealedRoster(authority, [ada]),
            }),
        ],
    });
    const fed = made.feed(3);
    made.step();
    expect(await fed).toMatchObject({ reason: FeedRefusal.NightCalled });
    expect(made.readEmptyAt()).toBe(emptyAt);
    //  Settled, the night lets the feed in.
    setTrait(authority, siege, SiegeTrait, {
        ...siege.get(SiegeTrait)!,
        isSettled: true,
    });
    made.step(readTickRate(made.world));
    const after = made.feed(3);
    made.step();
    expect(await after).toMatchObject({ status: CommandStatus.Accepted });
});
