// Coordinate reference system registry & reprojection helpers, built on proj4js.
// The map itself is always rendered in Leaflet's default CRS (WGS84 lon/lat -> EPSG:3857),
// this module lets data be imported from / displayed in other CRS such as GDA2020.
const proj4 = window.proj4;

const DEFS = {
  "EPSG:4326": { label: "WGS 84 (EPSG:4326)", def: "+proj=longlat +datum=WGS84 +no_defs" },
  "EPSG:3857": { label: "WGS 84 / Pseudo-Mercator (EPSG:3857)", def: "+proj=merc +a=6378137 +b=6378137 +lat_ts=0 +lon_0=0 +x_0=0 +y_0=0 +k=1 +units=m +nadgrids=@null +wktext +no_defs" },
  "EPSG:4283": { label: "GDA94 (EPSG:4283)", def: "+proj=longlat +ellps=GRS80 +no_defs" },
  "EPSG:7844": { label: "GDA2020 (EPSG:7844)", def: "+proj=longlat +ellps=GRS80 +no_defs" },
};

// GDA2020 / MGA zones 49-56 (EPSG:7849-7856), UTM south on GRS80 ellipsoid.
for (let zone = 49; zone <= 56; zone++) {
  const epsg = `EPSG:${7800 + zone}`;
  DEFS[epsg] = {
    label: `GDA2020 / MGA zone ${zone} (${epsg})`,
    def: `+proj=utm +zone=${zone} +south +ellps=GRS80 +towgs84=0,0,0,0,0,0,0 +units=m +no_defs`,
  };
}

class ProjectionManager {
  constructor() {
    this.displayCrs = "EPSG:4326";
    for (const [code, { def }] of Object.entries(DEFS)) {
      proj4.defs(code, def);
    }
  }

  list() {
    return Object.entries(DEFS).map(([code, { label }]) => ({ code, label }));
  }

  isKnown(code) {
    return Object.prototype.hasOwnProperty.call(DEFS, code);
  }

  setDisplayCrs(code) {
    if (this.isKnown(code)) this.displayCrs = code;
  }

  // Convert a single [lon, lat] (WGS84) point to the given CRS for display.
  fromWgs84(lonLat, toCode = this.displayCrs) {
    if (toCode === "EPSG:4326") return lonLat;
    return proj4("EPSG:4326", toCode, lonLat);
  }

  toWgs84(coord, fromCode) {
    if (fromCode === "EPSG:4326") return coord;
    return proj4(fromCode, "EPSG:4326", coord);
  }

  // Reproject an entire GeoJSON object's coordinates from fromCode into WGS84 in place, returns new object.
  reprojectGeoJsonToWgs84(geojson, fromCode) {
    if (fromCode === "EPSG:4326" || !fromCode) return geojson;
    const clone = JSON.parse(JSON.stringify(geojson));
    const transform = (coords) => {
      if (typeof coords[0] === "number") return this.toWgs84(coords, fromCode);
      return coords.map(transform);
    };
    const features = clone.type === "FeatureCollection" ? clone.features : [clone];
    for (const f of features) {
      if (f.geometry) f.geometry.coordinates = transform(f.geometry.coordinates);
    }
    return clone;
  }

  formatCoord(lonLat) {
    const [x, y] = this.fromWgs84(lonLat);
    if (this.displayCrs === "EPSG:4326" || this.displayCrs === "EPSG:7844" || this.displayCrs === "EPSG:4283") {
      return `${y.toFixed(6)}, ${x.toFixed(6)}`;
    }
    return `E ${x.toFixed(2)}, N ${y.toFixed(2)}`;
  }
}

export const projectionManager = new ProjectionManager();
