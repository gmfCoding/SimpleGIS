import { bus } from "../core/EventBus.js";

const turf = window.turf;

// Applies drafting constraints (angle snap / fixed length / parallel / perpendicular)
// while a vertex is being dragged with Leaflet.Editable. Hooks into the map-level
// "editable:vertex:drag" event and re-snaps the vertex latlng before it is committed.
export class VertexConstraints {
  constructor(map) {
    this.map = map;
    this.mode = "none"; // none | angle | length | parallel | perpendicular
    this.angleStep = 15; // degrees
    this.fixedLength = 10; // meters
    this._bind();
  }

  setMode(mode) {
    this.mode = mode;
    bus.emit("constraints:changed", this.state());
  }

  setAngleStep(v) { this.angleStep = Number(v) || 15; }
  setFixedLength(v) { this.fixedLength = Number(v) || 1; }

  state() {
    return { mode: this.mode, angleStep: this.angleStep, fixedLength: this.fixedLength };
  }

  _bind() {
    this.map.on("editable:vertex:drag", (e) => {
      if (this.mode === "none") return;
      const vertex = e.vertex;
      const prev = vertex.getPrevious && vertex.getPrevious();
      if (!prev) return; // nothing to constrain against for the first vertex
      const anchor = [prev.latlng.lng, prev.latlng.lat];
      const dragged = [vertex.latlng.lng, vertex.latlng.lat];
      let result = dragged;

      if (this.mode === "angle") {
        result = this._snapAngle(anchor, dragged, this.angleStep);
      } else if (this.mode === "length") {
        const bearing = turf.bearing(turf.point(anchor), turf.point(dragged));
        const dest = turf.destination(turf.point(anchor), this.fixedLength / 1000, bearing);
        result = dest.geometry.coordinates;
      } else if (this.mode === "parallel" || this.mode === "perpendicular") {
        const prevPrev = prev.getPrevious && prev.getPrevious();
        if (prevPrev) {
          const refBearing = turf.bearing(turf.point([prevPrev.latlng.lng, prevPrev.latlng.lat]), turf.point(anchor));
          const targetBearing = this.mode === "perpendicular" ? refBearing + 90 : refBearing;
          const dist = turf.distance(turf.point(anchor), turf.point(dragged));
          const dest = turf.destination(turf.point(anchor), dist, this._nearestOfTwo(targetBearing, anchor, dragged));
          result = dest.geometry.coordinates;
        }
      }

      vertex.latlng.lng = result[0];
      vertex.latlng.lat = result[1];
      vertex.setLatLng(vertex.latlng);
    });
  }

  _snapAngle(anchor, dragged, step) {
    const bearing = turf.bearing(turf.point(anchor), turf.point(dragged));
    const dist = turf.distance(turf.point(anchor), turf.point(dragged));
    const snapped = Math.round(bearing / step) * step;
    const dest = turf.destination(turf.point(anchor), dist, snapped);
    return dest.geometry.coordinates;
  }

  // Given a target bearing line (bidirectional), pick whichever of bearing/bearing+180
  // is closer to the direction the user actually dragged towards.
  _nearestOfTwo(bearing, anchor, dragged) {
    const draggedBearing = turf.bearing(turf.point(anchor), turf.point(dragged));
    const opts = [bearing, bearing + 180, bearing - 180];
    let best = opts[0], bestDiff = Infinity;
    for (const b of opts) {
      const diff = Math.abs(((draggedBearing - b + 540) % 360) - 180);
      if (diff < bestDiff) { bestDiff = diff; best = b; }
    }
    return best;
  }
}
