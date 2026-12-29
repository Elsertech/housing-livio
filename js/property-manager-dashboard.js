import { supabase } from "./supabase.js";
import "./property-manager-guard.js";

async function loadPortfolio() {
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError) throw authError;
    if (!user) return;
    const { data: assignments, error } = await supabase.from("property_manager_assignments").select("property_id").eq("manager_id", user.id);
    if (error) throw error;
    const ids = [...new Set((assignments || []).map(item => item.property_id))];
    if (!ids.length) { setStatus("No properties have been assigned to your account yet."); return; }
    const [{ data: properties, error: propertiesError }, { data: units, error: unitsError }] = await Promise.all([
        supabase.from("properties").select("id, property_name, address, town, county, status, verification_status").in("id", ids),
        supabase.from("property_units").select("id, property_id, unit_number, unit_address, availability_status").in("property_id", ids)
    ]);
    if (propertiesError) throw propertiesError;
    if (unitsError) throw unitsError;
    const container = document.getElementById("manager-properties");
    container.replaceChildren();
    for (const property of properties || []) {
        const card = document.createElement("article"); card.className = "manager-property";
        const title = document.createElement("h2"); title.textContent = property.property_name || "Property";
        const address = document.createElement("p"); address.textContent = [property.address, property.town, property.county].filter(Boolean).join(", ");
        const state = document.createElement("p"); state.textContent = `Listing: ${property.status || "unknown"} · Verification: ${property.verification_status || "unknown"}`;
        const propertyUnits = (units || []).filter(unit => unit.property_id === property.id);
        const unitLine = document.createElement("p"); unitLine.className = "manager-units";
        unitLine.textContent = propertyUnits.length ? propertyUnits.map(unit => `${unit.unit_number || "Unit"}: ${unit.unit_address || "Address pending"} (${unit.availability_status || "status unknown"})`).join(" · ") : "No units recorded";
        card.append(title, address, state, unitLine); container.appendChild(card);
    }
    setStatus(`${properties?.length || 0} assigned ${properties?.length === 1 ? "property" : "properties"}.`);
}

function setStatus(message, error = false) {
    const status = document.getElementById("manager-state");
    status.textContent = message;
    status.style.background = error ? "#fff0ed" : "#f5f8f5";
    status.style.color = error ? "#902f21" : "#52625a";
}

loadPortfolio().catch(error => { console.error("Manager portfolio failed:", error); setStatus("Could not load your portfolio. Confirm the assignment migration is applied.", true); });
