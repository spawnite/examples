import { ModelView } from "@spawnite/engine";

/** The stall's front shelf, from its middle in metres at the stall's 1.8
 *  scale: the model's shelf stands 0.32 up at its front edge. */
const shelfHeight = 0.57;
const shelfForward = 0.6;
/** The baskets along the shelf, and their scale: the library's basket is
 *  0.9 m across, half of it fits two on the shelf. */
const basketAcross: readonly number[] = [-0.42, 0.42];
const basketScale = 0.5;
/** The heap's height in the basket, and its scale over a basket's mouth. */
const heapHeight = 0.28;
const heapScale = 1.8;

/** The fruit stand's wares: two baskets heaped with limes on its front
 *  shelf, so the stall reads as one that buys and sells fruit. */
export function FruitStandGoods() {
    return basketAcross.map((across) => (
        <group key={across} position={[across, shelfHeight, shelfForward]}>
            <group scale={basketScale}>
                <ModelView name="fruit-basket" />
            </group>
            <group position-y={heapHeight} scale={heapScale}>
                <ModelView name="lime-heaped" />
            </group>
        </group>
    ));
}
