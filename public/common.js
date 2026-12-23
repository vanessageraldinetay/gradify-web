const csrf = document.querySelector('meta[name="csrf"]').content;
const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
const RESULT_COLORS = { Pass: "var(--teal)", Distinction: "var(--sun)", Fail: "#ff9d5c", Withdrawn: "#d9c3ea" };
const COURSE_COLORS = ["var(--pink)", "var(--teal)", "var(--sun)", "#ff9d5c", "#b9a7f0", "#9ec5ff", "#f7a6a0"];

// Text from the database always goes through esc() before it becomes HTML.
const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const showDate = (iso) => (iso ? iso.split("-").reverse().join("/") : "");
const badge = (result) => `<span class="badge" style="--c:${RESULT_COLORS[result] || "var(--line)"}">${esc(result)}</span>`;

async function api(path, method = "GET", body) {
  let response;
  try {
    response = await fetch(path, {
      method,
      headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error("No connection. Check your internet and try again.");
  }
  if (response.status === 401) { location.href = "/login"; throw new Error("Log in to continue."); }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "Something went wrong on the server. Try again.");
  return data;
}

function toast(message, bad = false) {
  const item = document.createElement("div");
  item.className = bad ? "toast bad" : "toast";
  item.textContent = message;
  const box = document.getElementById("toasts");
  box.replaceChildren(item);
  setTimeout(() => item.remove(), 4500);
}

function countUp(element, target, decimals = 0) {
  if (calm) { element.textContent = target.toFixed(decimals); return; }
  const start = performance.now();
  (function step(now) {
    const t = Math.min(Math.max(now - start, 0) / 900, 1);
    element.textContent = (target * (1 - (1 - t) ** 3)).toFixed(decimals);
    if (t < 1) requestAnimationFrame(step);
  })(start);
}

const themeButton = document.getElementById("theme");
if (themeButton) {
  const root = document.documentElement;
  const label = () => { themeButton.textContent = root.dataset.theme === "dark" ? "Light mode" : "Dark mode"; };
  label();
  themeButton.addEventListener("click", () => {
    root.dataset.theme = root.dataset.theme === "dark" ? "light" : "dark";
    try { localStorage.setItem("theme", root.dataset.theme); } catch {}
    label();
  });
}
