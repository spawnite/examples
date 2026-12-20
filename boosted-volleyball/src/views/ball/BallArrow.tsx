import { useFrame } from "@react-three/fiber";
import { readDrawnPose, useWorld, type DrawnPose } from "@spawnite/engine";
import { useEffect, useMemo, useRef } from "react";
import {
    Quaternion,
    Shape,
    ShapeGeometry,
    Vector3,
    type Group,
    type MeshBasicMaterial,
} from "three";
import { BallTrait, findBall } from "../../ball/ball";
import { readMatch } from "../../rules/match";
import { tuningDefaults } from "../../tuning/defaults";
import { arrowShare, isBallArrowShown, readBallCue } from "./ballCue";
import { isPageBallHidden } from "../effects/pointBall";
import { readPageHome } from "../camera/lobbyCamera";
import { useIsPrivateLeaverOnMenu } from "../../lobby/useLobbyMenu";
import { isPrivateStage } from "../camera/privateStageCamera";
import { readLens, toViewSpace } from "../camera/screenProjection";

//  The ball's arrow on the screen: a small chevron at the frame's edge
//  that points the way to a ball out of the frame, in either camera, as
//  `readBallCue` places it. It is drawn in the scene just in front of the
//  eye, over everything, at a fixed share of the frame's height.

/** Metres in front of the eye the arrow is drawn. */
const arrowDepth = 1;
/** How much of the arrow shows at its most. */
const arrowOpacity = 0.9;

/** A chevron 1 long, pointing along +x, its tip at the origin. */
function makeChevron(width: number) {
    const shape = new Shape();
    shape.moveTo(0, 0);
    shape.lineTo(-0.7, 0.55);
    shape.lineTo(-0.7 - width, 0.55);
    shape.lineTo(-width * 1.2, 0);
    shape.lineTo(-0.7 - width, -0.55);
    shape.lineTo(-0.7, -0.55);
    shape.closePath();
    return new ShapeGeometry(shape);
}

const ballPose: DrawnPose = {
    position: new Vector3(),
    rotation: new Quaternion(),
};
const view = new Vector3();
const place = new Vector3();

/** The ball's arrow, on the page alone. */
export function BallArrow() {
    const world = useWorld();
    //  A player who left a private match the lobby still plays sees Home,
    //  where the ball's arrow never draws.
    const isLeaverHome = useIsPrivateLeaverOnMenu();
    const isLeaverHomeRef = useRef(isLeaverHome);
    useEffect(() => {
        isLeaverHomeRef.current = isLeaverHome;
    }, [isLeaverHome]);
    const groupRef = useRef<Group>(null);
    const lightRef = useRef<MeshBasicMaterial>(null);
    const shadeRef = useRef<MeshBasicMaterial>(null);
    const [light, shade] = useMemo(
        () => [makeChevron(0.35), makeChevron(0.6)],
        [],
    );

    useFrame(({ camera, size }) => {
        const group = groupRef.current;
        if (!group) return;
        group.visible = false;
        const ball = findBall(world);
        if (!ball || !readDrawnPose(world, ball, ballPose)) return;
        if (
            !isBallArrowShown({
                matchPhase: readMatch(world)?.phase ?? null,
                isBallHidden: isPageBallHidden(world, ball),
                isPrivateSetup: isPrivateStage(world),
                isHome: readPageHome(world, isLeaverHomeRef.current).isHome,
            })
        )
            return;
        const lens = readLens(camera, size.height);
        if (!lens) return;
        camera.updateMatrixWorld();
        toViewSpace(ballPose.position, camera, view);
        const radius = ball.get(BallTrait)?.radius || tuningDefaults.ballRadius;
        const cue = readBallCue(view, radius, lens);
        if (!cue) return;
        const half = lens.tanHalfHeight * arrowDepth;
        place
            .set(cue.x * half * lens.aspect, cue.y * half, -arrowDepth)
            .applyMatrix4(camera.matrixWorld);
        group.position.copy(place);
        group.quaternion.copy(camera.quaternion);
        group.rotateZ(cue.angle);
        group.scale.setScalar(arrowShare * 2 * half);
        if (lightRef.current)
            lightRef.current.opacity = arrowOpacity * cue.opacity;
        if (shadeRef.current)
            shadeRef.current.opacity = 0.5 * arrowOpacity * cue.opacity;
        group.visible = true;
    });

    return (
        <group ref={groupRef} visible={false} renderOrder={1000}>
            <mesh geometry={shade} renderOrder={1000} frustumCulled={false}>
                <meshBasicMaterial
                    ref={shadeRef}
                    color="#0b0d14"
                    transparent
                    depthTest={false}
                    depthWrite={false}
                    toneMapped={false}
                />
            </mesh>
            <mesh
                geometry={light}
                renderOrder={1001}
                position={[-0.08, 0, 0]}
                frustumCulled={false}
            >
                <meshBasicMaterial
                    ref={lightRef}
                    color="#fff6e6"
                    transparent
                    depthTest={false}
                    depthWrite={false}
                    toneMapped={false}
                />
            </mesh>
        </group>
    );
}
