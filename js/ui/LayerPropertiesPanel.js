import { bus } from "../core/EventBus.js";
import { assignCategoryColors, deriveFields, PALETTE } from "../layers/LayerFactory.js";

// Layer Properties: rendering / symbology controls for vector layers, opacity + a link
// into the georeferencing tool for raster layers. Always reflects the currently
// selected layer in the Layers panel.
export class LayerPropertiesPanel {
  constructor({ layerManager, featureEditor }) {
    this.lm = layerManager;
    this.featureEditor = featureEditor;
    this.el = document.getElementById("propertiesPanel");
    bus.on("layers:selected", () => this._render());
    bus.on("layers:changed", () => this._render());
    this._render();
  }

  _render() {
    const record = this.lm.selected();
    if (!record || record.type === "group") {
      this.el.innerHTML = `<p class="hint">Select a layer in the Layers panel to view its properties.</p>`;
      return;
    }
    if (record.type === "vector") this._renderVector(record);
    else if (record.type === "raster") this._renderRaster(record);
  }

  _renderVector(record) {
    record.style = record.style || {};
    const s = record.style;
    s.mode = s.mode || "single";
    s.categories = s.categories || {};
    if (s.visualiseAll == null) s.visualiseAll = true;
    const fields = record.fields?.length ? record.fields : deriveFields(record.geojson);

    this.el.innerHTML = `
      <div><strong>${record.name}</strong></div>
      <p class="hint">${record.geojson.features.length} feature(s)</p>
      <label>Symbology</label>
      <select id="pSymMode">
        <option value="single" ${s.mode !== "categorized" ? "selected" : ""}>Single symbol</option>
        <option value="categorized" ${s.mode === "categorized" ? "selected" : ""}>Categorized by field</option>
      </select>

      <label style="margin-top:8px; display:flex; align-items:center; gap:6px;">
        <input type="checkbox" id="pVisualiseAll" ${s.visualiseAll === false ? "" : "checked"} />
        <span>Visualise all</span>
      </label>
      <p class="hint" style="margin:2px 0 0;">Off hides values not on the list; on draws them with the default colour.</p>

      <div id="pSingleBlock" style="${s.mode === "categorized" ? "display:none" : ""}">
        <label>Default colour</label>
        <input type="color" id="pColor" value="${s.color || "#4d8dff"}" />
        <label>Fill colour</label>
        <input type="color" id="pFillColor" value="${s.fillColor || "#4d8dff"}" />
      </div>

      <div id="pCatBlock" style="${s.mode === "categorized" ? "" : "display:none"}">
        <label>Field</label>
        <select id="pField"><option value="">— choose —</option>${fields.map((f) => `<option value="${f}" ${s.field === f ? "selected" : ""}>${f}</option>`).join("")}</select>
        <div id="pLegend" class="cp-table" style="margin-top:6px;"></div>
      </div>

      <label>Fill opacity (${Math.round((s.fillOpacity ?? 0.25) * 100)}%)</label>
      <input type="range" id="pFillOpacity" min="0" max="1" step="0.05" value="${s.fillOpacity ?? 0.25}" />
      <label>Stroke weight (${s.weight ?? 2}px)</label>
      <input type="range" id="pWeight" min="1" max="10" step="1" value="${s.weight ?? 2}" />
      <label>Point radius (${s.radius ?? 6}px)</label>
      <input type="range" id="pRadius" min="2" max="20" step="1" value="${s.radius ?? 6}" />
    `;

    const apply = () => { this.featureEditor.redraw(record); };

    this.el.querySelector("#pSymMode").onchange = (e) => {
      s.mode = e.target.value;
      if (s.mode === "single") s.categories = {}; // opting out clears the curated list
      s.categories = s.categories || {};
      this._render();
      apply();
    };
    this.el.querySelector("#pVisualiseAll").onchange = (e) => {
      s.visualiseAll = e.target.checked;
      apply();
    };
    this.el.querySelector("#pColor").oninput = (e) => { s.color = e.target.value; apply(); };
    this.el.querySelector("#pFillColor").oninput = (e) => { s.fillColor = e.target.value; apply(); };
    this.el.querySelector("#pFillOpacity").oninput = (e) => { s.fillOpacity = Number(e.target.value); apply(); };
    this.el.querySelector("#pWeight").oninput = (e) => { s.weight = Number(e.target.value); apply(); };
    this.el.querySelector("#pRadius").oninput = (e) => { s.radius = Number(e.target.value); apply(); };

    const fieldSel = this.el.querySelector("#pField");
    if (fieldSel) {
      fieldSel.onchange = (e) => {
        s.field = e.target.value || null;
        s.categories = {}; // list is opt-in: picking a field starts empty; add values explicitly
        this._renderLegend(record);
        apply();
      };
    }
    if (s.mode === "categorized" && s.field) this._renderLegend(record);
  }

  _renderLegend(record) {
    const s = record.style;
    const legend = this.el.querySelector("#pLegend");
    if (!legend) return;
    const entries = Object.entries(s.categories || {});
    const nextColour = PALETTE[Object.keys(s.categories || {}).length % PALETTE.length];
    legend.innerHTML = `
      ${entries.map(([value, color]) => `
        <div class="field-row" style="margin-bottom:3px;">
          <input type="color" data-value="${value}" value="${color}" style="flex:0 0 32px;" />
          <span style="flex:1;">${value || "(blank)"}</span>
          <button class="icon-btn" data-del="${value}" title="Remove from list" style="flex:0 0 auto;">✕</button>
        </div>`).join("")}
      ${entries.length ? "" : `<span class="hint">List is empty — unlisted values use the default colour.</span>`}
      <div class="field-row" style="margin-top:6px; gap:4px;">
        <input type="text" id="pNewVal" placeholder="Value to add" style="flex:1; min-width:0;" />
        <input type="color" id="pNewCol" value="${nextColour}" style="flex:0 0 32px;" />
        <button class="btn" id="pAddVal" style="flex:0 0 auto;">＋ Add</button>
      </div>
      <button class="btn" id="pAddAll" style="margin-top:4px;">Add all current values</button>
    `;

    legend.querySelectorAll("input[type=color][data-value]").forEach((input) => {
      input.oninput = () => {
        s.categories[input.dataset.value] = input.value;
        this.featureEditor.redraw(record);
      };
    });
    legend.querySelectorAll("[data-del]").forEach((btn) => {
      btn.onclick = () => {
        delete s.categories[btn.dataset.del];
        this._renderLegend(record);
        this.featureEditor.redraw(record);
      };
    });
    const addBtn = legend.querySelector("#pAddVal");
    if (addBtn) {
      addBtn.onclick = () => {
        const val = legend.querySelector("#pNewVal").value;
        if (val === "") return;
        s.categories[val] = legend.querySelector("#pNewCol").value;
        this._renderLegend(record);
        this.featureEditor.redraw(record);
      };
    }
    const addAll = legend.querySelector("#pAddAll");
    if (addAll) {
      addAll.onclick = () => {
        s.categories = assignCategoryColors(record.geojson, s.field);
        this._renderLegend(record);
        this.featureEditor.redraw(record);
      };
    }
  }

  _renderRaster(record) {
    this.el.innerHTML = `
      <div><strong>${record.name}</strong></div>
      <p class="hint">${record.width}×${record.height}px — ${record.georeferenced ? "georeferenced" : "not yet georeferenced"}</p>
      <label>Opacity (${Math.round((record.opacity ?? 1) * 100)}%)</label>
      <input type="range" id="pOpacity" min="0" max="1" step="0.05" value="${record.opacity ?? 1}" />
      <button class="btn" id="pOpenGeoref" style="margin-top:10px;">📍 Open Georeferencing Tool</button>
    `;
    this.el.querySelector("#pOpacity").oninput = (e) => {
      record.opacity = Number(e.target.value);
      record.leafletLayer?.setOpacity(record.opacity);
    };
    this.el.querySelector("#pOpenGeoref").onclick = () => {
      document.querySelector('.tab-btn[data-tab="georef"]').click();
      bus.emit("georef:target", record);
    };
  }
}
