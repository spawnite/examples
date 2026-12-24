import {
    ClipSlot,
    UpperBodyClipTrait,
    playClip,
    readField,
    stopClip,
    type AuthoritativeStep,
    type Entity,
} from "@spawnite/engine/core";
import { MarketLoadTrait } from "../market";

const brace = "carry-crate";

export function holdMarketLoad(step: AuthoritativeStep, character: Entity) {
    const hasGoods = !!readField(character, MarketLoadTrait, "goods");
    const isBraced = readField(character, UpperBodyClipTrait, "name") === brace;
    if (hasGoods && !isBraced)
        playClip(step, character, brace, {
            slot: ClipSlot.UpperBody,
            hold: true,
        });
    else if (!hasGoods && isBraced)
        stopClip(step, character, { slot: ClipSlot.UpperBody });
}
