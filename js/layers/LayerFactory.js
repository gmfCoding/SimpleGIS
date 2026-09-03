// Builds Leaflet layers from GeoJSON / image data with consistent styling & symbology.
const L = window.L;

export const DEFAULT_STYLE = {
  mode: "single", // 'single' | 'categorized'
  color: "#4d8dff",
  weight: 2,
  fillColor: "#4d8dff",
  fillOpacity: 0.25,
  radius: 6,
  field: null,
  categories: {}, // value -> color; key-value colours are opt-in (only populated in categorized mode)
  visualiseAll: true, // draw features without a key-value colour using the default colour
};

// Fields are a persistent per-layer schema (record.fields), independent of rows: an empty
// layer can still hold fields, and deleting every row must not erase them. Falling back to
// scanning feature properties keeps imported/older data working too.
export function deriveFields(geojson) {
  const set = new Set();
  for (const f of geojson?.features || []) {
    for (const k of Object.keys(f.properties || {})) if (!k.startsWith("__")) set.add(k);
  }
  return [...set];
}

export const PALETTE = ["#4d8dff", "#ff6b6b", "#51cf66", "#ffd43b", "#cc5de8", "#22b8cf", "#ff922b", "#e64980", "#94d82d", "#748ffc"];

export function randomColor() {
  return PALETTE[Math.floor(Math.random() * PALETTE.length)];
}

// Recomputes the value -> color map for categorized symbology from the current data.
export function assignCategoryColors(geojson, field) {
  const values = [...new Set(geojson.features.map((f) => String(f.properties?.[field] ?? "")))];
  const categories = {};
  values.forEach((v, i) => { categories[v] = PALETTE[i % PALETTE.length]; });
  return categories;
}

const HIDDEN = { color: "transparent", fillColor: "transparent", fillOpacity: 0, opacity: 0, weight: 0 };

function colorFor(feature, s) {
  if (s.mode === "categorized" && s.field) {
    const key = String(feature.properties?.[s.field] ?? "");
    const color = s.categories?.[key];
    // Key-value colours are strictly opt-in (ArcGIS Pro style): a value only gets its own
    // colour once it's explicitly added to the visualisation list. Unlisted values use the
    // default colour while "visualise all" is on, and are hidden when it's off.
    if (color) return { color, fillColor: color };
    if (s.visualiseAll === false) return HIDDEN;
    return { color: s.color, fillColor: s.fillColor };
  }
  if (s.visualiseAll === false) return HIDDEN;
  return { color: s.color, fillColor: s.fillColor };
}

export function buildVectorLayer(geojson, style = {}) {
  const s = { ...DEFAULT_STYLE, ...style };
  // Give the layer its own categories map (not the shared DEFAULT_STYLE one) and keep it on
  // the record's style so auto-assigned colours persist and show up in the legend.
  if (!style.categories) { s.categories = {}; style.categories = s.categories; }
  return L.geoJSON(geojson, {
    style: (feature) => ({ weight: s.weight, fillOpacity: s.fillOpacity, ...colorFor(feature, s) }),
    pointToLayer: (feature, latlng) => L.circleMarker(latlng, {
      radius: s.radius, weight: s.weight, fillOpacity: s.fillOpacity, ...colorFor(feature, s),
    }),
  });
}

// Builds a north-up image overlay for a raster layer given its current world bounds.
export function buildImageOverlay(dataUrl, bounds, opacity = 1) {
  return L.imageOverlay(dataUrl, bounds, { opacity });
}
