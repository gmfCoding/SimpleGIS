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
  categories: {}, // value -> color, used when mode === 'categorized'
};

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

function colorFor(feature, s) {
  if (s.mode === "categorized" && s.field) {
    const key = String(feature.properties?.[s.field] ?? "");
    const color = s.categories?.[key] || s.color;
    return { color, fillColor: color };
  }
  return { color: s.color, fillColor: s.fillColor };
}

export function buildVectorLayer(geojson, style = {}) {
  const s = { ...DEFAULT_STYLE, ...style };
  return L.geoJSON(geojson, {
    style: (feature) => ({ ...colorFor(feature, s), weight: s.weight, fillOpacity: s.fillOpacity }),
    pointToLayer: (feature, latlng) => L.circleMarker(latlng, {
      radius: s.radius, weight: s.weight, fillOpacity: s.fillOpacity, ...colorFor(feature, s),
    }),
    onEachFeature: (feature, layer) => {
      const props = Object.entries(feature.properties || {}).filter(([k]) => !k.startsWith("__"));
      if (props.length) {
        const rows = props.map(([k, v]) => `<tr><th>${k}</th><td>${v}</td></tr>`).join("");
        layer.bindPopup(`<table class="cp-table">${rows}</table>`);
      }
    },
  });
}

// Builds a north-up image overlay for a raster layer given its current world bounds.
export function buildImageOverlay(dataUrl, bounds, opacity = 1) {
  return L.imageOverlay(dataUrl, bounds, { opacity });
}
