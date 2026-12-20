import { isPrivateStage } from "../camera/privateStageCamera";
import { useWorldRead, useActiveQualityLevel } from "@spawnite/engine";
import { isLowQuality } from "../effects/effectLook";
import { measureEndStands } from "./standLayout";
import { readIsBallCam } from "../../settings/cameraSettings";
import { useRigPlaced } from "../camera/rigPlaced";
import { useEffect, useMemo } from "react";
import type { ArenaNumbers } from "../../arena/dimensions";
import {
    buildNetPlane,
    buildNetTrim,
    createNetMaterial,
    createNetTrimMaterial,
    readNetOpacity,
} from "./courtNetLook";

/** The net: its see-through mesh with its shade on the sand, and its
 *  trim, two draws. */
export function CourtNet({ numbers }: { numbers: ArenaNumbers }) {
    // The lineup looks along the tape. Keep the centre stripe as the
    // divider and leave the net mounted for the first frame of play.
    const isLineup = useWorldRead(isPrivateStage);
    const { plane, trim } = useMemo(
        () => ({ plane: buildNetPlane(numbers), trim: buildNetTrim(numbers) }),
        [numbers],
    );
    const mesh = useMemo(
        () => createNetMaterial(numbers.netHeight, measureEndStands(numbers)),
        [numbers],
    );
    const low = isLowQuality(useActiveQualityLevel());
    const trimMaterial = useMemo(() => createNetTrimMaterial(low), [low]);
    useRigPlaced((camera, _subjects, chase) => {
        const opacity = readNetOpacity(
            camera.position.x,
            !!chase?.ball && readIsBallCam(),
        );
        mesh.opacity = opacity;
        trimMaterial.opacity = opacity;
    });
    useEffect(
        () => () => {
            plane?.dispose();
            trim?.dispose();
        },
        [plane, trim],
    );
    useEffect(() => () => mesh.dispose(), [mesh]);
    useEffect(() => () => trimMaterial.dispose(), [trimMaterial]);
    return (
        <group visible={!isLineup} name="court-net">
            {trim && (
                <mesh geometry={trim} material={trimMaterial} receiveShadow />
            )}
            {plane && (
                //  After the sky dome (0.5), which would paint over it where
                //  only sky stands behind, and before the glass (1).
                <mesh
                    name="court-net-mesh"
                    geometry={plane}
                    material={mesh}
                    renderOrder={0.75}
                />
            )}
        </group>
    );
}
