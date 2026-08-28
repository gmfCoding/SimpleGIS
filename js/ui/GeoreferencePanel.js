import { bus } from "../core/EventBus.js";
import { solveGeoreference, warpImage, minControlPoints } from "../georeference/Georeferencer.js";
import { buildImageOverlay } from "../layers/LayerFactory.js";
import { RasterGizmo, GEOREF_PANE } from "../georeference/RasterGizmo.js";

const L = window.L;

// Georeferencing workflow, entirely on the main map (no separate preview canvas):
//  - "Move / Scale / Rotate" drops draggable gizmo handles that reposition the raw raster
//    as a rectangle in world space; every drag re-warps the source image through the
//    resulting affine transform for a live, correctly rotated preview.
//  - "Add control points" lets the user click a point on the displayed raster (converted
//    back to source-pixel coordinates via the current transform) followed by its matching
//    real-world location, then fits an affine/2nd-order polynomial from those pairs.
export class GeoreferencePanel {
  constructor({ map, layerManager, featureEditor }) {
    this.map = map;
    this.lm = layerManager;
    this.featureEditor = featureEditor;
    this.el = document.getElementById("georefPanel");
    this.record = null;
    this.order = 1;
    this.gizmo = null;
    this.mode = null; // 'gizmo' | 'points' | null
    this.points = [];
    this.pointMarkers = [];
    this.pendingSource = null;
    this._warping = false;

    // Dedicated pane above every data/raster layer so control points, the connecting
    // lines and the gizmo handles are always visible while georeferencing.
    if (!map.getPane(GEOREF_PANE)) {
      map.createPane(GEOREF_PANE);
      map.getPane(GEOREF_PANE).style.zIndex = 650;
    }

    bus.on("georef:target", (rec) => this._setTarget(rec));
    this._render();
  }

  _setTarget(rec) {
    if (this.record && this.record !== rec) this._teardown();
    this.record = rec;
    rec.sourceDataUrl = rec.sourceDataUrl || rec.dataUrl;
    rec._gizmoState = rec._gizmoState || RasterGizmo.fromBounds(rec.bounds);
    rec._controlPoints = rec._controlPoints || [];
    this.points = rec._controlPoints;
    if (!rec._currentTransform) this._refreshTransformFromGizmoState(rec);
    document.querySelector('.tab-btn[data-tab="georef"]').click();
    this._render();
  }

  _refreshTransformFromGizmoState(rec) {
    const pts = RasterGizmo.controlPointsOf(rec._gizmoState, rec.width, rec.height);
    rec._currentTransform = solveGeoreference(pts, 1);
  }

  _render() {
    if (!this.record) {
      this.el.innerHTML = `<p class="hint">Select a raster layer's 📍 button (Layers panel or Properties) to start georeferencing.</p>`;
      return;
    }
    const rec = this.record;
    this.el.innerHTML = `
      <div><strong>${rec.name}</strong></div>
      <p class="hint">${rec.georeferenced ? "Georeferenced." : "Not yet georeferenced."} Tools work directly on the map.</p>
      <div class="field-row">
        <button class="btn ${this.mode === "gizmo" ? "active" : ""}" id="grGizmoBtn">✥ Move / Scale / Rotate</button>
        <button class="btn ${this.mode === "points" ? "active" : ""}" id="grPointsBtn">📍 Add control points</button>
      </div>
      <div class="hint" id="grStatus">${this._statusHint()}</div>

      <div id="grPointsSection" style="${this.mode === "points" ? "" : "display:none"}">
        <label>Polynomial order</label>
        <select id="grOrder">
          <option value="1" ${this.order === 1 ? "selected" : ""}>1 — Affine (min 3 pts)</option>
          <option value="2" ${this.order === 2 ? "selected" : ""}>2 — Polynomial (min 6 pts)</option>
        </select>
        <table class="cp-table" id="grPoints"></table>
        <div class="field-row" style="margin-top:6px;">
          <button class="btn" id="grClear">Clear points</button>
          <button class="btn" id="grSolve">Solve & Warp</button>
        </div>
      </div>
      <div class="field-row" style="margin-top:8px;">
        <button class="btn" id="grReset">Reset placement</button>
      </div>
    `;
    this.el.querySelector("#grGizmoBtn").onclick = () => this._setMode(this.mode === "gizmo" ? null : "gizmo");
    this.el.querySelector("#grPointsBtn").onclick = () => this._setMode(this.mode === "points" ? null : "points");
    this.el.querySelector("#grReset").onclick = () => this._resetPlacement();
    const orderSel = this.el.querySelector("#grOrder");
    if (orderSel) orderSel.onchange = (e) => { this.order = Number(e.target.value); };
    const clearBtn = this.el.querySelector("#grClear");
    if (clearBtn) clearBtn.onclick = () => this._clearPoints();
    const solveBtn = this.el.querySelector("#grSolve");
    if (solveBtn) solveBtn.onclick = () => this._solvePoints();
    this._renderPoints();
  }

  _statusHint() {
    if (this.mode === "gizmo") return "Drag ✥ to move, ⤡ to scale, ⟳ to rotate the raster.";
    if (this.mode === "points") {
      return this.pendingSource
        ? "Now click the matching real-world location on the map."
        : "Click a point on the displayed raster, then its real-world match.";
    }
    return "Choose a tool to begin.";
  }

  _setMode(mode) {
    this._teardownMode();
    this.mode = mode;
    if (mode === "gizmo") this._enableGizmo();
    if (mode === "points") this._enablePointPicking();
    this._render();
  }

  _enableGizmo() {
    const rec = this.record;
    this._setFeatureInteractivity(false);
    this.gizmo = new RasterGizmo(this.map, rec._gizmoState, () => this._onGizmoChange());
  }

  _onGizmoChange() {
    if (this._warping) return;
    this._warping = true;
    requestAnimationFrame(() => {
      this._warpFromGizmo({ fast: true });
      this._warping = false;
    });
  }

  async _warpFromGizmo({ fast }) {
    const rec = this.record;
    const img = await this._loadSourceImage(rec);
    const pts = this.gizmo.controlPoints(rec.width, rec.height);
    const transform = solveGeoreference(pts, 1);
    rec._currentTransform = transform;
    const { dataUrl, bounds } = warpImage(img, transform, fast ? 500 : 1600);
    rec.dataUrl = dataUrl;
    rec.bounds = bounds;
    this._replaceOverlay(rec);
  }

  _loadSourceImage(rec) {
    if (rec._sourceImg) return Promise.resolve(rec._sourceImg);
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => { rec._sourceImg = img; resolve(img); };
      img.src = rec.sourceDataUrl;
    });
  }

  _replaceOverlay(rec) {
    if (rec.leafletLayer) this.map.removeLayer(rec.leafletLayer);
    rec.leafletLayer = buildImageOverlay(rec.dataUrl, rec.bounds, rec.opacity ?? 1);
    if (rec.visible) rec.leafletLayer.addTo(this.map);
  }

  _enablePointPicking() {
    this._setFeatureInteractivity(false);
    this._clickHandler = (e) => this._onMapClickForPoints(e);
    this.map.on("click", this._clickHandler);
    this._redrawPointMarkers();
  }

  // Vector layer clicks stop propagation (they select/pop up their own feature), which
  // would swallow the map click used for gizmo/control-point picking — so while a
  // georeferencing tool is active, let those clicks bubble straight through to the map.
  _setFeatureInteractivity(enabled) {
    this.featureEditor.suppressFeatureClicks = !enabled;
  }

  _onMapClickForPoints(e) {
    const rec = this.record;
    if (!this.pendingSource) {
      const [px, py] = rec._currentTransform.inverse(e.latlng.lng, e.latlng.lat);
      if (px < -rec.width * 0.1 || px > rec.width * 1.1 || py < -rec.height * 0.1 || py > rec.height * 1.1) {
        alert("Click on the raster image itself to pick the source point.");
        return;
      }
      this.pendingSource = { px, py, latlng: e.latlng };
      this._redrawPointMarkers();
      this._render();
    } else {
      this.points.push({
        px: this.pendingSource.px, py: this.pendingSource.py,
        srcLat: this.pendingSource.latlng.lat, srcLng: this.pendingSource.latlng.lng,
        lon: e.latlng.lng, lat: e.latlng.lat,
      });
      this.pendingSource = null;
      this._redrawPointMarkers();
      this._render();
    }
  }

  // Renders both ends of every control point (source pixel location + target world
  // location) with a dashed connector, all on the always-on-top georef pane.
  _redrawPointMarkers() {
    this.pointMarkers.forEach((m) => this.map.removeLayer(m));
    this.pointMarkers = [];
    const add = (layer) => { layer.addTo(this.map); this.pointMarkers.push(layer); };

    this.points.forEach((p, i) => {
      add(L.polyline([[p.srcLat, p.srcLng], [p.lat, p.lon]], {
        pane: GEOREF_PANE, color: "#e6e8ee", weight: 1.5, dashArray: "6 5", interactive: false,
      }));
      add(L.circleMarker([p.srcLat, p.srcLng], {
        pane: GEOREF_PANE, radius: 6, color: "#ffd43b", fillColor: "#ffd43b", fillOpacity: 1, weight: 2,
      }).bindTooltip(`S${i + 1}`, { permanent: true, direction: "top", className: "cp-tooltip" }));
      add(L.circleMarker([p.lat, p.lon], {
        pane: GEOREF_PANE, radius: 6, color: "#ff6b6b", fillColor: "#ff6b6b", fillOpacity: 1, weight: 2,
      }).bindTooltip(`T${i + 1}`, { permanent: true, direction: "top", className: "cp-tooltip" }));
    });
    if (this.pendingSource) {
      add(L.circleMarker(this.pendingSource.latlng, {
        pane: GEOREF_PANE, radius: 7, color: "#4d8dff", fillColor: "#4d8dff", fillOpacity: 1, weight: 2,
      }));
    }
  }

  _renderPoints() {
    const table = this.el.querySelector("#grPoints");
    if (!table) return;
    table.innerHTML = `<tr><th>#</th><th>px</th><th>py</th><th>lon</th><th>lat</th><th></th></tr>` +
      this.points.map((p, i) => `<tr>
        <td>${i + 1}</td><td>${p.px.toFixed(1)}</td><td>${p.py.toFixed(1)}</td>
        <td>${p.lon.toFixed(6)}</td><td>${p.lat.toFixed(6)}</td>
        <td><button class="icon-btn" data-i="${i}">🗑</button></td>
      </tr>`).join("");
    table.querySelectorAll("button[data-i]").forEach((b) => {
      b.onclick = () => { this.points.splice(Number(b.dataset.i), 1); this._redrawPointMarkers(); this._renderPoints(); };
    });
  }

  _clearPoints() {
    this.points.length = 0;
    this.pendingSource = null;
    this._redrawPointMarkers();
    this._renderPoints();
  }

  async _solvePoints() {
    const need = minControlPoints(this.order);
    if (this.points.length < need) { alert(`Need at least ${need} control points for order ${this.order}.`); return; }
    const rec = this.record;
    const transform = solveGeoreference(this.points, this.order);
    rec._currentTransform = transform;
    const img = await this._loadSourceImage(rec);
    const { dataUrl, bounds } = warpImage(img, transform, 1600);
    rec.dataUrl = dataUrl;
    rec.bounds = bounds;
    rec.georeferenced = true;
    this._replaceOverlay(rec);
    this.map.fitBounds(L.latLngBounds(bounds));
    this._setMode(null); // drop gizmo/points listeners; control points list is preserved on the record
    bus.emit("layers:changed");
  }

  _resetPlacement() {
    const rec = this.record;
    rec.dataUrl = rec.sourceDataUrl;
    rec._sourceImg = null;
    rec.georeferenced = false;
    rec._gizmoState = RasterGizmo.fromBounds(rec.bounds);
    this._refreshTransformFromGizmoState(rec);
    this._replaceOverlay(rec);
    if (this.gizmo) { this.gizmo.destroy(); this.gizmo = new RasterGizmo(this.map, rec._gizmoState, () => this._onGizmoChange()); }
    bus.emit("layers:changed");
  }

  _teardownMode() {
    this._setFeatureInteractivity(true);
    if (this.gizmo) { this.gizmo.destroy(); this.gizmo = null; }
    if (this._clickHandler) { this.map.off("click", this._clickHandler); this._clickHandler = null; }
  }

  _teardown() {
    this._teardownMode();
    this.pointMarkers.forEach((m) => this.map.removeLayer(m));
    this.pointMarkers = [];
    this.pendingSource = null;
    this.mode = null;
  }
}
