import { useCallback, useMemo, type ReactNode } from "react";
import {
    Camera,
    CameraTarget,
    CharacterSpawn,
    CharacterTrait,
    ControlledTrait,
    type Entity,
    type EntityViewProps,
    Impacts,
    isAuthoritative,
    Landscape,
    Particles,
    type Position,
    Replicas,
    useWorld,
    Views,
    SunDiscSource,
} from "@spawnite/engine";
import { createFixedDistanceProps } from "./forestEdgeCamera";
import { requireGameMap } from "../lantern/valley";
import { ForestDressing } from "../forest/ForestDressing";
import { ForestGatherTrees } from "../gathering/GatherTrees";
import { lanternKeeperAvatar } from "../woodsman/forestAvatars";
import {
    cycleSeconds,
    duskSeconds,
    createNightClockProps,
    forestSunLightDirectionPath,
    forestSunPath,
    nightPhases,
    nightSeconds,
} from "../night/clock";
import { ForestDark, forestMoonPaths } from "./forestLooks";
import { FixtureLantern } from "../night/FixtureLantern";
import { Night as NightOfLastLight } from "../night/Night";
import { createNightMask } from "../night/NightViews";
import { Pack } from "../woodsman/Pack";
import { TouchLayout } from "../hud/TouchLayout";
import { knockoutRespawn } from "../deep/knockout";
import { shadeEffects } from "../effects/shadeBursts";
import { shotImpacts } from "../weapons/impactSounds";
import { bagSlots } from "../inventory/hotbar";
import { GunCrosshair } from "../weapons/GunCrosshair";

//  A room and `spawnite simulate` load this file alone, so it exports the
//  game's plugins.
export { game } from "../game";

/** Where the woodsman starts and the stand-in lantern stands: the forest
 *  edge's spawn. */
const spawnPosition: Position = [0, 6, 0];

/** Start one minute before dusk so the player can see the full transition
 *  from the fixture lantern. */
export function Night() {
    return (
        <NightAtSpawn
            startSeconds={cycleSeconds - nightSeconds - duskSeconds - 60}
        />
    );
}

/** The pack on one character, as an overlay draws it: an element, so its
 *  hooks are the pack's own and never the overlay's. */
const drawPack = ({ entity }: EntityViewProps) => <Pack entity={entity} />;

interface NightCharactersProps {
    /** Where the player's character spawns. */
    position: Position;
}

/** The player's character and every character's pack, which is part of
 *  his outline at night, so the hiding check's night edge reads him with
 *  it: alone, the scene's own character's pack; in a room, every player's
 *  through the stream's overlay, his own among them, as `Woodsmen` draws
 *  the gear. */
function NightCharacters({ position }: NightCharactersProps) {
    const isRoomPage = !isAuthoritative(useWorld());
    const drawReplica = useCallback(
        (entity: Entity) =>
            entity.has(CharacterTrait) && entity.has(ControlledTrait) ? (
                <Pack entity={entity} />
            ) : null,
        [],
    );
    return (
        <>
            <CharacterSpawn
                bagSlots={bagSlots}
                avatar={lanternKeeperAvatar}
                position={position}
                facing={(200 * Math.PI) / 180}
                respawn={knockoutRespawn}
            >
                {isRoomPage ? undefined : drawPack}
            </CharacterSpawn>
            <Replicas>{drawReplica}</Replicas>
        </>
    );
}

export interface NightAtSpawnProps {
    /** Seconds into the cycle its clock opens on. */
    startSeconds: number;
    children?: ReactNode;
}

/** The night at the forest edge's spawn, its cycle opening
 *  `startSeconds` in. */
export function NightAtSpawn({ startSeconds, children }: NightAtSpawnProps) {
    requireGameMap("forest-edge");
    const mask = useMemo(() => createNightMask(), []);
    return (
        <Landscape
            map="forest-edge"
            sunPath={forestSunPath}
            sunLightDirectionPath={forestSunLightDirectionPath}
            //  The disc stands where the held light comes from.
            sunDiscSource={SunDiscSource.LightDirection}
            //  NightAtSpawn runs the ordinary night, never the Deep's.
            moonPath={forestMoonPaths[ForestDark.Ordinary]}
            {...createNightClockProps(startSeconds)}
            dayPhases={nightPhases}
            lightMask={mask}
        >
            {children}
            <NightOfLastLight />
            <FixtureLantern position={spawnPosition} />
            <TouchLayout />
            <NightCharacters
                position={[
                    spawnPosition[0] + 2,
                    spawnPosition[1],
                    spawnPosition[2],
                ]}
            />
            <ForestDressing />
            <ForestGatherTrees />
            <Views>
                {/* A creature's hit and death. */}
                <Particles effects={shadeEffects} />
                <Camera
                    follow={CameraTarget.ViewTarget}
                    {...createFixedDistanceProps(6)}
                    crosshair={GunCrosshair}
                    pitch={18}
                />
            </Views>
            {/* A shot's impact by the surface it meets. */}
            <Impacts surfaces={shotImpacts} />
        </Landscape>
    );
}
