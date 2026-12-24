import {
    Button,
    ButtonVariant,
    createQuery,
    findEntity,
    readField,
    Icon,
    Modal,
    Panel,
    Slot,
    Text,
    WorldDirectoryStatus,
    WorldRequestOutcome,
    openInvites,
    useCanInvite,
    useLoading,
    useWorldDirectory,
    useWorldRead,
    type WorldId,
    type WorldRequestResult,
} from "@spawnite/engine";
import { useEffect, useRef, useState } from "react";
import { CloseButton } from "../hud/CloseButton";
import { readIslandPlayers, type CrewMember } from "../hud/crew";
import {
    nameIsland,
    useIsland,
    useSelfName,
    type Island,
} from "../hud/islandIdentity";
import { islandModal } from "../hud/islandModal";
import { SignInButton } from "../hud/SignInButton";
import { useIslandExpiresAt } from "../hud/trialIsland";
import { IslandNoticeLine, islandsReload } from "../lobby/IslandListNotice";
import {
    listLobbyIslands,
    LobbyRow,
    playIslandName,
} from "../lobby/lobbyIslands";
import { isBuilt, MarketPersonTrait, MarketSite, type Market } from "./market";

interface FriendsProps {
    market: Market;
}
const headings = {
    [LobbyRow.Mine]: "Your islands",
    [LobbyRow.Friends]: "Visit an island",
    [LobbyRow.Recent]: "Recent visits",
};

function describeIsland({
    name,
    ownerName,
}: Pick<Island, "name" | "ownerName">) {
    if (!ownerName) return name;
    const own = `${ownerName}'s island`;
    if (
        name === playIslandName ||
        name === nameIsland(ownerName) ||
        name.replace(/['’]s [Ii]sland$/, "'s island") === own
    )
        return own;
    return `${own} · ${name}`;
}

const personQuery = createQuery(MarketPersonTrait);

function FirstJob({ market }: FriendsProps) {
    const waiting = useWorldRead(
        (world) =>
            findEntity(
                world,
                personQuery,
                (person) => !!readField(person, MarketPersonTrait, "isFirst"),
            ) !== undefined,
    );
    return readFirstJob(market, waiting);
}

function readFirstJob(market: Market, waiting: boolean) {
    if (!market.started) return "Walk through the coin pile";
    if (!isBuilt(market, MarketSite.Tree)) return "Stand on a price to build";
    if (market.tillCoins) return "Collect the coins at the till";
    if (waiting && !isBuilt(market, MarketSite.Cashier))
        return "Pack bags behind the till";
    if (market.spout) return "Carry juice to the display";
    return "Stock the lime stand";
}

interface ArrivalProps extends FriendsProps {
    visiting: string;
    players: CrewMember[];
}

function Arrival({ market, visiting, players }: ArrivalProps) {
    const covered = useLoading((state) => state.covered);
    const [welcome, setWelcome] = useState(true);
    const [joined, setJoined] = useState<CrewMember>();
    const previousRef = useRef(players);
    useEffect(() => {
        const before = previousRef.current;
        previousRef.current = players;
        if (covered || !before.length) return;
        const friend = players.find(
            (player) =>
                !before.some((other) => other.playerId === player.playerId),
        );
        if (friend) setJoined(friend);
    }, [players, covered]);
    useEffect(() => {
        if (covered || !visiting || !welcome) return;
        const timer = window.setTimeout(() => setWelcome(false), 5000);
        return () => window.clearTimeout(timer);
    }, [visiting, covered, welcome]);
    useEffect(() => {
        if (!joined) return;
        const timer = window.setTimeout(() => setJoined(undefined), 3200);
        return () => window.clearTimeout(timer);
    }, [joined]);
    const arriving = visiting && welcome;
    if (covered || (!arriving && !joined)) return null;
    return (
        <Panel
            slot={Slot.Bottom}
            className="island-hud pointer-events-none items-center"
        >
            <Text
                as="div"
                className="island-wood island-outlined pointer-events-none mb-4 w-max max-w-[84vw] px-4 py-1 text-center text-[18px] leading-tight text-white"
            >
                <Text
                    as="span"
                    className="block [overflow-wrap:anywhere] text-[1em]"
                >
                    {arriving ? visiting : `${joined?.name} joined`}
                </Text>
                {arriving && (
                    <Text
                        as="span"
                        className="block text-[16px] text-[#ffec99]"
                    >
                        <FirstJob market={market} />
                    </Text>
                )}
            </Text>
        </Panel>
    );
}

interface SheetProps {
    here: Island | null;
    players: CrewMember[];
    close: () => void;
}
function VisitSheet({ here, players, close }: SheetProps) {
    const worlds = useWorldDirectory();
    const name = useSelfName();
    const trial = useIslandExpiresAt() !== null;
    const canInvite = useCanInvite();
    const [error, setError] = useState("");
    const [pending, setPending] = useState(false);
    const directory =
        worlds.status === WorldDirectoryStatus.Ready ? worlds.directory : null;
    const rows = directory
        ? listLobbyIslands({
              directory,
              here: null,
              maxIslands: Infinity,
              maxRecent: Infinity,
          }).rows
        : [];
    const playing = new Map<WorldId, string[]>();
    for (const friend of directory?.friendsOnline ?? []) {
        if (!friend.world) continue;
        const id = friend.world.id;
        const names = playing.get(id);
        if (names) names.push(friend.name);
        else playing.set(id, [friend.name]);
    }
    const home =
        here && !here.isOwner
            ? rows.find((row) => row.row === LobbyRow.Mine)?.islands[0]
            : undefined;
    const away = here && !here.isOwner && !here.isPublic;

    async function request(action: () => Promise<WorldRequestResult>) {
        if (pending) return;
        setError("");
        setPending(true);
        try {
            const result = await action();
            if (result.outcome === WorldRequestOutcome.Refused)
                setError(result.message || "Please try again.");
        } catch (failure) {
            console.error(failure);
            setError("Couldn’t connect. Try again.");
        } finally {
            setPending(false);
        }
    }
    async function createHome() {
        const made = await worlds.create({ name: nameIsland(name) });
        if (made.outcome !== WorldRequestOutcome.Done || !made.worldId)
            return made;
        return worlds.join({ worldId: made.worldId });
    }
    return (
        <Modal
            {...islandModal}
            title="Friends"
            cancelHint={false}
            open
            onClose={close}
        >
            <CloseButton onPress={close} />
            <Text
                as="div"
                className="island-ink flex w-[min(72vw,22rem)] flex-col gap-2.5 py-2 text-[17px] leading-tight"
            >
                <Text as="div" className="text-center">
                    <Text
                        as="span"
                        className="island-ink block break-words text-[21px]"
                    >
                        {here ? describeIsland(here) : "Home Island"}
                    </Text>
                    <Text
                        as="span"
                        className="island-ink-go block [overflow-wrap:anywhere] text-[16px]"
                    >
                        {players.map((player) => player.name).join(", ")}
                    </Text>
                    <Text as="span" className="island-ink block text-[15px]">
                        Anyone here can spend coins.
                    </Text>
                </Text>
                {trial ? (
                    <SignInButton>Sign in to invite friends</SignInButton>
                ) : canInvite ? (
                    <Button
                        variant={ButtonVariant.Plain}
                        disabled={pending}
                        className="island-button island-button-go island-outlined min-h-11 w-full"
                        onPress={() => void request(openInvites)}
                    >
                        <Icon name="users" className="mr-1.5 size-6" />
                        Invite friends
                    </Button>
                ) : (
                    <Text className="island-ink text-center text-[15px]">
                        {worlds.isDevelopment
                            ? "Invite in the Spawnite app."
                            : "Invites are unavailable here."}
                    </Text>
                )}
                {/* ponytail: leaveToHome opens the game page for worlds. Join the player's own island directly until it can take a player straight home. */}
                {home && (
                    <Button
                        variant={ButtonVariant.Plain}
                        className="island-button island-button-sun island-outlined min-h-11 w-full"
                        disabled={pending}
                        onPress={() =>
                            void request(() =>
                                worlds.join({ worldId: home.worldId }),
                            )
                        }
                    >
                        <Text
                            as="span"
                            className="island-outlined min-w-0 whitespace-normal text-[1em] [overflow-wrap:anywhere]"
                        >
                            Go home
                            {playing.has(home.worldId) && (
                                <Text
                                    as="span"
                                    className="island-outlined block text-[14px]"
                                >
                                    {playing.get(home.worldId)?.join(", ")}{" "}
                                    playing
                                </Text>
                            )}
                        </Text>
                    </Button>
                )}
                {away &&
                    !home &&
                    directory &&
                    (directory.rules.isCreationAllowed &&
                    !directory.mine.length ? (
                        <Button
                            variant={ButtonVariant.Plain}
                            className="island-button island-button-sun island-outlined min-h-11 w-full"
                            disabled={pending}
                            onPress={() => void request(createHome)}
                        >
                            Create my island
                        </Button>
                    ) : (
                        <Text className="island-ink text-center text-[15px]">
                            Open Juice Island and press Play to go home.
                        </Text>
                    ))}
                {worlds.status === WorldDirectoryStatus.Unavailable && (
                    <IslandNoticeLine {...islandsReload} />
                )}
                {worlds.status === WorldDirectoryStatus.Loading && (
                    <Text className="island-ink text-center">
                        Finding islands…
                    </Text>
                )}
                {error && (
                    <Text
                        as="output"
                        className="block text-center text-[16px] text-[#932523] [text-shadow:none]"
                    >
                        {error}
                    </Text>
                )}
                {rows.map(({ row, islands }) => {
                    const others = islands.filter(
                        ({ worldId }) =>
                            worldId !== here?.id && worldId !== home?.worldId,
                    );
                    if (!others.length) return null;
                    return (
                        <Text
                            as="div"
                            key={row}
                            className="flex flex-col gap-2 border-t-2 border-[#c99a5e] pt-2"
                        >
                            <Text className="island-ink text-[17px]">
                                {headings[row]}
                            </Text>
                            {others.map((island) => {
                                const { friendOn, worldId } = island;
                                const place = describeIsland(island);
                                return (
                                    <Button
                                        key={worldId}
                                        variant={ButtonVariant.Plain}
                                        className="island-button island-button-cream min-h-11 w-full"
                                        disabled={pending}
                                        classNames={{
                                            icon: "min-w-0 w-full items-center justify-between gap-1",
                                        }}
                                        onPress={() =>
                                            void request(() =>
                                                worlds.join(
                                                    friendOn
                                                        ? {
                                                              friend: friendOn.playerId,
                                                          }
                                                        : { worldId },
                                                ),
                                            )
                                        }
                                    >
                                        <Text
                                            as="span"
                                            className="island-ink min-w-0 whitespace-normal text-left text-[17px] [overflow-wrap:anywhere]"
                                        >
                                            {place}
                                            {playing.has(worldId) && (
                                                <Text
                                                    as="span"
                                                    className="island-ink-go block text-[14px]"
                                                >
                                                    {playing
                                                        .get(worldId)
                                                        ?.join(", ")}{" "}
                                                    playing
                                                </Text>
                                            )}
                                        </Text>{" "}
                                        <Text
                                            as="span"
                                            className="island-ink-go shrink-0 text-[16px]"
                                        >
                                            Visit
                                        </Text>
                                    </Button>
                                );
                            })}
                        </Text>
                    );
                })}
            </Text>
        </Modal>
    );
}

export function Friends({ market }: FriendsProps) {
    const here = useIsland();
    const players = useWorldRead(readIslandPlayers);
    const [open, setOpen] = useState(false);
    const visiting =
        here && !here.isOwner && !here.isPublic
            ? `Visiting ${describeIsland(here)}`
            : "";
    return (
        <>
            <Panel slot={Slot.TopLeft} className="island-hud items-start">
                <Button
                    variant={ButtonVariant.Plain}
                    className="island-wood island-outlined flex h-12 w-[min(144px,39vw)] text-white"
                    classNames={{
                        icon: "gap-1 w-full items-center justify-center",
                    }}
                    onPress={() => setOpen(true)}
                >
                    <Icon name="users" className="size-6 shrink-0" />
                    <Text as="span" className="min-w-0 text-[17px] leading-4">
                        Friends
                        {visiting && (
                            <Text
                                as="span"
                                className="block truncate text-[13px] text-[#ffec99]"
                            >
                                {here?.ownerName
                                    ? `Visiting ${here.ownerName}`
                                    : visiting}
                            </Text>
                        )}
                    </Text>
                </Button>
            </Panel>
            <Arrival
                key={here?.id}
                visiting={visiting}
                market={market}
                players={players}
            />
            {open && (
                <VisitSheet
                    here={here}
                    players={players}
                    close={() => setOpen(false)}
                />
            )}
        </>
    );
}
