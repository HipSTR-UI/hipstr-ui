import {
  init,
  captureException,
  captureMessage,
  setTag,
  setExtra,
  SeverityLevel,
} from "@sentry/electron/renderer";
import { SENTRY_DSN } from "src/constants/global";
import { scrubSentryEvent } from "./sentry-scrub";

let sentryInitialized = false;
let telemetryEnabled = false;

export function isSentryRendererEnabled() {
  return telemetryEnabled;
}

// Initialize Sentry for renderer process ONLY when the user has explicitly opted in
export async function initSentryRenderer() {
  const enabled = await electron.getTelemetryEnabled();
  telemetryEnabled = enabled;
  if (!enabled || sentryInitialized) {
    return;
  }

  const info = await electron.getPlatformInfo();
  init({
    dsn: SENTRY_DSN,
    // Disable background performance tracing
    tracesSampleRate: 0,
    environment: info.env,
    release: info.version,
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

export async function setSentryRendererEnabled(enabled: boolean) {
  telemetryEnabled = enabled;
  if (enabled && !sentryInitialized) {
    await initSentryRenderer();
  }
}

export function captureErrorRenderer(error: Error, context?: Record<string, any>) {
  if (!telemetryEnabled || !sentryInitialized) return;
  if (context) {
    setExtra("additional_context", context);
  }
  captureException(error);
}

export function captureMessageRenderer(message: string, level: SeverityLevel = "info") {
  if (!telemetryEnabled || !sentryInitialized) return;
  captureMessage(message, level);
}

export function setTagContextRenderer(key: string, value: string) {
  if (!telemetryEnabled || !sentryInitialized) return;
  setTag(key, value);
}

export function setExtraContextRenderer(key: string, value: any) {
  if (!telemetryEnabled || !sentryInitialized) return;
  setExtra(key, value);
}
