import { useLoadingHold, useQueryFirst } from "@spawnite/engine";
import { ArenaTrait } from "../../arena/arena";

/** Holds the loading screen until the room's arena record arrives. A page
 *  welcomed before the room's first step has no record, so the court's
 *  views draw nothing and their models have not started: with no hold the
 *  screen lifts on an empty scene, and the match's count draws over
 *  black. Once the record is in, the models hold the screen as files in
 *  flight.
 *
 *  No limit: play cannot start without the court, so a record that never
 *  comes leaves the screen up, where the engine's stall offers Retry
 *  after 20 s with no progress and a lost link shows its own problem. */
export function CourtLoadHold() {
    const record = useQueryFirst(ArenaTrait);
    useLoadingHold("the court's arena record", record === undefined);
    return null;
}
