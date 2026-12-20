import { useLoading } from "@spawnite/engine";
import { useEffect } from "react";
import { RailTab, useRailTab } from "../../lobby/homeRail";
import { bodySlot, products } from "../../products";
import {
    BodyFile,
    readBodyFile,
    retryFailedFiles,
    usePreviewFile,
} from "../carPreview/bodyFiles";
import { readKeyBody } from "../../views/car/carBodies";
import { isCarBodyKey } from "../carPreview/showroomLook";
import { useCarShopSource } from "../carShop/source";
import { notInDeck } from "../carShop/words";

/** Says when the worn skin's file is missing, while the player drives the
 *  stock car. Each return Home, from a match or another page, asks for the
 *  file once more. */
export function WornCarNotice({ show }: { show: (text: string) => void }) {
    const worn = useCarShopSource().equipped(bodySlot);
    const key = worn !== null && isCarBodyKey(worn) ? worn : "stock";
    const isHome = useRailTab((state) => state.tab) === RailTab.Home;
    const isMissing = usePreviewFile(key) === BodyFile.Failed;
    useEffect(() => {
        if (isHome) retryFailedFiles();
    }, [isHome]);
    // The loading screen would hide the words until they were gone.
    const isCovered = useLoading((state) => state.covered);
    useEffect(() => {
        if (!isMissing || isCovered || key === "stock") return;
        // The read just asked for may still bring the skin.
        if (readBodyFile(readKeyBody(key)) !== BodyFile.Failed) return;
        show(notInDeck.wornFailed(products[key].name));
    }, [isCovered, isMissing, key, show]);
    return null;
}
