// Builds Leaflet layers from GeoJSON / image data with consistent styling.
const L = window.L;

export const DEFAULT_STYLE = {
  color: "#4d8dff",
  weight: 2,
  fillColor: "#4d8dff",
  fillOpacity: 0.25,
  radius: 6,
};

export function randomColor() {
  const palette = ["#4d8dff", "#ff6b6b", "#51cf66", "#ffd43b", "#cc5de8", "#22b8cf", "#ff922b"];
  return palette[Math.floor(Math.random() * palette.length)];
}

export function buildVectorLayer(geojson, style = {}) {
  const s = { ...DEFAULT_STYLE, ...style };
  return L.geoJSON(geojson, {
    style: () => ({ color: s.color, weight: s.weight, fillColor: s.fillColor, fillOpacity: s.fillOpacity }),
    pointToLayer: (feature, latlng) => L.circleMarker(latlng, {
      radius: s.radius, color: s.color, weight: s.weight, fillColor: s.fillColor, fillOpacity: s.fillOpacity,
    }),
    onEachFeature: (feature, layer) => {
      if (feature.properties && Object.keys(feature.properties).length) {
        const rows = Object.entries(feature.properties)
          .map(([k, v]) => `<tr><th>${k}</th><td>${v}</td></tr>`).join("");
        layer.bindPopup(`<table class="cp-table">${rows}</table>`);
      }
    },
  });
}

// Builds a north-up image overlay for a raster layer given its current world bounds.
export function buildImageOverlay(dataUrl, bounds) {
  return L.imageOverlay(dataUrl, bounds, { opacity: 1 });
}
