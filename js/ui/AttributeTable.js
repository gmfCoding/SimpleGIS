import { bus } from "../core/EventBus.js";
import { nextFid } from "../editing/FeatureEditor.js";
import { promptModal, confirmModal } from "./Modal.js";

// Feature/table view: lists every feature's attributes for the selected vector layer,
// supports inline cell editing, adding/removing rows (features) and columns (fields).
// Row selection drives which feature(s) show editable vertices on the map when the
// layer is in edit mode (single click = select one, ctrl/cmd = add, shift = range).
//
// Rows are virtualized: with 10000s of features x many fields, building a real <tr>/<td>
// (plus a contenteditable + onblur handler) for every cell would hold a huge number of
// live DOM nodes/listeners in memory even though only a couple dozen rows are ever
// visible. Only the rows currently scrolled into view (+ overscan) get real DOM; the rest
// of the table height is represented by two spacer rows. Rows scrolled out of view are
// recycled into a pool (`_rowPool`) and rebound to new features (`_bindRow`) rather than
// destroyed/recreated, so continuous scrolling does ~no DOM/closure allocation once the
// pool is warm. Selection state itself (`record.selectedFids`) is a plain Set of feature
// ids and is never limited by this — range/multi-select always operates on the full
// in-memory feature array regardless of what's currently rendered.
const OVERSCAN = 8;
const DEFAULT_ROW_HEIGHT = 24;

export class AttributeTable {
  constructor({ map, layerManager, featureEditor }) {
    this.map = map;
    this.lm = layerManager;
    this.featureEditor = featureEditor;
    this.record = null;
    this._anchorIndex = null;
    this._fieldsCache = [];
    this._rowHeight = DEFAULT_ROW_HEIGHT;
    this._rowHeightMeasured = false;
    // Currently-rendered rows keyed by feature index, so scroll-driven re-renders can
    // reuse/patch the existing window (add/remove only the delta) instead of tearing down
    // and rebuilding every row in the overscan window on every single scroll frame.
    this._rendered = new Map();
    this._renderedStart = null;
    this._renderedEnd = null;
    // Rows released by scrolling go here instead of being discarded, so a row scrolled back
    // into view reuses its existing <tr>/<td> DOM + event-handler closures (rebound to the
    // new feature/index) rather than allocating a fresh set — steady-state scrolling ends up
    // doing ~zero DOM/closure allocation once the pool is warm.
    this._rowPool = [];
    this._rafPending = false;
    this.panel = document.getElementById("attributePanel");
    this.titleEl = document.getElementById("attrTitle");
    this.actionsEl = document.getElementById("attrActions");
    this.wrapEl = document.getElementById("attrTableWrap");
    document.getElementById("attrClose").onclick = () => this.close();
    this._initResize();

    this.wrapEl.addEventListener("scroll", () => this._scheduleRenderVisible());
    if (window.ResizeObserver) {
      new ResizeObserver(() => this._scheduleRenderVisible()).observe(this.wrapEl);
    }

    bus.on("feature:clicked", ({ record, featureLayer }) => {
      this.open(record);
      if (!record.editable) {
        record.selectedFids = new Set([featureLayer.feature?.properties?.__fid]);
      }
      this._applyHighlightClasses();
      this._scrollSelectedIntoView();
    });
    bus.on("selection:changed", ({ record }) => {
      if (this.record === record) {
        this._applyHighlightClasses();
        this._scrollSelectedIntoView();
      }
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
    this._anchorIndex = null;
    this._rowHeightMeasured = false;
    this._resetScroll = true;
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
  // properties are still scanned so imported layers never lose a column. This is O(rows) so
  // it's only recomputed on structural changes (open/add/delete row/add field), never on scroll.
  _fields() {
    const set = new Set(this.record.fields || []);
    for (const f of this.record.geojson.features) {
      for (const k of Object.keys(f.properties || {})) if (!k.startsWith("__")) set.add(k);
    }
    return [...set];
  }

  // Builds the table shell (header + virtualized body) once. Only the small window of rows
  // scrolled into view gets real <tr>/<td> DOM; the rest of the scroll height is two spacer
  // rows whose height accounts for the rows above/below the rendered window.
  _renderTable() {
    this._fieldsCache = this._fields();
    const fields = this._fieldsCache;
    const table = document.createElement("table");
    table.className = "attr-table";
    const thead = document.createElement("thead");
    thead.innerHTML = `<tr><th></th>${fields.map((f) => `<th>${f}</th>`).join("")}</tr>`;
    table.appendChild(thead);

    const tbody = document.createElement("tbody");
    this._topSpacer = this._buildSpacerRow(fields.length + 1);
    this._bottomSpacer = this._buildSpacerRow(fields.length + 1);
    tbody.append(this._topSpacer, this._bottomSpacer);
    table.appendChild(tbody);
    this._tbody = tbody;
    this._rendered = new Map();
    this._renderedStart = null;
    this._renderedEnd = null;
    this._rowPool = []; // column count may have changed (add field) — old shells don't fit

    const prevScrollTop = this._resetScroll ? 0 : this.wrapEl.scrollTop;
    this._resetScroll = false;
    this.wrapEl.innerHTML = "";
    this.wrapEl.appendChild(table);
    this.wrapEl.scrollTop = prevScrollTop;
    this._renderVisibleRows();
  }

  _buildSpacerRow(colSpan) {
    const tr = document.createElement("tr");
    tr.className = "attr-spacer-row";
    const td = document.createElement("td");
    td.colSpan = colSpan;
    td.style.cssText = "padding:0;border:none;height:0";
    tr.appendChild(td);
    return tr;
  }

  _scheduleRenderVisible() {
    if (!this.record || this._rafPending) return;
    this._rafPending = true;
    requestAnimationFrame(() => {
      this._rafPending = false;
      this._renderVisibleRows();
    });
  }

  // Recomputes which slice of features should have real DOM rows based on current scroll
  // position. Reuses rows that are still in range and only builds/removes the delta
  // (rows entering/leaving the window) instead of tearing down and rebuilding the whole
  // overscan window on every scroll frame — this is what keeps per-frame allocation (and
  // GC churn) small during continuous scrolling over tens of thousands of rows. Selection/
  // edit logic never consults the DOM directly, so features outside the window remain fully
  // functional for range-select — they just aren't rendered yet.
  _renderVisibleRows() {
    if (!this.record || !this._tbody) return;
    const features = this.record.geojson.features;
    const total = features.length;
    const rowH = this._rowHeight;
    const scrollTop = this.wrapEl.scrollTop;
    const viewportH = this.wrapEl.clientHeight || 400;
    let start = Math.max(0, Math.floor(scrollTop / rowH) - OVERSCAN);
    let end = Math.min(total, Math.ceil((scrollTop + viewportH) / rowH) + OVERSCAN);
    if (total === 0) { start = 0; end = 0; }

    const fields = this._fieldsCache;
    const rendered = this._rendered;
    const oldStart = this._renderedStart;
    const oldEnd = this._renderedEnd;

    const release = (i) => {
      const tr = rendered.get(i);
      if (!tr) return;
      rendered.delete(i);
      tr.remove();
      this._rowPool.push(tr);
    };
    const acquire = (i) => {
      const tr = this._rowPool.pop() || this._createRowShell(fields);
      this._bindRow(tr, features[i], i);
      rendered.set(i, tr);
      return tr;
    };

    if (oldStart == null || start >= oldEnd || end <= oldStart) {
      // First render, or the new window doesn't overlap the old one at all (e.g. a big
      // scrollbar drag) — nothing to reuse in place, but released rows still go to the pool.
      for (const i of [...rendered.keys()]) release(i);
      const frag = document.createDocumentFragment();
      for (let i = start; i < end; i++) frag.appendChild(acquire(i));
      this._tbody.insertBefore(frag, this._bottomSpacer);
    } else {
      // Overlapping window (the common case while scrolling) — patch just the delta,
      // recycling rows that scroll out of view for the rows scrolling into view.
      for (let i = oldStart; i < start; i++) release(i);
      for (let i = end; i < oldEnd; i++) release(i);
      if (start < oldStart) {
        const frag = document.createDocumentFragment();
        for (let i = start; i < oldStart; i++) frag.appendChild(acquire(i));
        this._topSpacer.after(frag);
      }
      if (end > oldEnd) {
        const frag = document.createDocumentFragment();
        for (let i = oldEnd; i < end; i++) frag.appendChild(acquire(i));
        this._tbody.insertBefore(frag, this._bottomSpacer);
      }
    }
    this._renderedStart = start;
    this._renderedEnd = end;

    this._topSpacer.firstChild.style.height = `${start * rowH}px`;
    this._bottomSpacer.firstChild.style.height = `${Math.max(0, total - end) * rowH}px`;
    this._applyHighlightClasses();

    if (!this._rowHeightMeasured && end > start) {
      const measured = this._tbody.querySelector("tr:not(.attr-spacer-row)")?.getBoundingClientRect().height;
      this._rowHeightMeasured = true;
      if (measured && Math.abs(measured - this._rowHeight) > 0.5) {
        this._rowHeight = measured;
        this._renderVisibleRows();
      }
    }
  }

  // Builds a reusable row shell: handlers close over the <tr> itself (via `tr._feature`/
  // `tr._index`, kept current by `_bindRow`) rather than a specific feature/index, so the
  // same DOM node + handlers keep working correctly after being recycled for another row.
  _createRowShell(fields) {
    const tr = document.createElement("tr");
    const delTd = document.createElement("td");
    const delBtn = document.createElement("button");
    delBtn.className = "icon-btn"; delBtn.textContent = "🗑";
    delBtn.onclick = async (e) => {
      e.stopPropagation();
      const feature = tr._feature;
      if (await confirmModal("Delete feature", "Remove this feature and its geometry?")) {
        this.record.selectedFids?.delete(feature.properties.__fid);
        this.record.geojson.features = this.record.geojson.features.filter((f) => f.properties.__fid !== feature.properties.__fid);
        this.featureEditor.redraw(this.record);
        this._renderTable();
      }
    };
    delTd.appendChild(delBtn);
    tr.appendChild(delTd);

    tr._cells = fields.map((field) => {
      const td = document.createElement("td");
      td.contentEditable = "true";
      td.onblur = () => {
        tr._feature.properties[field] = td.textContent;
        this.featureEditor.redraw(this.record);
      };
      tr.appendChild(td);
      return td;
    });
    tr.onclick = (e) => this._onRowClick(e, tr._feature, tr._index);
    return tr;
  }

  // Rebinds a pooled (or freshly-built) row shell to a different feature/index — the only
  // per-row work left once the pool is warm, i.e. no DOM/closure allocation while scrolling.
  _bindRow(tr, feature, index) {
    feature.properties = feature.properties || {};
    tr._feature = feature;
    tr._index = index;
    tr.dataset.fid = feature.properties.__fid;
    const fields = this._fieldsCache;
    for (let i = 0; i < tr._cells.length; i++) tr._cells[i].textContent = feature.properties[fields[i]] ?? "";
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
    this._applyHighlightClasses();
    if (this.record.editable) this.featureEditor.setEditingSelection(this.record.id, selected);
  }

  _zoomToFeature(feature) {
    if (!feature.geometry) return;
    const L = window.L;
    const layer = L.geoJSON(feature);
    const b = layer.getBounds();
    if (b.isValid()) this.map.fitBounds(b, { maxZoom: 18 });
  }

  // Only toggles the class on currently-rendered rows — called on every scroll/re-render so
  // newly-scrolled-in rows reflect selection state, without forcing a scroll jump.
  _applyHighlightClasses() {
    const selected = this.record?.selectedFids || new Set();
    this.wrapEl.querySelectorAll("tr[data-fid]").forEach((r) => {
      const on = selected.has(Number(r.dataset.fid)) || selected.has(r.dataset.fid);
      r.classList.toggle("selected-row", on);
    });
  }

  // Scrolls the (already-rendered) selected row into view — only called from explicit
  // selection-changing actions, not from generic scroll-driven re-renders.
  _scrollSelectedIntoView() {
    this.wrapEl.querySelector("tr.selected-row")?.scrollIntoView({ block: "nearest" });
  }

  // Doesn't rebuild the whole table shell: adding a row never changes the field set, so a
  // full `_fields()` rescan (O(total rows)) + full DOM teardown would make bulk row
  // additions O(n²). Reuses the cached field list and just extends the virtualized window.
  async _addRow() {
    const props = { __fid: nextFid() };
    for (const f of this._fieldsCache) props[f] = "";
    this.record.geojson.features.push({ type: "Feature", geometry: null, properties: props });
    this._renderVisibleRows();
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
