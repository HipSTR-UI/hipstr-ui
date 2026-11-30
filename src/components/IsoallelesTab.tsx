import {
  VStack,
  useToast,
  Button,
  Table,
  Tbody,
  Td,
  Th,
  Thead,
  Tr,
  HStack,
  Input,
  Center,
  Checkbox,
  Select,
  Text,
} from "@chakra-ui/react";
import { FC, useMemo, useState } from "react";
import { FileParameter } from "src/components/FileParameter";
import { useAtom, useAtomValue } from "jotai";
import { bedAtom, vcfPathAtom } from "src/jotai/execute";
import { osAtom } from "src/jotai/os";
import { getSamplesAndMarkersMap, SampleValues } from "src/lib/vcf";
import { getMarkersMap, Marker, parseBed } from "src/lib/bed";
import { useReactTable, getCoreRowModel, flexRender, getPaginationRowModel } from "@tanstack/react-table";
import { useTranslation } from "react-i18next";
import { buildResultsExcelBuffer, ExcelProvenance } from "src/lib/excel";

export const IsoallelesTab: FC<{ onFinish: () => void }> = () => {
  const [vcfPath, setVcfPath] = useAtom(vcfPathAtom);
  const [bedPath] = useAtom(bedAtom);
  const toast = useToast();
  const [markers, setMarkers] = useState<Marker[]>([]);
  const [markerSamplesMap, setMarkerSamplesMap] = useState<{
    [sampleId: string]: { [markerId: string]: SampleValues };
  }>({});
  const [provenance, setProvenance] = useState<ExcelProvenance | null>(null);
  const os = useAtomValue(osAtom);
  const { t } = useTranslation();

  return (
    <VStack gap="4" alignItems="flex-start" pb="4">
      <FileParameter
        label="VCF file"
        value={vcfPath}
        onChange={(path) => {
          if (!/\.vcf|\.vcf\.gz$/i.test(path)) {
            toast({
              title: t("fileDoesntHaveVcfGzExtension"),
              status: "error",
            });
            return;
          }
          setVcfPath(path);
        }}
      />

      <Button
        size="sm"
        isDisabled={!vcfPath || !bedPath}
        onClick={async () => {
          if (!vcfPath) {
            toast({
              title: t("vcfFileIsRequired"),
              status: "error",
            });
            return;
          }
          try {
            const [bedContent, bedSha256, vcfData] = await Promise.all([
              electron.readTextFile(bedPath),
              electron.getFileSha256(bedPath),
              electron.readVcfFile(vcfPath),
            ]);
            const parsedMarkers = parseBed(bedContent);
            setMarkers(parsedMarkers);
            const markersMap = getMarkersMap(parsedMarkers);
            const result = getSamplesAndMarkersMap(vcfData.content, markersMap);
            if (!result) {
              return;
            }
            setMarkerSamplesMap(result.markerSamplesMap);
            setProvenance({
              appVersion: os.version,
              bedPath,
              bedSha256,
              bedLoci: parsedMarkers.map((m) => m.name),
              vcfPath,
              vcfSha256: vcfData.sha256,
              vcfLoci: result.vcfMarkers,
              missingFromVcf: result.missingFromVcf,
              vcfMeta: result.vcfMeta,
            });
          } catch (err) {
            console.error(err);
            toast({
              title: t("errorExtractingVcfFile"),
              description: err instanceof Error ? err.message : String(err),
              status: "error",
            });
          }
        }}
      >
        {t("start")}
      </Button>
      {markerSamplesMap && Object.keys(markerSamplesMap).length > 0 && (
        <ResultsTable markers={markers} markerSamplesMap={markerSamplesMap} provenance={provenance} />
      )}
    </VStack>
  );
};

function getLetterFromIndex(index: number) {
  if (index < 0) {
    return "";
  }
  return String.fromCharCode(65 + index);
}

const LEFT_ALIGN_COLUMNS = ["seq1", "seq2"];

const ResultsTable: FC<{
  markers: Marker[];
  markerSamplesMap: { [sampleId: string]: { [markerId: string]: SampleValues } };
  provenance: ExcelProvenance | null;
}> = ({ markers: markersFromProps, markerSamplesMap, provenance }) => {
  const [markerSearchTerm, setMarkerSearchTerm] = useState("");
  const [sampleSearchTerm, setSampleSearchTerm] = useState("");
  const [selectedColumns, setSelectedColumns] = useState<string[]>([
    "ref",
    "allele1",
    "allele2",
    "seq1",
    "seq2",
  ]);
  const [pageIndex, setPageIndex] = useState(0);
  const [pageSize, setPageSize] = useState(10);
  const { t } = useTranslation();

  const { markers, data, isoallelesList } = useMemo(() => {
    const isoallelesList: string[] = [];
    const markerSet = new Set<string>();
    Object.values(markerSamplesMap).forEach((sampleMarkers) => {
      Object.keys(sampleMarkers).forEach((marker) => markerSet.add(marker));
    });
    const markers = Array.from(markerSet).filter((marker) =>
      marker.toLowerCase().includes(markerSearchTerm.toLowerCase())
    );

    const rows: Record<string, any>[] = [];
    Object.entries(markerSamplesMap).forEach(([sample, markerValues]) => {
      const marker = markerSearchTerm;
      if (!marker || !sample.toLowerCase().includes(sampleSearchTerm.toLowerCase())) {
        return;
      }
      const mk = markersFromProps.find((m) => m.name === marker);
      const values = markerValues[marker];
      if (
        !values ||
        ((values.seq1 === values.ref || values.allele1 !== mk?.refAllele) &&
          (values.seq2 === values.ref || values.allele2 !== mk?.refAllele))
      ) {
        return;
      }

      const row: Record<string, any> = { sample };
      if (values.allele1 === mk?.refAllele && values.seq1 !== values.ref && !isoallelesList.includes(values.seq1)) {
        isoallelesList.push(values.seq1);
      }
      const isoalleleIndex1 = isoallelesList.indexOf(values.seq1);
      if (values.allele2 === mk?.refAllele && values.seq2 !== values.ref && !isoallelesList.includes(values.seq2)) {
        isoallelesList.push(values.seq2);
      }
      const isoalleleIndex2 = isoallelesList.indexOf(values.seq2);
      if (selectedColumns.includes("gt")) {
        const [gt1, gt2] = values.gt?.split("|") || ["", ""];
        row[`${marker}_gt1`] = gt1;
        row[`${marker}_gt2`] = gt2;
      }
      if (selectedColumns.includes("gb")) {
        const [gb1, gb2] = values.gb?.split("|") || ["", ""];
        row[`${marker}_gb1`] = gb1;
        row[`${marker}_gb2`] = gb2;
      }
      if (selectedColumns.includes("q")) row[`${marker}_q`] = values.q;
      if (selectedColumns.includes("pq")) row[`${marker}_pq`] = values.pq;
      if (selectedColumns.includes("ref")) row[`${marker}_ref`] = mk?.refAllele;
      if (selectedColumns.includes("period")) row[`${marker}_period`] = mk?.period;
      if (selectedColumns.includes("allele1"))
        row[`${marker}_allele1`] = values.allele1 + getLetterFromIndex(isoalleleIndex1);
      if (selectedColumns.includes("allele2"))
        row[`${marker}_allele2`] = values.allele2 + getLetterFromIndex(isoalleleIndex2);
      if (selectedColumns.includes("dp")) row[`${marker}_dp`] = values.dp;
      if (selectedColumns.includes("seq1")) row[`${marker}_seq1`] = values.seq1;
      if (selectedColumns.includes("seq2")) row[`${marker}_seq2`] = values.seq2;

      rows.push(row);
    });
    return { markers, data: rows, isoallelesList };
  }, [markersFromProps, markerSamplesMap, markerSearchTerm, sampleSearchTerm, selectedColumns]);

  const columns = useMemo(() => {
    const cols: any[] = [
      {
        header: t("sample"),
        accessorKey: "sample",
      },
    ];

    markers.forEach((marker) => {
      const subColumns = [
        { key: "gt", header: t("gt1"), accessorKey: `${marker}_gt1` },
        { key: "gt", header: t("gt2"), accessorKey: `${marker}_gt2` },
        { key: "gb", header: t("gb1"), accessorKey: `${marker}_gb1` },
        { key: "gb", header: t("gb2"), accessorKey: `${marker}_gb2` },
        { key: "q", header: t("q"), accessorKey: `${marker}_q` },
        { key: "pq", header: t("pq"), accessorKey: `${marker}_pq` },
        { key: "ref", header: t("refAllele"), accessorKey: `${marker}_ref` },
        { key: "period", header: t("period"), accessorKey: `${marker}_period` },
        { key: "allele1", header: t("allele1"), accessorKey: `${marker}_allele1` },
        { key: "allele2", header: t("allele2"), accessorKey: `${marker}_allele2` },
        { key: "dp", header: t("dp"), accessorKey: `${marker}_dp` },
        { key: "seq1", header: t("seq1"), accessorKey: `${marker}_seq1` },
        { key: "seq2", header: t("seq2"), accessorKey: `${marker}_seq2` },
      ].filter((col) => selectedColumns.includes(col.key));

      cols.push({
        id: marker,
        header: () => <Center bg="gray.100">{marker}</Center>,
        columns: subColumns.map(({ header, accessorKey }) => ({
          header,
          accessorKey,
        })),
      });
    });

    return cols;
  }, [markers, selectedColumns, t]);

  const table = useReactTable({
    data,
    columns,
    getCoreRowModel: getCoreRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    state: {
      pagination: {
        pageIndex,
        pageSize,
      },
    },
    onPaginationChange: (updater) => {
      if (typeof updater === "function") {
        const newState = updater({ pageIndex, pageSize });
        setPageIndex(newState.pageIndex);
        setPageSize(newState.pageSize);
      } else {
        setPageIndex(updater.pageIndex);
        setPageSize(updater.pageSize);
      }
    },
  });

  const handleExportToExcel = async () => {
    const buffer = await buildResultsExcelBuffer({
      sheetName: t("results"),
      sampleHeader: t("sample"),
      markers,
      getSubColumns: (marker) => {
        const cols: { accessorKey: string; header: string }[] = [];
        for (const key of selectedColumns) {
          if (key === "gt") {
            cols.push({ accessorKey: `${marker}_gt1`, header: t("gt1") });
            cols.push({ accessorKey: `${marker}_gt2`, header: t("gt2") });
          } else if (key === "gb") {
            cols.push({ accessorKey: `${marker}_gb1`, header: t("gb1") });
            cols.push({ accessorKey: `${marker}_gb2`, header: t("gb2") });
          } else if (key === "q") {
            cols.push({ accessorKey: `${marker}_q`, header: t("q") });
          } else if (key === "pq") {
            cols.push({ accessorKey: `${marker}_pq`, header: t("pq") });
          } else if (key === "ref") {
            cols.push({ accessorKey: `${marker}_ref`, header: t("refAllele") });
          } else if (key === "period") {
            cols.push({ accessorKey: `${marker}_period`, header: t("period") });
          } else if (key === "allele1") {
            cols.push({ accessorKey: `${marker}_allele1`, header: t("allele1") });
          } else if (key === "allele2") {
            cols.push({ accessorKey: `${marker}_allele2`, header: t("allele2") });
          } else if (key === "dp") {
            cols.push({ accessorKey: `${marker}_dp`, header: t("dp") });
          } else if (key === "seq1") {
            cols.push({ accessorKey: `${marker}_seq1`, header: t("seq1") });
          } else if (key === "seq2") {
            cols.push({ accessorKey: `${marker}_seq2`, header: t("seq2") });
          }
        }
        return cols;
      },
      rows: data,
      provenance: provenance ?? {
        appVersion: "unknown",
        bedPath: "",
        bedSha256: "",
        bedLoci: markersFromProps.map((m) => m.name),
        vcfPath: "",
        vcfSha256: "",
        vcfLoci: markers,
        missingFromVcf: [],
      },
    });

    await electron.saveExcelFile({ data: buffer, defaultPath: "isoalleles.xlsx" });
  };

  const marker = markersFromProps.find((m) => m.name === markerSearchTerm);
  const refSequence = Object.entries(markerSamplesMap)[0]?.[1]?.[markerSearchTerm]?.ref;
  return (
    <VStack alignSelf="stretch" spacing={4}>
      <VStack spacing={4} alignSelf="flex-start">
        <HStack spacing={4} alignSelf="stretch">
          <Input
            placeholder={t("searchBySample")}
            value={sampleSearchTerm}
            onChange={(e) => setSampleSearchTerm(e.target.value)}
            size="sm"
          />
          <Select
            size="sm"
            placeholder={t("selectMarker")}
            value={markerSearchTerm}
            onChange={(e) => setMarkerSearchTerm(e.target.value)}
            color={!markerSearchTerm ? "red.500" : ""}
          >
            {markersFromProps.map((m) => (
              <option key={m.name} value={m.name}>
                {m.name}
              </option>
            ))}
          </Select>
          <Button size="sm" onClick={handleExportToExcel} flexShrink={0}>
            {t("exportToExcel")}
          </Button>
        </HStack>
        {marker && (
          <IsoallelesTable refAllele={marker.refAllele} refSequence={refSequence} isoallelesList={isoallelesList} />
        )}
        <HStack spacing={2}>
          {[
            { key: "gt", label: t("gt") },
            { key: "gb", label: t("gb") },
            { key: "q", label: t("q") },
            { key: "pq", label: t("pq") },
            { key: "ref", label: t("refAllele") },
            { key: "period", label: t("period") },
            { key: "allele1", label: t("allele1") },
            { key: "allele2", label: t("allele2") },
            { key: "dp", label: t("dp") },
            { key: "seq1", label: t("seq1") },
            { key: "seq2", label: t("seq2") },
          ].map(({ key, label }) => (
            <Checkbox
              key={key}
              isChecked={selectedColumns.includes(key)}
              onChange={(e) => {
                if (e.target.checked) {
                  setSelectedColumns([...selectedColumns, key]);
                } else {
                  setSelectedColumns(selectedColumns.filter((col) => col !== key));
                }
              }}
            >
              {label}
            </Checkbox>
          ))}
        </HStack>
      </VStack>
      <Table variant="simple" size="sm">
        <Thead>
          {table.getHeaderGroups().map((headerGroup) => (
            <Tr key={headerGroup.id}>
              {headerGroup.headers.map((header) => (
                <Th key={header.id} colSpan={header.colSpan} textAlign="center">
                  {header.isPlaceholder ? null : flexRender(header.column.columnDef.header, header.getContext())}
                </Th>
              ))}
            </Tr>
          ))}
        </Thead>
        <Tbody>
          {table.getRowModel().rows.map((row) => (
            <Tr key={row.id}>
              {row.getVisibleCells().map((cell) => (
                <Td
                  key={cell.id}
                  textAlign={LEFT_ALIGN_COLUMNS.includes(cell.column.id.split("_")[1]) ? "left" : "center"}
                  fontFamily={LEFT_ALIGN_COLUMNS.includes(cell.column.id.split("_")[1]) ? "mono" : ""}
                >
                  {flexRender(cell.column.columnDef.cell, cell.getContext())}
                </Td>
              ))}
            </Tr>
          ))}
        </Tbody>
      </Table>
      <HStack spacing={2} alignSelf="flex-start">
        <Button onClick={() => table.setPageIndex(0)} isDisabled={!table.getCanPreviousPage()} size="sm">
          {"<<"}
        </Button>
        <Button onClick={() => table.previousPage()} isDisabled={!table.getCanPreviousPage()} size="sm">
          {"<"}
        </Button>
        <Button onClick={() => table.nextPage()} isDisabled={!table.getCanNextPage()} size="sm">
          {">"}
        </Button>
        <Button
          onClick={() => table.setPageIndex(table.getPageCount() - 1)}
          isDisabled={!table.getCanNextPage()}
          size="sm"
        >
          {">>"}
        </Button>
        <Text>
          Page {table.getState().pagination.pageIndex + 1} of {table.getPageCount()}
        </Text>
        <Select
          value={table.getState().pagination.pageSize}
          onChange={(e) => {
            table.setPageSize(Number(e.target.value));
          }}
          size="sm"
          w="120px"
        >
          {[10, 20, 30, 40, 50].map((pageSize) => (
            <option key={pageSize} value={pageSize}>
              Show {pageSize}
            </option>
          ))}
        </Select>
      </HStack>
    </VStack>
  );
};

const IsoallelesTable: FC<{
  refAllele: number;
  refSequence: string;
  isoallelesList: string[];
}> = ({ refAllele, refSequence, isoallelesList }) => {
  const { t } = useTranslation();

  const highlightDifferences = (sequence: string) => {
    return sequence.split("").map((char, i) => {
      if (i >= refSequence.length || char !== refSequence[i]) {
        return (
          <Text as="span" color="red" key={i}>
            {char}
          </Text>
        );
      }
      return char;
    });
  };

  return (
    <VStack spacing={2} w="100%">
      <Table variant="simple" size="sm">
        <Thead>
          <Tr>
            <Th>{t("allele")}</Th>
            <Th>{t("sequence")}</Th>
          </Tr>
        </Thead>
        <Tbody>
          <Tr>
            <Td fontFamily="mono">{refAllele}</Td>
            <Td fontFamily="mono">{refSequence}</Td>
          </Tr>
          {isoallelesList.map((isoallele, index) => (
            <Tr key={isoallele}>
              <Td fontFamily="mono">
                {refAllele}
                {getLetterFromIndex(index)}
              </Td>
              <Td fontFamily="mono">{highlightDifferences(isoallele)}</Td>
            </Tr>
          ))}
        </Tbody>
      </Table>
    </VStack>
  );
};
