import { uniform, vec3 } from "three/tsl";

/** How the Ashen's ember reads at rest and tells a blow. */
export enum AshenEmber {
    /** One red, dim at rest and bright through the wind-up. */
    Red = "red",
    /** Cold pale blue-white at rest, turning red through the wind-up. */
    ColdToRed = "cold-to-red",
    /** One red at rest that flares white-hot at the wind-up's peak. */
    WhiteHot = "white-hot",
}

/** The cold scheme's resting hue, linear: a pale blue, more saturated than
 *  a weak spot's spark, so it reads apart from the pale ash crust. */
export const ashenColdColour = vec3(0.42, 0.62, 1);

/** The schemes in the order the key turns through them. */
const schemes = [AshenEmber.Red, AshenEmber.ColdToRed, AshenEmber.WhiteHot];

/** The scheme every page starts on. */
export const ashenEmberDefault = AshenEmber.Red as AshenEmber;

/** 1 while the ember rests cold, 0 while it rests red: the Ashen's core
 *  and its eyes read it. */
export const ashenCold = uniform(0);
/** 1 while the wind-up's peak flares white-hot, 0 while it stays red. */
export const ashenWhiteHot = uniform(0);

/** The key that turns the ember between its schemes, on a development
 *  page: one nothing else takes, since F2 is the engine's frame stats, F8
 *  the replay mark, F9 devtools' clip and F10 the chat, and the browser
 *  keeps F1, F3, F5, F6, F11 and F12. */
export const ashenEmberKey = "F4";

/** Seconds the notice of a turn shows. */
const noticeSeconds = 4;

const schemeNames: Readonly<Record<AshenEmber, string>> = {
    [AshenEmber.Red]: "one red, brightening",
    [AshenEmber.ColdToRed]: "cold at rest, red in the wind-up",
    [AshenEmber.WhiteHot]: "red, white-hot at the peak",
};

let scheme = ashenEmberDefault;

/** Draws `next` from here on. */
export function setAshenEmber(next: AshenEmber) {
    scheme = next;
    ashenCold.value = next === AshenEmber.ColdToRed ? 1 : 0;
    ashenWhiteHot.value = next === AshenEmber.WhiteHot ? 1 : 0;
}
setAshenEmber(ashenEmberDefault);

/** Listens for `ashenEmberKey` on the page, turning the scheme and showing
 *  a notice of the one it turned to. Returns the stop. */
export function listenAshenEmberKey() {
    if (typeof window === "undefined" || !import.meta.env.DEV)
        return () => undefined;
    let notice: HTMLDivElement | null = null;
    let hide: ReturnType<typeof setTimeout> | undefined;
    const onKey = (event: KeyboardEvent) => {
        if (event.key !== ashenEmberKey || event.repeat) return;
        setAshenEmber(schemes[(schemes.indexOf(scheme) + 1) % schemes.length]);
        notice ??= createNotice();
        notice.textContent = `Ashen ember: ${schemeNames[scheme]} (${ashenEmberKey} turns it)`;
        notice.style.opacity = "1";
        clearTimeout(hide);
        hide = setTimeout(() => {
            if (notice) notice.style.opacity = "0";
        }, noticeSeconds * 1000);
    };
    window.addEventListener("keydown", onKey);
    return () => {
        window.removeEventListener("keydown", onKey);
        clearTimeout(hide);
        notice?.remove();
    };
}

function createNotice() {
    const notice = document.createElement("div");
    notice.setAttribute("role", "status");
    Object.assign(notice.style, {
        position: "fixed",
        top: "12px",
        left: "50%",
        transform: "translateX(-50%)",
        padding: "6px 12px",
        background: "rgba(0, 0, 0, 0.6)",
        color: "#fff",
        font: "14px sans-serif",
        borderRadius: "4px",
        pointerEvents: "none",
        transition: "opacity 0.4s",
        zIndex: "1000",
    });
    document.body.append(notice);
    return notice;
}
