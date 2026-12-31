import { useState } from "react";
import {
    Button,
    ButtonVariant,
    ControlledTrait,
    Entity,
    Hud,
    Modal,
    RespawnTrait,
    teleport,
    Trigger,
    useAuthorityEffect,
    useMessage,
    useWorld,
    useScenes,
    InputPrompt,
    SideCamera,
    Tap,
    Text,
    Views,
    Landscape,
    type Position,
} from "@spawnite/engine";
import { characters } from "@spawnite/engine/characters";
import { BackToLobby, LobbyButton, LobbyHint } from "../hud/BackToLobby";
import { kicks } from "../behaviours/kicks.plugin";
import { messages } from "../messages";
import { Platform } from "../entities/Platform";
import { Robot } from "../entities/Robot";
import { HintPanel, HintRow } from "../hud/HintPanel";
import { StillDay } from "../behaviours/StillDay";

//  A room and `spawnite simulate` load this file alone, so it exports the
//  game's plugins and its save.
export { game } from "../game";

/** Metres a platform's top rises over the one before: past the 0.6 m step,
 *  so the character jumps rather than walks up, and under the 1.2 m jump. */
const platformRise = 0.9;
/** Metres along x from one platform's centre to the next: 2 m wide with a
 *  half-metre gap. */
const platformSpacing = 2.5;
const platformWidth = 2;
/** Five platforms across the meadow's 8 m clearing, climbing toward
 *  positive x, rightward under the side camera. */
export const platformTops = [1, 2, 3, 4, 5].map(
    (index) => index * platformRise,
);
const calculatePlatformX = (index: number) => -4.5 + index * platformSpacing;
export const lastPlatformX = calculatePlatformX(platformTops.length - 1);
/** Left of the first platform, on the ground. */
export const startPosition: Position = [-7, 0, 0];

//  Centre the trigger above the middle of the last step so the robot
//  cannot reach it from the side of the platform.
const summit: Position = [
    lastPlatformX,
    platformTops[platformTops.length - 1] + 1.6,
    0,
];
const summitRadius = 0.55;
export function Platforms() {
    const [finished, setFinished] = useState(false);
    const climbGoal = useMessage(messages["platforms.goal"]);
    const move = useMessage(messages["controls.move"]);
    const jump = useMessage(messages["controls.jump"]);
    return (
        <Landscape map="meadow">
            {/*  The day stands still at the hour it opens on. Take StillDay out to
                let the day run, night included. */}
            <StillDay />
            <Climber />
            {platformTops.map((top, index) => (
                <Platform
                    key={top}
                    position={[calculatePlatformX(index), top / 2, 0]}
                    size={[platformWidth, top, platformWidth]}
                />
            ))}
            <Entity position={summit}>
                <Trigger
                    radius={summitRadius}
                    onEnter={() => setFinished(true)}
                />
            </Entity>
            <Views>
                <SideCamera />
                <BackToLobby />
                <Hud>
                    <HintPanel>
                        <Text>{climbGoal}</Text>
                        <HintRow label={move}>
                            <InputPrompt input={characters.inputs.move} />
                        </HintRow>
                        <HintRow label={jump}>
                            <InputPrompt input={characters.inputs.jump} />
                        </HintRow>
                        <LobbyHint />
                    </HintPanel>
                    {finished && <SummitResult />}
                    {/*  No ball here, so no Kick button beside the engine's
                        stick and Jump. */}
                    <Tap input={kicks.inputs.kick} hidden />
                </Hud>
            </Views>
        </Landscape>
    );
}

function Climber() {
    const world = useWorld();
    //  Reload restores the character's last position in this scene.
    //  Use the resolved spawn so a scenario can start on a higher step.
    useAuthorityEffect(
        (authority) => {
            const robot = world.queryFirst(ControlledTrait);
            const position = robot?.get(RespawnTrait)?.point;
            if (robot && position)
                teleport(authority, robot, { position, keepVelocity: false });
        },
        [world],
    );
    return <Robot position={startPosition} />;
}

function SummitResult() {
    const scenes = useScenes();
    const summit = useMessage(messages["platforms.summit"]);
    const again = useMessage(messages["platforms.again"]);
    return (
        <Modal
            title={summit}
            activationDelaySeconds={0.5}
            open
            pause
            actions={
                <>
                    <Button
                        variant={ButtonVariant.Accent}
                        onPress={scenes.reload}
                    >
                        {again}
                    </Button>
                    <LobbyButton />
                </>
            }
        />
    );
}
