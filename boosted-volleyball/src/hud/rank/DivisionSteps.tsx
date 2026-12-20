import { Text } from "@spawnite/engine";
import { divisionNames } from "../../lobby/rankDisplay";
import "./divisionSteps.css";

//  A tier's divisions, I to III, as three slanted segments with their
//  numerals centred under them: the passed ones lit in the tier's paint,
//  the one under way outlined. How far through it the player stands is
//  the bar's to say, so the segment never repeats that fill. The Rank
//  page's held column and the results' card draw it.

export function DivisionSteps({
    division,
    className = "",
}: {
    /** The division under way, 1 to 3. */
    division: number;
    className?: string;
}) {
    return (
        <Text as="div" className={`ss-div-steps ${className}`.trimEnd()}>
            {divisionNames.map((name, index) => {
                const step = index + 1;
                const mark =
                    step < division
                        ? " is-lit"
                        : step === division
                          ? " is-current"
                          : "";
                return (
                    <Text as="div" key={name} className={`ss-div-step${mark}`}>
                        <Text className="ss-div-mark" aria-hidden>
                            {null}
                        </Text>
                        <Text className="ss-div-step-name">{name}</Text>
                    </Text>
                );
            })}
        </Text>
    );
}
