import { useMemo } from "react";
import { plateWords } from "../../lobby/homeContent";
import { readHomeColumn } from "../../lobby/homeModes";
import { readAbsentMember, type HomeModel } from "../../lobby/useHome";
import { useProofState } from "./proofState";

//  The live home with two members in another room, for the proof state
//  `home-party-away`, so the sand and the strip draw them beside the
//  page's own car. Development only: a deployed page reads no proof.

/** `home`, or under `home-party-away` the same with two away members. */
export function useProofHome(home: HomeModel): HomeModel {
    const state = useProofState();
    const isAway = import.meta.env?.DEV === true && state === "home-party-away";
    return useMemo(
        () =>
            !isAway
                ? home
                : {
                      ...home,
                      //  The column waits for them as it would for real.
                      column: readHomeColumn({
                          ...home.facts,
                          partySize: home.facts.partySize + 2,
                          awayName: "Bo",
                          isAwayElsewhere: true,
                      }),
                      members: [
                          ...home.members,
                          readAbsentMember("proof-bo", "Bo", false),
                          readAbsentMember(
                              "proof-cy",
                              plateWords.partyMember,
                              false,
                          ),
                      ],
                  },
        [home, isAway],
    );
}
