/** `seconds` as minutes and seconds, such as 2:05, whole seconds up, so a
 *  countdown reads 0:00 only as it ends. */
export function formatClock(seconds: number) {
    const whole = Math.max(0, Math.ceil(seconds));
    return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}
