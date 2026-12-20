import {
    defineBehaviour,
    Entity,
    RunContext,
    useBehaviour,
    useEntity,
    useTrait,
    useWorldRead,
    Views,
    type Entity as EntityHandle,
    type Position,
} from "@spawnite/engine";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { FallingFence, type FenceRun } from "./FallingFence";
import { farm } from "./farm.plugin";
import {
    isFarmHeld,
    PatchSignTrait,
    PatchTrait,
    plotColumns,
    plotRows,
} from "./plot";
import { PriceSign } from "./PriceSign";
import { FarmPlot, plotFenceMargin } from "./FarmPlot";

export const PatchBehaviour = defineBehaviour({
    name: "patch",
    trait: PatchTrait,
    plugin: farm().name,
    runsOn: RunContext.Server,
    source: "src/farm/OvergrownPatch.tsx",
    description:
        "A locked plot: overgrown land behind a broken fence, which opens into a plot at a press of its sign for its price.",
});

/** The metres of wild ground round the plot inside the fence. */
const margin = plotFenceMargin;
export const patchWidth = plotColumns + margin * 2;
export const patchDepth = plotRows + margin * 2;

//  A low fence round the patch with gaps a character walks through, its
//  posts leaning: the reference's fence, broken. Each side is two or three
//  runs, the path's side the most broken.
/** The fence's runs round a patch whose gate side is east or west. */
function layFence(gateEast: boolean): Pick<FenceRun, "from" | "to">[] {
    const [x, z] = [patchWidth / 2, patchDepth / 2];
    const gate = gateEast ? x : -x;
    const back = -gate;
    return [
        { from: [-x, -z], to: [-1.2, -z] },
        { from: [0.6, -z], to: [x, -z] },
        { from: [-x, z], to: [-2.4, z] },
        { from: [-0.8, z], to: [x - 1.6, z] },
        { from: [back, -z], to: [back, -0.2] },
        { from: [back, 1], to: [back, z] },
        { from: [gate, -z], to: [gate, -z + 1.1] },
        { from: [gate, z - 1.2], to: [gate, z] },
    ];
}

/** The locked plots' low fence: one rail, a post a metre. */
export const patchFenceFields = {
    height: 0.8,
    spacing: 1,
    startPost: true,
    railCount: 1,
} as const;

/** The patch's broken fence, each run falling outward as the patch
 *  opens. */
function PatchFence({ gateEast }: { gateEast: boolean }) {
    const entity = useEntity();
    const isOpen = useTrait(entity, PatchTrait)?.open ?? false;
    const runs = useMemo(
        () =>
            layFence(gateEast).map(({ from, to }): FenceRun => ({
                from,
                to,
                //  Past the run's middle from the patch's, so it falls
                //  away from the plot.
                toward: [from[0] + to[0], from[1] + to[1]],
            })),
        [gateEast],
    );
    return (
        <FallingFence runs={runs} fields={patchFenceFields} isDown={isOpen} />
    );
}

interface PatchStateProps extends Pick<
    OvergrownPatchProps,
    "children" | "price"
> {
    gateEast: boolean;
    /** Hands the patch's entity up, for its sign. */
    onEntity: (entity: EntityHandle) => void;
}

function PatchState({ gateEast, price, children, onEntity }: PatchStateProps) {
    const isAccepted = useBehaviour(PatchBehaviour, {
        width: patchWidth,
        depth: patchDepth,
        price,
    });
    const entity = useEntity();
    useEffect(() => onEntity(entity), [entity, onEntity]);
    const isOpen = useTrait(entity, PatchTrait)?.open ?? false;
    return isAccepted ? (
        <>
            <Views>
                <PatchFence gateEast={gateEast} />
            </Views>
            {isOpen && children}
        </>
    ) : null;
}

/** What `OvergrownPatch` takes. */
export interface OvergrownPatchProps {
    /** The patch's name, which its plot takes. */
    name: string;
    /** The middle of the patch and of the plot it opens into. */
    position: Position;
    /** The coins a press at its sign pays to open it. */
    price: number;
    /** Its gate on its east side, toward a path there; west without it. */
    gateEast?: boolean;
    /** What it opens into instead of a plot, such as a woodlot's spots,
     *  placed from its middle and mounted once it opens. */
    children?: ReactNode;
}

/** Metres the sign stands out from the fence on its gate side. */
const signOffset = 0.25;

/** The locked plot's sign at its gate: its price on its board, and a
 *  press that buys the plot. Gone once the plot opens, and while the
 *  farm's enemies hold it. */
function PatchSign({
    patch,
    position,
    price,
}: {
    patch: EntityHandle;
    position: Position;
    price: number;
}) {
    const isOpen = useTrait(patch, PatchTrait)?.open ?? false;
    //  Stands only once the farm is clear, as the plots open then.
    const isHeld = useWorldRead(isFarmHeld);
    if (isOpen || isHeld) return null;
    return (
        <Entity
            name="patch sign"
            position={position}
            traits={[PatchSignTrait({ patch })]}
        >
            <PriceSign word="Buy" price={price} />
        </Entity>
    );
}

//  Hay Day's and Township's locked land stands fenced and overgrown with
//  its price on a sign, and opens at one tap.
/** A locked plot: wild ground behind a low broken fence, with a sign at
 *  its gate that shows its price, which opens into a plot at a press of
 *  the sign, or into what it holds. */
export function OvergrownPatch({
    name,
    position,
    price,
    gateEast = false,
    children,
}: OvergrownPatchProps) {
    const [x, y, z] = position;
    const [patch, setPatch] = useState<EntityHandle | null>(null);
    const gateX = (gateEast ? 1 : -1) * (patchWidth / 2 + signOffset);
    return (
        <>
            <Entity name={`patch ${name}`} position={position}>
                <PatchState
                    gateEast={gateEast}
                    price={price}
                    onEntity={setPatch}
                >
                    {children}
                </PatchState>
            </Entity>
            {patch && (
                <PatchSign
                    patch={patch}
                    position={[x + gateX, y, z + patchDepth / 2 - 1.6]}
                    price={price}
                />
            )}
            {!children && <FarmPlot name={name} position={position} fenced />}
        </>
    );
}
