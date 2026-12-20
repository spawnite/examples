import { Fragment, useEffect, useRef } from "react";
import { create } from "zustand";
import {
    Align,
    AudioBusName,
    Bar,
    BarSize,
    Button,
    ButtonVariant,
    CommandStatus,
    formatHudLength,
    Hud,
    InputPrompt,
    Panel,
    playSound,
    preloadSound,
    Row,
    sendCommand,
    Slot,
    Stack,
    Text,
    useAction,
    useMenu,
    useWorld,
    useWorldRead,
} from "@spawnite/engine";
import {
    commandRefusalLines,
    readLocalPlayer,
    readPlayerId,
    readPlayerName,
    readUnixSeconds,
    type PlayerEntity,
    type World,
} from "@spawnite/engine/core";
import { cardPick } from "@spawnite/assets/sounds";
import { findGroupById, findPlayerGroup, GroupTrait } from "./group";
import { groups } from "./groups.plugin";
import { readJoinPreview, useGroupPanel } from "./GroupPanel";
import { groupRefusalLines } from "./lines";
import { readLookedPlayer } from "./lookInvite";
import { invitationSeconds } from "./roster";
import { paneControl, paneText } from "../hud/paneLook";
import { hudType } from "../hud/type";
import { GroupViewTrait, isLive } from "./view";

//  The group's cues on the HUD while its window is shut. An invitation
//  waiting for the player is a card of its own at the top right, away from
//  the world's cues, with its keys and a bar that runs down to its lapse;
//  a second waits behind it. One line over the group's vitals says the
//  rest, with its keys: a request waiting for the player's answer, the
//  player looked at, whom I invites, or what came of the player's own
//  invitation. No line stands through ordinary play: the look prompt
//  teaches the invite, and the first card's note names the group's key.
//  Rust invites the player looked at with a key,
//  and alerts the invitee with a sound and a line naming the sender
//  (Facepunch's team wiki and Rustafied, read 2026-11-20).

/** The invitation's sound.
 *  ponytail: a card's pick stands in for a notice sound the library lacks;
 *  a short chime of its own lifts it. */
const noticeSound = cardPick;
preloadSound(noticeSound);

/** Seconds an answer's line shows, such as "Invited Ben". */
const answerLineSeconds = 5;

/** The newest answer's line, with when it ends. */
export const useGroupCue = create<{
    answer: { line: string; untilSeconds: number } | null;
    /** Whether a screen, such as the map, covers the cue. */
    isCovered: boolean;
}>(() => ({ answer: null, isCovered: false }));

/** Shows `line` as the newest answer for a few seconds. */
function showAnswer(world: World, line: string) {
    useGroupCue.setState({
        answer: {
            line,
            untilSeconds: readUnixSeconds(world) + answerLineSeconds,
        },
    });
}

/** A key the cue names, and what it does. */
export enum CueKey {
    /** I: accepts the invitation, or invites the player looked at. */
    Invite = "invite",
    /** J: opens the group's window. */
    Open = "open",
}

/** What the cue shows: its line, and each key with its word. */
export interface GroupCueLine {
    line: string;
    keys: { key: CueKey; label: string }[];
}

/** Whether `player` may invite `other` now: `other` stands outside the
 *  player's group and holds no invitation from it, and the player decides
 *  for the group, the group lets every member invite, or the player is in
 *  no group. */
function canInvite(world: World, player: PlayerEntity, other: PlayerEntity) {
    const id = readPlayerId(player);
    const otherId = readPlayerId(other);
    const view = player.get(GroupViewTrait);
    const record = findPlayerGroup(world, id)?.get(GroupTrait);
    if (!record) return true;
    if (record.members.includes(otherId)) return false;
    if (
        view?.invitations.some(
            (each) => each.player === otherId && isLive(each, world),
        )
    )
        return false;
    return view?.actingLeader === id || record.memberInvitesJoin;
}

/** Whole seconds from the world's clock to `untilSeconds`, none past it. */
function readSecondsLeft(world: World, untilSeconds: number) {
    return Math.max(0, Math.ceil(untilSeconds - readUnixSeconds(world) - 1e-6));
}

/** The invitations waiting for `player` that the world's clock has not
 *  lapsed, the first sent first: the room's view of them may lag the lapse
 *  by a second, and a lapsed one takes no key. */
export function readLiveOffers(world: World, player: PlayerEntity) {
    return (player.get(GroupViewTrait)?.offers ?? []).filter((offer) =>
        isLive(offer, world),
    );
}

/** The group `player` leaves by accepting an invitation, as its card and
 *  the window say it, such as "ada's group", or null where the player
 *  stands alone or in no group. */
export function readLeavesGroup(
    world: World,
    player: PlayerEntity,
): string | null {
    const id = readPlayerId(player);
    const record = findPlayerGroup(world, id)?.get(GroupTrait);
    if (!record || record.members.length <= 1) return null;
    if (record.leader === id) return "your group";
    const leader = player
        .get(GroupViewTrait)
        ?.members.find((each) => each.player === record.leader);
    return `${leader?.name || "its leader"}'s group`;
}

/** What the invitation card shows `player`: the first invitation sent,
 *  its seconds left, how many more wait behind it, and the group an
 *  accept leaves; or null with none waiting. */
export function readInvitationCard(world: World, player: PlayerEntity) {
    const offers = readLiveOffers(world, player);
    const offer = offers[0];
    if (!offer) return null;
    const secondsLeft = readSecondsLeft(world, offer.untilSeconds);
    return {
        group: offer.group,
        leaderName: offer.leaderName || offer.from,
        /** The member who sent it, where another than the leader did. */
        from: offer.from && offer.from !== offer.leaderName ? offer.from : null,
        secondsLeft,
        share: Math.min(1, secondsLeft / invitationSeconds),
        queued: offers.length - 1,
        leavesGroup: readLeavesGroup(world, player),
    };
}

/** What I does now. */
export enum InviteKeyAction {
    /** Accepts the invitation on the card. */
    Accept = "accept",
    /** Opens the window to confirm an accept that leaves a group of others
     *  or packs the player's own home. */
    Confirm = "confirm",
    /** Invites the player looked at. */
    Invite = "invite",
    /** Nothing. */
    None = "none",
}

/** What I does for `player` looking at `looked`: an invitation waiting
 *  takes it, whoever the player looks at; otherwise it invites only the
 *  player the cue names now, never under an answer's line. */
export function readInviteKeyAction(
    world: World,
    player: PlayerEntity,
    looked: PlayerEntity | null,
): InviteKeyAction {
    if (readLiveOffers(world, player)[0]) {
        const playerId = readPlayerId(player);
        return readLeavesGroup(world, player) ||
            readJoinPreview(world, { playerId })
            ? InviteKeyAction.Confirm
            : InviteKeyAction.Accept;
    }
    const answer = useGroupCue.getState().answer;
    if (answer && readUnixSeconds(world) < answer.untilSeconds)
        return InviteKeyAction.None;
    return readGroupCue(world, player, looked)?.keys.some(
        (each) => each.key === CueKey.Invite,
    )
        ? InviteKeyAction.Invite
        : InviteKeyAction.None;
}

/** The cue `player`'s HUD shows for the group, or null; `looked` is the
 *  player the camera looks at. */
export function readGroupCue(
    world: World,
    player: PlayerEntity,
    looked: PlayerEntity | null = null,
): GroupCueLine | null {
    const view = player.get(GroupViewTrait);
    //  An invitation waiting is the card's, and I answers it, so the line
    //  offers no key of its own meanwhile.
    if (readLiveOffers(world, player)[0]) return null;
    const id = readPlayerId(player);
    //  The player looked at first, since a look is brief and a request
    //  waits for days: the request shows again once the look moves on.
    if (looked && canInvite(world, player, looked))
        return {
            line: `Invite ${readPlayerName(looked)} to your group`,
            keys: [{ key: CueKey.Invite, label: "" }],
        };
    const request = view?.requests[0];
    if (request && view.actingLeader === id)
        return {
            line: `${request.name || "A player"} asks to join your group`,
            keys: [{ key: CueKey.Open, label: "Answer" }],
        };
    const waiting = view?.invitations
        .filter((each) => isLive(each, world))
        .at(-1);
    return waiting
        ? {
              line: `Waiting for ${waiting.name}, ${readSecondsLeft(world, waiting.untilSeconds)} s`,
              keys: [],
          }
        : null;
}

/** Says what came of each invitation the player's group sent: a join, a
 *  join a siege holds until its settlement, or an invitation gone with no
 *  join, a decline or a lapse. */
function useInvitationAnswers() {
    const world = useWorld();
    const sent = useWorldRead((read) => {
        const view = readLocalPlayer(read)?.get(GroupViewTrait);
        //  A held join waits as an invitation does, and is told once it
        //  lands.
        return view
            ? [...view.invitations, ...view.heldJoins].map(
                  ({ player, name }) => ({ player, name }),
              )
            : null;
    });
    const held = useWorldRead(
        (read) =>
            readLocalPlayer(read)
                ?.get(GroupViewTrait)
                ?.heldJoins.map(({ player }) => player) ?? null,
    );
    const members = useWorldRead((read) => {
        const player = readLocalPlayer(read);
        const group = player && findPlayerGroup(read, readPlayerId(player));
        const members = group?.get(GroupTrait)?.members;
        return members ? [...members] : null;
    });
    const before = useRef<{ player: string; name: string }[]>([]);
    const heldBefore = useRef<string[]>([]);
    useEffect(() => {
        const now = sent ?? [];
        for (const gone of before.current) {
            if (now.some((each) => each.player === gone.player)) continue;
            showAnswer(
                world,
                members?.includes(gone.player)
                    ? `${gone.name} joined your group`
                    : `${gone.name} did not join`,
            );
        }
        //  An invitation that became a join the night holds, told as it
        //  moves into the held list.
        for (const each of now)
            if (
                held?.includes(each.player) &&
                !heldBefore.current.includes(each.player)
            )
                showAnswer(world, `${each.name} joins when the night settles`);
        before.current = now.map(({ player, name }) => ({ player, name }));
        heldBefore.current = [...(held ?? [])];
    }, [sent, members, held, world]);
}

/** Plays the notice once for each new invitation waiting for the player. */
function useOfferSound() {
    const offer = useWorldRead((read) => {
        const player = readLocalPlayer(read);
        return (player && readLiveOffers(read, player)[0]?.group) ?? null;
    });
    const last = useRef<string | null>(null);
    useEffect(() => {
        if (offer && offer !== last.current)
            playSound(noticeSound, { bus: AudioBusName.Interface });
        last.current = offer;
    }, [offer]);
}

/** The line a refused or unanswered group command shows. */
function readRefusalLine(result: { status: CommandStatus; reason?: string }) {
    if (result.status !== CommandStatus.Refused)
        return "No answer came: try once more.";
    const reason = result.reason ?? "";
    return (
        (groupRefusalLines as Record<string, string>)[reason] ??
        (commandRefusalLines as Record<string, string>)[reason] ??
        reason
    );
}

/** Whether the engine's menu covers the play, under which the group's
 *  keys rest. */
//  ponytail: the engine hands a page action its key under its own menu,
//  so the game asks the menu itself, as Holdfast's gathering does; an
//  engine rest for page actions under the menu would lift it.
const isUnderMenu = () => useMenu.getState().open;

/** What the HUD drew for I: the player its cue offers to invite, or
 *  null, and the group whose invitation the card shows, or null. */
interface DrawnInviteKey {
    invitee: PlayerEntity | null;
    shownGroup: string | null;
}

/** I: accepts the invitation whose card shows, or invites the player the
 *  drawn cue names. The world can move between the draw and the press, so
 *  the press acts only where the drawn HUD and the world agree. An
 *  acceptance that leaves a group of others or packs the player's own home
 *  of one opens the window, which says so before a second press. */
function useInviteKey(world: World, enabled: boolean, drawn: DrawnInviteKey) {
    const drawnRef = useRef(drawn);
    drawnRef.current = drawn;
    useAction(groups.actions.invite, {
        enabled,
        onPress: () => {
            const player = readLocalPlayer(world);
            if (!player || isUnderMenu()) return;
            const { invitee: looked, shownGroup } = drawnRef.current;
            const action = readInviteKeyAction(world, player, looked);
            //  An answer is to the invitation the card shows, never the
            //  next one a lapse brought up before the card drew again.
            const offer = readLiveOffers(world, player).find(
                (each) => each.group === shownGroup,
            );
            const isAnswer =
                action === InviteKeyAction.Confirm ||
                action === InviteKeyAction.Accept;
            if (isAnswer && !offer) return;
            if (action === InviteKeyAction.Confirm) {
                useGroupPanel.setState({ isOpen: true });
                return;
            }
            if (action === InviteKeyAction.Accept && offer) {
                acceptOffer(world, offer);
                return;
            }
            //  An invitation goes to the player the cue named, while the
            //  cue shows and the look still names them, in reach and out
            //  of a free look.
            if (
                action !== InviteKeyAction.Invite ||
                !looked ||
                useGroupCue.getState().isCovered ||
                readLookedPlayer(world) !== looked
            )
                return;
            const name = readPlayerName(looked);
            void sendCommand(world, groups.commands.invite, {
                player: looked,
            }).then((result) =>
                showAnswer(
                    world,
                    result.status === CommandStatus.Accepted
                        ? `Invited ${name}`
                        : readRefusalLine(result),
                ),
            );
        },
    });
}

/** Accepts `offer` for the local player, and says so: a join that lands,
 *  or one the group's night holds until its settlement. */
function acceptOffer(
    world: World,
    offer: { group: string; leaderName: string; from: string },
) {
    const group = findGroupById(world, offer.group);
    if (!group) return;
    const leader = offer.leaderName || offer.from;
    void sendCommand(world, groups.commands.accept, { group }).then((result) =>
        showAnswer(
            world,
            result.status !== CommandStatus.Accepted
                ? readRefusalLine(result)
                : result.value.isHeld
                  ? `You join ${leader}'s group when its night settles`
                  : `You joined ${leader}'s group`,
        ),
    );
}

/** Declines the invitation on the player's card, as P or the card's
 *  Decline does: answers whether one was there to decline. */
export function declineShownInvitation(world: World, groupId: string): boolean {
    const player = readLocalPlayer(world);
    //  A button answers the offer it was drawn for, never the next in the
    //  queue that a lapse or a second press brought up.
    const offer =
        player &&
        readLiveOffers(world, player).find((each) => each.group === groupId);
    const group = offer && findGroupById(world, offer.group);
    if (!offer || !group) return false;
    const leader = offer.leaderName || offer.from;
    void sendCommand(world, groups.commands.decline, { group }).then((result) =>
        showAnswer(
            world,
            result.status === CommandStatus.Accepted
                ? `Declined ${leader}'s group`
                : readRefusalLine(result),
        ),
    );
    return true;
}

/** The invitation waiting for the local player, as a card at the top
 *  right: the leader's name large, the keys, and a bar that runs down to
 *  the lapse. */
function InvitationCard() {
    const hasCard = useWorldRead((read) => {
        const player = readLocalPlayer(read);
        return !!player && readInvitationCard(read, player) !== null;
    });
    if (!hasCard) return null;
    return (
        <Hud>
            <Panel
                slot={Slot.TopRight}
                className="items-end"
                style={{
                    margin: `${formatHudLength(16)} ${formatHudLength(16)} 0 0`,
                }}
            >
                <InvitationPlate />
            </Panel>
        </Hud>
    );
}

/** The invitation waiting for the local player, with its answers and its
 *  lapse, or nothing: on the HUD's card, and over the map, which covers
 *  the HUD while it is open. */
export function InvitationPlate() {
    const world = useWorld();
    const card = useWorldRead((read) => {
        const player = readLocalPlayer(read);
        return player ? readInvitationCard(read, player) : null;
    });
    if (!card) return null;
    //  A tap or a click answers as I does: an accept that leaves a group of
    //  others or packs a home opens the window first.
    const onAccept = () => {
        const player = readLocalPlayer(world);
        const offer =
            player &&
            readLiveOffers(world, player).find(
                (each) => each.group === card.group,
            );
        if (!player || !offer) return;
        if (
            readInviteKeyAction(world, player, null) === InviteKeyAction.Confirm
        )
            useGroupPanel.setState({ isOpen: true });
        else acceptOffer(world, offer);
    };
    return (
        <Stack
            role="alertdialog"
            aria-label={`${card.leaderName} invites you to their group`}
            align={Align.Stretch}
            className="hud-plate border border-(--hud-edge)"
            style={{
                gap: formatHudLength(6),
                padding: `${formatHudLength(10)} ${formatHudLength(14)}`,
                minWidth: formatHudLength(260),
            }}
        >
            <Text style={hudType(22)} className="font-semibold">
                {card.leaderName}
            </Text>
            <Text style={hudType(14)}>
                invites you to their group
                {card.from ? `, sent by ${card.from}` : ""}
            </Text>
            {card.leavesGroup && (
                <Text style={hudType(13, "var(--hud-ink-muted)")}>
                    You leave {card.leavesGroup}
                </Text>
            )}
            <Row
                align={Align.Center}
                style={{
                    gap: formatHudLength(8),
                    paddingTop: formatHudLength(4),
                }}
            >
                <Button
                    variant={ButtonVariant.Plain}
                    onPress={onAccept}
                    className={paneControl}
                >
                    <Row
                        align={Align.Center}
                        style={{ gap: formatHudLength(8) }}
                    >
                        <InputPrompt input={groups.actions.invite} />
                        <Text className={paneText} style={hudType(14)}>
                            Accept
                        </Text>
                    </Row>
                </Button>
                <Button
                    variant={ButtonVariant.Plain}
                    onPress={() => declineShownInvitation(world, card.group)}
                    className={paneControl}
                >
                    <Row
                        align={Align.Center}
                        style={{ gap: formatHudLength(8) }}
                    >
                        <InputPrompt input={groups.actions.decline} />
                        <Text className={paneText} style={hudType(14)}>
                            Decline
                        </Text>
                    </Row>
                </Button>
                {card.queued > 0 && (
                    <Text
                        style={hudType(13, "var(--hud-ink-muted)")}
                        className="ml-auto"
                    >
                        {card.queued} more waiting
                    </Text>
                )}
            </Row>
            <Bar
                label="Seconds until the invitation lapses"
                value={card.secondsLeft}
                maximum={invitationSeconds}
                color="var(--hud-accent)"
                size={BarSize.Small}
                className="w-full"
            />
        </Stack>
    );
}

/** The input each cue key names, read when drawn, since this module
 *  loads while the plugin that declares them still does. */
const readCueInput = (key: CueKey) =>
    key === CueKey.Invite ? groups.actions.invite : groups.actions.open;

/** The cue on the local player's HUD, and the I key it names. */
export function GroupCue() {
    const world = useWorld();
    const answer = useGroupCue((state) => state.answer);
    const isOpen = useGroupPanel((state) => state.isOpen);
    //  The group's window or the map over the cue.
    const isHidden = useGroupCue((state) => state.isCovered) || isOpen;
    //  An answer's line ends on the world's clock, at its own moment, with
    //  the world. The read is a flag, so the cue draws again when the line
    //  ends and not each tick: a still page with no answer pays nothing for
    //  it, nor one whose cue is hidden.
    const isAnswerShown = useWorldRead(
        (read) =>
            !!answer &&
            !isHidden &&
            readUnixSeconds(read) < answer.untilSeconds,
    );
    //  The cue, and the player I invites from it, read together and none
    //  while hidden or under an answer, so a countdown or a look draws only
    //  when it changes the line or whom I invites.
    const isCueShown = !isHidden && !isAnswerShown;
    const drawn = useWorldRead((read) => {
        const player = readLocalPlayer(read);
        if (!player || !isCueShown) return null;
        const looked = readLookedPlayer(read);
        const line = readGroupCue(read, player, looked);
        return line
            ? {
                  line,
                  invitee: line.keys.some((each) => each.key === CueKey.Invite)
                      ? looked
                      : null,
              }
            : null;
    });
    const cue = drawn?.line ?? null;
    //  The group whose invitation the card shows, which I and P answer.
    const shownGroup = useWorldRead((read) => {
        const player = readLocalPlayer(read);
        return (player && readLiveOffers(read, player)[0]?.group) || null;
    });
    const shownGroupRef = useRef(shownGroup);
    shownGroupRef.current = shownGroup;
    useInvitationAnswers();
    useOfferSound();
    const shown: GroupCueLine | null =
        answer && isAnswerShown ? { line: answer.line, keys: [] } : cue;
    //  The window's own buttons answer while it is open, so the keys of
    //  the shut window's cues rest.
    useInviteKey(world, !isOpen, {
        invitee: shown === cue ? (drawn?.invitee ?? null) : null,
        shownGroup,
    });
    useAction(groups.actions.decline, {
        enabled: shownGroup !== null && !isOpen,
        onPress: () => {
            if (shownGroupRef.current && !isUnderMenu())
                declineShownInvitation(world, shownGroupRef.current);
        },
    });
    return (
        <>
            {!isOpen && <InvitationCard />}
            {shown && !isOpen && (
                <Hud>
                    <Panel
                        slot={Slot.BottomLeft}
                        order={-2}
                        className="items-start"
                        style={{
                            margin: `0 0 ${formatHudLength(8)} ${formatHudLength(16)}`,
                        }}
                    >
                        <Row
                            role="status"
                            align={Align.Center}
                            //  The vitals' soft plate, so the line holds on
                            //  sunlit grass and stays one line.
                            className="whitespace-nowrap bg-[linear-gradient(90deg,rgb(8_10_9/45%)_0%,rgb(8_10_9/35%)_70%,transparent_100%)]"
                            style={{
                                gap: formatHudLength(8),
                                padding: `${formatHudLength(4)} ${formatHudLength(48)} ${formatHudLength(4)} ${formatHudLength(8)}`,
                            }}
                        >
                            <Text size="sm">{shown.line}</Text>
                            {shown.keys.map(({ key, label }) => (
                                <Fragment key={key}>
                                    <InputPrompt input={readCueInput(key)} />
                                    {label && <Text size="sm">{label}</Text>}
                                </Fragment>
                            ))}
                        </Row>
                    </Panel>
                </Hud>
            )}
        </>
    );
}
