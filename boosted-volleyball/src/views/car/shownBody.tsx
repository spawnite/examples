import { useLoading, useLoadingHold } from "@spawnite/engine";
import {
    BodyFile,
    BodyFileReader,
    readBodyFile,
    useBodyFile,
} from "../../hud/carPreview/bodyFiles";
import { carBody, type CarBody } from "./carBodies";

//  A driver keeps the skin they wear whatever becomes of its file. A file
//  that is late or missing stops no game: their car draws as the stock car
//  until it lands, with the stock car's own effects.

/** How long the loading screen waits for a worn skin. */
const openingWaitSeconds = 10;

const isShown = (worn: CarBody, file: BodyFile) =>
    worn === carBody || file === BodyFile.Ready;

/** The body a car draws for the one its driver wears. */
export function readShownBody(worn: CarBody): CarBody {
    return isShown(worn, readBodyFile(worn)) ? worn : carBody;
}

/** `readShownBody`, kept current in a car's view, which also mounts
 *  `ShownBodyFile`. */
export function useShownBody(worn: CarBody): CarBody {
    const file = useBodyFile(worn);
    const isHere = isShown(worn, file);
    // Under the loading screen a slow skin is worth a short wait, so no car
    // changes in front of the player. A hold later would keep the Garage shut.
    const isCovered = useLoading((state) => state.covered);
    useLoadingHold(
        "a car's skin",
        isCovered && !isHere && file === BodyFile.Loading,
        { limitSeconds: openingWaitSeconds },
    );
    return isHere ? worn : carBody;
}

/** Reads the file of a worn skin. */
export function ShownBodyFile({ worn }: { worn: CarBody }) {
    return worn === carBody ? null : <BodyFileReader key={worn} body={worn} />;
}
