import { useFrame } from "@react-three/fiber";
import {
    Anchor,
    Button,
    ButtonVariant,
    Panel,
    readDrawnPose,
    Text,
    useWorld,
    type DrawnPose,
} from "@spawnite/engine";
import type { Entity } from "@spawnite/engine/core";
import { useMemo, useRef } from "react";
import { Quaternion, Vector3, type Group } from "three";
import { plateWords } from "../../lobby/homeContent";
import { MenuGlyph, MenuPress } from "../kit/menu";
import { readAppliedTuning } from "../../tuning/tuning";
import { PlateLine } from "../home/PlateLine";
import { withModifiers } from "../home/modifiers";
import { RemoveButton } from "../party/RemoveButton";
import { plateHeight, readPlateOffset, readRestCentre } from "./restCentre";
import type { StageInvite } from "./PrivateSetupStage";
import type { StageSeat } from "./stageModel";

//  The plates over the stage's seats: each player's over the car as its
//  view draws it, so a car the room moves takes its plate along, and each
//  bot's over its ghost, each open seat offering Invite. The plates are the
//  engine's anchored panels in the home's plate style, kept apart as
//  stacked nameplates are.

//  The home's own words for the player's mark, with no name before them.
const youMark = plateWords.you("");

/** A seat's name on its plate: the name gives way with an ellipsis, and
 *  the page's own mark and the leader's crown beside it never do. */
export function StagePlateName({ seat }: { seat: StageSeat }) {
    const { plate } = seat;
    return (
        <Text className="ss-plate-name">
            <Text className="ss-plate-name-text">{plate.name}</Text>
            {seat.isYou ? (
                <Text className="ss-plate-you">{youMark}</Text>
            ) : null}
            {plate.isLeader ? (
                <Text className="ss-crown" aria-label="Leader">
                    ♛
                </Text>
            ) : null}
        </Text>
    );
}

//  Scratch, written in place each frame.
const pose: DrawnPose = { position: new Vector3(), rotation: new Quaternion() };

function PlateFace({ seat }: { seat: StageSeat }) {
    const { plate } = seat;
    const isBot = seat.memberId === null;
    return (
        <Panel anchor={Anchor.At} keepApart className="ss-plate-pane is-stage">
            <Text
                as="div"
                className={withModifiers("ss-plate", {
                    marked: plate.isMarked,
                    bot: isBot,
                    away: seat.isAway,
                })}
            >
                <StagePlateName seat={seat} />
                <PlateLine plate={plate} />
            </Text>
            {seat.memberId === null ? null : (
                <RemoveButton playerId={seat.memberId} name={plate.name} />
            )}
        </Panel>
    );
}

/** An open seat: the home's Invite plate, with the bot who sits there
 *  until a friend comes as its line, and the key's prompt on the seat a
 *  friend who joins takes. */
function InviteFace({
    seat,
    invite,
    onInvite,
}: {
    seat: StageSeat;
    invite: StageInvite;
    onInvite: () => void;
}) {
    return (
        <Panel anchor={Anchor.At} keepApart className="ss-plate-pane is-stage">
            <Button
                variant={ButtonVariant.Plain}
                disabled={!invite.isEnabled}
                onPress={onInvite}
                className="ss-plate-button"
                label={plateWords.invite}
            >
                <Text className="ss-k ss-plate is-invite">
                    <Text className="ss-plate-name">
                        {seat.isLandingSeat ? (
                            <MenuGlyph press={MenuPress.Invite} />
                        ) : null}
                        {plateWords.invite}
                    </Text>
                    <Text className="ss-plate-line">{seat.plate.name}</Text>
                </Text>
            </Button>
        </Panel>
    );
}

/** A player's plate over `car` as drawn. */
function CarPlate({ seat, car }: { seat: StageSeat; car: Entity }) {
    const world = useWorld();
    const groupRef = useRef<Group>(null);
    useFrame(() => {
        const group = groupRef.current;
        if (!group || !readDrawnPose(world, car, pose)) return;
        group.position.set(
            pose.position.x + readPlateOffset(seat.side, seat.seat),
            pose.position.y + plateHeight,
            pose.position.z,
        );
    });
    return (
        <group ref={groupRef}>
            <PlateFace seat={seat} />
        </group>
    );
}

/** A bot's plate over its seat, as high over the car's centre at rest
 *  as a player's over its car. */
function SeatPlate({
    seat,
    invite,
    onInvite,
}: {
    seat: StageSeat;
    invite: StageInvite | null;
    onInvite: () => void;
}) {
    const world = useWorld();
    const tuning = readAppliedTuning(world);
    const { centre } = useMemo(
        () => readRestCentre(tuning, seat.side, seat.seat),
        [tuning, seat.side, seat.seat],
    );
    return (
        <group
            position={[
                centre.x + readPlateOffset(seat.side, seat.seat),
                centre.y + plateHeight,
                centre.z,
            ]}
        >
            {seat.isInviteSeat && invite ? (
                <InviteFace seat={seat} invite={invite} onInvite={onInvite} />
            ) : (
                <PlateFace seat={seat} />
            )}
        </group>
    );
}

/** Every seat's plate: a player's over its car, a bot's over its seat. */
export function StagePlates({
    seats,
    cars,
    invite,
    onInvite,
}: {
    seats: readonly StageSeat[];
    cars: ReadonlyMap<string, Entity>;
    invite: StageInvite | null;
    onInvite: () => void;
}) {
    return (
        <>
            {seats.map((seat) => {
                const key = `${seat.side}-${seat.seat}`;
                const car = seat.memberId ? cars.get(seat.memberId) : null;
                if (seat.memberId === null)
                    return (
                        <SeatPlate
                            key={key}
                            seat={seat}
                            invite={invite}
                            onInvite={onInvite}
                        />
                    );
                return car ? (
                    <CarPlate
                        key={`${key}-${seat.memberId}`}
                        seat={seat}
                        car={car}
                    />
                ) : null;
            })}
        </>
    );
}
