import {
    CoverClearing,
    cylinder,
    Entity,
    Interact,
    InteractPrompt,
    useWorld,
    useWorldRead,
    Views,
    type Position,
} from "@spawnite/engine";
import { useMemo } from "react";
import {
    farmPressPromptClass,
    kitPressReach,
    readFarmPromptHeight,
} from "./prompt";
import { measureStump, shapeStump } from "../kits/diorama-village";
import { createMeshBuilder } from "../kits/diorama-village/meshes";
import { KitMesh, KitStillContext } from "../kits/diorama-village/kitMesh";
import { guideTones } from "./guideTones";
import { AxePulledTrait, AxeStumpTrait } from "./gladeGoals";
import { SpriteHighlight } from "./SpriteHighlight";
import { axe } from "../kits/diorama-village/painters/tools";
import { FarmTool, isAxeInStump, readToolPull } from "./toolPull";
import { PulledTool, StumpCut, TuggedTool } from "./PulledTool";

//  The kit's axe card turned a quarter clockwise: its blade's edge, which
//  faces right on the card, points down into the stump's top, and the
//  handle rises up and left from it, so the axe reads as one to pull out.
//  ponytail: one upright card, edge-on when the camera turns a quarter;
//  a modelled axe, or a card that turns to the camera, would lift it.

/** The card's metres across, the kit's 16 texels a metre. */
const cardSize = 1;

/** Where the blade's middle sits on the turned card: 11.5 texels from its
 *  left edge, and how deep the blade sinks below the stump's top, 5 of
 *  its 6 texels' rows showing above the cut less than half. */
const bladeAcross = 11.5 / 16;
const bladeSunk = 0.3;

/** The stump and its axe drawn a third again as large as a meadow stump,
 *  a chopping block that reads at the farm's camera over the cover. */
const scale = 1.35;

/** The axe against its stump: a fifth smaller, so the handle does not
 *  tower over the block. */
const axeScale = 0.8;

//  The card faces south-west and leans back, so the glade's low western
//  sun and its sky light it from the farm's camera, which looks north.
/** The card's turn, in radians: toward the west, and its top back. */
const cardTurn = [-0.3, -Math.PI / 4, 0] as const;

/** The grass parted round the stump, so its foot and the handle stand
 *  clear of the cover. */
const clearing = { radius: 1.1, falloff: 0.35 } as const;

function shapeAxeCard() {
    const builder = createMeshBuilder();
    const left = -bladeAcross * cardSize;
    const right = left + cardSize;
    const bottom = -bladeSunk;
    const top = bottom + cardSize;
    //  Corners 0 to 3 take the card's (0, 0), (1, 0), (1, 1) and (0, 1):
    //  the card's bottom left shows at the top left, so it turns a quarter
    //  clockwise.
    builder.addQuad(axe, {
        corners: [
            [left, top, 0],
            [left, bottom, 0],
            [right, bottom, 0],
            [right, top, 0],
        ],
        from: [0, 0],
        to: [cardSize, cardSize],
    });
    return builder.build();
}

//  The traits live with the glade's goals, which the guide reads without
//  this file's views.
export { AxePulledTrait, AxeStumpTrait };

/** The press while the axe stands in the stump. */
function AxeCall() {
    return (
        <>
            <Interact prompt="Pull out" radius={kitPressReach} />
            <InteractPrompt
                className={farmPressPromptClass}
                promptHeight={readFarmPromptHeight(kitPressReach)}
            />
        </>
    );
}

/** The axe's card, over the stump while it stands in it. */
function StumpAndAxe({ seed }: Pick<AxeInStumpProps, "seed">) {
    const world = useWorld();
    const isPulled = !useWorldRead(() => isAxeInStump(world));
    const isPulling = useWorldRead(() => !!readToolPull(world, FarmTool.Axe));
    const stump = useMemo(() => shapeStump(seed), [seed]);
    const card = useMemo(() => shapeAxeCard(), []);
    const measured = measureStump(seed);
    return (
        <>
            {!isPulled && !isPulling && <AxeCall />}
            <Views>
                <group scale={scale}>
                    {stump.map(({ texture, geometry }) => (
                        <KitMesh
                            key={texture.name}
                            texture={texture}
                            geometry={geometry}
                        />
                    ))}
                    {!isPulled && (
                        //  It leaves at the pull, so it casts live.
                        <KitStillContext value={false}>
                            <group
                                position={[0, measured.height, 0]}
                                rotation={cardTurn}
                                scale={axeScale}
                            >
                                <TuggedTool tool={FarmTool.Axe}>
                                    <SpriteHighlight
                                        tone={guideTones.everyday.colour}
                                    >
                                        {card.map(({ texture, geometry }) => (
                                            <KitMesh
                                                key={texture.name}
                                                texture={texture}
                                                geometry={geometry}
                                                cutout
                                            />
                                        ))}
                                    </SpriteHighlight>
                                </TuggedTool>
                            </group>
                        </KitStillContext>
                    )}
                    {isPulled && (
                        //  It shows at the pull, so it draws live.
                        <KitStillContext value={false}>
                            <group position={[0, measured.height, 0]}>
                                <StumpCut turnRadians={cardTurn[1]} />
                            </group>
                        </KitStillContext>
                    )}
                </group>
            </Views>
        </>
    );
}

/** What `AxeInStump` takes: the stump's foot on the ground and the seed
 *  its shape is drawn from. */
export interface AxeInStumpProps {
    position: Position;
    seed: number;
}

const axeTraits = [AxeStumpTrait];

/** A stump with the kit's axe sunk in its top, its handle standing up at
 *  an angle and rimmed as one to press, a press that pulls it out, the
 *  grass parted round it, and a collider round the stump. The guide's
 *  marker stands over it as over every goal. */
export function AxeInStump({ position, seed }: AxeInStumpProps) {
    const measured = measureStump(seed);
    const radius = measured.radius * scale;
    const height = measured.height * scale;
    const card = useMemo(() => shapeAxeCard(), []);
    return (
        <>
            <CoverClearing center={[position[0], position[2]]} {...clearing} />
            {/*  At the world's own place: the axe leaves the stump's frame
                 for the character's. */}
            <Views>
                <PulledTool
                    tool={FarmTool.Axe}
                    position={position}
                    top={height}
                    standScale={scale * axeScale}
                    standTurn={[...cardTurn]}
                    seed={seed}
                    card={card}
                />
            </Views>
            <Entity
                name="Axe in the stump"
                position={position}
                traits={axeTraits}
                collider={{
                    shape: cylinder({ radius, height }),
                    offset: [0, height / 2, 0],
                }}
            >
                <StumpAndAxe seed={seed} />
            </Entity>
        </>
    );
}
