import { backSack } from "../farm/painters";
import { paintTextureImage } from "../kits/diorama-village";

let sackImage: string | undefined;

/** The bag's sack, painted once: the trading sheet's bag row and a done
 *  trade's "You got" both open with it. */
export const readSackImage = () => (sackImage ??= paintTextureImage(backSack));
