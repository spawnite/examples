import {
    addOrSetTrait,
    addTrait,
    createQuery,
    defineCommand,
    definePlugin,
    defineSystem,
    defineTrait,
    fetchKey,
    findKeyEntity,
    isKeyedSaveEventFor,
    isRoomWorld,
    KeyFetchedEvent,
    KeyOpenedEvent,
    list,
    openKey,
    Phase,
    Reach,
    readCommands,
    readEach,
    readEvents,
    readHeldWorld,
    readTrait,
    readUnixSeconds,
    setTrait,
    worldId,
    WorldOpenedEvent,
    type AuthoritativeStep,
    type Entity,
    type WorldId,
} from "@spawnite/engine/core";
import {
    IslandPreviewTrait,
    islandPreviewKey,
    islandPreviews,
    readIslandPreview,
    type IslandPreview,
} from "./islandPreview";

//  The lobby's side in the room: the island keeps its own preview as a key
//  of its world, written from its records every few seconds, and fetches
//  the previews of the islands a player's lobby lists, which reach that
//  player's page alone.

/** The most islands one lobby asks previews of at once: 48 ids of the
 *  longest a world id runs fill most of a command's 16 KB. The rows' nine
 *  stay inside it, so no island the lobby shows draws as a fresh one for
 *  want of a place. */
export const mostPreviews = 48;

/** Seconds between two writes of the island's own preview: its record
 *  commits at the room's checkpoints, a minute apart, so a write a
 *  second would change nothing a lobby reads sooner. */
const previewWriteSeconds = 5;

/** One island's preview a lobby asked for: null where the island has
 *  none yet, as a fresh island before its room first checkpoints. */
export interface FetchedIslandPreview {
    worldId: WorldId;
    preview: IslandPreview | null;
}

/** The previews the player's lobby asked for, which reach the player's
 *  page alone, and the islands it asked for last. */
export const LobbyPreviewsTrait = defineTrait(
    "islandLobbyPreviews",
    () => ({
        asked: [] as WorldId[],
        previews: [] as FetchedIslandPreview[],
    }),
    { reach: Reach.Owner },
);

/** The island's own preview key, once the room holds a world. */
function findOwnHandle(step: AuthoritativeStep) {
    const held = readHeldWorld(step.world);
    return held === null ? null : islandPreviews.for(held.id, islandPreviewKey);
}

//  The preview last written, by world, so an unchanged island writes
//  nothing. A room holds one world, and a test's world its own.
const writtenText = new WeakMap<object, string>();
const writtenAt = new WeakMap<object, number>();

/** Opens the island's own preview as its world opens, and writes it from
 *  the island's records every `previewWriteSeconds`. */
function keepPreview(step: AuthoritativeStep) {
    //  Keys open in a room alone; a test's world holds none.
    if (!isRoomWorld(step.world)) return;
    const handle = findOwnHandle(step);
    if (handle === null) return;
    if (readEvents(step, WorldOpenedEvent).length > 0) openKey(step, handle);
    for (const { record } of readEvents(step, KeyOpenedEvent))
        if (
            isKeyedSaveEventFor(record, handle) &&
            record.entity !== null &&
            !record.entity.has(IslandPreviewTrait)
        )
            addTrait(step, record.entity, IslandPreviewTrait, {
                preview: readIslandPreview(step.world),
            });
    const entity = findKeyEntity(step.world, handle);
    if (entity === null) return;
    const now = readUnixSeconds(step);
    if (now - (writtenAt.get(step.world) ?? -Infinity) < previewWriteSeconds)
        return;
    writtenAt.set(step.world, now);
    const preview = readIslandPreview(step.world);
    // ponytail: one JSON text every five seconds to tell a change; a field
    // by field compare if a bigger preview makes it show in a profile.
    const text = JSON.stringify(preview);
    if (writtenText.get(step.world) === text) return;
    writtenText.set(step.world, text);
    setTrait(step, entity, IslandPreviewTrait, { preview });
}

/** Fetches the preview of each island a lobby asks for: the island the
 *  room holds from its records at once, and each other from its last
 *  commit, answered on a later tick. */
function fetchPreviews(step: AuthoritativeStep) {
    const held = readHeldWorld(step.world);
    for (const command of readCommands(step, lobby.commands.fetchPreviews)) {
        const { player } = command;
        const asked = [...new Set(command.payload.worlds)];
        const kept = readTrait(player, LobbyPreviewsTrait)?.previews ?? [];
        const previews = kept.filter(({ worldId: id }) => asked.includes(id));
        if (held !== null && asked.includes(held.id))
            upsert(previews, {
                worldId: held.id,
                preview: readIslandPreview(step.world),
            });
        writePreviews(step, player, { asked, previews });
        // ponytail: the room cannot ask whether the sender may see a world,
        // so any island whose id the sender has is fetched. A preview holds
        // no name or text a player wrote; an engine read of a player's
        // access to a world would let this skip the ones it may not.
        if (isRoomWorld(step.world))
            for (const id of asked)
                if (id !== held?.id)
                    fetchKey(step, islandPreviews.for(id, islandPreviewKey));
        command.accept();
    }
    for (const { record } of readEvents(step, KeyFetchedEvent)) {
        if (record.handle.name !== islandPreviews.name) continue;
        //  A world-parent handle names its world.
        const id = record.handle.parentId as WorldId;
        readEach(step.world, askingQuery, ([kept], player) => {
            if (!kept.asked.includes(id)) return;
            const previews = [...kept.previews];
            upsert(previews, {
                worldId: id,
                //  The key's schema read the state as it loaded.
                preview: (record.state as IslandPreview | null) ?? null,
            });
            writePreviews(step, player, { asked: [...kept.asked], previews });
        });
    }
}

const askingQuery = createQuery(LobbyPreviewsTrait);

/** Puts `fetched` in `previews` in place of the one for its island. */
function upsert(
    previews: FetchedIslandPreview[],
    fetched: FetchedIslandPreview,
) {
    const index = previews.findIndex(
        ({ worldId: id }) => id === fetched.worldId,
    );
    if (index < 0) previews.push(fetched);
    else previews[index] = fetched;
}

function writePreviews(
    step: AuthoritativeStep,
    player: Entity,
    value: { asked: WorldId[]; previews: FetchedIslandPreview[] },
) {
    addOrSetTrait(step, player, LobbyPreviewsTrait, value);
}

export const lobby = definePlugin(() => ({
    name: "lobby",
    commands: {
        fetchPreviews: defineCommand(
            { worlds: list(worldId(), mostPreviews) },
            //  One as a lobby opens, and one more as its rows change.
            { perSecond: 1, burst: 2 },
        ),
    },
    systems: [
        defineSystem({
            name: "keepPreview",
            phase: Phase.Rules,
            description:
                "Keeps the island's own preview, which another island's lobby fetches.",
            run: keepPreview,
        }),
        defineSystem({
            name: "fetchPreviews",
            phase: Phase.Rules,
            answers: ["fetchPreviews"],
            description:
                "Fetches the previews of the islands a player's lobby lists.",
            run: fetchPreviews,
        }),
    ],
}))();
