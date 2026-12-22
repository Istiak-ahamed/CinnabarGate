export interface DesktopInfo {
  version: string;
  isPackaged: boolean;
  userDataPath: string;
  logFilePath: string | null;
  installDir: string;
  hasUninstaller: boolean;
  uninstallerPath: string | null;
  gatewayUrl: string;
}

export interface UpdaterEvent {
  state: "checking" | "available" | "up-to-date" | "downloading" | "downloaded" | "error" | "dev" | "checked";
  version?: string;
  percent?: number;
  message?: string;
}

export interface CinnabarDesktopBridge {
  isDesktop: boolean;
  getInfo: () => Promise<DesktopInfo>;
  checkForUpdates: () => Promise<UpdaterEvent>;
  downloadUpdate: () => Promise<{ ok: boolean }>;
  installUpdate: () => Promise<{ ok: boolean }>;
  openUninstaller: () => Promise<{ ok: boolean; reason?: string }>;
  openLogsDir: () => Promise<boolean>;
  windowMinimize: () => Promise<void>;
  windowMaximizeToggle: () => Promise<boolean>;
  windowClose: () => Promise<void>;
  windowIsMaximized: () => Promise<boolean>;
  onMaximizeChanged: (cb: (isMaximized: boolean) => void) => () => void;
  onUpdaterEvent: (cb: (event: UpdaterEvent) => void) => () => void;
}

declare global {
  interface Window {
    cinnabarDesktop?: CinnabarDesktopBridge;
  }
}

export {};
