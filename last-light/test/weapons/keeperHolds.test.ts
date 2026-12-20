// @vitest-environment node
import { describe, expect, it } from "vitest";
import { Euler, MathUtils, Quaternion, Vector3 } from "three";
import {
    Grasp,
    heldPoses,
    HoldPlacement,
    Stance,
    type KickKey,
    HumanoidPart,
} from "@spawnite/engine";
import { findItemHold } from "@spawnite/engine/core";
import { WeaponId, weaponData } from "../../src/weapons/arms";
import { bolt } from "../../src/weapons/gunParts";
import {
    easeActionShare,
    readEngineHoldShare,
} from "../../src/weapons/gunActions";
import gunHolds from "../../src/weapons/gunHolds.json";
import {
    keeperRevolverPose,
    keeperRiflePose,
    readGunSockets,
    readGunSway,
} from "../../src/weapons/keeperHolds";
import { GunFamily } from "../../src/weapons/gunFamily";

describe("the keeper's guns on the engine's holds", () => {
    it("hold the revolver and the rifle in their held poses, placed from the pose with the arm on the aim, and raised after a hip shot, the revolver half a second as the Anvil and the rifle through its bolt's second", () => {
        const revolver = findItemHold(WeaponId.Revolver);
        const rifle = findItemHold(WeaponId.Rifle);
        expect(revolver?.heldPose).toBe(keeperRevolverPose);
        expect(rifle?.heldPose).toBe(keeperRiflePose);
        for (const [hold, raised] of [
            [revolver, 0.5],
            [rifle, 1],
        ] as const) {
            expect(hold?.placement).toBe(HoldPlacement.Pose);
            expect(hold?.aim).toBeUndefined();
            expect(hold?.raisedAfterShotSeconds).toBe(raised);
        }
        expect(rifle?.handSockets?.support).toBeDefined();
        expect(revolver?.handSockets?.support).toBeDefined();
    });

    it("hold each gun by the engine's grasps at the points the gun's file gives the hands, the rifle's grip and fore-end turned", () => {
        const rifle = findItemHold(WeaponId.Rifle)?.handSockets;
        const revolver = findItemHold(WeaponId.Revolver)?.handSockets;
        const cases = [
            [revolver?.main, gunHolds.guns.revolver.right],
            [rifle?.main, gunHolds.guns["blackwood-rifle"].right],
            [rifle?.support, gunHolds.guns["blackwood-rifle"].left],
        ] as const;
        for (const [socket, hold] of cases)
            expect(socket?.position).toEqual(hold.at);
        expect(revolver?.main.rotation).toBeUndefined();
        //  The rifle's trigger grasp turned onto the stock's wrist by the
        //  hand's turn in the gun's file.
        expect(rifle?.main.rotation).toEqual(
            gunHolds.guns["blackwood-rifle"].right.turn,
        );
        //  The fore-end's palm turned to the facing his left arm reaches
        //  within its limits in every held state (test/keeperHands.test.ts).
        expect(rifle?.support?.rotation?.every(Number.isFinite)).toBe(true);
    });

    it("give the engine's recoil the gun's kick and his body's, and the game's holds no kick of their own", () => {
        for (const id of [WeaponId.Revolver, WeaponId.Rifle]) {
            const recoil = findItemHold(id)?.recoil;
            expect(recoil?.item?.curve?.length).toBeGreaterThan(0);
            expect(recoil?.body?.[HumanoidPart.Spine]).toBeGreaterThan(0);
            expect(recoil?.body?.[HumanoidPart.RightArm]).toBeGreaterThan(0);
        }
        //  The game's own kicks are gone: its holds name no recoil and no
        //  stance.
        for (const hold of Object.values(gunHolds.guns)) {
            expect(hold).not.toHaveProperty("recoil");
            expect(hold).not.toHaveProperty("stance");
        }
    });

    it("tip the two-handed revolver up 25 to 35 degrees by 0.1 s, inside what a wrist does, under 5 by 0.45 s, a degree under the line and home by 0.8 s", () => {
        const kick = findItemHold(WeaponId.Revolver)?.recoil?.item;
        const curve = kick?.curve ?? [];
        const degrees = (key: KickKey) =>
            MathUtils.radToDeg(key.rotationRadians?.x ?? NaN);
        const at = (seconds: number) =>
            curve.find((key) => Math.abs(key.seconds - seconds) < 1e-6);
        const crest = curve.reduce((top, key) =>
            degrees(key) > degrees(top) ? key : top,
        );
        expect(degrees(crest)).toBeGreaterThan(25);
        expect(degrees(crest)).toBeLessThan(35);
        expect(crest.seconds).toBeLessThanOrEqual(0.1);
        for (const key of curve.filter(({ seconds }) => seconds >= 0.45))
            expect(Math.abs(degrees(key))).toBeLessThan(5);
        expect(Math.min(...curve.map(degrees))).toBeLessThan(-0.5);
        expect(curve.at(-1)?.seconds).toBe(0.8);
        expect(degrees(at(0.8) ?? curve[0])).toBe(0);
        //  Its grip travels a few centimetres at most: a kick's move along
        //  the arm never reaches the drawn bones.
        for (const key of curve)
            expect(
                Math.hypot(key.shift?.y ?? 0, key.shift?.z ?? 0),
            ).toBeLessThan(0.05);
        //  Its numbers bound how long it plays, so they outlast its keys:
        //  their rise, then their fall from the turn's peak to 0.005.
        const peak = Math.hypot(kick?.rotationRadians?.x ?? 0);
        const numbers =
            (kick?.riseSeconds ?? 0) +
            (kick?.fallSeconds ?? 0) * Math.log(peak / 0.005);
        expect(numbers).toBeGreaterThan(0.8);
    });

    it("settle every revolver tier's kick by its own cycle, a faster tier's flip no quicker than the starter's", () => {
        const revolvers = Object.values(WeaponId).filter(
            (id) => weaponData[id].family === GunFamily.Revolver,
        );
        expect(revolvers.length).toBe(4);
        const starter = findItemHold(WeaponId.Revolver)?.recoil?.item?.curve;
        //  The steepest turn between two keys, in radians a second.
        const readRate = (curve: readonly KickKey[] = []) =>
            Math.max(
                ...curve
                    .slice(1)
                    .map(
                        (key, index) =>
                            ((key.rotationRadians?.x ?? 0) -
                                (curve[index]?.rotationRadians?.x ?? 0)) /
                            (key.seconds - (curve[index]?.seconds ?? 0)),
                    ),
            );
        for (const id of revolvers) {
            const { cycleSeconds } = weaponData[id];
            const kick = findItemHold(id)?.recoil?.item;
            const curve = kick?.curve ?? [];
            //  Linear between keys, as the engine's item channel draws them,
            //  and at rest past the last.
            const next = curve.findIndex((key) => key.seconds >= cycleSeconds);
            const to = curve[next];
            const from = curve[next - 1];
            const along =
                from && to
                    ? (cycleSeconds - from.seconds) /
                      (to.seconds - from.seconds)
                    : 1;
            const turn =
                next < 0
                    ? 0
                    : MathUtils.lerp(
                          from?.rotationRadians?.x ?? 0,
                          to?.rotationRadians?.x ?? 0,
                          along,
                      );
            expect(Math.abs(MathUtils.radToDeg(turn)), id).toBeLessThan(3);
            expect(readRate(curve), id).toBeLessThanOrEqual(
                readRate(starter) * 1.001,
            );
            //  Its numbers still outlast its keys.
            const peak = kick?.rotationRadians?.x ?? 0;
            const numbers =
                (kick?.riseSeconds ?? 0) +
                (kick?.fallSeconds ?? 0) * Math.log(peak / 0.005);
            expect(numbers, id).toBeGreaterThan(curve.at(-1)?.seconds ?? 0);
        }
    });
});

describe("the engine's share of the drawn gun", () => {
    it("is whole once drawn, lowered or raised, and none through an action or out of the holster", () => {
        const drawn = { draw: 1 };
        expect(readEngineHoldShare({ ...drawn, actionShare: 0 })).toBe(1);
        expect(readEngineHoldShare({ ...drawn, actionShare: 1 })).toBe(0);
        expect(
            readEngineHoldShare({ ...drawn, draw: 0.5, actionShare: 0 }),
        ).toBe(0);
    });

    it("hands each gun to an action and back over a fifth of a second, never in a step", () => {
        const reload = "revolver-reload";
        let share = 0;
        let last = readEngineHoldShare({ draw: 1, actionShare: share });
        const shares: number[] = [];
        for (let frame = 0; frame < 60; frame++) {
            share = easeActionShare(share, {
                action: frame < 30 ? reload : null,
                seconds: frame / 60,
                deltaSeconds: 1 / 60,
            });
            const engine = readEngineHoldShare({ draw: 1, actionShare: share });
            expect(Math.abs(engine - last)).toBeLessThan(0.2);
            last = engine;
            shares.push(share);
        }
        expect(shares[11]).toBe(1);
        expect(shares[42]).toBe(0);
    });

    it("keeps the rifle on the engine's hold through its shot, until the bolt's stroke nears", () => {
        const rechamber = "blackwood-rifle-rechamber";
        const step = { action: rechamber, deltaSeconds: 1 / 60 };
        expect(easeActionShare(0, { ...step, seconds: 0.05 })).toBe(0);
        expect(
            easeActionShare(0, { ...step, seconds: bolt.startSeconds }),
        ).toBeGreaterThan(0);
    });

    it("hands the gun back to the engine at once when a shot closes a reload, so its kick is whole", () => {
        const step = {
            action: "revolver-reload",
            seconds: 1,
            deltaSeconds: 1 / 60,
        };
        expect(easeActionShare(1, { ...step, sinceShotSeconds: 0 })).toBe(0);
        expect(easeActionShare(0, { ...step, sinceShotSeconds: 0.3 })).toBe(0);
        expect(easeActionShare(1, { ...step, sinceShotSeconds: 2 })).toBe(1);
    });

    it("stands an action where it is on the gun's first placed frame, such as a page that joins mid-reload", () => {
        expect(
            easeActionShare(0, {
                action: "revolver-reload",
                seconds: 1,
                deltaSeconds: 1 / 60,
                isFirstFrame: true,
            }),
        ).toBe(1);
    });
});

describe("the reloads' hands", () => {
    it("let the revolver's free left hand go over the whole reload, and the rifle's right hand between the bolt's marks", async () => {
        const { gunClips, boltOpenMark, boltClosedMark, GunAction } =
            await import("../../src/weapons/gunClips");
        const find = (gun: WeaponId, action: string) =>
            gunClips.find((clip) => clip.gun === gun && clip.action === action);
        expect(find(WeaponId.Revolver, GunAction.Reload)?.releases).toEqual([
            { hand: "left" },
        ]);
        for (const action of [
            GunAction.Reload,
            GunAction.TopUp,
            GunAction.Rechamber,
        ]) {
            const clip = find(WeaponId.Rifle, action);
            expect(clip?.releases).toEqual([
                { hand: "right", from: boltOpenMark, until: boltClosedMark },
            ]);
            const open = clip?.marks[boltOpenMark] ?? -1;
            const closed = clip?.marks[boltClosedMark] ?? -1;
            expect(open).toBeGreaterThanOrEqual(0);
            expect(closed).toBeGreaterThan(open);
            expect(closed).toBeLessThanOrEqual(clip?.lengthSeconds ?? 0);
        }
    });
});

describe("the keeper's guns raising", () => {
    it("raise on the step from the page's aim, the plugin's own input, for every gun on a held pose", async () => {
        const { arms } = await import("../../src/weapons/arms.plugin");
        for (const id of [WeaponId.Revolver, WeaponId.Rifle])
            expect(findItemHold(id)?.raiseInput).toBe(arms.inputs.aiming);
    });
});

describe("the keeper's raised holds", () => {
    it("raise the revolver in both hands on his own frame, carrying it in one, and the rifle on his own raised frame in both throughout", () => {
        expect(keeperRevolverPose.clips?.raised).toBe("keeper-revolver-raised");
        expect(keeperRevolverPose.supportStates).toEqual(["raised"]);
        expect(keeperRiflePose.supportStates).toEqual(keeperRiflePose.states);
        expect(keeperRiflePose.clips?.raised).toBe(
            "keeper-blackwood-rifle-raised",
        );
        expect(keeperRevolverPose.clips?.lowered).not.toBe(
            keeperRevolverPose.clips?.raised,
        );
    });

    it("stand each gun aimed on his idle's first key, standing or crouched, so the sights hold still, and let the idle breathe lowered", () => {
        for (const pose of [keeperRevolverPose, keeperRiflePose])
            expect(
                {
                    raised: pose.idleHold.raised,
                    lowered: pose.idleHold.lowered,
                },
                pose.name,
            ).toEqual({
                raised: { [Stance.Standing]: true, [Stance.Crouched]: true },
                lowered: { [Stance.Standing]: false, [Stance.Crouched]: false },
            });
    });

    it("keep the idle's and the gait's motion on his chest and head with the revolver carried, a little of it on the holding arm lowered, none of it aimed", () => {
        const whole = { override: 1, locomotionAdditive: 0 };
        const { partsByState } = keeperRevolverPose;
        //  Aimed, the chest and the head hold the sights still.
        expect(partsByState.raised[HumanoidPart.Spine]).toEqual(whole);
        expect(partsByState.raised[HumanoidPart.Head]).toEqual(whole);
        //  Carried, every state lets the same share through, so a change
        //  between them moves no weight.
        for (const state of ["lowered", "crouched", "sprinting"] as const) {
            expect(partsByState[state][HumanoidPart.Spine]).toEqual({
                override: 1,
                locomotionAdditive: 1,
            });
            expect(partsByState[state][HumanoidPart.Head]).toEqual({
                override: 1,
                locomotionAdditive: 1,
            });
        }
        //  Lowered, the gun arm takes a little of the gait's swing, and the
        //  gun rides it.
        expect(partsByState.lowered[HumanoidPart.RightArm]).toEqual({
            override: 1,
            locomotionAdditive: 0.2,
        });
        for (const state of ["raised", "crouched", "sprinting"] as const)
            expect(partsByState[state][HumanoidPart.RightArm]).toEqual(whole);
        for (const state of keeperRevolverPose.states)
            expect(partsByState[state][HumanoidPart.RightHand]).toEqual(whole);
        //  Aimed, the left arm is the raised frame's, so a walk keeps the
        //  standing arm behind the support hand; carried, it is the gait's.
        expect(partsByState.raised[HumanoidPart.LeftArm]).toEqual(whole);
        expect(partsByState.raised[HumanoidPart.LeftHand]).toEqual(whole);
        for (const state of ["lowered", "crouched", "sprinting"] as const)
            expect(partsByState[state][HumanoidPart.LeftArm]).toBeUndefined();
    });

    it("turn the aimed revolver's grasp 25 degrees about its grip, hold the rifle's fist square at the low ready, rolled at the sprint and raked aimed, its thumb along the stock in every state, and close his trigger hand on the trigger grasp", () => {
        //  His own raised rifle frame keys the hand on the socket's raked
        //  grasp, the low ready keys it square and the sprint rolled about
        //  the stock, so those states turn the socket's rake onto theirs. The
        //  thumb lies forward along the stock in every state, where the
        //  grip's curl closed it through the wood.
        const rake = readGunSockets(GunFamily.Rifle)?.main.rotation;
        expect(rake?.[0]).toBeLessThan(0);
        const fistOf = (state: "lowered" | "crouched" | "sprinting") =>
            new Quaternion()
                .setFromEuler(
                    new Euler(...(keeperRiflePose.graspRotation[state] ?? [])),
                )
                .multiply(new Quaternion().setFromEuler(new Euler(...rake!)));
        const sprintFist = gunHolds.guns["blackwood-rifle"].right.sprintTurn;
        for (const [state, fist] of [
            ["lowered", [0, 0, 0]],
            ["crouched", [0, 0, 0]],
            ["sprinting", sprintFist],
        ] as const)
            expect(
                fistOf(state).angleTo(
                    new Quaternion().setFromEuler(new Euler(...fist)),
                ),
            ).toBeLessThan(1e-6);
        expect(keeperRiflePose.graspRotation.raised).toBeUndefined();
        const thumb = keeperRiflePose.thumbPose;
        expect(Object.keys(thumb).sort()).toEqual([
            "crouched",
            "lowered",
            "raised",
            "sprinting",
        ]);
        for (const state of ["lowered", "crouched", "sprinting"] as const)
            expect(thumb[state]).toEqual(thumb.raised);
        //  The aimed revolver's right hand turned about the grip's raked
        //  length, its web onto the back strap; carried, the plain grasp.
        const raised = keeperRevolverPose.graspRotation.raised ?? [0, 0, 0];
        const turn = new Quaternion().setFromEuler(new Euler(...raised));
        const along = new Vector3(0, 0.91, -0.41).normalize();
        const axis = new Vector3(turn.x, turn.y, turn.z).normalize();
        expect((2 * Math.acos(turn.w)) / (Math.PI / 180)).toBeCloseTo(25, 0);
        expect(Math.abs(axis.dot(along))).toBeGreaterThan(0.999);
        for (const state of ["lowered", "crouched", "sprinting"] as const)
            expect(keeperRevolverPose.graspRotation[state]).toBeUndefined();
        for (const family of [GunFamily.Revolver, GunFamily.Rifle])
            expect(readGunSockets(family)?.main.grasp).toBe(Grasp.Trigger);
    });

    it("tip his head onto the sights by the engine's raised rifle and its two-handed pistol, read off Arc Raiders' Anvil", () => {
        expect(keeperRiflePose.raisedHeadTip).toEqual(
            heldPoses.rifle.raisedHeadTip,
        );
        expect(keeperRiflePose.raisedHeadTip).not.toBeNull();
        expect(keeperRevolverPose.raisedHeadTip).toEqual(
            heldPoses.pistol.raisedHeadTip,
        );
        expect(keeperRevolverPose.raisedHeadTip).not.toBeNull();
    });

    it("hold each gun by the engine's grasps: the trigger grip, the revolver's wrap round it and the rifle's fore-end", () => {
        const revolver = findItemHold(WeaponId.Revolver)?.handSockets;
        const rifle = findItemHold(WeaponId.Rifle)?.handSockets;
        expect(revolver?.main.grasp).toBe(Grasp.Trigger);
        expect(revolver?.support?.grasp).toBe(Grasp.PistolWrap);
        //  The left hand on the right: 1.5 cm left of the grip, 2 cm over it
        //  and 1.5 cm behind, its heel on the grip's left side, the palm
        //  turned in over the wrap's own turn.
        const support = revolver?.support?.position ?? [];
        const main = gunHolds.guns.revolver.right.at;
        expect(
            [0, 1, 2].map((axis) => (support[axis] ?? 0) - (main[axis] ?? 0)),
        ).toEqual([
            expect.closeTo(-0.015, 6),
            expect.closeTo(0.02, 6),
            expect.closeTo(0.015, 6),
        ]);
        expect(revolver?.support?.rotation).toEqual([0.1995, 0.1378, -0.1883]);
        expect(rifle?.main.grasp).toBe(Grasp.Trigger);
        expect(rifle?.support?.grasp).toBe(Grasp.ForeEnd);
    });
});

describe("the keeper's guns' sway", () => {
    const degrees = MathUtils.degToRad;

    it("sways each gun on the engine's held sway at the sizes it swayed at before", () => {
        expect(readGunSway(GunFamily.Revolver)).toEqual({
            breathRise: 0.004,
            breathPitchRadians: degrees(0.4),
            driftYawRadians: degrees(0.7),
            driftPitchRadians: degrees(0.4),
            driftSideways: 0.003,
            settlePitchRadians: degrees(1.1),
            settleDrop: 0.005,
        });
        expect(readGunSway(GunFamily.Rifle)).toEqual({
            breathRise: 0.004,
            breathPitchRadians: degrees(0.35),
            driftYawRadians: degrees(0.45),
            driftPitchRadians: degrees(0.25),
            driftSideways: 0.003,
            settlePitchRadians: degrees(0.9),
            settleDrop: 0.005,
        });
    });
});

describe("the keeper's shot origin", () => {
    it("leaves each gun's shot from the step's pivot and muzzle, never a drawn bone", () => {
        for (const id of [WeaponId.Revolver, WeaponId.Rifle]) {
            const hold = findItemHold(id);
            expect(hold?.aimPivot?.every(Number.isFinite)).toBe(true);
            expect(hold?.muzzle?.every(Number.isFinite)).toBe(true);
            //  The muzzle stands ahead of the pivot, along -z.
            expect(hold?.muzzle?.[2]).toBeLessThan(-0.3);
        }
    });
});
