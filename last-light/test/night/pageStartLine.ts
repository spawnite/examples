import { CommandStatus } from "@spawnite/engine";

//  The first session's line for a night's start that did not go through,
//  for test/night/firstSession.page.ts: the start is three commands, so
//  the line names the one that failed.

/** The window's three commands, in the order a start sends them. */
export type PageStartCommand = "pickNight" | "putIn" | "start";

/** The line for `failed`, the first of the start's commands that was not
 *  accepted. */
export function describeStartFailure(
    failed:
        | {
              command: PageStartCommand;
              status: CommandStatus.Refused;
              reason: string;
          }
        | {
              command: PageStartCommand;
              status: Exclude<CommandStatus, CommandStatus.Refused>;
          },
): string {
    return failed.status === CommandStatus.Refused
        ? `the window's ${failed.command} was refused: ${failed.reason}`
        : `the window's ${failed.command} ended ${failed.status}`;
}
