
import { supabase } from "./supabase.js";
import { requireAdmin } from "./admin-guard.js";

function showValue(elementId, value) {
    const element = document.getElementById(elementId);
    if (element) element.textContent = value;
}

async function getCount(table, filters = []) {
    let query = supabase
        .from(table)
        .select("id", { count: "exact", head: true });

    for (const filter of filters) {
        query = query.eq(filter.column, filter.value);
    }

    const { count, error } = await query;

    if (error) {
        console.error(`Could not count ${table}:`, error);
        return "Error";
    }

    return count ?? 0;
}

async function initialiseAdminDashboard() {
    try {
        // Protect the dashboard using the existing admin guard.
        const admin = await requireAdmin();
        if (!admin) return;

        // Load administrator profile.
        const { data: profile, error: profileError } = await supabase
            .from("profiles")
            .select("full_name")
            .eq("id", admin.user.id)
            .maybeSingle();

        if (profileError) {
            console.error("Profile loading error:", profileError);
        }

        const name =
            profile?.full_name ||
            admin.user.user_metadata?.full_name ||
            admin.user.email ||
            "LIVIO Administrator";

        showValue("user-name", name);
        showValue("welcome-name", name);

        // Main dashboard statistics.
        const [
            users,
            properties,
            units,
            tenancies
        ] = await Promise.all([
            getCount("profiles"),
            getCount("properties"),
            getCount("property_units"),
            getCount("tenancies", [
                { column: "tenancy_status", value: "active" }
            ])
        ]);

        showValue("admin-total-users", users);
        showValue("admin-total-properties", properties);
        showValue("admin-total-units", units);
        showValue("admin-active-tenancies", tenancies);

        // Pending administrative actions.
        const [
            pendingVerifications,
            pendingProperties,
            pendingUsers,
            maintenanceRequests
        ] = await Promise.all([
            getCount("properties", [
                { column: "verification_status", value: "pending" }
            ]),

            getCount("properties", [
                { column: "status", value: "draft" }
            ]),

            getCount("profiles", [
                { column: "account_status", value: "pending" }
            ]),

            // Counts all maintenance requests.
            // There are currently no maintenance records.
            getCount("maintenance_requests")
        ]);

        showValue("pending-verifications", pendingVerifications);
        showValue("pending-properties", pendingProperties);
        showValue("pending-users", pendingUsers);
        showValue("pending-maintenance", maintenanceRequests);

        console.log("LIVIO Admin Dashboard loaded.", {
            administrator: admin.user.id,
            role: admin.role,
            statistics: {
                users,
                properties,
                units,
                tenancies
            },
            pendingActions: {
                pendingVerifications,
                pendingProperties,
                pendingUsers,
                maintenanceRequests
            }
        });

    } catch (error) {
        console.error("LIVIO Admin Dashboard error:", error);
    }
}

initialiseAdminDashboard();
