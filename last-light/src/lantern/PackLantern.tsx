import { useFrame, useThree } from "@react-three/fiber";
import { useCallback, useLayoutEffect, useMemo, useRef } from "react";
import { Vector3, type Group, type Object3D } from "three";
import {
    AuthorityTrait,
    Emitter,
    isAuthoritative,
    ModelView,
    PointLight,
    registerGlowSprite,
    RunContext,
    SocketAttachment,
    useIsWarmCopy,
    useTrait,
    useWorld,
    type EntityViewProps,
    type PointLightObject,
    type SocketSpringOptions,
} from "@spawnite/engine";
//  The lantern's model, registered with its painted materials.
import "../models";
import { readHandLanternMaterial } from "../forest/propMaterials";
import { useFrameSieges } from "../night/frameSieges";
import { TransformTrait } from "@spawnite/engine/core";
import { lanternMoths } from "../effects/lanternMoths";
import {
    advanceCoreClock,
    LanternCore,
    type LanternCoreProps,
} from "./LanternCore";
import { flickerLight, readFlicker } from "./PaintedFlame";
import { registerRemoteLanternCore } from "./RemoteLanternCores";
import {
    advancePageCrowd,
    joinCrowdLamp,
    leaveCrowdLamp,
    readPageCrowd,
    type CrowdLamp,
} from "./crowdLamps";
import models from "../models.json";

//  The keeper's lantern, a lantern of six panes and not the post's, hung
//  from the hook on his rucksack's left shoulder under its small tin hood,
//  as the pack design shows. It swings
//  on the hook as he walks, with no hand, so both hands stay free for a
//  reload, a two-handed gun and a build. Its glass glows faint by day and
//  warm at dusk and night. It is a resin light. The night gives every character
//  a gameplay light with a 3 m radius
//  (`carriedLantern` in `src/night/light.ts`), placed from the character
//  on the step, and this lamp lights him and the ground round him in the
//  picture.

/** Metres from the lantern's foot to its grip, as `models/props_kit.py`
 *  builds it, and from the bail's grip to its ends on the lugs. */
const lanternHeight = -models["hand-lantern"].bounds.min[1];
const bailHeight = -models["hand-lantern-bail"].bounds.min[1];
/** Metres from the grip down to the tin hood's lowest point. */
const hoodHeight = -models["lantern-hood"].bounds.min[1];
/** The glass's middle, in metres under the bail's grip, as
 *  `models/props_kit.py` builds the carried lantern. */
export const lampAt: [number, number, number] = [0, -0.278, 0];
/** Where the lamp's light stands, in the hang's level axes, x his right
 *  and -z ahead: 30 cm out to his left and 75 cm ahead of the glass, at
 *  his hip's height, so its near falloff lands on the ground he walks
 *  toward and not on his coat. At 30 cm ahead it lit his sleeve about four
 *  times as bright as the noon sun, 57% of its pixels clipped to a pale
 *  peach from his side; at 75 cm, at the strength below, 2% clip.
 *  The glass and its core still glow where they hang. A feel
 *  and look value for the play check. */
export const lightAt: [number, number, number] = [-0.3, -0.3, -0.75];
/** The glow in the glass: a soft core with no flame drawn, so the lantern
 *  reads as lit glass.
 *  The card spans the glass and a little past it, so its rim lays
 *  a faint glow round the panes. The light keeps the old flame's flicker,
 *  so the ground round the keeper shows as before. A look value for the
 *  play check. */
const handCore = {
    size: 0.27,
    intensity: 2.2,
    lightFlicker: 0.05,
} as const satisfies Omit<LanternCoreProps, "position" | "light">;
/** The light: an oil flame's amber, about 2,500 K with no blue, so it
 *  lights the coat warm and never peach, falling off a little faster than
 *  linearly. Its strength lays about a third of the old 2,900 K, decay
 *  1.5 lamp's light on his coat, which clips 2% of his sleeve where the
 *  old clipped 57%. The ground from 2 to 4 m round him keeps about nine
 *  tenths of the old light, never more than a third past it, so
 *  from the follow camera behind him the ground round and ahead of him
 *  reads a warm pool that fades over metres into the dark, past the
 *  carried pool's 3 m of resin light the rules keep (`carriedLantern` in
 *  `src/night/light.ts`): the picture's falloff and the rules' pool read
 *  apart. Its window, which takes it to none at `distance`, cuts only its
 *  faint tail. Hunt: Showdown's and Arc Raiders' lamps fall off over
 *  metres with no edge (memory of play). A `cue`: it shows its carrier in
 *  the dark, so it draws at every quality level, as the art rule asks of
 *  a cue. It rises with the night's share and is out by day, where the
 *  glass and its core alone show the lantern lit. */
export const lanternLight = {
    color: "#ffb04c",
    intensity: 9.25,
    //  12 m less the 45 cm it stands further ahead than the old light, so
    //  its reach lies inside the old one's and the pool's edge stays put.
    distance: 11.55,
    decay: 1.1,
} as const;

/** The carried light's pool priority: the engine counts each step down as
 *  1.5 m nearer the camera's focus, so -3000 ranks every carried lamp the
 *  crowd lights, at most 10 (`crowdLamps.ts`), ahead of every other cue
 *  light within 4.5 km. None of them goes dark by the pool's rank, whatever
 *  homes and landmarks stand in view, and those share the remaining slots
 *  as before. */
export const carriedLightPriority = -3000;

/** The glint a keeper far off shows by: the engine's glow sprite at its
 *  own amber and 3-pixel floor, fading in for the 0.3 m glass as it shrinks
 *  from 6 pixels to 3, from about 50 m to 90 m at 1080 pixels tall, so a keeper whose lamp lights
 *  nothing in a crowd still shows where he stands at every level. The road
 *  post's 4 pixels read as a flat disc on a carried lamp.
 *  At 3 pixels it reads as a point. It rises with the night's
 *  share, as the light does. A look value for the play check. */
export const lanternGlint = {
    intensity: 2,
    size: 0.3,
    minPixels: 3,
} as const;

/** The carried lantern's glint as its frame writes it: where it stands and
 *  how strong it shows. */
export interface CarriedGlint {
    position: Vector3;
    intensity: number;
}

/** Places `glint` at `glass`'s middle where the glint shows, walking the
 *  glass's parents, a carrier's bones among them. A glint of no strength,
 *  as all day, draws nothing, so its glass walks none. */
export function placeGlint(glint: CarriedGlint, glass: Object3D | null) {
    if (glass && glint.intensity > 0) glass.getWorldPosition(glint.position);
}

/** Metres from the hook to the glass's middle, the pendulum's lever: the
 *  glass's middle 0.28 m under the bail's grip, as `models/props_kit.py`
 *  builds the carried lantern. */
const swingLever = -lampAt[1];

/** The lantern's swing on the hook, the engine's socket spring tuned to a
 *  pendulum of its lever: 2π √(L / g), 1.06 s, as Hunt: Showdown's and Red
 *  Dead Redemption 2's hung lanterns swing (from memory). Damped at 0.5
 *  against the pack's side, so a stop swings it forward and back once,
 *  and about 20 degrees at most. The limits ease each side: in toward the
 *  pack and his head, +x, the least, then ahead, -z. The engine narrows a
 *  swing by the lever's share of the lever and the widest limit, so the
 *  limits stand 1.4 times the game's old pendulum's, which keeps a start's
 *  and a stop's swing within a degree of it and the stride's side sway
 *  about a third smaller in the offline measurement. A feel and look
 *  value for the play check. */
export const lanternSwing: SocketSpringOptions = {
    pivot: [0, 0, 0],
    periodSeconds: 2 * Math.PI * Math.sqrt(swingLever / 9.81),
    dampingRatio: 0.5,
    maxSwingRadians: 0.35,
    offsetLimits: { min: [-0.112, 0, -0.084], max: [0.028, 0, 0.112] },
};

/** What `writeCarriedLight` reads: the lamp's share of the night where
 *  its carrier stands, its share of its light in the crowd, and the share
 *  it last wrote. */
export interface WriteCarriedLightOptions {
    /** The lamp's share of the night, as `readLampShareAt` reads it: 1 in
     *  a scene that runs no night. */
    night: number;
    /** The lamp's share of its whole light in the crowd, as `crowdLamps`
     *  gives it: 1 for the viewer's own and the nearest few.
     *  @defaultValue `1` */
    crowd?: number;
    /** The share last written, or -1 before the first write. */
    written: number;
}

/** Writes the carried light at the lamp's `night` share times its `crowd`
 *  share, where it differs from `written`, the share last written, and
 *  answers the share the light holds now: out by day and whole at night,
 *  eased through the dusk and the dawn, and out past the crowd's nearest
 *  few. The light is hidden while
 *  it gives none, so it holds no light slot. */
export function writeCarriedLight(
    light: Pick<PointLightObject, "intensity" | "visible">,
    { night: share, crowd = 1, written }: WriteCarriedLightOptions,
): number {
    const night = share * crowd;
    if (night === written) return written;
    light.intensity = lanternLight.intensity * night;
    light.visible = night > 0;
    return night;
}

/** The pack's node the lantern hangs from, at the hook's seat. A name of
 *  its own: the rucksack's instanced copy keeps its file's `lantern-hook`
 *  node, and a socket named by two nodes under one body draws nothing. */
export const lanternHookNode = "pack-lantern-hook";

/** One keeper's lantern on his pack's hook, a view each page draws alike
 *  from the pose and the pack's sway it draws, reading no state another
 *  page lacks: hung from the pack's `lanternHookNode` through the
 *  engine's attachment, the bail's grip on the hook and the glass hanging
 *  plumb under it, swinging as the hook moves. */
export function PackLantern({ entity }: EntityViewProps) {
    const world = useWorld();
    const sieges = useFrameSieges();
    // The socket is a portal and can detach while its child refs reconnect.
    const scene = useThree((state) => {
        let root = state;
        while (root.previousRoot) root = root.previousRoot.getState();
        return root.scene;
    });
    const lightRef = useRef<PointLightObject>(null);
    //  The light's last written share of the night.
    const writtenRef = useRef(-1);
    const isWarmCopy = useIsWarmCopy();
    //  Its place in the crowd, which ranks every keeper's lamp on the page;
    //  a warm copy takes none.
    const lampRef = useRef<CrowdLamp | null>(null);
    useLayoutEffect(() => {
        if (isWarmCopy) return undefined;
        const crowd = readPageCrowd(world);
        lampRef.current = joinCrowdLamp(crowd, entity);
        return () => {
            leaveCrowdLamp(crowd, entity);
            lampRef.current = null;
        };
    }, [world, entity, isWarmCopy]);
    //  The far glint, at the glass's middle, written each frame.
    const glassRef = useRef<Group>(null);
    const authority = useTrait(entity, AuthorityTrait)?.context;
    const isRemote =
        !isWarmCopy &&
        !isAuthoritative(world) &&
        authority !== RunContext.Client;
    const remoteCore = useMemo(
        () =>
            isRemote
                ? {
                      ...handCore,
                      phase: 0,
                      seconds: 0,
                      flicker: { middle: 0, written: Number.NaN },
                  }
                : null,
        [isRemote],
    );
    const mountGlass = useCallback(
        (glass: Group | null) => {
            glassRef.current = glass;
            if (!glass || !remoteCore) return;
            remoteCore.phase = Math.random() * Math.PI * 2;
            remoteCore.seconds = 0;
            remoteCore.flicker.written = Number.NaN;
            const leave = registerRemoteLanternCore({
                scene,
                glass,
                state: remoteCore,
            });
            return () => {
                leave();
                glassRef.current = null;
            };
        },
        [scene, remoteCore],
    );
    const glint = useMemo(
        () => ({ ...lanternGlint, position: new Vector3(), intensity: 0 }),
        [],
    );
    useLayoutEffect(
        () => (isWarmCopy ? undefined : registerGlowSprite(world, glint)),
        [world, glint, isWarmCopy],
    );
    useFrame(({ camera }, deltaSeconds) => {
        const lamp = lampRef.current;
        if (lamp)
            advancePageCrowd(world, {
                camera,
                carrier: entity,
                seconds: deltaSeconds,
            });
        //  The lamp's share where its carrier stands.
        const at = entity.get(TransformTrait)?.position;
        const night = sieges.readLampShareAt(at?.x ?? 0, at?.z ?? 0);
        if (lightRef.current)
            writtenRef.current = writeCarriedLight(lightRef.current, {
                night,
                crowd: lamp?.share ?? 1,
                written: writtenRef.current,
            });
        // The remote draw reads this clock after the scene's matrix walk.
        // Advance it here, so its light keeps the same phase as its core.
        if (remoteCore && glassRef.current) {
            remoteCore.seconds = advanceCoreClock(
                remoteCore.seconds,
                deltaSeconds,
            );
            if (lightRef.current)
                flickerLight(
                    lightRef.current,
                    remoteCore.flicker,
                    handCore.lightFlicker *
                        readFlicker(remoteCore.seconds, remoteCore.phase),
                );
        }
        glint.intensity = lanternGlint.intensity * night;
        placeGlint(glint, glassRef.current);
    });
    return (
        //  The glass's middle hangs plumb under the hook by the lever, and
        //  what it draws is built from the bail's grip, back up on the hook.
        <SocketAttachment
            socket={lanternHookNode}
            upright
            position={[0, -swingLever, 0]}
            spring={lanternSwing}
        >
            <group name="pack-lantern" position-y={swingLever}>
                {/* The bail's grip on the hook. The engine stands a model on
                its lowest point, so each goes down by its height to hang
                from the grip. */}
                <group position-y={-bailHeight}>
                    <ModelView
                        name="hand-lantern-bail"
                        material={readHandLanternMaterial()}
                        instanced
                    />
                </group>
                {/* Its small peaked tin hood over the cap, built on the
                lantern's grip like the lantern. */}
                <group position-y={-hoodHeight}>
                    <ModelView
                        name="lantern-hood"
                        material={readHandLanternMaterial()}
                        instanced
                    />
                </group>
                <group position-y={-lanternHeight}>
                    {/* The glass lit whole at every hour while the lamp burns;
                    every lantern's body and bail each draw in one
                    instanced draw. */}
                    <ModelView
                        name="hand-lantern"
                        material={readHandLanternMaterial()}
                        instanced
                    />
                </group>
                {!isRemote && (
                    <LanternCore
                        position={lampAt}
                        {...handCore}
                        light={lightRef}
                    />
                )}
                {/* A handful of moths round the glass, by night alone. */}
                <group ref={isRemote ? mountGlass : glassRef} position={lampAt}>
                    <Emitter
                        effect={lanternMoths}
                        rateMultiplier={{ day: 0 }}
                    />
                </group>
                <PointLight
                    ref={lightRef}
                    position={lightAt}
                    {...lanternLight}
                    priority={carriedLightPriority}
                    cue
                />
            </group>
        </SocketAttachment>
    );
}
