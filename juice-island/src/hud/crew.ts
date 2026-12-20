import {
    findCharacterPlayer,
    PlayerTrait,
    readField,
    readTrait,
    readPlayers,
    readPlayerId,
    readWorldStanding,
    useHeldWorld,
    usePlayer,
    useWorldMembers,
    useWorldRead,
    useWorldStandings,
    WorldStanding,
    type Entity,
    type PlayerId,
    type World,
    type WorldMember,
    WorldMemberStanding,
} from "@spawnite/engine";
import { isTreasuryOpenTo } from "../juice/stations";
import { readContributions } from "../records/islandRecord";
import { findCreditedPlayer, IslandWorkerTrait } from "../workers/helpers";

//  The crew the avatar row shows: everyone on the island now, owner,
//  members and visitors, and the members who are away, which the world's
//  member list adds for an owner or a member to see.

export interface CrewMember {
    playerId: PlayerId;
    name: string;
    standing: WorldStanding;
    /** The member's player entity while on the island, or null while away. */
    player: Entity | null;
}

/** Everyone on the island now, as plain records a view compares. */
export function readIslandPlayers(world: World): CrewMember[] {
    return readPlayers(world).map((player) => ({
        playerId: readPlayerId(player),
        name: readTrait(player, PlayerTrait)?.name ?? "",
        //  A room that holds no world, such as a test's, seats each player
        //  with no standing: the player plays as a member would.
        standing: readWorldStanding(player) ?? WorldStanding.Member,
        player,
    }));
}

/** A standing as the crew card and the menu name it. */
export const standingWords: Record<`${WorldStanding}`, string> = {
    [WorldStanding.Owner]: "Owner",
    [WorldStanding.Member]: "Crew",
    [WorldStanding.Visitor]: "Visitor",
};

/** The order the row shows them in: the owner, the members, the
 *  visitors, and within each, those on the island first. */
const standingOrder: Record<WorldStanding, number> = {
    [WorldStanding.Owner]: 0,
    [WorldStanding.Member]: 1,
    [WorldStanding.Visitor]: 2,
};

function compareCrew(first: CrewMember, second: CrewMember) {
    return (
        standingOrder[first.standing] - standingOrder[second.standing] ||
        Number(second.player !== null) - Number(first.player !== null)
    );
}

/** The island's crew as `useCrew` reads it. */
export interface CrewRead {
    /** The crew, on the island or away, owner first. */
    crew: CrewMember[];
    /** The ids of those who loaded bottles here whose standing is still
     *  being read: neither crew nor helpers until it answers. A refused
     *  read places them among the helpers. */
    unplaced: ReadonlySet<PlayerId>;
    /** Whether more of the crew can be read, and the verb that reads it. */
    canFetchMore: boolean;
    isFetching: boolean;
    fetchMore: () => void;
    refusal: string | null;
}

/** A standing as the world's people read it, as the crew names it. */
function readCrewStanding(standing: WorldMemberStanding) {
    return standing === WorldMemberStanding.Owner
        ? WorldStanding.Owner
        : standing === WorldMemberStanding.Member
          ? WorldStanding.Member
          : WorldStanding.Visitor;
}

/** The island's crew: everyone on the island, the members and visitors
 *  the world's pages read so far, and each who loaded bottles here whom
 *  the world holds as an owner, a member or a visitor, read by id, so a
 *  member past the first page who helped is crew. */
export function useCrew(): CrewRead {
    const here = useWorldRead(readIslandPlayers);
    const worldId = useHeldWorld()?.id ?? null;
    const people = useWorldMembers(worldId);
    //  Every contributor, not those missing from the crew, so the set
    //  stays the same as pages load. The read keeps its last array while
    //  the ids in it stay the same. Each saved id was written from
    //  `readPlayerId`, and the standings read checks each one's length.
    const contributors = useWorldRead((world) =>
        readContributions(world).map(({ playerId }) => playerId as PlayerId),
    );
    const lookup = useWorldStandings(worldId, contributors);
    const standings = lookup.standings;
    const listed = new Set(here.map(({ playerId }) => playerId));
    const away: CrewMember[] = [];
    const add = (person: WorldMember) => {
        if (
            person.standing === WorldMemberStanding.Banned ||
            listed.has(person.playerId)
        )
            return;
        listed.add(person.playerId);
        away.push({
            playerId: person.playerId,
            name: person.name,
            standing: readCrewStanding(person.standing),
            player: null,
        });
    };
    for (const person of people.members ?? []) add(person);
    for (const person of people.visitors ?? []) add(person);
    for (const person of standings?.values() ?? []) add(person);
    //  A contributor waits on the read only while it is asked. With no
    //  world, or once it is refused, such as past 256 contributors, each
    //  not on the pages read so far is a helper.
    const unplaced = new Set<PlayerId>(
        worldId === null || standings !== undefined || lookup.refusal !== null
            ? []
            : contributors.filter((id) => !listed.has(id)),
    );
    return {
        crew: [...here, ...away].sort(compareCrew),
        unplaced,
        canFetchMore: people.canFetchMore,
        isFetching: people.isFetching,
        fetchMore: people.fetchMore,
        refusal: people.refusal,
    };
}

/** `player` among the world's players, typed as one, or undefined
 *  before the player is seated: usePlayer answers a plain entity. */
export function findSeated(world: World, player: Entity | undefined) {
    return readPlayers(world).find((each) => each === player);
}

/** Whether the page's own player only visits. */
export function useIsVisitor(player: Entity | undefined) {
    return useWorldRead((world) => {
        const self = findSeated(world, player);
        return (
            self !== undefined &&
            readWorldStanding(self) === WorldStanding.Visitor
        );
    });
}

/** Whether the page's own player spends the treasury, as the room's
 *  `isTreasuryOpenTo` judges it: a visitor does on a public island
 *  alone. */
export function useIsTreasuryOpen(player: Entity | undefined) {
    return useWorldRead((world) => {
        const self = findSeated(world, player);
        return self === undefined || isTreasuryOpenTo(world, self);
    });
}

/** A warm colour for a crew member's ring, the same for the member on
 *  every page and every visit, drawn from the member's id. */
const crewColours = [
    "#e4572e",
    "#f3a712",
    "#29a36a",
    "#2e86ab",
    "#a23b72",
    "#6a4c93",
    "#d1495b",
    "#00798c",
];

/** A whole number for `text`, the same on every page: what picks a
 *  player's colour and a placeholder face. */
export function hashName(text: string) {
    let hash = 0;
    for (const character of text)
        hash = (hash * 31 + character.charCodeAt(0)) >>> 0;
    return hash;
}

export function readCrewColour(playerId: PlayerId) {
    return crewColours[hashName(playerId) % crewColours.length];
}

/** The ring colour of the player who sent `worker`, or the HUD's wood
 *  for a worker whose sender has left. */
export function readSenderColour(world: World, worker: Entity) {
    const player = findCreditedPlayer(world, worker);
    return player ? readCrewColour(readPlayerId(player)) : senderGoneColour;
}

const senderGoneColour = "#8a4d21";

/** What the HUD calls `islander`: "Worker 2" for a worker, "You" for the
 *  page's own player's islander, and the player's name for another's. */
export function readIslanderName(
    world: World,
    islander: Entity,
    self: Entity | undefined,
) {
    const index = readField(islander, IslandWorkerTrait, "index");
    if (index !== undefined) return `Worker ${index + 1}`;
    const player = findCharacterPlayer(world, islander);
    if (!player) return "An islander";
    if (player === findSeated(world, self)) return "You";
    return readTrait(player, PlayerTrait)?.name ?? "A crewmate";
}

/** The coin at a job mark's corner that says who works it: a worker's
 *  number, "You" for the page's own player's islander, and a crewmate's
 *  initial, so two islanders in one colour still read apart. */
export function readIslanderTag(
    world: World,
    islander: Entity,
    self: Entity | undefined,
) {
    const index = readField(islander, IslandWorkerTrait, "index");
    if (index !== undefined) return String(index + 1);
    const player = findCharacterPlayer(world, islander);
    if (player && player === findSeated(world, self)) return "You";
    return readIslanderName(world, islander, self).slice(0, 1).toUpperCase();
}

/** The page's own player's id, or null before the player is seated. */
export function useSelfId(): PlayerId | null {
    const self = usePlayer();
    return useWorldRead((world) => {
        const player = findSeated(world, self);
        return player ? readPlayerId(player) : null;
    });
}

/** Whether the page's own player owns the island the room holds. */
export function useIsOwner() {
    const selfId = useSelfId();
    const held = useHeldWorld();
    return selfId !== null && selfId === held?.ownerPlayerId;
}
