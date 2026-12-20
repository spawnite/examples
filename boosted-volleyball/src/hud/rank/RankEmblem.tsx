import { Image } from "@spawnite/engine";
import { EmblemSize, readEmblemPath, type EmblemName } from "./emblemTier";

export interface RankEmblemProps {
    tier: EmblemName;
    /** The full picture by default, the small drawing at a line's height. */
    size?: EmblemSize;
    className?: string;
}

/** The emblem for `tier`, sized by its class. It decorates: the words
 *  beside it name the rank. */
export function RankEmblem({ tier, size, className }: RankEmblemProps) {
    return (
        <Image
            src={readEmblemPath(tier, size)}
            label=""
            className={className}
        />
    );
}
