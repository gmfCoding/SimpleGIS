// Image georeferencing via polynomial rubber-sheeting: fit a transform from source pixel
// coordinates to world (lon,lat) coordinates using user-picked control points, then warp
// the source raster onto a north-up canvas so it can be shown as a Leaflet image overlay.

function polyTerms(a, b, order) {
  if (order === 1) return [1, a, b];
  return [1, a, b, a * a, a * b, b * b]; // order 2
}

function minPointsFor(order) {
  return order === 1 ? 3 : 6;
}

// Solve (A^T A) c = A^T t via Gaussian elimination for a small square system.
function solveNormalEquations(rows, target) {
  const m = rows[0].length;
  const ata = Array.from({ length: m }, () => new Array(m).fill(0));
  const atb = new Array(m).fill(0);
  for (let r = 0; r < rows.length; r++) {
    for (let i = 0; i < m; i++) {
      atb[i] += rows[r][i] * target[r];
      for (let j = 0; j < m; j++) ata[i][j] += rows[r][i] * rows[r][j];
    }
  }
  // Gaussian elimination with partial pivoting on [ata | atb]
  const n = m;
  const A = ata.map((row, i) => [...row, atb[i]]);
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(A[r][col]) > Math.abs(A[pivot][col])) pivot = r;
    [A[col], A[pivot]] = [A[pivot], A[col]];
    if (Math.abs(A[col][col]) < 1e-12) continue;
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = A[r][col] / A[col][col];
      for (let c = col; c <= n; c++) A[r][c] -= factor * A[col][c];
    }
  }
  return A.map((row, i) => row[n] / (row[i] || 1e-12));
}

function fitDirection(points, order, getInput, getOutput) {
  const rows = points.map((p) => polyTerms(getInput(p)[0], getInput(p)[1], order));
  const targetA = points.map((p) => getOutput(p)[0]);
  const targetB = points.map((p) => getOutput(p)[1]);
  return { coeffA: solveNormalEquations(rows, targetA), coeffB: solveNormalEquations(rows, targetB), order };
}

function evalTransform(fit, a, b) {
  const t = polyTerms(a, b, fit.order);
  const outA = t.reduce((s, v, i) => s + v * fit.coeffA[i], 0);
  const outB = t.reduce((s, v, i) => s + v * fit.coeffB[i], 0);
  return [outA, outB];
}

// controlPoints: [{ px, py, lon, lat }, ...]
export function solveGeoreference(controlPoints, order = 1) {
  if (controlPoints.length < minPointsFor(order)) {
    throw new Error(`Need at least ${minPointsFor(order)} control points for order ${order}`);
  }
  const forward = fitDirection(controlPoints, order, (p) => [p.px, p.py], (p) => [p.lon, p.lat]);
  const inverse = fitDirection(controlPoints, order, (p) => [p.lon, p.lat], (p) => [p.px, p.py]);
  return {
    forward: (px, py) => evalTransform(forward, px, py),
    inverse: (lon, lat) => evalTransform(inverse, lon, lat),
  };
}

export function minControlPoints(order) {
  return minPointsFor(order);
}

// Warp an <img>/<canvas> source through the fitted transform onto a north-up raster.
export function warpImage(imageEl, transform, maxOutputSize = 1600) {
  const w = imageEl.naturalWidth || imageEl.width;
  const h = imageEl.naturalHeight || imageEl.height;

  const srcCanvas = document.createElement("canvas");
  srcCanvas.width = w; srcCanvas.height = h;
  const srcCtx = srcCanvas.getContext("2d");
  srcCtx.drawImage(imageEl, 0, 0);
  const srcData = srcCtx.getImageData(0, 0, w, h).data;

  const corners = [[0, 0], [w, 0], [0, h], [w, h]].map(([px, py]) => transform.forward(px, py));
  const lons = corners.map((c) => c[0]);
  const lats = corners.map((c) => c[1]);
  const west = Math.min(...lons), east = Math.max(...lons);
  const south = Math.min(...lats), north = Math.max(...lats);

  const aspect = (east - west) / (north - south || 1e-9);
  const outW = aspect >= 1 ? maxOutputSize : Math.max(1, Math.round(maxOutputSize * aspect));
  const outH = aspect >= 1 ? Math.max(1, Math.round(maxOutputSize / aspect)) : maxOutputSize;

  const outCanvas = document.createElement("canvas");
  outCanvas.width = outW; outCanvas.height = outH;
  const outCtx = outCanvas.getContext("2d");
  const outData = outCtx.createImageData(outW, outH);

  for (let oy = 0; oy < outH; oy++) {
    const lat = north - (oy / (outH - 1 || 1)) * (north - south);
    for (let ox = 0; ox < outW; ox++) {
      const lon = west + (ox / (outW - 1 || 1)) * (east - west);
      const [sx, sy] = transform.inverse(lon, lat);
      const spx = Math.round(sx), spy = Math.round(sy);
      const di = (oy * outW + ox) * 4;
      if (spx >= 0 && spx < w && spy >= 0 && spy < h) {
        const si = (spy * w + spx) * 4;
        outData.data[di] = srcData[si];
        outData.data[di + 1] = srcData[si + 1];
        outData.data[di + 2] = srcData[si + 2];
        outData.data[di + 3] = 255;
      }
    }
  }
  outCtx.putImageData(outData, 0, 0);
  return {
    dataUrl: outCanvas.toDataURL("image/png"),
    bounds: [[south, west], [north, east]],
  };
}
