import {
    Button,
    ButtonVariant,
    requestSignIn,
    SignInRefusal,
    Text,
    SignInOutcome,
} from "@spawnite/engine";
import type { ReactNode } from "react";
import { create } from "zustand";

//  The game's own way into the app's sign-in, from the player's press
//  alone, as the trial worlds page's "What the game reads" asks. Once the
//  app declines, after two cancels in the page, every Sign in leaves
//  quietly until the page loads again, since a press would open nothing;
//  the app's own pill still signs in.

/** What a refused sign-in says. None for `declined`, which leaves
 *  quietly, and none for `unavailable`, outside the app, where no
 *  island is a trial one. */
const refusalLines: Partial<Record<SignInRefusal, string>> = {
    [SignInRefusal.PopupBlocked]: "Allow pop-ups to sign in.",
    [SignInRefusal.SignInFailed]: "Sign-in failed. Try again.",
    [SignInRefusal.Unknown]: "Sign-in failed. Try again.",
};

interface SignInState {
    /** Whether the app declined to open its sign-in again this page. */
    isDeclined: boolean;
    /** Whether the player signed in and the game goes on as the account
     *  on a new page, which the app opens: no Sign in is left here. */
    isSignedIn: boolean;
    /** Why the last sign-in was refused; null for none. */
    line: string | null;
    /** Asks the app to sign the player in; true once the player is. */
    signIn: () => Promise<boolean>;
}

/** The page's sign-in, shared by every Sign in the island shows. */
export const useSignIn = create<SignInState>()((set) => ({
    isDeclined: false,
    isSignedIn: false,
    line: null,
    signIn: async () => {
        set({ line: null });
        const result = await requestSignIn();
        //  The app opens the account's page and says the rest.
        if (result.outcome === SignInOutcome.DoneOnNewPage) {
            set({ isSignedIn: true, line: "Signed in." });
            return false;
        }
        if (result.outcome !== SignInOutcome.Refused)
            return result.outcome === SignInOutcome.Done;
        if (result.refusal === SignInRefusal.Declined)
            set({ isDeclined: true });
        else set({ line: refusalLines[result.refusal] ?? null });
        return false;
    },
}));

export interface SignInButtonProps {
    /** The button's words, such as "Sign in to keep it". */
    children: ReactNode;
    /** Runs once the player is signed in, such as to clear a refusal
     *  that signing in answers. */
    onSignedIn?: () => void;
}

/** Sign in, with the reason under it when the app refused one; nothing
 *  once the app declines, and only "Signed in." once the player is. */
export function SignInButton({ children, onSignedIn }: SignInButtonProps) {
    const isDeclined = useSignIn((state) => state.isDeclined);
    const isSignedIn = useSignIn((state) => state.isSignedIn);
    const line = useSignIn((state) => state.line);
    const signIn = useSignIn((state) => state.signIn);
    if (isDeclined) return null;
    return (
        <>
            {!isSignedIn && (
                <Button
                    variant={ButtonVariant.Plain}
                    onPress={() =>
                        void signIn().then((isSignedIn) => {
                            if (isSignedIn) onSignedIn?.();
                        })
                    }
                    className="island-button island-button-go island-outlined whitespace-nowrap"
                >
                    {children}
                </Button>
            )}
            {line !== null && (
                <Text as="output" className="text-[0.8em]">
                    {line}
                </Text>
            )}
        </>
    );
}
