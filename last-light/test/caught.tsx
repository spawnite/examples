import { Component, type ReactNode } from "react";

/** Catches what its children throw, as the game's failure screen does. */
export class Caught extends Component<
    { onError: (error: unknown) => void; children: ReactNode },
    { isFailed: boolean }
> {
    override state = { isFailed: false };
    static getDerivedStateFromError() {
        return { isFailed: true };
    }
    override componentDidCatch(error: unknown) {
        this.props.onError(error);
    }
    override render() {
        return this.state.isFailed ? null : this.props.children;
    }
}
