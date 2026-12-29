import { supabase } from "./supabase.js";
import { requireAdmin } from "./admin-guard.js";

const admin = await requireAdmin();
if (admin) loadAssignments().catch(showError);

function setMessage(message, error = false) {
    const element = document.getElementById("assignment-message");
    element.textContent = message;
    element.style.background = error ? "#fff0ed" : "#f5f8f5";
    element.style.color = error ? "#902f21" : "#52625a";
}

function showError(error) {
    console.error("Property manager assignments failed:", error);
    setMessage("Assignments are not available. Check the database migration and administrator permissions.", true);
}

async function loadAssignments() {
    const [propertiesResult, managersResult, assignmentsResult] = await Promise.all([
        supabase.from("properties").select("id, property_name, address, town").order("property_name"),
        supabase.from("profiles").select("id, full_name").eq("role", "property_manager").eq("account_status", "active").order("full_name"),
        supabase.from("property_manager_assignments").select("id, property_id, manager_id, properties(property_name), profiles(full_name)").order("created_at", { ascending: false })
    ]);
    for (const result of [propertiesResult, managersResult, assignmentsResult]) if (result.error) throw result.error;
    const propertySelect = document.getElementById("assignment-property");
    const managerSelect = document.getElementById("assignment-manager");
    propertySelect.replaceChildren(new Option("Select a property", ""));
    managerSelect.replaceChildren(new Option("Select an active manager", ""));
    for (const property of propertiesResult.data || []) propertySelect.add(new Option(`${property.property_name || "Property"} · ${[property.address, property.town].filter(Boolean).join(", ")}`, property.id));
    for (const manager of managersResult.data || []) managerSelect.add(new Option(manager.full_name || manager.id, manager.id));
    renderAssignments(assignmentsResult.data || []);
    setMessage(`${propertiesResult.data?.length || 0} properties · ${managersResult.data?.length || 0} active managers`);
}

function renderAssignments(assignments) {
    const list = document.getElementById("assignment-list");
    list.replaceChildren();
    if (!assignments.length) { list.textContent = "No properties have been assigned yet."; return; }
    for (const assignment of assignments) {
        const row = document.createElement("article"); row.className = "assignment-row";
        const text = document.createElement("div");
        const title = document.createElement("strong"); title.textContent = assignment.properties?.property_name || "Property";
        const manager = document.createElement("span"); manager.textContent = ` · ${assignment.profiles?.full_name || "Manager"}`;
        text.append(title, manager);
        const remove = document.createElement("button"); remove.type = "button"; remove.className = "remove-assignment"; remove.textContent = "Remove";
        remove.addEventListener("click", async () => {
            const { error } = await supabase.from("property_manager_assignments").delete().eq("id", assignment.id);
            if (error) return showError(error);
            await loadAssignments();
        });
        row.append(text, remove); list.appendChild(row);
    }
}

document.getElementById("assignment-form").addEventListener("submit", async event => {
    event.preventDefault();
    const { error } = await supabase.from("property_manager_assignments").insert({
        property_id: document.getElementById("assignment-property").value,
        manager_id: document.getElementById("assignment-manager").value,
        assigned_by: admin.user.id
    });
    if (error) return showError(error);
    event.target.reset();
    await loadAssignments();
});
