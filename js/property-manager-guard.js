import { supabase } from "./supabase.js";

async function verifyPropertyManager() {
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError) throw authError;
    if (!user) {
        window.location.href = "../login.html";
        return;
    }

    const { data: profile, error } = await supabase
        .from("profiles")
        .select("role, account_status")
        .eq("id", user.id)
        .single();

    if (error) throw error;
    if (profile.role !== "property_manager" || profile.account_status !== "active") {
        window.location.href = "../login.html";
    }
}

verifyPropertyManager().catch(error => {
    console.error("Property manager access check failed:", error);
    window.location.href = "../login.html";
});
