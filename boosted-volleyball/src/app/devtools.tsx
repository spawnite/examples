import { Devtools } from "@spawnite/devtools";
import { ballDevtools } from "../devtools/ballDevtools";
import { CarShopProof } from "../hud/carShop/proof/CarShopProof";
import { carShopProofDevtools } from "../hud/carShop/proof/proofDevtools";
import { carDevtools } from "../devtools/carDevtools";
import { practiceDevtools } from "../devtools/practiceDevtools";
import { privateDevtools } from "../devtools/privateDevtools";
import { rulesDevtools } from "../devtools/rulesDevtools";
import { setDevtools } from "../devtools/setDevtools";
import { soundDevtools } from "../devtools/soundDevtools";
import { proofDevtools } from "../hud/proof/proofDevtools";

//  The engine loads this module only on a page granted the devtools (the
//  dev server, or the game's creator on a built page), so a player never
//  downloads it.

//  Each area's panels and actions, from its own file.
const seams = [
    practiceDevtools,
    ballDevtools,
    setDevtools,
    rulesDevtools,
    soundDevtools,
    privateDevtools,
    carShopProofDevtools,
    //  The proof route draws in development alone, as Court mounts it, so
    //  its actions come with it.
    ...(import.meta.env?.DEV ? [proofDevtools] : []),
    //  A proof's skin holds on the dev server alone, as carBodyDev reads it.
    ...(import.meta.env?.DEV ? [carDevtools] : []),
];
const panels = seams.flatMap((seam) => seam.panels);
const playtestActions = seams.flatMap((seam) => seam.playtestActions);

export default function CourtDevtools() {
    return (
        <>
            <Devtools panels={panels} playtestActions={playtestActions} />
            <CarShopProof />
        </>
    );
}
