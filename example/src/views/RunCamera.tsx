import { useEffect, useRef, useState } from "react";
import { characters } from "@spawnite/engine/characters";
import {
    Camera,
    CameraTrait,
    readCameraFraming,
    readInput,
    readLocalCharacter,
    useCanvasTap,
    useCoarsePointer,
    useInputHeld,
    useQueryFirst,
    useWorld,
    useWorldRead,
    type CameraFraming,
    type CameraProps,
    frameCamera,
    useEvent,
    useViewWriter,
} from "@spawnite/engine";
import { MatchResetEvent } from "@spawnite/engine/matches";
import { MathUtils } from "three";

const pitch = 12;
const distance = 5.5;

//  Look just over the visor so the robot doesn't hide the ball.
function MeadowCamera({ startLocked }: Pick<CameraProps, "startLocked">) {
    return (
        <Camera
            startLocked={startLocked}
            lockFacing="movement"
            crosshair={false}
            pitch={pitch}
            distance={distance}
            alwaysShouldered
            shoulderOffset={0}
            pivotRise={0.45}
        />
    );
}

interface RunCameraProps {
    /** The way the spawn points face the players, in radians about y. */
    facing: number;
}

//  The spawn points turn the camera down the course. This puts back the
//  zoom: a framing is whole, so it names the way they face too.
export function RunCamera({ facing }: RunCameraProps) {
    const writer = useViewWriter();
    const isTouch = useCoarsePointer();
    useEvent(MatchResetEvent, () => {
        frameCamera(writer, {
            azimuthRadians: facing,
            polarRadians: MathUtils.degToRad(90 - pitch),
            distance,
        });
    });
    //  Touch lock turns a second finger into another look, losing pinch.
    return <MeadowCamera startLocked={!isTouch} />;
}

//  Leave the buttons clickable on each visit, even when the browser
//  still counts a press on the way in as permission to capture.
export function LobbyCamera() {
    const isTouch = useCoarsePointer();
    const [framing, setFraming] = useState<CameraFraming | null>();
    const startLocked = !!framing;

    //  A new orbit faces the robot's way. Keep the view it had before
    //  the first step, or pressing A or D turns the camera too.
    const camera = useQueryFirst(CameraTrait);
    const writer = useViewWriter();
    //  Once for each orbit, or an edit would turn the player's view back.
    const framedRef = useRef<typeof camera>(undefined);
    useEffect(() => {
        if (!camera || !framing || framedRef.current === camera) return;
        framedRef.current = camera;
        frameCamera(writer, framing);
    }, [camera, framing, writer]);

    return (
        <>
            <MeadowCamera
                key={startLocked ? "play" : "menu"}
                startLocked={startLocked}
            />
            {!isTouch && framing === undefined && (
                <FirstPress onStart={setFraming} />
            )}
        </>
    );
}

interface FirstPressProps {
    onStart: (framing: CameraFraming | null) => void;
}

function FirstPress({ onStart }: FirstPressProps) {
    const world = useWorld();
    //  A frame can run more than one step. Only the first sees Jump.
    const isJumpHeld = useInputHeld(characters.inputs.jump);
    const first = useWorldRead((world) => {
        //  Shift already turned the lock on. Leave the player's choice alone.
        if (world.queryFirst(CameraTrait)?.get(CameraTrait)?.locked)
            return null;
        if (isJumpHeld) return readCameraFraming(world);
        const robot = readLocalCharacter(world);
        if (!robot) return undefined;
        const move = readInput(robot, characters.inputs.move);
        if (move.x || move.y) return readCameraFraming(world);
        return undefined;
    });
    useEffect(() => {
        if (first !== undefined) onStart(first);
    }, [first, onStart]);
    useCanvasTap({
        findTarget: () => null,
        onTap: () => onStart(readCameraFraming(world)),
    });
    return null;
}
