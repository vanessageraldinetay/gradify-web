const peek = document.getElementById("peek");
const password = document.getElementById("password");
peek.addEventListener("click", () => {
  const show = password.type === "password";
  password.type = show ? "text" : "password";
  peek.textContent = show ? "Hide" : "Show";
  peek.setAttribute("aria-pressed", show);
});
document.getElementById("login-form").addEventListener("submit", (event) => {
  const button = event.target.querySelector(".primary");
  button.disabled = true;
  button.textContent = "Logging in";
});
addEventListener("pageshow", (event) => { if (event.persisted) location.reload(); });
if (!calm) {
  const stamps = document.querySelectorAll(".drift");
  addEventListener("pointermove", ({ clientX, clientY }) => {
    const x = clientX / innerWidth - 0.5, y = clientY / innerHeight - 0.5;
    stamps.forEach((s) => { s.style.transform = `translate(${x * -s.dataset.depth}px, ${y * -s.dataset.depth}px)`; });
  });
}
