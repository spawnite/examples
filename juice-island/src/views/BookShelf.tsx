import {
    ModelView,
    useEntity,
    useTrait,
    Views,
    type ModelMaterial,
} from "@spawnite/engine";
import { MeshStandardMaterial } from "three";
import {
    BookSet,
    bookSlots,
    BottleBookTrait,
    type BookSlot,
} from "../juice/bottleBook";
import { TapSquash } from "./tapSquash";
import { TapKind } from "../controls/tap";

//  The bottle book's shelf: a stall of three wooden steps under a striped
//  awning over the back half, one step per set front to back, each slot's
//  bottle in plain glass once sold or a dark silhouette of it until then,
//  the Orchard set's sign behind the top step, the Blends set's cup at its
//  east end and the Golden set's bowl at its west end. The steps' heights
//  and depths are models/bottle-shelf.py's.

/** Each step's top above the sand and its middle, metres south of the
 *  shelf's middle, front step first. */
const steps: [height: number, south: number][] = [
    [0.32, 0.34],
    [0.6, 0],
    [0.88, -0.34],
];
const stepOfSet: Record<BookSet, number> = {
    [BookSet.Orchard]: 0,
    [BookSet.Blends]: 1,
    [BookSet.Golden]: 2,
};
/** Metres between two slots on a step, closer as a step fills, so five
 *  stand between its side boards with the awards at the top step's ends. */
const slotSpread = (count: number) => Math.min(0.55, 1.5 / count);
/** The awards' distance east and west of the top step's middle. */
const awardSpread = 0.85;
/** A shelf bottle against a carried one, so it reads from the camera
 *  above. */
const bottleScale = 1.2;

const silhouette = new MeshStandardMaterial({
    color: "#3a2c22",
    roughness: 1,
});
/** An empty slot's bottle: its shape, in one dark tone. */
const wearSilhouette: ModelMaterial = () => silhouette;

interface ShelfBottle {
    slot: BookSlot;
    position: [x: number, y: number, z: number];
}

const shelfBottles: ShelfBottle[] = Object.values(BookSet).flatMap((set) => {
    const slots = bookSlots.filter((slot) => slot.set === set);
    const [height, south] = steps[stepOfSet[set]];
    const spread = slotSpread(slots.length);
    return slots.map((slot, index) => ({
        slot,
        position: [(index - (slots.length - 1) / 2) * spread, height, south],
    }));
});

export function BookShelf() {
    const book = useTrait(useEntity(), BottleBookTrait);
    const isFilled = (key: string) =>
        book?.filled.some((fill) => fill.slot === key) ?? false;
    const isAwarded = (set: BookSet) =>
        book?.awarded.some((award) => award.set === set) ?? false;
    return (
        <Views>
            <TapSquash kind={TapKind.Book} index={0} foot={[0, 0, 0]}>
                <ModelView name="bottle-shelf" />
                {shelfBottles.map(({ slot, position }) => (
                    <group
                        key={slot.key}
                        position={position}
                        scale={bottleScale}
                    >
                        <ModelView
                            name={slot.model}
                            material={
                                isFilled(slot.key) ? undefined : wearSilhouette
                            }
                        />
                    </group>
                ))}
                {isAwarded(BookSet.Orchard) && (
                    <group position={[0, 0, -0.62]}>
                        <ModelView name="bottle-book-sign" />
                    </group>
                )}
                {isAwarded(BookSet.Blends) && (
                    <group position={[awardSpread, steps[2][0], steps[2][1]]}>
                        <ModelView name="bottle-book-cup" />
                    </group>
                )}
                {isAwarded(BookSet.Golden) && (
                    <group position={[-awardSpread, steps[2][0], steps[2][1]]}>
                        <ModelView name="bottle-book-bowl" />
                    </group>
                )}
            </TapSquash>
        </Views>
    );
}
