/* Illustrative UI preview data (prior to Ecopetrol official dataset) */
const DEMO_PARTS = [
  {
    sku: "VAL-CR-408",
    name: 'Válvula Globo 4" ANSI 600',
    location: "PAS-C · FIL-04 · EST-02",
    aisle: "C",
    row: 4,
    matrix: "Vital · A",
    stock: 3,
    rop: 6,
    safety: 4,
    leadTime: 35,
    orderQty: 5,
    deadline: "15 Dic",
    status: "critical",
    statusLabel: "Crítico · Pedir Ya",
    model: "Croston-SBA",
    unitArea: "Unidad Cracking",
    specs: [
      { k: "Material", v: "Acero Inox 316L" },
      { k: "Presión", v: "600 PSI · Brida RF" },
      { k: "Peso", v: "42.5 kg" },
      { k: "Costo unit.", v: "$14.2M COP" }
    ],
    reason:
      "Stock actual (3 uds) caerá bajo el mínimo seguro (4 uds) en 11 días. El proveedor tarda 35 días; pedir 5 unidades hoy evita parada en Unidad Cracking.",
    history: [0, 2, 0, 1, 0, 3, 1, 0, 2, 1, 2, 1],
    forecast: [2, 2, 3, 2]
  },
  {
    sku: "SEL-MK-912",
    name: "Sello Mecánico Doble Bomba P-14",
    location: "PAS-B · FIL-02 · EST-01",
    aisle: "B",
    row: 2,
    matrix: "Vital · A",
    stock: 1,
    rop: 4,
    safety: 3,
    leadTime: 42,
    orderQty: 4,
    deadline: "Inmediato",
    status: "critical",
    statusLabel: "Crítico · Pedir Ya",
    model: "Croston-SBA",
    unitArea: "Bombas Carga Crudo",
    specs: [
      { k: "Cara rotativa", v: "Carburo de Silicio" },
      { k: "Elastómero", v: "Viton Alta Temp" },
      { k: "Eje", v: "75 mm API 682" },
      { k: "Costo unit.", v: "$21.8M COP" }
    ],
    reason:
      "Solo queda 1 sello en estante (bajo stock seguro de 3 uds). Tiempo de importación de 42 días exige emisión inmediata de orden de compra por 4 unidades.",
    history: [1, 0, 0, 1, 0, 0, 2, 0, 1, 0, 1, 1],
    forecast: [1, 1, 2, 1]
  },
  {
    sku: "ROD-SKF-631",
    name: "Rodamiento Axial Bomba Centrífuga",
    location: "PAS-D · FIL-05 · EST-03",
    aisle: "D",
    row: 5,
    matrix: "Vital · B",
    stock: 4,
    rop: 7,
    safety: 4,
    leadTime: 22,
    orderQty: 6,
    deadline: "18 Dic",
    status: "critical",
    statusLabel: "Crítico · Pedir Ya",
    model: "TSB Intermitente",
    unitArea: "Torre Destilación",
    specs: [
      { k: "Serie", v: "7318 BECBM" },
      { k: "Jaula", v: "Latón Mecanizado" },
      { k: "RPM Máx", v: "3.600 RPM" },
      { k: "Costo unit.", v: "$3.9M COP" }
    ],
    reason:
      "Consumo reciente en mantenimiento preventivo redujo el disponible a 4 uds. Pedir 6 uds antes del 18 Dic cubre el pico proyectado de enero.",
    history: [2, 1, 0, 2, 3, 1, 0, 2, 2, 1, 3, 2],
    forecast: [2, 3, 2, 2]
  },
  {
    sku: "SEN-PT-204",
    name: "Transmisor Presión Diferencial HART",
    location: "PAS-E · FIL-01 · EST-06",
    aisle: "E",
    row: 1,
    matrix: "Esencial · A",
    stock: 6,
    rop: 7,
    safety: 4,
    leadTime: 18,
    orderQty: 4,
    deadline: "24 Dic",
    status: "warning",
    statusLabel: "Preventivo",
    model: "Holt-Winters",
    unitArea: "Instrumentación",
    specs: [
      { k: "Rango", v: "0 – 400 bar" },
      { k: "Protocolo", v: "4-20 mA / HART" },
      { k: "Certificación", v: "ATEX Ex ia" },
      { k: "Costo unit.", v: "$6.4M COP" }
    ],
    reason:
      "Se acerca al punto de reorden (7 uds). Programar compra de 4 uds antes del 24 Dic mantiene el nivel de servicio al 96%.",
    history: [1, 1, 2, 1, 2, 1, 1, 2, 1, 2, 1, 2],
    forecast: [2, 1, 2, 2]
  },
  {
    sku: "ACT-NEU-05",
    name: "Actuador Neumático Doble Efecto",
    location: "PAS-F · FIL-03 · EST-01",
    aisle: "F",
    row: 3,
    matrix: "Esencial · B",
    stock: 9,
    rop: 5,
    safety: 3,
    leadTime: 14,
    orderQty: 0,
    deadline: "Sin urgencia",
    status: "ok",
    statusLabel: "Stock Óptimo",
    model: "Holt-Winters",
    unitArea: "Patio Tanques",
    specs: [
      { k: "Torque", v: "450 Nm @ 6 bar" },
      { k: "Montaje", v: "ISO 5211 F10" },
      { k: "Cuerpo", v: "Aluminio Anodizado" },
      { k: "Costo unit.", v: "$2.8M COP" }
    ],
    reason:
      "Cobertura saludable para los próximos 58 días. No requiere emisión de orden de compra en este ciclo.",
    history: [1, 2, 1, 1, 0, 2, 1, 1, 2, 1, 1, 1],
    forecast: [1, 1, 2, 1]
  },
  {
    sku: "FIL-HY-112",
    name: "Filtro Hidráulico Alta Presión 10µm",
    location: "PAS-A · FIL-01 · EST-05",
    aisle: "A",
    row: 1,
    matrix: "Deseable · C",
    stock: 140,
    rop: 18,
    safety: 10,
    leadTime: 10,
    orderQty: 0,
    deadline: "Pausar compras",
    status: "overstock",
    statusLabel: "Sobrestock",
    model: "Croston-SBA",
    unitArea: "Lubricación General",
    specs: [
      { k: "Micraje", v: "10 µm Beta 200" },
      { k: "Elemento", v: "Fibra de Vidrio" },
      { k: "Caudal", v: "120 L/min" },
      { k: "Costo unit.", v: "$0.60M COP" }
    ],
    reason:
      "Inventario excesivo: 140 unidades representan ~7.7 años de cobertura. Bloquear reposición automática y evaluar traslado a Barrancabermeja.",
    history: [2, 1, 0, 2, 1, 0, 1, 0, 2, 1, 0, 1],
    forecast: [1, 1, 1, 1]
  }
];

let selectedSku = DEMO_PARTS[0].sku;
let activeFilter = "all";
let searchQuery = "";
let warehouseSku = DEMO_PARTS[0].sku;
let warehouseMode = "out"; // 'out' | 'in'
let warehouseQty = 1;

function showToast(msg) {
  const el = document.getElementById("previewToast");
  el.textContent = msg;
  el.classList.add("is-visible");
  clearTimeout(window.__toastTimer);
  window.__toastTimer = setTimeout(() => el.classList.remove("is-visible"), 3200);
}

function statusBadgeClass(status) {
  if (status === "critical") return "badge-danger";
  if (status === "warning") return "badge-warn";
  if (status === "overstock") return "badge-info";
  return "badge-ok";
}

function renderTable() {
  const tbody = document.getElementById("partsTableBody");
  const q = searchQuery.trim().toLowerCase();

  const filtered = DEMO_PARTS.filter((p) => {
    const matchesFilter = activeFilter === "all" || p.status === activeFilter;
    const matchesQuery =
      !q ||
      p.sku.toLowerCase().includes(q) ||
      p.name.toLowerCase().includes(q) ||
      p.location.toLowerCase().includes(q);
    return matchesFilter && matchesQuery;
  });

  if (filtered.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="7" style="text-align:center; padding: 28px; color: var(--ink-3);">
          No hay repuestos que coincidan con el filtro o búsqueda actual.
        </td>
      </tr>
    `;
    return;
  }

  tbody.innerHTML = filtered
    .map((p) => {
      const recText =
        p.orderQty > 0
          ? `<span class="rec-strong">Pedir ${p.orderQty} uds</span><span class="rec-date">Antes: ${p.deadline}</span>`
          : `<span class="rec-strong">${p.deadline}</span><span class="rec-date">No generar orden</span>`;

      return `
        <tr data-sku="${p.sku}" class="${p.sku === selectedSku ? "is-selected" : ""}">
          <td>
            <span class="part-cell-name">${p.name}</span>
            <span class="mono-tag">${p.sku}</span>
          </td>
          <td><span class="mono-coord">${p.location}</span></td>
          <td><span class="matrix-tag">${p.matrix}</span></td>
          <td><strong>${p.stock}</strong> / ${p.rop} uds</td>
          <td>${p.leadTime} días</td>
          <td>${recText}</td>
          <td><span class="status-badge ${statusBadgeClass(p.status)}">${p.statusLabel}</span></td>
        </tr>
      `;
    })
    .join("");

  tbody.querySelectorAll("tr[data-sku]").forEach((row) => {
    row.addEventListener("click", () => {
      selectedSku = row.dataset.sku;
      renderTable();
      renderInspector();
    });
  });
}

function renderForecastSvg(part) {
  const wrap = document.getElementById("forecastChart");
  const allVals = [...part.history, ...part.forecast, part.rop];
  const maxVal = Math.max(...allVals, 4);
  const w = 360;
  const h = 132;
  const padL = 22;
  const padR = 10;
  const padT = 14;
  const padB = 22;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;
  const totalCols = part.history.length + part.forecast.length;
  const stepX = plotW / totalCols;

  const yPos = (val) => padT + plotH - (val / maxVal) * plotH;

  let bars = "";
  part.history.forEach((v, i) => {
    const barH = Math.max((v / maxVal) * plotH, 2);
    const x = padL + i * stepX + 3;
    const y = padT + plotH - barH;
    bars += `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${(stepX - 6).toFixed(1)}" height="${barH.toFixed(1)}" rx="2" fill="#9db2a6" />`;
  });

  let predPts = [];
  part.forecast.forEach((v, idx) => {
    const i = part.history.length + idx;
    const x = padL + i * stepX + stepX / 2;
    const y = yPos(v);
    predPts.push({ x, y, v });
  });

  const lastHistX = padL + (part.history.length - 1) * stepX + stepX / 2;
  const lastHistY = yPos(part.history[part.history.length - 1]);
  const linePath = [`M ${lastHistX.toFixed(1)} ${lastHistY.toFixed(1)}`]
    .concat(predPts.map((pt) => `L ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`))
    .join(" ");

  const ropY = yPos(part.rop);
  const splitX = padL + part.history.length * stepX;

  wrap.innerHTML = `
    <svg viewBox="0 0 ${w} ${h}" width="100%" height="132" role="img" aria-label="Gráfico de demanda histórica y pronóstico">
      <line x1="${padL}" y1="${padT + plotH}" x2="${w - padR}" y2="${padT + plotH}" stroke="#dce3da" stroke-width="1" />
      <line x1="${splitX.toFixed(1)}" y1="${padT}" x2="${splitX.toFixed(1)}" y2="${padT + plotH}" stroke="#c5d1c3" stroke-dasharray="3 3" stroke-width="1" />
      <line x1="${padL}" y1="${ropY.toFixed(1)}" x2="${w - padR}" y2="${ropY.toFixed(1)}" stroke="#d9a400" stroke-dasharray="4 3" stroke-width="1.6" />
      <text x="${padL + 2}" y="${Math.max(ropY - 4, 11).toFixed(1)}" font-size="9" font-family="JetBrains Mono, monospace" fill="#8b6900">ROP (${part.rop})</text>
      ${bars}
      <path d="${linePath}" fill="none" stroke="#006837" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" />
      ${predPts
        .map(
          (pt) =>
            `<circle cx="${pt.x.toFixed(1)}" cy="${pt.y.toFixed(1)}" r="3.4" fill="#f5c400" stroke="#00422d" stroke-width="1.5" />`
        )
        .join("")}
      <text x="${padL}" y="${h - 6}" font-size="9" font-family="Public Sans, sans-serif" fill="#64756c">Últimos 12 meses</text>
      <text x="${splitX.toFixed(1)}" y="${h - 6}" font-size="9" font-family="Public Sans, sans-serif" fill="#006837" font-weight="600">Pronóstico +4m</text>
    </svg>
  `;
}

function renderRackMap(part) {
  const grid = document.getElementById("rackMap");
  const aisles = ["A", "B", "C", "D", "E", "F"];
  const cells = [];
  for (let row = 1; row <= 3; row++) {
    for (const a of aisles) {
      const targetRowMatch = Math.min(part.row, 3);
      const isTarget = a === part.aisle && (part.row <= 3 ? row === part.row : row === targetRowMatch);
      const label = a === part.aisle && isTarget ? `${a}-F${part.row}` : `${a}${row}`;
      cells.push(`<div class="rack-cell ${isTarget ? "is-target" : ""}">${label}</div>`);
    }
  }
  grid.innerHTML = cells.join("");
}

function updateWhatIf(part) {
  const slider = document.getElementById("whatIfSlider");
  const delay = Number(slider.value);
  document.getElementById("whatIfValue").textContent = `+${delay} días retraso`;

  const resultBox = document.getElementById("whatIfResult");
  const newLead = part.leadTime + delay;
  if (part.status === "overstock") {
    resultBox.textContent = `Aunque el proveedor tarde ${newLead} días, hay cobertura superior a 4 años. Recomendación intacta: no comprar.`;
    return;
  }

  const extraRisk = delay >= 15 ? "Riesgo severo de parada en planta." : "Margen de seguridad reducido.";
  resultBox.innerHTML = `Con entrega extendida a <strong>${newLead} días</strong>, el punto de reorden sube de ${part.rop} a <strong>${part.rop + Math.ceil(delay / 10)} uds</strong>. ${extraRisk}`;
}

function renderInspector() {
  const part = DEMO_PARTS.find((p) => p.sku === selectedSku) || DEMO_PARTS[0];
  document.getElementById("inspSku").textContent = part.sku;
  document.getElementById("inspName").textContent = part.name;
  const badge = document.getElementById("inspStatus");
  badge.textContent = part.statusLabel;
  badge.className = `status-badge ${statusBadgeClass(part.status)}`;

  document.getElementById("inspDeadline").textContent =
    part.orderQty > 0 ? `Pedir ${part.orderQty} uds · ${part.deadline}` : part.deadline;
  document.getElementById("inspReason").textContent = part.reason;
  document.getElementById("inspModel").textContent = `Modelo: ${part.model}`;
  document.getElementById("inspCoord").textContent = part.location;

  renderForecastSvg(part);
  renderRackMap(part);
  updateWhatIf(part);
}

function renderWarehouseView() {
  const part = DEMO_PARTS.find((p) => p.sku === warehouseSku) || DEMO_PARTS[0];
  document.getElementById("qrDetectedSku").textContent = part.sku;
  document.getElementById("qrDetectedName").textContent = part.name;

  document.getElementById("whSku").textContent = part.sku;
  document.getElementById("whName").textContent = part.name;
  document.getElementById("whLocation").textContent = `Bodega B-02 · ${part.location}`;

  const critBadge = document.getElementById("whCritBadge");
  critBadge.textContent = part.matrix;
  critBadge.className = `status-badge ${statusBadgeClass(part.status)}`;

  document.getElementById("whSpecs").innerHTML = part.specs
    .map(
      (s) => `
      <div class="spec-item">
        <span>${s.k}</span>
        <strong>${s.v}</strong>
      </div>
    `
    )
    .join("");

  document.getElementById("whActionLabel").textContent =
    warehouseMode === "out" ? "Cantidad a retirar:" : "Cantidad a ingresar:";
  document.getElementById("qtyVal").textContent = warehouseQty;
  document.getElementById("whStockNow").textContent = `${part.stock} uds`;
  document.getElementById("whSafety").textContent = `${part.safety} uds`;

  const after =
    warehouseMode === "out" ? Math.max(0, part.stock - warehouseQty) : part.stock + warehouseQty;
  const afterEl = document.getElementById("whStockAfter");
  afterEl.textContent = `${after} uds`;

  const alertBox = document.getElementById("whImpactAlert");
  const alertText = document.getElementById("whImpactText");
  const confirmBtn = document.getElementById("btnConfirmMove");

  if (warehouseMode === "out" && after < part.safety) {
    afterEl.className = "text-danger";
    alertBox.className = "impact-alert is-danger";
    alertText.textContent = `Esta salida deja el material por debajo del stock seguro (${part.safety} uds) con entrega de ${part.leadTime} días. Al confirmar, el Planificador recibirá alerta urgente automática.`;
    confirmBtn.textContent = "Confirmar Salida y Notificar al Planificador";
  } else if (warehouseMode === "out") {
    afterEl.className = "text-ok";
    alertBox.className = "impact-alert is-ok";
    alertText.textContent = `El inventario resultante (${after} uds) se mantiene sobre el stock seguro (${part.safety} uds). Salida operativa sin riesgo inmediato.`;
    confirmBtn.textContent = "Confirmar Salida en Bodega";
  } else {
    afterEl.className = "text-ok";
    alertBox.className = "impact-alert is-ok";
    alertText.textContent = `El ingreso eleva el stock a ${after} uds en ${part.location} y actualiza automáticamente el estado de riesgo en el Panel del Planificador.`;
    confirmBtn.textContent = "Confirmar Entrada en Estantería";
  }

  document.getElementById("quickScanButtons").innerHTML = DEMO_PARTS.slice(0, 4)
    .map(
      (p) => `
      <button type="button" class="quick-btn ${p.sku === warehouseSku ? "is-active" : ""}" data-scan="${p.sku}">
        ${p.sku}
      </button>
    `
    )
    .join("");

  document.querySelectorAll(".quick-btn[data-scan]").forEach((btn) => {
    btn.addEventListener("click", () => {
      warehouseSku = btn.dataset.scan;
      warehouseQty = 1;
      renderWarehouseView();
    });
  });
}

function initNavigation() {
  const railLinks = document.querySelectorAll(".rail-link[data-view]");
  const views = document.querySelectorAll(".view-container");
  const rail = document.querySelector(".side-rail");

  railLinks.forEach((btn) => {
    btn.addEventListener("click", () => {
      const target = btn.dataset.view;
      railLinks.forEach((b) => b.classList.remove("is-active"));
      btn.classList.add("is-active");
      views.forEach((v) => v.classList.toggle("is-active", v.id === `view-${target}`));
      rail.classList.remove("is-open");
    });
  });

  document.getElementById("mobileMenuBtn").addEventListener("click", () => {
    rail.classList.toggle("is-open");
  });

  document.querySelectorAll(".filter-pills .pill").forEach((pill) => {
    pill.addEventListener("click", () => {
      document.querySelectorAll(".filter-pills .pill").forEach((p) => p.classList.remove("is-active"));
      pill.classList.add("is-active");
      activeFilter = pill.dataset.filter;
      renderTable();
    });
  });

  document.getElementById("globalSearch").addEventListener("input", (e) => {
    searchQuery = e.target.value;
    renderTable();
  });

  document.getElementById("whatIfSlider").addEventListener("input", () => {
    const part = DEMO_PARTS.find((p) => p.sku === selectedSku) || DEMO_PARTS[0];
    updateWhatIf(part);
  });

  document.getElementById("btnModeOut").addEventListener("click", () => {
    warehouseMode = "out";
    document.getElementById("btnModeOut").classList.add("is-active");
    document.getElementById("btnModeIn").classList.remove("is-active");
    renderWarehouseView();
  });

  document.getElementById("btnModeIn").addEventListener("click", () => {
    warehouseMode = "in";
    document.getElementById("btnModeIn").classList.add("is-active");
    document.getElementById("btnModeOut").classList.remove("is-active");
    renderWarehouseView();
  });

  document.getElementById("qtyMinus").addEventListener("click", () => {
    warehouseQty = Math.max(1, warehouseQty - 1);
    renderWarehouseView();
  });

  document.getElementById("qtyPlus").addEventListener("click", () => {
    warehouseQty = Math.min(20, warehouseQty + 1);
    renderWarehouseView();
  });

  document.getElementById("btnConfirmMove").addEventListener("click", () => {
    showToast("Vista previa UI: al conectar el backend, este movimiento actualizará el stock y la alerta en tiempo real.");
  });

  document.getElementById("btnExportSap").addEventListener("click", () => {
    showToast("Vista previa UI: aquí se descargará el archivo CSV/Excel listo para importar en SAP.");
  });

  document.getElementById("btnSimDataset").addEventListener("click", () => {
    showToast("Vista previa UI: esperando el archivo oficial de Ecopetrol para procesar datos reales.");
  });

  document.getElementById("btnChatSend").addEventListener("click", () => {
    const input = document.getElementById("chatInput");
    if (!input.value.trim()) {
      showToast("Escribe una consulta de prueba o conecta el motor IA al recibir el dataset.");
      return;
    }
    showToast("Vista previa UI: consulta registrada. Se conectará al catálogo real cuando llegue el dataset.");
    input.value = "";
  });
}

document.addEventListener("DOMContentLoaded", () => {
  initNavigation();
  renderTable();
  renderInspector();
  renderWarehouseView();
});
