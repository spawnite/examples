/** The HUD's top band, in HUD units, a pixel of a 1080-row screen: the
 *  gap over the top centre's plates, `--ss-top` in `kit.css`, and the
 *  match's score block, its plates and the touch counters' row under
 *  them. The practice bar fits within it. The ball's arrow
 *  stays under it. */
export const hudTopBandUnits = 22 + 74 + 4 + 30;

/** Half the centre tile, gap and one score plate in match.css, in HUD units. */
const scoreHalfWidth = 58 / 2 + 4 + 116;

export function readScoreHalfWidthShare(rows: number) {
    return scoreHalfWidth * readUnitShare(rows);
}

/** The HUD stops shrinking at three quarters of a pixel per unit, as
 *  `--ss-unit` does in kit.css. */
function readUnitShare(rows: number) {
    return Math.max(1 / 1080, 0.75 / rows);
}

export function readTopBandShare(rows: number, gapUnits = 0) {
    return (hudTopBandUnits + gapUnits) * readUnitShare(rows);
}
