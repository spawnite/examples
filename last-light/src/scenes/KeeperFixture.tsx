import { useEffect } from "react";
import {
    box,
    Camera,
    CameraTarget,
    CharacterSpawn,
    Entity,
    Hand,
    HeldItem,
    heldPoses,
    HoldPlacement,
    ItemInHandTrait,
    Landscape,
    RigidBodyType,
    useTrait,
    Views,
    type Entity as EntityHandle,
    type HeldItemPlacement,
} from "@spawnite/engine";
import { defineItem } from "@spawnite/engine/inventory";
import { noon } from "@spawnite/engine/looks/noon";
import { lanternKeeperAvatar } from "../woodsman/forestAvatars";
import { bagSlots } from "../inventory/hotbar";
import { arms } from "../weapons/arms.plugin";
import { revolverModel, rifleModel } from "../weapons/gunModels";
import { HeldModel } from "../weapons/heldParts";
import { forestEdgeCamera } from "./forestEdgeCamera";
import {
    keeperFixtureCover,
    keeperFixtureGuns,
    keeperFixtureMarker,
} from "../devtools/keeperFixtureGuns";
import { keeperFixtureRecoil } from "../devtools/keeperFixtureRecoil";

//  A room and `spawnite simulate` load this file alone, so it exports the
//  game's plugins.
export { game } from "../game";

/** The fixture's items, which no other scene names: each puts the keeper
 *  on the engine's held pose, item and hands stages, where the game's own
 *  revolver, rifle and lantern keep his game-side arms until they move. */
export const keeperFixtureItem = {
    revolver: "keeper-fixture-revolver",
    rifle: "keeper-fixture-rifle",
    lantern: "keeper-fixture-lantern",
} as const;

/** Where the keeper stands: the middle of the register test's level floor,
 *  north of the hollow its terrain edit lowers round (0, -4). */
export const keeperFixtureSpawn = {
    position: [0, 1, 40] as [number, number, number],
    facing: 0,
};

//  The guns' drawn holds: the engine's held poses with the fixture's
//  sockets, as the keeper's own are the move onto the stages' to author.
//  Each item's hold and the drawn gun share them.
const gunHolds = {
    revolver: {
        placement: HoldPlacement.Pose,
        handSockets: keeperFixtureGuns.revolver.sockets,
    },
    rifle: {
        placement: HoldPlacement.Pose,
        handSockets: keeperFixtureGuns.rifle.sockets,
    },
} as const satisfies Record<
    keyof typeof keeperFixtureGuns,
    Pick<HeldItemPlacement, "placement" | "handSockets">
>;

//  The game's aim button raises both guns, as it raises his own, and each
//  gun kicks on a shot by its recoil. Each shot pitches about where his
//  spine bends on the engine's stages, not the shipping guns' shoulder
//  pivot, which the game's own gun view pitches about.
/** Declares the fixture's items and their holds; returns their disposers. */
function defineFixtureItems() {
    const raiseInput = arms.inputs.aiming;
    return [
        defineItem(keeperFixtureItem.revolver, {
            displayName: "Fixture revolver",
            hold: {
                heldPose: heldPoses.pistol,
                ...gunHolds.revolver,
                aimAlignLimitRadians: 0.14,
                raiseInput,
                recoil: keeperFixtureRecoil.revolver,
                aimPivot: keeperFixtureGuns.revolver.shotPivot,
                muzzle: keeperFixtureGuns.revolver.shotMuzzle,
            },
        }),
        defineItem(keeperFixtureItem.rifle, {
            displayName: "Fixture rifle",
            hold: {
                heldPose: heldPoses.rifle,
                ...gunHolds.rifle,
                raiseInput,
                recoil: keeperFixtureRecoil.rifle,
                aimPivot: keeperFixtureGuns.rifle.shotPivot,
                muzzle: keeperFixtureGuns.rifle.shotMuzzle,
            },
        }),
        //  Hung from the left grip with its bail at its origin, so the bail
        //  is the grip's point the fingers close round.
        defineItem(keeperFixtureItem.lantern, {
            displayName: "Fixture lantern",
            hold: { heldPose: heldPoses.lantern, hand: Hand.Left },
        }),
    ];
}

/** The fixture gun in the keeper's right hand, drawn where the item stage
 *  places it, with a marker at its muzzle and one behind it on the bore's
 *  line, which `spawnite play body --bone` reads. */
function FixtureGun({ entity }: { entity: EntityHandle }) {
    const right = useTrait(entity, ItemInHandTrait)?.right;
    const gun =
        right === keeperFixtureItem.revolver
            ? "revolver"
            : right === keeperFixtureItem.rifle
              ? "rifle"
              : null;
    if (gun === null) return null;
    const muzzle =
        gun === "revolver" ? revolverModel.muzzle : rifleModel.muzzle;
    return (
        <HeldItem key={gun} {...gunHolds[gun]}>
            {gun === "revolver" ? (
                <>
                    <HeldModel name={revolverModel.frame.model} />
                    <group position={revolverModel.barrelAssembly.at}>
                        <HeldModel name={revolverModel.barrelAssembly.model} />
                    </group>
                    <group position={revolverModel.hammer.at}>
                        <HeldModel name={revolverModel.hammer.model} />
                    </group>
                </>
            ) : (
                <>
                    <HeldModel name={rifleModel.body.model} />
                    <group position={rifleModel.bolt.at}>
                        <HeldModel name={rifleModel.bolt.model} />
                    </group>
                </>
            )}
            <group name={keeperFixtureMarker.muzzle} position={muzzle} />
            <group
                name={keeperFixtureMarker.bore}
                position={[muzzle[0], muzzle[1], 0]}
            />
        </HeldItem>
    );
}

/** A chest-high wall and a board past it, behind the stand where no other
 *  move goes, for the composed check's shot across a cover edge.
 *  Kinematic, so the follow camera does not pull in before them. */
function FixtureCover() {
    return (
        <>
            {[keeperFixtureCover.wall, keeperFixtureCover.board].map(
                ({ centre, size }) => (
                    <Entity
                        key={centre.join()}
                        position={centre}
                        body={{ bodyType: RigidBodyType.Kinematic }}
                        collider={{ shape: box({ size }) }}
                    >
                        <Views>
                            <mesh castShadow receiveShadow>
                                <boxGeometry args={size} />
                                <meshStandardMaterial color="#8a7f70" />
                            </mesh>
                        </Views>
                    </Entity>
                ),
            )}
        </>
    );
}

/** The keeper's integration fixture: the lantern-keeper on level ground at
 *  a held noon, drawn by the engine's own body view rather than the game's,
 *  with three items whose holds name the engine's held poses, the guns
 *  drawn in his hand. The recipes in `scripts/keeper-fixture` and
 *  `scripts/composed-check` put each in his hand and read the symptom
 *  checks and the composed pose through `spawnite play`. No player meets
 *  it. */
export function KeeperFixture() {
    useEffect(() => {
        const disposers = defineFixtureItems();
        return () => {
            for (const dispose of disposers.reverse()) dispose();
        };
    }, []);
    return (
        <Landscape map="register-test" look={noon}>
            <CharacterSpawn
                bagSlots={bagSlots}
                avatar={lanternKeeperAvatar}
                position={keeperFixtureSpawn.position}
                facing={keeperFixtureSpawn.facing}
            >
                {({ entity }) => <FixtureGun entity={entity} />}
            </CharacterSpawn>
            <FixtureCover />
            <Views>
                {/* The game's own camera, as the valley's. */}
                <Camera
                    follow={CameraTarget.ViewTarget}
                    {...forestEdgeCamera}
                    alwaysShouldered
                    //  Locked from the start and for good, as the valley's.
                    startLocked
                    lockToggle={false}
                />
            </Views>
        </Landscape>
    );
}
