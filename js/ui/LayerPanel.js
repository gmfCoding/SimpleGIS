import { bus } from "../core/EventBus.js";
import { randomColor, deriveFields } from "../layers/LayerFactory.js";
import { buildImageOverlay } from "../layers/LayerFactory.js";
import { importVectorFile, exportGeoJson, exportShapefile, exportKml, exportKmz } from "../io/VectorIO.js";
import { importRasterFile } from "../io/RasterIO.js";
import { promptModal, confirmModal } from "./Modal.js";

const L = window.L;

export class LayerPanel {
  constructor({ map, layerManager, featureEditor, attributeTable }) {
    this.map = map;
    this.lm = layerManager;
    this.featureEditor = featureEditor;
    this.attributeTable = attributeTable;
    this.treeEl = document.getElementById("layerTree");
    this.toolbarEl = document.getElementById("layerPanelToolbar");
    this._buildToolbar();
    bus.on("layers:changed", () => this.render());
    bus.on("layers:selected", () => this.render());
    this.render();
  }

  _buildToolbar() {
    this.toolbarEl.innerHTML = `
      <button class="btn" id="btnNewGroup" title="New group">📁+</button>
      <button class="btn" id="btnNewVector" title="New empty vector layer">＋Layer</button>
      <button class="btn" id="btnImportVector" title="Import Shapefile/KML/KMZ/GeoJSON">⭳ Vector</button>
      <button class="btn" id="btnImportRaster" title="Import PNG/JPEG/PDF">⭳ Raster</button>
      <input type="file" id="fileVector" accept=".geojson,.json,.zip,.kml,.kmz" hidden />
      <input type="file" id="fileRaster" accept=".png,.jpg,.jpeg,.pdf" hidden />
    `;
    this.toolbarEl.querySelector("#btnNewGroup").onclick = async () => {
      const name = await promptModal("New Group", "Group name", "Group");
      if (name) this.lm.addGroup(name);
    };
    this.toolbarEl.querySelector("#btnNewVector").onclick = async () => {
      const name = await promptModal("New Vector Layer", "Layer name", "New Layer");
      if (!name) return;
      const geojson = { type: "FeatureCollection", features: [] };
      const rec = this.lm.addLayer({ name, type: "vector", geojson, fields: [], style: { color: randomColor() } });
      this.featureEditor.redraw(rec);
    };
    this.toolbarEl.querySelector("#btnImportVector").onclick = () => this.toolbarEl.querySelector("#fileVector").click();
    this.toolbarEl.querySelector("#fileVector").onchange = async (e) => {
      const file = e.target.files[0];
      e.target.value = "";
      if (!file) return;
      try {
        const { name, geojson } = await importVectorFile(file);
        this.featureEditor.ensureFids(geojson);
        const rec = this.lm.addLayer({ name, type: "vector", geojson, fields: deriveFields(geojson), style: { color: randomColor() } });
        this.featureEditor.redraw(rec);
        this.lm.zoomTo(rec.id);
      } catch (err) {
        alert(`Import failed: ${err.message}`);
      }
    };
    this.toolbarEl.querySelector("#btnImportRaster").onclick = () => this.toolbarEl.querySelector("#fileRaster").click();
    this.toolbarEl.querySelector("#fileRaster").onchange = async (e) => {
      const file = e.target.files[0];
      e.target.value = "";
      if (!file) return;
      try {
        const { name, dataUrl, bounds, width, height } = await importRasterFile(file, this.map);
        const rec = this.lm.addLayer({ name, type: "raster", dataUrl, bounds, width, height, georeferenced: false });
        rec.leafletLayer = buildImageOverlay(dataUrl, bounds);
        if (rec.visible) rec.leafletLayer.addTo(this.map);
        this.lm.zoomTo(rec.id);
        bus.emit("layers:changed");
      } catch (err) {
        alert(`Import failed: ${err.message}`);
      }
    };
  }

  render() {
    this.treeEl.innerHTML = "";
    const roots = this.lm.all().filter((l) => !l.parentId);
    for (const rec of roots) this.treeEl.appendChild(this._renderNode(rec));
    this.treeEl.appendChild(this._buildRootDropZone());
  }

  // Always-present drop target (regardless of how much content fills the panel) so a
  // layer can be dragged out of a group back to the top level.
  _buildRootDropZone() {
    const zone = document.createElement("div");
    zone.className = "root-dropzone";
    zone.textContent = "Drop here to move to top level";
    zone.ondragover = (e) => { e.preventDefault(); e.dataTransfer.dropEffect = "move"; zone.classList.add("drop-inside"); };
    zone.ondragleave = () => zone.classList.remove("drop-inside");
    zone.ondrop = (e) => {
      e.preventDefault();
      zone.classList.remove("drop-inside");
      const draggedId = e.dataTransfer.getData("text/plain");
      if (draggedId) this.lm.moveInto(draggedId, null);
    };
    return zone;
  }

  _renderNode(rec) {
    const node = document.createElement("div");
    node.className = "layer-node";
    const row = document.createElement("div");
    row.className = "layer-row" + (this.lm.selectedId === rec.id ? " selected" : "");
    row.draggable = true;
    this._bindDragHandlers(row, rec);

    const cb = document.createElement("input");
    cb.type = "checkbox";
    cb.checked = rec.visible;
    cb.onchange = () => this.lm.setVisible(rec.id, cb.checked);
    row.appendChild(cb);

    if (rec.type !== "group") {
      const swatch = document.createElement("span");
      swatch.className = "swatch";
      swatch.style.background = rec.type === "vector" ? (rec.style?.color || "#4d8dff") : "#888";
      if (rec.type === "vector") {
        swatch.style.cursor = "pointer";
        swatch.title = "Change color";
        swatch.onclick = () => this._pickColor(rec);
      }
      row.appendChild(swatch);
    } else {
      row.appendChild(Object.assign(document.createElement("span"), { textContent: "📁" }));
    }

    const name = document.createElement("span");
    name.className = "name";
    name.textContent = rec.name + (rec.type === "raster" && !rec.georeferenced ? " (unreferenced)" : "");
    name.onclick = () => { this.lm.select(rec.id); this.lm.zoomTo(rec.id); };
    row.appendChild(name);

    const actions = document.createElement("div");
    actions.className = "layer-actions";
    if (rec.type === "vector") {
      actions.appendChild(this._actionBtn("📝", "Attribute table", () => this.attributeTable.open(rec)));
      const editBtn = this._actionBtn(rec.editable ? "✅" : "✏️", "Edit mode (edit selected feature(s) — select rows in the attribute table)", () => {
        this.featureEditor.setEditable(rec.id, !rec.editable);
        this.render();
      });
      actions.appendChild(editBtn);
      actions.appendChild(this._actionBtn("⬇", "Export", (ev) => this._exportMenu(ev, rec)));
    }
    if (rec.type === "raster") {
      actions.appendChild(this._actionBtn("📍", "Georeference", () => { this.lm.select(rec.id); bus.emit("georef:target", rec); }));
    }
    actions.appendChild(this._actionBtn("⚙", "Properties", () => {
      this.lm.select(rec.id);
      document.querySelector('.tab-btn[data-tab="properties"]').click();
    }));
    actions.appendChild(this._actionBtn("🗑", "Delete", async () => {
      if (await confirmModal("Delete layer", `Delete "${rec.name}"? This cannot be undone.`)) this.lm.remove(rec.id);
    }));
    row.appendChild(actions);
    node.appendChild(row);

    if (rec.type === "group") {
      const children = document.createElement("div");
      children.className = "layer-children";
      for (const child of this.lm.children(rec.id)) children.appendChild(this._renderNode(child));
      node.appendChild(children);
    }
    return node;
  }

  _actionBtn(icon, title, onClick) {
    const b = document.createElement("button");
    b.textContent = icon;
    b.title = title;
    b.onclick = (e) => { e.stopPropagation(); onClick(e); };
    return b;
  }

  // Drag-and-drop reordering/grouping: drop in the top/bottom third of a row to reorder
  // as a sibling before/after it; drop in the middle of a group row to move inside it.
  _bindDragHandlers(row, rec) {
    row.addEventListener("dragstart", (e) => {
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData("text/plain", rec.id);
      requestAnimationFrame(() => row.classList.add("dragging"));
    });
    row.addEventListener("dragend", () => row.classList.remove("dragging"));
    row.addEventListener("dragover", (e) => {
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      const rect = row.getBoundingClientRect();
      const fraction = (e.clientY - rect.top) / rect.height;
      const zone = rec.type === "group"
        ? (fraction < 0.25 ? "before" : fraction > 0.75 ? "after" : "inside")
        : (fraction < 0.5 ? "before" : "after");
      row.classList.remove("drop-before", "drop-after", "drop-inside");
      row.classList.add(`drop-${zone}`);
      row.dataset.dropZone = zone;
    });
    row.addEventListener("dragleave", () => row.classList.remove("drop-before", "drop-after", "drop-inside"));
    row.addEventListener("drop", (e) => {
      e.preventDefault();
      e.stopPropagation();
      const zone = row.dataset.dropZone;
      row.classList.remove("drop-before", "drop-after", "drop-inside");
      const draggedId = e.dataTransfer.getData("text/plain");
      if (!draggedId || draggedId === rec.id) return;
      if (zone === "inside") this.lm.moveInto(draggedId, rec.id);
      else if (zone === "before") this.lm.moveBefore(draggedId, rec.id);
      else this.lm.moveAfter(draggedId, rec.id);
    });
  }

  _pickColor(rec) {
    const input = document.createElement("input");
    input.type = "color";
    input.value = rec.style?.color || "#4d8dff";
    input.oninput = () => {
      rec.style = { ...rec.style, color: input.value, fillColor: input.value };
      this.featureEditor.redraw(rec);
      this.render();
    };
    input.click();
  }

  _exportMenu(ev, rec) {
    const choice = prompt("Export as: geojson / shapefile / kml / kmz", "geojson");
    if (!choice) return;
    if (choice === "geojson") exportGeoJson(rec);
    else if (choice === "shapefile") exportShapefile(rec);
    else if (choice === "kml") exportKml(rec);
    else if (choice === "kmz") exportKmz(rec);
  }
}
