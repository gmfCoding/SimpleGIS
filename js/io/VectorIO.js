// Import/export helpers for common vector formats. No backend/build step is used —
// everything runs client-side via the vendor libraries loaded from CDN in index.html.
const shp = window.shp;
const toGeoJSON = window.toGeoJSON;
const JSZip = window.JSZip;
const shpwrite = window.shpwrite;
const tokml = window.tokml;

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

function extOf(name) {
  return name.slice(name.lastIndexOf(".") + 1).toLowerCase();
}

export async function importVectorFile(file) {
  const ext = extOf(file.name);
  const baseName = file.name.replace(/\.[^.]+$/, "");

  if (ext === "geojson" || ext === "json") {
    const text = await file.text();
    return { name: baseName, geojson: JSON.parse(text) };
  }

  if (ext === "zip") {
    const buf = await file.arrayBuffer();
    const geojson = await shp(buf);
    const fc = Array.isArray(geojson) ? { type: "FeatureCollection", features: geojson.flatMap((g) => g.features) } : geojson;
    return { name: baseName, geojson: fc };
  }

  if (ext === "kml") {
    const text = await file.text();
    const dom = new DOMParser().parseFromString(text, "text/xml");
    return { name: baseName, geojson: toGeoJSON.kml(dom) };
  }

  if (ext === "kmz") {
    const buf = await file.arrayBuffer();
    const zip = await JSZip.loadAsync(buf);
    const kmlEntry = Object.values(zip.files).find((f) => f.name.toLowerCase().endsWith(".kml"));
    if (!kmlEntry) throw new Error("No .kml file found inside KMZ archive");
    const text = await kmlEntry.async("text");
    const dom = new DOMParser().parseFromString(text, "text/xml");
    return { name: baseName, geojson: toGeoJSON.kml(dom) };
  }

  throw new Error(`Unsupported vector format: .${ext}`);
}

export function exportGeoJson(record) {
  const blob = new Blob([JSON.stringify(record.geojson, null, 2)], { type: "application/geo+json" });
  downloadBlob(blob, `${record.name}.geojson`);
}

export function exportShapefile(record) {
  // shp-write triggers its own zipped download of .shp/.shx/.dbf/.prj
  shpwrite.download(record.geojson, { folder: record.name, types: { point: record.name, polygon: record.name, line: record.name } });
}

export function exportKml(record) {
  const kml = tokml(record.geojson);
  const blob = new Blob([kml], { type: "application/vnd.google-earth.kml+xml" });
  downloadBlob(blob, `${record.name}.kml`);
}

export async function exportKmz(record) {
  const kml = tokml(record.geojson);
  const zip = new JSZip();
  zip.file("doc.kml", kml);
  const blob = await zip.generateAsync({ type: "blob" });
  downloadBlob(blob, `${record.name}.kmz`);
}
