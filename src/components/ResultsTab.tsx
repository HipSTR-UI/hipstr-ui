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
  Heading,
  Box,
  Link,
  Code,
  Alert,
  AlertIcon,
  AlertTitle,
  AlertDescription,
  Popover,
  PopoverTrigger,
  PopoverContent,
  PopoverArrow,
  PopoverCloseButton,
  PopoverBody,
} from "@chakra-ui/react";
import { Info } from "lucide-react";
import { FC, useMemo, useState } from "react";
import { FileParameter } from "src/components/FileParameter";
import { useAtom, useAtomValue } from "jotai";
import { bedAtom, vcfPathAtom, resultsMarkersAtom, markerSamplesMapAtom } from "src/jotai/execute";
import { osAtom } from "src/jotai/os";
import { getSamplesAndMarkersMap, SampleValues, VcfMetadata } from "src/lib/vcf";
import { getMarkersMap, Marker, parseBed } from "src/lib/bed";
import { useReactTable, getCoreRowModel, flexRender, getPaginationRowModel } from "@tanstack/react-table";
import { useTranslation } from "react-i18next";
import { ParentSize } from "@visx/responsive";
import { Group } from "@visx/group";
import { scaleBand, scaleLinear } from "@visx/scale";
import { AxisBottom, AxisLeft } from "@visx/axis";
import { Bar, LinePath } from "@visx/shape";
import { normalizeAllele } from "src/lib/allele";
import { buildResultsExcelBuffer, ExcelProvenance } from "src/lib/excel";

export const ResultsTab: FC<{ onFinish: () => void }> = () => {
  const [vcfPath, setVcfPath] = useAtom(vcfPathAtom);
  const [bedPath] = useAtom(bedAtom);
  const toast = useToast();
  const [markers, setMarkers] = useAtom(resultsMarkersAtom);
  const [markerSamplesMap, setMarkerSamplesMap] = useAtom(markerSamplesMapAtom);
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

      {provenance && (
        <Box borderWidth="1px" borderRadius="md" p={3} bg="gray.50" w="100%" fontSize="xs">
          <VStack align="flex-start" spacing={1}>
            <Text>
              <strong>Analysed loci (BED):</strong> {provenance.bedLoci.length} ({provenance.vcfLoci.length} called in
              VCF)
            </Text>
            <Text>
              <strong>BED SHA-256:</strong> <Code fontSize="xs">{provenance.bedSha256}</Code>
            </Text>
            <Text>
              <strong>VCF SHA-256:</strong> <Code fontSize="xs">{provenance.vcfSha256}</Code>
            </Text>
          </VStack>
        </Box>
      )}

      {provenance && provenance.missingFromVcf.length > 0 && (
        <Alert status="warning" fontSize="sm">
          <AlertIcon />
          <Box>
            <AlertTitle>Uncalled BED loci ({provenance.missingFromVcf.length})</AlertTitle>
            <AlertDescription>
              The following loci from the BED file have no calls in the VCF and are marked as <strong>NC</strong>:{" "}
              {provenance.missingFromVcf.join(", ")}
            </AlertDescription>
          </Box>
        </Alert>
      )}

      {markerSamplesMap && Object.keys(markerSamplesMap).length > 0 && (
        <ResultsTable markers={markers} markerSamplesMap={markerSamplesMap} provenance={provenance} />
      )}
    </VStack>
  );
};

const ResultsTable: FC<{
  markers: Marker[];
  markerSamplesMap: { [sampleId: string]: { [markerId: string]: SampleValues } };
  provenance: ExcelProvenance | null;
}> = ({ markers: markersFromProps, markerSamplesMap, provenance }) => {
  const [markerSearchTerm, setMarkerSearchTerm] = useState("");
  const [sampleSearchTerm, setSampleSearchTerm] = useState("");
  const [selectedColumns, setSelectedColumns] = useState<string[]>([
    "gt",
    "gb",
    "q",
    "pq",
    "allele1",
    "allele2",
    "dp",
  ]);
  const [pageIndex, setPageIndex] = useState(0);
  const [pageSize, setPageSize] = useState(10);
  const [selectedSample, setSelectedSample] = useState<string | null>(null);
  const { t } = useTranslation();

  const columnDescriptions: { [key: string]: { title: string; desc: string } } = {
    gt: { title: "GT", desc: t("gtDesc") },
    gb: { title: "GB", desc: t("gbDesc") },
    q: { title: "Q", desc: t("qDesc") },
    pq: { title: "PQ", desc: t("pqDesc") },
    dp: { title: "DP", desc: t("dpDesc") },
    period: { title: "PERIOD", desc: t("periodDesc") },
    ref: { title: "Ref allele", desc: t("refDesc") },
  };

  const { markers, data } = useMemo(() => {
    // Include ALL BED markers in order, plus any extra markers present in the VCF
    const markerSet = new Set<string>();
    markersFromProps.forEach((m) => markerSet.add(m.name));
    Object.values(markerSamplesMap).forEach((sampleMarkers) => {
      Object.keys(sampleMarkers).forEach((marker) => markerSet.add(marker));
    });
    const markers = Array.from(markerSet).filter((marker) =>
      marker.toLowerCase().includes(markerSearchTerm.toLowerCase())
    );

    const rows: Record<string, any>[] = [];
    Object.entries(markerSamplesMap).forEach(([sample, markerValues]) => {
      if (!sample.toLowerCase().includes(sampleSearchTerm.toLowerCase())) {
        return;
      }

      const row: Record<string, any> = { sample };
      markers.forEach((marker) => {
        const values = markerValues[marker];
        const mk = markersFromProps.find((m) => m.name === marker);
        if (values) {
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
          if (selectedColumns.includes("allele1")) row[`${marker}_allele1`] = normalizeAllele(values.allele1, marker);
          if (selectedColumns.includes("allele2")) row[`${marker}_allele2`] = normalizeAllele(values.allele2, marker);
          if (selectedColumns.includes("dp")) row[`${marker}_dp`] = values.dp;
        } else {
          // Explicitly mark uncalled loci so they are never silently omitted
          if (selectedColumns.includes("gt")) {
            row[`${marker}_gt1`] = "NC";
            row[`${marker}_gt2`] = "NC";
          }
          if (selectedColumns.includes("gb")) {
            row[`${marker}_gb1`] = "NC";
            row[`${marker}_gb2`] = "NC";
          }
          if (selectedColumns.includes("q")) row[`${marker}_q`] = "NC";
          if (selectedColumns.includes("pq")) row[`${marker}_pq`] = "NC";
          if (selectedColumns.includes("ref")) row[`${marker}_ref`] = mk?.refAllele ?? "";
          if (selectedColumns.includes("period")) row[`${marker}_period`] = mk?.period ?? "";
          if (selectedColumns.includes("allele1")) row[`${marker}_allele1`] = "NC";
          if (selectedColumns.includes("allele2")) row[`${marker}_allele2`] = "NC";
          if (selectedColumns.includes("dp")) row[`${marker}_dp`] = "NC";
        }
      });
      rows.push(row);
    });
    return { markers, data: rows };
  }, [markersFromProps, markerSamplesMap, markerSearchTerm, sampleSearchTerm, selectedColumns]);

  const columns = useMemo(() => {
    const infoLabel = (
      <Box>
        <Text fontWeight={600} mb={1}>
          ISFG nomenclature adjustments
        </Text>
        <Text fontSize="xs" textAlign="left" mb={1}>
          HipSTR genotype calls are correct, but four markers require nomenclature adjustments to align with forensic
          reporting standards.
        </Text>
        <Text fontSize="xs" textAlign="left" mb={1}>
          Affected markers: D19S433, D21S11, Penta D, Penta E.
        </Text>
        <Link
          href="https://doi.org/10.1016/j.fsigen.2022.102676"
          isExternal
          color="blue.500"
          fontSize="xs"
          textAlign="left"
        >
          📄 Read the paper
        </Link>
      </Box>
    );

    const alleleHeader = (label: string) => (
      <HStack spacing={1} justifyContent="center">
        <Text>{label}</Text>
        <Popover placement="top" trigger="hover" openDelay={200} closeOnBlur>
          <PopoverTrigger>
            <span>
              <Info size={14} color="#718096" />
            </span>
          </PopoverTrigger>
          <PopoverContent maxW="sm">
            <PopoverArrow />
            <PopoverCloseButton />
            <PopoverBody textTransform="none" letterSpacing="normal" fontWeight={500}>
              {infoLabel}
            </PopoverBody>
          </PopoverContent>
        </Popover>
      </HStack>
    );

    const cols: any[] = [
      {
        header: t("sample"),
        accessorKey: "sample",
        cell: ({ getValue }: any) => (
          <Button variant="link" size="sm" onClick={() => setSelectedSample(getValue() as string)}>
            {getValue() as string}
          </Button>
        ),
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
        { key: "allele1", header: alleleHeader(t("allele1")), accessorKey: `${marker}_allele1` },
        { key: "allele2", header: alleleHeader(t("allele2")), accessorKey: `${marker}_allele2` },
        { key: "dp", header: t("dp"), accessorKey: `${marker}_dp` },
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

    await electron.saveExcelFile({ data: buffer, defaultPath: "results.xlsx" });
  };

  const selectedMarkerForCharts = useMemo(() => {
    return markers[0] || null;
  }, [markers]);

  const chartValues = useMemo(() => {
    if (!selectedSample || !selectedMarkerForCharts) return null as any;
    const values = (markerSamplesMap[selectedSample] || {})[selectedMarkerForCharts];
    if (!values) return null as any;
    const a1 = normalizeAllele(values.allele1 as any, selectedMarkerForCharts as any);
    const a2 = normalizeAllele(values.allele2 as any, selectedMarkerForCharts as any);
    if (a1 === null || a2 === null) return null as any;
    const minVal = Math.min(a1, a2);
    const maxVal = Math.max(a1, a2);
    const xMin = minVal - 1;
    const xMax = maxVal + 1;
    const dpNum = Number(values.dp || 0);
    return { a1, a2, xMin, xMax, dp: dpNum };
  }, [selectedSample, selectedMarkerForCharts, markerSamplesMap]);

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
          <Input
            placeholder={t("searchByMarker")}
            value={markerSearchTerm}
            onChange={(e) => setMarkerSearchTerm(e.target.value)}
            size="sm"
          />
          <Button size="sm" onClick={handleExportToExcel} flexShrink={0}>
            {t("exportToExcel")}
          </Button>
        </HStack>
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
          ].map(({ key, label }) => {
            const info = columnDescriptions[key];
            return (
              <HStack key={key} spacing={1}>
                <Checkbox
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
                {info && (
                  <Popover placement="top" trigger="hover" openDelay={200} closeOnBlur>
                    <PopoverTrigger>
                      <span>
                        <Info size={14} color="#718096" />
                      </span>
                    </PopoverTrigger>
                    <PopoverContent maxW="sm">
                      <PopoverArrow />
                      <PopoverCloseButton />
                      <PopoverBody textTransform="none" letterSpacing="normal" fontWeight={500}>
                        <Box>
                          <Text fontWeight={600} mb={1}>
                            {info.title}
                          </Text>
                          <Text fontSize="xs" textAlign="left">
                            {info.desc}
                          </Text>
                        </Box>
                      </PopoverBody>
                    </PopoverContent>
                  </Popover>
                )}
              </HStack>
            );
          })}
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
                <Td key={cell.id} textAlign="center">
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

      {selectedSample && chartValues && (
        <VStack alignSelf="stretch" spacing={4} w="100%" maxW="95vw">
          <Heading as="h3" size="sm">
            {t("sampleInformation", { sample: selectedSample })}
          </Heading>
          <HStack alignItems="stretch" spacing={4} w="100%">
            <ChartCard title={t("electropherogram") as string}>
              <ParentSize>
                {({ width, height }) => (
                  <Electropherogram
                    width={width}
                    height={height}
                    a1={chartValues.a1}
                    a2={chartValues.a2}
                    dp={chartValues.dp}
                    xMin={chartValues.xMin}
                    xMax={chartValues.xMax}
                  />
                )}
              </ParentSize>
            </ChartCard>
            <ChartCard title={t("histogram") as string}>
              <ParentSize>
                {({ width, height }) => (
                  <PerSampleHistogram
                    width={width}
                    height={height}
                    a1={chartValues.a1}
                    a2={chartValues.a2}
                    dp={chartValues.dp}
                    xMin={chartValues.xMin}
                    xMax={chartValues.xMax}
                  />
                )}
              </ParentSize>
            </ChartCard>
          </HStack>
          <Text fontSize="sm">{t("schematicVisualizationDisclaimer")}</Text>
        </VStack>
      )}
    </VStack>
  );
};

const margin = { top: 10, right: 20, bottom: 30, left: 40 };

const ChartCard: FC<{ title: string; children: any }> = ({ title, children }) => {
  return (
    <VStack alignItems="stretch" spacing={2} flexGrow={1} minH="360px">
      <Heading as="h3" size="sm">
        {title}
      </Heading>
      <Box borderWidth="1px" borderRadius="md" p={2} flexGrow={1} minH="320px">
        {children}
      </Box>
    </VStack>
  );
};

const Electropherogram: FC<{
  width: number;
  height: number;
  a1: number;
  a2: number;
  dp: number;
  xMin: number;
  xMax: number;
}> = ({ width, height, a1, a2, dp, xMin, xMax }) => {
  const innerWidth = Math.max(0, width - margin.left - margin.right);
  const innerHeight = Math.max(0, height - margin.top - margin.bottom);

  const xScale = scaleLinear<number>({ domain: [xMin, xMax], range: [0, innerWidth] });
  const yScale = scaleLinear<number>({ domain: [0, Math.max(1, dp) * 1.2], range: [innerHeight, 0] });

  const minTick = Math.ceil(xMin);
  const maxTick = Math.floor(xMax);
  const integerTicks = Array.from({ length: maxTick - minTick + 1 }, (_, i) => minTick + i);

  const tickValues = [...integerTicks];
  if (!Number.isInteger(a1)) {
    tickValues.push(a1);
  }
  if (!Number.isInteger(a2)) {
    tickValues.push(a2);
  }

  const sortedTickValues = Array.from(new Set(tickValues)).sort((a, b) => a - b);

  const sigma = 0.08;
  const points: { x: number; y: number }[] = [];
  const steps = 240;
  const effectiveDp = a1 !== a2 ? dp / 2 : dp;
  for (let i = 0; i <= steps; i++) {
    const x = xMin + ((xMax - xMin) * i) / steps;
    const y1 = effectiveDp * Math.exp(-((x - a1) * (x - a1)) / (2 * sigma * sigma));
    const y2 = effectiveDp * Math.exp(-((x - a2) * (x - a2)) / (2 * sigma * sigma));
    const y = Math.max(y1, y2);
    points.push({ x, y });
  }

  return (
    <svg width={width} height={height}>
      <Group left={margin.left} top={margin.top}>
        <AxisLeft scale={yScale} tickFormat={(v) => `${v}`} />
        <AxisBottom
          top={innerHeight}
          scale={xScale}
          tickValues={sortedTickValues}
          tickFormat={(v) => {
            const num = v as number;
            return Number.isInteger(num) ? `${num}` : `${num.toFixed(1)}`;
          }}
        />
        <LinePath
          data={points}
          x={(d) => xScale(d.x)}
          y={(d) => yScale(d.y)}
          stroke="#e91e63"
          strokeWidth={2}
          curve={undefined}
        />
      </Group>
    </svg>
  );
};

const PerSampleHistogram: FC<{
  width: number;
  height: number;
  a1: number;
  a2: number;
  dp: number;
  xMin: number;
  xMax: number;
}> = ({ width, height, a1, a2, dp, xMin, xMax }) => {
  const innerWidth = Math.max(0, width - margin.left - margin.right);
  const innerHeight = Math.max(0, height - margin.top - margin.bottom);

  const domainNumbers = Array.from(new Set([xMin, a1, a2, xMax])).sort((aa, bb) => aa - bb);
  const domain = domainNumbers.map((v) => v.toFixed(1));

  const xScale = scaleBand<string>({ domain, range: [0, innerWidth], padding: 0.25 });
  const yScale = scaleLinear<number>({ domain: [0, Math.max(1, dp) * 1.2], range: [innerHeight, 0] });

  const uniqueAlleles = a1 === a2 ? [a1] : [a1, a2];
  const bars = uniqueAlleles.map((allele, index) => ({
    key: `${allele.toFixed(1)}-${index}`,
    label: allele.toFixed(1),
    value: a1 !== a2 ? dp / 2 : dp,
  }));

  return (
    <svg width={width} height={height}>
      <Group left={margin.left} top={margin.top}>
        <AxisLeft scale={yScale} tickFormat={(v) => `${v}`} />
        <AxisBottom top={innerHeight} scale={xScale} />
        {bars.map((d) => {
          const x = xScale(d.label);
          const barWidth = xScale.bandwidth();
          const y = yScale(d.value);
          const barHeight = innerHeight - y;
          if (x === undefined || Number.isNaN(y)) return null;
          return <Bar key={d.key} x={x} y={y} width={barWidth} height={barHeight} fill="#03a9f4" />;
        })}
      </Group>
    </svg>
  );
};
