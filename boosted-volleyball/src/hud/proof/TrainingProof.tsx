import { useMemo } from "react";
import {
    readHomeColumn,
    readLearnPress,
    type HomeFacts,
} from "../../lobby/homeModes";
import { HomePage } from "../../lobby/homePage";
import { RailTab } from "../../lobby/homeRail";
import { HomeLink, type HomeModel } from "../../lobby/useHome";
import { DrillKind } from "../../practice/drills";
import { Onboarding } from "../../practice/progress";
import { HomeScreen } from "../home/HomeScreen";
import type { RailScreenProps } from "../home/railScreens";
import { TrainingFrame } from "../practice/TrainingPage";
import { readTrainingTiles } from "../practice/trainingTiles";
import type { TrainingProofState } from "./proofState";

//  The Training page in each state, development only: the live home's
//  frame with the page held apart from its store, and the tiles from a
//  fixture where the live page reads the room and the player's progress.

interface TrainingProofFacts {
    /** The party's size, the local player leading it unless `isMember`. */
    partySize: number;
    isMember?: boolean;
    lastDrill?: DrillKind | null;
    isNewPlayer?: boolean;
}

const trainingStates: Record<TrainingProofState, TrainingProofFacts> = {
    "training-solo": { partySize: 1 },
    //  Each member can start any activity.
    "training-party": { partySize: 2 },
    "training-member": { partySize: 2, isMember: true },
    //  A player who has not finished the lesson lands on Learn to play.
    "training-first-visit": { partySize: 1, isNewPlayer: true },
    //  Back from the court: the pack last played takes the focus.
    "training-return": { partySize: 1, lastDrill: DrillKind.Dig },
};

const noop = () => undefined;

/** The home's model for a Training state: Jamie, connected and idle. */
function readTrainingProofHome(facts: TrainingProofFacts): HomeModel {
    const homeFacts: HomeFacts = {
        partySize: facts.partySize,
        isLeader: !facts.isMember,
        leaderName: facts.isMember ? "Ada" : "Jamie",
        isConnected: true,
        hasQueueService: true,
        isSearching: false,
        canCancelSearch: false,
        awayName: null,
        searchWaitSeconds: 0,
        rankedBlockedSeconds: 0,
        rank: { kind: "placed", label: "Gold II" },
        onboarding: facts.isNewPlayer ? Onboarding.Skipped : Onboarding.Done,
    };
    return {
        facts: homeFacts,
        link: HomeLink.Connected,
        column: readHomeColumn(homeFacts),
        strip: null,
        members: [],
        invite: null,
        isFirstRunShown: false,
        learnPress: readLearnPress(homeFacts),
        endNotice: null,
        endPlay: null,
        notice: null,
        pressMode: noop,
        press: noop,
    };
}

/** The same Training page for every member of the party. */
export function TrainingProof({ state }: { state: TrainingProofState }) {
    const facts = trainingStates[state];
    const home = useMemo(() => readTrainingProofHome(facts), [facts]);
    const Training = useMemo(() => {
        const isPartyOfMany = facts.partySize > 1;
        const tiles = readTrainingTiles({
            isLeader: !facts.isMember,
            learnRefusal: null,
            isCourseStarting: false,
            lastDrill: facts.lastDrill ?? null,
            isNewPlayer: facts.isNewPlayer ?? false,
            isPartyOfMany,
        });
        return function TrainingFixture({ onBack }: RailScreenProps) {
            return (
                <TrainingFrame
                    home={home}
                    tiles={tiles}
                    onPick={noop}
                    onBack={onBack}
                    notice={null}
                />
            );
        };
    }, [facts, home]);
    return (
        <HomeScreen
            home={home}
            tab={RailTab.Home}
            page={HomePage.Training}
            training={Training}
        />
    );
}
