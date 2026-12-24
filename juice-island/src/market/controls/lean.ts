import { MathUtils, Quaternion, Vector3 } from "three";
import {
    findController,
    isControllerHeld,
    PlayerTrait,
    readField,
    readTrait,
    readUnixSeconds,
    TransformTrait,
    type Entity,
    type PosedModel,
    type World,
} from "@spawnite/engine";
import { marketSpots, workRadius } from "../layout";
import {
    MarketLoadTrait,
    MarketPersonTrait,
    MarketRole,
    MarketStage,
    MarketTrait,
} from "../market";
import { folk, limbs } from "../stand/folk";
import { readPackingShare } from "../stand/service";

interface LeanFrame {
    feet: Vector3;
    seconds: number;
    cut: boolean;
}

export function createMarketLean() {
    const previous = new Vector3();
    const offset = new Vector3();
    const passing = new Vector3();
    const target = new Vector3();
    let started = false;
    return {
        offset,
        side: 1,
        twist: 0,
        serving: 0,
        facing: new Quaternion(),
        moving: false,
        pass(x: number, z: number) {
            const distanceSquared = x * x + z * z;
            if (distanceSquared >= 1 || !distanceSquared) return;
            const strength =
                (-0.18 * (1 - distanceSquared)) / Math.sqrt(distanceSquared);
            passing.x += x * strength;
            passing.z += z * strength;
        },
        advance({ feet, seconds, cut }: LeanFrame) {
            this.moving =
                started &&
                Math.hypot(feet.x - previous.x, feet.z - previous.z) >
                    0.12 * seconds;
            if (cut) offset.setScalar(0);
            else if (seconds > 0) {
                target.setScalar(0);
                if (started)
                    target
                        .subVectors(feet, previous)
                        .setY(0)
                        .multiplyScalar(0.018 / seconds)
                        .clampLength(0, 0.1);
                target.add(passing).clampLength(0, 0.18);
                offset.lerp(target, MathUtils.damp(0, 1, 13, seconds));
            }
            passing.setScalar(0);
            previous.copy(feet);
            started = true;
        },
    };
}

interface LeanOptions {
    world: World;
    market: Entity | undefined;
    entity: Entity;
    players: readonly Entity[];
    people: readonly Entity[];
    lean: ReturnType<typeof createMarketLean>;
    seconds: number;
    reduced: boolean;
}

const feet = new Vector3();
const up = new Vector3(0, 1, 0);
const direction = new Vector3();
const tilt = new Quaternion();
const turn = new Quaternion();
const look = new Quaternion();
const acrossFace = new Vector3(1, 0, 0);

// Match the room's first connected seat on the mat, including the time
// between hiring the cashier and their arrival at the counter.
function findBuyer({
    world,
    market,
    entity,
    players,
    people,
    lean,
}: LeanOptions) {
    if (
        lean.moving ||
        market === undefined ||
        !readField(market, MarketTrait, "packingAtSeconds")
    )
        return;
    const [x, z] = marketSpots.till;
    let first = Infinity;
    let serving: Entity | undefined;
    for (const body of players) {
        const at = readField(body, TransformTrait, "position");
        if (
            !at ||
            Math.hypot(at.x - x, at.z - z) > workRadius ||
            isControllerHeld(world, body)
        )
            continue;
        const player = findController(world, body);
        if (player === null) continue;
        const seat = readTrait(player, PlayerTrait)?.seat;
        if (seat !== undefined && seat < first) {
            serving = body;
            first = seat;
        }
    }
    if (serving !== entity) return;
    let buyer: Entity | undefined;
    for (const person of people) {
        if (
            readField(person, MarketPersonTrait, "kind") ===
                MarketRole.Cashier &&
            readField(person, MarketPersonTrait, "stage") === MarketStage.Idle
        )
            return;
        if (readField(person, MarketPersonTrait, "isFirst")) buyer = person;
    }
    return buyer === undefined
        ? undefined
        : readTrait(buyer, MarketPersonTrait);
}

function packBag(posed: PosedModel, options: LeanOptions) {
    const { world, entity, market, seconds, lean, reduced } = options;
    const buyer = findBuyer(options);
    const active = buyer ? 1 : 0;
    lean.serving =
        posed.isCut || reduced
            ? active
            : MathUtils.damp(
                  lean.serving,
                  active,
                  lean.moving ? 30 : 15,
                  seconds,
              );
    if (lean.serving < 0.001) return;
    if (buyer) {
        lean.facing.setFromAxisAngle(
            up,
            Math.atan2(buyer.x - feet.x, buyer.z - feet.z),
        );
    }
    posed.root.setWorldRotation(
        posed.root.readWorldRotation(turn).slerp(lean.facing, lean.serving),
    );
    if (reduced || readField(entity, MarketLoadTrait, "goods")) return;

    // Reach as the bag lands, then lower both hands to fold it shut.
    const state = market && readTrait(market, MarketTrait);
    const share = state ? readPackingShare(state, readUnixSeconds(world)) : 0;
    const reach =
        lean.serving *
        MathUtils.smoothstep(share, 0, 0.21) *
        (1 - MathUtils.smoothstep(share, 0.86, 1));
    if (!reach) return;
    const fold = MathUtils.smoothstep(share, 0.64, 0.86);
    direction.copy(acrossFace).applyQuaternion(turn);
    function bend(name: string, angle: number) {
        const bone = posed.bone(name);
        if (!bone) return;
        tilt.setFromAxisAngle(direction, angle * reach);
        bone.setWorldRotation(bone.readWorldRotation(turn).premultiply(tilt));
    }
    bend("Abdomen", 0.17 + 0.12 * fold);
    // The idle clip hangs the left arm 18 degrees lower than the right.
    bend("UpperArm.L", -1.48);
    bend("UpperArm.R", -1.17);
    bend("LowerArm.L", -0.42 + 0.18 * fold);
    bend("LowerArm.R", -0.42 + 0.18 * fold);
}

const grown = new Vector3();
const shares = [
    ["Abdomen", folk.trunk],
    ["Head", folk.head],
] as const;

/** Gives a player the proportions of everyone else in the market. */
export function growIslander(posed: PosedModel) {
    posed.root.setLocalScale(
        posed.root.readLocalScale(grown).multiplyScalar(folk.body),
    );
    for (const [name, share] of shares) {
        const bone = posed.bone(name);
        bone?.setLocalScale(bone.readLocalScale(grown).multiplyScalar(share));
    }
    for (const { part, side, girth } of limbs) {
        const bone = posed.bone(`${part}.${side}`);
        if (!bone) continue;
        bone.readLocalScale(grown);
        grown.x *= girth;
        grown.z *= girth;
        bone.setLocalScale(grown);
    }
}

// Bend above the hips. The feet keep their gait and the palms, crate and
// hat follow the same shoulders through the last beat after a stop.
export function leanIslander(posed: PosedModel, options: LeanOptions) {
    const { entity, players, people, lean, seconds, reduced } = options;
    const waist = posed.bone("Abdomen");
    if (!waist) return;
    posed.root.readWorldPosition(feet);
    for (const other of players) {
        if (other === entity) continue;
        const at = readField(other, TransformTrait, "position");
        if (!at) continue;
        const x = at.x - feet.x;
        const z = at.z - feet.z;
        // Two players can first appear at exactly the same spot.
        lean.pass(!x && !z ? (entity.id() < other.id() ? 0.01 : -0.01) : x, z);
    }
    for (const other of people) {
        const x = readField(other, MarketPersonTrait, "x");
        const z = readField(other, MarketPersonTrait, "z");
        if (x !== undefined && z !== undefined)
            lean.pass(x - feet.x, z - feet.z);
    }
    lean.advance({ feet, seconds, cut: posed.isCut || reduced });
    packBag(posed, options);
    if (lean.offset.lengthSq() >= 1e-6) {
        direction.copy(lean.offset).setY(1).normalize();
        tilt.setFromUnitVectors(up, direction);
        waist.setWorldRotation(waist.readWorldRotation(turn).premultiply(tilt));
    }

    // The brim hides a load carried due north. Brace it off one shoulder,
    // keeping the head and feet on course through the turn.
    let twist = 0;
    if (readField(entity, MarketLoadTrait, "goods")) {
        direction
            .set(0, 0, 1)
            .applyQuaternion(posed.root.readWorldRotation(turn));
        const heading = Math.atan2(direction.x, -direction.z);
        // A run that weaves about north keeps the load on one side.
        if (Math.abs(heading) > 0.55) lean.side = Math.sign(heading);
        twist =
            -lean.side * MathUtils.clamp(1.02 - lean.side * heading, 0, 1.02);
    }
    lean.twist =
        posed.isCut || reduced
            ? twist
            : MathUtils.damp(lean.twist, twist, 9, seconds);
    if (Math.abs(lean.twist) < 0.001) return;
    const head = posed.bone("Head");
    head?.readWorldRotation(look);
    tilt.setFromAxisAngle(up, lean.twist);
    waist.setWorldRotation(waist.readWorldRotation(turn).premultiply(tilt));
    head?.setWorldRotation(look);
}

// At the market camera's pitch the brim covers the eyes on the approach.
// Lift the chin into the sightline, easing it down as the face turns away.
export function liftChin(posed: PosedModel) {
    const head = posed.bone("Head");
    if (!head) return;
    direction.set(0, 0, 1).applyQuaternion(posed.root.readWorldRotation(turn));
    const approach = Math.max(0, direction.z);
    if (!approach) return;
    tilt.setFromAxisAngle(acrossFace, -0.43 * approach);
    head.setWorldRotation(head.readWorldRotation(look).premultiply(tilt));
}
