import { readFile } from "node:fs/promises";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import {
    MarketProduct,
    MarketRole,
    MarketStage,
    type MarketPerson,
} from "../../../src/market/market";
import {
    createPassenger,
    readOutfit,
} from "../../../src/market/stand/passenger";
import { createVisit, type Visit } from "../../../src/market/stand/standFrame";

export const shopper: MarketPerson = {
    kind: MarketRole.Shopper,
    isFirst: false,
    stage: MarketStage.Wait,
    number: 1,
    product: MarketProduct.Lime,
    count: 0,
    wanted: 2,
    x: -15.5,
    z: -3,
    targetX: -15.5,
    targetZ: -3,
};

/** Dress a person in their own rig from the shipped files. */
export async function arrive(person: MarketPerson): Promise<Visit> {
    const model = readOutfit(person);
    const file = await readFile(
        `${import.meta.dirname}/../../../public/assets/${model}.glb`,
    );
    const rig = await new GLTFLoader()
        .setMeshoptDecoder(MeshoptDecoder)
        .parseAsync(Uint8Array.from(file).buffer, "");
    return createVisit(createPassenger(rig, person), person);
}
