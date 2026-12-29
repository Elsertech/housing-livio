import { supabase } from "./supabase.js";
import { requireAdmin } from "./admin-guard.js";

const admin = await requireAdmin();
if (admin) load().catch(showFailure);

const queues = [
    { table: "tenant_viewing_requests", container: "viewing-requests", owner: "requester_id", status: "request_status", statuses: ["requested", "confirmed", "declined", "cancelled", "completed"], label: "Viewing", date: "preferred_date", text: "note" },
    { table: "rental_applications", container: "rental-applications", owner: "applicant_id", status: "application_status", statuses: ["pending", "under_review", "approved", "rejected", "withdrawn"], label: "Application", date: "created_at", text: "applicant_message" },
    { table: "tenant_maintenance_requests", container: "maintenance-requests", owner: "tenant_id", status: "request_status", statuses: ["pending", "assigned", "in_progress", "resolved", "cancelled"], label: "Maintenance", date: "created_at", text: "description" }
];

function showFailure(error) {
    console.error("Housing request review failed:", error);
    const state = document.getElementById("requests-state");
    state.textContent = "Could not load requests. Confirm the housing request migration and administrator permissions.";
    state.style.background = "#fff0ed";
    state.style.color = "#902f21";
}

async function load() {
    let total = 0;
    for (const queue of queues) {
        const { data, error } = await supabase.from(queue.table).select("*").order("created_at", { ascending: false });
        if (error) throw error;
        total += data.length;
        renderQueue(queue, data);
    }
    document.getElementById("requests-state").textContent = `${total} total requests`;
}

function renderQueue(queue, records) {
    const container = document.getElementById(queue.container);
    container.replaceChildren();
    if (!records.length) { container.textContent = "No requests yet."; return; }
    for (const record of records) {
        const card = document.createElement("article"); card.className = "request-card";
        const content = document.createElement("div");
        const title = document.createElement("h3"); title.textContent = record.title || `${queue.label} · ${record.unit_id}`;
        const details = document.createElement("p"); details.textContent = `Property ${record.property_id} · Unit ${record.unit_id} · ${new Date(record[queue.date]).toLocaleString()}`;
        const owner = document.createElement("p"); owner.textContent = `Account: ${record[queue.owner]}`;
        content.append(title, details, owner);
        if (record[queue.text]) { const note = document.createElement("p"); note.textContent = record[queue.text]; content.appendChild(note); }
        const select = document.createElement("select"); select.setAttribute("aria-label", `Update ${queue.label.toLowerCase()} status`);
        for (const status of queue.statuses) select.add(new Option(status.replaceAll("_", " "), status, status === record[queue.status], status === record[queue.status]));
        select.addEventListener("change", async () => {
            const changes = { [queue.status]: select.value };
            if (queue.table === "rental_applications") {
                changes.reviewed_at = new Date().toISOString();
                changes.reviewed_by = admin.user.id;
            }
            if (queue.table === "tenant_maintenance_requests") changes.updated_at = new Date().toISOString();
            const { error } = await supabase.from(queue.table).update(changes).eq("id", record.id);
            if (error) { showFailure(error); select.value = record[queue.status]; return; }
            record[queue.status] = select.value;
        });
        card.append(content, select); container.appendChild(card);
    }
}
