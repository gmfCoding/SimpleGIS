import { bus } from "../core/EventBus.js";
import { buildVectorLayer, randomColor } from "../layers/LayerFactory.js";
import { nextFid } from "../editing/FeatureEditor.js";

// Custom JavaScript geoprocessing console. User scripts run in the page's own JS context
// (no server/backend) with access to turf.js and the current layer registry, and can push
// results back onto the map as new layers. This is trusted, user-authored code running
// against the user's own local data — equivalent in spirit to a desktop GIS's script console.
const turf = window.turf;
const L = window.L;

const SAMPLE = `// Available: turf, layers (array of {id, name, geojson}), api.addLayer(name, geojson)
// Example: 5km buffer around the first layer's features
const source = layers[0];
if (!source) { log("No layers loaded"); return; }
const buffered = turf.buffer(source.geojson, 5, { units: "kilometers" });
api.addLayer(source.name + " (buffer 5km)", buffered);
log("Buffered " + source.geojson.features.length + " feature(s)");`;

export class ConsolePanel {
  constructor({ layerManager, featureEditor }) {
    this.lm = layerManager;
    this.featureEditor = featureEditor;
    this.el = document.getElementById("consolePanel");
    this._render();
  }

  _render() {
    this.el.innerHTML = `
      <label>Script</label>
      <textarea id="gpCode">${SAMPLE}</textarea>
      <div class="field-row" style="margin-top:6px;">
        <button class="btn" id="gpRun">▶ Run</button>
        <button class="btn" id="gpClear">Clear log</button>
      </div>
      <div id="gpLog" style="margin-top:8px; max-height:220px; overflow:auto;"></div>
    `;
    this.el.querySelector("#gpRun").onclick = () => this._run();
    this.el.querySelector("#gpClear").onclick = () => { this.el.querySelector("#gpLog").innerHTML = ""; };
  }

  _log(msg, cls = "") {
    const line = document.createElement("div");
    line.className = `log-line ${cls}`;
    line.textContent = msg;
    this.el.querySelector("#gpLog").prepend(line);
  }

  _run() {
    const code = this.el.querySelector("#gpCode").value;
    const layers = this.lm.all().filter((l) => l.type === "vector").map((l) => ({ id: l.id, name: l.name, geojson: l.geojson }));
    const api = {
      addLayer: (name, geojson) => {
        const fc = geojson.type === "FeatureCollection" ? geojson : { type: "FeatureCollection", features: [geojson] };
        for (const f of fc.features) { f.properties = f.properties || {}; if (f.properties.__fid == null) f.properties.__fid = nextFid(); }
        const rec = this.lm.addLayer({ name, type: "vector", geojson: fc, style: { color: randomColor() } });
        rec.leafletLayer = buildVectorLayer(rec.geojson, rec.style);
        if (rec.visible) rec.leafletLayer.addTo(this.lm.map);
        bus.emit("layers:changed");
        return rec.id;
      },
      getLayer: (name) => layers.find((l) => l.name === name),
    };
    const log = (m) => this._log(String(m));
    try {
      const fn = new Function("turf", "L", "layers", "api", "log", `"use strict"; return (function(){\n${code}\n})();`);
      fn(turf, L, layers, api, log);
      this._log("Script finished.", "ok");
    } catch (err) {
      this._log(`Error: ${err.message}`, "error");
    }
  }
}
