import { bus } from "./EventBus.js";

let _id = 1;
export function nextId(prefix = "layer") {
  return `${prefix}_${_id++}`;
}

// Central registry of layers & groups shown in the sidebar tree.
// A "layer" record: { id, name, type: 'vector'|'raster'|'group', parentId, visible,
//   leafletLayer, geojson (vector only), fields (vector only, persistent schema),
//   style, crs, image (raster only), editable }
export class LayerManager {
  constructor(map) {
    this.map = map;
    this.layers = new Map();
    this.order = []; // root-level ordering (ids), children ordered via parentId membership order
    this.selectedId = null;
  }

  addLayer(record) {
    record.id = record.id || nextId(record.type);
    record.visible = record.visible !== false;
    record.parentId = record.parentId || null;
    this.layers.set(record.id, record);
    this.order.push(record.id);
    if (record.leafletLayer && record.visible) record.leafletLayer.addTo(this.map);
    bus.emit("layers:changed");
    return record;
  }

  addGroup(name, parentId = null) {
    return this.addLayer({ id: nextId("group"), name, type: "group", parentId, children: true });
  }

  get(id) {
    return this.layers.get(id);
  }

  all() {
    return this.order.map((id) => this.layers.get(id)).filter(Boolean);
  }

  children(parentId) {
    return this.all().filter((l) => l.parentId === parentId);
  }

  // Prevents dropping a group into itself or into one of its own descendants.
  canMoveInto(id, parentId) {
    if (id === parentId) return false;
    let cur = parentId;
    while (cur) {
      if (cur === id) return false;
      cur = this.get(cur)?.parentId ?? null;
    }
    return true;
  }

  _reorder(id, parentId, insertBeforeId) {
    const rec = this.layers.get(id);
    if (!rec || !this.canMoveInto(id, parentId)) return;
    rec.parentId = parentId;
    this.order = this.order.filter((x) => x !== id);
    const idx = insertBeforeId != null ? this.order.indexOf(insertBeforeId) : -1;
    this.order.splice(idx >= 0 ? idx : this.order.length, 0, id);
    this._syncZOrder();
    bus.emit("layers:changed");
  }

  // Reparents a layer/group as the last child of `parentId` (or root, if null).
  moveInto(id, parentId) {
    this._reorder(id, parentId, null);
  }

  moveBefore(id, targetId) {
    const target = this.get(targetId);
    if (!target) return;
    this._reorder(id, target.parentId, targetId);
  }

  moveAfter(id, targetId) {
    const target = this.get(targetId);
    if (!target) return;
    const siblingsOrder = this.order.filter((x) => x !== id);
    const insertBeforeId = siblingsOrder[siblingsOrder.indexOf(targetId) + 1] ?? null;
    this._reorder(id, target.parentId, insertBeforeId);
  }

  // Keeps the map draw order in sync with panel order: layers listed higher render on top.
  _syncZOrder() {
    for (let i = this.order.length - 1; i >= 0; i--) {
      this.get(this.order[i])?.leafletLayer?.bringToFront?.();
    }
  }

  remove(id) {
    const rec = this.layers.get(id);
    if (!rec) return;
    // remove children (groups) recursively
    for (const child of this.children(id)) this.remove(child.id);
    if (rec.leafletLayer) this.map.removeLayer(rec.leafletLayer);
    this.layers.delete(id);
    this.order = this.order.filter((x) => x !== id);
    if (this.selectedId === id) this.selectedId = null;
    bus.emit("layers:changed");
  }

  setVisible(id, visible) {
    const rec = this.layers.get(id);
    if (!rec) return;
    rec.visible = visible;
    if (rec.type === "group") {
      for (const child of this.children(id)) this.setVisible(child.id, visible);
    } else if (rec.leafletLayer) {
      if (visible) rec.leafletLayer.addTo(this.map);
      else this.map.removeLayer(rec.leafletLayer);
    }
    bus.emit("layers:changed");
  }

  rename(id, name) {
    const rec = this.layers.get(id);
    if (!rec) return;
    rec.name = name;
    bus.emit("layers:changed");
  }

  select(id) {
    this.selectedId = id;
    bus.emit("layers:selected", this.get(id));
  }

  selected() {
    return this.selectedId ? this.get(this.selectedId) : null;
  }

  zoomTo(id) {
    const rec = this.layers.get(id);
    if (!rec) return;
    if (rec.leafletLayer?.getBounds) {
      const b = rec.leafletLayer.getBounds();
      if (b.isValid()) this.map.fitBounds(b, { maxZoom: 18 });
    }
  }

  // Update the underlying geojson of a vector layer and redraw it, preserving style.
  setGeoJson(id, geojson) {
    const rec = this.layers.get(id);
    if (!rec || rec.type !== "vector") return;
    rec.geojson = geojson;
    bus.emit("layers:data-changed", rec);
  }
}
