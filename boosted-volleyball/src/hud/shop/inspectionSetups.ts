import type { ProductKey } from "@spawnite/engine";
import {
    apexGtShopSetup,
    nightTideShopSetup,
    createStudioSetup,
    type ShowroomSetup,
} from "../carPreview/showroomSetup";

export const inspectionSetups: Readonly<Record<ProductKey, ShowroomSetup>> = {
    nightTide: nightTideShopSetup,
    predator: apexGtShopSetup,
    pearlBloom: {
        ...createStudioSetup("#ff78ae"),
        isEffect: true,
        yawDegrees: 0,
        pitchDegrees: 9,
        height: 4.36,
        fieldOfViewDegrees: 40,
    },
};
