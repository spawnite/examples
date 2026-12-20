//  A knocked-out member's mark on the compass and in the world: the party
//  row's own badge, a white medical cross on a disc in the HUD's red, so
//  the row, the strip and the world mark read as one, as Fortnite marks a
//  downed teammate with one icon in its squad list and over the body (from
//  memory). Drawn in a 24 unit box; a marker scales it to its size.

/** The badge's cross, the party row's `Downed` icon's. */
const crossPath = "M10 6.5h4v3.5h3.5v4H14v3.5h-4V14H6.5v-4H10Z";

/** The class a knocked-out member's marks take: the HUD's red. */
export const knockedOutClass = "text-(--hud-danger)";

/** The badge in a `size` unit box, with a ring that pulses out from it
 *  where `isPulsing` holds. */
export function KnockedOutBadge({
    size,
    isPulsing = false,
}: {
    size: number;
    isPulsing?: boolean;
}) {
    return (
        <g transform={`scale(${size / 24})`}>
            {isPulsing && (
                <circle
                    cx={12}
                    cy={12}
                    r={11}
                    className="knocked-out-pulse"
                    style={{
                        fill: "none",
                        stroke: "currentColor",
                        strokeWidth: 2.5,
                    }}
                />
            )}
            <circle
                cx={12}
                cy={12}
                r={11}
                style={{
                    fill: "currentColor",
                    stroke: "#0b0c0a",
                    strokeWidth: 1.5,
                }}
            />
            <path d={crossPath} style={{ fill: "#fff" }} />
        </g>
    );
}
