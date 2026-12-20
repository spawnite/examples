/** A save's step that cuts each stored list `mosts` names to its most,
 *  keeping its first items, the place an indexed list's row reads. The
 *  mosts are the step's own, not the trait's, so a later most leaves the
 *  step as it was published. A record stored before a field existed is
 *  left without it. */
export function createListTrimStep(mosts: Readonly<Record<string, number>>) {
    return (saved: Record<string, unknown>) => {
        const cut = { ...saved };
        for (const [field, most] of Object.entries(mosts)) {
            const stored = saved[field];
            if (Array.isArray(stored)) cut[field] = stored.slice(0, most);
        }
        return cut;
    };
}
