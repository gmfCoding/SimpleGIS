// Import raster sources (PNG/JPEG/PDF) as unreferenced image layers, positioned with a
// default bounding box near the current map view until the user georeferences them.
const pdfjsLib = window.pdfjsLib;
if (pdfjsLib) {
  pdfjsLib.GlobalWorkerOptions.workerSrc = "https://unpkg.com/pdfjs-dist@3.4.120/build/pdf.worker.min.js";
}

function readAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function loadImage(dataUrl) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = dataUrl;
  });
}

async function renderPdfFirstPage(file) {
  const buf = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: buf }).promise;
  const page = await pdf.getPage(1);
  const viewport = page.getViewport({ scale: 2 });
  const canvas = document.createElement("canvas");
  canvas.width = viewport.width;
  canvas.height = viewport.height;
  await page.render({ canvasContext: canvas.getContext("2d"), viewport }).promise;
  return canvas.toDataURL("image/png");
}

export function computeDefaultBounds(map, aspect) {
  const b = map.getBounds();
  const center = b.getCenter();
  const halfW = (b.getEast() - b.getWest()) * 0.25;
  const halfH = aspect >= 1 ? halfW / aspect : (b.getNorth() - b.getSouth()) * 0.25;
  const halfW2 = aspect >= 1 ? halfW : halfH * aspect;
  return [[center.lat - halfH, center.lng - halfW2], [center.lat + halfH, center.lng + halfW2]];
}

export async function importRasterFile(file, map) {
  const ext = file.name.slice(file.name.lastIndexOf(".") + 1).toLowerCase();
  const name = file.name.replace(/\.[^.]+$/, "");
  let dataUrl;
  if (ext === "pdf") {
    if (!pdfjsLib) throw new Error("pdf.js failed to load");
    dataUrl = await renderPdfFirstPage(file);
  } else if (["png", "jpg", "jpeg"].includes(ext)) {
    dataUrl = await readAsDataUrl(file);
  } else {
    throw new Error(`Unsupported raster format: .${ext}`);
  }
  const img = await loadImage(dataUrl);
  const aspect = img.width / img.height;
  const bounds = computeDefaultBounds(map, aspect);
  return { name, dataUrl, width: img.width, height: img.height, bounds, georeferenced: false };
}
