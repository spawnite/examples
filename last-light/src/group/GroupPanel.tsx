import {
    Align,
    Button,
    ButtonVariant,
    CommandStatus,
    formatHudLength,
    PartyMemberState,
    Row,
    sendCommand,
    Slot,
    Stack,
    Text,
    TextField,
    Toggle,
    useAction,
    useTrait,
    useWorld,
    useWorldDirectory,
    useWorldRead,
    Window,
} from "@spawnite/engine";
import {
    commandRefusalLines,
    measureLength,
    readLocalCharacter,
    readLocalPlayer,
    readPlayerId,
    readPlayerName,
    readPlayers,
    readUnixSeconds,
    TransformTrait,
    type AnyCommandHandle,
    type Entity,
    type PlayerEntity,
    type SettledCommandResult,
    type World,
} from "@spawnite/engine/core";
import { useState, type PropsWithChildren } from "react";
import { create } from "zustand";
import {
    findGroupHome,
    LanternTrait,
    readEmptyAtSeconds,
    readLanternLight,
    readLanternLights,
} from "../lantern/lantern";
import { readFuelLine } from "../lantern/fuelLines";
import { findGroupById, findPlayerGroup, GroupTrait } from "./group";
import { groups } from "./groups.plugin";
import { formatLogEntry, groupRefusalLines } from "./lines";
import {
    GroupViewTrait,
    readLiveInvitations,
    readLocalGroupView,
    readLocalHomeLevel,
    type GroupView,
} from "./view";
import {
    findRoomPackEntry,
    readPackPreview,
    readWaitingRow,
} from "../lantern/packLines";
import { GroupVitals, readGroupVitals } from "../hud/GroupVitals";
import { paneControl, paneHeading, paneText } from "../hud/paneLook";
import { hudType } from "../hud/type";
import { GroupCue, readLeavesGroup, readLiveOffers } from "./GroupCue";
import { listInvitable } from "./invitable";
import { isOfferedByLook, readCharacterPosition } from "./lookInvite";
import { StarterObjectives } from "../hud/StarterObjectives";

//  The group's window, on J, a narrow panel beside the world as a shipped
//  game's party panel: the invitations waiting for the player, the
//  members first, one row each with their marks, health and distance, the
//  requests and invitations, the players to invite, the leader's
//  setting as a switch, the log's last lines, and Leave apart at the
//  foot. Every button sends a command
//  the room answers, and the line under them says what came back.

/** Whether the group's window is open. */
export const useGroupPanel = create<{ isOpen: boolean }>(() => ({
    isOpen: false,
}));

/** Opens the group's window, as J and the menu's Group row do. */
export function openGroupPanel() {
    useGroupPanel.setState({ isOpen: true });
}

/** Whether the local player's character stands in the light of a home
 *  of a group other than `own`, where asking to join is answered. */
function isInOtherHome(world: World, own: Entity | null | undefined) {
    const feet = readLocalCharacter(world)?.get(TransformTrait)?.position;
    if (!feet) return false;
    return readLanternLights(world).some(
        (light) =>
            light.group !== own &&
            measureLength(
                light.position.x - feet.x,
                light.position.z - feet.z,
            ) <= light.radius,
    );
}

/** Where the local player's character and `other`'s stand, or null where
 *  either has none. */
function readPair(world: World, other: PlayerEntity) {
    const reader = readLocalPlayer(world);
    const own = reader && readCharacterPosition(world, reader);
    const theirs = readCharacterPosition(world, other);
    return own && theirs ? { own, theirs } : null;
}

/** Metres over the ground from the local player's character to `other`'s. */
function readDistance(world: World, other: PlayerEntity) {
    const pair = readPair(world, other);
    return pair
        ? measureLength(pair.own.x - pair.theirs.x, pair.own.z - pair.theirs.z)
        : Infinity;
}

/** Whether `other`'s character stands within the look invite's reach,
 *  where neither player is open to the other's hits. */
function isBeside(world: World, other: PlayerEntity) {
    const reader = readLocalPlayer(world);
    return !!reader && isOfferedByLook(world, reader, other);
}

/** The home's fuel after its level in the window's line, read again each
 *  second of the world's clock, since the fuel runs on it: its end, or a
 *  warning's hours left (N14-03). The away line is the lantern's window's. */
function HomeFuelLine({ group }: { group: Entity }) {
    const line = useWorldRead((read) => {
        //  Read on the second, so the line draws again only as it moves.
        void Math.floor(readUnixSeconds(read));
        const entity = findGroupHome(read, group);
        const home = entity && readLanternLight(read, entity);
        const record = entity?.get(LanternTrait);
        return home && record
            ? readFuelLine(
                  home,
                  readEmptyAtSeconds(record, readUnixSeconds(read)),
              )
            : null;
    });
    return line ? <>. {line}</> : <>, no home planted yet.</>;
}

/** The confirmations the request and the leave buttons wait on. */
const askKey = "ask";
const leaveKey = "leave";

/** What `readJoinPreview` reads. */
interface JoinPreviewOptions {
    playerId: string;
    /** Whether the player leaves their group of one rather than joining
     *  another. */
    leaving?: boolean;
}

/** What joining or leaving packs, said before it is sent: the player's
 *  own home of one, or null where the group holds none. */
export function readJoinPreview(
    world: World,
    { playerId, leaving = false }: JoinPreviewOptions,
): string | null {
    const own = findPlayerGroup(world, playerId);
    const record = own?.get(GroupTrait);
    if (!own || record?.members.length !== 1) return null;
    const hasHome = readLanternLights(world).some(
        (light) => light.group === own,
    );
    const view = readLocalGroupView(world);
    if (!hasHome && !view?.packed) return null;
    return readPackPreview(record.level, view?.waiting?.level ?? null, {
        isLeaving: leaving,
        hasHome,
    });
}

/** The line a group command's answer shows: `done` where the room took
 *  it, else its refusal's words. */
function readAnswerLine(
    result: SettledCommandResult<AnyCommandHandle>,
    done: string,
) {
    if (result.status === CommandStatus.Accepted) return done;
    if (result.status !== CommandStatus.Refused)
        return "No answer came: look again before trying once more.";
    return (
        (groupRefusalLines as Record<string, string>)[result.reason] ??
        (commandRefusalLines as Record<string, string>)[result.reason] ??
        result.reason
    );
}

/** The window's rows for `view`. */
function GroupRows({ view }: { view: GroupView }) {
    const world = useWorld();
    const [line, setLine] = useState<string | null>(null);
    const player = readLocalPlayer(world);
    const playerId = player ? readPlayerId(player) : "";
    const group = useWorldRead((read) => findPlayerGroup(read, playerId));
    const record = group?.get(GroupTrait);
    const homeLevel = useWorldRead((read) => readLocalHomeLevel(read, group));
    //  The log's pack the packed card reads as the room's, for room.
    const roomPackEntry = findRoomPackEntry(
        view.log,
        view.packed?.outAtSeconds ?? null,
    );
    const [confirming, setConfirming] = useState<string | null>(null);
    const [query, setQuery] = useState("");
    //  The player's friends playing now, read on this page alone: the room
    //  learns nothing of who is whose friend.
    const { directory } = useWorldDirectory();
    const friendIds = new Set<string>(
        directory?.friendsOnline.map((friend) => friend.playerId) ?? [],
    );
    //  Every player in the world outside the group and not yet invited;
    //  the window offers friends and those beside, or those a search names.
    const outside = useWorldRead((read) =>
        readPlayers(read)
            .filter((each) => {
                const id = readPlayerId(each);
                return (
                    id !== playerId &&
                    !record?.members.includes(id) &&
                    !readLiveInvitations(read).some(
                        (sent) => sent.player === id,
                    )
                );
            })
            .map((each) => ({
                each,
                id: readPlayerId(each),
                name: readPlayerName(each),
                isBeside: isBeside(read, each),
            })),
    );
    const hasOthers = useWorldRead((read) =>
        readPlayers(read).some((each) => readPlayerId(each) !== playerId),
    );
    const rows = outside.map((row) => ({
        ...row,
        isFriend: friendIds.has(row.id),
    }));
    const others = listInvitable(rows, query);
    const canAsk = useWorldRead((read) => isInOtherHome(read, group));
    const answer = (
        sent: Promise<SettledCommandResult<AnyCommandHandle>>,
        done: string,
    ) => void sent.then((result) => setLine(readAnswerLine(result, done)));
    //  The log names a member, or a player in the world who has left.
    //  Every seated player's name, whether invited, a member or neither,
    //  so the log names a player who left and is invited again.
    const seated = useWorldRead((read) =>
        readPlayers(read).map(
            (each) => [readPlayerId(each), readPlayerName(each)] as const,
        ),
    );
    const names = new Map([
        ...seated,
        ...view.members.map((each) => [each.player, each.name] as const),
    ]);
    const readName = (id: string) => names.get(id) || "someone";
    const leavesGroup = useWorldRead((read) => {
        const reader = readLocalPlayer(read);
        return reader ? readLeavesGroup(read, reader) : null;
    });
    const isLeader = record?.leader === playerId;
    const isDecider = view.actingLeader === playerId;
    //  A player in no group invites too: the invitation founds a party
    //  with no home, whose first member to plant makes it.
    const canInvite =
        !record || isDecider || (record.memberInvitesJoin ?? false);
    const place = (at: number) => ({ at, revision: view.revision });
    const vitals = useWorldRead(readGroupVitals);
    const memberAway = useWorldRead((read) =>
        Object.fromEntries(
            readPlayers(read)
                .filter((each) => record?.members.includes(readPlayerId(each)))
                .map((each) => [readPlayerId(each), readDistance(read, each)]),
        ),
    );
    //  The rows that still stand, on the world's exact clock; the whole
    //  second below only counts the seconds left down.
    const liveOffers = useWorldRead((read) => {
        const reader = readLocalPlayer(read);
        return reader
            ? readLiveOffers(read, reader).map((offer) => ({ ...offer }))
            : [];
    });
    const liveInvitations = useWorldRead(readLiveInvitations);
    const nowSeconds = useWorldRead((read) =>
        Math.floor(readUnixSeconds(read)),
    );
    const settle = (sent: Promise<SettledCommandResult<AnyCommandHandle>>) =>
        answer(sent, "Saved.");
    //  The old home of one the player left, packed and waiting: its notice
    //  shows a few seconds after the pack, and this row keeps the fact.
    const waitingRow =
        view.waiting &&
        readWaitingRow(
            view.waiting.level,
            view.waiting.outAtSeconds,
            view.waiting.isInGroup,
        );
    const oldHome = waitingRow && (
        <>
            <Heading name="Old home" />
            <PlayerRow
                name="Your old home"
                marks={[]}
                detail={waitingRow.detail}
            />
            <Text className={paneText} style={hudType(13, muted)}>
                {waitingRow.line}
            </Text>
        </>
    );
    const invitable = (
        <>
            <Heading name="Players to invite" />
            {(outside.length > others.length || query !== "") && (
                <TextField
                    label="Find a player by name"
                    value={query}
                    onChange={setQuery}
                />
            )}
            {outside.length === 0 && (
                <Text className={paneText} style={hudType(14, muted)}>
                    {hasOthers
                        ? "Everyone here is in your group or invited."
                        : "Nobody else is in this world yet."}
                </Text>
            )}
            {query.trim() !== "" && others.length === 0 && (
                <Text className={paneText} style={hudType(14, muted)}>
                    No player here goes by that name.
                </Text>
            )}
            {query.trim() === "" &&
                outside.length > 0 &&
                others.length === 0 && (
                    <Text className={paneText} style={hudType(14, muted)}>
                        Nobody stands beside you. Find a player by name.
                    </Text>
                )}
            {others.map(({ each: other, name, isFriend }) => (
                <PlayerRow
                    key={readPlayerId(other)}
                    name={name}
                    marks={isFriend ? ["friend"] : []}
                    detail=""
                >
                    {canInvite && (
                        <SmallButton
                            label={`Invite ${name}`}
                            onPress={() =>
                                answer(
                                    sendCommand(world, groups.commands.invite, {
                                        player: other,
                                    }),
                                    `${name} is invited.`,
                                )
                            }
                        >
                            Invite
                        </SmallButton>
                    )}
                </PlayerRow>
            ))}
        </>
    );
    return (
        <Stack align={Align.Stretch} style={{ gap: formatHudLength(8) }}>
            {liveOffers.map((offer) => {
                const offered = findGroupById(world, offer.group);
                const leader = offer.leaderName || "a leader";
                return (
                    offered && (
                        <Stack
                            key={offer.group}
                            align={Align.Stretch}
                            className="border-l-2 border-(--hud-accent)"
                            style={{
                                gap: formatHudLength(4),
                                paddingLeft: formatHudLength(8),
                            }}
                        >
                            <Text className={paneText} style={hudType(16)}>
                                {leader} invites you to their group
                                {offer.from && offer.from !== offer.leaderName
                                    ? `, sent by ${offer.from}`
                                    : ""}
                            </Text>
                            {leavesGroup && (
                                <Text
                                    className={paneText}
                                    style={hudType(14, muted)}
                                >
                                    You leave {leavesGroup}.
                                </Text>
                            )}
                            {confirming === offer.group && (
                                <Text
                                    className={paneText}
                                    style={hudType(14, muted)}
                                >
                                    {readJoinPreview(world, { playerId })}
                                </Text>
                            )}
                            <Row style={{ gap: formatHudLength(8) }}>
                                <SmallButton
                                    isAccent
                                    onPress={() => {
                                        //  A player whose own home goes out
                                        //  reads what goes first, then
                                        //  accepts.
                                        if (
                                            confirming !== offer.group &&
                                            readJoinPreview(world, {
                                                playerId,
                                            })
                                        ) {
                                            setConfirming(offer.group);
                                            return;
                                        }
                                        setConfirming(null);
                                        void sendCommand(
                                            world,
                                            groups.commands.accept,
                                            { group: offered },
                                        ).then((result) =>
                                            //  A held join's line is the
                                            //  view's, which goes when
                                            //  the join lands or ends.
                                            setLine(
                                                result.status ===
                                                    CommandStatus.Accepted &&
                                                    result.value.isHeld
                                                    ? null
                                                    : readAnswerLine(
                                                          result,
                                                          "You joined the group.",
                                                      ),
                                            ),
                                        );
                                    }}
                                >
                                    Accept
                                </SmallButton>
                                <SmallButton
                                    onPress={() =>
                                        answer(
                                            sendCommand(
                                                world,
                                                groups.commands.decline,
                                                { group: offered },
                                            ),
                                            "Declined.",
                                        )
                                    }
                                >
                                    Decline
                                </SmallButton>
                                <Text
                                    className={`${paneText} ml-auto`}
                                    style={hudType(13, muted)}
                                >
                                    {Math.max(
                                        0,
                                        Math.ceil(
                                            offer.untilSeconds - nowSeconds,
                                        ),
                                    )}{" "}
                                    s
                                </Text>
                            </Row>
                        </Stack>
                    )
                );
            })}
            {view.isJoinHeld && (
                <Text className={paneText} style={hudType(14, muted)}>
                    Your join lands when that group's night settles.
                </Text>
            )}
            {!record && (
                <Text className={paneText} style={hudType(14, muted)}>
                    {hasOthers
                        ? "You are in no group. Invite a player below to form one, or plant a home."
                        : "You are in no group. Plant a home to start one."}
                </Text>
            )}
            {confirming === askKey && (
                <Text className={paneText} style={hudType(14, muted)}>
                    {readJoinPreview(world, { playerId })}
                </Text>
            )}
            {canAsk && (
                <SmallButton
                    onPress={() => {
                        //  A yes to the request puts the player's own home out,
                        //  so the player reads what goes first, as for an
                        //  invitation.
                        if (
                            confirming !== askKey &&
                            readJoinPreview(world, { playerId })
                        ) {
                            setConfirming(askKey);
                            return;
                        }
                        setConfirming(null);
                        answer(
                            sendCommand(world, groups.commands.request, {}),
                            "Asked: the leader answers.",
                        );
                    }}
                >
                    Ask to join the home you stand at
                </SmallButton>
            )}
            {!record && oldHome}
            {!record && invitable}
            {record && (
                <>
                    <Heading
                        name="Members"
                        figure={`${record.members.length} of 8`}
                    />
                    <Text className={paneText} style={hudType(13, muted)}>
                        {homeLevel === null ? (
                            "No home planted yet."
                        ) : (
                            <>
                                Level {homeLevel}
                                {group && <HomeFuelLine group={group} />}
                            </>
                        )}
                    </Text>
                    {view.warnedAtSeconds >= 0 && (
                        <Text className={paneText} style={hudType(13, muted)}>
                            The leader has been away 11 days: the lead passes on
                            day 14.
                        </Text>
                    )}
                    {view.members.map((member, at) => {
                        const isSelf = member.player === playerId;
                        const vital = vitals.find(
                            (each) => each.key === member.player,
                        );
                        const marks = [
                            ...(member.player === record.leader
                                ? ["leader"]
                                : []),
                            ...(member.player === view.actingLeader &&
                            member.player !== record.leader
                                ? ["acting"]
                                : []),
                            ...(member.player === view.successor
                                ? ["successor"]
                                : []),
                            ...(friendIds.has(member.player) ? ["friend"] : []),
                        ];
                        const isDown = vital?.state === PartyMemberState.Downed;
                        const away = memberAway[member.player];
                        return (
                            <PlayerRow
                                key={member.player}
                                name={`${member.name || "A member"}${isSelf ? " (you)" : ""}`}
                                marks={marks}
                                detail={
                                    isSelf
                                        ? ""
                                        : [
                                              isDown
                                                  ? "down"
                                                  : vital?.healthFraction !=
                                                      null
                                                    ? `${Math.round(vital.healthFraction * 100)}%`
                                                    : "away",
                                              away === undefined
                                                  ? ""
                                                  : formatAway(away),
                                          ]
                                              .filter(Boolean)
                                              .join(", ")
                                }
                                isAlert={isDown}
                            >
                                {isLeader && !isSelf && (
                                    <SmallButton
                                        label={`Name ${member.name} successor`}
                                        onPress={() =>
                                            answer(
                                                sendCommand(
                                                    world,
                                                    groups.commands.successor,
                                                    place(at),
                                                ),
                                                `${member.name} is asked to be your successor.`,
                                            )
                                        }
                                    >
                                        Successor
                                    </SmallButton>
                                )}
                                {isDecider &&
                                    member.player !== record.leader &&
                                    !isSelf && (
                                        <SmallButton
                                            label={`Remove ${member.name}`}
                                            onPress={() =>
                                                answer(
                                                    sendCommand(
                                                        world,
                                                        groups.commands.remove,
                                                        place(at),
                                                    ),
                                                    `${member.name} is out of the group.`,
                                                )
                                            }
                                        >
                                            Remove
                                        </SmallButton>
                                    )}
                            </PlayerRow>
                        );
                    })}
                    {view.successorOffer === playerId && (
                        <SmallButton
                            isAccent
                            onPress={() =>
                                answer(
                                    sendCommand(
                                        world,
                                        groups.commands.acceptSuccession,
                                        {},
                                    ),
                                    "You are the successor.",
                                )
                            }
                        >
                            Accept being successor
                        </SmallButton>
                    )}
                    {isDecider &&
                        view.requests.map((request, at) => (
                            <PlayerRow
                                key={request.player}
                                name={request.name || "A player"}
                                marks={[]}
                                detail="asks to join"
                            >
                                <SmallButton
                                    isAccent
                                    label={`Let ${request.name} in`}
                                    onPress={() =>
                                        answer(
                                            sendCommand(
                                                world,
                                                groups.commands.answer,
                                                { ...place(at), isYes: true },
                                            ),
                                            `${request.name} joined.`,
                                        )
                                    }
                                >
                                    Let in
                                </SmallButton>
                                <SmallButton
                                    label={`Turn ${request.name} away`}
                                    onPress={() =>
                                        answer(
                                            sendCommand(
                                                world,
                                                groups.commands.answer,
                                                { ...place(at), isYes: false },
                                            ),
                                            "Turned away.",
                                        )
                                    }
                                >
                                    Turn away
                                </SmallButton>
                            </PlayerRow>
                        ))}
                    {liveInvitations
                        //  Each row keeps its place in the roster's list,
                        //  which a revoke names, as a lapsed one drops out.
                        .map(({ at, ...invitation }) => (
                            <PlayerRow
                                key={invitation.player}
                                name={invitation.name}
                                marks={[]}
                                detail={`invited, ${Math.max(0, Math.ceil(invitation.untilSeconds - nowSeconds))} s`}
                            >
                                {isDecider && (
                                    <SmallButton
                                        label={`Revoke ${invitation.name}'s invitation`}
                                        onPress={() =>
                                            answer(
                                                sendCommand(
                                                    world,
                                                    groups.commands.revoke,
                                                    place(at),
                                                ),
                                                "Invitation revoked.",
                                            )
                                        }
                                    >
                                        Revoke
                                    </SmallButton>
                                )}
                            </PlayerRow>
                        ))}
                    {oldHome}
                    {invitable}
                    {isLeader && (
                        <>
                            <Heading name="Settings" />
                            <SettingSwitch
                                label="Members may invite"
                                isOn={record.memberInvitesJoin}
                                onPress={() =>
                                    settle(
                                        sendCommand(
                                            world,
                                            groups.commands.settings,
                                            {
                                                memberInvitesJoin:
                                                    !record.memberInvitesJoin,
                                            },
                                        ),
                                    )
                                }
                            />
                        </>
                    )}
                    {view.log.length > 0 && <Heading name="Log" />}
                    {view.log.slice(-logShown).map((entry) => (
                        <Text
                            key={`${entry.atSeconds}:${entry.kind}:${entry.player}`}
                            className={paneText}
                            style={hudType(13, muted)}
                        >
                            {formatLogEntry(
                                entry,
                                readName,
                                entry === roomPackEntry,
                            )}
                        </Text>
                    ))}
                    {confirming === leaveKey && (
                        <Text className={paneText} style={hudType(14, muted)}>
                            {readJoinPreview(world, {
                                playerId,
                                leaving: true,
                            })}
                        </Text>
                    )}
                    <Row
                        className="border-t border-(--hud-edge)"
                        style={{
                            justifyContent: "flex-end",
                            paddingTop: formatHudLength(8),
                            marginTop: formatHudLength(4),
                        }}
                    >
                        <SmallButton
                            onPress={() => {
                                //  Leaving a group of one puts its home out
                                //  too.
                                if (
                                    confirming !== leaveKey &&
                                    readJoinPreview(world, { playerId })
                                ) {
                                    setConfirming(leaveKey);
                                    return;
                                }
                                setConfirming(null);
                                answer(
                                    sendCommand(
                                        world,
                                        groups.commands.leave,
                                        {},
                                    ),
                                    "You left the group.",
                                );
                            }}
                        >
                            Leave the group
                        </SmallButton>
                    </Row>
                </>
            )}
            {line && (
                <Text className={paneText} style={hudType(14)}>
                    {line}
                </Text>
            )}
        </Stack>
    );
}

/** Entries of the log the window shows, the newest. */
const logShown = 3;

/** The muted ink the window's second lines take. */
const muted = "var(--hud-ink-muted)";

/** Metres away as a row says it, such as "12 m". */
function formatAway(away: number) {
    return Number.isFinite(away) ? `${Math.round(away)} m` : "";
}

/** A section's heading: its name in capitals, and a figure at its right. */
function Heading({ name, figure }: { name: string; figure?: string }) {
    return (
        <Row
            align={Align.Center}
            className="border-b border-(--hud-edge)"
            style={{
                marginTop: formatHudLength(6),
                paddingBottom: formatHudLength(3),
                gap: formatHudLength(8),
            }}
        >
            <Text
                className={`${paneText} ${paneHeading.name} flex-1`}
                style={hudType(12, muted)}
            >
                {name}
            </Text>
            {figure && (
                <Text
                    className={`${paneText} ${paneHeading.figure}`}
                    style={hudType(12, muted)}
                >
                    {figure}
                </Text>
            )}
        </Row>
    );
}

/** One player's row: the name with its marks, a muted detail such as the
 *  distance, and the row's buttons at its right. */
function PlayerRow({
    name,
    marks,
    detail,
    isAlert = false,
    children,
}: PropsWithChildren<{
    name: string;
    marks: readonly string[];
    detail: string;
    isAlert?: boolean;
}>) {
    return (
        <Row
            align={Align.Center}
            style={{ gap: formatHudLength(8), minHeight: formatHudLength(32) }}
        >
            <Stack
                align={Align.Start}
                className="min-w-0 flex-1"
                style={{ gap: formatHudLength(1) }}
            >
                <Row align={Align.Center} style={{ gap: formatHudLength(6) }}>
                    <Text
                        className={`${paneText} truncate`}
                        style={hudType(15)}
                    >
                        {name}
                    </Text>
                    {marks.length > 0 && (
                        <Text
                            className={paneText}
                            style={hudType(12, "var(--hud-accent)")}
                        >
                            {marks.join(", ")}
                        </Text>
                    )}
                </Row>
                {detail && (
                    <Text
                        className={paneText}
                        style={hudType(
                            12,
                            isAlert ? "var(--hud-danger)" : muted,
                        )}
                    >
                        {detail}
                    </Text>
                )}
            </Stack>
            {children}
        </Row>
    );
}

/** A small plate button at a row's end. */
function SmallButton({
    onPress,
    label,
    isAccent = false,
    children,
}: PropsWithChildren<{
    onPress: () => void;
    /** The button's name for a screen reader, where its words alone do
     *  not say whom it acts on. */
    label?: string;
    isAccent?: boolean;
}>) {
    return (
        <Button
            variant={ButtonVariant.Plain}
            onPress={onPress}
            label={label}
            className={`${paneControl} shrink-0${isAccent ? " border-(--hud-accent)" : ""}`}
        >
            <Text
                className={paneText}
                style={hudType(13, isAccent ? "var(--hud-accent)" : undefined)}
            >
                {children}
            </Text>
        </Button>
    );
}

/** A leader's setting as a switch that shows its state. */
function SettingSwitch({
    label,
    isOn,
    onPress,
}: {
    label: string;
    isOn: boolean;
    onPress: () => void;
}) {
    return (
        <Row align={Align.Center} style={{ gap: formatHudLength(8) }}>
            <Text className={`${paneText} flex-1`} style={hudType(14)}>
                {label}
            </Text>
            <Toggle label={label} value={isOn} onChange={onPress} />
        </Row>
    );
}

/** The groups plugin's component: the game's own children, and the
 *  group's window beside them. */
export function GroupsView({ children }: PropsWithChildren) {
    return (
        <>
            {children}
            <GroupPanel />
            <GroupCue />
            <GroupVitals />
            <StarterObjectives />
        </>
    );
}

/** The group's window and the J key that opens it. */
export function GroupPanel() {
    const isOpen = useGroupPanel((state) => state.isOpen);
    const player = useWorldRead((read) => readLocalPlayer(read));
    const view = useTrait(player, GroupViewTrait);
    useAction(groups.actions.open, {
        onPress: () =>
            isOpen
                ? useGroupPanel.setState({ isOpen: false })
                : openGroupPanel(),
    });
    return (
        <Window
            id="group"
            title="Your group"
            open={isOpen}
            onClose={() => useGroupPanel.setState({ isOpen: false })}
            slot={Slot.Left}
            className="w-[min(92vw,calc(var(--hud-unit)*400))]"
        >
            {view && <GroupRows view={view} />}
        </Window>
    );
}
