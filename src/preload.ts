import { contextBridge, ipcRenderer } from "electron";

export type PlatformInfo = {
  arch: string;
  platform: string;
  pathSep: string;
  resourcesPath: string;
  tempPath: string;
  version: string;
  env: "development" | "production";
};

export type RunHipstrRequest = {
  fasta: string;
  bed: string;
  bams: string[];
  params: Record<string, string | number | boolean>;
};

const ALLOWED_ON_CHANNELS = new Set(["hipstr-output", "toggle-hidden-menu"]);

const electronHandler = {
  getPlatformInfo: (): Promise<PlatformInfo> => ipcRenderer.invoke("getPlatformInfo"),
  getTelemetryEnabled: (): Promise<boolean> => ipcRenderer.invoke("getTelemetryEnabled"),
  setTelemetryEnabled: (enabled: boolean): Promise<boolean> => ipcRenderer.invoke("setTelemetryEnabled", enabled),
  selectInputFiles: (options: {
    title: string;
    buttonLabel: string;
  }): Promise<{ canceled: boolean; files: { path: string; size: number }[] }> =>
    ipcRenderer.invoke("selectInputFiles", options),
  selectFile: (options: {
    title?: string;
    buttonLabel?: string;
    properties?: Array<"openFile" | "openDirectory">;
  }): Promise<{ canceled: boolean; filePaths: string[] }> => ipcRenderer.invoke("selectFile", options),
  readTextFile: (filePath: string): Promise<string> => ipcRenderer.invoke("readTextFile", filePath),
  readVcfFile: (filePath: string): Promise<{ content: string; sha256: string }> =>
    ipcRenderer.invoke("readVcfFile", filePath),
  getFileSha256: (filePath: string): Promise<string> => ipcRenderer.invoke("getFileSha256", filePath),
  hasIndexFile: (filePath: string): Promise<boolean> => ipcRenderer.invoke("hasIndexFile", filePath),
  indexFile: (filePath: string): Promise<{ ok: boolean; error?: string }> => ipcRenderer.invoke("indexFile", filePath),
  runHipstr: (req: RunHipstrRequest): Promise<{ vcfPath: string }> => ipcRenderer.invoke("runHipstr", req),
  saveLastLog: (): Promise<{ canceled: boolean; filePath?: string }> => ipcRenderer.invoke("saveLastLog"),
  saveLastVcf: (vcfFilterName?: string): Promise<{ canceled: boolean; filePath?: string }> =>
    ipcRenderer.invoke("saveLastVcf", vcfFilterName),
  saveExcelFile: (options: {
    data: Uint8Array;
    defaultPath: string;
  }): Promise<{ canceled: boolean; filePath?: string }> => ipcRenderer.invoke("saveExcelFile", options),
  on: (channel: "hipstr-output" | "toggle-hidden-menu", listener: (...args: any[]) => void) => {
    if (!ALLOWED_ON_CHANNELS.has(channel)) {
      throw new Error(`Unsupported IPC channel: ${channel}`);
    }
    const subscription = (_event: Electron.IpcRendererEvent, ...args: any[]) => listener(...args);
    ipcRenderer.on(channel, subscription);
    return () => ipcRenderer.removeListener(channel, subscription);
  },
};

contextBridge.exposeInMainWorld("electron", electronHandler);

export type ElectronHandler = typeof electronHandler;
