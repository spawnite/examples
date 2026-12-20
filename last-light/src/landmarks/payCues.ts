import { NoticeTone } from "../hud/Notice";
import { holdfastCoin, pickup, sledCoin } from "@spawnite/assets/sounds";
import { PayTier } from "./pay";

interface PayCue {
    tone: NoticeTone;
    sound: string;
    burst: { count: number; scale: number };
}

/** The Pine and the chests share each tier's sound and tone. */
export const tierCues: Readonly<Record<PayTier, PayCue>> = {
    [PayTier.Floor]: {
        tone: NoticeTone.Plain,
        sound: pickup,
        burst: { count: 6, scale: 0.6 },
    },
    [PayTier.Draw]: {
        tone: NoticeTone.Find,
        sound: holdfastCoin,
        burst: { count: 12, scale: 0.8 },
    },
    [PayTier.Hoard]: {
        tone: NoticeTone.Hoard,
        sound: sledCoin,
        burst: { count: 20, scale: 1 },
    },
};
