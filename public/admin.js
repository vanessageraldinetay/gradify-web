const schema = JSON.parse(document.getElementById("schema").textContent);
const view = document.getElementById("view");
const editor = document.getElementById("editor");
const editorForm = document.getElementById("editor-form");
const confirmBox = document.getElementById("confirm");
const NAMES = {
  student: ["Students", "student"], lecturer: ["Lecturers", "lecturer"], course_presentation: ["Courses", "course"],
  enrollment: ["Enrollments", "enrollment"], assessment_result: ["Results", "result"],
};
const COLUMNS = {
  student: ["id_student", "gender", "highest_education", "age"],
  lecturer: ["lecturer_id", "lecturer_name", "lecturer_email", "department"],
  course_presentation: ["code_module", "code_presentation", "n_assessments_available"],
  enrollment: ["code_module", "code_presentation", "id_student", "studied_credits", "final_result", "date_registration", "date_unregistration", "lecturer_id"],
  assessment_result: ["code_module", "code_presentation", "id_student", "avg_score", "weighted_score_sum", "n_tma", "avg_score_tma", "n_cma", "avg_score_cma", "n_exam", "avg_score_exam"],
};
let db = null;
let state = { search: "", filter: "", sort: null, down: false };
let metric = "count";
let picked = null;
let flash = null;

const keysOf = (table) => COLUMNS[table].filter((c) => schema[table][c].key);
const idOf = (table, row) => keysOf(table).map((k) => row[k]).join(" ");
const isNumber = (table, col) => ["int", "decimal"].includes(schema[table][col].type) && !schema[table][col].key;
const courseOf = (row) => `${row.code_module} ${row.code_presentation}`;

/* ---------- Overview ---------- */

function overview() {
  const enrollments = db.enrollment;
  const count = (v) => enrollments.filter((e) => e.final_result === v).length;
  view.innerHTML = `
    <div class="page-head"><h1>Overview</h1></div>
    <div class="counts">${["student", "lecturer", "course_presentation", "enrollment"].map((t) =>
      `<a href="#${t}"><span class="big num" data-count="${db[t].length}">0</span>${NAMES[t][0]}</a>`).join("")}</div>
    <div class="panels">
      <section class="panel"><div class="panel-head"><h2>Modules</h2>
        <div class="switch" id="metric"><button data-m="count" aria-pressed="${metric === "count"}">Enrollments</button><button data-m="score" aria-pressed="${metric === "score"}">Average score</button></div></div>
        <p class="soft">Pick a bar to see who is in that module.</p>
        <div class="bars start" id="bars"></div><div class="ticks" id="ticks" aria-hidden="true"></div></section>
      <section class="panel" id="class-panel" aria-live="polite"></section>
      <section class="panel span-2"><h2>Final results</h2>
        <div class="result-bar start" id="results">${schema.enrollment.final_result.options.filter(count).map((r) =>
          `<button style="--c:${RESULT_COLORS[r]};--n:${count(r)}" data-result="${r}" aria-label="${r}: ${count(r)}. Show these enrollments.">${count(r)}</button>`).join("")}</div>
        <div class="legend">${schema.enrollment.final_result.options.map((r) => `<span><i style="--c:${RESULT_COLORS[r]}"></i>${r}</span>`).join("")}</div></section>
    </div>`;
  view.querySelectorAll("[data-count]").forEach((el) => countUp(el, +el.dataset.count));
  drawBars();
  drawClass();
  requestAnimationFrame(() => requestAnimationFrame(() => view.querySelectorAll(".start").forEach((el) => el.classList.remove("start"))));
  view.querySelector("#metric").addEventListener("click", (e) => {
    if (!e.target.dataset.m) return;
    metric = e.target.dataset.m;
    view.querySelectorAll("#metric button").forEach((b) => b.setAttribute("aria-pressed", b.dataset.m === metric));
    drawBars();
  });
  view.querySelector("#results").addEventListener("click", (e) => {
    if (!e.target.dataset.result) return;
    state = { search: "", filter: e.target.dataset.result, sort: null, down: false };
    keepState = true;
    location.hash = "enrollment";
  });
}

function drawBars() {
  const modules = [...new Set(db.course_presentation.map((c) => c.code_module))].sort();
  const values = modules.map((m) => {
    if (metric === "count") return db.enrollment.filter((e) => e.code_module === m).length;
    const s = db.assessment_result.filter((r) => r.code_module === m && r.avg_score !== null).map((r) => r.avg_score);
    return s.length ? s.reduce((a, b) => a + b, 0) / s.length : 0;
  });
  const top = metric === "score" ? 100 : Math.max(...values, 1);
  const bars = view.querySelector("#bars");
  if (bars.children.length !== modules.length) {
    bars.innerHTML = modules.map((m, i) => `<button class="bar" data-module="${esc(m)}"><em class="num" style="font-style:normal"></em><span style="--c:${COURSE_COLORS[i % COURSE_COLORS.length]}"></span></button>`).join("");
    view.querySelector("#ticks").innerHTML = modules.map((m) => `<span>${esc(m)}</span>`).join("");
    bars.addEventListener("click", (e) => {
      const bar = e.target.closest(".bar");
      if (!bar) return;
      picked = picked === bar.dataset.module ? null : bar.dataset.module;
      drawBars();
      drawClass();
    });
  }
  [...bars.children].forEach((bar, i) => {
    const label = metric === "score" ? values[i].toFixed(1) : values[i];
    bar.querySelector("em").textContent = label;
    bar.querySelector("span").style.setProperty("--v", values[i] / top);
    bar.setAttribute("aria-pressed", bar.dataset.module === picked);
    bar.setAttribute("aria-label", `${bar.dataset.module}: ${label} ${metric === "score" ? "average score" : "enrollments"}`);
  });
  bars.classList.toggle("picked", picked !== null);
}

function drawClass() {
  const scoreOf = (e) => db.assessment_result.find((r) => idOf("assessment_result", r) === idOf("enrollment", e))?.avg_score ?? null;
  let rows = db.enrollment.map((e) => ({ ...e, score: scoreOf(e) })).filter((e) => !picked || e.code_module === picked);
  rows.sort((a, b) => (b.score ?? -1) - (a.score ?? -1));
  if (!picked) rows = rows.slice(0, 6);
  view.querySelector("#class-panel").innerHTML = `<h2>${picked ? `Module ${esc(picked)}` : "Highest scores"}</h2>
    ${rows.length ? `<ul class="class-list">${rows.map((e, i) => `<li style="--i:${i}"><span><b class="num">${e.id_student}</b> <span class="soft">${esc(picked ? e.code_presentation : courseOf(e))}</span></span>${badge(e.final_result)}<b class="num">${e.score === null ? "No score" : e.score.toFixed(2)}</b></li>`).join("")}</ul>`
      : `<p class="soft" style="margin-top:1rem">Nobody is enrolled in this module yet.</p>`}`;
}

/* ---------- Tables ---------- */

let keepState = false;
const FILTERS = { student: "highest_education", enrollment: "final_result", assessment_result: "code_module", course_presentation: "code_module", lecturer: "department" };

function tablePage(table) {
  const [title, one] = NAMES[table];
  const options = [...new Set(db[table].map((r) => r[FILTERS[table]]))].sort();
  if (state.filter && !options.includes(state.filter)) state.filter = "";
  view.innerHTML = `
    <div class="page-head"><h1>${title}</h1><button class="btn primary" id="add">Add ${one}</button></div>
    <div class="tools"><input type="search" id="search" placeholder="Search ${title.toLowerCase()}" aria-label="Search ${title.toLowerCase()}" value="${esc(state.search)}">
      <select id="filter" aria-label="Filter by ${schema[table][FILTERS[table]].label.toLowerCase()}"><option value="">Every ${schema[table][FILTERS[table]].label.toLowerCase()}</option>${options.map((o) => `<option ${o === state.filter ? "selected" : ""}>${esc(o)}</option>`).join("")}</select>
      <span class="soft" id="found" role="status"></span></div>
    <div class="table-box"><table><thead><tr>${COLUMNS[table].map((c) => `<th data-col="${c}" class="${isNumber(table, c) ? "r" : ""}"><button type="button">${schema[table][c].label}</button></th>`).join("")}<th class="act"></th></tr></thead><tbody></tbody></table></div>`;
  drawRows(table);
  view.querySelector("#search").addEventListener("input", (e) => { state.search = e.target.value; drawRows(table); });
  view.querySelector("#filter").addEventListener("change", (e) => { state.filter = e.target.value; drawRows(table); });
  view.querySelector("#add").addEventListener("click", () => openEditor(table));
  view.querySelector("thead").addEventListener("click", (e) => {
    const col = e.target.closest("[data-col]")?.dataset.col;
    if (!col) return;
    state.down = state.sort === col ? !state.down : false;
    state.sort = col;
    drawRows(table);
  });
  view.querySelector("tbody").addEventListener("click", (e) => {
    const action = e.target.dataset.do;
    if (!action) return;
    const row = db[table].find((r) => idOf(table, r) === e.target.closest("tr").dataset.id);
    if (action === "edit") openEditor(table, row); else removeRow(table, row);
  });
}

function drawRows(table) {
  const word = state.search.trim().toLowerCase();
  const show = (col, value) => (schema[table][col].type === "date" ? showDate(value) : schema[table][col].type === "decimal" && value !== null ? value.toFixed(2) : String(value ?? ""));
  const mark = (value) => {
    const at = word ? value.toLowerCase().indexOf(word) : -1;
    return at < 0 ? esc(value) : `${esc(value.slice(0, at))}<mark>${esc(value.slice(at, at + word.length))}</mark>${esc(value.slice(at + word.length))}`;
  };
  let rows = db[table].filter((r) => (!state.filter || r[FILTERS[table]] === state.filter) && (!word || COLUMNS[table].some((c) => show(c, r[c]).toLowerCase().includes(word))));
  if (state.sort) {
    const c = state.sort, way = state.down ? -1 : 1;
    rows.sort((a, b) => (a[c] === null) - (b[c] === null) || way * (typeof a[c] === "number" ? a[c] - b[c] : String(a[c]).localeCompare(String(b[c]))));
  }
  view.querySelectorAll("[data-col]").forEach((th) => th.setAttribute("aria-sort", th.dataset.col === state.sort ? (state.down ? "descending" : "ascending") : "none"));
  view.querySelector("#found").textContent = `${rows.length} of ${db[table].length}`;
  view.querySelector("tbody").innerHTML = rows.length ? rows.map((r) => {
    const id = idOf(table, r);
    return `<tr data-id="${esc(id)}" class="${id === flash ? "flash" : ""}">${COLUMNS[table].map((c) => `<td class="num ${isNumber(table, c) ? "r" : ""}">${c === "final_result" ? badge(r[c]) : r[c] === null ? '<span class="soft">None</span>' : mark(show(c, r[c]))}</td>`).join("")}
      <td class="act"><button data-do="edit" aria-label="Edit ${esc(id)}">Edit</button><button class="del" data-do="delete" aria-label="Delete ${esc(id)}">Delete</button></td></tr>`;
  }).join("") : `<tr><td class="empty" colspan="${COLUMNS[table].length + 1}">${db[table].length ? "Nothing matches. Try another search or filter." : `No records yet. Use Add ${NAMES[table][1]} to create the first one.`}</td></tr>`;
  if (flash) { view.querySelector("tr.flash")?.scrollIntoView({ block: "nearest" }); flash = null; }
}

/* ---------- Add, edit, delete ---------- */

function openEditor(table, row = null) {
  const one = NAMES[table][1];
  const linked = {
    enrollment: { id_student: db.student.map((s) => [s.id_student, s.id_student]), lecturer_id: db.lecturer.map((l) => [l.lecturer_id, `${l.lecturer_id} ${l.lecturer_name}`]) },
  }[table] || {};
  // Course and enrollment keys are picked together so they always exist.
  let picker = "";
  const joined = { enrollment: ["code_module", "code_presentation"], assessment_result: ["code_module", "code_presentation", "id_student"] }[table];
  if (joined && !row) {
    const taken = new Set(db.assessment_result.map((r) => idOf("assessment_result", r)));
    const source = table === "enrollment" ? db.course_presentation : db.enrollment.filter((e) => !taken.has(idOf("enrollment", e)));
    if (!source.length) { toast(table === "enrollment" ? "Add a course first." : "Every enrollment already has a result. Add an enrollment first.", true); return; }
    picker = `<label class="full">${table === "enrollment" ? "Course" : "Enrollment"}<select name="_joined">${source.map((s) => `<option value="${esc(JSON.stringify(joined.map((k) => s[k])))}">${esc(joined.map((k) => s[k]).join(" "))}</option>`).join("")}</select></label>`;
  }
  const field = (col) => {
    const f = schema[table][col], value = row ? row[col] ?? "" : col === "studied_credits" ? 60 : "";
    if (picker && joined.includes(col)) return "";
    const lock = row && f.key ? "disabled" : "";
    const options = linked[col] || (f.options && f.options.map((o) => [o, o]));
    const control = options && !lock
      ? `<select name="${col}">${options.map(([v, t]) => `<option value="${esc(v)}" ${String(v) === String(value) ? "selected" : ""}>${esc(t)}</option>`).join("")}</select>`
      : `<input name="${col}" ${lock} value="${esc(value)}" type="${f.type === "date" ? "date" : f.type === "text" ? "text" : "number"}" ${f.type === "decimal" ? 'step="0.01"' : ""} ${f.type === "text" ? `maxlength="${f.max}"` : f.min !== undefined ? `min="${f.min}" max="${f.max}"` : ""}>`;
    return `<label data-field="${col}">${f.label}${control}</label>`;
  };
  editorForm.innerHTML = `<h2>${row ? "Edit" : "Add"} ${one}</h2><div class="fields">${picker}${Object.keys(schema[table]).map(field).join("")}</div>
    <p class="form-error" role="alert"></p><div class="actions"><button type="button" class="btn" id="cancel">Cancel</button><button class="btn primary">${row ? "Save changes" : `Add ${one}`}</button></div>`;
  if (table === "enrollment") {
    const result = editorForm.elements.final_result, left = editorForm.elements.date_unregistration;
    const sync = () => { const out = result.value === "Withdrawn"; left.closest("label").hidden = !out; left.closest("label").style.display = out ? "" : "none"; if (!out) left.value = ""; };
    result.addEventListener("change", sync);
    sync();
  }
  editorForm.querySelector("#cancel").addEventListener("click", () => editor.close());
  editorForm.onsubmit = async (event) => {
    event.preventDefault();
    const body = {};
    Object.keys(schema[table]).forEach((c) => { if (editorForm.elements[c]) body[c] = editorForm.elements[c].value; });
    if (picker) JSON.parse(editorForm.elements._joined.value).forEach((v, i) => { body[joined[i]] = v; });
    const save = editorForm.querySelector(".primary"), error = editorForm.querySelector(".form-error");
    save.disabled = true;
    error.textContent = "";
    try {
      await api(`/api/${table}`, row ? "PUT" : "POST", body);
      db = await api("/api/all");
      flash = keysOf(table).map((k) => String(body[k]).trim()).join(" ");
      if (!row) state = { search: "", filter: "", sort: null, down: false };
      editor.close();
      route();
      toast(row ? "Changes saved." : `${one[0].toUpperCase() + one.slice(1)} added.`);
    } catch (err) {
      error.textContent = err.message;
      save.disabled = false;
    }
  };
  editor.showModal();
}

function removeRow(table, row) {
  const one = NAMES[table][1];
  document.getElementById("confirm-text").textContent = `This permanently deletes ${one} ${idOf(table, row)}.`;
  confirmBox.returnValue = "no";
  confirmBox.onclose = async () => {
    if (confirmBox.returnValue !== "yes") return;
    try {
      await api(`/api/${table}`, "DELETE", Object.fromEntries(keysOf(table).map((k) => [k, row[k]])));
      db = await api("/api/all");
      route();
      toast(`${one[0].toUpperCase() + one.slice(1)} deleted.`);
    } catch (err) { toast(err.message, true); }
  };
  confirmBox.showModal();
}

/* ---------- Navigation ---------- */

let current = null;
function route() {
  if (!db) return;
  const page = NAMES[location.hash.slice(1)] ? location.hash.slice(1) : "overview";
  if (page !== current && !keepState) state = { search: "", filter: "", sort: null, down: false };
  keepState = false;
  current = page;
  document.querySelectorAll("#nav a").forEach((a) => {
    const target = a.hash.slice(1);
    if (target === page) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
    const b = a.querySelector("b");
    if (b) b.textContent = db[target].length;
  });
  if (page === "overview") overview(); else tablePage(page);
}
addEventListener("hashchange", () => { route(); scrollTo(0, 0); });
api("/api/all").then((data) => { db = data; route(); }).catch((err) => { view.innerHTML = `<p class="loading">${esc(err.message)}</p>`; });
