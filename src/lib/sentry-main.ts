import {
  init,
  captureException,
  captureMessage,
  setTag,
  setExtra,
  flush,
  SeverityLevel,
} from "@sentry/electron/main";
import { SENTRY_DSN } from "src/constants/global";
import { app } from "electron";
import { scrubSentryEvent } from "./sentry-scrub";

let sentryInitialized = false;
let telemetryEnabled = false;

export function isSentryMainEnabled() {
  return telemetryEnabled;
}

// Initialize Sentry for main process ONLY when the user has explicitly opted in
export function initSentryMain(enabled: boolean) {
  telemetryEnabled = enabled;
  if (!enabled || sentryInitialized) {
    return;
  }

  init({
    dsn: SENTRY_DSN,
    // Disable background performance tracing
    tracesSampleRate: 0,
    // Set environment (fixed: dev server URL present => development)
    environment: MAIN_WINDOW_VITE_DEV_SERVER_URL ? "development" : "production",
    // Add release information
    release: app.getVersion(),
    beforeSend(event: any) {
      if (!telemetryEnabled) {
        return null;
      }
      return scrubSentryEvent(event);
    },
    beforeBreadcrumb(breadcrumb: any) {
      if (!telemetryEnabled) {
        return null;
      }
      return breadcrumb;
    },
    debug: false,
  });

  sentryInitialized = true;
}

export function setSentryMainEnabled(enabled: boolean) {
  telemetryEnabled = enabled;
  if (enabled && !sentryInitialized) {
    initSentryMain(true);
  }
}

export function captureErrorMain(error: Error, context?: Record<string, any>) {
  if (!telemetryEnabled || !sentryInitialized) return;
  if (context) {
    setExtra("additional_context", context);
  }
  captureException(error);
}

export function captureMessageMain(message: string, level: SeverityLevel = "info") {
  if (!telemetryEnabled || !sentryInitialized) return;
  captureMessage(message, level);
}

export function setTagContextMain(key: string, value: string) {
  if (!telemetryEnabled || !sentryInitialized) return;
  setTag(key, value);
}

export function setExtraContextMain(key: string, value: any) {
  if (!telemetryEnabled || !sentryInitialized) return;
  setExtra(key, value);
}

export async function flushSentryMain() {
  if (!telemetryEnabled || !sentryInitialized) return;
  await flush(2000);
}
