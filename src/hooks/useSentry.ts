import { useCallback } from "react";
import {
  captureErrorRenderer,
  captureMessageRenderer,
  setTagContextRenderer,
  setExtraContextRenderer,
} from "../lib/sentry-renderer";

export function useSentry() {
  const captureError = useCallback((error: Error, context?: Record<string, any>) => {
    captureErrorRenderer(error, context);
  }, []);

  const captureMessage = useCallback(
    (message: string, level: "fatal" | "error" | "warning" | "info" | "debug" = "info") => {
      captureMessageRenderer(message, level);
    },
    []
  );

  const setTag = useCallback((key: string, value: string) => {
    setTagContextRenderer(key, value);
  }, []);

  const setExtra = useCallback((key: string, value: any) => {
    setExtraContextRenderer(key, value);
  }, []);

  return {
    captureError,
    captureMessage,
    setTag,
    setExtra,
  };
}
