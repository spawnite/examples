import { useFrame } from "@react-three/fiber";
import { readDrawnPose, useWorld, type DrawnPose } from "@spawnite/engine";
import { useRef } from "react";
import { Quaternion, Vector3 } from "three";
import { findBall } from "../../ball/ball";
import { readTuning } from "../../tuning/tuning";
import { isPageBallHidden } from "../../views/effects/pointBall";
import { readScreenPoint } from "../../views/camera/screenProjection";
import { isBallInGo, readGoClearance, type GoClearance } from "../scoreboard";
import { readBallBounds } from "./CourtMarks";

//  The first serve's GO! on the server's own page stands only while the
//  drawn ball is clear of its letters. The count holds the car on its
//  spot, so GO! starts clear unless the free look is pitched down over
//  the ball. It waits hidden, a frame callback after the camera moves
//  shows it while the ball is clear, and once the ball rises into it, as
//  the car drives at the ball after GO! or the camera looks down, it ends
//  for that serve. No time or distance stands in for the view.

const ballPose: DrawnPose = {
    position: new Vector3(),
    rotation: new Quaternion(),
};

/** Shows GO! on the server's page while the held ball is clear of it,
 *  mounted while that GO! stands. */
export function GoClearance() {
    const world = useWorld();
    //  The GO! element this callback last read, and where it stands.
    const memory = useRef<{ element: Element | null; state: GoClearance }>({
        element: null,
        state: "waiting",
    }).current;

    useFrame(({ camera, size, gl }) => {
        //  The engine's Text takes no ref, so GO! is found by its class,
        //  for the 0.4 s at most this callback is mounted.
        const element = document.querySelector<HTMLElement>(
            ".ss-count-beat.is-server-page",
        );
        if (!element) return;
        if (element !== memory.element) {
            memory.element = element;
            memory.state = "waiting";
        }
        if (memory.state === "ended") return;
        const ball = findBall(world);
        let isIn = false;
        if (
            ball &&
            readDrawnPose(world, ball, ballPose) &&
            !isPageBallHidden(world, ball)
        ) {
            camera.updateMatrixWorld();
            const centre = readScreenPoint(ballPose.position, camera, size);
            const bounds = readBallBounds(
                ballPose.position,
                readTuning(world).ballRadius,
                camera,
                size,
            );
            //  A ball behind the eye, or beside it where its outline reads
            //  as the whole screen, stands nowhere under GO!.
            if (!centre.isBehind && bounds.up < size.height) {
                const canvas = gl.domElement.getBoundingClientRect();
                const box = element.getBoundingClientRect();
                isIn = isBallInGo(
                    {
                        left: box.left - canvas.left,
                        top: box.top - canvas.top,
                        right: box.right - canvas.left,
                        bottom: box.bottom - canvas.top,
                    },
                    {
                        left: centre.x - bounds.left,
                        top: centre.y - bounds.up,
                        right: centre.x + bounds.right,
                        bottom: centre.y + bounds.down,
                    },
                );
            }
        }
        memory.state = readGoClearance(memory.state, isIn);
        const visibility = memory.state === "shown" ? "visible" : "hidden";
        if (element.style.visibility !== visibility)
            element.style.visibility = visibility;
    });
    return null;
}
