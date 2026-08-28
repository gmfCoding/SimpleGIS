import { bus } from "../core/EventBus.js";
import { buildVectorLayer } from "../layers/LayerFactory.js";

const L = window.L;
let _fid = 1;
export function nextFid() { return _fid++; }

// Handles feature create / vertex-edit / delete for vector layers using Leaflet.Editable.
// A vector layer record keeps its data as GeoJSON; the rendered Leaflet layer is rebuilt
// whenever the GeoJSON changes so styling & popups stay consistent.
export class FeatureEditor {
  constructor(map, layerManager) {
    this.map = map;
    this.lm = layerManager;
    this.activeLayerId = null;
    this.editingFeatureLayer = null;

    map.on("editable:drawing:commit", (e) => this._onDrawCommit(e));
    map.on("editable:editing", (e) => this._onEdited(e));
  }

  redraw(record) {
    if (record.leafletLayer) this.map.removeLayer(record.leafletLayer);
    record.leafletLayer = buildVectorLayer(record.geojson, record.style);
    if (record.visible) record.leafletLayer.addTo(this.map);
    record.leafletLayer.eachLayer((l) => {
      l.on("click", (ev) => {
        L.DomEvent.stopPropagation(ev);
        bus.emit("feature:clicked", { record, featureLayer: l });
      });
    });
    bus.emit("layers:changed");
  }

  ensureFids(geojson) {
    for (const f of geojson.features) {
      f.properties = f.properties || {};
      if (f.properties.__fid == null) f.properties.__fid = nextFid();
    }
    return geojson;
  }

  startCreate(layerId, kind) {
    const record = this.lm.get(layerId);
    if (!record || record.type !== "vector") return;
    this.activeLayerId = layerId;
    this._createKind = kind;
    if (kind === "marker") this.map.editTools.startMarker();
    else if (kind === "polyline") this.map.editTools.startPolyline();
    else if (kind === "polygon") this.map.editTools.startPolygon();
  }

  stopCreate() {
    this.map.editTools.stopDrawing();
  }

  _onDrawCommit(e) {
    if (!this.activeLayerId) return;
    const record = this.lm.get(this.activeLayerId);
    if (!record) return;
    const layer = e.layer;
    const geojsonFeature = layer.toGeoJSON();
    geojsonFeature.properties = geojsonFeature.properties || {};
    geojsonFeature.properties.__fid = nextFid();
    this.map.removeLayer(layer);
    record.geojson.features.push(geojsonFeature);
    this.redraw(record);
    this.activeLayerId = null;
  }

  // Enable/disable vertex editing for every feature of a layer.
  setEditable(layerId, enabled) {
    const record = this.lm.get(layerId);
    if (!record?.leafletLayer) return;
    record.editable = enabled;
    record.leafletLayer.eachLayer((l) => {
      if (enabled) l.enableEdit?.();
      else l.disableEdit?.();
    });
  }

  _onEdited(e) {
    // Sync geometry changes made via vertex dragging back into the owning record's GeoJSON.
    const layer = e.layer;
    if (!layer?.feature) return;
    for (const record of this.lm.all()) {
      if (record.type !== "vector" || !record.leafletLayer) continue;
      let matched = false;
      record.leafletLayer.eachLayer((l) => {
        if (l === layer) {
          const idx = record.geojson.features.findIndex((f) => f.properties?.__fid === layer.feature.properties?.__fid);
          if (idx >= 0) record.geojson.features[idx] = layer.toGeoJSON();
          matched = true;
        }
      });
      if (matched) break;
    }
  }

  deleteFeature(record, featureLayer) {
    const fid = featureLayer.feature?.properties?.__fid;
    record.geojson.features = record.geojson.features.filter((f) => f.properties?.__fid !== fid);
    this.redraw(record);
  }
}
