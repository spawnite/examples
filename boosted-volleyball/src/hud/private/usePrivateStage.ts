import {
    ConnectionState,
    ConnectionTrait,
    PlayerTrait,
    Role,
    usePlayer,
    useQueryFirst,
    useTrait,
    useWorld,
    useWorldRead,
} from "@spawnite/engine";
import {
    isPlayer,
    readControlled,
    readPlayerId,
    readPlayers,
    readTrait,
    sendCommand,
    TransformTrait,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import { useMemo } from "react";
import { CarTrait } from "../../car/car";
import {
    isSearching,
    lobbies,
    LobbyTrait,
    readStandingSeat,
    type StandingSeat,
} from "../../lobby/lobby";
import {
    PrivateBotSkill,
    PrivateMatchTrait,
} from "../../lobby/matchRoomRecord";
import { useLobbyParty } from "../../lobby/party";
import { PublicRankTrait } from "../../lobby/rank";
import { RankTier } from "../../lobby/rankDisplay";
import { useArrivals } from "../../lobby/useLobbyMenu";
import { Side } from "../../rules/sides";
import { readStage, type Stage } from "./stageModel";
import { useStagePresses } from "./useStagePresses";

//  The private setup's behaviour, apart from its look: the party, the
//  sides and the cars read into `readStage`'s facts, and each press with
//  its waiting and refused lines, by the rules of `useStagePresses`.

/** What one person in the room shows on the stage, copied out of the
 *  world. */
interface StagePerson {
    id: string;
    name: string;
    tier: RankTier;
    division: 1 | 2 | 3 | null;
    isAway: boolean;
    car: Entity | null;
    /** The setup's seat the car stands on, or null. */
    seat: StandingSeat | null;
}

/** Each person in the room, bots left out, with their car and where it
 *  stands. */
function readStagePeople(world: World): StagePerson[] {
    const people: StagePerson[] = [];
    for (const player of readPlayers(world)) {
        if (readTrait(player, PlayerTrait)?.role === Role.Bot) continue;
        const [car] = readControlled(world, player, CarTrait);
        const pose = car ? readTrait(car, TransformTrait) : undefined;
        const badge = readTrait(player, PublicRankTrait);
        people.push({
            id: readPlayerId(player),
            name: readTrait(player, PlayerTrait)?.name ?? "",
            tier: badge?.tier ?? RankTier.Unavailable,
            division: badge?.division ?? null,
            isAway:
                readTrait(player, ConnectionTrait)?.state ===
                ConnectionState.Held,
            car: car ?? null,
            seat: pose ? readStandingSeat(pose) : null,
        });
    }
    return people;
}

/** The stage, the cars it stands on, and its presses. */
export interface PrivateStage {
    stage: Stage;
    /** Each member's car by id, which its plate stands over. */
    cars: ReadonlyMap<string, Entity>;
    /** The friends who joined a moment ago, for the toast. */
    arrivals: readonly { id: string; name: string; side: Side | null }[];
    /** Whether a press would go now, with no other on its way to the room. */
    isPressOpen: boolean;
    /** Moves this page's player to the other side: S, the pad's X and the
     *  other heading's Join. */
    switchSide: () => void;
    chooseSkill: (skill: PrivateBotSkill) => void;
    start: () => void;
    back: () => void;
}

/** The private setup's stage for this page. */
export function usePrivateStage(): PrivateStage {
    const world = useWorld();
    const me = usePlayer();
    const party = useLobbyParty();
    const record = useTrait(
        useQueryFirst(PrivateMatchTrait),
        PrivateMatchTrait,
    );
    const lobby = useTrait(useQueryFirst(LobbyTrait), LobbyTrait);
    const people = useWorldRead(readStagePeople);
    const memberIds = party?.memberIds ?? [];
    const arriving = useArrivals(memberIds);
    const leader = party?.leader ?? null;
    const isLeader = leader !== null && leader === me;
    const myId = me && isPlayer(me) ? readPlayerId(me) : "";
    const leaderId = leader && isPlayer(leader) ? readPlayerId(leader) : "";
    const sides = record?.sideByPlayerId ?? {};
    const byId = new Map(people.map((person) => [person.id, person]));
    const members = memberIds.map((id) => {
        const person = byId.get(id);
        return {
            id,
            name: person?.name ?? "",
            side: Object.hasOwn(sides, id) ? (sides[id] ?? null) : null,
            isYou: id === myId,
            isLeader: id === leaderId,
            badge: {
                tier: person?.tier ?? RankTier.Unavailable,
                division: person?.division ?? null,
            },
            //  A member with no person in the room yet is one whose seat
            //  the party holds for a reconnect.
            isAway: person?.isAway ?? true,
            isArriving: id !== myId && arriving.has(id),
        };
    });
    const standing = new Map<string, StandingSeat>();
    const cars = new Map<string, Entity>();
    for (const person of people) {
        if (person.seat) standing.set(person.id, person.seat);
        if (person.car) cars.set(person.id, person.car);
    }
    const skill = record?.botSkill ?? PrivateBotSkill.Standard;
    const mySide = members.find((member) => member.isYou)?.side ?? null;
    const epoch = record?.contestEpoch ?? 0;
    const senders = useMemo(
        () => ({
            side: (side: Side) =>
                sendCommand(world, lobbies.commands.choosePrivateSide, {
                    side,
                }),
            start: (botSkill: PrivateBotSkill) =>
                sendCommand(world, lobbies.commands.startPrivateMatch, {
                    botSkill,
                    expectedEpoch: epoch,
                }),
            back: () => sendCommand(world, lobbies.commands.backToMenu, {}),
            pick: (botSkill: PrivateBotSkill) =>
                sendCommand(world, lobbies.commands.choosePrivateBotSkill, {
                    botSkill,
                }),
        }),
        [world, epoch],
    );
    const presses = useStagePresses({ senders, mySide, roomSkill: skill });
    const stage = readStage({
        members,
        standing,
        isLeader,
        leaderName: members.find((member) => member.isLeader)?.name ?? "",
        //  The leader sees the skill they picked last, which Start
        //  carries. Every other page sees the room's.
        botSkill: isLeader ? presses.pickedSkill : skill,
        pending: presses.pending,
        refusal: presses.refusal,
        isSearching: isSearching(lobby?.search ?? ""),
    });
    const { chooseSide } = presses;
    const otherSide = stage.bar.side.other;
    const arrivals = members
        .filter((member) => member.isArriving)
        .map(({ id, name, side }) => ({ id, name, side }));
    return {
        stage,
        cars,
        arrivals,
        isPressOpen: presses.isGateOpen,
        switchSide: () => chooseSide(otherSide),
        chooseSkill: presses.chooseSkill,
        start: presses.start,
        back: presses.back,
    };
}
