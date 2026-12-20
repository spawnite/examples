import {
    CoverClearing,
    Entity,
    Interact,
    InteractPrompt,
    useWorld,
    useWorldRead,
    Views,
    type Position,
} from "@spawnite/engine";
import type { Vector3Tuple } from "three";
import { useMemo } from "react";
import {
    farmPressPromptClass,
    kitPressReach,
    readFarmPromptHeight,
} from "./prompt";
import { createMeshBuilder } from "../kits/diorama-village/meshes";
import { KitMesh, KitStillContext } from "../kits/diorama-village/kitMesh";
import { fenceProportions } from "../kits/diorama-village";
import { hoe } from "../kits/diorama-village/painters/tools";
import { meadowPosition } from "../maps/farmPlaces";
import { patchDepth, patchWidth } from "./OvergrownPatch";
import { guideTones } from "./guideTones";
import { HoeStandTrait, isHoeTaken } from "./hoe";
import { SpriteHighlight } from "./SpriteHighlight";
import { isFarmCleared } from "./areas";
import { FarmTool, isHoeStanding, readToolPull } from "./toolPull";
import { PulledTool, TuggedTool } from "./PulledTool";

//  The kit's hoe card turned a quarter clockwise, as the glade's axe is:
//  its blade, turned left at the handle's foot, rests on the soil, and the
//  handle rises up and left from it to lean on the meadow fence's corner
//  post, a hoe set by at the end of a day's work.
//  ponytail: one upright card, edge-on when the camera turns a quarter,
//  as the axe's is; a card that turns to the camera would lift both.

/** The card's metres across, the kit's 16 texels a metre. */
const cardSize = 1;

/** Where the blade meets the soil on the turned card: its middle, 5
 *  texels from its left edge, and how deep the card sinks, its blade's
 *  edge at the soil, so the blade shows. */
const plateAcross = 5 / 16;
const plateSunk = 1 / 16;

//  The card faces south-west, as the glade's axe does, so the farm's low
//  western sun lights it from the camera, which looks north.
/** The card's turn toward the west, and its lean in its own plane, top
 *  to the west, in radians. */
const cardYawRadians = -Math.PI / 4;
const cardLeanRadians = 0.25;
const cardTurn: Vector3Tuple = [0, cardYawRadians, cardLeanRadians];

/** The handle's top left on the card, from the plate: the outline's
 *  corner left of the top row's two texels, its farthest point west once
 *  the card leans. */
const handleTop = [-3 / 16, 13 / 16] as const;

//  The corner's two runs lean under 0.05 radians across themselves, which
//  moves the post's east face under 0.04 m at the handle's height.
/** The meadow patch fence's north-east corner post, by the path: the
 *  middle of its east face, which the handle's top touches. */
const postFace = [
    meadowPosition[0] + patchWidth / 2 + fenceProportions.post / 2,
    meadowPosition[2] - patchDepth / 2,
] as const;

/** Where the hoe's plate meets the soil: back from the post's face along
 *  the card by the handle top's reach once it leans, so the handle rests
 *  on the post. */
export const hoePosition: Position = (() => {
    const [across, up] = handleTop;
    const reach =
        across * Math.cos(cardLeanRadians) - up * Math.sin(cardLeanRadians);
    return [
        postFace[0] - reach * Math.cos(cardYawRadians),
        meadowPosition[1],
        postFace[1] + reach * Math.sin(cardYawRadians),
    ];
})();

/** The grass parted round the hoe, so its plate and handle stand clear of
 *  the cover. */
const clearing = { radius: 0.8, falloff: 0.3 } as const;

function shapeHoeCard() {
    const builder = createMeshBuilder();
    const left = -plateAcross * cardSize;
    const right = left + cardSize;
    const bottom = -plateSunk;
    const top = bottom + cardSize;
    //  Corners 0 to 3 take the card's (0, 0), (1, 0), (1, 1) and (0, 1):
    //  the card's bottom left shows at the top left, so it turns a quarter
    //  clockwise.
    builder.addQuad(hoe, {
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

/** The pull's press, once the farm's enemies all fall. */
function HoeCall() {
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

/** What `HoeInSoil` takes: the hoe's card, shared with its pull. */
interface HoeInSoilProps {
    card: ReturnType<typeof shapeHoeCard>;
}

/** The hoe's card in the soil while it stands there, rimmed and pressed
 *  only once the farm is clear, so no press plate stands where a press
 *  does nothing. */
function HoeInSoil({ card }: HoeInSoilProps) {
    const world = useWorld();
    const isStanding = useWorldRead(() => isHoeStanding(world));
    const isPulling = useWorldRead(() => !!readToolPull(world, FarmTool.Hoe));
    const isCleared = useWorldRead(() => isFarmCleared(world));
    if (!isStanding) return null;
    const meshes = card.map(({ texture, geometry }) => (
        <KitMesh
            key={texture.name}
            texture={texture}
            geometry={geometry}
            cutout
        />
    ));
    return (
        <>
            {isCleared && !isPulling && <HoeCall />}
            <Views>
                {/*  It leaves at the pull, so it casts live. */}
                <KitStillContext value={false}>
                    <group rotation={cardTurn}>
                        <TuggedTool tool={FarmTool.Hoe}>
                            {isCleared ? (
                                <SpriteHighlight
                                    tone={guideTones.everyday.colour}
                                >
                                    {meshes}
                                </SpriteHighlight>
                            ) : (
                                meshes
                            )}
                        </TuggedTool>
                    </group>
                </KitStillContext>
            </Views>
        </>
    );
}

/** What `HoeByPlot` takes: where its plate meets the ground. */
export interface HoeByPlotProps {
    position: Position;
}

const hoeTraits = [HoeStandTrait];

/** The farm's hoe leaning on the meadow fence by the home plot, rimmed as
 *  one to press, which a press takes once the farm's areas are clear, as
 *  the glade's axe comes out of its stump. Taking it opens farming. The
 *  guide's marker stands over it as over every goal. */
export function HoeByPlot({ position }: HoeByPlotProps) {
    const world = useWorld();
    const card = useMemo(() => shapeHoeCard(), []);
    //  The pull reads the stand's place to its end, so the stand stays
    //  until then, and a farm that has its hoe holds none.
    const isStanding = useWorldRead(
        () => !isHoeTaken(world) || !!readToolPull(world, FarmTool.Hoe),
    );
    return (
        <>
            <CoverClearing center={[position[0], position[2]]} {...clearing} />
            {/*  At the world's own place: the hoe leaves the soil's frame
                 for the character's. */}
            <Views>
                <PulledTool
                    tool={FarmTool.Hoe}
                    position={position}
                    top={0}
                    standScale={1}
                    standTurn={cardTurn}
                    seed={41}
                    card={card}
                />
            </Views>
            {isStanding && (
                <Entity
                    name="Hoe by the plot"
                    position={position}
                    traits={hoeTraits}
                >
                    <HoeInSoil card={card} />
                </Entity>
            )}
        </>
    );
}
