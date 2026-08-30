import { bus } from "../core/EventBus.js";
import { nextFid } from "../editing/FeatureEditor.js";
import { promptModal, confirmModal } from "./Modal.js";

// Feature/table view: lists every feature's attributes for the selected vector layer,
// supports inline cell editing, adding/removing rows (features) and columns (fields).
// Row selection drives which feature(s) show editable vertices on the map when the
// layer is in edit mode (single click = select one, ctrl/cmd = add, shift = range).
export class AttributeTable {
  constructor({ map, layerManager, featureEditor }) {
    this.map = map;
    this.lm = layerManager;
    this.featureEditor = featureEditor;
    this.record = null;
    this._anchorIndex = null;
    this.panel = document.getElementById("attributePanel");
    this.titleEl = document.getElementById("attrTitle");
    this.actionsEl = document.getElementById("attrActions");
    this.wrapEl = document.getElementById("attrTableWrap");
    document.getElementById("attrClose").onclick = () => this.close();
    this._initResize();

    bus.on("feature:clicked", ({ record, featureLayer }) => {
      this.open(record);
      if (!record.editable) {
        record.selectedFids = new Set([featureLayer.feature?.properties?.__fid]);
      }
      this._highlightSelection();
    });
    bus.on("selection:changed", ({ record }) => {
      if (this.record === record) this._highlightSelection();
    });
  }

  close() {
    this.panel.classList.add("hidden");
    this.record = null;
  }

  // Lets the user drag the top handle to resize the panel within the map area,
  // instead of it permanently occupying a fixed slice of the whole app layout.
  _initResize() {
    const handle = document.getElementById("attrResizeHandle");
    handle.addEventListener("mousedown", (startEvent) => {
      startEvent.preventDefault();
      const startY = startEvent.clientY;
      const startHeight = this.panel.getBoundingClientRect().height;
      const mainAreaHeight = this.panel.parentElement.getBoundingClientRect().height;
      const onMove = (e) => {
        const delta = startY - e.clientY;
        const newHeight = Math.min(mainAreaHeight * 0.8, Math.max(120, startHeight + delta));
        this.panel.style.height = `${newHeight}px`;
      };
      const onUp = () => {
        document.removeEventListener("mousemove", onMove);
        document.removeEventListener("mouseup", onUp);
      };
      document.addEventListener("mousemove", onMove);
      document.addEventListener("mouseup", onUp);
    });
  }

  open(record) {
    this.record = record;
    record.fields = record.fields || [];
    record.selectedFids = record.selectedFids || new Set();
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
    const hint = document.createElement("span");
    hint.className = "hint";
    hint.style.marginLeft = "8px";
    hint.textContent = "Ctrl/Cmd+click or Shift+click rows to multi-select for editing.";
    this.actionsEl.append(addRow, addCol, hint);
  }

  // Field schema lives on the layer (record.fields) so it survives having zero rows; feature
  // properties are still scanned so imported layers never lose a column.
  _fields() {
    const set = new Set(this.record.fields || []);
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

    this.record.geojson.features.forEach((feature, index) => {
      feature.properties = feature.properties || {};
      const tr = document.createElement("tr");
      tr.dataset.fid = feature.properties.__fid;
      const delTd = document.createElement("td");
      const delBtn = document.createElement("button");
      delBtn.className = "icon-btn"; delBtn.textContent = "🗑";
      delBtn.onclick = async (e) => {
        e.stopPropagation();
        if (await confirmModal("Delete feature", "Remove this feature and its geometry?")) {
          this.record.selectedFids?.delete(feature.properties.__fid);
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
      tr.onclick = (e) => this._onRowClick(e, feature, index);
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    this.wrapEl.innerHTML = "";
    this.wrapEl.appendChild(table);
    this._highlightSelection();
  }

  _onRowClick(e, feature, index) {
    const fid = feature.properties.__fid;
    const selected = this.record.selectedFids;
    if (e.shiftKey && this._anchorIndex != null) {
      const [lo, hi] = [this._anchorIndex, index].sort((a, b) => a - b);
      selected.clear();
      for (let i = lo; i <= hi; i++) selected.add(this.record.geojson.features[i].properties.__fid);
    } else if (e.ctrlKey || e.metaKey) {
      selected.has(fid) ? selected.delete(fid) : selected.add(fid);
      this._anchorIndex = index;
    } else {
      selected.clear();
      selected.add(fid);
      this._anchorIndex = index;
      this._zoomToFeature(feature);
    }
    this._highlightSelection();
    if (this.record.editable) this.featureEditor.setEditingSelection(this.record.id, selected);
  }

  _zoomToFeature(feature) {
    if (!feature.geometry) return;
    const L = window.L;
    const layer = L.geoJSON(feature);
    const b = layer.getBounds();
    if (b.isValid()) this.map.fitBounds(b, { maxZoom: 18 });
  }

  _highlightSelection() {
    const selected = this.record?.selectedFids || new Set();
    this.wrapEl.querySelectorAll("tr").forEach((r) => {
      const on = selected.has(Number(r.dataset.fid)) || selected.has(r.dataset.fid);
      r.classList.toggle("selected-row", on);
    });
    const first = this.wrapEl.querySelector("tr.selected-row");
    first?.scrollIntoView({ block: "nearest" });
  }

  async _addRow() {
    this.record.geojson.features.push({ type: "Feature", geometry: null, properties: this._fields().reduce((o, f) => ({ ...o, [f]: "" }), { __fid: nextFid() }) });
    this._renderTable();
  }

  async _addField() {
    const name = await promptModal("New Field", "Field name");
    if (!name) return;
    if (!this.record.fields) this.record.fields = [];
    if (!this.record.fields.includes(name)) this.record.fields.push(name);
    for (const f of this.record.geojson.features) { f.properties = f.properties || {}; if (!(name in f.properties)) f.properties[name] = ""; }
    bus.emit("layers:changed"); // so the properties panel's field list picks it up
    this._renderTable();
  }
}
