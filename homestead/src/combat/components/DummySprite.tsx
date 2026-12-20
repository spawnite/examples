import { useRef, useState, use } from "react";
import { useFrame } from "@react-three/fiber";
import { monsterTrainingDummy } from "@spawnite/assets/sprites";
import trainingDummyData from "@spawnite/assets/sprites/characters/monster-training-dummy.json";
import { readTrait, useEntity } from "@spawnite/engine";
import {
    ClipLoopMode,
    defineSpriteSheet,
    Sprite,
    type SpriteDataClipOptions,
} from "@spawnite/engine/2d";
import { DummyRow, readDummyRow } from "../dummyRows";
import { dummyWakeSeconds, HayknotAct, HayknotTrait } from "../hayknots";
import { isFlashShown, readFlashColor, readFlashSeconds } from "../hitFeel";
import { CharacterLightContext } from "../../views/characterLight";

/** Every row but the idle and the doze plays once and holds its end. */
const clips: Record<string, SpriteDataClipOptions> = {};
for (const { name } of trainingDummyData.meta.frameTags)
    clips[name] =
        name.startsWith(DummyRow.Idle) || name.startsWith(DummyRow.Rest)
            ? {}
            : { loop: ClipLoopMode.Once };
//  It wobbles once and slumps. Every way but down slumps to the side of its
//  first lean, frame 1, which would read as a second wobble.
for (const way of ["left", "right", "up"])
    clips[`dizzy-${way}`] = {
        loop: ClipLoopMode.Once,
        frames: [0, 2, 3].map((index) => `dizzy-${way}-${index}`),
    };

//  Felled, the scarecrow loses its arm, its sack and its head, swells and
//  bursts to its post: the glade's breaking dummy's pieces in one go.
const bits = [
    ...[2, 3, 4].flatMap((stage) =>
        [0, 1, 2].map((index) => `break-${stage}-${index}`),
    ),
    "break-5-0",
    "break-5-1",
];
const bitSeconds = 0.07;
clips.fall = {
    loop: ClipLoopMode.Once,
    frames: [...bits, "stage-5-0"],
    durationSeconds: bitSeconds,
};
/** Seconds from the scarecrow's last cut to its heap's burst. */
export const scarecrowBurstSeconds = bits.length * bitSeconds;
clips.fallen = { loop: ClipLoopMode.Once, frames: ["stage-5-0"] };

/** The training dummy's sheet, which the farm's scarecrow shares. */
export const trainingDummySheet = defineSpriteSheet({
    image: monsterTrainingDummy,
    data: trainingDummyData,
    pixelsPerMetre: 59,
    //  Started by the preload of the map that stands it, in app.tsx.
    preload: false,
    clips,
});

/** The drawn way nearest a facing on the ground: down faces the camera,
 *  south. */
const readWay = (facingX: number, facingZ: number) =>
    Math.abs(facingZ) >= Math.abs(facingX)
        ? facingZ > 0
            ? "down"
            : "up"
        : facingX > 0
          ? "right"
          : "left";

/** Seconds a cut's flinch shows. */
const hurtSeconds = 0.3;

/** The training dummy, or the scarecrow, drawn on its act's row the way it
 *  faces, flashing from a cut. */
export function DummySprite() {
    const entity = useEntity();
    const [shown, setShown] = useState(() => ({
        clip: readTrait(entity, HayknotTrait)?.isResting
            ? "rest-down"
            : "idle-down",
        hits: 0,
    }));
    const seenRef = useRef({
        isResting: false,
        hurtSeconds: 0,
        wakeSeconds: 0,
    });
    useFrame((_state, deltaSeconds) => {
        const dummy = readTrait(entity, HayknotTrait);
        if (!dummy) return;
        const seen = seenRef.current;
        seen.hurtSeconds -= deltaSeconds;
        seen.wakeSeconds -= deltaSeconds;
        //  A cut as it winds up or swings only flashes, so no flinch is left
        //  over to break into the swing's end.
        if (
            dummy.hits !== shown.hits &&
            dummy.act !== HayknotAct.Tell &&
            dummy.act !== HayknotAct.Lash
        )
            seen.hurtSeconds = hurtSeconds;
        if (seen.isResting && !dummy.isResting)
            seen.wakeSeconds = dummyWakeSeconds;
        seen.isResting = dummy.isResting;
        const row = readDummyRow({
            act: dummy.act,
            seconds: dummy.seconds,
            isResting: dummy.isResting,
            isStruck: dummy.isStruck,
            hurtSeconds: seen.hurtSeconds,
            wakeSeconds: seen.wakeSeconds,
        });
        const clip = `${row}-${readWay(dummy.facingX, dummy.facingZ)}`;
        if (clip !== shown.clip || dummy.hits !== shown.hits)
            setShown({ clip, hits: dummy.hits });
    });
    return (
        <Sprite
            sheet={trainingDummySheet}
            clip={shown.clip}
            upright
            lit={use(CharacterLightContext)}
            castShadow
            blobShadow
            flash={
                isFlashShown(false)
                    ? {
                          color: readFlashColor(false),
                          durationSeconds: readFlashSeconds(false),
                          plays: shown.hits,
                      }
                    : undefined
            }
        />
    );
}
