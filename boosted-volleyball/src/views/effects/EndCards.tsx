import { useFrame } from "@react-three/fiber";
import {
    Anchor,
    isMotionReduced,
    Panel,
    readDrawnPose,
    Text,
    useQuery,
    useQueryFirst,
    useSettings,
    useTrait,
    useWorld,
    useWorldRead,
    type DrawnPose,
} from "@spawnite/engine";
import {
    findController,
    PlayerTrait,
    readTrait,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import { useCallback, useRef } from "react";
import { Quaternion, Vector3, type Group } from "three";
import { CarTrait } from "../../car/car";
import { readAccolades } from "../../hud/endBoard";
import { useHudClass } from "../../hud/hudClass";
import { teamClass } from "../../hud/teams";
import { useIsPrivateLeaverOnMenu } from "../../lobby/useLobbyMenu";
import { MatchPhase, MatchTrait } from "../../rules/match";
import { Side, SideTrait } from "../../rules/sides";
import {
    MatchStatsTrait,
    readBestPlayer,
    readStatsId,
    type MatchStats,
} from "../../rules/stats";
import { readLineUpPush } from "./endLineUp";

/** Project below the sand so the name clears the nearest tire as the
 *  camera moves in. The panel draws in the HUD, outside the depth test. */
const tabHeight = -0.22;

const words = { mvp: "MVP" };

const pose: DrawnPose = {
    position: new Vector3(),
    rotation: new Quaternion(),
};

/** The name of the player or bot driving `car`, or null with none. */
function readDriverName(world: World, car: Entity): string | null {
    const driver = findController(world, car);
    return driver ? (readTrait(driver, PlayerTrait)?.name ?? null) : null;
}

/** The scoreboard can open before the last jump. Keep both names off
 *  the screen until both cars have landed. */
export function EndCards() {
    const match = useQueryFirst(MatchTrait);
    const record = useTrait(match, MatchTrait);
    const isLeaverHome = useIsPrivateLeaverOnMenu();
    if (
        isLeaverHome ||
        !match ||
        record?.phase !== MatchPhase.Over ||
        !record.winner
    )
        return null;
    return <LineUpCards match={match} winner={record.winner} />;
}

interface LineUpCardsProps {
    match: Entity;
    winner: Side;
}

function LineUpCards({ match, winner }: LineUpCardsProps) {
    const stats = useTrait(match, MatchStatsTrait) ?? null;
    const cars = useQuery(SideTrait, CarTrait);
    const isClose = useWorldRead(
        (world) =>
            readLineUpPush(world, isMotionReduced(useSettings.getState())) ===
            1,
    );
    if (!isClose) return null;
    const bestId = stats ? readBestPlayer(stats, winner) : null;
    return cars.map((car) => (
        <WinnerMarks
            key={car.id()}
            car={car}
            winner={winner}
            stats={stats}
            bestId={bestId}
        />
    ));
}

/** One car's marks, where the car is a winner's and has a driver. */
function WinnerMarks({
    car,
    winner,
    stats,
    bestId,
}: {
    car: Entity;
    winner: Side;
    stats: MatchStats | null;
    bestId: string | null;
}) {
    const world = useWorld();
    const side = useTrait(car, SideTrait)?.side;
    const name = useWorldRead(
        useCallback((each: World) => readDriverName(each, car), [car]),
    );
    const rowId = useWorldRead(
        useCallback((each: World) => readStatsId(each, car), [car]),
    );
    const hudClass = useHudClass();
    const markRef = useRef<Group>(null);
    useFrame(() => {
        if (!readDrawnPose(world, car, pose)) return;
        const { x, z } = pose.position;
        markRef.current?.position.set(x, tabHeight, z);
    });
    if (side !== winner || name === null) return null;
    const accolades = stats ? readAccolades(stats, rowId) : [];
    const isBest = rowId !== null && rowId === bestId;
    return (
        <group ref={markRef}>
            <Panel anchor={Anchor.At} keepApart className={hudClass}>
                <Text as="div" className={`ss-tab-stack ${teamClass[winner]}`}>
                    <Text as="div" className="ss-tab-row">
                        {isBest ? (
                            <Text className="ss-mvp">{words.mvp}</Text>
                        ) : null}
                        <Text as="div" className="ss-tab">
                            <Text className="ss-tab-name">{name}</Text>
                        </Text>
                    </Text>
                    {accolades.length > 0 ? (
                        <Text as="div" className="ss-accolades">
                            {accolades.map((each) => (
                                <Text
                                    as="div"
                                    key={each.title}
                                    className="ss-accolade"
                                >
                                    <Text className="ss-accolade-title">
                                        {each.title}
                                    </Text>
                                    <Text className="ss-accolade-count">
                                        {`${each.count} ${each.noun}`}
                                    </Text>
                                </Text>
                            ))}
                        </Text>
                    ) : null}
                </Text>
            </Panel>
        </group>
    );
}
