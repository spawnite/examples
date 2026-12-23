import { plotColumns, plotRows, type PlotState } from "../../plot";

//  Stardew Valley's and Hay Day's maps show a field as its soil, apart
//  from the grass: a field the player worked as dark furrowed earth, and
//  one still to dig as dry ground. The crop's own mark stands over it.

/** A plot as the map reads it: its place key and its cycle's state. */
export interface MapPlot {
    at: string;
    state: PlotState;
}

/** A plot's cells, a metre each, about its middle. */
const left = -plotColumns / 2;
const top = -plotRows / 2;

/** `plots` as soil on the map, in their own metres: a worked plot tilled
 *  with a furrow between each row, an untilled one dry, and nothing for a
 *  patch still wild, which is grass. */
export function MapFields({ plots }: { plots: readonly MapPlot[] }) {
    return plots.map(({ at, state }) => {
        if (state === "wild") return null;
        const [x, z] = at.split(",").map(Number);
        const isTilled = state !== "fallow";
        return (
            <g
                key={at}
                data-map-field={isTilled ? "tilled" : "fallow"}
                //  A pixel's outline on the minimap too, as MapRoof's.
                className="[&_*]:[vector-effect:non-scaling-stroke]"
                transform={`translate(${x} ${z})`}
            >
                <rect
                    x={left}
                    y={top}
                    width={plotColumns}
                    height={plotRows}
                    fill={isTilled ? "#6b4426" : "#b39466"}
                    stroke="#3a2412"
                    strokeWidth={1.5}
                />
                {isTilled &&
                    Array.from({ length: plotRows - 1 }, (_, row) => (
                        <line
                            key={row}
                            x1={left}
                            x2={-left}
                            y1={top + row + 1}
                            y2={top + row + 1}
                            stroke="#43280f"
                            strokeWidth={1}
                        />
                    ))}
            </g>
        );
    });
}
