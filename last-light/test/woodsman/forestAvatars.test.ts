// @vitest-environment node
import { describe, expect, it } from "vitest";
import { listPoseClips, PoseState, StrafeClip } from "@spawnite/engine";
import "../../src/woodsman/forestAvatars";

describe("the keeper's locomotion", () => {
    it("plays his own gaits in four directions, his idle and crouch", () => {
        const poses = new Map(listPoseClips());
        //  His jog and run plant at 3.8 and 6.31 m/s, so the locked 3.75
        //  and 6.25 play them at 0.99, inside the engine's rate clamp; the
        //  library's jog plants at 5.4, 0.69 at 3.75.
        expect(poses.get(PoseState.Jog)).toBe("assets/forest/keeper-jog.vrma");
        expect(poses.get(PoseState.Run)).toBe("assets/forest/keeper-run.vrma");
        //  The aimed walk, its side steps and the jog's are his own, so a
        //  strafe or a backpedal never plays a forward clip.
        expect(poses.get(PoseState.Walk)).toBe(
            "assets/forest/keeper-walk.vrma",
        );
        const strafes: Record<StrafeClip, string> = {
            [StrafeClip.Left]: "keeper-strafe-left",
            [StrafeClip.Right]: "keeper-strafe-right",
            [StrafeClip.Backpedal]: "keeper-backpedal",
            [StrafeClip.WalkLeft]: "keeper-walk-strafe-left",
            [StrafeClip.WalkRight]: "keeper-walk-strafe-right",
            [StrafeClip.WalkBackpedal]: "keeper-walk-backpedal",
        };
        for (const [strafe, file] of Object.entries(strafes))
            expect(poses.get(strafe as StrafeClip)).toBe(
                `assets/forest/${file}.vrma`,
            );
        expect(poses.get(PoseState.Idle)).toBe(
            "assets/forest/keeper-idle.vrma",
        );
        expect(poses.get(PoseState.CrouchWalk)).toBe(
            "assets/forest/keeper-crouch-walk.vrma",
        );
    });
});
