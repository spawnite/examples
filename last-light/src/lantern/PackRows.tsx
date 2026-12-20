import {
    Button,
    ButtonVariant,
    CommandStatus,
    Gap,
    Justify,
    Row,
    sendCommand,
    Text,
    useWorld,
} from "@spawnite/engine";
import {
    commandRefusalLines,
    readLocalPlayer,
    readPlayerId,
    type Entity,
    type RefusalOf,
} from "@spawnite/engine/core";
import { useState } from "react";
import { isGroupMember } from "../group/group";
import { LanternTrait } from "./lantern";
import { lanterns } from "./lanterns.plugin";
import { packAskLine, packRefusalLines, rebuildLine } from "./packLines";

//  The lantern's window's pack, for a member of a dry home: one press asks,
//  a second packs it into its lantern, the same pack the room makes once
//  the members leave.

const packLines: Readonly<
    Record<RefusalOf<typeof lanterns.commands.pack>, string>
> = { ...commandRefusalLines, ...packRefusalLines };

/** The pack's rows for `lantern`, a dry home, shown to its group's
 *  members; `onLine` takes the room's answer. */
export function PackRows({
    lantern,
    onLine,
}: {
    lantern: Entity;
    onLine: (line: string) => void;
}) {
    const world = useWorld();
    const [isAsked, setAsked] = useState(false);
    const record = lantern.get(LanternTrait);
    const player = readLocalPlayer(world);
    if (
        !record ||
        !player ||
        !isGroupMember(record.group, readPlayerId(player))
    )
        return null;
    const pack = () =>
        void sendCommand(world, lanterns.commands.pack, {}).then((result) => {
            setAsked(false);
            onLine(
                result.status === CommandStatus.Accepted
                    ? `Packed. ${rebuildLine}`
                    : result.status === CommandStatus.Refused
                      ? packLines[result.reason]
                      : "No answer came: look at the lantern before packing again.",
            );
        });
    return isAsked ? (
        <>
            <Text>{packAskLine}</Text>
            <Text>{rebuildLine}</Text>
            <Row gap={Gap.Small} justify={Justify.Center}>
                <Button variant={ButtonVariant.Accent} onPress={pack}>
                    Pack the home
                </Button>
                <Button onPress={() => setAsked(false)}>Keep it</Button>
            </Row>
        </>
    ) : (
        <Button onPress={() => setAsked(true)}>Pack the home</Button>
    );
}
