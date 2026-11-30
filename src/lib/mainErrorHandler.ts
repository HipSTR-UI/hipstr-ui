import { app, dialog } from "electron";
import { captureErrorMain, flushSentryMain } from "./sentry-main";

let handlingFatal = false;

/**
 * An uncaught exception leaves the main process in an undefined state. Worse,
 * when one is thrown while main.ts is still evaluating, the app never reaches
 * `app.on("ready")` — so a handler that merely logs leaves a live process with
 * no window and no visible error, on every platform.
 *
 * Report it, show it, then exit non-zero (which is Node's own default for an
 * uncaught exception) rather than limping on invisibly.
 */
async function handleFatal(error: Error, origin: string) {
  if (handlingFatal) {
    return;
  }
  handlingFatal = true;

  console.error(`Fatal main-process error (${origin}):`, error);

  try {
    captureErrorMain(error, { type: origin, platform: process.platform });
    await flushSentryMain();
  } catch (reportingError) {
    console.error("Failed to report fatal error:", reportingError);
  }

  try {
    // showErrorBox is usable before `ready`, which is exactly the window of
    // time in which a startup failure would otherwise be invisible.
    dialog.showErrorBox(
      "HipSTR-UI could not start",
      `${origin}\n\n${error?.stack || error?.message || String(error)}`
    );
  } catch (dialogError) {
    console.error("Failed to show error dialog:", dialogError);
  }

  app.exit(1);
}

export function setupMainProcessErrorHandlers() {
  process.on("uncaughtException", (error, origin) => {
    void handleFatal(error, origin || "uncaughtException");
  });

  // A stray rejection is reported loudly but is not necessarily fatal the way a
  // thrown exception is, so the app is left running.
  process.on("unhandledRejection", (reason) => {
    const error = reason instanceof Error ? reason : new Error(String(reason));
    console.error("Unhandled promise rejection:", error);
    try {
      captureErrorMain(error, { type: "unhandledRejection", platform: process.platform });
    } catch (reportingError) {
      console.error("Failed to report unhandled rejection:", reportingError);
    }
  });
}
