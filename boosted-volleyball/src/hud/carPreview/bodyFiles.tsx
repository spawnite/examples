import { useLoader } from "@react-three/fiber";
import {
    InCanvas,
    resolveServedPath,
    runAfterLoadingScreen,
    useLoading,
    useModel,
} from "@spawnite/engine";
import {
    Component,
    Suspense,
    useEffect,
    useLayoutEffect,
    useReducer,
    useState,
    type PropsWithChildren,
} from "react";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { create } from "zustand";
import type { CarBodyKey } from "../../car/carLook";
import models from "../../models.json";
import {
    keyBodies,
    readKeyBody,
    type CarBody,
} from "../../views/car/carBodies";

//  Whether each body's file is here, read beside the studio. A model that
//  suspends in the scene holds the game's canvas, and one that fails there
//  stops the game, so the studio mounts a car only once its file is ready.
//
//  ponytail: the engine counts every file its loaders have under way as the
//  game's own load, and no transition ends during one, so a slow skin held
//  each preview closed. The page fetches a skin whole first, and the loader
//  then reads it from the browser's cache. A load the engine leaves out of
//  that count would replace the fetch.

/** Where a body's file stands. */
export enum BodyFile {
    Loading = "loading",
    Ready = "ready",
    Failed = "failed",
}

interface BodyFileRecord {
    file: BodyFile;
    /** Whether its bytes are in the browser's cache, for the loader. */
    isFetched: boolean;
    /** How many times the file has been asked for again. */
    read: number;
}

interface BodyFiles {
    files: Partial<Record<CarBody, BodyFileRecord>>;
}

export const useBodyFiles = create<BodyFiles>(() => ({ files: {} }));

const unread: BodyFileRecord = {
    file: BodyFile.Loading,
    isFetched: false,
    read: 0,
};
/** A dropped connection often answers the second time. */
const secondReadMs = 1000;
/** How long a download may bring nothing before it counts as failed. */
const stallMs = 15_000;

function readRecord({ files }: BodyFiles, body: CarBody) {
    return files[body] ?? unread;
}

function setRecord(body: CarBody, record: BodyFileRecord) {
    useBodyFiles.setState(({ files }) => ({
        files: { ...files, [body]: record },
    }));
}

/** Where `body`'s file stands. A view with no scene behind it, as in a
 *  proof, has no canvas to wait for. */
export function readBodyFile(body: CarBody): BodyFile {
    if (useLoading.getState().mountedScene === null) return BodyFile.Ready;
    return readRecord(useBodyFiles.getState(), body).file;
}

/** `readBodyFile`, kept current in a component. */
export function useBodyFile(body: CarBody): BodyFile {
    const hasScene = useLoading((state) => state.mountedScene !== null);
    const { file } = useBodyFiles((state) => readRecord(state, body));
    return hasScene ? file : BodyFile.Ready;
}

/** Where the file of `key`'s body stands. */
export function usePreviewFile(key: CarBodyKey): BodyFile {
    return useBodyFile(readKeyBody(key));
}

/** Loads a failed file again, from the player's press, and leaves any other
 *  file alone. */
export function retryBodyFile(key: CarBodyKey) {
    const body = readKeyBody(key);
    const { file, read } = readRecord(useBodyFiles.getState(), body);
    if (file === BodyFile.Failed) readAgain(body, read);
}

/** Asks once more for each file that failed, as the player comes Home. */
export function retryFailedFiles() {
    for (const body of Object.values(keyBodies)) {
        const { file, read } = readRecord(useBodyFiles.getState(), body);
        if (file === BodyFile.Failed) readAgain(body, read);
    }
}

/** Starts another read, unless a later one than `read` has begun. */
function readAgain(body: CarBody, read: number) {
    if (readRecord(useBodyFiles.getState(), body).read !== read) return;
    // The loader's cache would keep a model that did not build.
    useLoader.clear(GLTFLoader, resolveServedPath(models[body].path));
    void fetchBody(body, read + 1);
}

function noteFailure(body: CarBody, read: number) {
    if (read === 0) setTimeout(() => readAgain(body, read), secondReadMs);
    else setRecord(body, { file: BodyFile.Failed, isFetched: false, read });
}

/** Brings a whole file into the browser's cache. */
async function download(path: string) {
    const abort = new AbortController();
    const stop = () => abort.abort(new Error(`${path} stalled`));
    let timer = setTimeout(stop, stallMs);
    try {
        const response = await fetch(path, { signal: abort.signal });
        if (!response.ok) throw new Error(`${path}: ${response.status}`);
        const bytes = response.body?.getReader();
        while (bytes && !(await bytes.read()).done) {
            clearTimeout(timer);
            timer = setTimeout(stop, stallMs);
        }
    } finally {
        clearTimeout(timer);
    }
}

async function fetchBody(body: CarBody, read: number) {
    const record = { file: BodyFile.Loading, read };
    setRecord(body, { ...record, isFetched: false });
    try {
        await download(resolveServedPath(models[body].path));
        // Built even when its page has gone, for the cars of a match.
        useModel.preload(models[body].path);
        setRecord(body, { ...record, isFetched: true });
    } catch {
        noteFailure(body, read);
    }
}

/** Starts a body's first read. Home and the studio both ask. */
function startBodyFile(body: CarBody) {
    if (useBodyFiles.getState().files[body]) return;
    // The stock car came with Home, under the loading screen.
    if (body === keyBodies.stock)
        setRecord(body, { ...unread, isFetched: true });
    else void fetchBody(body, 0);
}

/** Reads one body's file, and draws nothing. */
export function BodyFileReader({ body }: { body: CarBody }) {
    const { isFetched, read } = useBodyFiles((state) =>
        readRecord(state, body),
    );
    const [, tryAgain] = useReducer((count: number) => count + 1, 0);
    useEffect(() => startBodyFile(body), [body]);
    if (!isFetched) return null;
    return (
        <FailedFile key={read} onFail={() => noteFailure(body, read)}>
            <Suspense fallback={<SteadyRetry onTick={tryAgain} />}>
                <ReadBody body={body} read={read} />
            </Suspense>
        </FailedFile>
    );
}

// Behind no loading screen, and in a match that opened without Home too.
runAfterLoadingScreen(() => Object.values(keyBodies).forEach(startBodyFile));

/** Reads every body the studio can show, once Home is in view, so a press
 *  finds the files here. */
export function StudioFiles() {
    const [isHomeShown, setHomeShown] = useState(false);
    useEffect(() => runAfterLoadingScreen(() => setHomeShown(true)), []);
    if (!isHomeShown) return null;
    return (
        <InCanvas>
            {Object.values(keyBodies).map((body) => (
                <BodyFileReader key={body} body={body} />
            ))}
        </InCanvas>
    );
}

function ReadBody({ body, read }: { body: CarBody; read: number }) {
    useModel(models[body].path);
    useLayoutEffect(
        () => setRecord(body, { file: BodyFile.Ready, isFetched: true, read }),
        [body, read],
    );
    return null;
}

/** React can put off its own retry on a page that draws every frame, so
 *  the reader renders again while it waits, as the engine's
 *  `LoadingBoundary` does. That one would hold the canvas. */
function SteadyRetry({ onTick }: { onTick: () => void }) {
    useEffect(() => {
        const timer = setInterval(onTick, 250);
        return () => clearInterval(timer);
    }, [onTick]);
    return null;
}

/** Keeps a file's failure out of the game's own error screen. */
class FailedFile extends Component<PropsWithChildren<{ onFail: () => void }>> {
    static getDerivedStateFromError() {
        return { hasFailed: true };
    }
    override state = { hasFailed: false };
    override componentDidCatch() {
        this.props.onFail();
    }
    override render() {
        return this.state.hasFailed ? null : this.props.children;
    }
}
