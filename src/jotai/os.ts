import { atomWithDefault } from "jotai/utils";
import type { PlatformInfo } from "src/preload";

/**
 * Atom for storing platform, architecture, and runtime paths.
 */
export const osAtom = atomWithDefault<Promise<PlatformInfo>>(async () => {
  return await electron.getPlatformInfo();
});
