import {
    Camera,
    CameraTarget,
    CharacterSpawn,
    Landscape,
    FloatingText,
    Particles,
    Views,
} from "@spawnite/engine";
import { requireGameMap } from "../lantern/valley";
import { gatherChips } from "../gathering/chips";
import { forestEdgeCamera } from "./forestEdgeCamera";
import { ForestDressing } from "../forest/ForestDressing";
import { lanternKeeperAvatar } from "../woodsman/forestAvatars";
import { readSiteId, type NodeSite } from "../gathering/bands";
import {
    GatheringNodes,
    type GatheringNodesProps,
} from "../gathering/GatheringNodes";
import { NodeKind } from "../gathering/resources";
import { cycleSeconds, nightPhases } from "../night/clock";
import { TouchLayout } from "../hud/TouchLayout";
import { bagSlots } from "../inventory/hotbar";
import { GunCrosshair } from "../weapons/GunCrosshair";

//  A room and `spawnite simulate` load this file alone, so it exports the
//  game's plugins.
export { game } from "../game";

/** A marked young spruce of 18 m a step from the spawn, and the Deep's kinds
 *  beside it, though the spawn lies inside the line: fixtures to play the
 *  swing on, not the Deep, whose own nodes stand on its bands. */
const fixtures: NonNullable<GatheringNodesProps["sites"]> = [
    {
        ...placeFixture(NodeKind.MarkedTree, 2.4, -1.2),
        tree: { height: 18, age: 1, pick: 0.13 },
    },
    ...(
        [
            [NodeKind.Blackwood, 9, -1],
            [NodeKind.Heartwood, 12, 3],
        ] as const
    ).map(([kind, x, z]) => placeFixture(kind, x, z)),
];

function placeFixture(kind: NodeKind, x: number, z: number): NodeSite {
    return { id: readSiteId(kind, x, z), kind, x, z };
}

/** Last Light's gathering on the forest edge, opening in the afternoon of
 *  the night's 28-minute cycle, whose dawn renews a spent node: the stand's
 *  marked trees, the granite's rocks, and the fixtures by the spawn. A playtest of the gathering on
 *  placeholders, not the look; the engine's sun follows the clock's hour,
 *  not the night's sky. */
export function Gathering() {
    requireGameMap("forest-edge");
    return (
        <Landscape
            map="forest-edge"
            dayLengthSeconds={cycleSeconds}
            startHour={12.8}
            dayPhases={nightPhases}
        >
            <GatheringNodes sites={fixtures} />
            <TouchLayout />
            <CharacterSpawn
                bagSlots={bagSlots}
                avatar={lanternKeeperAvatar}
                position={[0, 6, 0]}
                facing={(200 * Math.PI) / 180}
            />
            <ForestDressing />
            <Particles effects={[gatherChips]} />
            <Views>
                <FloatingText />
                {/* The game's own camera, as the valley's. */}
                <Camera
                    follow={CameraTarget.ViewTarget}
                    {...forestEdgeCamera}
                    alwaysShouldered
                    crosshair={GunCrosshair}
                />
            </Views>
        </Landscape>
    );
}
