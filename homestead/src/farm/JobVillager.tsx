import type { FarmMap } from "./maps";
import { useFrame } from "@react-three/fiber";
import { card } from "@spawnite/assets/sounds";
import {
    Npc,
    preloadSound,
    readDrawnPose,
    useAuthorityEffect,
    useEntity,
    useEvent,
    usePixelTexture,
    useTrait,
    useWorld,
    Views,
    type DrawnPose,
    type Position,
} from "@spawnite/engine";
import { addTrait } from "@spawnite/engine/core";
import { Inventory } from "@spawnite/engine/inventory";
import { addWorker, OrderTrait, takeOrders } from "@spawnite/engine/orders";
import { useRef } from "react";
import { DoubleSide, Quaternion, Vector3, type Mesh } from "three";
import {
    Appearance,
    extendDayRoutines,
    useOneShots,
    Villager,
    type Schedule,
} from "../kits/diorama-village";
import type { CharacterPreset } from "../kits/diorama-village/characters";
import { BackSack } from "./BackSack";
import { CarriedPastry } from "./BakeryVisits";
import { JobPrompt } from "./JobPrompt";
import {
    JobGivenEvent,
    JobStage,
    VillagerJobTrait,
    type VillagerJob,
    villagerWalkSpeed,
} from "./jobs";
import { isActing } from "./plot";
import { wateringCan } from "./painters";
import { readJobBagSlots } from "./villagerJobs";
import { useSeasonHat } from "./villagerHat";

//  A villager who takes a standing job: Hazel at the cottage, and each
//  villager who moves into a village house. They potter about their door
//  and take the job's orders from wherever they stand, carry the goods
//  between its steps in a bag their sack shows, and chime at the
//  handshake.

//  The can hangs at the hand's side as the camera sees it, the metres
//  right of its middle and up from its feet, a little toward the camera
//  so the figure never covers it.
const canAside = 0.38;
const canUp = 0.7;
const canForward = 0.2;

//  Scratch for the frame's read of where the hand is drawn.
const handPose: DrawnPose = {
    position: new Vector3(),
    rotation: new Quaternion(),
};
const canOffset = new Vector3();

/** The watering can the hand carries while the job holds her at a plot,
 *  a card at her side that faces the camera, hidden while a field act
 *  draws it. An Npc draws its children at the scene's root, so the card
 *  follows where the hand is drawn. */
function WateringCan() {
    const world = useWorld();
    const hand = useEntity();
    const isWorking = useTrait(hand, OrderTrait)?.stage === JobStage.Plot;
    const meshRef = useRef<Mesh>(null);
    const { map } = usePixelTexture(wateringCan);
    useFrame(({ camera }) => {
        const card = meshRef.current;
        if (!card || !readDrawnPose(world, hand, handPose)) return;
        //  The body's pour and stoop draw the can in the hand.
        card.visible = !isActing(world, hand);
        canOffset
            .set(canAside, 0, canForward)
            .applyQuaternion(camera.quaternion);
        card.position
            .copy(handPose.position)
            .add(canOffset)
            .setY(handPose.position.y + canUp);
        card.quaternion.copy(camera.quaternion);
    });
    return isWorking ? (
        <mesh ref={meshRef} scale={0.55}>
            <planeGeometry />
            <meshLambertMaterial map={map} alphaTest={0.5} side={DoubleSide} />
        </mesh>
    ) : null;
}

/** Marks its NPC as the villager who takes `job` with a press, and a
 *  worker that takes its orders. */
function JobTaker({ job }: { job: VillagerJob }) {
    const npc = useEntity();
    useAuthorityEffect(
        (authority) => {
            if (!npc.has(VillagerJobTrait))
                addTrait(authority, npc, VillagerJobTrait, { job });
            addWorker(authority, npc);
        },
        [npc, job],
    );
    return null;
}

preloadSound(card, { placed: true });

/** The handshake's chime as a press gives the hand the job, from where
 *  she stands. */
export function JobSound() {
    const [play, sounds] = useOneShots();
    useEvent(JobGivenEvent, () => play(card), {
        entity: useEntity(),
    });
    return sounds;
}

/** Potters about home, and takes the job's orders from wherever
 *  it stands. */
const jobRoutines = extendDayRoutines("job-villager", (builder) =>
    takeOrders(builder, { reach: 0.6 }),
);

/** The sack on the villager's back, sized by what the job carries. */
function JobSack() {
    return <BackSack character={useEntity()} />;
}

/** What `JobVillager` takes. */
export interface JobVillagerProps {
    /** The villager's name, which the save and a playtest find. */
    name: string;
    job: VillagerJob;
    /** Their door's step, where they stand as they move in. */
    door: Position;
    /** The seed their look and their walk's sheet are drawn from. */
    seed: number;
    /** The drawn character they wear.
     *  @defaultValue `"villager"` */
    kind?: `${CharacterPreset}`;
    /** Metres they wander from their door, with no `schedule`. */
    wander: number;
    /** The day they keep, from `./days`, in place of their door all day. */
    schedule?: Schedule;
    /** The map they stand on, which a day over two maps needs, as
     *  Isla's between the harbour and the mine's inside does. */
    scene?: FarmMap;
}

/** The villager who takes `job`: their look, their wander and orders,
 *  their bag of the job's goods, their prompt and the handshake's chime,
 *  the can a watering carries and the sack on their back. */
export function JobVillager({
    name,
    job,
    door,
    seed,
    kind = "villager",
    wander,
    schedule,
    scene,
}: JobVillagerProps) {
    const hat = useSeasonHat(kind);
    return (
        <Npc
            name={name}
            nameplate={false}
            position={door}
            movement={{ speed: villagerWalkSpeed }}
            routines={jobRoutines}
        >
            <Appearance kind={kind} seed={seed} {...(hat && { hat })} />
            {schedule ? (
                <Villager schedule={schedule} scene={scene} />
            ) : (
                <Villager home={door} wander={wander} />
            )}
            <JobTaker job={job} />
            <Inventory slots={readJobBagSlots(job)} />
            <JobPrompt />
            <Views>
                <JobSound />
                <WateringCan />
                <JobSack />
                <CarriedPastry />
            </Views>
        </Npc>
    );
}
