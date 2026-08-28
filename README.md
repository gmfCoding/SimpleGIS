# SimpleGIS

A lightweight, ArcGIS Pro-inspired GIS for the web. Pure HTML/CSS/JavaScript (ES modules) —
**no Node.js, build step, bundler, or backend server**. Vendor libraries (Leaflet, proj4,
turf, JSZip, shpjs, shp-write, togeojson, tokml, pdf.js) are loaded from CDN in [index.html](index.html).

## Running it

Any static file server works, e.g.:

```bash
python3 -m http.server 8080
```

Then open `http://localhost:8080`.

## Features

- **Layers & groups** — tree view with visibility toggles, color styling, zoom-to-layer.
- **Feature editing** — create points/lines/polygons, edit vertices, delete features,
  attribute table with inline cell editing and row/field add/remove.
- **Vertex drafting constraints** — angle snap, fixed length, parallel, perpendicular,
  applied live while dragging vertices (see [js/editing/VertexConstraints.js](js/editing/VertexConstraints.js)).
- **Geoprocessing console** — write arbitrary JavaScript against `turf` and the current
  layers, push results back as new layers ([js/ui/ConsolePanel.js](js/ui/ConsolePanel.js)).
- **Import/Export** — GeoJSON, Shapefile (zipped), KML, KMZ ([js/io/VectorIO.js](js/io/VectorIO.js)).
- **Project files (.sgis)** — a zipped, portable "local geodatabase" bundling all layers,
  styles and raster images ([js/io/ProjectIO.js](js/io/ProjectIO.js)).
- **Raster import** — PNG/JPEG directly, PDF via client-side rendering of page 1
  ([js/io/RasterIO.js](js/io/RasterIO.js)).
- **Georeferencing** — pick control points between a source raster and the map, fit an
  affine or 2nd-order polynomial transform, and warp the image onto a north-up overlay
  ([js/georeference/Georeferencer.js](js/georeference/Georeferencer.js)).
- **Coordinate systems** — WGS84, Web Mercator, GDA94, GDA2020 (geographic + MGA zones
  49–56) via proj4, selectable for the status-bar coordinate readout
  ([js/core/ProjectionManager.js](js/core/ProjectionManager.js)).

## Project structure

```
index.html          entry point, CDN vendor script tags
css/app.css          UI styling
js/app.js            application bootstrap
js/core/             map, layer registry, projections, event bus
js/layers/           Leaflet layer construction/styling
js/editing/          feature create/edit/delete, vertex constraints
js/io/                vector/raster/project import-export
js/georeference/     control-point transform fitting & image warping
js/ui/                sidebar panels, toolbar, attribute table, modals
```
