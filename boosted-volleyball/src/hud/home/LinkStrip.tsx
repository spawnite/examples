import { Text } from "@spawnite/engine";
import { connectionWords } from "../../lobby/homeContent";
import { MainButton } from "../kit/menu";

/** The link to the lobby in the strip's spot: connecting, or lost, with
 *  Retry. */
export function LinkStrip({
    isConnecting,
    onRetry,
}: {
    isConnecting: boolean;
    onRetry: () => void;
}) {
    const title = isConnecting
        ? connectionWords.connecting
        : connectionWords.lost;
    const line = isConnecting ? null : connectionWords.trying;
    const canRetry = !isConnecting;
    return (
        <Text as="output" className="ss-strip">
            {canRetry ? null : <Text className="ss-spinner">{null}</Text>}
            <Text className="ss-strip-text">
                <Text className="ss-strip-title">{title}</Text>
                {line ? <Text className="ss-strip-line">{line}</Text> : null}
            </Text>
            {canRetry ? (
                //  The kit's main button, compact: the one action here.
                <MainButton
                    label={connectionWords.retry}
                    isCompact
                    onPress={onRetry}
                />
            ) : null}
        </Text>
    );
}
