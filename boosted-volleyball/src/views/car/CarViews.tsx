import {
    HideSetting,
    SettingKind,
    SettingRow,
    setInput,
    usePlayer,
    useSettings,
    useTrait,
    useWorld,
} from "@spawnite/engine";
import {
    CommandStatus,
    sendCommand,
    showCommandRefusal,
} from "@spawnite/engine/core";
import { useEffect, useState } from "react";
import { MathUtils } from "three";
import { FlipMode } from "../../car/flipAssist";
import { driving } from "../../car/inputs";
import { CarCamera } from "../camera/CarCamera";
import { HomeStage } from "../lobby/HomeStage";
import { BallArrow } from "../ball/BallArrow";
import {
    cameraRanges,
    carLens,
    defaultCameraNumbers,
    useCameraSettings,
} from "../../settings/cameraSettings";
import {
    defaultControlNumbers,
    useControlSettings,
} from "../../settings/controlSettings";
import {
    followKeptSettings,
    readKeepOutcome,
} from "../../settings/keptSettings";
import {
    playerSettings,
    PlayerSettingsTrait,
    writeSettingsPayload,
    type KeptSettings,
} from "../../settings/playerSettings";

/** What the car draws beside each car's own view: its camera, the home
 *  stage's light, the aerial
 *  safety's and the flip mode's holds, the camera's and the controls'
 *  rows in the player's settings, which the player's record keeps, and
 *  the ball's arrow at the frame's edge. The
 *  boost and lift bars are the match screen's meter plate,
 *  `src/hud/match/MeterPlate.tsx`.
 *  The car's area owns this file. */
export function CarViews() {
    return (
        <>
            <CarCamera />
            <HomeStage />
            <AerialSafety />
            <FlipModeSetting />
            <CameraSettingRows />
            <KeepSettings />
            <BallArrow />
        </>
    );
}

/** The player's settings as the two stores hold them. */
function readStores(): KeptSettings {
    const camera = useCameraSettings.getState();
    const controls = useControlSettings.getState();
    return {
        distance: camera.distance,
        height: camera.height,
        angleDegrees: camera.angleDegrees,
        stiffness: camera.stiffness,
        ballCamTransition: camera.ballCamTransition,
        isBallCam: camera.isBallCam,
        isCameraShake: camera.isCameraShake,
        isAerialSafety: controls.isAerialSafety,
        flipMode: controls.flipMode,
        practiceHintMode: controls.practiceHintMode,
        isPracticeLandingGuide: controls.isPracticeLandingGuide,
    };
}

/** Puts `settings` into the two stores. */
function applyToStores({
    isAerialSafety,
    flipMode,
    practiceHintMode,
    isPracticeLandingGuide,
    ...camera
}: KeptSettings) {
    useCameraSettings.getState().set(camera);
    useControlSettings.getState().set({
        isAerialSafety,
        flipMode,
        practiceHintMode,
        isPracticeLandingGuide,
    });
}

/** The notice a refusal of a send of the settings shows, which sending
 *  again cannot cure. */
const settingsNotKept = "Settings not saved. Change one to try again.";

/** The page's one follower of the player's kept settings, made as the
 *  page loads and subscribed to the two stores for the page's life, as
 *  the stores themselves are, so it hears every change from the start and
 *  a change still to send outlives a move between rooms. */
const follower = followKeptSettings({
    initial: readStores(),
    apply: applyToStores,
});
useCameraSettings.subscribe(() => follower.changed(readStores()));
useControlSettings.subscribe(() => follower.changed(readStores()));

/** Keeps the player's camera and control settings in the player's record:
 *  the first copy the page hears goes into the stores, and each change
 *  goes to the room, which saves it. */
function KeepSettings() {
    const world = useWorld();
    const player = usePlayer();
    const kept = useTrait(player, PlayerSettingsTrait);
    const [room, setRoom] = useState<ReturnType<typeof follower.join>>();
    useEffect(() => {
        const joined = follower.join(async (settings) => {
            const result = await sendCommand(
                world,
                playerSettings.commands.keepSettings,
                writeSettingsPayload(settings),
            );
            const { outcome, isTold } = readKeepOutcome(result);
            return {
                outcome,
                //  Tells the player the settings were not kept.
                tell: () => {
                    if (isTold && result.status === CommandStatus.Refused)
                        showCommandRefusal(world, result, {
                            [result.reason]: settingsNotKept,
                        });
                },
            };
        });
        setRoom(joined);
        //  A change still waiting goes as the page goes away.
        const flush = () => follower.flush();
        window.addEventListener("pagehide", flush);
        return () => {
            window.removeEventListener("pagehide", flush);
            joined.leave();
        };
    }, [world]);
    useEffect(() => {
        if (!room) return;
        if (kept) room.heard({ ...kept }, player);
        else room.lost();
    }, [room, kept, player]);
    return null;
}

/** Holds the aerial safety's input while the player's switch is on, and
 *  its row on the Settings panel's Game tab. The room's step holds back
 *  the keys' pitch alone, so a stick's pitch is never held back. */
function AerialSafety() {
    const settings = useControlSettings();
    const isOn = settings.isAerialSafety;
    useEffect(() => {
        setInput(driving.inputs.aerialSafety, isOn);
        return () => setInput(driving.inputs.aerialSafety, false);
    }, [isOn]);
    return (
        <SettingRow
            kind={SettingKind.Toggle}
            section="Driving"
            label="Keyboard aerial safety"
            description="After a jump with W held, W does not tip the nose down until you let it go, press S or air roll."
            value={isOn}
            defaultValue={defaultControlNumbers.isAerialSafety}
            onChange={(isAerialSafety) => settings.set({ isAerialSafety })}
        />
    );
}

/** The flip's modes as the Settings row names them, in its order. */
const flipModeNames: readonly (readonly [FlipMode, string])[] = [
    [FlipMode.Assisted, "Assisted"],
    [FlipMode.Manual, "Manual"],
    [FlipMode.Classic, "Classic"],
];

/** The name of `mode` on the Settings row. */
function nameFlipMode(mode: FlipMode) {
    return flipModeNames.find(([each]) => each === mode)?.[1] ?? "Assisted";
}

/** Holds the flip mode's inputs as the player's setting chooses, and its
 *  row on the Settings panel's Game tab. Neither input held is Classic. */
function FlipModeSetting() {
    const settings = useControlSettings();
    const mode = settings.flipMode;
    useEffect(() => {
        setInput(driving.inputs.flipAssist, mode === FlipMode.Assisted);
        setInput(driving.inputs.flipManual, mode === FlipMode.Manual);
        return () => {
            setInput(driving.inputs.flipAssist, false);
            setInput(driving.inputs.flipManual, false);
        };
    }, [mode]);
    return (
        <SettingRow
            kind={SettingKind.Choice}
            section="Driving"
            label="Flip"
            description="Assisted turns a flip near the ball toward where the ball will be, at the same strength. Manual tilts it down along the car's own pitch. Classic keeps every flip level."
            options={flipModeNames.map(([, name]) => name)}
            value={nameFlipMode(mode)}
            defaultValue={nameFlipMode(defaultControlNumbers.flipMode)}
            onChange={(name) =>
                settings.set({
                    flipMode:
                        flipModeNames.find(([, each]) => each === name)?.[0] ??
                        defaultControlNumbers.flipMode,
                })
            }
        />
    );
}

/** The camera's numbers as rows on the Settings panel's Game tab. */
function CameraSettingRows() {
    const settings = useCameraSettings();
    //  One shared setting, with the car lens's limits and reset here.
    const fieldOfView = useSettings((state) => state.fieldOfView);
    const section = "Camera";
    return (
        <>
            <HideSetting setting="fieldOfView" />
            <HideSetting setting="cameraShake" />
            <SettingRow
                kind={SettingKind.Toggle}
                section={section}
                label="Ball camera"
                description="Keeps the ball in view, from the line through the car. C toggles it in play."
                value={settings.isBallCam}
                defaultValue={defaultCameraNumbers.isBallCam}
                onChange={(isBallCam) => settings.set({ isBallCam })}
            />
            <SettingRow
                kind={SettingKind.Slider}
                section={section}
                label="Field of view"
                defaultValue={carLens.degrees}
                description="Degrees the camera sees across a 16:9 screen. A wider screen sees more at the sides."
                min={carLens.min}
                max={carLens.max}
                step={1}
                value={MathUtils.clamp(
                    fieldOfView ?? carLens.degrees,
                    carLens.min,
                    carLens.max,
                )}
                onChange={(degrees) =>
                    useSettings.getState().changeSetting("fieldOfView", degrees)
                }
            />
            <SettingRow
                kind={SettingKind.Slider}
                section={section}
                label="Distance"
                description="Metres the camera stands behind the car."
                min={cameraRanges.distance[0]}
                max={cameraRanges.distance[1]}
                step={0.1}
                value={settings.distance}
                defaultValue={defaultCameraNumbers.distance}
                onChange={(distance) => settings.set({ distance })}
            />
            <SettingRow
                kind={SettingKind.Slider}
                section={section}
                label="Height"
                description="Metres the camera stands above the car."
                min={cameraRanges.height[0]}
                max={cameraRanges.height[1]}
                step={0.05}
                value={settings.height}
                defaultValue={defaultCameraNumbers.height}
                onChange={(height) => settings.set({ height })}
            />
            <SettingRow
                kind={SettingKind.Slider}
                section={section}
                label="Angle"
                description="Degrees the chase camera looks down, negative down."
                min={cameraRanges.angleDegrees[0]}
                max={cameraRanges.angleDegrees[1]}
                step={1}
                value={settings.angleDegrees}
                defaultValue={defaultCameraNumbers.angleDegrees}
                onChange={(angleDegrees) => settings.set({ angleDegrees })}
            />
            <SettingRow
                kind={SettingKind.Slider}
                section={section}
                label="Stiffness"
                description="How tightly the camera swings round behind the car."
                min={cameraRanges.stiffness[0]}
                max={cameraRanges.stiffness[1]}
                step={0.05}
                value={settings.stiffness}
                defaultValue={defaultCameraNumbers.stiffness}
                onChange={(stiffness) => settings.set({ stiffness })}
            />
            <SettingRow
                kind={SettingKind.Slider}
                section={section}
                label="Ball camera transition"
                description="How fast the camera moves between the car and the ball."
                min={cameraRanges.ballCamTransition[0]}
                max={cameraRanges.ballCamTransition[1]}
                step={0.1}
                value={settings.ballCamTransition}
                defaultValue={defaultCameraNumbers.ballCamTransition}
                onChange={(ballCamTransition) =>
                    settings.set({ ballCamTransition })
                }
            />
            <SettingRow
                kind={SettingKind.Toggle}
                section={section}
                label="Camera shake"
                description="Your own strong hit kicks the camera up a moment."
                value={settings.isCameraShake}
                defaultValue={defaultCameraNumbers.isCameraShake}
                onChange={(isCameraShake) => settings.set({ isCameraShake })}
            />
        </>
    );
}
