import type { Position } from "@spawnite/engine";
import { addItem } from "@spawnite/engine/inventory";
import {
    createQuery,
    defineEvent,
    defineTrait,
    emitEvent,
    InteractedEvent,
    readEach,
    readEvents,
    readGameSeconds,
    readSecondsSince,
    setTrait,
    TransformTrait,
    WhenAbsent,
    type AuthoritativeStep,
    type Entity,
} from "@spawnite/engine/core";
import { FieldAct, TreeFruitTrait } from "../kits/diorama-village";
import { readVillagePropPosition } from "../maps/villagePlaces";
import { FarmItem } from "./items";
import { isActing, playFieldAct } from "./plot";

//  Stardew Valley's fruit tree grows a fruit a day up to three, picked
//  all at once; Animal Crossing's bears three, shaken down together, and
//  regrows them in three days; Hay Day's apple tree gives every 16 hours.
//  Here a press picks the whole crown, and the tree bears again a day of
//  the farm's 20-minute clock later. Both numbers are proposed, for the
//  maintainer's call.
/** The orchard's numbers: the fruit a bearing tree holds, and the seconds
 *  a bare tree takes to bear again. */
export const orchardRules = {
    fruit: 3,
    regrowSeconds: 1200,
};

/** The fruit an orchard tree bears. */
export type OrchardFruit = FarmItem.Apple | FarmItem.Pear;

/** One tree of the orchard: the fruit it bears, and its foot and seed,
 *  where village.json stands it, which lay its crown's fruit. */
export interface OrchardSpot {
    item: OrchardFruit;
    position: Position;
    seed: number;
}

/** The orchard's four trees, in their fenced ground, where village.json's
 *  `orchard-*` trees stand. */
export const orchardSpots: readonly OrchardSpot[] = (
    [
        { item: FarmItem.Apple, name: "orchard-apple-north", seed: 73 },
        { item: FarmItem.Pear, name: "orchard-pear-north", seed: 74 },
        { item: FarmItem.Pear, name: "orchard-pear-south", seed: 75 },
        { item: FarmItem.Apple, name: "orchard-apple-south", seed: 76 },
    ] satisfies (Omit<OrchardSpot, "position"> & { name: string })[]
).map(({ name, ...spot }) => ({
    ...spot,
    position: readVillagePropPosition(name, "tree"),
}));

/** On an orchard tree's press: the fruit it bears, the fruit on it now,
 *  and the game seconds it stood bare from, while it does. */
export const OrchardTrait = defineTrait("orchard", {
    item: FarmItem.Apple,
    fruit: orchardRules.fruit,
    bareAtSeconds: null as number | null,
});

/** A pick at an orchard tree: the fruit and how many, the fruit a full
 *  bag left on the tree, and who pressed. */
export const OrchardPickedEvent = defineEvent(
    "orchardPicked",
    () => ({
        item: FarmItem.Apple,
        picked: 0,
        left: 0,
        by: null as Entity | null,
    }),
    { entities: { by: WhenAbsent.Null } },
);

/** Answers each press at a bearing orchard tree: its fruit into the
 *  presser's bag, as much as the bag takes, and the tree bare once it
 *  holds none. */
export function takeOrchardPresses(step: AuthoritativeStep) {
    for (const { entity, record } of readEvents(step, InteractedEvent)) {
        const presser = record.by;
        const tree = entity?.get(OrchardTrait);
        if (!entity || !tree || !presser || tree.fruit === 0) continue;
        if (isActing(step.world, presser)) continue;
        const picked = addItem(step, presser, {
            item: tree.item,
            count: tree.fruit,
        });
        if (picked === 0) continue;
        const left = tree.fruit - picked;
        setTrait(step, entity, OrchardTrait, {
            fruit: left,
            bareAtSeconds: left === 0 ? readGameSeconds(step) : null,
        });
        //  A reach into the crown: the kit's hand-over, arm out.
        playFieldAct(step, presser, entity, FieldAct.HandOver);
        emitEvent(
            step,
            OrchardPickedEvent,
            { item: tree.item, picked, left, by: presser },
            { entity },
        );
    }
}

const orchards = createQuery(OrchardTrait);

/** Bears each bare tree's fruit again once its seconds have run. */
export function regrowOrchard(step: AuthoritativeStep) {
    readEach(step.world, orchards, ([{ bareAtSeconds }], tree) => {
        if (
            bareAtSeconds !== null &&
            readSecondsSince(step, bareAtSeconds) >= orchardRules.regrowSeconds
        )
            setTrait(step, tree, OrchardTrait, {
                fruit: orchardRules.fruit,
                bareAtSeconds: null,
            });
    });
}

const fruitTrees = createQuery(TreeFruitTrait, TransformTrait);

/** Shows on each orchard tree's crown the share of its fruit it holds:
 *  the map's tree standing where the press stands. */
export function showOrchardFruit(step: AuthoritativeStep) {
    readEach(step.world, orchards, ([{ fruit }], press) => {
        const at = press.get(TransformTrait)?.position;
        if (!at) return;
        const share = fruit / orchardRules.fruit;
        readEach(step.world, fruitTrees, ([shown, { position }], tree) => {
            if (
                Math.abs(position.x - at.x) < 0.01 &&
                Math.abs(position.z - at.z) < 0.01 &&
                shown.share !== share
            )
                setTrait(step, tree, TreeFruitTrait, { share });
        });
    });
}
