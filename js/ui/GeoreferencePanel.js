import { bus } from "../core/EventBus.js";
import { solveGeoreference, warpImage, minControlPoints } from "../georeference/Georeferencer.js";
import { buildImageOverlay } from "../layers/LayerFactory.js";

const L = window.L;

// Georeferencing workflow: pick a pixel on the raw source raster, then the matching
// world location on the map, repeat for >=3 (affine) or >=6 (2nd order polynomial) points,
// then warp the raster onto a north-up canvas using the fitted transform.
export class GeoreferencePanel {
  constructor({ map, layerManager }) {
    this.map = map;
    this.lm = layerManager;
    this.el = document.getElementById("georefPanel");
    this.record = null;
    this.points = [];
    this.order = 1;
    this.tempPx = null;

    bus.on("georef:target", (rec) => this._setTarget(rec));
    this._render();
  }

  _setTarget(rec) {
    this.record = rec;
    this.points = [];
    this.tempPx = null;
    document.querySelector('.tab-btn[data-tab="georef"]').click();
    this._render();
  }

  _render() {
    if (!this.record) {
      this.el.innerHTML = `<p class="hint">Select a raster layer's 📍 button in the Layers panel to start georeferencing.</p>`;
      return;
    }
    this.el.innerHTML = `
      <div><strong>${this.record.name}</strong></div>
      <label>Polynomial order</label>
      <select id="grOrder">
        <option value="1" ${this.order === 1 ? "selected" : ""}>1 — Affine (min 3 pts)</option>
        <option value="2" ${this.order === 2 ? "selected" : ""}>2 — Polynomial (min 6 pts)</option>
      </select>
      <p class="hint">1. Click a point on the source image below. 2. Click the matching location on the map.</p>
      <canvas id="grCanvas" style="width:100%; border:1px solid var(--border); cursor:crosshair;"></canvas>
      <div class="hint" id="grStatus">Click on the image to begin.</div>
      <table class="cp-table" id="grPoints"></table>
      <div class="field-row" style="margin-top:8px;">
        <button class="btn" id="grClear">Clear points</button>
        <button class="btn" id="grApply">Warp & Apply</button>
      </div>
    `;
    this.el.querySelector("#grOrder").onchange = (e) => { this.order = Number(e.target.value); };
    this.el.querySelector("#grClear").onclick = () => { this.points = []; this.tempPx = null; this._renderPoints(); };
    this.el.querySelector("#grApply").onclick = () => this._apply();
    this._setupCanvas();
    this._renderPoints();
  }

  _setupCanvas() {
    const canvas = this.el.querySelector("#grCanvas");
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, 280 / img.width);
      canvas.width = img.width * scale;
      canvas.height = img.height * scale;
      this._imgScale = scale;
      this._imgNaturalW = img.width;
      this._imgNaturalH = img.height;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      this._drawMarkers(ctx, canvas);
    };
    img.src = this.record.dataUrl;
    canvas.onclick = (e) => {
      const rect = canvas.getBoundingClientRect();
      const cx = e.clientX - rect.left, cy = e.clientY - rect.top;
      this.tempPx = { px: cx / this._imgScale, py: cy / this._imgScale };
      const ctx = canvas.getContext("2d");
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      const img2 = new Image(); img2.src = this.record.dataUrl;
      ctx.drawImage(img2, 0, 0, canvas.width, canvas.height);
      this._drawMarkers(ctx, canvas);
      this.el.querySelector("#grStatus").textContent = "Now click the matching location on the map…";
      this.map.once("click", (ev) => this._onMapClick(ev));
    };
  }

  _drawMarkers(ctx, canvas) {
    ctx.fillStyle = "#ff6b6b";
    for (const p of this.points) {
      ctx.beginPath();
      ctx.arc(p.px * this._imgScale, p.py * this._imgScale, 3, 0, 7);
      ctx.fill();
    }
    if (this.tempPx) {
      ctx.fillStyle = "#ffd43b";
      ctx.beginPath();
      ctx.arc(this.tempPx.px * this._imgScale, this.tempPx.py * this._imgScale, 4, 0, 7);
      ctx.fill();
    }
  }

  _onMapClick(ev) {
    if (!this.tempPx) return;
    this.points.push({ px: this.tempPx.px, py: this.tempPx.py, lon: ev.latlng.lng, lat: ev.latlng.lat });
    this.tempPx = null;
    this.el.querySelector("#grStatus").textContent = "Click on the image to add another point.";
    this._renderPoints();
    const canvas = this.el.querySelector("#grCanvas");
    const ctx = canvas.getContext("2d");
    const img2 = new Image(); img2.src = this.record.dataUrl;
    img2.onload = () => { ctx.drawImage(img2, 0, 0, canvas.width, canvas.height); this._drawMarkers(ctx, canvas); };
  }

  _renderPoints() {
    const table = this.el.querySelector("#grPoints");
    table.innerHTML = `<tr><th>#</th><th>px</th><th>py</th><th>lon</th><th>lat</th><th></th></tr>` +
      this.points.map((p, i) => `<tr>
        <td>${i + 1}</td><td>${p.px.toFixed(1)}</td><td>${p.py.toFixed(1)}</td>
        <td>${p.lon.toFixed(6)}</td><td>${p.lat.toFixed(6)}</td>
        <td><button class="icon-btn" data-i="${i}">🗑</button></td>
      </tr>`).join("");
    table.querySelectorAll("button[data-i]").forEach((b) => {
      b.onclick = () => { this.points.splice(Number(b.dataset.i), 1); this._renderPoints(); };
    });
  }

  _apply() {
    const need = minControlPoints(this.order);
    if (this.points.length < need) {
      alert(`Need at least ${need} control points for order ${this.order}.`);
      return;
    }
    const transform = solveGeoreference(this.points, this.order);
    const img = new Image();
    img.onload = () => {
      const { dataUrl, bounds } = warpImage(img, transform);
      this.record.dataUrl = dataUrl;
      this.record.bounds = bounds;
      this.record.georeferenced = true;
      if (this.record.leafletLayer) this.map.removeLayer(this.record.leafletLayer);
      this.record.leafletLayer = buildImageOverlay(dataUrl, bounds);
      if (this.record.visible) this.record.leafletLayer.addTo(this.map);
      this.map.fitBounds(L.latLngBounds(bounds));
      bus.emit("layers:changed");
      this.el.querySelector("#grStatus").textContent = "Georeferencing applied.";
    };
    img.src = this.record.dataUrl;
  }
}
