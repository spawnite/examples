import {
    addOrSetTrait,
    boolean,
    defineCommand,
    definePlugin,
    defineSave,
    defineSystem,
    defineTrait,
    number,
    oneOf,
    Phase,
    Reach,
    readCommands,
    setTrait,
    type AuthoritativeStep,
} from "@spawnite/engine/core";
import { z } from "@spawnite/schema";
import { MathUtils } from "three";
import { FlipMode } from "../car/flipAssist";
import {
    cameraRanges,
    defaultCameraNumbers,
    type CameraNumbers,
} from "./cameraSettings";
import {
    defaultControlNumbers,
    PracticeHintMode,
    type ControlNumbers,
} from "./controlSettings";

//  The player's camera and control settings, kept in the player's own
//  record so they last across visits and devices, as Rocket League keeps
//  its camera settings with the player's profile. A room game's save is
//  the room's to write, so the page sends each change, and the room keeps
//  it on the player and in the save.

/** Every setting the player's record keeps. */
export type KeptSettings = CameraNumbers & ControlNumbers;

/** The settings a player with no record starts with. */
export const defaultKeptSettings: Readonly<KeptSettings> = Object.freeze({
    ...defaultCameraNumbers,
    ...defaultControlNumbers,
});

/** The player's kept settings, which only the player's own page reads. */
export const PlayerSettingsTrait = defineTrait(
    "courtPlayerSettings",
    { ...defaultKeptSettings },
    { reach: Reach.Owner },
);

/** Each flip mode by the name the record and the command keep, so a
 *  record never depends on the enum's order. */
const flipModeNames = {
    classic: FlipMode.Classic,
    assisted: FlipMode.Assisted,
    manual: FlipMode.Manual,
} as const;
const flipModeKeys = ["classic", "assisted", "manual"] as const;

/** `settings` as the command and the record carry them: the flip mode by
 *  its name. */
export function writeSettingsPayload(settings: KeptSettings) {
    const flipMode =
        flipModeKeys.find((key) => flipModeNames[key] === settings.flipMode) ??
        "assisted";
    return { ...settings, flipMode };
}

/** The settings a command or a record carries, the flip mode named. */
type CarriedSettings = ReturnType<typeof writeSettingsPayload>;

/** `carried` back as the player's settings. */
function readCarriedSettings(carried: CarriedSettings): KeptSettings {
    return { ...carried, flipMode: flipModeNames[carried.flipMode] };
}

/** `settings` with each camera number inside its slider's range, so a
 *  range a later version narrows never refuses a record. */
export function clampKeptSettings(settings: KeptSettings): KeptSettings {
    const clamped = { ...settings };
    for (const [key, [min, max]] of Object.entries(cameraRanges) as [
        keyof typeof cameraRanges,
        readonly [number, number],
    ][])
        clamped[key] = MathUtils.clamp(settings[key], min, max);
    return clamped;
}

/** The kept settings as the player's record stores them. */
const settingsSave = defineSave({
    scopes: ["player"],
    version: 3,
    //  Version 2 adds the camera shake: a record kept before it restores
    //  with the shake on, its default.
    migrations: {
        2: (v1) => ({ ...v1, isCameraShake: true }),
        3: (v2) => ({
            ...v2,
            practiceHintMode: PracticeHintMode.Contextual,
            isPracticeLandingGuide: false,
        }),
    },
    schema: z.object({
        distance: z.number(),
        height: z.number(),
        angleDegrees: z.number(),
        stiffness: z.number(),
        ballCamTransition: z.number(),
        isBallCam: z.boolean(),
        isCameraShake: z.boolean(),
        isAerialSafety: z.boolean(),
        flipMode: z.enum(flipModeKeys),
        practiceHintMode: z.enum(PracticeHintMode),
        isPracticeLandingGuide: z.boolean(),
    }),
    read: ({ player }) =>
        writeSettingsPayload({
            ...defaultKeptSettings,
            ...player.get(PlayerSettingsTrait),
        }),
    restore: ({ writer, player }, saved) =>
        addOrSetTrait(
            writer,
            player,
            PlayerSettingsTrait,
            clampKeptSettings(readCarriedSettings(saved)),
        ),
});

/** Keeps each player's settings as the player's page sends them. */
function keepSettings(step: AuthoritativeStep) {
    for (const command of readCommands(
        step,
        playerSettings.commands.keepSettings,
    )) {
        setTrait(
            step,
            command.player,
            PlayerSettingsTrait,
            readCarriedSettings(command.payload),
        );
        command.accept();
    }
}

const [distance, height, angle, stiffness, transition] = [
    cameraRanges.distance,
    cameraRanges.height,
    cameraRanges.angleDegrees,
    cameraRanges.stiffness,
    cameraRanges.ballCamTransition,
];

/** The player's camera and control settings, kept in the player's own
 *  record: the command the page sends a change with, and the save. */
export const playerSettings = definePlugin(() => ({
    name: "player-settings",
    saves: { settings: settingsSave },
    commands: {
        /** Keeps the player's whole set of settings, each in its range. */
        keepSettings: defineCommand(
            {
                distance: number(distance[0], distance[1]),
                height: number(height[0], height[1]),
                angleDegrees: number(angle[0], angle[1]),
                stiffness: number(stiffness[0], stiffness[1]),
                ballCamTransition: number(transition[0], transition[1]),
                isBallCam: boolean(),
                isCameraShake: boolean(),
                isAerialSafety: boolean(),
                flipMode: oneOf(flipModeKeys),
                practiceHintMode: oneOf(PracticeHintMode),
                isPracticeLandingGuide: boolean(),
            },
            //  The page sends at most four a second, plus a room's first
            //  send and its last as it goes away.
            { burst: 4 },
        ),
    },
    onPlayerJoin: ({ step, player }) =>
        addOrSetTrait(step, player, PlayerSettingsTrait, {
            ...defaultKeptSettings,
        }),
    systems: [
        defineSystem({
            name: "keepSettings",
            phase: Phase.Rules,
            answers: ["keepSettings"],
            run: keepSettings,
        }),
    ],
}));
