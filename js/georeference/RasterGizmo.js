// Interactive translate/scale/rotate handles for an unreferenced raster overlay, rendered
// directly on the main map. The raster's placement is modeled as a rectangle in world
// space (center, half-width/half-height in km, rotation in degrees from north) which maps
// exactly onto an affine transform — reusing the same warp machinery as control-point
// georeferencing — so a rotated/scaled preview can be produced with plain image overlays.
const L = window.L;
const turf = window.turf;
export const GEOREF_PANE = "georefPane";

function handleIcon(glyph, cls) {
  return L.divIcon({ className: `gizmo-handle ${cls}`, html: glyph, iconSize: [22, 22], iconAnchor: [11, 11] });
}

export class RasterGizmo {
  constructor(map, state, onChange) {
    this.map = map;
    this.state = state; // { center: [lon,lat], halfWidth, halfHeight (km), rotation (deg) }
    this.onChange = onChange;
    this.handles = {};
    this._build();
  }

  static fromBounds(bounds) {
    const [[south, west], [north, east]] = bounds;
    const center = [(west + east) / 2, (south + north) / 2];
    const halfWidth = turf.distance(turf.point([west, center[1]]), turf.point([east, center[1]]), { units: "kilometers" }) / 2;
    const halfHeight = turf.distance(turf.point([center[0], south]), turf.point([center[0], north]), { units: "kilometers" }) / 2;
    return { center, halfWidth: halfWidth || 0.05, halfHeight: halfHeight || 0.05, rotation: 0 };
  }

  // Returns the 4 world corners in image-corner order: TL, TR, BR, BL.
  static cornersOf(state) {
    const { center, halfWidth, halfHeight, rotation } = state;
    const diag = Math.hypot(halfWidth, halfHeight);
    const baseAngle = (Math.atan2(halfWidth, halfHeight) * 180) / Math.PI;
    const dest = (bearing) => turf.destination(turf.point(center), diag, bearing, { units: "kilometers" }).geometry.coordinates;
    return {
      tl: dest(rotation - baseAngle),
      tr: dest(rotation + baseAngle),
      br: dest(rotation + 180 - baseAngle),
      bl: dest(rotation + 180 + baseAngle),
    };
  }

  // Control points (image pixel corners <-> world corners) for an affine fit, given image size.
  static controlPointsOf(state, width, height) {
    const c = RasterGizmo.cornersOf(state);
    return [
      { px: 0, py: 0, lon: c.tl[0], lat: c.tl[1] },
      { px: width, py: 0, lon: c.tr[0], lat: c.tr[1] },
      { px: width, py: height, lon: c.br[0], lat: c.br[1] },
      { px: 0, py: height, lon: c.bl[0], lat: c.bl[1] },
    ];
  }

  corners() { return RasterGizmo.cornersOf(this.state); }
  controlPoints(width, height) { return RasterGizmo.controlPointsOf(this.state, width, height); }

  _build() {
    if (!this.map.getPane(GEOREF_PANE)) {
      this.map.createPane(GEOREF_PANE);
      this.map.getPane(GEOREF_PANE).style.zIndex = 650;
    }
    const opts = (cls) => ({ icon: handleIcon(cls.glyph, cls.name), draggable: true, pane: GEOREF_PANE });
    this.handles.move = L.marker(this._latlng(this.state.center), opts({ glyph: "✥", name: "move" })).addTo(this.map);
    this.handles.scale = L.marker(this._latlng(this.corners().br), opts({ glyph: "⤡", name: "scale" })).addTo(this.map);
    this.handles.rotate = L.marker(this._latlng(this._rotateHandlePos()), opts({ glyph: "⟳", name: "rotate" })).addTo(this.map);

    this.handles.move.on("drag", (e) => {
      this.state.center = [e.latlng.lng, e.latlng.lat];
      this._reposition();
      this.onChange(this.state);
    });
    this.handles.scale.on("drag", (e) => {
      const dist = turf.distance(turf.point(this.state.center), turf.point([e.latlng.lng, e.latlng.lat]), { units: "kilometers" });
      const bearing = turf.bearing(turf.point(this.state.center), turf.point([e.latlng.lng, e.latlng.lat]));
      const rel = ((bearing - this.state.rotation) * Math.PI) / 180;
      this.state.halfWidth = Math.max(0.01, Math.abs(dist * Math.sin(rel)));
      this.state.halfHeight = Math.max(0.01, Math.abs(dist * Math.cos(rel)));
      this._reposition();
      this.onChange(this.state);
    });
    this.handles.rotate.on("drag", (e) => {
      this.state.rotation = turf.bearing(turf.point(this.state.center), [e.latlng.lng, e.latlng.lat]);
      this._reposition();
      this.onChange(this.state);
    });
  }

  _rotateHandlePos() {
    const extra = this.state.halfHeight * 0.35 + 0.05;
    return turf.destination(turf.point(this.state.center), this.state.halfHeight + extra, this.state.rotation, { units: "kilometers" }).geometry.coordinates;
  }

  _latlng([lon, lat]) { return L.latLng(lat, lon); }

  _reposition() {
    this.handles.move.setLatLng(this._latlng(this.state.center));
    this.handles.scale.setLatLng(this._latlng(this.corners().br));
    this.handles.rotate.setLatLng(this._latlng(this._rotateHandlePos()));
  }

  destroy() {
    Object.values(this.handles).forEach((h) => this.map.removeLayer(h));
    this.handles = {};
  }
}
