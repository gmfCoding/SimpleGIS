// Tiny modal dialog helper (prompt / confirm / custom content) with no external deps.
const root = () => document.getElementById("modalRoot");

export function closeModal() {
  root().innerHTML = "";
}

export function openModal(innerHtml, { onMount } = {}) {
  root().innerHTML = `<div class="modal-backdrop"><div class="modal-box">${innerHtml}</div></div>`;
  root().querySelector(".modal-backdrop").addEventListener("click", (e) => {
    if (e.target.classList.contains("modal-backdrop")) closeModal();
  });
  onMount?.(root());
}

export function promptModal(title, label, defaultValue = "") {
  return new Promise((resolve) => {
    openModal(`
      <h3>${title}</h3>
      <label>${label}</label>
      <input id="promptInput" value="${defaultValue}" />
      <div class="modal-actions">
        <button class="btn" id="promptCancel">Cancel</button>
        <button class="btn" id="promptOk">OK</button>
      </div>
    `, {
      onMount: (r) => {
        const input = r.querySelector("#promptInput");
        input.focus();
        input.select();
        r.querySelector("#promptOk").onclick = () => { resolve(input.value); closeModal(); };
        r.querySelector("#promptCancel").onclick = () => { resolve(null); closeModal(); };
        input.addEventListener("keydown", (e) => { if (e.key === "Enter") { resolve(input.value); closeModal(); } });
      },
    });
  });
}

export function confirmModal(title, message) {
  return new Promise((resolve) => {
    openModal(`
      <h3>${title}</h3>
      <p>${message}</p>
      <div class="modal-actions">
        <button class="btn" id="confirmCancel">Cancel</button>
        <button class="btn" id="confirmOk">Delete</button>
      </div>
    `, {
      onMount: (r) => {
        r.querySelector("#confirmOk").onclick = () => { resolve(true); closeModal(); };
        r.querySelector("#confirmCancel").onclick = () => { resolve(false); closeModal(); };
      },
    });
  });
}
