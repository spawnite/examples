import { hasUpgradeButton, readDisplayCapacity } from "../hut";
import { Suspense, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import {
    readModel,
    sine,
    readTrait,
    readTickIndex,
    readUnixSeconds,
    useEvent,
    useModel,
    useQuery,
    useSettings,
    useScreenInsets,
    isMotionReduced,
    useWorld,
    type Entity,
} from "@spawnite/engine";
import type { BufferGeometry, Mesh } from "three";
import { woodworkMaterial } from "../../views/woodwork";
import {
    ferryHull,
    ferryRollSpeed,
    marketSites,
    marketSpots,
    type MarketSpot,
} from "../layout";
import {
    MarketMovedEvent,
    MarketProduct,
    MarketPersonTrait,
    MarketSite,
    MarketTrait,
    isBuilt,
    type MarketPerson,
} from "../market";
import { createStallGrowth, grow, growthSeconds } from "../grove/growth";
import { useMarket } from "../useMarket";
import { standFoot } from "./anchors";
import {
    createPier,
    createFerry,
    createCounter,
    createDisplay,
} from "./fixtures";
import { MarketGuidance } from "../guidance/MarketGuidance";
import { createOrders } from "./orders";
import { findPlannedStall, planMaterial, planOrder } from "./plan";
import { createPassenger, readOutfit, readUpcomingOutfits } from "./passenger";
import { productDisplays, products } from "../products";
import { createProps } from "./props";
import { createVisit, drawFrame } from "./standFrame";
import { createTransfers } from "./transfers";

interface FixtureProps {
    spot: MarketSpot;
    open: boolean;
    planned?: boolean;
    geometry: BufferGeometry;
    reduced: boolean;
}

function Fixture({ spot, open, planned, geometry, reduced }: FixtureProps) {
    const ref = useRef<Mesh>(null);
    const ageSecondsRef = useRef(open ? growthSeconds : 0);
    useFrame((_, deltaSeconds) => {
        const mesh = ref.current;
        if (!mesh || ageSecondsRef.current >= growthSeconds) return;
        ageSecondsRef.current = reduced
            ? growthSeconds
            : ageSecondsRef.current + deltaSeconds;
        grow(mesh, ageSecondsRef.current);
    });
    if (planned)
        return (
            <mesh
                name="planned stall"
                position={standFoot(spot)}
                geometry={geometry}
                material={planMaterial}
                renderOrder={planOrder}
            />
        );
    if (!open) return null;
    return (
        <mesh
            ref={ref}
            position={standFoot(spot)}
            geometry={geometry}
            material={woodworkMaterial}
            receiveShadow
        />
    );
}

interface DisplayProps extends Pick<
    FixtureProps,
    "open" | "planned" | "reduced"
> {
    product: MarketProduct;
    capacity: number;
}

function Display({ product, capacity, open, planned, reduced }: DisplayProps) {
    const geometry = useMemo(
        () => createDisplay({ product, capacity }),
        [product, capacity],
    );
    useEffect(() => () => geometry.dispose(), [geometry]);
    return (
        <Fixture
            geometry={geometry}
            spot={marketSites[productDisplays[product].site]}
            open={open}
            planned={planned}
            reduced={reduced}
        />
    );
}

type Visits = Map<Entity, ReturnType<typeof createVisit>>;
interface PersonProps {
    entity: Entity;
    person: MarketPerson;
    visits: Visits;
}

function Person({ entity, person, visits }: PersonProps) {
    const model = useModel(readModel(readOutfit(person)));
    const initialRef = useRef(person);
    const rig = useMemo(
        () => createPassenger(model, initialRef.current),
        [model],
    );
    useLayoutEffect(() => {
        visits.set(entity, createVisit(rig, initialRef.current));
        return () => {
            visits.delete(entity);
            rig.dispose();
        };
    }, [entity, visits, rig]);
    return <primitive object={rig.body} />;
}

interface CrowdProps {
    orders: ReturnType<typeof createOrders>;
}

function Crowd({ orders }: CrowdProps) {
    const world = useWorld();
    const people = useQuery(MarketPersonTrait);
    const insets = useScreenInsets();
    const [island] = useQuery(MarketTrait);
    const clock = useThree((state) => state.clock);
    const reduced = useSettings(isMotionReduced);
    const props = useMemo(() => createProps(), []);
    const transfers = useMemo(() => createTransfers(), []);
    const readGrowth = useMemo(() => createStallGrowth(), []);
    const visits = useMemo<Visits>(() => new Map(), []);
    const visible = useMemo<ReturnType<typeof createVisit>[]>(() => [], []);
    useEffect(() => () => props.dispose(), [props]);
    useEvent(MarketMovedEvent, ({ record, tick }) => {
        if (!reduced)
            transfers.move(
                { ...record, tick: readTickIndex(tick) },
                clock.elapsedTime,
            );
    });
    useFrame(({ camera, size }, deltaSeconds) => {
        const market = island && readTrait(island, MarketTrait);
        if (!market) return;
        visible.length = 0;
        for (const [entity, visit] of visits) {
            const person = readTrait(entity, MarketPersonTrait);
            if (person) {
                visit.person = person;
                visible.push(visit);
            }
        }
        drawFrame({
            market,
            props,
            transfers,
            visits: visible,
            deltaSeconds,
            nowSeconds: clock.elapsedTime,
            unixSeconds: readUnixSeconds(world),
            reduced,
            readGrowth,
            marks: {
                orders,
                camera,
                width: size.width,
                height: size.height,
                insets,
                hasUpgrade: hasUpgradeButton(market),
            },
        });
    });
    return (
        <>
            {people.map((entity) => {
                const person = readTrait(entity, MarketPersonTrait);
                return (
                    person && (
                        <Suspense key={entity.id()} fallback={null}>
                            <Person
                                entity={entity}
                                person={person}
                                visits={visits}
                            />
                        </Suspense>
                    )
                );
            })}
            <primitive object={props.group} />
            <primitive object={orders.mesh} />
        </>
    );
}

function Waterfront() {
    const pier = useMemo(() => createPier(), []);
    const ferry = useMemo(() => createFerry(), []);
    const boatRef = useRef<Mesh>(null);
    const reduced = useSettings(isMotionReduced);
    useFrame(({ clock }) => {
        if (!boatRef.current) return;
        const wave = reduced ? 0 : sine(clock.elapsedTime * ferryRollSpeed);
        boatRef.current.position.y = 0.025 * wave;
        boatRef.current.rotation.z = 0.026 * wave;
    });
    const [x, z] = ferryHull;
    return (
        <>
            <mesh geometry={pier} material={woodworkMaterial} receiveShadow />
            <mesh
                ref={boatRef}
                geometry={ferry}
                material={woodworkMaterial}
                position={[x, 0, z]}
                receiveShadow
            />
        </>
    );
}

export function MarketStand() {
    const market = useMarket();
    const started = market?.started ?? false;
    const built = market?.built ?? 0;
    useEffect(() => {
        for (const outfit of readUpcomingOutfits({ started, built }))
            useModel.preload(readModel(outfit));
    }, [started, built]);
    const reduced = useSettings(isMotionReduced);
    const orders = useMemo(() => createOrders(), []);
    useEffect(() => () => orders.dispose(), [orders]);
    const counter = useMemo(() => createCounter(), []);
    if (!market) return null;
    const capacity = readDisplayCapacity(market);
    const plan = findPlannedStall(market);
    return (
        <>
            <Waterfront />
            <Fixture
                geometry={counter}
                spot={marketSpots.till}
                open={isBuilt(market, MarketSite.Till)}
                planned={plan === MarketSite.Till}
                reduced={reduced}
            />
            {products.map((product) => {
                const { site, stock } = productDisplays[product];
                return (
                    <Display
                        key={product}
                        product={product}
                        capacity={Math.max(market[stock], capacity)}
                        open={isBuilt(market, site)}
                        planned={plan === site}
                        reduced={reduced}
                    />
                );
            })}
            {/* Fit requests first so the price respects this frame's buyers. */}
            <Crowd orders={orders} />
            <MarketGuidance requests={orders.requests} />
        </>
    );
}
