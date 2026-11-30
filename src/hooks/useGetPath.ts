import { useEffect, useState } from "react";

export const useGetPath = (name: "temp") => {
  const [value, setValue] = useState("");

  useEffect(() => {
    if (name !== "temp") return;
    (async () => {
      const info = await electron.getPlatformInfo();
      setValue(info.tempPath);
    })();
  }, [name]);

  return value;
};
