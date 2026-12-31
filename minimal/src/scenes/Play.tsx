import {
    Camera,
    CharacterSpawn,
    Hud,
    InputPrompt,
    Views,
    Landscape,
    useMessage,
    type Position,
} from "@spawnite/engine";
import { noon } from "@spawnite/engine/looks/noon";
import { characters, charactersMessages } from "@spawnite/engine/characters";
import "../models";
import { CameraHint } from "../hud/CameraHint";
import { HintPanel, HintRow } from "../hud/HintPanel";
import { StillDay } from "../behaviours/StillDay";

//  A room and `spawnite simulate` load this file alone, so it exports the
//  game's plugins.
export { game } from "../game";

/** Where the character stands as the scene opens. */
export const spawnPosition: Position = [0, 0, 0];

/** Metres a second at full speed: a jog, under the engine's run of 5. */
export const topSpeed = 3.5;
/** Gravity on the character over the world's: twice, so the default
 *  1.2 m jump is up and down in about 0.7 s rather than 1 s. */
export const gravityScale = 2;

/** The visor robot the player controls, on the engine's plain grid under
 *  the noon look, with a camera behind it. The grid is an 8 m square
 *  centred on the origin, x and z from -4 to 4 m, with a line every
 *  metre, and a character stops at its edge: a level wider than that
 *  needs a map of its own, such as `spawnite add map arena --size 40`.
 *  Its name then goes in this `Landscape` and in `preloadMap` in
 *  `src/app/app.tsx`, so the page loads the map the scene stands on. */
export function Play() {
    return (
        <Landscape map="grid" look={noon}>
            {/*  The day stands still at the look's hour. Take StillDay out to
                let the day run, night included. */}
            <StillDay />
            <CharacterSpawn
                model="visor-bot"
                position={spawnPosition}
                movement={{ speed: topSpeed }}
                controller={{ gravityScale }}
            />
            {/*  What draws the scene: the page mounts it, a room never. */}
            <Views>
                <Camera />
                <Hud>
                    <ControlHints />
                </Hud>
            </Views>
        </Landscape>
    );
}

function ControlHints() {
    const move = useMessage(charactersMessages["input.move"]);
    const jump = useMessage(charactersMessages["input.jump"]);
    return (
        <HintPanel>
            <HintRow label={move}>
                <InputPrompt input={characters.inputs.move} />
            </HintRow>
            <HintRow label={jump}>
                <InputPrompt input={characters.inputs.jump} />
            </HintRow>
            <CameraHint />
        </HintPanel>
    );
}
