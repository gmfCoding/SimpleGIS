// "Local geodatabase" substitute: bundles every layer (vector GeoJSON + raster images with
// their georeferenced bounds) plus styling and CRS info into a single portable .sgis zip file.
// Purely client-side — no server or node process is involved in reading/writing it.
import { deriveFields } from "../layers/LayerFactory.js";
const JSZip = window.JSZip;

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

export async function saveProject(layerManager, projectName = "project") {
  const zip = new JSZip();
  const manifest = { name: projectName, createdAt: new Date().toISOString(), layers: [] };

  for (const rec of layerManager.all()) {
    const entry = { id: rec.id, name: rec.name, type: rec.type, parentId: rec.parentId, visible: rec.visible, style: rec.style };
    if (rec.type === "vector") {
      entry.dataFile = `${rec.id}.geojson`;
      entry.fields = rec.fields;
      zip.file(entry.dataFile, JSON.stringify(rec.geojson));
    } else if (rec.type === "raster") {
      entry.bounds = rec.bounds; // [[south,west],[north,east]]
      entry.imageFile = `${rec.id}.png`;
      const base64 = rec.dataUrl.split(",")[1];
      zip.file(entry.imageFile, base64, { base64: true });
    }
    manifest.layers.push(entry);
  }

  zip.file("manifest.json", JSON.stringify(manifest, null, 2));
  const blob = await zip.generateAsync({ type: "blob" });
  downloadBlob(blob, `${projectName}.sgis`);
}

export async function loadProject(file) {
  const zip = await JSZip.loadAsync(await file.arrayBuffer());
  const manifest = JSON.parse(await zip.file("manifest.json").async("text"));
  const layers = [];
  for (const entry of manifest.layers) {
    if (entry.type === "vector") {
      const geojson = JSON.parse(await zip.file(entry.dataFile).async("text"));
      layers.push({ ...entry, geojson, fields: entry.fields?.length ? entry.fields : deriveFields(geojson) });
    } else if (entry.type === "raster") {
      const base64 = await zip.file(entry.imageFile).async("base64");
      layers.push({ ...entry, dataUrl: `data:image/png;base64,${base64}` });
    } else {
      layers.push(entry);
    }
  }
  return { manifest, layers };
}
