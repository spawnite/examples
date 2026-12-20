import {
    Modal,
    Panel,
    Slot,
    Text,
    WorldRequestOutcome,
} from "@spawnite/engine";
import { CloseButton } from "../hud/CloseButton";
import { IslandNameForm } from "../hud/IslandNameForm";
import { islandModal } from "../hud/islandModal";
import { SignInButton } from "../hud/SignInButton";
import { nameIsland, useSelfName } from "../hud/islandIdentity";
import { LobbyCaption } from "../hud/SceneCaption";
import { IslandListNotice } from "./IslandListNotice";
import { closeLobby, useLobby } from "./lobbyStore";
import { useCreateIsland } from "./useSail";

//  The lobby's screen over its sea: Close, which goes back to the island
//  the page plays in, Create new's name form, and a line when a Sail or a
//  make was refused, with Sign in where signing in answers it. A sign-in
//  clears the line, and Create new makes the island as the account: the
//  game cannot tell the account's directory from the guest's, so it makes
//  nothing on its own. The islands and their buttons stand on the sea
//  itself, as Boom Beach's map keeps them.

/** The platform's refusal of a guest's trial island while it holds as
 *  many as it keeps, which signing in answers. */
const trialIslandsFull = "trial-worlds-full";

/** The lobby's HUD, while it shows. */
export function LobbyHud() {
    const refusal = useLobby((state) => state.refusal);
    const isSignInOffered = useLobby((state) => state.isSignInOffered);
    const refuse = useLobby((state) => state.refuse);
    return (
        <>
            {/*  The one way back on a public island, which no row lists. */}
            <Panel slot={Slot.TopRight} className="island-hud">
                <Text as="div" className="relative size-[3.4em]">
                    <CloseButton onPress={closeLobby} />
                </Text>
            </Panel>
            {refusal !== null && (
                //  At the foot, over open sea: the top belongs to the first
                //  row's banner, and the corners leave it a narrow column on
                //  a phone held upright.
                <Panel slot={Slot.Bottom} className="island-hud items-center">
                    <Text
                        as="output"
                        className="island-wood island-outlined w-max max-w-[min(26em,86vw)] px-3 py-1 text-center text-balance"
                    >
                        {refusal}
                    </Text>
                    {isSignInOffered && (
                        <SignInButton onSignedIn={() => refuse(null)}>
                            Sign in
                        </SignInButton>
                    )}
                </Panel>
            )}
            {refusal === null && <LobbyCaption />}
            <IslandListNotice />
            <NameNewIsland />
        </>
    );
}

/** Create new: the new island's name, then a sail to it. */
function NameNewIsland() {
    const isNaming = useLobby((state) => state.isNaming);
    const stopNaming = useLobby((state) => state.stopNaming);
    const selfName = useSelfName();
    const createIsland = useCreateIsland();
    const refuseForSignIn = useLobby((state) => state.refuseForSignIn);
    const create = async (name: string) => {
        const made = await createIsland(name);
        if (
            made.outcome === WorldRequestOutcome.Refused &&
            made.refusal === trialIslandsFull &&
            made.message !== null
        ) {
            stopNaming();
            refuseForSignIn(made.message);
        }
        return made;
    };
    return (
        <Modal
            {...islandModal}
            open={isNaming}
            title="Create new"
            onClose={stopNaming}
        >
            <CloseButton onPress={stopNaming} />
            <IslandNameForm
                initial={nameIsland(selfName)}
                action="Create"
                onSubmit={create}
                onDone={stopNaming}
            />
        </Modal>
    );
}
