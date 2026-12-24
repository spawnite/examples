import { exponential, sine } from "@spawnite/engine/core";
import {
    type AnimationClip,
    AnimationMixer,
    MathUtils,
    SkinnedMesh,
    Quaternion,
    Vector3,
    Vector2,
    type Object3D,
} from "three";
import { clone } from "three/addons/utils/SkeletonUtils.js";
import { plateau } from "../../land/layout";
import type { Point } from "../../views/woodwork";
import { cashierOffset, marketSites, marketSpots } from "../layout";
import {
    isBuilt,
    MarketSite,
    MarketRole,
    MarketStage,
    type MarketPerson,
    type Market,
} from "../market";
import { readQueueHeading } from "../customers";
import { productDisplays } from "../products";
import { readCrowdClips } from "./clips";
import { folk, limbs } from "./folk";
import { isAtCounter } from "./service";
import { dress } from "./wardrobe";

export function readPose(person: MarketPerson, active: boolean) {
    const walking =
        (person.targetX - person.x) ** 2 + (person.targetZ - person.z) ** 2 >
        0.04 ** 2;
    const packing =
        active &&
        person.kind === MarketRole.Cashier &&
        !walking &&
        person.stage !== MarketStage.Arrive;
    return { walking, packing, carrying: person.count > 0 };
}

const still = [0, 0] as const;
const firstShopper = "beachgoer-a";
const outfits = ["beachgoer-b", "beachgoer-c", firstShopper];
const cashierOutfit = "bottler";
// A yellow cap marks both runners. The picker wears a straw hat and greens.
const runnerOutfits = ["picker", "presser"];
const pickerOutfit = "farmer";
export function readOutfit(person: MarketPerson) {
    if (person.kind === MarketRole.Cashier) return cashierOutfit;
    if (person.kind === MarketRole.Runner)
        return runnerOutfits[person.number === 2 ? 1 : 0];
    if (person.kind === MarketRole.Picker) return pickerOutfit;
    return outfits[person.number % outfits.length];
}

interface Rig {
    scene: Object3D;
    animations: AnimationClip[];
}

export interface Motion {
    person: MarketPerson;
    deltaSeconds: number;
    active: boolean;
    reduced: boolean;
    reach: number;
    cheer: number;
    packingShare?: number;
    /** Where a runner's hands are taking goods from or setting them down. */
    focus?: Point;
    /** How firmly the picker holds the branches, and how far they sway. */
    grip?: number;
    sway?: number;
    /** A step to one side, east and south, to pass someone. */
    aside?: readonly [x: number, z: number];
}

/** A step of a fade that arrives. The mixer still works through a clip at any
 *  weight above zero, however small. A hold weighs eight times its fade, so
 *  ending one sooner snaps the arms. */
export function settle(value: number, target: number, blend: number) {
    const next = MathUtils.lerp(value, target, blend);
    return Math.abs(target - next) < 0.001 ? target : next;
}

export function createPassenger(
    { scene, animations }: Rig,
    initial: MarketPerson,
) {
    const body = clone(scene);
    body.traverse((part) => {
        if (part instanceof SkinnedMesh) {
            part.frustumCulled = false;
            part.receiveShadow = true;
            part.castShadow = false;
        }
    });
    dress(body, readOutfit(initial), initial.number);
    const clips = readCrowdClips(animations, scene);
    // The mixer takes the pose it first finds as the one to fall back on.
    for (const { name, turn } of clips.curl)
        body.getObjectByName(name)?.quaternion.copy(turn);
    const mixer = new AnimationMixer(body);
    const idle = mixer.clipAction(clips.idle).play();
    const run = mixer.clipAction(clips.run).play();
    const hold = mixer.clipAction(clips.hold).play();
    const pack = mixer.clipAction(clips.pack).play();
    idle.time = run.time = (initial.number * 0.37) % 1;
    run.timeScale = 0;
    pack.timeScale = 0;
    const bone = (name: string) => {
        const found = body.getObjectByName(name);
        if (!found) throw new Error(`Market islander needs the ${name} bone`);
        return found;
    };
    const arms = ["L", "R"].map((side, index) => ({
        shoulder: bone(`UpperArm${side}`),
        wrist: bone(`Wrist${side}`),
        across: index ? -0.2 : 0.2,
        rest: new Quaternion(),
    }));
    const armAt = new Vector3();
    const grasp = new Vector3();
    const lift = new Quaternion();
    const parentTurn = new Quaternion();
    // No clip reaches overhead, so swing each whole arm up toward the crown.
    function raiseArms(grip: number, sway: number) {
        body.updateWorldMatrix(true, true);
        for (const { shoulder, wrist, across, rest } of arms) {
            rest.copy(shoulder.quaternion);
            shoulder.getWorldPosition(armAt);
            wrist.getWorldPosition(grasp).sub(armAt).normalize();
            scratch
                .set(across, 1 + sway * 0.3, 0.72 - sway * 0.45)
                .normalize()
                .applyQuaternion(body.quaternion);
            lift.setFromUnitVectors(grasp, scratch);
            shoulder.parent?.getWorldQuaternion(parentTurn);
            lift.multiply(parentTurn).premultiply(parentTurn.invert());
            lift.multiply(shoulder.quaternion);
            shoulder.quaternion.slerp(lift, grip);
        }
    }
    const left = bone("WristL");
    const right = bone("WristR");
    const head = bone("Head");
    const trunk = bone("Abdomen");
    const stout = limbs.map(({ part, side, girth }) => ({
        limb: bone(part + side),
        girth,
    }));
    const handsAt = new Vector3();
    const headAt = new Vector3();
    const scratch = new Vector3();
    const direction = new Vector2();
    const heading = (x: number, z: number) => direction.set(z, x).angle();
    body.position.set(initial.x, plateau, initial.z);
    let stride = 0;
    let raised = false;
    let load = initial.count ? 1 : 0;
    let work = 0;
    let arriving = initial.stage === MarketStage.Arrive;
    let saluteSeconds = Infinity;
    const step = new Vector2();
    return {
        body,
        handsAt,
        headAt,
        update({
            person,
            deltaSeconds,
            active,
            reduced,
            reach,
            cheer,
            packingShare = 0,
            focus,
            grip = 0,
            sway = 0,
            aside = still,
        }: Motion) {
            const { walking, packing, carrying } = readPose(person, active);
            const { position, rotation } = body;
            const cashier = person.kind === MarketRole.Cashier;
            if (arriving && person.stage !== MarketStage.Arrive) {
                arriving = false;
                if (!reduced && person.kind !== MarketRole.Shopper)
                    saluteSeconds = 0;
            }
            saluteSeconds += deltaSeconds;
            const salute =
                !reduced && saluteSeconds < 0.34
                    ? sine((Math.PI * saluteSeconds) / 0.34)
                    : 0;
            const boarding =
                arriving && !reduced
                    ? MathUtils.smoothstep(
                          person.z - marketSpots.ferry[1],
                          0,
                          0.93,
                      )
                    : 1;
            body.scale.setScalar(folk.body * Math.max(0.001, boarding));
            const counter = isAtCounter(person);
            const dx = person.targetX - person.x;
            const dz = person.targetZ - person.z;
            const serving =
                cashier && !walking && person.stage === MarketStage.Idle;
            const handling =
                person.kind === MarketRole.Runner &&
                (person.stage === MarketStage.Fetch ||
                    person.stage === MarketStage.Stock);
            const readFacing = () => {
                if (walking) return heading(dx, dz);
                if (focus)
                    return heading(focus[0] - person.x, focus[2] - person.z);
                // A runner between two handoffs keeps facing the work.
                if (handling) return rotation.y;
                if (serving) return heading(-0.58, -0.67);
                if (person.stage === MarketStage.Wait)
                    return heading(
                        marketSites[productDisplays[person.product].site][0] -
                            person.x,
                        1,
                    );
                return person.stage === MarketStage.Queue && !counter
                    ? readQueueHeading(person)
                    : 0;
            };
            const blend = reduced ? 1 : 1 - exponential(-deltaSeconds * 22);
            const turn = readFacing() - rotation.y;
            rotation.y +=
                (MathUtils.euclideanModulo(turn + Math.PI, 2 * Math.PI) -
                    Math.PI) *
                blend;
            rotation.x = reduced
                ? 0
                : reach * 0.2 - cheer * 0.12 - salute * 0.11 + sway * 0.07;
            const previousX = position.x;
            const previousZ = position.z;
            // Take the last stride beside the parcel so the player can see it.
            const approach = cashier
                ? MathUtils.smoothstep(person.x - marketSpots.till[0], -1.5, 0)
                : 0;
            const [asideX, asideZ] = aside;
            const ease = reduced ? 1 : 1 - exponential(-deltaSeconds * 7);
            step.x += (asideX - step.x) * ease;
            step.y += (asideZ - step.y) * ease;
            const showX = person.x + step.x + cashierOffset[0] * approach;
            const showZ = person.z + step.y + cashierOffset[1] * approach;
            position.x += (showX - position.x) * blend;
            position.z += (showZ - position.z) * blend;
            position.y =
                plateau + 0.025 + (reduced ? 0 : cheer * 0.15 + salute * 0.19);
            // In the run clip each planted foot travels back at 2.4 m/s, faster on
            // the longer legs drawn here.
            const travelled = Math.hypot(
                position.x - previousX,
                position.z - previousZ,
            );
            run.time =
                (run.time + travelled / (2.4 * folk.body)) %
                run.getClip().duration;
            stride = settle(stride, walking ? 1 : 0, blend);
            load = settle(load, carrying || reach > 0 ? 1 : 0, blend);
            work = settle(work, packing ? 1 : 0, blend);
            // The upper-body hold overrides swinging arms only.
            idle.weight = (1 - stride) * (1 - work);
            run.weight = stride * (1 - work);
            pack.weight = work;
            if (serving) pack.time = pack.getClip().duration * packingShare;
            hold.weight = load * 8;
            // The mixer skips a bone whose clip hasn't changed, so hand it
            // back the arms it left.
            if (raised)
                for (const { shoulder, rest } of arms)
                    shoulder.quaternion.copy(rest);
            mixer.update(deltaSeconds);
            trunk.scale.setScalar(folk.trunk);
            head.scale.setScalar(folk.head);
            for (const { limb, girth } of stout)
                limb.scale.set(girth, 1, girth);
            raised = grip > 0;
            if (raised) raiseArms(grip, sway);
            head.getWorldPosition(headAt);
            left.getWorldPosition(handsAt)
                .add(right.getWorldPosition(scratch))
                .multiplyScalar(0.5);
        },
        dispose() {
            body.traverse((part) => {
                if (part instanceof SkinnedMesh) part.skeleton.dispose();
            });
        },
    };
}
export type Passenger = ReturnType<typeof createPassenger>;

export function readUpcomingOutfits(market: Pick<Market, "built" | "started">) {
    if (!market.started) return [];
    if (!isBuilt(market, MarketSite.Shelf)) return [firstShopper];
    const people = [...outfits];
    if (isBuilt(market, MarketSite.Tree)) people.push(cashierOutfit);
    if (isBuilt(market, MarketSite.Press)) people.push(runnerOutfits[0]);
    if (isBuilt(market, MarketSite.OrangeTree)) people.push(pickerOutfit);
    if (isBuilt(market, MarketSite.Picker)) people.push(runnerOutfits[1]);
    return people;
}
