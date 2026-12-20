import {
    Gap,
    Row,
    Text,
    TransformTrait,
    useCharacter,
    useWorldRead,
} from "@spawnite/engine";
import { nameBand, readBand } from "../gathering/bands";

//  The top bar's depth tag: the depth of the Deep the local player stands
//  in, small in the bar's right column opposite the level, for as long as
//  they stand there. The crossing's line, `DeepLine`, names a depth for a few
//  seconds; this tag keeps it readable at a glance after, beside the
//  compass and the day's line where the eye already goes. Nothing shows
//  inside the line.

/** The depth's name in the day row while the local player stands past
 *  the line, or nothing. */
export function DepthTag() {
    const character = useCharacter();
    const name = useWorldRead(() => {
        const at = character?.get(TransformTrait)?.position;
        return at ? nameBand(readBand(at.x, at.z)) : null;
    });
    if (name === null) return null;
    return (
        <Row
            gap={Gap.None}
            role="status"
            aria-label="Your depth in the Deep"
            className="ll-top-tag ll-top-deep"
        >
            <Text>{name}</Text>
        </Row>
    );
}
