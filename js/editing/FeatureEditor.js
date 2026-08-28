import { bus } from "../core/EventBus.js";
import { buildVectorLayer } from "../layers/LayerFactory.js";

const L = window.L;
let _fid = 1;
export function nextFid() { return _fid++; }

// Handles feature create / vertex-edit / delete for vector layers using Leaflet.Editable.
// A vector layer record keeps its data as GeoJSON; the rendered Leaflet layer is rebuilt
// whenever the GeoJSON changes so styling stays consistent.
export class FeatureEditor {
  constructor(map, layerManager) {
    this.map = map;
    this.lm = layerManager;
    this.activeLayerId = null;
    this.editingFeatureLayer = null;
    this.suppressFeatureClicks = false;

    map.on("editable:drawing:commit", (e) => this._onDrawCommit(e));
    map.on("editable:editing", (e) => this._onEdited(e));
  }

  redraw(record) {
    if (record.leafletLayer) this.map.removeLayer(record.leafletLayer);
    record.leafletLayer = buildVectorLayer(record.geojson, record.style);
    if (record.visible) record.leafletLayer.addTo(this.map);
    record.leafletLayer.eachLayer((l) => {
      l.on("click", (ev) => {
        // Let the click bubble to the map untouched (e.g. for georeferencing point-picking)
        // instead of selecting/opening this feature while clicks are suppressed.
        if (this.suppressFeatureClicks) return;
        L.DomEvent.stopPropagation(ev);
        this._onFeatureClick(record, l, ev.originalEvent);
      });
    });
    this._applyEditingState(record);
    bus.emit("layers:changed");
  }

  // Clicking a feature while its layer is in edit mode selects it (ctrl/cmd = add to
  // selection, plain click = replace selection) and only that selection gets vertex
  // handles; otherwise a click just opens the attribute table on the feature.
  _onFeatureClick(record, featureLayer, originalEvent) {
    const fid = featureLayer.feature?.properties?.__fid;
    if (record.editable && fid != null) {
      record.selectedFids = record.selectedFids || new Set();
      if (originalEvent?.ctrlKey || originalEvent?.metaKey) {
        record.selectedFids.has(fid) ? record.selectedFids.delete(fid) : record.selectedFids.add(fid);
      } else {
        record.selectedFids = new Set([fid]);
      }
      this._applyEditingState(record);
      bus.emit("selection:changed", { record });
    }
    bus.emit("feature:clicked", { record, featureLayer, originalEvent });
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

  // Turns edit mode on/off for a layer as a whole. Which individual features actually
  // show draggable vertices is controlled separately by setEditingSelection().
  setEditable(layerId, enabled) {
    const record = this.lm.get(layerId);
    if (!record?.leafletLayer) return;
    record.editable = enabled;
    if (!enabled) record.selectedFids = new Set();
    this._applyEditingState(record);
  }

  // Replaces the set of feature ids (fids) whose vertices are editable — called when the
  // attribute table selection changes, or when a feature is clicked directly on the map.
  setEditingSelection(layerId, fidSet) {
    const record = this.lm.get(layerId);
    if (!record) return;
    record.selectedFids = new Set(fidSet);
    this._applyEditingState(record);
  }

  _applyEditingState(record) {
    if (!record.leafletLayer) return;
    const selected = record.selectedFids || new Set();
    record.leafletLayer.eachLayer((l) => {
      const fid = l.feature?.properties?.__fid;
      const shouldEdit = record.editable && selected.has(fid);
      if (shouldEdit && !l.editEnabled?.()) l.enableEdit?.();
      else if (!shouldEdit && l.editEnabled?.()) l.disableEdit?.();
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
    record.selectedFids?.delete(fid);
    this.redraw(record);
  }
}
