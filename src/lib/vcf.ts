import { Marker } from "src/lib/bed";

export type SampleValues = {
  gt: string;
  gb: string;
  q: string;
  pq: string;
  dp: string;
  allele1: number;
  allele2: number;
  ref: string;
  seq1: string;
  seq2: string;
};

export type VcfMetadata = {
  command?: string;
  reference?: string;
};

export type ParsedVcfResult = {
  samples: string[];
  markerSamplesMap: {
    [sampleId: string]: {
      [markerId: string]: SampleValues;
    };
  };
  vcfMeta: VcfMetadata;
  vcfMarkers: string[];
  missingFromVcf: string[];
  missingFromBed: string[];
};

export function getSamplesAndMarkersMap(
  vcfContent: string,
  markersMap: { [markerId: string]: Marker }
): ParsedVcfResult | null {
  const markerSamplesMap: {
    [sampleId: string]: {
      [markerId: string]: SampleValues;
    };
  } = {};
  const lines = vcfContent.split(/\r?\n/);
  let samples: string[] = [];
  const vcfMeta: VcfMetadata = {};
  const vcfMarkers: string[] = [];

  try {
    let isAfterChrom = false;
    for (const line of lines) {
      if (!line.trim()) {
        continue;
      }
      if (line.startsWith("##command=")) {
        vcfMeta.command = line.slice("##command=".length);
      } else if (line.startsWith("##reference=")) {
        vcfMeta.reference = line.slice("##reference=".length);
      } else if (line.startsWith("#CHROM")) {
        samples = line.split("\t").slice(9);
        samples.forEach((sample) => {
          markerSamplesMap[sample] = {};
        });
        isAfterChrom = true;
      } else if (isAfterChrom && !line.startsWith("#")) {
        const markerId = line.split("\t")[2];
        if (markerId) {
          vcfMarkers.push(markerId);
        }
      }
    }

    const bedMarkerNames = Object.keys(markersMap);
    const bedMarkerSet = new Set(bedMarkerNames);
    const vcfMarkerSet = new Set(vcfMarkers);

    const missingFromVcf = bedMarkerNames.filter((m) => !vcfMarkerSet.has(m));
    const missingFromBed = vcfMarkers.filter((m) => !bedMarkerSet.has(m));

    if (missingFromVcf.length > 0 || missingFromBed.length > 0) {
      const details: string[] = [
        `The VCF loci do not exactly match the BED file.`,
        `BED loci: ${bedMarkerNames.length} | VCF loci: ${vcfMarkers.length}`,
      ];
      if (missingFromVcf.length > 0) {
        details.push(`In BED but missing from VCF (${missingFromVcf.length}): ${missingFromVcf.join(", ")}`);
      }
      if (missingFromBed.length > 0) {
        details.push(`In VCF but missing from BED (${missingFromBed.length}): ${missingFromBed.join(", ")}`);
      }
      details.push("", "Do you want to continue?");

      if (!confirm(details.join("\n"))) {
        return null;
      }
    }

    for (const line of lines) {
      if (!line.trim() || line.startsWith("#")) {
        continue;
      }

      try {
        const [, , id, ref, alt, , , , format, ...values] = line.split("\t");
        const altList = alt?.split(",");

        values.forEach((sampleValues, index) => {
          if (!sampleValues) {
            return;
          }

          try {
            if (!format.startsWith("GT:GB:Q:PQ:DP")) {
              throw new Error("Invalid format, expecting GT:GB:Q:PQ:DP");
            }

            const [gt, gb, q, pq, dp] = sampleValues.split(":");
            const [bp1, bp2] = gb ? gb.split("|") : [];

            if (!markersMap[id]) {
              console.warn(`Marker ${id} not found in markers map`);
              return;
            }

            const allele1 = gb ? markersMap[id].refAllele + parseInt(bp1, 10) / markersMap[id].period : null;
            const allele2 = gb ? markersMap[id].refAllele + parseInt(bp2, 10) / markersMap[id].period : null;

            const [gt1, gt2] = gt
              .split("|")
              .map((val) => parseInt(val, 10))
              .slice(0, 2);

            const seq1 = gt1 === 0 ? ref : altList[gt1 - 1];
            const seq2 = gt2 === 0 ? ref : altList[gt2 - 1];

            markerSamplesMap[samples[index]][id] = {
              gt,
              gb,
              q,
              pq,
              dp,
              allele1,
              allele2,
              ref,
              seq1,
              seq2,
            };
          } catch (error) {
            console.error(`Error processing sample values for marker ${id}:`, error);
          }
        });
      } catch (error) {
        console.error("Error processing VCF record:", error);
      }
    }
  } catch (error) {
    console.error("Error parsing VCF content:", error);
    throw error;
  }

  const bedMarkerNames = Object.keys(markersMap);
  const vcfMarkerSet = new Set(vcfMarkers);
  const bedMarkerSet = new Set(bedMarkerNames);

  return {
    samples,
    markerSamplesMap,
    vcfMeta,
    vcfMarkers,
    missingFromVcf: bedMarkerNames.filter((m) => !vcfMarkerSet.has(m)),
    missingFromBed: vcfMarkers.filter((m) => !bedMarkerSet.has(m)),
  };
}
