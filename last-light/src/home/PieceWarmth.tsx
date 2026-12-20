import { InCanvas, WarmCopies } from "@spawnite/engine";
import type { PropsWithChildren } from "react";
import { TownFootings } from "./GroundFoot";
import { HomeView } from "./HomeView";
import { HomePiece } from "./pieces";
import { listDrawnPlaces, pieceModels } from "./PieceViews";
import { HomeStoreyFills } from "./StoreyFills";
import { HomeStandsNotice } from "./HomeStandsNotice";

//  The hammer's preview draws a piece in its own material, so a piece's
//  own materials first draw when it is placed. Their programs then build
//  off the frame, as three's `compileAsync` builds them, and a kiln's body
//  showed a few frames after its coal bed and footing, which other pieces
//  had already built. Unity's `ShaderVariantCollection.WarmUp` and
//  Unreal's PSO precaching build them ahead of use the same way.

/** `piece`'s models in their own materials, once for each draw and
 *  facing that changes what they wear. */
export function PieceWarmModels({ piece }: { piece: HomePiece }) {
    const Models = pieceModels[piece];
    return listDrawnPlaces(piece).map((place) => (
        <Models
            key={place ? `${place.variant} ${place.x}` : "only"}
            place={place}
        />
    ));
}

/** Each home piece's models, hidden, so their programs are built while
 *  the page loads and a placed piece draws whole on its first frame. */
export function HomePieceWarmCopies() {
    return (
        <WarmCopies>
            {Object.values(HomePiece).map((piece) => (
                <PieceWarmModels key={piece} piece={piece} />
            ))}
        </WarmCopies>
    );
}

/** The home plugin's view, round the canvas: the hammer's tool, the dawn
 *  line, and the pieces' warm copies drawn into the canvas. */
export function HomeViews({ children }: PropsWithChildren) {
    return (
        <HomeView>
            {children}
            <HomeStandsNotice />
            <InCanvas>
                <HomePieceWarmCopies />
                <TownFootings />
                <HomeStoreyFills />
            </InCanvas>
        </HomeView>
    );
}
