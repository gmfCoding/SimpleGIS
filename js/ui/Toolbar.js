import { saveProject, loadProject } from "../io/ProjectIO.js";
import { buildVectorLayer, buildImageOverlay } from "../layers/LayerFactory.js";
import { bus } from "../core/EventBus.js";
import { promptModal } from "./Modal.js";

// Top toolbar: project save/load, base layer switcher, feature drawing tools and
// vertex drafting constraints (angle snap / fixed length / parallel / perpendicular).
export class Toolbar {
  constructor({ map, mapManager, layerManager, featureEditor, vertexConstraints }) {
    this.map = map;
    this.mapManager = mapManager;
    this.lm = layerManager;
    this.featureEditor = featureEditor;
    this.vc = vertexConstraints;
    this.el = document.getElementById("toolbar");
    this._render();
  }

  _render() {
    this.el.innerHTML = `
      <button class="btn" id="tbSave" title="Save project (.sgis)">💾 Save</button>
      <button class="btn" id="tbOpen" title="Open project (.sgis)">📂 Open</button>
      <input type="file" id="tbOpenFile" accept=".sgis" hidden />
      <span class="sep"></span>
      <select id="tbBase" title="Base map"></select>
      <span class="sep"></span>
      <button class="btn" id="drawPoint" title="Draw point">• Point</button>
      <button class="btn" id="drawLine" title="Draw line">╱ Line</button>
      <button class="btn" id="drawPolygon" title="Draw polygon">▰ Polygon</button>
      <button class="btn" id="drawStop" title="Stop drawing">⏹ Stop</button>
      <span class="sep"></span>
      <select id="cxMode" title="Vertex drafting constraint">
        <option value="none">No constraint</option>
        <option value="angle">Angle snap</option>
        <option value="length">Fixed length</option>
        <option value="parallel">Parallel</option>
        <option value="perpendicular">Perpendicular</option>
      </select>
      <input id="cxAngle" type="number" value="15" title="Angle step (deg)" style="width:70px;" />
      <input id="cxLength" type="number" value="10" title="Fixed length (m)" style="width:70px;" />
    `;

    document.getElementById("tbSave").onclick = async () => {
      const name = await promptModal("Save Project", "Project name", "project");
      if (name) saveProject(this.lm, name);
    };
    document.getElementById("tbOpen").onclick = () => document.getElementById("tbOpenFile").click();
    document.getElementById("tbOpenFile").onchange = async (e) => {
      const file = e.target.files[0];
      e.target.value = "";
      if (!file) return;
      const { layers } = await loadProject(file);
      for (const l of layers) {
        const rec = this.lm.addLayer(l);
        if (rec.type === "vector") rec.leafletLayer = buildVectorLayer(rec.geojson, rec.style);
        else if (rec.type === "raster") rec.leafletLayer = buildImageOverlay(rec.dataUrl, rec.bounds);
        if (rec.leafletLayer && rec.visible) rec.leafletLayer.addTo(this.map);
      }
      bus.emit("layers:changed");
    };

    const baseSel = document.getElementById("tbBase");
    Object.keys(this.mapManager.baseLayers).forEach((name) => {
      const opt = document.createElement("option");
      opt.value = name; opt.textContent = name;
      if (name === this.mapManager.currentBase) opt.selected = true;
      baseSel.appendChild(opt);
    });
    baseSel.onchange = (e) => this.mapManager.setBaseLayer(e.target.value);

    document.getElementById("drawPoint").onclick = () => this._draw("marker");
    document.getElementById("drawLine").onclick = () => this._draw("polyline");
    document.getElementById("drawPolygon").onclick = () => this._draw("polygon");
    document.getElementById("drawStop").onclick = () => this.featureEditor.stopCreate();

    document.getElementById("cxMode").onchange = (e) => this.vc.setMode(e.target.value);
    document.getElementById("cxAngle").onchange = (e) => this.vc.setAngleStep(e.target.value);
    document.getElementById("cxLength").onchange = (e) => this.vc.setFixedLength(e.target.value);
  }

  _draw(kind) {
    const rec = this.lm.selected();
    if (!rec || rec.type !== "vector") {
      alert("Select a vector layer in the Layers panel first.");
      return;
    }
    this.featureEditor.startCreate(rec.id, kind);
  }
}
