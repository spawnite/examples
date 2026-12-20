import { farmPromptClass, touchTargetClass } from "./prompt";

//  The ui kit's disabled look fades a plain tap whole, to 45%, and over
//  a bright lane its words then cannot be read. A shop's or the forge's
//  card the player cannot afford yet keeps its plate whole, as the crop
//  sign's cards do, and reads unlit by its rim and its key alone.
/** The plate of a counter's offer card, such as a shop's upgrade or the
 *  forge's tool, lit with a gold rim while the player can take it. */
export const readOfferCardClass = (isReady: boolean) =>
    `${farmPromptClass} ${touchTargetClass} opacity-100! min-w-44 items-stretch px-2 py-1.5 text-left ${isReady ? "border-[#ffe08a] ring-2 ring-[#ffe08a]/60" : ""}`;
