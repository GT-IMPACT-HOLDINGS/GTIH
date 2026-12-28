import { WhiteboardApp } from "./ui.js";
import { OWNERS } from "./model.js";
import { DEFAULT_VELOCITY_MAX_SEC, DEFAULT_VELOCITY_MIN_SEC, } from "./rng.js";
function readVelocityInputs() {
    const minEl = document.getElementById("ag-velocity-min");
    const maxEl = document.getElementById("ag-velocity-max");
    if (!minEl || !maxEl)
        return null;
    const min = Number(minEl.value);
    const max = Number(maxEl.value);
    if (!Number.isFinite(min) || !Number.isFinite(max))
        return null;
    return { min, max };
}
function syncVelocityInputs(min, max) {
    const minEl = document.getElementById("ag-velocity-min");
    const maxEl = document.getElementById("ag-velocity-max");
    if (minEl)
        minEl.value = String(min);
    if (maxEl)
        maxEl.value = String(max);
}
function main() {
    const accordion = document.getElementById("ag-accordion");
    const addVsBtn = document.getElementById("ag-add-value-stream");
    if (!accordion || !addVsBtn)
        return;
    const app = new WhiteboardApp(accordion);
    const initial = readVelocityInputs();
    if (initial) {
        app.setVelocityRange(initial.min, initial.max);
        const lo = Math.min(initial.min, initial.max);
        const hi = Math.max(initial.min, initial.max);
        syncVelocityInputs(Number.isFinite(lo) ? lo : DEFAULT_VELOCITY_MIN_SEC, Number.isFinite(hi) ? hi : DEFAULT_VELOCITY_MAX_SEC);
    }
    const applyVelocity = () => {
        const v = readVelocityInputs();
        if (!v) {
            syncVelocityInputs(DEFAULT_VELOCITY_MIN_SEC, DEFAULT_VELOCITY_MAX_SEC);
            app.setVelocityRange(DEFAULT_VELOCITY_MIN_SEC, DEFAULT_VELOCITY_MAX_SEC);
            return;
        }
        const lo = Math.max(0.1, Math.min(v.min, v.max));
        const hi = Math.max(lo, Math.max(v.min, v.max));
        syncVelocityInputs(lo, hi);
        app.setVelocityRange(lo, hi);
    };
    document.getElementById("ag-velocity-min")?.addEventListener("change", applyVelocity);
    document.getElementById("ag-velocity-max")?.addEventListener("change", applyVelocity);
    const ownersList = document.getElementById("ag-owners-list");
    if (ownersList) {
        const syncOwnerPills = () => {
            const selected = app.getSelectedOwner();
            ownersList.querySelectorAll(".ag-owner-pill").forEach((btn) => {
                const isSelected = btn.dataset.owner === selected;
                btn.classList.toggle("active", isSelected);
                btn.setAttribute("aria-pressed", String(isSelected));
            });
        };
        for (const owner of OWNERS) {
            const pill = document.createElement("button");
            pill.type = "button";
            pill.className = "ag-owner-pill";
            pill.dataset.owner = owner;
            pill.draggable = true;
            pill.textContent = owner;
            pill.title = `Click to select ${owner} (then click a node), or drag onto a node`;
            pill.setAttribute("aria-pressed", "false");
            pill.addEventListener("click", () => {
                const next = app.getSelectedOwner() === owner ? null : owner;
                app.setSelectedOwner(next);
                syncOwnerPills();
            });
            pill.addEventListener("dragstart", (ev) => {
                ev.dataTransfer?.setData("text/plain", owner);
                if (ev.dataTransfer)
                    ev.dataTransfer.effectAllowed = "copy";
            });
            ownersList.appendChild(pill);
        }
    }
    addVsBtn.addEventListener("click", () => app.addValueStream());
    app.start();
}
main();
