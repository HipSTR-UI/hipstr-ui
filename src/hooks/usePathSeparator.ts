import { useEffect, useState } from "react";

export const usePathSeparator = () => {
  const [sep, setSep] = useState("/");

  useEffect(() => {
    (async () => {
      const info = await electron.getPlatformInfo();
      setSep(info.pathSep);
    })();
  }, []);

  return sep;
};
