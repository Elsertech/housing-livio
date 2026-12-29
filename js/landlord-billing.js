import { supabase } from "./supabase.js";

async function loadPayments() {
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError) throw authError;
    if (!user) { window.location.href = "../login.html"; return; }
    const { data: records, error } = await supabase.from("rent_payment_records").select("id, tenancy_id, billing_period, amount, payment_channel, transaction_reference, payment_status, created_at").order("created_at", { ascending: false });
    if (error) throw error;
    const tenancyIds = [...new Set((records || []).map(item => item.tenancy_id))];
    const { data: tenancies, error: tenancyError } = tenancyIds.length
        ? await supabase.from("tenancies").select("id, property_id, unit_id, payment_reference").in("id", tenancyIds)
        : { data: [], error: null };
    if (tenancyError) throw tenancyError;
    const propertyIds = [...new Set((tenancies || []).map(item => item.property_id))];
    const unitIds = [...new Set((tenancies || []).map(item => item.unit_id).filter(Boolean))];
    const [propertiesResult, unitsResult] = await Promise.all([
        propertyIds.length ? supabase.from("properties").select("id, property_name").in("id", propertyIds) : Promise.resolve({ data: [], error: null }),
        unitIds.length ? supabase.from("property_units").select("id, unit_number, unit_address").in("id", unitIds) : Promise.resolve({ data: [], error: null })
    ]);
    if (propertiesResult.error) throw propertiesResult.error;
    if (unitsResult.error) throw unitsResult.error;
    const tenancyById = new Map((tenancies || []).map(item => [item.id, item]));
    const propertyById = new Map((propertiesResult.data || []).map(item => [item.id, item]));
    const unitById = new Map((unitsResult.data || []).map(item => [item.id, item]));
    const list = document.getElementById("landlord-payment-list"); list.replaceChildren();
    if (!records?.length) { setState("No rent payment reports for your properties yet."); return; }
    setState(`${records.length} payment ${records.length === 1 ? "record" : "records"}`);
    for (const record of records) {
        const tenancy = tenancyById.get(record.tenancy_id);
        const property = tenancy && propertyById.get(tenancy.property_id);
        const unit = tenancy && unitById.get(tenancy.unit_id);
        const card = document.createElement("article"); card.className = "ops-card";
        const period = new Intl.DateTimeFormat("en-KE", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${record.billing_period}T00:00:00Z`));
        const title = document.createElement("h2"); title.textContent = `${period} · KSh ${Number(record.amount).toLocaleString("en-KE")}`;
        const details = document.createElement("p"); details.textContent = `${property?.property_name || "Property"} · ${unit?.unit_address || `Unit ${unit?.unit_number || ""}`.trim()} · ${record.payment_channel} · ${record.payment_status}`;
        const code = document.createElement("p"); code.textContent = `LIVIO payment code: ${tenancy?.payment_reference || "Unavailable"}`;
        const reference = document.createElement("p"); reference.textContent = record.transaction_reference ? `Receipt: ${record.transaction_reference}` : "No receipt reference provided";
        card.append(title, details, code, reference); list.appendChild(card);
    }
}

function setState(message, error = false) {
    const state = document.getElementById("landlord-payment-state");
    state.textContent = message;
    state.style.background = error ? "#fff0ed" : "#f5f8f5";
    state.style.color = error ? "#902f21" : "#52635a";
}

loadPayments().catch(error => { console.error("Landlord payment ledger failed:", error); setState("Could not load rent payment records.", true); });
