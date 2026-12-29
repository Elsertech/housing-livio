import { supabase } from "./supabase.js";
import { requireAdmin } from "./admin-guard.js";

const labels = {
    users: "report-users",
    properties: "report-properties",
    units: "report-units",
    tenancies: "report-tenancies",
    pending: "report-pending",
    moving: "report-moving"
};

async function count(table, filters = []) {
    let query = supabase.from(table).select("id", { count: "exact", head: true });
    filters.forEach(([column, value]) => { query = query.eq(column, value); });
    const { count: result, error } = await query;
    if (error) throw error;
    return result ?? 0;
}

async function loadReports() {
    const admin = await requireAdmin();
    if (!admin) return;

    const result = await Promise.all([
        count("profiles"),
        count("properties"),
        count("property_units"),
        count("tenancies", [["tenancy_status", "active"]]),
        count("properties", [["verification_status", "pending"]]),
        count("relocation_requests")
    ]);

    Object.keys(labels).forEach((key, index) => {
        document.getElementById(labels[key]).textContent = result[index].toLocaleString();
    });
    document.getElementById("report-state").textContent = "Report totals updated.";
}

loadReports().catch(error => {
    console.error("Admin report loading failed:", error);
    document.getElementById("report-state").textContent =
        "Reports could not be loaded. Confirm the database migrations and admin permissions.";
});
