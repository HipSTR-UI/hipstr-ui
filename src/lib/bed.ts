export type Marker = {
  chrom: string;
  start: number;
  end: number;
  period: number;
  refAllele: number;
  name: string;
};

export function parseBed(bedContent: string): Marker[] {
  const lines = bedContent.split(/\r?\n/);
  const markers: Marker[] = [];
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#") || line.startsWith("track") || line.startsWith("browser")) {
      continue;
    }
    const [chrom, start, end, period, refAllele, name] = line.split("\t");
    if (!chrom || !name) {
      continue;
    }
    markers.push({
      chrom,
      start: parseInt(start, 10),
      end: parseInt(end, 10),
      period: parseInt(period, 10),
      refAllele: parseInt(refAllele, 10),
      name: name.trim(),
    });
  }
  return markers;
}

export function getMarkersMap(markers: Marker[]) {
  const markersMap: { [markerId: string]: Marker } = {};
  markers.forEach((marker) => {
    markersMap[marker.name] = marker;
  });
  return markersMap;
}
