import { readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

//  The sources this reads by path, as an import, which `--changed` follows
//  to select a test that uses it.
void import.meta.glob("../src/**/*.{ts,tsx}", { query: "?raw" });

//  Every line of words the game's source holds, for the tests that hold a
//  word off every screen.

/** The game's source folder. */
export const source = fileURLToPath(new URL("../src", import.meta.url));

/** Every TypeScript file under `folder`. */
export function listSources(folder: string): string[] {
    return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
        const path = join(folder, entry.name);
        if (entry.isDirectory()) return listSources(path);
        return /\.tsx?$/.test(entry.name) ? [path] : [];
    });
}

/** Whether `node` is inside a thrown error's message, which only a
 *  developer reads. */
function isInError(node: ts.Node): boolean {
    for (let at: ts.Node | undefined = node; at; at = at.parent)
        if (
            ts.isNewExpression(at) &&
            ts.isIdentifier(at.expression) &&
            at.expression.text === "Error"
        )
            return true;
    return false;
}

/** Whether `node` is the whole value of a `description`. */
const isDescription = (node: ts.Node) =>
    ts.isPropertyAssignment(node.parent) &&
    ts.isIdentifier(node.parent.name) &&
    node.parent.name.text === "description";

/** The names of the properties and attributes whose value a player reads
 *  as it stands, a single word included. */
const labelNames = new Set([
    "aria-label",
    "displayName",
    "itemName",
    "label",
    "prompt",
    "text",
    "title",
]);

/** Whether `node` is text a player reads whole: JSX text or a JSX child
 *  expression, or the value of a label's property or attribute, through
 *  any parentheses and braces round it. */
function isLabel(node: ts.Node) {
    if (ts.isJsxText(node)) return true;
    let { parent } = node;
    while (ts.isParenthesizedExpression(parent)) parent = parent.parent;
    if (ts.isJsxExpression(parent)) {
        if (ts.isJsxElement(parent.parent) || ts.isJsxFragment(parent.parent))
            return true;
        parent = parent.parent;
    }
    const name =
        ts.isPropertyAssignment(parent) || ts.isJsxAttribute(parent)
            ? parent.name
            : undefined;
    return (
        name !== undefined &&
        (ts.isIdentifier(name) || ts.isStringLiteral(name)) &&
        labelNames.has(name.text)
    );
}

/** The text of every string, template and JSX text in `text`, its
 *  whitespace made single spaces, that reads as words: a kebab id such as
 *  `band-1` or `ring` names code. A template reads whole, each of its
 *  expressions as the number 1, so a place built round a number is seen.
 *  `hasDescriptions` false leaves out a system's or a plugin's description,
 *  which only a creator reads. `hasNames` keeps a single word too where it
 *  starts with a capital, such as an item's name, or stands as JSX text or
 *  a label's value; any other lowercase word is an id. */
export function readLines(
    file: string,
    text: string,
    {
        hasDescriptions = true,
        hasNames = false,
    }: { hasDescriptions?: boolean; hasNames?: boolean } = {},
): string[] {
    const tree = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
    const lines: string[] = [];
    const visit = (node: ts.Node) => {
        let words: string | null = null;
        if (
            ts.isStringLiteral(node) ||
            ts.isNoSubstitutionTemplateLiteral(node) ||
            ts.isJsxText(node)
        )
            words = node.text;
        else if (ts.isTemplateExpression(node))
            words = [
                node.head.text,
                ...node.templateSpans.map((span) => `1${span.literal.text}`),
            ].join("");
        if (
            words !== null &&
            !isInError(node) &&
            (hasDescriptions || !isDescription(node)) &&
            !ts.isImportDeclaration(node.parent) &&
            !ts.isExportDeclaration(node.parent)
        ) {
            const line = words.replace(/\s+/g, " ").trim();
            if (
                line.includes(" ") ||
                (hasNames && (/^[A-Z]/.test(line) || isLabel(node)))
            )
                lines.push(line);
        }
        ts.forEachChild(node, visit);
    };
    visit(tree);
    return lines;
}
