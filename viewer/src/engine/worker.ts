/// <reference lib="webworker" />
import type { Reply, Request } from "./messages";

const PYODIDE_VERSION = "314.0.8";
const INDEX_URL = `https://cdn.jsdelivr.net/pyodide/v${PYODIDE_VERSION}/full/`;
const UPLOAD_DIR = "/home/pyodide/upload";
const REPLAY_DIR = "/home/pyodide/replay";
const REPLAY_FILES = ["workload.npz", "workload_validation.npz"];

interface PyModule {
  inspect_file: (path: string, name: string) => string;
  check: (path: string, name: string, mapping: string, dayfirst: boolean) => string;
  check_locations: (text: string, warehouse: string) => string;
  profile_sales: (path: string, name: string, mapping: string, dayfirst: boolean) => string;
  profile_state: (settings: string) => string;
  run: (
    path: string,
    name: string,
    mapping: string,
    dayfirst: boolean,
    settings: string,
    progress: (policy: string, done: number, total: number) => void,
  ) => string;
  run_scenario: (
    workload: string,
    validation: string,
    scenario: string,
    seeds: string,
    progress: (message: string) => void,
  ) => string;
}

interface Pyodide {
  loadPackage: (names: string[]) => Promise<void>;
  unpackArchive: (buffer: ArrayBuffer, format: string, options: { extractDir: string }) => void;
  pyimport: (name: string) => PyModule & { install: (name: string) => Promise<void> };
  FS: { mkdirTree: (path: string) => void; writeFile: (path: string, data: Uint8Array) => void };
}

let pyodide: Pyodide | null = null;
let engine: PyModule | null = null;
let file: { path: string; name: string } | null = null;
let replayReady = false;
let scipyReady = false;

const post = (reply: Reply) => self.postMessage(reply);

async function init(bundleUrl: string) {
  if (engine) return;
  post({ type: "status", message: "Loading Python in your browser" });
  const { loadPyodide } = await import(/* @vite-ignore */ `${INDEX_URL}pyodide.mjs`);
  pyodide = (await loadPyodide({ indexURL: INDEX_URL })) as Pyodide;
  post({ type: "status", message: "Loading numpy and pandas" });
  await pyodide.loadPackage(["numpy", "pandas", "pyyaml"]);
  post({ type: "status", message: "Loading the Scentra engine" });
  const bundle = await (await fetch(bundleUrl)).arrayBuffer();
  pyodide.unpackArchive(bundle, "zip", { extractDir: "/home/pyodide" });
  pyodide.FS.mkdirTree(UPLOAD_DIR);
  engine = pyodide.pyimport("scentra.browser");
  post({ type: "status", message: "Engine ready" });
}

async function handle(request: Request): Promise<unknown> {
  if (request.type === "init") return init(request.bundleUrl);
  if (!pyodide || !engine) throw new Error("engine not loaded");
  if (request.type === "scenario") return scenario(pyodide, engine, request);
  if (request.type === "profile-state")
    return JSON.parse(engine.profile_state(JSON.stringify(request.settings)));
  if (request.type === "locations")
    return JSON.parse(engine.check_locations(request.text, JSON.stringify(request.warehouse)));
  if (request.type === "inspect") {
    const name = request.name.replace(/[^\w.-]/g, "_");
    if (/\.xlsx?$|\.xlsm$/i.test(name)) {
      post({ type: "status", message: "Loading the Excel reader" });
      await pyodide.loadPackage(["micropip"]);
      await pyodide.pyimport("micropip").install("openpyxl");
    }
    const path = `${UPLOAD_DIR}/${name}`;
    pyodide.FS.writeFile(path, new Uint8Array(request.bytes));
    file = { path, name };
    return JSON.parse(engine.inspect_file(path, name));
  }
  if (!file) throw new Error("no file loaded");
  const mapping = JSON.stringify(request.mapping);
  if (request.type === "profile-sales")
    return JSON.parse(engine.profile_sales(file.path, file.name, mapping, request.dayfirst));
  if (request.type === "check") {
    return JSON.parse(engine.check(file.path, file.name, mapping, request.dayfirst));
  }
  return JSON.parse(
    engine.run(
      file.path,
      file.name,
      mapping,
      request.dayfirst,
      JSON.stringify(request.settings),
      (policy, done, total) => post({ type: "progress", policy, done, total }),
    ),
  );
}

async function scenario(
  py: Pyodide,
  module: PyModule,
  request: Extract<Request, { type: "scenario" }>,
): Promise<unknown> {
  if (!replayReady) {
    post({ type: "scenario-progress", message: "Downloading the replay data (4 MB)" });
    py.FS.mkdirTree(REPLAY_DIR);
    for (const name of REPLAY_FILES) {
      const response = await fetch(`${request.dataBase}${name}`);
      if (!response.ok) throw new Error(`${name}: ${response.status}`);
      py.FS.writeFile(`${REPLAY_DIR}/${name}`, new Uint8Array(await response.arrayBuffer()));
    }
    replayReady = true;
  }
  if (request.scenario === "G1" && !scipyReady) {
    post({ type: "scenario-progress", message: "Loading scipy for the exact optimum" });
    await py.loadPackage(["scipy"]);
    scipyReady = true;
  }
  post({ type: "scenario-progress", message: "Replaying orders" });
  return JSON.parse(
    module.run_scenario(
      `${REPLAY_DIR}/${REPLAY_FILES[0]}`,
      `${REPLAY_DIR}/${REPLAY_FILES[1]}`,
      request.scenario,
      JSON.stringify(request.seeds),
      (message) => post({ type: "scenario-progress", message }),
    ),
  );
}

self.onmessage = async (event: MessageEvent<Request>) => {
  const request = event.data;
  try {
    const payload = await handle(request);
    post({ id: request.id, type: "done", payload });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    post({
      id: request.id,
      type: "failed",
      message: message.split("\n").filter(Boolean).slice(-1)[0] ?? message,
    });
  }
};
