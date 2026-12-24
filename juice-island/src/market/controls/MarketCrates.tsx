import { useFrame } from "@react-three/fiber";
import {
    findController,
    isPlayer,
    readTickIndex,
    readPlayerId,
    useWorldRead,
    isMotionReduced,
    readField,
    readTrait,
    useAfterPose,
    useCharacter,
    useEvent,
    useQuery,
    useQueryFirst,
    useSettings,
    useWorld,
    type Entity,
} from "@spawnite/engine";
import { useLayoutEffect, useMemo, useRef } from "react";
import {
    Color,
    Matrix4,
    Quaternion,
    Vector3,
    type BufferGeometry,
    type Group,
    type InstancedMesh,
    type Mesh,
} from "three";
import { woodworkMaterial } from "../../views/woodwork";
import {
    createBottleGeometry,
    createLimeGeometry,
    createOrangeGeometry,
} from "../cues/goods";
import { createPopGeometry } from "../cues/pop";
import {
    MarketAction,
    MarketLoadTrait,
    MarketPersonTrait,
    MarketProduct,
    MarketMovedEvent,
    MarketTrait,
} from "../market";
import { productCodes } from "../goods";
import { products } from "../products";
import {
    createCrateArrivals,
    heldGoods,
    readCrateSlot,
    readPopYaw,
    trackGrip,
} from "./crate";
import {
    createBrimTrim,
    createMarketCrate,
    createMarketRing,
} from "./marketWood";
import { readMarketColour } from "./marketColour";
import { LocalPlate } from "./MarketPlate";
import { readHandoff } from "../cues/handoff";
import { readDisplayCapacity } from "../hut";
import { createHeading, readYaw, steadyBody } from "./gait";
import { createTray } from "./tray";
import { createMarketLean, growIslander, leanIslander, liftChin } from "./lean";

const trim = createBrimTrim();
const normal = createMarketCrate(false);
const large = createMarketCrate(true);

interface CrateGoods {
    batch: string;
    geometry: BufferGeometry;
    /** The height of the centre above the floor of the well, at full size. */
    foot: number;
    /** How far it presses down on landing. Glass keeps its shape. */
    squash: number;
}
const crateGoods: Record<MarketProduct, CrateGoods> = {
    [MarketProduct.Lime]: {
        batch: "limes",
        geometry: createLimeGeometry(),
        foot: 0.23,
        squash: 0.17,
    },
    [MarketProduct.Orange]: {
        batch: "oranges",
        geometry: createOrangeGeometry(),
        foot: 0.23,
        squash: 0.17,
    },
    [MarketProduct.Bottle]: {
        batch: "bottles",
        geometry: createBottleGeometry(),
        foot: 0.29,
        squash: 0,
    },
    [MarketProduct.Pop]: {
        batch: "pops",
        geometry: createPopGeometry(),
        foot: 0.29,
        squash: 0.2,
    },
};
const productsByLetter = new Map(
    products.map((product) => [productCodes[product], product]),
);
const stowed = new Matrix4();
const item = new Matrix4();
const size = new Vector3();

const rim = new Color();
const unfoldSeconds = 0.48;
interface Carrier {
    tray: ReturnType<typeof createTray>;
    /** The tray as drawn, which goods in the air follow. */
    held: Matrix4;
    hat: Matrix4;
    colour: Color;
    hasPose: boolean;
    arrivals: ReturnType<typeof createCrateArrivals>;
}
const feet = new Vector3();
const facing = new Quaternion();

/** Press down on contact, spring a little tall, then rest. */
function readSquash(settle: number) {
    return settle < 1 ? (1 - settle) * Math.cos(settle * Math.PI * 1.5) : 0;
}

interface GripProps {
    entity: Entity;
    local: boolean;
    carriers: Map<Entity, Carrier>;
}

function Grip({ entity, carriers, local }: GripProps) {
    const world = useWorld();
    const market = useQueryFirst(MarketTrait);
    const players = useQuery(MarketLoadTrait);
    const people = useQuery(MarketPersonTrait);
    const reduced = useSettings(isMotionReduced);
    const lean = useMemo(() => createMarketLean(), []);
    const showHeading = useMemo(() => createHeading(), []);
    const colour = useWorldRead((world) => {
        const player = findController(world, entity);
        return isPlayer(player)
            ? readMarketColour(world, readPlayerId(player))
            : "#00798c";
    });
    const ring = useRef<Mesh>(null);
    const plateRef = useRef<Group>(null);
    const band = useMemo(
        () => (local ? createMarketRing(colour) : null),
        [local, colour],
    );
    useLayoutEffect(() => () => band?.dispose(), [band]);
    const carrier = useMemo(
        () => ({
            tray: createTray(),
            held: new Matrix4(),
            hat: new Matrix4(),
            colour: new Color(),
            hasPose: false,
            arrivals: createCrateArrivals(),
        }),
        [],
    );
    useLayoutEffect(() => {
        carrier.colour.set(colour);
    }, [carrier, colour]);
    useLayoutEffect(() => {
        carriers.set(entity, carrier);
        return () => {
            carriers.delete(entity);
            trackGrip(entity, null);
        };
    }, [carrier, carriers, entity]);
    useAfterPose(entity, (posed, seconds) => {
        if (ring.current) {
            posed.root.readWorldPosition(ring.current.position);
            ring.current.visible = true;
        }
        if (plateRef.current) {
            posed.root.readWorldPosition(plateRef.current.position);
            plateRef.current.visible = true;
        }
        const still = posed.isCut || reduced;
        growIslander(posed);
        steadyBody(posed, showHeading, { seconds, cut: still });
        leanIslander(posed, {
            world,
            market,
            entity,
            players,
            people,
            lean,
            seconds,
            reduced,
        });
        const head = posed.bone("Head");
        carrier.hasPose =
            !!head &&
            carrier.tray.advance(posed, {
                feet: posed.root.readWorldPosition(feet),
                yaw: readYaw(posed.root.readWorldRotation(facing)) + lean.twist,
                lean: lean.offset,
                seconds,
                loaded: !!readField(entity, MarketLoadTrait, "goods"),
                still,
            });
        if (!head) return;
        liftChin(posed);
        head.readWorldMatrix(carrier.hat);
    });
    return band ? (
        <>
            <mesh
                ref={ring}
                name="local-player-ring"
                geometry={band}
                visible={false}
            >
                <meshBasicMaterial
                    vertexColors
                    toneMapped={false}
                    fog={false}
                />
            </mesh>
            {players.length > 1 && (
                <LocalPlate ref={plateRef} entity={entity} />
            )}
        </>
    ) : null;
}

export function MarketCrates() {
    const characters = useQuery(MarketLoadTrait);
    const self = useCharacter();
    const market = useQueryFirst(MarketTrait);
    const reduced = useSettings(isMotionReduced);
    const carriers = useMemo(() => new Map<Entity, Carrier>(), []);
    const trimRef = useRef<InstancedMesh>(null);
    const boxRef = useRef<InstancedMesh>(null);
    const goodsRef = useRef(new Map<MarketProduct, InstancedMesh>());
    const reveal = useRef(unfoldSeconds);
    const previousSlots = useRef<number | undefined>(undefined);
    useEvent(MarketMovedEvent, ({ record, tick }) => {
        if (reduced) return;
        const moment = {
            tick: readTickIndex(tick),
            seconds: performance.now() / 1000,
        };
        // A new tree can give a pair to everyone standing beside the buyer.
        if (record.action === MarketAction.Build) {
            for (const carrier of carriers.values())
                carrier.arrivals.move(record, moment);
        } else if (record.character !== null) {
            const carrier = carriers.get(record.character);
            const delay = carrier?.arrivals.move(record, moment);
            const state = market && readTrait(market, MarketTrait);
            if (!carrier || !state) return;
            const at = readHandoff(record, readDisplayCapacity(state));
            if (!at) return;
            if (delay === undefined) carrier.tray.give(at);
            else carrier.tray.catch(at, delay);
        }
    });
    useFrame((_, delta) => {
        const hats = trimRef.current;
        const boxes = boxRef.current;
        if (!hats || !boxes) return;
        const seconds = performance.now() / 1000;
        const slots = market && readField(market, MarketTrait, "slots");
        const upgraded = slots === 5;
        // Later hut upgrades share the basket's Build event.
        if (upgraded && previousSlots.current === 3) reveal.current = 0;
        previousSlots.current = slots;
        boxes.geometry = upgraded ? large : normal;
        reveal.current = reduced
            ? unfoldSeconds
            : Math.min(unfoldSeconds, reveal.current + delta);
        const progress = reveal.current / unfoldSeconds;
        const lift =
            progress < 1 ? Math.sin(Math.PI * progress) * (1 - progress) : 0;
        rim.setRGB(1 + lift * 2, 1 + lift * 1.7, 1 + lift);

        hats.count = boxes.count = 0;
        for (const batch of goodsRef.current.values()) batch.count = 0;
        for (const [entity, carrier] of carriers) {
            if (!carrier.hasPose) continue;
            hats.setColorAt(hats.count, carrier.colour);
            hats.setMatrixAt(hats.count++, carrier.hat);
            const goods = readField(entity, MarketLoadTrait, "goods");
            // The last good leaves after the load reads empty.
            const isGripped = !!goods || carrier.tray.isHeld();
            const basket = isGripped ? carrier.held : stowed;
            basket.copy(carrier.tray.matrix);
            if (lift > 0) {
                // Pivot a full tray at the palms. An empty one swells off
                // the back to show all five wells.
                const scale = 1 + lift * (goods ? 0.26 : 0.68);
                item.makeScale(scale, 1, scale).setPosition(
                    0,
                    goods ? 0 : lift * 0.5,
                    (scale - 1) * (goods ? 0.52 : 0.71),
                );
                basket.multiply(item);
            }
            if (isGripped) trackGrip(entity, basket);
            boxes.setColorAt(boxes.count, rim);
            boxes.setMatrixAt(boxes.count++, basket);
            if (!goods) continue;
            for (let index = 0; index < goods.length; index++) {
                if (!reduced && carrier.arrivals.isFlying(index, seconds))
                    continue;
                const product = productsByLetter.get(goods[index]);
                const batch = product && goodsRef.current.get(product);
                if (!product || !batch) continue;
                const [x, y, z] = readCrateSlot(index);
                const { lift: rest, scale } = heldGoods[product];
                const { foot, squash: softness } = crateGoods[product];
                const isPop = product === MarketProduct.Pop;
                const squash = reduced
                    ? 0
                    : softness *
                      readSquash(carrier.arrivals.readSettle(index, seconds));
                const { elements } = basket;
                item.makeRotationY(
                    isPop
                        ? readPopYaw(basket) -
                              Math.atan2(elements[8], elements[10])
                        : 0,
                )
                    .scale(
                        size.set(
                            scale * (1 + squash * 0.5),
                            scale * (1 - squash),
                            scale * (1 + squash * 0.5),
                        ),
                    )
                    // The foot stays on the floor of its well.
                    .setPosition(x, y + rest - foot * scale * squash, z)
                    .premultiply(basket);
                batch.setMatrixAt(batch.count++, item);
            }
        }
        hats.instanceMatrix.needsUpdate = true;
        if (hats.instanceColor) hats.instanceColor.needsUpdate = true;
        boxes.instanceMatrix.needsUpdate = true;
        if (boxes.instanceColor) boxes.instanceColor.needsUpdate = true;
        for (const batch of goodsRef.current.values())
            batch.instanceMatrix.needsUpdate = true;
    });
    const count = Math.max(4, characters.length);
    return (
        <>
            {characters.map((entity) => (
                <Grip
                    local={entity === self}
                    key={entity.id()}
                    entity={entity}
                    carriers={carriers}
                />
            ))}
            <instancedMesh
                ref={trimRef}
                name="hat-trims"
                args={[trim, woodworkMaterial, count]}
                frustumCulled={false}
            />
            <instancedMesh
                ref={boxRef}
                name="crates"
                args={[normal, woodworkMaterial, count]}
                frustumCulled={false}
            />
            {products.map((product) => (
                <instancedMesh
                    key={product}
                    ref={(mesh) => {
                        if (mesh) goodsRef.current.set(product, mesh);
                        else goodsRef.current.delete(product);
                    }}
                    name={crateGoods[product].batch}
                    args={[
                        crateGoods[product].geometry,
                        woodworkMaterial,
                        count * 5,
                    ]}
                    frustumCulled={false}
                />
            ))}
        </>
    );
}
