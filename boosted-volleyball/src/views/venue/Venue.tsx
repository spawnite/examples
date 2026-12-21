import { useRigPlaced } from "../camera/rigPlaced";
import { useFrame, useThree } from "@react-three/fiber";
import {
    QualityLevel,
    useActiveQualityLevel,
    useBeforeCapture,
    useModel,
    useQuery,
    WarmCopies,
} from "@spawnite/engine";
import { useLiveReducedMotion } from "@spawnite/ui";
import {
    Suspense,
    useDeferredValue,
    useEffect,
    useLayoutEffect,
    useMemo,
    useRef,
    useState,
} from "react";
import {
    BufferGeometry,
    type Camera,
    type Mesh,
    type Material,
    type Object3D,
    Vector3,
} from "three";
import { readArenaNumbers, type ArenaNumbers } from "../../arena/dimensions";
import { tuningDefaults } from "../../tuning/defaults";
import { CarTrait } from "../../car/car";
import { paintBeachShade } from "./beachShade";
import { showGroundMap } from "./groundMap";
import { useBeachView, useSceneWhere } from "./useSceneWhere";
import { readLineup } from "../lobby/lobbyStage";
import { pickVenueDress } from "./sceneDetail";
import { HomePage, useHomePage } from "../../lobby/homePage";
import {
    dressNightPiece,
    keepLobbyPiece,
    keepCourtPiece,
} from "../lobby/lobbyVenue";
import { LobbyModels } from "../lobby/LobbyModels";
import { useGarageView } from "../../hud/carPreview/showroomState";
import { setShoreLamps } from "../light/seasideLight";
import { keepBuilt } from "../court/keepBuilt";
import { useAppliedArena } from "../court/useAppliedArena";
import { hasTriangles, type KitMaterial, readPiecePath } from "./venueGeometry";
import { beamSweep, rides, uplights } from "./venueLayout";
import {
    createBeamMaterial,
    createHaloMaterial,
    createKitMaterials,
    screenLight,
    createStreakMaterial,
    createTrainMaterials,
    createTurningMaterials,
} from "./venueMaterials";
import { groupByScreens, isBallScreen, VenueScreen } from "./venueScreens";
import {
    readStanding,
    readLobbyPlacements,
    assembleSeaside,
    haloGain,
    composeSeaside,
    type SeasideSet,
} from "./seasideAssembly";

//  The seaside round the court, from the venue kit: the pier and its wheel
//  out over the water, boats, the club, the coaster and the fair past the
//  road, the town and the hills. Everything that stands still, floats or
//  sways is merged into one mesh for each of the kit's three materials,
//  what turns into two, and the coaster's train into two. Their lamps draw
//  as one mesh of soft glows and one of streaks on the sea.
//  The vertex shaders do all the moving, so nothing here runs a frame.

/** The seaside, round the court the arena's record stands. */
export function Venue() {
    const numbers = useAppliedArena();
    const level = useActiveQualityLevel();
    const low = level === QualityLevel.Low || level === QualityLevel.Minimum;
    // Quality is resolved before the scene mounts. Start the shared kit
    // while the room chooses the layout. A tuned court can exclude a
    // model near its edge. The applied arena still decides what to draw.
    const waiting = !numbers;
    useEffect(() => {
        if (!waiting) return;
        const court = readArenaNumbers(tuningDefaults);
        useModel.preload(readVenueFiles(court, low, VenueScreen.Match).paths);
    }, [low, waiting]);
    if (!numbers) return null;
    return (
        <Suspense fallback={null}>
            <Seaside key={low ? "low" : "full"} numbers={numbers} low={low} />
        </Suspense>
    );
}
const keepPlay = keepBuilt<SeasideSet>();
const keepHome = keepBuilt<SeasideSet>();

/** Load the fair with the court. The launch and sloop load at home,
 *  the wider fleet on a flight. */
export function readVenueFiles(
    numbers: ArenaNumbers,
    low: boolean,
    screen: VenueScreen,
) {
    const home = screen === VenueScreen.Home;
    const layout = readStanding(numbers, low);
    const all = layout.filter(keepLobbyPiece);
    // Match and practice share a dedicated kit. Fold the dark promenade
    // into its permanent batches rather than loading two copies per end.
    const playScreen = home ? VenueScreen.Match : screen;
    const inPlay = layout
        .filter((row) => keepCourtPiece(row, playScreen))
        .filter(({ screens }) => !screens || screens.includes(playScreen))
        .map((row) => {
            const dressed = dressNightPiece(row);
            return {
                ...dressed,
                y: row.y,
                screens: isBallScreen(playScreen) ? undefined : dressed.screens,
            };
        });
    const models = readLobbyPlacements(layout, numbers);
    const court = models.filter(({ motion }) => motion !== "waves");
    const paths = [
        ...new Set([
            ...inPlay.map(({ piece, isFull }) =>
                readPiecePath(piece, low && !isFull),
            ),
            readPiecePath("road-car", low),
            ...court.map(({ path }) => path),
        ]),
    ];
    const kitCount = paths.length;
    const lobby = home ? models : undefined;
    if (lobby) {
        const extra = new Set([
            ...all.map(({ piece, isFull }) =>
                readPiecePath(piece, low && !isFull),
            ),
            ...lobby.map(({ path }) => path),
        ]);
        for (const path of extra) if (!paths.includes(path)) paths.push(path);
    }
    return { all, inPlay, paths, kitCount, lobby, court };
}

/** Merge the court before the player can leave home. Keep both sets
 *  across screen changes, including their ground light and shade. */
export function prepareSeaside(
    {
        all,
        inPlay,
        paths,
        kitCount,
        lobby,
        court,
    }: ReturnType<typeof readVenueFiles>,
    files: readonly Object3D[],
    numbers: ArenaNumbers,
    low: boolean,
) {
    const scenes = new Map(paths.map((path, i) => [path, files[i]]));
    const play = keepPlay(numbers, low, files.slice(0, kitCount), () =>
        composeSeaside(groupByScreens(inPlay), scenes, numbers, low, {
            placements: court,
            screen: VenueScreen.Match,
        }),
    );
    const home =
        lobby &&
        keepHome(numbers, low, files, () =>
            composeSeaside(groupByScreens(all), scenes, numbers, low, {
                placements: lobby,
                screen: VenueScreen.Home,
                shared: play.beach,
            }),
        );
    return { play, home };
}

function readGeometries(built: SeasideSet) {
    return [
        ...Object.values(built.parts),
        built.courtBacks?.full,
        ...built.beach.map(({ geometry }) => geometry),
        ...Object.values(built.turning),
        ...Object.values(built.train),
        ...Object.values(built.lit.parts),
        built.beams,
        ...built.dressing.flatMap((group) => Object.values(group.parts)),
        ...built.glows.flatMap(({ halos, streaks }) => [halos, streaks]),
    ];
}

function disposeSeaside(built: SeasideSet) {
    for (const { still, moving } of built.beach) {
        still.dispose();
        if (moving !== still) moving.dispose();
    }
    for (const geometry of readGeometries(built)) geometry?.dispose();
}

/** Keep one track and its train materials through every screen change. */
export function useVenueResources(
    play: SeasideSet,
    home: SeasideSet | undefined,
    numbers: ArenaNumbers,
    low: boolean,
    reducedMotion = false,
    course?: SeasideSet,
) {
    const lastHomeRef = useRef<SeasideSet | undefined>(undefined);
    useEffect(
        () => () => {
            disposeSeaside(play);
            if (lastHomeRef.current) disposeSeaside(lastHomeRef.current);
            lastHomeRef.current = undefined;
        },
        [play],
    );
    useEffect(() => {
        if (!home || lastHomeRef.current === home) return;
        if (lastHomeRef.current) disposeSeaside(lastHomeRef.current);
        lastHomeRef.current = home;
    }, [play, home]);
    useEffect(
        () => () => {
            if (course) disposeSeaside(course);
        },
        [course],
    );
    const coaster = play.coaster;
    const train = useMemo(
        () =>
            coaster
                ? createTrainMaterials(numbers, coaster, { reducedMotion })
                : null,
        [numbers, coaster, reducedMotion],
    );
    useEffect(
        () => () => {
            if (train) for (const made of Object.values(train)) made.dispose();
        },
        [train],
    );
    const materials = useMemo(() => {
        const options = { reducedMotion };
        return {
            kit: createKitMaterials(numbers, options),
            turning: createTurningMaterials(numbers, options),
            halos: createHaloMaterial(haloGain(low), options),
            streaks: createStreakMaterial(options),
            beams: createBeamMaterial(
                haloGain(low),
                beamSweep.stretch,
                options,
            ),
        };
    }, [numbers, low, reducedMotion]);
    useEffect(
        () => () => {
            const { kit, turning, halos, streaks, beams } = materials;
            for (const made of [
                ...Object.values(kit),
                ...Object.values(turning),
                halos,
                streaks,
                beams,
            ])
                made.dispose();
        },
        [materials],
    );

    return { ...materials, train };
}

function BeachShadows({ base, parked }: { base: Uint8Array; parked: boolean }) {
    const count = useQuery(CarTrait).length;
    const lineup = useThree(({ size }) =>
        readLineup(parked ? count : 0, size.width / size.height),
    );
    useLayoutEffect(() => {
        paintBeachShade(base, lineup);
    }, [base, lineup]);
    return null;
}

export function* assembleFlight(
    { paths, inPlay, court }: ReturnType<typeof readVenueFiles>,
    files: readonly Object3D[],
    numbers: ArenaNumbers,
    low: boolean,
    play: SeasideSet,
) {
    const course = yield* assembleSeaside(
        groupByScreens(inPlay),
        new Map(paths.map((path, i) => [path, files[i]])),
        numbers,
        low,
        {
            placements: court,
            screen: VenueScreen.Course,
            shared: play.beach,
        },
    );
    // Three otherwise scans the whole course in the first frame that
    // projects its meshes, even for a hidden warm copy.
    for (const geometry of readGeometries(course)) {
        yield;
        geometry?.computeBoundingSphere();
    }
    return course;
}

interface Flight {
    play: SeasideSet;
    course: SeasideSet;
}

interface FlightProps {
    numbers: ArenaNumbers;
    low: boolean;
    play: SeasideSet;
    publish: (ready: Flight) => void;
}

// Loading the fair must never suspend a return to the parked cars.
// Keep the previous view until the full course, including ground light,
// is ready. A quality change discards work for the old court.
export function FlightLoader(props: FlightProps) {
    return (
        <Suspense fallback={null}>
            <FlightModels {...props} />
        </Suspense>
    );
}

function FlightModels({ numbers, low, play, publish }: FlightProps) {
    const files = useMemo(
        () => readVenueFiles(numbers, low, VenueScreen.Course),
        [numbers, low],
    );
    const loaded = useModel(files.paths);
    useEffect(() => {
        const steps = assembleFlight(
            files,
            loaded.map(({ scene }) => scene),
            numbers,
            low,
            play,
        );
        function advance() {
            const until = performance.now() + 4;
            do {
                const next = steps.next();
                if (next.done) {
                    publish({ play, course: next.value });
                    return;
                }
            } while (performance.now() < until);
            timer = setTimeout(advance, 0);
        }
        let timer = setTimeout(advance, 0);
        return () => clearTimeout(timer);
    }, [files, loaded, numbers, low, play, publish]);
    return null;
}

function Seaside({ numbers, low }: { numbers: ArenaNumbers; low: boolean }) {
    const { screen: view, isLeaverHome } = useBeachView();
    const { kit: requested, isParked } = pickVenueDress(
        view,
        useSceneWhere(),
        isLeaverHome,
    );
    const deferred = useDeferredValue(requested);
    const screen = requested === VenueScreen.Home ? deferred : requested;
    const showHome = screen === VenueScreen.Home;
    const flying = screen === VenueScreen.Course;
    const training = useHomePage((state) => state.page === HomePage.Training);
    const [visited, setVisited] = useState(false);
    if (!visited && (training || flying)) setVisited(true);
    const [flight, setFlight] = useState<Flight>();
    // A direct join can visit home for the first time on its way out.
    // Setup has the same sky and beach as home, without parked cars.
    const files = useMemo(
        () =>
            readVenueFiles(
                numbers,
                low,
                showHome ? VenueScreen.Home : VenueScreen.Match,
            ),
        [numbers, low, showHome],
    );
    const loaded = useModel(files.paths);
    const { play, home } = useMemo(
        () =>
            prepareSeaside(
                files,
                loaded.map(({ scene }) => scene),
                numbers,
                low,
            ),
        [files, loaded, numbers, low],
    );
    const course = flight?.play === play ? flight.course : undefined;
    const built = (flying ? course : showHome ? home : undefined) ?? play;
    const garage = useGarageView();
    useLayoutEffect(() => {
        const {
            boatCorners,
            parts: { leaf },
        } = built;
        if (!boatCorners || !leaf?.index) return;
        const count = leaf.index.count;
        leaf.setDrawRange(0, garage ? count - boatCorners : count);
    }, [built, garage]);
    const reducedMotion = useLiveReducedMotion();
    const materials = useVenueResources(
        play,
        home,
        numbers,
        low,
        reducedMotion,
        course,
    );
    useLayoutEffect(() => {
        showGroundMap(built.ground);
        setShoreLamps(built.shoreLamps);
        return () => setShoreLamps([]);
    }, [built]);
    const homeHalos = useMemo(
        () => createHaloMaterial(haloGain(low), { reducedMotion, home: true }),
        [low, reducedMotion],
    );
    useEffect(() => () => homeHalos.dispose(), [homeHalos]);
    useEffect(() => {
        screenLight.uplit.value = uplights.shownOn.includes(screen) ? 1 : 0;
        screenLight.quiet.value = isBallScreen(screen) ? 1 : 0;
    }, [screen]);
    return (
        <group name="venue">
            {visited && (
                <FlightLoader
                    numbers={numbers}
                    low={low}
                    play={play}
                    publish={setFlight}
                />
            )}
            {home?.shade && (
                <BeachShadows base={home.shade} parked={isParked} />
            )}
            <VenueMeshes
                built={built}
                screen={screen}
                materials={
                    showHome ? { ...materials, halos: homeHalos } : materials
                }
            />
            {/* Warm the court's own buffers and shaders, even when the
                home camera looks away from the court. */}
            {built !== play && (
                <WarmCopies characterFade={false}>
                    <VenueMeshes
                        built={play}
                        screen={VenueScreen.Match}
                        materials={materials}
                    />
                </WarmCopies>
            )}
            {course && !flying && (
                <WarmCopies characterFade={false}>
                    <VenueMeshes
                        built={course}
                        screen={VenueScreen.Course}
                        materials={materials}
                    />
                </WarmCopies>
            )}
        </group>
    );
}

function VenueMeshes({
    built,
    screen,
    materials,
}: {
    built: SeasideSet;
    screen: VenueScreen;
    materials: ReturnType<typeof useVenueResources>;
}) {
    const { kit, halos, streaks, turning, train } = materials;
    // The shaders move the corners, so nothing is culled by where they stood.
    return (
        <>
            <LobbyModels meshes={built.beach} />
            <KitMeshes
                parts={built.parts}
                kit={kit}
                courtBacks={built.courtBacks}
            />
            <group name="venue-bulbs" visible={rides.litOn.includes(screen)}>
                <KitMeshes parts={built.lit.parts} kit={kit} />
            </group>
            {built.glows.map((set) => (
                <group
                    key={set.screens.join()}
                    name={`venue-glows-${set.screens.join("-")}`}
                    visible={set.screens.includes(screen)}
                >
                    <Lamps
                        halos={set.halos}
                        streaks={set.streaks}
                        materials={{ halos, streaks }}
                    />
                </group>
            ))}
            {built.beams && (
                <mesh
                    name="venue-beams"
                    geometry={built.beams}
                    material={materials.beams}
                    visible={beamSweep.shownOn.includes(screen)}
                    renderOrder={0.7}
                    frustumCulled={false}
                />
            )}
            {built.dressing.map((group) => (
                <group
                    key={group.screens.join()}
                    name={`venue-${group.screens.join("-")}`}
                    visible={group.screens.includes(screen)}
                >
                    <KitMeshes parts={group.parts} kit={kit} />
                </group>
            ))}
            {(["matte", "glow"] as const).map((name) => {
                const geometry = built.turning[name];
                return (
                    geometry && (
                        <mesh
                            key={name}
                            geometry={geometry}
                            material={turning[name]}
                            frustumCulled={false}
                        />
                    )
                );
            })}
            {train &&
                (["matte", "glow"] as const).map((name) => {
                    const geometry = built.train[name];
                    return (
                        geometry && (
                            <mesh
                                key={name}
                                geometry={geometry}
                                material={train[name]}
                                frustumCulled={false}
                            />
                        )
                    );
                })}
        </>
    );
}

/** One group's still pieces, a mesh for each of the kit's materials. */
function KitMeshes({
    parts,
    kit,
    courtBacks,
}: {
    courtBacks?: SeasideSet["courtBacks"];
    parts: Partial<Record<KitMaterial, BufferGeometry | null>>;
    kit: Partial<Record<KitMaterial, Material>>;
}) {
    return (["matte", "glow", "leaf"] as const).map((name) => {
        const geometry = parts[name];
        const material = kit[name];
        return (
            geometry &&
            material &&
            (name === "matte" && courtBacks ? (
                <CourtBackdrop
                    key={name}
                    courtBacks={courtBacks}
                    material={material}
                />
            ) : (
                <mesh
                    key={name}
                    geometry={geometry}
                    material={material}
                    frustumCulled={false}
                />
            ))
        );
    });
}

/** The close and wide indices share their vertices and the same draw. */
export function CourtBackdrop({
    courtBacks,
    material,
}: {
    courtBacks: NonNullable<SeasideSet["courtBacks"]>;
    material: Material;
}) {
    const ref = useRef<Mesh>(null);
    const eye = useMemo(() => new Vector3(), []);
    const placedAt = useRef(-1);
    const clock = useThree((state) => state.clock);
    const show = (camera: Camera) => {
        if (ref.current)
            ref.current.geometry = courtBacks.bounds.containsPoint(
                camera.getWorldPosition(eye),
            )
                ? courtBacks.inside
                : courtBacks.full;
    };
    useRigPlaced((camera) => {
        placedAt.current = clock.elapsedTime;
        show(camera);
    });
    useFrame(({ camera }) => {
        if (placedAt.current !== clock.elapsedTime) show(camera);
    });
    useBeforeCapture((camera) => {
        const mesh = ref.current;
        const previous = mesh?.geometry;
        show(camera);
        return () => {
            if (mesh && previous) mesh.geometry = previous;
        };
    });
    return (
        <mesh
            ref={ref}
            geometry={courtBacks.inside}
            material={material}
            frustumCulled={false}
        />
    );
}

/** One group's lamps: their soft glows, and their streaks on the sea. */
function Lamps({
    halos,
    streaks,
    materials,
}: {
    halos: BufferGeometry;
    streaks: BufferGeometry;
    materials: { halos: Material; streaks: Material };
}) {
    return (
        [
            ["streaks", streaks, materials.streaks, 0.6],
            ["halos", halos, materials.halos, 0.7],
        ] as const
    ).map(
        ([name, geometry, material, order]) =>
            hasTriangles(geometry) && (
                <mesh
                    key={name}
                    geometry={geometry}
                    material={material}
                    //  After the sky, which would cover them, and before
                    //  the court's glass.
                    renderOrder={order}
                    frustumCulled={false}
                />
            ),
    );
}
