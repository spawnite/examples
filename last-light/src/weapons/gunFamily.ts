/** What a weapon is drawn and handled as: its model, its holds, its clips,
 *  its sounds and its key. A refit keeps its family, so the double action
 *  draws as the start revolver's top-break, and every long gun as the one
 *  rifle. Each value is the id of the weapon its clips were keyed for,
 *  which names its clips' files and its holds. */
export enum GunFamily {
    Revolver = "revolver",
    Rifle = "blackwood-rifle",
}
