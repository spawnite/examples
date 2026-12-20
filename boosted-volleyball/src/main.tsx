import { createGameRoot } from "@spawnite/engine";
import { app } from "./app/app";

createGameRoot(document.getElementById("root")).render(app);
if (import.meta.hot) import.meta.hot.accept();
