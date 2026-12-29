import { supabase } from "./supabase.js";

const view = document.querySelector("[data-landlord-view]")?.dataset.landlordView;
const message = document.getElementById("landlord-ops-message");
const list = document.getElementById("landlord-ops-list");

function value(record, keys, fallback = "Not provided") {
    for (const key of keys) {
        if (record[key] !== null && record[key] !== undefined && String(record[key]).trim()) return String(record[key]);
    }
    return fallback;
}

function setMessage(text, error = false) {
    if (!message) return;
    message.textContent = text;
    message.style.background = error ? "#fff0ed" : "#f5f8f5";
    message.style.color = error ? "#902f21" : "#52635a";
}

function addCard(titleText, lines) {
    const card = document.createElement("article");
    card.className = "ops-card";
    const title = document.createElement("h2");
    title.textContent = titleText;
    card.appendChild(title);
    lines.filter(Boolean).forEach(line => {
        const paragraph = document.createElement("p");
        paragraph.textContent = line;
        card.appendChild(paragraph);
    });
    list.appendChild(card);
}

async function loadLandlordView() {
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError) throw authError;
    if (!user) {
        window.location.href = "../login.html";
        return;
    }

    const { data: profile, error: profileError } = await supabase
        .from("profiles")
        .select("role, account_status")
        .eq("id", user.id)
        .single();
    if (profileError) throw profileError;
    if (profile.role !== "landlord" || profile.account_status !== "active") {
        window.location.href = "../login.html";
        return;
    }

    const { data: properties, error: propertyError } = await supabase
        .from("properties")
        .select("id, property_name, address, town, county")
        .eq("landlord_id", user.id);
    if (propertyError) throw propertyError;

    const ownedProperties = properties || [];
    const propertyById = new Map(ownedProperties.map(property => [property.id, property]));
    const propertyIds = ownedProperties.map(property => property.id);
    if (!propertyIds.length) {
        setMessage("Add a property to see its tenants, maintenance, and rent schedule.");
        return;
    }

    let records = [];
    if (view === "tenants") {
        const result = await supabase.from("tenancies").select("*").in("property_id", propertyIds);
        if (result.error) throw result.error;
        records = (result.data || []).filter(record => record.tenancy_status === "active");

        const tenantIds = [...new Set(records.map(record => record.tenant_id).filter(Boolean))];
        const unitIds = [...new Set(records.map(record => record.unit_id).filter(Boolean))];
        const [profileResult, unitResult] = await Promise.all([
            tenantIds.length ? supabase.from("profiles").select("id, full_name, phone").in("id", tenantIds) : Promise.resolve({ data: [], error: null }),
            unitIds.length ? supabase.from("property_units").select("id, unit_number, unit_address").in("id", unitIds) : Promise.resolve({ data: [], error: null })
        ]);
        if (unitResult.error) throw unitResult.error;
        const profiles = new Map((profileResult.data || []).map(item => [item.id, item]));
        const units = new Map((unitResult.data || []).map(item => [item.id, item]));

        records.forEach(record => {
            const property = propertyById.get(record.property_id);
            const tenant = profiles.get(record.tenant_id);
            const unit = units.get(record.unit_id);
            addCard(tenant?.full_name || "Active tenant", [
                property?.property_name || "Registered property",
                unit?.unit_address || (unit ? `Unit ${unit.unit_number || ""}` : null),
                tenant?.phone ? `Phone: ${tenant.phone}` : "Tenant contact details are not available in this view.",
                `Tenancy status: ${record.tenancy_status}`
            ]);
        });
    } else if (view === "maintenance") {
        const result = await supabase.from("maintenance_requests").select("*").in("property_id", propertyIds);
        if (result.error) throw result.error;
        records = result.data || [];
        records.forEach(record => {
            const property = propertyById.get(record.property_id);
            addCard(value(record, ["title", "subject", "issue_title", "request_title"], "Maintenance request"), [
                property?.property_name,
                value(record, ["description", "details", "issue_description"], "No request details provided."),
                `Status: ${value(record, ["request_status"], "Not specified").replaceAll("_", " ")}`,
                value(record, ["created_at"], "")
            ]);
        });
    } else if (view === "rent") {
        const result = await supabase.from("property_units").select("id, property_id, unit_number, unit_address, rent_amount, availability_status").in("property_id", propertyIds);
        if (result.error) throw result.error;
        records = result.data || [];
        records.forEach(unit => {
            const property = propertyById.get(unit.property_id);
            addCard(`${property?.property_name || "Property"} · Unit ${unit.unit_number || "Not numbered"}`, [
                unit.unit_address,
                `Monthly rent: KSh ${Number(unit.rent_amount || 0).toLocaleString("en-KE")}`,
                `Availability: ${String(unit.availability_status || "Not specified").replaceAll("_", " ")}`
            ]);
        });
    } else {
        throw new Error("This landlord page is not configured.");
    }

    setMessage(`${records.length} ${view === "tenants" ? "active tenant records" : view === "maintenance" ? "maintenance requests" : "rental units"}.`);
    if (!records.length) {
        addCard("Nothing to show yet", [
            view === "tenants"
                ? "Active tenancies for your properties will appear here."
                : view === "maintenance"
                    ? "Maintenance requests for your properties will appear here."
                    : "Add rental units to your properties to build a rent schedule."
        ]);
    }
}

loadLandlordView().catch(error => {
    console.error("Landlord page loading failed:", error);
    setMessage("We could not load this page. Check your account access or try again later.", true);
});
