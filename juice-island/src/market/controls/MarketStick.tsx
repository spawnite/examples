import { InputType, usePreferredInput } from "@spawnite/engine";
import { useEffect, useRef, useState } from "react";
import { Vector2 } from "three";
import { holdThumb, releaseThumb } from "./thumb";
import "./steering.css";

interface MarketStickProps {
    canvas: HTMLCanvasElement;
    steer: (direction: Vector2) => void;
    readStep: (event: PointerEvent) => Vector2;
    disabled?: boolean;
}

const reach = 32;
const slop = 5;
const movementKeys = new Set([
    "KeyW",
    "KeyA",
    "KeyS",
    "KeyD",
    "ArrowLeft",
    "ArrowRight",
    "ArrowUp",
    "ArrowDown",
]);

// ponytail: Joystick has a fixed slot. Use the engine's stick input until
// it supports a moving origin on the ground under either mouse or thumb.
export function MarketStick({
    canvas,
    steer,
    readStep,
    disabled,
}: MarketStickProps) {
    const discRef = useRef<SVGSVGElement>(null);
    const knobRef = useRef<SVGGElement>(null);
    const [hasMoved, setHasMoved] = useState(false);
    const [isDue, setIsDue] = useState(false);
    useEffect(() => {
        if (hasMoved || disabled) return;
        const show = window.setTimeout(() => setIsDue(true), 3000);
        return () => window.clearTimeout(show);
    }, [disabled, hasMoved]);

    useEffect(() => {
        if (disabled) return;
        const direction = new Vector2();
        const origin = new Vector2();
        let pointer: number | undefined;
        let started = 0;
        let isDragging = false;
        let stop: number | undefined;
        const release = () => {
            if (pointer === undefined && stop === undefined) return;
            window.clearTimeout(stop);
            stop = undefined;
            if (pointer !== undefined && canvas.hasPointerCapture?.(pointer))
                canvas.releasePointerCapture(pointer);
            pointer = undefined;
            isDragging = false;
            if (discRef.current) discRef.current.style.visibility = "hidden";
            releaseThumb();
            steer(direction.set(0, 0));
        };
        const down = (event: PointerEvent) => {
            if (event.target !== canvas) {
                release();
                return;
            }
            if (event.button !== 0 || pointer !== undefined) return;
            release();
            pointer = event.pointerId;
            started = event.timeStamp;
            origin.set(event.clientX, event.clientY);
            if (event.isTrusted) canvas.setPointerCapture(pointer);
        };
        const move = (event: PointerEvent) => {
            if (event.pointerId !== pointer) return;
            const x = event.clientX;
            const y = event.clientY;
            direction.set(x - origin.x, origin.y - y);
            const length = direction.length();
            if (!isDragging && length < slop) return;
            if (!isDragging) setHasMoved(true);
            isDragging = true;
            // Keep the centre within one thumb's reach after a long sweep.
            direction.clampLength(0, reach);
            origin.set(x - direction.x, y + direction.y);
            holdThumb(origin);
            if (discRef.current && knobRef.current) {
                discRef.current.style.visibility = "visible";
                discRef.current.style.transform = `translate3d(${origin.x - 52}px,${origin.y - 52}px,0)`;
                knobRef.current.setAttribute(
                    "transform",
                    `translate(${direction.x} ${-direction.y})`,
                );
            }
            if (length < slop) direction.set(0, 0);
            else direction.divideScalar(reach);
            steer(direction);
        };
        const up = (event: PointerEvent) => {
            if (event.pointerId !== pointer) return;
            const isClick =
                event.type === "pointerup" &&
                event.pointerType === "mouse" &&
                !isDragging &&
                event.timeStamp - started < 350 &&
                Math.hypot(event.clientX - origin.x, event.clientY - origin.y) <
                    slop;
            release();
            if (!isClick) return;
            // A short push at 5 m/s. Leave one tick of the 1.25 m budget
            // for sampling the release. A nearer point needs less speed.
            const step = readStep(event);
            if (step.lengthSq() < 0.001) return;
            setHasMoved(true);
            steer(step.divideScalar(1.15).clampLength(0, 1));
            stop = window.setTimeout(release, 230);
        };
        const key = (event: KeyboardEvent) => {
            if (event.code === "Escape") release();
            if (!movementKeys.has(event.code) || event.repeat) return;
            release();
            setHasMoved(true);
        };
        // A button that loses the focus to this press blurs too.
        const leave = (event: Event) => {
            if (!(event.target instanceof Element)) release();
        };
        const priorTouchAction = canvas.style.touchAction;
        canvas.style.touchAction = "none";
        const listeners = new AbortController();
        const options = { capture: true, signal: listeners.signal };
        window.addEventListener("pointerdown", down, options);
        window.addEventListener("pointermove", move, options);
        window.addEventListener("pointerup", up, options);
        window.addEventListener("pointercancel", up, options);
        canvas.addEventListener("lostpointercapture", up, options);
        window.addEventListener("keydown", key, options);
        window.addEventListener("blur", leave, options);
        document.addEventListener("visibilitychange", release, options);
        return () => {
            listeners.abort();
            release();
            canvas.style.touchAction = priorTouchAction;
        };
    }, [canvas, disabled, readStep, steer]);

    return (
        <>
            <svg
                aria-hidden
                ref={discRef}
                width="104"
                height="104"
                viewBox="-52 -52 104 104"
                className="market-stick"
                style={{ visibility: "hidden", top: 0, left: 0 }}
            >
                <circle
                    r="35"
                    fill="#074453"
                    fillOpacity=".26"
                    stroke="#fffbea"
                    strokeWidth="2"
                    strokeOpacity=".8"
                />
                <g ref={knobRef}>
                    <circle r="17" cy="2" fill="#006176" fillOpacity=".7" />
                    <circle r="16" fill="#fffbea" fillOpacity=".9" />
                </g>
            </svg>
            {isDue && !hasMoved && !disabled && <SteeringHint />}
        </>
    );
}

function SteeringHint() {
    const touch = usePreferredInput() === InputType.Touch;
    return (
        <svg
            className="market-stick market-hint"
            width="114"
            height="80"
            viewBox="0 0 114 80"
            role="img"
            aria-label={touch ? "Drag to move" : "Move with WASD or arrow keys"}
        >
            {touch ? (
                <g
                    fill="none"
                    stroke="#fffbea"
                    strokeWidth="3"
                    strokeLinecap="round"
                >
                    <circle
                        cx="38"
                        cy="45"
                        r="29"
                        fill="#074453"
                        fillOpacity=".25"
                    />
                    <path
                        d="M38 45 86 17m-14 -4 15 3-4 15"
                        strokeLinejoin="round"
                    />
                    <circle
                        className="market-ghost"
                        cx="38"
                        cy="45"
                        r="13"
                        fill="#fffbea"
                    />
                </g>
            ) : (
                ["W", "A", "S", "D"].map((letter, index) => (
                    <g
                        key={letter}
                        transform={`translate(${index === 0 ? 41 : 5 + 36 * (index - 1)} ${index === 0 ? 4 : 41})`}
                    >
                        <rect
                            width="32"
                            height="34"
                            rx="8"
                            fill="#074453"
                            stroke="#074453"
                            strokeWidth="3"
                        />
                        <rect width="32" height="30" rx="7" fill="#fffbea" />
                        <text
                            x="16"
                            y="21"
                            fontWeight="900"
                            textAnchor="middle"
                            fill="#074453"
                            fontSize="16"
                        >
                            {letter}
                        </text>
                    </g>
                ))
            )}
        </svg>
    );
}
