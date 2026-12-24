import { useFrame } from "@react-three/fiber";
import {
    isMotionReduced,
    useEvent,
    useSettings,
    useWorld,
} from "@spawnite/engine";
import {
    memo,
    useEffect,
    useMemo,
    useRef,
    useState,
    type RefObject,
} from "react";
import { MathUtils, type Group, type InstancedMesh } from "three";
import { readIslandGround, useIslandSurface } from "../../views/islandGround";
import { ScatterBatches, type Scatter } from "../../views/scatter";
import { woodworkMaterial } from "../../views/woodwork";
import {
    isBuilt,
    type Market,
    MarketAction,
    marketFactor,
    MarketMovedEvent,
    MarketProduct,
    pickerNumber,
    MarketSite,
} from "../market";
import { readTreeCapacity, trees, type Tree } from "../goods";
import { useMarket } from "../useMarket";
import { fruitSpots, treeBase } from "./anchors";
import { createTree } from "./crown";
import { FruitTrays } from "./FruitTrays";
import { createOrangeTree } from "./orangeCrown";
import { ripeLime, ripeOrange } from "./ripeFruit";
import {
    readHomeGround,
    readShoreStage,
    readWaveDelay,
    riseSeconds,
    ShoreStage,
} from "../shore";
import { useShoreReveal } from "../useShoreReveal";
import { jumps, lastCoinSeconds, spring } from "./growth";
import { createHarvest } from "./harvest";
import { clearTrayView } from "./trayView";
import { clumpCentres, layMarketRim, layOpenRim, type OpenRim } from "./rim";
import { Workshops } from "./Workshops";
import { PressCycle } from "./PressCycle";
import { createGroveShade, type ShadedMarket } from "./workshopModels";

interface RimProps extends ShadedMarket {
    stage: ShoreStage;
}

const Rim = memo(function Rim({
    built,
    extraBuilt,
    orangeTrees,
    compost,
    stage,
}: RimProps) {
    const world = useWorld();
    useIslandSurface();
    const ground = readIslandGround(world);
    const isHome = stage === ShoreStage.Home;
    const rim = useMemo<OpenRim>(() => {
        const home = readHomeGround(ground);
        if (isHome)
            return {
                kept: clearTrayView(layMarketRim(home), home),
                leaving: new Map(),
                arriving: [],
            };
        const { kept, leaving, arriving } = layOpenRim(ground, home);
        return {
            kept: clearTrayView(kept, home),
            leaving: clearTrayView(leaving, home),
            arriving: arriving.map((clump) => clearTrayView(clump, ground)),
        };
    }, [ground, isHome]);
    const shade = useMemo(
        () =>
            createGroveShade(ground, {
                built,
                extraBuilt,
                orangeTrees,
                compost,
            }),
        [ground, built, extraBuilt, orangeTrees, compost],
    );
    const { secondsRef, isSettled } = useShoreReveal(stage);
    const isOpen = stage === ShoreStage.Open;
    return (
        <>
            <ScatterBatches scatter={rim.kept} />
            {(!isOpen || !isSettled) && (
                <Clump
                    scatter={rim.leaving}
                    readHeight={(seconds) =>
                        isOpen ? 1 - easeAway(seconds) : 1
                    }
                    secondsRef={secondsRef}
                />
            )}
            {rim.arriving.map((scatter, index) => (
                <Clump
                    key={clumpCentres[index].join()}
                    scatter={scatter}
                    readHeight={(seconds) =>
                        isOpen ? growClump(seconds, index) : 0
                    }
                    secondsRef={secondsRef}
                />
            ))}
            {shade && (
                <mesh key={shade.uuid} geometry={shade}>
                    <meshBasicMaterial
                        color="#341b15"
                        vertexColors
                        transparent
                        opacity={0.5}
                        depthWrite={false}
                    />
                </mesh>
            )}
        </>
    );
});

const growSeconds = 0.6;

function easeAway(seconds: number) {
    return MathUtils.smoothstep(seconds, 0, 0.35);
}

// Let the sand rise most of the way before anything grows out of it.
function growClump(seconds: number, index: number) {
    const [x, z] = clumpCentres[index];
    const since = seconds - readWaveDelay(x, z) - riseSeconds * 0.7;
    return spring(MathUtils.clamp(since / growSeconds, 0, 1));
}

interface ClumpProps {
    scatter: Scatter;
    readHeight: (seconds: number) => number;
    secondsRef: RefObject<number>;
}

/** Stones and plants that come out of the ground, or go back into it,
 * together. */
function Clump({ scatter, readHeight, secondsRef }: ClumpProps) {
    const ref = useRef<Group>(null);
    useFrame(() => {
        const group = ref.current;
        if (!group) return;
        const height = readHeight(secondsRef.current);
        group.visible = height > 0.01;
        if (group.visible) group.scale.y = height;
    });
    return (
        <group ref={ref} visible={false}>
            <ScatterBatches scatter={scatter} />
        </group>
    );
}

interface FruitTreeProps {
    tree: Tree;
    market: Market;
}

function growTree(site: MarketSite) {
    const spots = fruitSpots(site === MarketSite.SecondTree);
    switch (site) {
        case MarketSite.OrangeTree:
            return createOrangeTree({ variant: 0, spots });
        case MarketSite.SecondOrangeTree:
            return createOrangeTree({ variant: 1, spots });
        case MarketSite.ThirdOrangeTree:
            return createOrangeTree({ variant: 2, spots });
        default:
            return createTree(site === MarketSite.SecondTree);
    }
}

function FruitTree({ tree: { site, fruit, product }, market }: FruitTreeProps) {
    const groupRef = useRef<Group>(null);
    const meshRef = useRef<InstancedMesh>(null);
    const reduced = useSettings(isMotionReduced);
    const tree = useMemo(() => growTree(site), [site]);
    const harvest = useMemo(() => createHarvest(site), [site]);
    const isOrange = product === MarketProduct.Orange;
    const built = isBuilt(market, site);
    const isBareRef = useRef(!built);
    useEvent(MarketMovedEvent, ({ record }) => {
        if (record.site !== site) return;
        if (record.action === MarketAction.Build) harvest.plant();
        // Fruit lifted out of a tray leaves the branches still.
        if (record.action !== MarketAction.Pick || record.tray) return;
        if (record.helper === pickerNumber) harvest.shake();
        else harvest.pick(record.count);
    });
    useFrame((_, deltaSeconds) => {
        // The tree can reach the page a frame before its Build event.
        if (built && isBareRef.current) harvest.plant();
        isBareRef.current = !built;
        if (groupRef.current && meshRef.current)
            harvest.draw({
                group: groupRef.current,
                mesh: meshRef.current,
                count: market[fruit],
                deltaSeconds,
                reduced,
                ripening: isOrange
                    ? {
                          limit: readTreeCapacity(market),
                          growing: Math.round(2 * marketFactor(market.players)),
                      }
                    : undefined,
            });
    });
    if (!built) return null;
    return (
        <group ref={groupRef} position={treeBase(site)}>
            <mesh geometry={tree} material={woodworkMaterial} receiveShadow />
            <instancedMesh
                ref={meshRef}
                args={[
                    isOrange ? ripeOrange : ripeLime,
                    woodworkMaterial,
                    fruitSpots(false).length,
                ]}
                frustumCulled={false}
            />
        </group>
    );
}

const bare: ShadedMarket = {
    built: 0,
    extraBuilt: false,
    orangeTrees: 0,
    compost: false,
};

/** What stands tall enough to shade the ground. A purchase waits for its
 *  second jump, and a loaded market shades it all at once. */
function useShaded(market: Market | undefined) {
    const { built, extraBuilt, orangeTrees, compost } = market ?? bare;
    const [shaded, setShaded] = useState<ShadedMarket>(bare);
    const isLoadedRef = useRef(false);
    const reduced = useSettings(isMotionReduced);
    const isLoaded = !!market;
    useEffect(() => {
        const shade = () =>
            setShaded({ built, extraBuilt, orangeTrees, compost });
        const waits = isLoadedRef.current && !reduced;
        isLoadedRef.current = isLoaded;
        if (!waits) return shade();
        const timer = setTimeout(
            shade,
            (lastCoinSeconds + jumps[1].atSeconds) * 1000,
        );
        return () => clearTimeout(timer);
    }, [built, extraBuilt, orangeTrees, compost, isLoaded, reduced]);
    return shaded;
}

export function MarketGrove() {
    const market = useMarket();
    const shaded = useShaded(market);
    return (
        <>
            <Rim {...shaded} stage={readShoreStage(market)} />
            {market && (
                <>
                    <Workshops market={market}>
                        <PressCycle market={market} />
                    </Workshops>
                    {trees.map((tree) => (
                        <FruitTree
                            key={tree.site}
                            tree={tree}
                            market={market}
                        />
                    ))}
                    <FruitTrays market={market} />
                </>
            )}
        </>
    );
}
