import { Text } from "@spawnite/engine";
import type { Plate } from "../../lobby/plates";
import { EmblemSize } from "../rank/emblemTier";
import { RankEmblem } from "../rank/RankEmblem";

/** A plate's line, the tier's small emblem before the tier and the
 *  state, or nothing where it has neither. */
export function PlateLine({ plate }: { plate: Plate }) {
    if (!plate.line && !plate.emblem) return null;
    return (
        <Text className="ss-plate-line">
            {plate.emblem ? (
                <RankEmblem
                    tier={plate.emblem}
                    size={EmblemSize.Small}
                    className="ss-plate-emblem"
                />
            ) : null}
            {plate.line}
        </Text>
    );
}
