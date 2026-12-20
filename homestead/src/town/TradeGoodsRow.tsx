import { Row } from "@spawnite/engine";
import { useLayoutEffect, useRef, type ReactNode } from "react";

/** What `TradeGoodsRow` takes. */
export interface TradeGoodsRowProps {
    children: ReactNode;
    /** A good's width in pixels while the row fits. Each good reads its
     *  width from `--good`, falling back to this. */
    goodWidth: number;
    className: string;
}

/** A done trade's goods in one line, at their own width while they fit.
 *  Past that the row scrolls sideways, and its goods narrow or widen a
 *  little so whole goods and half of one fill it: the good cut at the edge
 *  says the row scrolls on, as the bag row does. The row's padding leaves
 *  room inside its clip for a hop's overshoot and for a picture that
 *  passes its good's edge, as the log does. */
export function TradeGoodsRow({
    children,
    goodWidth,
    className,
}: TradeGoodsRowProps) {
    const ref = useRef<HTMLDivElement>(null);
    useLayoutEffect(() => {
        const row = ref.current;
        //  jsdom, where a game's tests run, measures nothing.
        if (row === null || typeof ResizeObserver !== "function") return;
        const fit = () => {
            const style = getComputedStyle(row);
            const gap = Number.parseFloat(style.columnGap) || 0;
            const width =
                row.clientWidth -
                Number.parseFloat(style.paddingLeft) -
                Number.parseFloat(style.paddingRight);
            const count = row.children.length;
            if (count * goodWidth + (count - 1) * gap <= width + 1) {
                row.style.removeProperty("--good");
                return;
            }
            const whole = Math.max(
                1,
                Math.round((width + gap) / (goodWidth + gap) - 0.5),
            );
            row.style.setProperty(
                "--good",
                `${(width + gap) / (whole + 0.5) - gap}px`,
            );
        };
        const sizes = new ResizeObserver(fit);
        sizes.observe(row);
        return () => sizes.disconnect();
    }, [goodWidth]);
    return (
        <Row
            ref={ref}
            gap="sm"
            role="list"
            aria-label="Goods"
            className={`max-w-full justify-center-safe overflow-x-auto overflow-y-hidden p-1 [scrollbar-width:thin] ${className}`}
        >
            {children}
        </Row>
    );
}
