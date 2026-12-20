import { useRef, type ReactNode } from "react";
import { useFrame } from "@react-three/fiber";
import {
    AdditiveBlending,
    DoubleSide,
    PlaneGeometry,
    Vector3,
    type Group,
    type Mesh,
    type MeshBasicMaterial,
} from "three";
import {
    readLocalCharacter,
    readTrait,
    useWorld,
    type CharacterViewProps,
} from "@spawnite/engine";
import { BlinkAct, BlinkTrait, blinkTuning } from "../blink";
import {
    layFacingStrip,
    markOrbGround,
    readEffectOpacity,
    staffFlipbooks,
} from "./StaffEffects";

//  Diablo IV's teleport and Hades' dash leave the body in a burst of light
//  where it goes, gather it where it lands, and draw a thin streak between
//  (from memory). The vanish and the arrival are drawn in
//  art/staff-effects.px.js; the streak is a lit strip laid along the line.

/** Hides the body while the blink has it gone. */
export function BlinkHide({
    entity,
    children,
}: Pick<CharacterViewProps, "entity"> & { children: ReactNode }) {
    const groupRef = useRef<Group>(null);
    useFrame(() => {
        if (!groupRef.current) return;
        groupRef.current.visible =
            readTrait(entity, BlinkTrait)?.act !== BlinkAct.Vanish;
    });
    return <group ref={groupRef}>{children}</group>;
}

/** How the blink shows: the drawn vanish's and arrival's centre over the
 *  feet, their 88 pixels' half at 58 a metre; the trail's height, colour
 *  and thickness, the seconds it takes to light, and the seconds it is
 *  gone by. */
export const blinkLook = {
    flipbookHeight: 44 / 58,
    trailHeight: 0.7,
    trailColor: "#d4bcff",
    trailThickness: 0.07,
    trailInSeconds: 0.08,
    trailSeconds: 0.34,
};

/** The trail's opacity `seconds` after the blink starts: it lights over
 *  its first seconds, then fades by its end. */
export function readBlinkTrail(seconds: number) {
    const { trailInSeconds, trailSeconds } = blinkLook;
    if (seconds <= 0 || seconds >= trailSeconds) return 0;
    if (seconds <= trailInSeconds) return seconds / trailInSeconds;
    return 1 - (seconds - trailInSeconds) / (trailSeconds - trailInSeconds);
}

const card = new PlaneGeometry(1, 1);
const at = new Vector3();
const from = new Vector3();
const to = new Vector3();
const eye = new Vector3();

/** The local character's blinks: the body bursting into motes where it
 *  goes, the rune drawing itself there, motes gathering where it lands, a
 *  thin trail between, and the rune's burst. */
export function BlinkEffects() {
    const world = useWorld();
    const trailRef = useRef<Mesh<PlaneGeometry, MeshBasicMaterial>>(null);
    const seenRef = useRef({ count: -1, bursts: -1, startedAt: -99 });
    useFrame(({ clock, camera }) => {
        const character = readLocalCharacter(world);
        const blink = character && readTrait(character, BlinkTrait);
        const trail = trailRef.current;
        if (!blink || !trail) return;
        const seen = seenRef.current;
        if (seen.count < 0) {
            seen.count = blink.count;
            seen.bursts = blink.bursts;
        }
        const opacity = readEffectOpacity();
        const { flipbookHeight, trailHeight } = blinkLook;
        if (blink.count !== seen.count) {
            seen.count = blink.count;
            seen.startedAt = clock.elapsedTime;
            at.set(blink.fromX, blink.fromY + flipbookHeight, blink.fromZ);
            staffFlipbooks.play("blink-vanish", { at, opacity });
            //  The arrival plays as the body goes, so its motes gather
            //  before the body shows.
            at.x += blink.aimX * blink.length;
            at.z += blink.aimZ * blink.length;
            staffFlipbooks.play("blink-arrive", { at, opacity });
            at.set(blink.fromX, blink.fromY, blink.fromZ);
            markOrbGround(at, { radius: blinkTuning.radius, level: 0 });
        }
        const shown = readBlinkTrail(clock.elapsedTime - seen.startedAt);
        trail.visible = shown > 0 && blink.length > 0;
        if (trail.visible) {
            from.set(blink.fromX, blink.fromY + trailHeight, blink.fromZ);
            to.set(
                blink.fromX + blink.aimX * blink.length,
                blink.fromY + trailHeight,
                blink.fromZ + blink.aimZ * blink.length,
            );
            camera.getWorldPosition(eye);
            layFacingStrip(trail, {
                from,
                to,
                thickness: blinkLook.trailThickness,
                eye,
            });
            trail.material.opacity = shown * opacity;
        }
        if (blink.bursts !== seen.bursts) {
            seen.bursts = blink.bursts;
            at.set(blink.fromX, blink.fromY + 0.3, blink.fromZ);
            staffFlipbooks.play("orb-impact", { at, opacity });
        }
    });
    return (
        <mesh
            ref={trailRef}
            geometry={card}
            visible={false}
            frustumCulled={false}
            matrixAutoUpdate={false}
            renderOrder={10}
        >
            <meshBasicMaterial
                color={blinkLook.trailColor}
                toneMapped={false}
                transparent
                depthWrite={false}
                blending={AdditiveBlending}
                side={DoubleSide}
            />
        </mesh>
    );
}
