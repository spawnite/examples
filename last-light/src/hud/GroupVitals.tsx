import {
    CharacterTrait,
    ConnectionState,
    ConnectionTrait,
    engineActions,
    formatHudLength,
    Gap,
    HealthTrait,
    Hud,
    InputPrompt,
    Justify,
    Panel,
    PartyMemberState,
    readControlled,
    readPlayerId,
    readPlayers,
    readTrait,
    Row,
    Slot,
    Stack,
    Text,
    TransformTrait,
    useWorldRead,
    type PartyMemberVitals,
    type PlayerEntity,
    type World,
} from "@spawnite/engine";
import {
    DownedTrait,
    findCharacter,
    readLocalPlayer,
    readUnixSeconds,
} from "@spawnite/engine/core";
import type { CSSProperties } from "react";
import { findDownedInReach, knockoutSeconds } from "../deep/knockout";
import { findPlayerGroup, GroupTrait } from "../group/group";
import {
    findGroupPositions,
    GroupPositionsTrait,
    standingUntil,
    type GroupPositions,
} from "../group/positions";
import { readLocalGroupView } from "../group/view";
import { vitals } from "./StatusLine";
import { hudType } from "./type";

//  The group's other members over the chat's line and the player's own
//  health at the bottom left, as Arc Raiders groups a squad's vitals there:
//  each name on a row whose own fill is their health while their character
//  stands on this page, and "Knocked out" or "Away" said in words. A
//  knocked-out member's row counts their wait down at any distance, from
//  the group's record the room sends its members, with how far away they
//  lie, as The Division 2's group tracker gives a distance (from memory),
//  and names the revive key while the player stands in reach.

/** One member's row as this page reads it: whether the player's touch
 *  would revive them, which the row turns into the revive key. */
export interface GroupMemberVitals extends Omit<
    PartyMemberVitals,
    "revivePrompt"
> {
    isInReach: boolean;
}

/** Where a knocked-out member lies and until when, from the group's
 *  record. */
interface KnockedOutPlace {
    /** The Unix second the knockout ends without a revive. */
    until: number;
    x: number;
    z: number;
}

/** Each knocked-out member of the local player's group, by player id,
 *  from the record the room writes for the group. */
function readKnockedOut(world: World, selfId: string) {
    const knockedOut = new Map<string, KnockedOutPlace>();
    const group = findPlayerGroup(world, selfId)?.get(GroupTrait);
    const record: GroupPositions | undefined =
        group && findGroupPositions(world, group.id)?.get(GroupPositionsTrait);
    if (!group || !record) return knockedOut;
    record.players.forEach((player, at) => {
        //  The places reach the page after the group's record, so one who
        //  has left keeps a slot a moment: theirs is no member's place.
        if (!group.members.includes(player)) return;
        const seconds = record.knockedOutUntilSeconds[at];
        if (Number.isFinite(seconds) && seconds !== standingUntil)
            knockedOut.set(player, {
                until: seconds,
                x: record.x[at],
                z: record.z[at],
            });
    });
    return knockedOut;
}

/** Whole metres over the ground from `from` to the record's `place`, or
 *  none where either is unknown. Whole, so the rows draw again only as
 *  the distance moves a metre. */
function measureDistance(
    from: { x: number; z: number } | undefined,
    place: KnockedOutPlace | undefined,
) {
    if (!from || !place || ![place.x, place.z].every(Number.isFinite))
        return undefined;
    return Math.round(Math.hypot(place.x - from.x, place.z - from.z));
}

/** The knockout's wait as the row counts it, from the group's record:
 *  its end, a Unix second on the room's clock, is the knockout's id, and
 *  the page counts to it on the room's clock as the page keeps it, so the
 *  count reads the same on either side of the page's reach. None in the
 *  moment before the record lands, so one knockout keeps one id. Whole
 *  seconds, rounded up, so the rows draw again once a second. */
function readDownedTimer(
    world: World,
    until: number | undefined,
): PartyMemberVitals["downedTimer"] {
    if (until === undefined) return undefined;
    return {
        id: until,
        seconds: knockoutSeconds,
        remainingSeconds: Math.max(
            0,
            Math.ceil(until - readUnixSeconds(world) - 1e-6),
        ),
    };
}

/** Each other member of the local player's group, as the party's rows
 *  draw them; none for a player alone. */
export function readGroupVitals(world: World): GroupMemberVitals[] {
    const view = readLocalGroupView(world);
    const self = readLocalPlayer(world);
    if (!view || !self) return [];
    const selfId = readPlayerId(self);
    const present = new Map<string, PlayerEntity>(
        readPlayers(world).map((player) => [readPlayerId(player), player]),
    );
    const knockedOut = readKnockedOut(world, selfId);
    //  The group's record, which the page's view and places trail a moment.
    const record = findPlayerGroup(world, selfId)?.get(GroupTrait);
    const own = findCharacter(world, self);
    const ownFeet = own?.get(TransformTrait)?.position;
    //  The downed character the player's touch would get up now.
    const inReach =
        own && !own.has(DownedTrait) ? findDownedInReach(world, own) : null;
    return view.members
        .filter((member) => member.player !== selfId)
        .map((member): GroupMemberVitals => {
            const player = present.get(member.player);
            //  A dropped connection the room holds reads away, as one
            //  that left does, whatever its character's state.
            const isHeld =
                player !== undefined &&
                readTrait(player, ConnectionTrait)?.state ===
                    ConnectionState.Held;
            if (!player || isHeld)
                return {
                    key: member.player,
                    name: member.name,
                    healthFraction: null,
                    state: PartyMemberState.Disconnected,
                    isInReach: false,
                };
            //  The character the member controls, which every page in
            //  its reach receives; the player's own link to it reaches the
            //  owner alone.
            const character = readControlled(world, player, CharacterTrait)[0];
            const health = character?.get(HealthTrait);
            const place = knockedOut.get(member.player);
            const until = place?.until;
            //  On this page, the character's own state; past its reach,
            //  the group's record.
            const isDown = character
                ? character.has(DownedTrait)
                : until !== undefined;
            const downedTimer = isDown
                ? readDownedTimer(world, until)
                : undefined;
            const isInReach =
                isDown &&
                character !== undefined &&
                character === inReach &&
                !!record?.members.includes(member.player);
            //  The way to a knocked-out member, until the revive key shows
            //  they are here.
            const distance =
                isDown && !isInReach
                    ? measureDistance(ownFeet, place)
                    : undefined;
            return {
                key: member.player,
                name: member.name,
                //  Whole hundredths, so a bar draws again only as it moves.
                healthFraction:
                    health && health.maximum > 0
                        ? Math.round((health.current / health.maximum) * 100) /
                          100
                        : null,
                state: isDown ? PartyMemberState.Downed : PartyMemberState.Up,
                ...(downedTimer && { downedTimer }),
                ...(distance !== undefined && { distance }),
                isInReach,
            };
        });
}

/** The share of health under which a standing member's row reads hurt, as
 *  the player's own bar does. */
const lowHealthShare = 0.3;

/** `seconds` as minutes and seconds, rounded up, such as 2:41. */
function formatWait(seconds: number) {
    const whole = Math.max(0, Math.ceil(seconds - 1e-6));
    return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

/** What a member's row draws: the share of it filled, whether the fill
 *  reads in the danger's red, and the words at its end. */
export function readRowState({
    healthFraction,
    state,
    downedTimer,
    distance,
}: GroupMemberVitals): { fill: number; isDanger: boolean; words: string } {
    if (state === PartyMemberState.Disconnected)
        return { fill: 0, isDanger: false, words: "Away" };
    if (state === PartyMemberState.Downed)
        return {
            fill: downedTimer
                ? downedTimer.remainingSeconds / downedTimer.seconds
                : 1,
            isDanger: true,
            words: [
                "Knocked out",
                downedTimer && formatWait(downedTimer.remainingSeconds),
                distance !== undefined && `${distance} m`,
            ]
                .filter(Boolean)
                .join(" · "),
        };
    return {
        fill: healthFraction ?? 0,
        isDanger: healthFraction !== null && healthFraction < lowHealthShare,
        words: "",
    };
}

/** A member's row: the name on a bar the row itself fills, the health of
 *  one who stands or the wait left of one who lies. */
function PartyRow({ member }: { member: GroupMemberVitals }) {
    const { fill, isDanger, words } = readRowState(member);
    const isGone = member.state === PartyMemberState.Disconnected;
    return (
        <Row
            role="listitem"
            gap={Gap.None}
            justify={Justify.Between}
            className="hud-plate hud-shadow ll-party-row overflow-hidden text-(--hud-ink)"
            aria-label={[
                member.name,
                words ||
                    (member.healthFraction !== null &&
                        `${Math.round(member.healthFraction * 100)}% health`),
            ]
                .filter(Boolean)
                .join(", ")}
            style={{
                width: formatHudLength(rowWidth),
                height: formatHudLength(28),
                padding: `0 ${formatHudLength(10)}`,
                opacity: isGone ? 0.6 : 1,
                ...readRowFill(fill, isDanger),
            }}
        >
            <Text
                className="truncate font-(family-name:--hud-font) font-semibold [text-shadow:0_1px_2px_rgb(0_0_0/85%)]"
                style={hudType(15)}
            >
                {member.name}
            </Text>
            {member.isInReach ? (
                <Row
                    gap={Gap.None}
                    className="shrink-0"
                    style={{ gap: formatHudLength(6) }}
                >
                    <Text style={hudType(13)}>
                        <InputPrompt input={engineActions.interact} />
                    </Text>
                    <Text className="hud-label" style={hudType(13)}>
                        Get up
                    </Text>
                </Row>
            ) : (
                words && (
                    <Text
                        className="hud-label shrink-0 [text-shadow:0_1px_2px_rgb(0_0_0/85%)]"
                        style={hudType(13)}
                    >
                        {words}
                    </Text>
                )
            )}
        </Row>
    );
}

/** The row's fill as its look's custom properties. */
function readRowFill(fill: number, isDanger: boolean): CSSProperties {
    const properties: Record<string, string> = {
        "--ll-fill": `${Math.min(Math.max(fill, 0), 1) * 100}%`,
        "--ll-fill-ink": isDanger
            ? "color-mix(in srgb, var(--hud-danger) 52%, transparent)"
            : "color-mix(in srgb, var(--hud-ink) 34%, transparent)",
    };
    return properties;
}

/** A row's width in HUD units, the health's number and bar. */
const rowWidth = vitals.gutter + vitals.gap + 260;

/** The group's rows over the chat's line and the health, in their
 *  column. */
export function GroupVitals() {
    const members = useWorldRead(readGroupVitals);
    if (members.length === 0) return null;
    return (
        <Hud>
            <Panel
                slot={Slot.BottomLeft}
                order={-1}
                className="items-start"
                style={{
                    margin: `0 0 ${formatHudLength(8)} ${formatHudLength(vitals.inset)}`,
                }}
            >
                <Stack
                    role="list"
                    aria-label="Your group"
                    gap={Gap.None}
                    style={{ gap: formatHudLength(4) }}
                >
                    {members.map((member) => (
                        <PartyRow key={member.key} member={member} />
                    ))}
                </Stack>
            </Panel>
        </Hud>
    );
}
