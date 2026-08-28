import { projectionManager } from "../core/ProjectionManager.js";

// Lets the user pick which CRS coordinates are displayed in (status bar readout).
// Imported data is always reprojected to WGS84 for storage/display on the Leaflet map;
// this only changes how coordinates are *shown*, matching common desktop-GIS workflows.
export class CrsPanel {
  constructor() {
    this.el = document.getElementById("crsPanel");
    this._render();
  }

  _render() {
    const options = projectionManager.list()
      .map(({ code, label }) => `<option value="${code}" ${code === projectionManager.displayCrs ? "selected" : ""}>${label}</option>`)
      .join("");
    this.el.innerHTML = `
      <label>Display coordinate system</label>
      <select id="crsSelect">${options}</select>
      <p class="hint">Map rendering always uses WGS84 / Web Mercator (standard for web maps). Choosing a CRS here
      changes the coordinates shown in the status bar — including GDA2020 geographic and GDA2020 / MGA zone grid
      coordinates for Australian workflows. Imported vector data can be reprojected on import if it specifies a CRS.</p>
    `;
    this.el.querySelector("#crsSelect").onchange = (e) => projectionManager.setDisplayCrs(e.target.value);
  }
}
