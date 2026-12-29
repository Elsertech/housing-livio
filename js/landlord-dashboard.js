
import { supabase } from "./supabase.js";

function setDashboardValue(id, value) {
    const element = document.getElementById(id);
    if (element) element.textContent = value;
}

async function loadLandlordMetrics(userId) {
    const { data: properties, error: propertyError } = await supabase
        .from("properties")
        .select("id, status, verification_status")
        .eq("landlord_id", userId);
    if (propertyError) throw propertyError;

    const propertyRows = properties || [];
    const propertyIds = propertyRows.map(property => property.id);
    setDashboardValue("total-properties", propertyRows.length);
    setDashboardValue("approved-properties", propertyRows.filter(property =>
        property.status === "published" && property.verification_status === "verified"
    ).length);
    setDashboardValue("pending-listings", propertyRows.filter(property =>
        property.status !== "published"
    ).length);

    if (!propertyIds.length) {
        ["total-units", "available-units", "occupied-units", "active-tenants", "open-maintenance"]
            .forEach(id => setDashboardValue(id, "0"));
        return;
    }

    const [unitResult, tenancyResult, maintenanceResult] = await Promise.all([
        supabase.from("property_units").select("id, availability_status").in("property_id", propertyIds),
        supabase.from("tenancies").select("id").in("property_id", propertyIds).eq("tenancy_status", "active"),
        supabase.from("maintenance_requests").select("id, request_status").in("property_id", propertyIds)
    ]);

    if (unitResult.error) throw unitResult.error;
    if (tenancyResult.error) throw tenancyResult.error;
    if (maintenanceResult.error) throw maintenanceResult.error;

    const units = unitResult.data || [];
    const maintenance = maintenanceResult.data || [];
    setDashboardValue("total-units", units.length);
    setDashboardValue("available-units", units.filter(unit => unit.availability_status === "available").length);
    setDashboardValue("occupied-units", units.filter(unit => unit.availability_status === "occupied").length);
    setDashboardValue("active-tenants", (tenancyResult.data || []).length);
    setDashboardValue("open-maintenance", maintenance.filter(request =>
        ["pending", "assigned", "in_progress"].includes(request.request_status)
    ).length);
}

// Load and verify the logged-in landlord
async function loadLandlordDashboard() {
    const userName = document.getElementById("user-name");
    const welcomeName = document.getElementById("welcome-name");

    try {
        // Get the current authenticated user
        const {
            data: { user },
            error: authError
        } = await supabase.auth.getUser();

        if (authError) throw authError;

        // Redirect users who are not logged in
        if (!user) {
            window.location.href = "../login.html";
            return;
        }

        // Retrieve the existing profile
        const { data: profile, error: profileError } =
            await supabase
                .from("profiles")
                .select("full_name, role, account_status")
                .eq("id", user.id)
                .single();

        if (profileError) throw profileError;

        // Only active landlords can access this dashboard
        if (
            profile.role !== "landlord" ||
            profile.account_status !== "active"
        ) {
            window.location.href = "../login.html";
            return;
        }

        // Display landlord's name
        const fullName = profile.full_name || "LIVIO Landlord";

        userName.textContent = fullName;
        welcomeName.textContent = fullName;

        try {
            await loadLandlordMetrics(user.id);
        } catch (error) {
            console.error("Landlord metrics loading failed:", error);
            [
                "total-properties",
                "approved-properties",
                "active-tenants",
                "open-maintenance",
                "total-units",
                "available-units",
                "occupied-units",
                "pending-listings"
            ].forEach(id => setDashboardValue(id, "—"));
        }

    } catch (error) {
        console.error("Landlord dashboard error:", error);

        userName.textContent = "Profile unavailable";
        welcomeName.textContent = "Welcome to LIVIO";
    }
}


// Logout
document.getElementById("logout-btn")
    .addEventListener("click", async () => {

        const { error } = await supabase.auth.signOut();

        if (error) {
            console.error("Logout error:", error);
            alert("Unable to log out. Please try again.");
            return;
        }

        window.location.href = "../login.html";
    });


// Start dashboard
loadLandlordDashboard();
