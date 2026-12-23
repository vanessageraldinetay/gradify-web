const view = document.getElementById("view");
const RUBBER = { Pass: "var(--good)", Distinction: "var(--magenta)", Fail: "var(--bad)", Withdrawn: "var(--soft)" };
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

function meter(name, count, score, color) {
  if (!count) return `<div class="meter"><div><span>${name}</span><span class="soft">None taken</span></div><div class="track"></div></div>`;
  const known = score !== null;
  return `<div class="meter"><div><span>${name} <span class="soft">${plural(count, "assessment")}</span></span><span class="num">${known ? score.toFixed(2) : "No score"}</span></div>
    <div class="track"><div class="fill" style="--w:${known ? score : 0}%;--c:${color}"></div></div></div>`;
}

function courseCard(c, i) {
  const graded = c.n_tma !== null;
  return `<details class="course" ${i === 0 ? "data-first" : ""}>
    <summary><span class="code" style="--c:${COURSE_COLORS[i % COURSE_COLORS.length]}">${esc(c.code_module)}</span>
      <span><b>Presentation ${esc(c.code_presentation)}</b><br><span class="soft">Taught by ${esc(c.lecturer_name)}</span></span>
      <span class="open-text">See results</span></summary>
    <div class="course-body">
      <div>${graded
        ? meter("Tutor-marked (TMA)", c.n_tma, c.avg_score_tma, "var(--pink)") + meter("Computer-marked (CMA)", c.n_cma, c.avg_score_cma, "var(--teal)") + meter("Final exam", c.n_exam, c.avg_score_exam, "var(--orange)")
        : "<p>Your scores will show here once they are graded.</p>"}</div>
      <div class="rubber" style="--rc:${RUBBER[c.final_result] || "var(--soft)"}">${esc(c.final_result)}</div>
      <div class="facts">
        ${c.avg_score !== null ? `<span>Average score <b class="num">${c.avg_score.toFixed(2)}</b></span>` : ""}
        <span>Credits <b>${c.studied_credits}</b></span>
        <span>Registered on <b class="num">${showDate(c.date_registration)}</b></span>
        ${c.date_unregistration ? `<span>Withdrawn on <b class="num">${showDate(c.date_unregistration)}</b></span>` : ""}
        <span>Contact <b>${esc(c.lecturer_email)}</b></span>
      </div>
    </div></details>`;
}

function render({ profile, courses }) {
  const scores = courses.map((c) => c.avg_score).filter((s) => s !== null);
  const average = scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : null;
  const credits = courses.reduce((sum, c) => sum + c.studied_credits, 0);
  view.innerHTML = `
    <section class="me">
      <button class="flip" id="flip" type="button" aria-pressed="false" aria-label="Student card ${profile.id_student}. Flip to see your profile.">
        <div class="flip-in">
          <div class="stamp-shadow front"><div class="stamp id-card"><div class="id-art"><img src="/icon.svg" alt=""></div>
            <div class="big num">${profile.id_student}</div><p>Student ID</p><p class="hint">Click to flip</p></div></div>
          <div class="stamp-shadow back"><div class="stamp id-card"><h2 style="margin-bottom:1.3rem">Profile</h2><dl>
            <div><dt>Gender</dt><dd>${{ M: "Male", F: "Female" }[profile.gender] || esc(profile.gender)}</dd></div>
            <div><dt>Age</dt><dd>${profile.age ?? "Not set"}</dd></div>
            <div><dt>Highest education</dt><dd>${esc(profile.highest_education)}</dd></div></dl><p class="hint">Click to flip back</p></div></div>
        </div>
      </button>
      <div class="me-text"><h1>Welcome back</h1>
        <p>You have taken ${plural(courses.length, "course")} worth ${plural(credits, "credit")}.</p>
        ${average === null ? "" : `<div class="gauge"><svg viewBox="0 0 120 120" role="img" aria-label="Average score ${average.toFixed(1)} out of 100">
          <circle cx="60" cy="60" r="50"/><circle id="arc" cx="60" cy="60" r="50" pathLength="100"/><text x="60" y="69" id="avg">0</text></svg>
          <p>Average score across your courses, out of 100.</p></div>`}
      </div>
    </section>
    <h2>My courses</h2>
    ${courses.length ? courses.map(courseCard).join("") : `<div class="course empty">You have no enrollments yet. Your admin can add one.</div>`}`;

  if (average !== null) {
    countUp(document.getElementById("avg"), average, 1);
    requestAnimationFrame(() => requestAnimationFrame(() => { document.getElementById("arc").style.strokeDashoffset = 100 - average; }));
  }
  const flip = document.getElementById("flip");
  flip.addEventListener("click", () => {
    const turned = flip.getAttribute("aria-pressed") !== "true";
    flip.setAttribute("aria-pressed", turned);
    flip.classList.remove("moving");
    flip.style.setProperty("--turn", turned ? "180deg" : "0deg");
  });
  if (!calm) {
    flip.addEventListener("pointermove", (e) => {
      const box = flip.getBoundingClientRect();
      flip.style.setProperty("--ry", `${((e.clientX - box.left) / box.width - 0.5) * 16}deg`);
      flip.style.setProperty("--rx", `${((e.clientY - box.top) / box.height - 0.5) * -12}deg`);
    });
    flip.addEventListener("pointerleave", () => { flip.style.setProperty("--rx", "0deg"); flip.style.setProperty("--ry", "0deg"); });
  }
  document.querySelectorAll(".course summary").forEach((s) => s.parentElement.addEventListener("toggle", (e) => {
    s.querySelector(".open-text").textContent = e.target.open ? "Hide results" : "See results";
  }));
  setTimeout(() => { const first = document.querySelector("[data-first]"); if (first) first.open = true; }, calm ? 0 : 900);
}

api("/api/me").then(render).catch((err) => { view.innerHTML = `<p class="loading">${esc(err.message)}</p>`; });
