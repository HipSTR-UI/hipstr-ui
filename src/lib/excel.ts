import ExcelJS from "exceljs";
import type { VcfMetadata } from "src/lib/vcf";

export type ExcelSubColumn = {
  accessorKey: string;
  header: string;
};

export type ExcelProvenance = {
  appVersion: string;
  bedPath: string;
  bedSha256: string;
  bedLoci: string[];
  vcfPath: string;
  vcfSha256: string;
  vcfLoci: string[];
  missingFromVcf: string[];
  vcfMeta?: VcfMetadata;
};

export async function buildResultsExcelBuffer(params: {
  sheetName: string;
  sampleHeader: string;
  markers: string[];
  getSubColumns: (marker: string) => ExcelSubColumn[];
  rows: Record<string, any>[];
  provenance: ExcelProvenance;
}): Promise<Uint8Array> {
  const { sheetName, sampleHeader, markers, getSubColumns, rows, provenance } = params;

  const workbook = new ExcelJS.Workbook();
  workbook.created = new Date();

  // ---- Sheet 1: Results ----
  const sheet = workbook.addWorksheet(sheetName || "Results");

  const firstRow: string[] = [""];
  const secondRow: string[] = [sampleHeader];
  const orderedKeys: string[] = ["sample"];
  const merges: Array<{ startCol: number; endCol: number }> = [];

  let colCursor = 2; // 1-based Excel column index; column 1 is Sample
  for (const marker of markers) {
    const subCols = getSubColumns(marker);
    if (subCols.length === 0) continue;

    firstRow.push(marker);
    for (let i = 1; i < subCols.length; i++) {
      firstRow.push("");
    }
    if (subCols.length > 1) {
      merges.push({ startCol: colCursor, endCol: colCursor + subCols.length - 1 });
    }
    for (const sub of subCols) {
      secondRow.push(sub.header);
      orderedKeys.push(sub.accessorKey);
    }
    colCursor += subCols.length;
  }

  sheet.addRow(firstRow);
  sheet.addRow(secondRow);

  for (const merge of merges) {
    sheet.mergeCells(1, merge.startCol, 1, merge.endCol);
  }

  sheet.getRow(1).font = { bold: true };
  sheet.getRow(2).font = { bold: true };

  for (const row of rows) {
    sheet.addRow(orderedKeys.map((key) => row[key] ?? ""));
  }

  // ---- Sheet 2: Provenance ----
  const provSheet = workbook.addWorksheet("Provenance");
  provSheet.columns = [
    { header: "Field", key: "field", width: 30 },
    { header: "Value", key: "value", width: 90 },
  ];
  provSheet.getRow(1).font = { bold: true };

  const provRows: Array<{ field: string; value: string | number }> = [
    { field: "HipSTR-UI Version", value: provenance.appVersion },
    { field: "Export Timestamp (UTC)", value: new Date().toISOString() },
    { field: "BED File Path", value: provenance.bedPath || "N/A" },
    { field: "BED SHA-256", value: provenance.bedSha256 || "N/A" },
    { field: "Analysed Loci Count (BED)", value: provenance.bedLoci.length },
    { field: "Analysed Loci (BED)", value: provenance.bedLoci.join(", ") || "None" },
    { field: "VCF File Path", value: provenance.vcfPath || "N/A" },
    { field: "VCF SHA-256", value: provenance.vcfSha256 || "N/A" },
    { field: "Called Loci Count (VCF)", value: provenance.vcfLoci.length },
    {
      field: "Uncalled BED Loci (Missing from VCF)",
      value: provenance.missingFromVcf.length > 0 ? provenance.missingFromVcf.join(", ") : "None",
    },
    { field: "VCF ##command Header", value: provenance.vcfMeta?.command || "N/A" },
    { field: "VCF ##reference Header", value: provenance.vcfMeta?.reference || "N/A" },
  ];

  for (const r of provRows) {
    provSheet.addRow(r);
  }

  const buffer = await workbook.xlsx.writeBuffer();
  return new Uint8Array(buffer as ArrayBuffer);
}
