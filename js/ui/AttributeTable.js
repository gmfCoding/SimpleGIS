import { bus } from "../core/EventBus.js";
import { nextFid } from "../editing/FeatureEditor.js";
import { promptModal, confirmModal } from "./Modal.js";

// Feature/table view: lists every feature's attributes for the selected vector layer,
// supports inline cell editing, adding/removing rows (features) and columns (fields).
export class AttributeTable {
  constructor({ map, layerManager, featureEditor }) {
    this.map = map;
    this.lm = layerManager;
    this.featureEditor = featureEditor;
    this.record = null;
    this.panel = document.getElementById("attributePanel");
    this.titleEl = document.getElementById("attrTitle");
    this.actionsEl = document.getElementById("attrActions");
    this.wrapEl = document.getElementById("attrTableWrap");
    document.getElementById("attrClose").onclick = () => this.close();

    bus.on("feature:clicked", ({ record, featureLayer }) => {
      this.open(record);
      this._highlightFid(featureLayer.feature?.properties?.__fid);
    });
  }

  close() {
    this.panel.classList.add("hidden");
    this.record = null;
  }

  open(record) {
    this.record = record;
    this.panel.classList.remove("hidden");
    this.titleEl.textContent = `Attributes — ${record.name}`;
    this._renderActions();
    this._renderTable();
  }

  _renderActions() {
    this.actionsEl.innerHTML = "";
    const addRow = document.createElement("button");
    addRow.className = "btn"; addRow.textContent = "+ Row";
    addRow.onclick = () => this._addRow();
    const addCol = document.createElement("button");
    addCol.className = "btn"; addCol.textContent = "+ Field";
    addCol.onclick = () => this._addField();
    this.actionsEl.append(addRow, addCol);
  }

  _fields() {
    const set = new Set();
    for (const f of this.record.geojson.features) {
      for (const k of Object.keys(f.properties || {})) if (!k.startsWith("__")) set.add(k);
    }
    return [...set];
  }

  _renderTable() {
    const fields = this._fields();
    const table = document.createElement("table");
    table.className = "attr-table";
    const thead = document.createElement("thead");
    thead.innerHTML = `<tr><th></th>${fields.map((f) => `<th>${f}</th>`).join("")}</tr>`;
    table.appendChild(thead);
    const tbody = document.createElement("tbody");

    this.record.geojson.features.forEach((feature) => {
      feature.properties = feature.properties || {};
      const tr = document.createElement("tr");
      tr.dataset.fid = feature.properties.__fid;
      const delTd = document.createElement("td");
      const delBtn = document.createElement("button");
      delBtn.className = "icon-btn"; delBtn.textContent = "🗑";
      delBtn.onclick = async () => {
        if (await confirmModal("Delete feature", "Remove this feature and its geometry?")) {
          this.record.geojson.features = this.record.geojson.features.filter((f) => f.properties.__fid !== feature.properties.__fid);
          this.featureEditor.redraw(this.record);
          this._renderTable();
        }
      };
      delTd.appendChild(delBtn);
      tr.appendChild(delTd);

      for (const field of fields) {
        const td = document.createElement("td");
        td.contentEditable = "true";
        td.textContent = feature.properties[field] ?? "";
        td.onblur = () => {
          feature.properties[field] = td.textContent;
          this.featureEditor.redraw(this.record);
        };
        tr.appendChild(td);
      }
      tr.onclick = (e) => {
        if (e.target.isContentEditable) return;
        this._zoomToFeature(feature);
      };
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    this.wrapEl.innerHTML = "";
    this.wrapEl.appendChild(table);
  }

  _zoomToFeature(feature) {
    if (!feature.geometry) return;
    const L = window.L;
    const layer = L.geoJSON(feature);
    const b = layer.getBounds();
    if (b.isValid()) this.map.fitBounds(b, { maxZoom: 18 });
    this._highlightFid(feature.properties.__fid);
  }

  _highlightFid(fid) {
    this.wrapEl.querySelectorAll("tr.selected-row").forEach((r) => r.classList.remove("selected-row"));
    const row = this.wrapEl.querySelector(`tr[data-fid="${fid}"]`);
    row?.classList.add("selected-row");
    row?.scrollIntoView({ block: "nearest" });
  }

  async _addRow() {
    this.record.geojson.features.push({ type: "Feature", geometry: null, properties: this._fields().reduce((o, f) => ({ ...o, [f]: "" }), { __fid: nextFid() }) });
    this._renderTable();
  }

  async _addField() {
    const name = await promptModal("New Field", "Field name");
    if (!name) return;
    for (const f of this.record.geojson.features) { f.properties = f.properties || {}; if (!(name in f.properties)) f.properties[name] = ""; }
    this._renderTable();
  }
}
