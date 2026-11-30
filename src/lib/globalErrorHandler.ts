import { captureErrorRenderer, captureMessageRenderer } from "./sentry-renderer";

// Global error handler for unhandled errors in renderer process.
// Note: Does NOT hook console.error so local diagnostic logs (which may contain
// file paths or VCF lines) are never sent to external services.
export function setupGlobalErrorHandlers() {
  window.addEventListener("unhandledrejection", (event) => {
    console.error("Unhandled promise rejection:", event.reason);

    if (event.reason instanceof Error) {
      captureErrorRenderer(event.reason, {
        type: "unhandledrejection",
      });
    } else {
      captureMessageRenderer("Unhandled promise rejection", "error");
    }

    event.preventDefault();
  });

  window.addEventListener("error", (event) => {
    console.error("Unhandled error:", event.error);

    if (event.error instanceof Error) {
      captureErrorRenderer(event.error, {
        type: "unhandlederror",
        lineno: event.lineno,
        colno: event.colno,
      });
    } else {
      captureMessageRenderer("Unhandled renderer error", "error");
    }
  });
}

// Setup error handlers for the main process
export function setupMainProcessErrorHandlers() {
  process.on("uncaughtException", (error) => {
    console.error("Uncaught exception:", error);
  });

  process.on("unhandledRejection", (reason) => {
    console.error("Unhandled promise rejection:", reason);
  });
}
