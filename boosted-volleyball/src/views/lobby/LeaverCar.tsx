import { useFrame } from "@react-three/fiber";
import {
    isMotionReduced,
    usePlayer,
    useQualitySettings,
    useQueryFirst,
    useSettings,
    useTrait,
} from "@spawnite/engine";
import { useEffect, useMemo, useRef, useState } from "react";
import { MathUtils, type Group, type Mesh } from "three";
import {
    CarLookTrait,
    defaultCarNumber,
    defaultPaint,
    paintColors,
    readLook,
    type CarBodyKey,
} from "../../car/carLook";
import { readRest } from "../../car/sprung";
import { tuningDefaults } from "../../tuning/defaults";
import { TuningTrait } from "../../tuning/tuning";
import {
    CarBody,
    readBaseBody,
    readCarSeat,
    readKeyBody,
} from "../car/carBodies";
import { useCarBodyDev } from "../car/carBodyDev";
import { areCoilsMerged } from "../car/carMerge";
import { CarModel, type CarModelParts } from "../car/CarModel";
import { buildCarGround, readHubs, readWheelPlaces } from "../car/carShadow";
import {
    findCarSkin,
    readCarPlumeColor,
    readHeatGain,
} from "../carEffects/carSkins";
import { courtColors } from "../court/courtMaterials";
import { StageSand } from "./homeSand";
import { placeParkedWheels } from "../car/carParts";
import { addStageSway, readParkingHeight, homeStage } from "./lobbyStage";
import { ParkedHeadlamp } from "../car/ParkedHeadlamp";
import { ShownBodyFile, useShownBody } from "../car/shownBody";
import { sidePaint, stripeColor } from "../car/sidePaint";

const own = homeStage.lineups[0][0];

/** The room has given the seat to a bot. Draw the player's own model
 *  here without a car entity, controls, sound or a place in the match. */
export function LeaverCar({ bodyKey }: { bodyKey: CarBodyKey }) {
    const player = usePlayer();
    const saved = useTrait(player, CarLookTrait);
    const look = saved && readLook(saved);
    const worn = readKeyBody(useCarBodyDev() ?? bodyKey);
    const body = useShownBody(worn);
    const seat = readCarSeat(body);
    const paint = paintColors[look?.paint ?? defaultPaint];
    const coilsMerged = useQualitySettings(areCoilsMerged);
    const tuning =
        useTrait(useQueryFirst(TuningTrait), TuningTrait) ?? tuningDefaults;
    const rest = readRest(tuning);
    const shellRef = useRef<Group>(null);
    const shadowRef = useRef<Mesh>(null);
    const [parts, setParts] = useState<CarModelParts | null>(null);
    const ground = useMemo(
        () => parts && buildCarGround(readWheelPlaces(seat, readHubs(parts))),
        [seat, parts],
    );
    useEffect(() => () => ground?.dispose(), [ground]);
    useFrame(({ clock, camera }) => {
        if (!shellRef.current || !player) return;
        const turn = shellRef.current.quaternion.copy(rest.attitude);
        const reduced = isMotionReduced(useSettings.getState());
        if (parts?.heatGain)
            parts.heatGain.value = readHeatGain(clock.elapsedTime, 0, reduced);
        if (!reduced) addStageSway(turn, player.id(), clock.elapsedTime);
        if (parts)
            shellRef.current.position.y = placeParkedWheels(parts, {
                seat,
                attitude: turn,
                floor: readParkingHeight(camera.position.x),
            });
    });
    return (
        <group
            position={[own.x, 0, own.z]}
            rotation-y={MathUtils.degToRad(own.yawDegrees)}
        >
            <ShownBodyFile worn={worn} />
            {ground && <StageSand geometry={ground} shadowRef={shadowRef} />}
            <group ref={shellRef} position-y={rest.height}>
                <group position={seat}>
                    <CarModel
                        ref={setParts}
                        body={body}
                        coilsMerged={coilsMerged}
                        bodyColor={sidePaint.orange}
                        paintColor={paint}
                        decalColor={stripeColor}
                        glowColor={readCarPlumeColor(
                            findCarSkin(body),
                            courtColors.orange,
                        )}
                        markColor={paint}
                        number={look?.number ?? defaultCarNumber}
                    />
                    {readBaseBody(body) === CarBody.RallyBuggy && (
                        <ParkedHeadlamp />
                    )}
                </group>
            </group>
        </group>
    );
}
