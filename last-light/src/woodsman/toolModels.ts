import { Tool } from "../gathering/tool";

/** Each tool's model, as the keeper draws it in his hand and as its
 *  fitted hold was measured on. */
export const toolModels: Record<Tool, string> = {
    [Tool.Axe]: "assets/forest/wood-axe.glb",
    [Tool.Pick]: "assets/forest/pick.glb",
};
