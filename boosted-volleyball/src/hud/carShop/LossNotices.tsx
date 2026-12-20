import { Text } from "@spawnite/engine";
import type { LossNoticeLine } from "./useLossNotices";

/** The visit's loss notices, at the foot of the page's column, where a
 *  loss that lands mid-visit moves no control. Nothing while there are
 *  none. */
export function LossNotices({
    notices,
}: {
    notices: readonly LossNoticeLine[];
}) {
    if (notices.length === 0) return null;
    return (
        <Text as="div" className="ss-carshop-notice">
            {notices.map((notice) => (
                <Text as="p" key={notice.id}>
                    {notice.text}
                </Text>
            ))}
        </Text>
    );
}
