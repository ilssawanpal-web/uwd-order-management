// ==========================================
// CONFIGURATION
// ==========================================
const SPREADSHEET_ID = "1kfPiGUEkBywaRY20eNjKepn1lkzhigtQYLZecjdPIPM";

// SHA-256 hashes for demo users.
// Default: admin / uwd2026
// To generate a new SHA-256 hash in browser console:
// crypto.subtle.digest("SHA-256", new TextEncoder().encode("your_password")).then(b => console.log([...new Uint8Array(b)].map(x => x.toString(16).padStart(2, "0")).join("")))
const USERS = {
  admin: "8d06262f5a67651153506996362171216a2936877333571a798256a41876311d"
};

// State
let currentSheet = "Work Order";
let allRows = [];
let filteredRows = [];
let budgetChartInstance = null;
let monthlyChartInstance = null;

// ==========================================
// AUTHENTICATION
// ==========================================
async function sha256(message) {
  const msgBuffer = new TextEncoder().encode(message);
  const hashBuffer = await crypto.subtle.digest("SHA-256", msgBuffer);
  return [...new Uint8Array(hashBuffer)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function checkSession() {
  const user = sessionStorage.getItem("uwd_user");
  if (user) {
    document.getElementById("login-view").classList.add("hidden");
    document.getElementById("dashboard-view").classList.remove("hidden");
    document.getElementById("user-display").textContent = `Signed in: ${user}`;
    loadSheetData(currentSheet);
  }
}

document.getElementById("login-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const username = document.getElementById("username").value.trim();
  const password = document.getElementById("password").value;
  const errorEl = document.getElementById("login-error");

  const hash = await sha256(password);
  if (USERS[username] && USERS[username] === hash) {
    errorEl.classList.add("hidden");
    sessionStorage.setItem("uwd_user", username);
    checkSession();
  } else {
    errorEl.classList.remove("hidden");
  }
});

document.getElementById("logout-btn").addEventListener("click", () => {
  sessionStorage.removeItem("uwd_user");
  location.reload();
});

// ==========================================
// GOOGLE SHEETS CSV LOADER & PARSER
// ==========================================
function parseCSV(text) {
  const rows = [];
  let row = [];
  let val = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    const next = text[i + 1];
    if (c === '"' && inQuotes && next === '"') {
      val += '"';
      i++;
    } else if (c === '"') {
      inQuotes = !inQuotes;
    } else if (c === "," && !inQuotes) {
      row.push(val.trim());
      val = "";
    } else if ((c === "\n" || c === "\r") && !inQuotes) {
      if (c === "\r" && next === "\n") i++;
      row.push(val.trim());
      if (row.some((cell) => cell !== "")) rows.push(row);
      row = [];
      val = "";
    } else {
      val += c;
    }
  }
  if (val || row.length) {
    row.push(val.trim());
    rows.push(row);
  }
  return rows;
}

function normalizeRecord(headers, values, sheetName) {
  const raw = {};
  headers.forEach((h, idx) => (raw[h] = values[idx] || ""));

  if (sheetName === "Work Order") {
    return {
      sn: raw["Work Order Details /S.N."] || "",
      contractor: raw["Work Order Details /Name of Contractor"] || raw["Work Order Details /Name of Contractor "] || "",
      description: raw["Work Order Details /Description of Work"] || "",
      date: raw["Work Order Details /Date"] || "",
      dos: raw["Work Order Details /D.O.S."] || "",
      doc: raw["Work Order Details /D.O.C."] || "",
      estimatedValue: parseAmount(raw["Work Order Details /Estimated Value"]),
      tenderedValue: parseAmount(raw["Work Order Details /Tendered Value"]),
      budgetHead: raw["Work Order Details /Budget Head/ Sub-head"] || "",
      ee: raw["Concerned/E.E."] || "",
      ae: raw["Concerned/A.E."] || "",
      fileUrl: raw["W/O File"] || "",
      mbPage: raw["Payment Details/MB/ Page No."] || "",
      samarthRef: raw["Payment Details/Samarth Ref."] || "",
      invoice: raw["Payment Details/Vendor Invoice No./ Date"] || "",
      expenditure: parseAmount(raw["Payment Details/Expenditure"]),
      status: raw["Payment Details/Payment Status"] || "Pending"
    };
  } else {
    return {
      sn: raw["P/O No."] || "",
      contractor: raw["Name of Contractor"] || "",
      description: raw["Description of Work"] || "",
      date: raw["Date"] || "",
      dos: "-",
      doc: "-",
      estimatedValue: 0,
      tenderedValue: parseAmount(raw["Value Of Work"]),
      budgetHead: raw["Budget Head/ Sub-head"] || "",
      ee: raw["E.E."] || "",
      ae: raw["A.E."] || "",
      fileUrl: raw["W/O File"] || "",
      mbPage: raw["MB/ Page No."] || "",
      samarthRef: raw["Samarth Ref."] || "",
      invoice: raw["Vendor Invoice No./ Date"] || "",
      expenditure: parseAmount(raw["Expenditure"]),
      status: raw["Payment Status"] || "Pending"
    };
  }
}

function parseAmount(str) {
  if (!str) return 0;
  const num = parseFloat(String(str).replace(/[^0-9.-]+/g, ""));
  return isNaN(num) ? 0 : num;
}

function formatINR(num) {
  return "₹" + Number(num || 0).toLocaleString("en-IN", { maximumFractionDigits: 0 });
}

async function loadSheetData(sheetName) {
  const statusEl = document.getElementById("data-status");
  statusEl.textContent = "Fetching live data...";

  const url = `https://docs.google.com/spreadsheets/d/${SPREADSHEET_ID}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(sheetName)}`;

  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error("Sheet not publicly readable");
    const csvText = await res.text();
    const parsed = parseCSV(csvText);

    if (parsed.length < 2) throw new Error("No data rows found");
    const headers = parsed[0];
    allRows = parsed.slice(1).map((r) => normalizeRecord(headers, r, sheetName));
    statusEl.textContent = `Live: ${allRows.length} records`;
  } catch (err) {
    console.warn("Using sample data fallback:", err.message);
    statusEl.textContent = "Demo Mode (Share sheet as 'Anyone with link can view' for live sync)";
    allRows = getSampleData(sheetName);
  }

  populateFilterDropdowns();
  applyFilters();
}

function getSampleData(sheetName) {
  return [
    {
      sn: sheetName === "Work Order" ? "WO-01" : "PO-01",
      contractor: "ABC Infra Builders",
      description: "Repair & maintenance of main academic block corridor",
      date: "12-04-2026",
      dos: "15-04-2026",
      doc: "15-06-2026",
      estimatedValue: 480000,
      tenderedValue: 455000,
      budgetHead: "Campus Maintenance",
      ee: "R. Sharma",
      ae: "A. Verma",
      fileUrl: "",
      mbPage: "MB-12 / P-45",
      samarthRef: "SAM-2026-104",
      invoice: "INV-88 / 20-06-2026",
      expenditure: 455000,
      status: "Paid"
    },
    {
      sn: sheetName === "Work Order" ? "WO-02" : "PO-02",
      contractor: "Apex Electricals",
      description: "LED lighting upgrade in Hostel Block B",
      date: "03-05-2026",
      dos: "05-05-2026",
      doc: "25-05-2026",
      estimatedValue: 220000,
      tenderedValue: 210000,
      budgetHead: "Electrical Works",
      ee: "R. Sharma",
      ae: "S. Gupta",
      fileUrl: "",
      mbPage: "MB-14 / P-12",
      samarthRef: "SAM-2026-119",
      invoice: "INV-102 / 01-06-2026",
      expenditure: 0,
      status: "Pending"
    }
  ];
}

// ==========================================
// FILTERS, KPIs, CHARTS & TABLE
// ==========================================
function populateFilterDropdowns() {
  fillSelect("filter-contractor", "All Contractors", allRows.map((r) => r.contractor));
  fillSelect("filter-budget", "All Budget Heads", allRows.map((r) => r.budgetHead));
  fillSelect("filter-ee", "All E.E.", allRows.map((r) => r.ee));
  fillSelect("filter-ae", "All A.E.", allRows.map((r) => r.ae));
  fillSelect("filter-status", "All Payment Statuses", allRows.map((r) => r.status));
}

function fillSelect(id, defaultLabel, values) {
  const select = document.getElementById(id);
  const unique = [...new Set(values.filter(Boolean))].sort();
  select.innerHTML = `<option value="">${defaultLabel}</option>` +
    unique.map((v) => `<option value="${v}">${v}</option>`).join("");
}

function applyFilters() {
  const q = document.getElementById("search-input").value.toLowerCase();
  const c = document.getElementById("filter-contractor").value;
  const b = document.getElementById("filter-budget").value;
  const ee = document.getElementById("filter-ee").value;
  const ae = document.getElementById("filter-ae").value;
  const st = document.getElementById("filter-status").value;

  filteredRows = allRows.filter((r) => {
    const matchesSearch =
      !q ||
      r.sn.toLowerCase().includes(q) ||
      r.contractor.toLowerCase().includes(q) ||
      r.description.toLowerCase().includes(q) ||
      r.samarthRef.toLowerCase().includes(q);
    return (
      matchesSearch &&
      (!c || r.contractor === c) &&
      (!b || r.budgetHead === b) &&
      (!ee || r.ee === ee) &&
      (!ae || r.ae === ae) &&
      (!st || r.status === st)
    );
  });

  renderKPIs();
  renderCharts();
  renderTable();
}

function renderKPIs() {
  const totalOrders = filteredRows.length;
  const totalVal = filteredRows.reduce((s, r) => s + r.tenderedValue, 0);
  const totalExp = filteredRows.reduce((s, r) => s + r.expenditure, 0);
  const paidCount = filteredRows.filter((r) =>
    /paid|processed|completed/i.test(r.status)
  ).length;

  document.getElementById("kpi-orders").textContent = totalOrders;
  document.getElementById("kpi-value").textContent = formatINR(totalVal);
  document.getElementById("kpi-expenditure").textContent = formatINR(totalExp);
  document.getElementById("kpi-paid").textContent = `${paidCount} / ${totalOrders}`;
}

function renderCharts() {
  // 1. Top Budget Heads
  const budgetMap = {};
  filteredRows.forEach((r) => {
    const key = r.budgetHead || "Unspecified";
    budgetMap[key] = (budgetMap[key] || 0) + r.tenderedValue;
  });
  const topBudgets = Object.entries(budgetMap)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 7);

  if (budgetChartInstance) budgetChartInstance.destroy();
  budgetChartInstance = new Chart(document.getElementById("budgetChart"), {
    type: "bar",
    data: {
      labels: topBudgets.map((x) => x[0]),
      datasets: [{
        label: "Value (₹)",
        data: topBudgets.map((x) => x[1]),
        backgroundColor: "#1a56db"
      }]
    },
    options: { indexAxis: "y", responsive: true, plugins: { legend: { display: false } } }
  });

  // 2. Monthly Trends
  const monthMap = {};
  filteredRows.forEach((r) => {
    const m = r.date ? r.date.slice(3, 10) || "Unknown" : "Unknown";
    if (!monthMap[m]) monthMap[m] = { value: 0, count: 0 };
    monthMap[m].value += r.tenderedValue;
    monthMap[m].count += 1;
  });
  const months = Object.keys(monthMap);

  if (monthlyChartInstance) monthlyChartInstance.destroy();
  monthlyChartInstance = new Chart(document.getElementById("monthlyChart"), {
    data: {
      labels: months,
      datasets: [
        {
          type: "bar",
          label: "Order Value (₹)",
          data: months.map((m) => monthMap[m].value),
          backgroundColor: "#93c5fd",
          yAxisID: "y"
        },
        {
          type: "line",
          label: "Order Count",
          data: months.map((m) => monthMap[m].count),
          borderColor: "#1e3a8a",
          yAxisID: "y1"
        }
      ]
    },
    options: {
      responsive: true,
      scales: {
        y: { position: "left" },
        y1: { position: "right", grid: { drawOnChartArea: false } }
      }
    }
  });
}

function renderTable() {
  document.getElementById("table-title").textContent = `${currentSheet} Records (${filteredRows.length})`;
  const thead = document.getElementById("table-head");
  const tbody = document.getElementById("table-body");

  thead.innerHTML = `
    <tr>
      <th>${currentSheet === "Work Order" ? "S.N." : "P/O No."}</th>
      <th>Contractor</th>
      <th>Description of Work</th>
      <th>Date</th>
      <th>Tendered / Work Value</th>
      <th>Budget Head</th>
      <th>E.E. / A.E.</th>
      <th>W/O File</th>
      <th>Samarth Ref.</th>
      <th>Expenditure</th>
      <th>Status</th>
    </tr>
  `;

  tbody.innerHTML = filteredRows
    .map((r) => {
      const isPaid = /paid|processed|completed/i.test(r.status);
      const fileCell = r.fileUrl && r.fileUrl.startsWith("http")
        ? `<a href="${r.fileUrl}" target="_blank" rel="noopener" class="pdf-link">Open PDF</a>`
        : `<span style="color:#9ca3af">-</span>`;
      return `
        <tr>
          <td><strong>${r.sn}</strong></td>
          <td>${r.contractor}</td>
          <td class="wrap-col">${r.description}</td>
          <td>${r.date}</td>
          <td>${formatINR(r.tenderedValue)}</td>
          <td>${r.budgetHead}</td>
          <td>${r.ee} / ${r.ae}</td>
          <td>${fileCell}</td>
          <td>${r.samarthRef}</td>
          <td>${formatINR(r.expenditure)}</td>
          <td><span class="badge ${isPaid ? "badge-paid" : "badge-pending"}">${r.status}</span></td>
        </tr>
      `;
    })
    .join("");
}

// ==========================================
// EVENT LISTENERS
// ==========================================
document.querySelectorAll(".tab-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".tab-btn").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    currentSheet = btn.dataset.sheet;
    loadSheetData(currentSheet);
  });
});

["search-input", "filter-contractor", "filter-budget", "filter-ee", "filter-ae", "filter-status"].forEach((id) => {
  document.getElementById(id).addEventListener("input", applyFilters);
});

document.getElementById("clear-filters").addEventListener("click", () => {
  document.getElementById("search-input").value = "";
  ["filter-contractor", "filter-budget", "filter-ee", "filter-ae", "filter-status"].forEach(
    (id) => (document.getElementById(id).value = "")
  );
  applyFilters();
});

document.getElementById("refresh-btn").addEventListener("click", () => loadSheetData(currentSheet));

document.getElementById("export-csv").addEventListener("click", () => {
  const headers = ["S.N.", "Contractor", "Description", "Date", "Value", "Budget Head", "E.E.", "A.E.", "Samarth Ref", "Expenditure", "Status"];
  const lines = [headers.join(",")].concat(
    filteredRows.map((r) =>
      [r.sn, r.contractor, `"${r.description.replace(/"/g, '""')}"`, r.date, r.tenderedValue, r.budgetHead, r.ee, r.ae, r.samarthRef, r.expenditure, r.status].join(",")
    )
  );
  const blob = new Blob([lines.join("\n")], { type: "text/csv" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `${currentSheet.replace(/\s+/g, "_")}_Export.csv`;
  a.click();
});

checkSession();
