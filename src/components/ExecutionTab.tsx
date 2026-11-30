import {
  Heading,
  Button,
  VStack,
  useToast,
  Divider,
  Code,
  Alert,
  AlertDescription,
  AlertIcon,
  AlertTitle,
  HStack,
} from "@chakra-ui/react";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import { FC, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { SUPPORTED_PLATFORM_ARCHS } from "src/constants/global";
import { useGetPath } from "src/hooks/useGetPath";
import { usePathSeparator } from "src/hooks/usePathSeparator";
import { bedAtom, fastaAtom, filesAtom, paramsAtom, vcfPathAtom } from "src/jotai/execute";
import { osAtom } from "src/jotai/os";
import { joinPath, quoteArg } from "src/lib/path";

const spaces = "  ";

export const ExecutionTab: FC<{ onFinish: () => void }> = ({ onFinish }) => {
  const toast = useToast();
  const { t } = useTranslation();
  const [status, setStatus] = useState<"idle" | "executing" | "finished">("idle");
  const [indexesOut, setIndexesOut] = useState("");
  const [cmdOut, setCmdOut] = useState("");
  const [fasta] = useAtom(fastaAtom);
  const [bed] = useAtom(bedAtom);
  const files = useAtomValue(filesAtom);
  const outRef = useRef<HTMLDivElement | null>(null);
  const os = useAtomValue(osAtom);
  const params = useAtomValue(paramsAtom);
  const tempPath = useGetPath("temp");
  const pathSep = usePathSeparator();
  const setVcfPath = useSetAtom(vcfPathAtom);
  const strVcfPath = tempPath ? `${tempPath}${pathSep}str_calls.vcf.gz` : "";

  useEffect(() => {
    const off = electron.on("hipstr-output", (result: string | { exitCode: number; vcfPath?: string }) => {
      if (typeof result === "string") {
        setCmdOut((prev) => `${prev}\n${result}`);
        setTimeout(() => {
          outRef.current?.scrollTo({ top: outRef.current.scrollHeight, left: 0 });
        }, 1);
      } else {
        if (result.exitCode && result.exitCode !== 0) {
          toast({
            title: t("commandExecutionFailed"),
            status: "error",
          });
        }
        setVcfPath(result.vcfPath || strVcfPath);
        setStatus("finished");
      }
    });
    return () => {
      off?.();
    };
  }, [strVcfPath, setVcfPath, toast, t]);

  const bamPaths = (files as { path: string }[]).map((file) => file.path);

  // Display-only preview of the HipSTR invocation (actual execution uses argument arrays with shell: false)
  const allParams: Record<string, string | boolean | string[]> = {
    fasta,
    regions: bed,
    "str-vcf": strVcfPath,
    ...params,
    bams: bamPaths,
  };

  const formattedParams = Object.entries(allParams)
    .map(([name, value]) => {
      let valueStr = "";
      if (value && value !== true) {
        valueStr = ` ${quoteArg(Array.isArray(value) ? value.join(",") : `${value}`, os.platform)}`;
      }
      const separator = os.platform === "win32" ? " " : ` \\\n${spaces}`;
      return `${separator}--${name}${valueStr}`;
    })
    .join("");

  const hipstrPath = joinPath(
    pathSep,
    os.resourcesPath,
    "binaries",
    "hipstr",
    `${os.platform}-${os.arch}`,
    os.platform === "win32" ? "HipSTR.exe" : "HipSTR"
  );
  const cmdStr = `${quoteArg(hipstrPath, os.platform)}${formattedParams}`;

  const osSupported = SUPPORTED_PLATFORM_ARCHS.includes(`${os.platform}-${os.arch}`);
  const validParameters = osSupported && !!fasta && !!bed && bamPaths.length > 0;
  return (
    <VStack gap="2" alignItems="flex-start" pb="4">
      <Heading as="h3" size="sm">
        {t("commandToExecute")}
      </Heading>

      <Code
        ref={outRef}
        display="flex"
        whiteSpace="pre-wrap"
        flexGrow={1}
        w="100%"
        overflowY="auto"
        overflowX="auto"
        h="575px"
        bg="#eeeeec"
        color="#111416"
      >
        {!cmdOut ? cmdStr : ""}
        {indexesOut ? `${indexesOut}\n\n\n` : ""}
        {cmdOut}
      </Code>

      {!osSupported && (
        <Alert status="error">
          <AlertIcon />
          <AlertTitle>{t("osArchitectureNotSupported", { os: os.platform, arch: os.arch })}</AlertTitle>
          <AlertDescription>
            {t("osArchitectureNotSupportedDescription", { supported: SUPPORTED_PLATFORM_ARCHS.join(", ") })}
          </AlertDescription>
        </Alert>
      )}

      <Divider mt="4" />
      <HStack>
        <Button
          size="sm"
          isDisabled={!validParameters || status === "executing"}
          onClick={async () => {
            setIndexesOut("");
            setCmdOut("");
            setStatus("executing");
            // Check fasta index
            if (!(await electron.hasIndexFile(fasta))) {
              setIndexesOut((prev) => `${prev}\n${t("fastaIndexNotFoundCreating")}`);
              const res = await electron.indexFile(fasta);
              if (!res.ok) {
                setIndexesOut((prev) => `${prev}\n${t("couldNotCreateIndexFileSkipping")}`);
              }
            }
            // Check sample alignment indexes
            for (const bamPath of bamPaths) {
              if (!(await electron.hasIndexFile(bamPath))) {
                setIndexesOut((prev) => `${prev}\n${bamPath} ${t("indexNotFoundCreating")}`);
                const res = await electron.indexFile(bamPath);
                if (!res.ok) {
                  setIndexesOut((prev) => `${prev}\n${t("couldNotCreateIndexFileSkipping")}`);
                }
              }
            }
            setCmdOut((prev) => `${prev ? "\n" : ""}${cmdStr}`);
            // Execute HipSTR directly via fixed IPC handler (shell: false)
            try {
              await electron.runHipstr({
                fasta,
                bed,
                bams: bamPaths,
                params,
              });
            } catch (err) {
              console.error(err);
              toast({
                title: t("commandExecutionFailed"),
                description: err instanceof Error ? err.message : String(err),
                status: "error",
              });
              setStatus("idle");
            }
          }}
        >
          {t("execute")}
        </Button>
        <Button
          size="sm"
          ml={2}
          isDisabled={status !== "finished"}
          onClick={async () => {
            try {
              await electron.saveLastLog();
            } catch (err) {
              console.error(err);
              alert(t("failedToSaveLogFile"));
            }
          }}
        >
          {t("saveLog")}
        </Button>
        <Button
          size="sm"
          ml={2}
          isDisabled={status !== "finished"}
          onClick={async () => {
            try {
              await electron.saveLastVcf(t("vcfFiles"));
            } catch (err) {
              console.error(err);
              alert(t("failedToSaveVcfFile"));
            }
          }}
        >
          {t("saveVcf")}
        </Button>
        <Button size="sm" ml={2} isDisabled={status !== "finished"} onClick={onFinish}>
          {t("continue")}
        </Button>
      </HStack>
    </VStack>
  );
};
