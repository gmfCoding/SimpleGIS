import { MapManager } from "./core/MapManager.js";
import { LayerManager } from "./core/LayerManager.js";
import { FeatureEditor } from "./editing/FeatureEditor.js";
import { VertexConstraints } from "./editing/VertexConstraints.js";
import { LayerPanel } from "./ui/LayerPanel.js";
import { AttributeTable } from "./ui/AttributeTable.js";
import { LayerPropertiesPanel } from "./ui/LayerPropertiesPanel.js";
import { GeoreferencePanel } from "./ui/GeoreferencePanel.js";
import { ConsolePanel } from "./ui/ConsolePanel.js";
import { CrsPanel } from "./ui/CrsPanel.js";
import { Toolbar } from "./ui/Toolbar.js";

// Application bootstrap: wires the modular subsystems (map, layers, editing, IO, UI panels)
// together. Everything here runs entirely client-side — no node/build tooling or backend.
function initSidebarTabs() {
  document.querySelectorAll(".tab-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".tab-btn").forEach((b) => b.classList.remove("active"));
      document.querySelectorAll(".tab-panel").forEach((p) => p.classList.remove("active"));
      btn.classList.add("active");
      document.getElementById(`panel-${btn.dataset.tab}`).classList.add("active");
    });
  });
}

function main() {
  initSidebarTabs();

  const mapManager = new MapManager("map");
  const map = mapManager.map;

  const layerManager = new LayerManager(map);
  const featureEditor = new FeatureEditor(map, layerManager);
  const vertexConstraints = new VertexConstraints(map);

  const attributeTable = new AttributeTable({ map, layerManager, featureEditor });
  new LayerPanel({ map, layerManager, featureEditor, attributeTable });
  new LayerPropertiesPanel({ layerManager, featureEditor });
  new GeoreferencePanel({ map, layerManager, featureEditor });
  new ConsolePanel({ layerManager, featureEditor });
  new CrsPanel();
  new Toolbar({ map, mapManager, layerManager, featureEditor, vertexConstraints });
}

document.addEventListener("DOMContentLoaded", main);
