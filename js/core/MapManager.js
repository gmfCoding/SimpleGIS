import { projectionManager } from "./ProjectionManager.js";

const L = window.L;

// Wraps the Leaflet map instance, base layers and status bar coordinate readout.
export class MapManager {
  constructor(containerId) {
    this.map = L.map(containerId, { editable: true, zoomControl: true }).setView([-25.2744, 133.7751], 4);

    // Feature popups are unused (attribute table is the canonical info view) — drop the
    // pane entirely so it can never intercept clicks (e.g. while georeferencing).
    this.map.getPane("popupPane")?.remove();

    this.baseLayers = {
      "OpenStreetMap": L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        // OSM's tile policy rejects requests with no Referer header (osmfoundation.org/wiki/Blocked);
        // Firefox's privacy settings/private-browsing can strip it by default, so force it explicitly.
        attribution: "&copy; OpenStreetMap contributors", maxZoom: 19, referrerPolicy: "origin",
      }),
      "Esri World Imagery": L.tileLayer(
        "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
        { attribution: "Tiles &copy; Esri", maxZoom: 19 }
      ),
      "None": L.layerGroup(),
    };
    this.baseLayers["OpenStreetMap"].addTo(this.map);
    this.currentBase = "OpenStreetMap";

    const coordEl = document.getElementById("coordDisplay");
    this.map.on("mousemove", (e) => {
      coordEl.textContent = projectionManager.formatCoord([e.latlng.lng, e.latlng.lat]);
    });
    const scaleEl = document.getElementById("scaleInfo");
    this.map.on("zoomend moveend", () => {
      scaleEl.textContent = `zoom ${this.map.getZoom()}`;
    });
  }

  setBaseLayer(name) {
    if (!this.baseLayers[name]) return;
    Object.values(this.baseLayers).forEach((l) => this.map.removeLayer(l));
    this.baseLayers[name].addTo(this.map);
    this.currentBase = name;
  }
}
