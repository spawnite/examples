import { Text } from "@spawnite/engine";
import { useEffect, useRef, useState } from "react";
import type { CarBodyKey } from "../../car/carLook";
import { notInDeck } from "../carShop/words";
import { QuietButton } from "../kit/menu";
import { BodyFile, retryBodyFile, usePreviewFile } from "./bodyFiles";
import "./showroom.css";

interface StudioNoteProps {
    bodyKey: CarBodyKey;
    /** The car's own name. */
    name: string;
    /** Runs as Retry goes, so a page can place the focus. */
    onRetry?: () => void;
}

/** A change of car quicker than this says nothing. */
const sayAfterMs = 600;

/** Says why the stage has no car yet, and offers a failed file again. */
export function StudioNote({ bodyKey, name, onRetry }: StudioNoteProps) {
    const hasFailed = usePreviewFile(bodyKey) === BodyFile.Failed;
    const [isSaid, setSaid] = useState(false);
    useEffect(() => {
        const timer = window.setTimeout(() => setSaid(true), sayAfterMs);
        return () => window.clearTimeout(timer);
    }, []);
    const canRetry = isSaid && hasFailed;
    const retryRef = useRef<HTMLButtonElement>(null);
    // The Shop's offer is away with its car, so nothing else has the focus.
    // The Garage keeps the player on the chosen row.
    useEffect(() => {
        const active = document.activeElement;
        if (canRetry && (!active || active === document.body))
            retryRef.current?.focus({ preventScroll: true });
    }, [canRetry]);
    // A screen reader speaks words that arrive in an output already there.
    return (
        <Text as="div" className={isSaid ? "ss-studio-note ss-k" : undefined}>
            <Text as="output">
                {isSaid &&
                    (hasFailed
                        ? notInDeck.previewFailed(name)
                        : notInDeck.previewLoading(name))}
            </Text>
            {canRetry && (
                <QuietButton
                    ref={retryRef}
                    label={notInDeck.retry}
                    onPress={() => {
                        retryBodyFile(bodyKey);
                        onRetry?.();
                    }}
                />
            )}
        </Text>
    );
}
