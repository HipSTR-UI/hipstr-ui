import {
  app,
  BrowserWindow,
  ipcMain,
  dialog,
  IpcMainInvokeEvent,
  globalShortcut,
  shell,
  session,
} from "electron";
import path from "path";
import os from "os";
import process from "process";
import child_process from "child_process";
import crypto from "node:crypto";
import squirrelStartup from "electron-squirrel-startup";
import fs from "node:fs";
import zlib from "node:zlib";
import { SUPPORTED_PLATFORM_ARCHS } from "src/constants/global";
import { parameters as HIPSTR_PARAMETERS } from "src/constants/parameters";
import { initSentryMain, setSentryMainEnabled, captureErrorMain, flushSentryMain } from "./lib/sentry-main";
import { setupMainProcessErrorHandlers } from "./lib/mainErrorHandler";

// ---- Settings persistence (telemetry enabled by default; user can disable) ----

type AppSettings = {
  telemetryEnabled: boolean;
};

function getSettingsPath() {
  return path.join(app.getPath("userData"), "settings.json");
}

function readSettings(): AppSettings {
  try {
    const raw = fs.readFileSync(getSettingsPath(), "utf8");
    const parsed = JSON.parse(raw);
    return {
      telemetryEnabled: parsed?.telemetryEnabled !== false,
    };
  } catch {
    return { telemetryEnabled: true };
  }
}

function writeSettings(settings: AppSettings) {
  try {
    fs.mkdirSync(path.dirname(getSettingsPath()), { recursive: true });
    fs.writeFileSync(getSettingsPath(), JSON.stringify(settings, null, 2), "utf8");
  } catch (err) {
    console.error("Failed to persist settings:", err);
  }
}

// Initialize Sentry ONLY if the user has explicitly opted in
const initialSettings = readSettings();
initSentryMain(initialSettings.telemetryEnabled);

// Setup global error handlers for main process
setupMainProcessErrorHandlers();

// Handle creating/removing shortcuts on Windows when installing/uninstalling.
if (squirrelStartup) {
  app.quit();
}

let mainWindow: BrowserWindow;

function getResourcesPath() {
  if (__filename.indexOf("app.asar") === -1) {
    return ".";
  }
  return process.resourcesPath;
}

function getBundledBinaryPath(tool: "hipstr" | "samtools") {
  const platformArch = `${process.platform}-${process.arch}`;
  if (!SUPPORTED_PLATFORM_ARCHS.includes(platformArch)) {
    throw new Error(`Unsupported platform/architecture: ${platformArch}`);
  }
  const exeName =
    tool === "hipstr"
      ? process.platform === "win32"
        ? "HipSTR.exe"
        : "HipSTR"
      : process.platform === "win32"
        ? "samtools.exe"
        : "samtools";
  return path.join(getResourcesPath(), "binaries", tool, platformArch, exeName);
}

function computeFileSha256(filePath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash("sha256");
    const stream = fs.createReadStream(filePath);
    stream.on("data", (chunk) => hash.update(chunk));
    stream.on("end", () => resolve(hash.digest("hex")));
    stream.on("error", reject);
  });
}

function getIndexExtension(filePath: string): string | null {
  const lower = filePath.toLowerCase();
  if (lower.endsWith(".bam")) return "bai";
  if (lower.endsWith(".fa") || lower.endsWith(".fasta")) return "fai";
  if (lower.endsWith(".cram")) return "crai";
  return null;
}

const ALLOWED_HIPSTR_PARAMS = new Map<string, string>(HIPSTR_PARAMETERS.map((p) => [p.name, p.type]));

const ALLOWED_TEXT_EXTENSIONS = /\.(bed|vcf|txt)$/i;
const ALLOWED_VCF_EXTENSIONS = /\.(vcf|vcf\.gz)$/i;

const createWindow = () => {
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 915,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  // Enforce a strict Content-Security-Policy on packaged production builds
  if (!MAIN_WINDOW_VITE_DEV_SERVER_URL) {
    session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
      callback({
        responseHeaders: {
          ...details.responseHeaders,
          "Content-Security-Policy": [
            "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self' https://*.ingest.us.sentry.io; object-src 'none'; base-uri 'self'; frame-ancestors 'none'",
          ],
        },
      });
    });
  }

  // Open external HTTPS links in the user's default browser instead of spawning Electron windows
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    try {
      const parsed = new URL(url);
      if (parsed.protocol === "https:") {
        shell.openExternal(url);
      }
    } catch {
      // ignore invalid URLs
    }
    return { action: "deny" };
  });

  // Prevent main window from navigating to external origins
  mainWindow.webContents.on("will-navigate", (event, url) => {
    const allowedOrigin = MAIN_WINDOW_VITE_DEV_SERVER_URL
      ? new URL(MAIN_WINDOW_VITE_DEV_SERVER_URL).origin
      : "file://";
    if (allowedOrigin === "file://") {
      if (!url.startsWith("file://")) {
        event.preventDefault();
      }
    } else if (!url.startsWith(allowedOrigin)) {
      event.preventDefault();
    }
  });

  if (MAIN_WINDOW_VITE_DEV_SERVER_URL) {
    mainWindow.loadURL(MAIN_WINDOW_VITE_DEV_SERVER_URL);
    mainWindow.webContents.openDevTools();
  } else {
    mainWindow.loadFile(path.join(__dirname, `../renderer/${MAIN_WINDOW_VITE_NAME}/index.html`));
  }
};

app.on("ready", () => {
  createWindow();
  const acceleratorDarwin = "CommandOrControl+Shift+K";
  globalShortcut.register(acceleratorDarwin, () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send("toggle-hidden-menu");
    }
  });
});

app.on("window-all-closed", async () => {
  await flushSentryMain();

  if (process.platform !== "darwin") {
    app.quit();
  }
});

app.on("activate", () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow();
  }
});

app.on("will-quit", () => {
  globalShortcut.unregisterAll();
});

// ---- Narrow, purpose-built IPC handlers ----

ipcMain.handle("getPlatformInfo", () => {
  return {
    arch: os.arch(),
    platform: os.platform(),
    pathSep: path.sep,
    resourcesPath: getResourcesPath(),
    tempPath: app.getPath("temp"),
    version: app.getVersion(),
    env: MAIN_WINDOW_VITE_DEV_SERVER_URL ? "development" : "production",
  };
});

ipcMain.handle("getTelemetryEnabled", () => {
  return readSettings().telemetryEnabled;
});

ipcMain.handle("setTelemetryEnabled", (_event: IpcMainInvokeEvent, enabled: boolean) => {
  const next = Boolean(enabled);
  writeSettings({ telemetryEnabled: next });
  setSentryMainEnabled(next);
  return next;
});

function collectBamCramFiles(targetPath: string, out: { path: string; size: number }[]) {
  const stat = fs.lstatSync(targetPath);
  if (stat.isDirectory()) {
    for (const entry of fs.readdirSync(targetPath)) {
      collectBamCramFiles(path.join(targetPath, entry), out);
    }
  } else if (/\.(bam|cram)$/i.test(targetPath)) {
    out.push({ path: targetPath, size: stat.size });
  }
}

ipcMain.handle(
  "selectInputFiles",
  async (_event: IpcMainInvokeEvent, { title, buttonLabel }: { title: string; buttonLabel: string }) => {
    const result = await dialog.showOpenDialog(mainWindow, {
      title,
      buttonLabel,
      properties: ["openFile", "multiSelections", "openDirectory"],
    });
    if (result.canceled) {
      return { canceled: true, files: [] as { path: string; size: number }[] };
    }
    const files: { path: string; size: number }[] = [];
    for (const selectedPath of result.filePaths) {
      collectBamCramFiles(selectedPath, files);
    }
    return { canceled: false, files };
  }
);

ipcMain.handle(
  "selectFile",
  async (
    _event: IpcMainInvokeEvent,
    options: { title?: string; buttonLabel?: string; properties?: Array<"openFile" | "openDirectory"> }
  ) => {
    const allowedProps = (options?.properties ?? ["openFile"]).filter(
      (p): p is "openFile" | "openDirectory" => p === "openFile" || p === "openDirectory"
    );
    const result = await dialog.showOpenDialog(mainWindow, {
      title: options?.title,
      buttonLabel: options?.buttonLabel,
      properties: allowedProps.length > 0 ? allowedProps : ["openFile"],
    });
    return { canceled: result.canceled, filePaths: result.filePaths };
  }
);

ipcMain.handle("readTextFile", async (_event: IpcMainInvokeEvent, filePath: string) => {
  if (typeof filePath !== "string" || !ALLOWED_TEXT_EXTENSIONS.test(filePath)) {
    throw new Error("Unsupported text file type");
  }
  return fs.promises.readFile(filePath, "utf8");
});

ipcMain.handle("getFileSha256", async (_event: IpcMainInvokeEvent, filePath: string) => {
  if (typeof filePath !== "string" || !filePath) {
    throw new Error("Invalid file path");
  }
  return computeFileSha256(filePath);
});

ipcMain.handle("readVcfFile", async (_event: IpcMainInvokeEvent, filePath: string) => {
  if (typeof filePath !== "string" || !ALLOWED_VCF_EXTENSIONS.test(filePath)) {
    throw new Error("Unsupported VCF file type");
  }
  try {
    const raw = await fs.promises.readFile(filePath);
    const sha256 = crypto.createHash("sha256").update(raw).digest("hex");
    const content = filePath.toLowerCase().endsWith(".gz") ? zlib.gunzipSync(raw).toString("utf8") : raw.toString("utf8");
    return { content, sha256 };
  } catch (error) {
    console.error("Failed to read VCF file:", error);
    // Do not include filePath in telemetry context
    captureErrorMain(error as Error, { action: "readVcfFile", platform: process.platform });
    throw error;
  }
});

ipcMain.handle("hasIndexFile", async (_event: IpcMainInvokeEvent, filePath: string) => {
  if (typeof filePath !== "string") return false;
  const ext = getIndexExtension(filePath);
  if (!ext) return false;
  return fs.existsSync(`${filePath}.${ext}`);
});

ipcMain.handle("indexFile", async (_event: IpcMainInvokeEvent, filePath: string) => {
  if (typeof filePath !== "string" || !getIndexExtension(filePath)) {
    return { ok: false, error: "Unsupported file type for indexing" };
  }
  try {
    const samtoolsBin = getBundledBinaryPath("samtools");
    await new Promise<void>((resolve, reject) => {
      child_process.execFile(samtoolsBin, ["index", filePath], { windowsHide: true }, (error) => {
        if (error) {
          reject(error);
        } else {
          resolve();
        }
      });
    });
    return { ok: true };
  } catch (error) {
    console.error("samtools index failed:", error);
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
});

type RunHipstrRequest = {
  fasta: string;
  bed: string;
  bams: string[];
  params: Record<string, string | number | boolean>;
};

let lastRunLogPath: string | null = null;
let lastRunVcfPath: string | null = null;

ipcMain.handle("runHipstr", async (_event: IpcMainInvokeEvent, req: RunHipstrRequest) => {
  if (typeof req?.fasta !== "string" || !req.fasta) {
    throw new Error("FASTA path is required");
  }
  if (typeof req?.bed !== "string" || !req.bed) {
    throw new Error("BED path is required");
  }
  if (!Array.isArray(req?.bams) || req.bams.length === 0 || !req.bams.every((b) => typeof b === "string" && b)) {
    throw new Error("At least one BAM/CRAM file is required");
  }

  const hipstrBin = getBundledBinaryPath("hipstr");
  const tempPath = app.getPath("temp");
  const strVcfPath = path.join(tempPath, "str_calls.vcf.gz");
  const logFilePath = path.join(tempPath, "hipstr-log.txt");

  const args: string[] = ["--fasta", req.fasta, "--regions", req.bed, "--str-vcf", strVcfPath];

  for (const [name, value] of Object.entries(req.params ?? {})) {
    const paramType = ALLOWED_HIPSTR_PARAMS.get(name);
    if (!paramType) {
      throw new Error(`Unsupported HipSTR parameter: ${name}`);
    }
    if (paramType === "boolean") {
      if (value === true) {
        args.push(`--${name}`);
      }
    } else if (value !== undefined && value !== null && String(value) !== "") {
      args.push(`--${name}`, String(value));
    }
  }

  args.push("--bams", req.bams.join(","));

  let bedSha256 = "unavailable";
  try {
    bedSha256 = await computeFileSha256(req.bed);
  } catch {
    // ignore if unreadable
  }

  const logHandle = fs.openSync(logFilePath, "w");
  lastRunLogPath = logFilePath;
  lastRunVcfPath = strVcfPath;

  const provenanceHeader = [
    `# HipSTR-UI Version: ${app.getVersion()}`,
    `# Timestamp: ${new Date().toISOString()}`,
    `# BED File: ${req.bed}`,
    `# BED SHA-256: ${bedSha256}`,
    `# FASTA File: ${req.fasta}`,
    `# Samples (${req.bams.length}): ${req.bams.join(", ")}`,
    "",
  ].join("\n");
  fs.appendFileSync(logHandle, provenanceHeader);

  const proc = child_process.spawn(hipstrBin, args, {
    shell: false,
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
  });

  proc.stdout.on("data", (data: Buffer) => {
    const text = data.toString();
    fs.appendFileSync(logHandle, text);
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send("hipstr-output", text);
    }
  });

  proc.stderr.on("data", (data: Buffer) => {
    const text = data.toString();
    fs.appendFileSync(logHandle, text);
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send("hipstr-output", text);
    }
  });

  proc.on("error", (err) => {
    fs.appendFileSync(logHandle, `\nProcess error: ${err.message}\n`);
    fs.closeSync(logHandle);
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send("hipstr-output", { exitCode: -1, vcfPath: strVcfPath });
    }
  });

  proc.on("close", (code) => {
    try {
      fs.closeSync(logHandle);
    } catch {
      // already closed on error
    }
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send("hipstr-output", { exitCode: code ?? 0, vcfPath: strVcfPath });
    }
  });

  return { vcfPath: strVcfPath };
});

ipcMain.handle("saveLastLog", async () => {
  if (!lastRunLogPath || !fs.existsSync(lastRunLogPath)) {
    throw new Error("No execution log available to save");
  }
  const result = await dialog.showSaveDialog(mainWindow, {
    filters: [{ name: "Log files", extensions: ["txt"] }],
    defaultPath: "hipstr-log.txt",
  });
  if (result.canceled || !result.filePath) {
    return { canceled: true };
  }
  await fs.promises.copyFile(lastRunLogPath, result.filePath);
  return { canceled: false, filePath: result.filePath };
});

ipcMain.handle("saveLastVcf", async (_event: IpcMainInvokeEvent, vcfFilterName: string) => {
  if (!lastRunVcfPath || !fs.existsSync(lastRunVcfPath)) {
    throw new Error("No VCF file available to save");
  }
  const result = await dialog.showSaveDialog(mainWindow, {
    filters: [{ name: vcfFilterName || "VCF files", extensions: ["vcf.gz"] }],
    defaultPath: "str_calls.vcf.gz",
  });
  if (result.canceled || !result.filePath) {
    return { canceled: true };
  }
  await fs.promises.copyFile(lastRunVcfPath, result.filePath);
  return { canceled: false, filePath: result.filePath };
});

ipcMain.handle(
  "saveExcelFile",
  async (_event: IpcMainInvokeEvent, { data, defaultPath }: { data: Uint8Array; defaultPath: string }) => {
    const result = await dialog.showSaveDialog(mainWindow, {
      filters: [{ name: "Excel Workbook", extensions: ["xlsx"] }],
      defaultPath: defaultPath || "results.xlsx",
    });
    if (result.canceled || !result.filePath) {
      return { canceled: true };
    }
    await fs.promises.writeFile(result.filePath, Buffer.from(data));
    return { canceled: false, filePath: result.filePath };
  }
);
