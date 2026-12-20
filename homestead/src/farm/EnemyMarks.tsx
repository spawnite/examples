import { MapEntityMarker, useQuery } from "@spawnite/engine";
import { DownedTrait, Not } from "@spawnite/engine/core";
import { EnemyTrait } from "../combat/enemyGroups";
import { HayknotTrait, HayknotVariant } from "../combat/hayknots";

/** The marks' sides in pixels at any zoom: a dot read on a phone's 112 px
 *  map, and the boss's skull, which needs more to be told from one. */
const dotSize = 11;
const skullSize = 17;

/** How much larger the opened map draws them. */
const openedScale = 1.4;

//  The cream ring keeps the red apart from the grass for an eye that
//  cannot tell red from green.
/** A dot on the map for each enemy standing, gone as it falls, and a skull
 *  for the boss. A training dummy carries no `EnemyTrait`, so it has none.
 *  `isOpened` draws them larger, for the map a player opens. */
export function EnemyMarks({ isOpened = false }: { isOpened?: boolean }) {
    const scale = isOpened ? openedScale : 1;
    return useQuery(EnemyTrait, Not(DownedTrait)).map((enemy) => {
        const isBoss =
            enemy.get(HayknotTrait)?.variant === HayknotVariant.ScarecrowBoss;
        return (
            <MapEntityMarker
                key={enemy.id()}
                entity={enemy}
                name={isBoss ? "Boss" : "Enemy"}
                size={(isBoss ? skullSize : dotSize) * scale}
            >
                <g transform={`scale(${scale})`}>
                    {isBoss ? <SkullMark /> : <DotMark />}
                </g>
            </MapEntityMarker>
        );
    });
}

const DotMark = () => (
    <>
        <circle cx={5.5} cy={5.5} r={5.5} fill="#2a1a10" />
        <circle cx={5.5} cy={5.5} r={4.5} fill="#fff1cf" />
        <circle cx={5.5} cy={5.5} r={3} fill="#e8402a" />
    </>
);

/** A skull on the dots' red, in whole pixels, so it stays crisp on a small
 *  map. */
const SkullMark = () => (
    <>
        <circle cx={8.5} cy={8.5} r={8.5} fill="#2a1a10" />
        <circle cx={8.5} cy={8.5} r={7.5} fill="#e8402a" />
        <path
            d="M6 3h5v1h1v1h1v4h-1v1h-1v3h-5v-3h-1v-1h-1v-4h1v-1h1z"
            fill="#fff1cf"
        />
        <path
            d="M5 6h2v2h-2zM10 6h2v2h-2zM8 9h1v1h-1zM7 11h1v2h-1zM9 11h1v2h-1z"
            fill="#2a1a10"
        />
    </>
);
