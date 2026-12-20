import { Image, Text } from "@spawnite/engine";
import type { CSSProperties } from "react";
import {
    RankTier,
    describeRankBadge,
    divisionNames,
    type RankBadge as Badge,
} from "../../lobby/rankDisplay";
import { EmblemSize, readEmblemPath } from "./emblemTier";

//  A tier's badge where a rank stands beside a name or a line: the tier's
//  sun emblem, and the paint its bars and rows take.

/** Each tier's paint, the main colour of its emblem's frame. */
export const tierPaints: Record<RankTier, string> = {
    [RankTier.Unavailable]: "rgb(242 244 248 / 30%)",
    [RankTier.Unranked]: "rgb(242 244 248 / 62%)",
    [RankTier.Bronze]: "#d08a52",
    [RankTier.Silver]: "#c9d3de",
    [RankTier.Gold]: "#f0b847",
    [RankTier.Platinum]: "#8fe3ea",
    [RankTier.Diamond]: "#5a9bff",
    [RankTier.Ace]: "#b07cff",
    [RankTier.Champion]: "#ffe6a8",
};

/** A tier's paint for a style sheet, as `--ss-tier`, which the steps,
 *  the ladder's rows and the results' rank lines read. */
export function readTierStyle(
    tier: RankTier,
): CSSProperties & Record<"--ss-tier", string> {
    return { "--ss-tier": tierPaints[tier] };
}

/** The tier's sun for `badge`, sized by its class: the small drawing by
 *  default, the full picture at `EmblemSize.Large`. Null draws nothing, as
 *  a leaver's or a bot's row shows no badge. `isNamed` names the whole
 *  rank for a screen reader and sets the division's numeral beside the
 *  emblem, where nothing else on the row says it. Beside a name an unranked
 *  player shows nothing too: the night at a row's height reads as an
 *  empty ring. */
export function RankBadge({
    badge,
    size = EmblemSize.Small,
    className = "",
    isNamed = false,
}: {
    badge: Badge | null;
    size?: EmblemSize;
    className?: string;
    isNamed?: boolean;
}) {
    if (
        !badge ||
        badge.tier === RankTier.Unavailable ||
        (isNamed && badge.tier === RankTier.Unranked)
    )
        return null;
    const name = isNamed ? (describeRankBadge(badge) ?? "") : "";
    return (
        <Text
            className={`ss-rank-badge ${className}`.trimEnd()}
            style={isNamed ? readTierStyle(badge.tier) : undefined}
        >
            <Image src={readEmblemPath(badge.tier, size)} label={name} />
            {isNamed && badge.division !== null ? (
                <Text className="ss-rank-division" aria-hidden="true">
                    {divisionNames[badge.division - 1]}
                </Text>
            ) : null}
        </Text>
    );
}
