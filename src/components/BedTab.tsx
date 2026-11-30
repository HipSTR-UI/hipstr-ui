import { Table, Tbody, Td, Th, Thead, Tr, useToast, VStack, Text, Button, Code } from "@chakra-ui/react";
import { useAtom } from "jotai";
import { FC, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { FileParameter } from "src/components/FileParameter";
import { bedAtom } from "src/jotai/execute";
import { Marker, parseBed } from "src/lib/bed";

export const BedTab: FC<{ onFinish: () => void }> = ({ onFinish }) => {
  const toast = useToast();
  const [bed, setBed] = useAtom(bedAtom);
  const [markers, setMarkers] = useState<Marker[]>([]);
  const [bedSha256, setBedSha256] = useState<string>("");
  const { t } = useTranslation();

  useEffect(() => {
    if (!bed) {
      setMarkers([]);
      setBedSha256("");
      return;
    }
    (async () => {
      try {
        const [content, sha256] = await Promise.all([electron.readTextFile(bed), electron.getFileSha256(bed)]);
        setMarkers(parseBed(content));
        setBedSha256(sha256);
      } catch (err) {
        console.error("Failed to read BED file:", err);
        setMarkers([]);
        setBedSha256("");
      }
    })();
  }, [bed]);

  return (
    <VStack alignItems="flex-start" pb="4">
      <FileParameter
        label={t("bedFile")}
        value={bed}
        onChange={(path) => {
          if (!/\.bed$/i.test(path)) {
            toast({
              title: t("fileDoesntHaveBedExtension"),
              status: "error",
            });
            return;
          }
          setBed(path);
        }}
      />
      {bed && (
        <VStack alignItems="flex-start" spacing={1}>
          <Text fontWeight="bold">
            {markers.length} {t("markersFound")}
          </Text>
          {bedSha256 && (
            <Text fontSize="xs" color="gray.600">
              SHA-256: <Code fontSize="xs">{bedSha256}</Code>
            </Text>
          )}
        </VStack>
      )}
      {bed && (
        <Table size="sm" variant="simple" mt={4}>
          <Thead>
            <Tr>
              <Th>{t("chromosome")}</Th>
              <Th>{t("start")}</Th>
              <Th>{t("end")}</Th>
              <Th>{t("period")}</Th>
              <Th>{t("refAllele")}</Th>
              <Th>{t("name")}</Th>
            </Tr>
          </Thead>
          <Tbody>
            {markers.map((marker, i) => (
              <Tr key={`${marker.name}-${i}`}>
                <Td>{marker.chrom}</Td>
                <Td>{marker.start}</Td>
                <Td>{marker.end}</Td>
                <Td>{marker.period}</Td>
                <Td>{marker.refAllele}</Td>
                <Td>{marker.name}</Td>
              </Tr>
            ))}
          </Tbody>
        </Table>
      )}
      <Button size="sm" onClick={onFinish}>
        {t("continue")}
      </Button>
    </VStack>
  );
};
