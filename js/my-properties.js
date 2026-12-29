
import { supabase } from "./supabase.js";

const COVER_BUCKET = "property-unit-photos";
const PHOTO_EXPIRY = 3600;

const message = document.getElementById("properties-message");
const propertyGrid = document.getElementById("property-grid");

// Load main property cover photographs
async function loadPropertyCovers(propertyIds) {
    if (!propertyIds.length) return {};

    const { data, error } = await supabase
        .from("property_images")
        .select("property_id, storage_path, is_cover")
        .in("property_id", propertyIds)
        .eq("is_cover", true);

    if (error) {
        console.error("Property cover loading error:", error);
        return {};
    }

    const covers = {};

    await Promise.all(
        (data || []).map(async photo => {
            const { data: signedData, error: signedError } =
                await supabase.storage
                    .from(COVER_BUCKET)
                    .createSignedUrl(photo.storage_path, PHOTO_EXPIRY);

            if (signedError) {
                console.error("Cover URL error:", signedError);
                return;
            }

            covers[photo.property_id] = signedData.signedUrl;
        })
    );

    return covers;
}

async function loadMyProperties() {
    try {
        message.textContent = "Loading your properties...";

        const {
            data: { user },
            error: authError
        } = await supabase.auth.getUser();

        if (authError || !user) {
            throw new Error("Please log in to view your properties.");
        }

        // Retrieve only this landlord's properties
        const { data: properties, error } = await supabase
            .from("properties")
            .select(`
                id,
                property_name,
                property_type,
                address,
                county,
                town,
                status,
                verification_status,
                rent_payment_channel,
                rent_payment_account_name,
                rent_payment_account_number,
                rent_payment_instructions,
                created_at,
                property_units (
                    id,
                    unit_number,
                    unit_address,
                    rent_amount,
                    availability_status
                )
            `)
            .eq("landlord_id", user.id)
            .order("created_at", { ascending: false });

        if (error) throw error;

        propertyGrid.innerHTML = "";

        if (!properties || properties.length === 0) {
            message.textContent = "You have not added any properties yet.";
            return;
        }

        const propertyIds = properties.map(property => property.id);
        const covers = await loadPropertyCovers(propertyIds);

        message.textContent =
            `You have added ${properties.length} ${properties.length === 1 ? "property" : "properties"}.`;

        properties.forEach(property => {
            const card = document.createElement("article");
            card.className = "property-card";

            // Main property cover photograph
            const imageContainer = document.createElement("div");

            imageContainer.style.width = "100%";
            imageContainer.style.height = "190px";
            imageContainer.style.overflow = "hidden";
            imageContainer.style.borderRadius = "10px";
            imageContainer.style.marginBottom = "16px";
            imageContainer.style.background = "#f3f3f3";

            if (covers[property.id]) {
                const image = document.createElement("img");

                image.src = covers[property.id];
                image.alt = `${property.property_name || "Property"} cover photograph`;
                image.loading = "lazy";

                image.style.width = "100%";
                image.style.height = "100%";
                image.style.objectFit = "cover";

                imageContainer.appendChild(image);
            } else {
                imageContainer.textContent = "Property cover photograph unavailable";
                imageContainer.style.display = "grid";
                imageContainer.style.placeItems = "center";
                imageContainer.style.fontSize = "13px";
                imageContainer.style.color = "#777";
            }

            const title = document.createElement("h3");
            title.textContent = property.property_name || "Unnamed Property";

            const location = document.createElement("p");
            location.className = "property-location";
            location.textContent =
                [property.address, property.town, property.county]
                    .filter(Boolean).join(", ");

            const status = document.createElement("span");
            status.className = "property-status";
            status.textContent =
                (property.status || "draft").replaceAll("_", " ").toUpperCase();

            const details = document.createElement("div");
            details.className = "property-details";

            const unitCount = property.property_units?.length || 0;

            details.textContent =
                `Type: ${property.property_type || "Not specified"} | ` +
                `Rental units: ${unitCount} | ` +
                `Verification: ${(property.verification_status || "pending").replaceAll("_", " ")}`;

            const unitAddresses = document.createElement("p");
            unitAddresses.className = "property-details";
            unitAddresses.textContent = (property.property_units || [])
                .map(unit => `${unit.unit_number || "Unit"}: ${unit.unit_address || "Address not provided"}`)
                .join("\n");

            const accountSummary = document.createElement("p");
            accountSummary.className = "property-details";
            accountSummary.textContent = property.rent_payment_account_number
                ? `Public rent account: ${property.rent_payment_channel?.replaceAll("_", " ")} · ${property.rent_payment_account_name} · ${property.rent_payment_account_number}`
                : "Public rent account: not set";

            const accountEditor = document.createElement("details");
            accountEditor.style.marginTop = "15px";
            const accountSummaryToggle = document.createElement("summary");
            accountSummaryToggle.textContent = property.rent_payment_account_number
                ? "Update public rent account"
                : "Set public rent account";
            accountSummaryToggle.style.cursor = "pointer";
            accountSummaryToggle.style.fontWeight = "700";
            accountSummaryToggle.style.color = "#176b53";
            const accountForm = document.createElement("form");
            accountForm.style.display = "grid";
            accountForm.style.gap = "9px";
            accountForm.style.marginTop = "10px";
            const channel = document.createElement("select");
            channel.required = true;
            for (const [value, label] of [["", "Select payment channel"], ["mpesa_paybill", "M-Pesa Paybill"], ["mpesa_till", "M-Pesa Till"], ["bank_transfer", "Bank transfer"]]) {
                channel.add(new Option(label, value, value === property.rent_payment_channel, value === property.rent_payment_channel));
            }
            const accountName = document.createElement("input");
            accountName.required = true; accountName.maxLength = 120; accountName.placeholder = "Public account name"; accountName.value = property.rent_payment_account_name || "";
            const accountNumber = document.createElement("input");
            accountNumber.required = true; accountNumber.maxLength = 80; accountNumber.placeholder = "Public account number"; accountNumber.value = property.rent_payment_account_number || "";
            const instructions = document.createElement("textarea");
            instructions.maxLength = 600; instructions.rows = 3; instructions.placeholder = "Optional payment instructions"; instructions.value = property.rent_payment_instructions || "";
            const saveAccount = document.createElement("button");
            saveAccount.type = "submit"; saveAccount.textContent = "Save public account";
            saveAccount.style.cssText = "padding:10px 14px;border:0;border-radius:7px;background:#176b53;color:#fff;font-weight:700;cursor:pointer";
            const formMessage = document.createElement("p");
            formMessage.setAttribute("role", "status"); formMessage.setAttribute("aria-live", "polite");
            accountForm.append(channel, accountName, accountNumber, instructions, saveAccount, formMessage);
            accountForm.addEventListener("submit", async event => {
                event.preventDefault();
                saveAccount.disabled = true;
                formMessage.textContent = "Saving account details…";
                const { error: saveError } = await supabase.rpc("update_own_property_public_rent_account", {
                    p_property_id: property.id,
                    p_channel: channel.value,
                    p_account_name: accountName.value.trim(),
                    p_account_number: accountNumber.value.trim(),
                    p_instructions: instructions.value.trim() || null
                });
                saveAccount.disabled = false;
                if (saveError) {
                    console.error("Public rent account update failed:", saveError);
                    formMessage.textContent = "Could not save the account. Please check the details and try again.";
                    return;
                }
                property.rent_payment_channel = channel.value;
                property.rent_payment_account_name = accountName.value.trim();
                property.rent_payment_account_number = accountNumber.value.trim();
                property.rent_payment_instructions = instructions.value.trim();
                accountSummary.textContent = `Public rent account: ${property.rent_payment_channel.replaceAll("_", " ")} · ${property.rent_payment_account_name} · ${property.rent_payment_account_number}`;
                accountSummaryToggle.textContent = "Update public rent account";
                formMessage.textContent = "Public account saved. It will show on the verified property page.";
            });
            accountEditor.append(accountSummaryToggle, accountForm);

            card.append(
                imageContainer,
                title,
                location,
                status,
                details,
                unitAddresses,
                accountSummary,
                accountEditor
            );

            // Allow editing only for drafts and correction-requested listings
            if (
                ["draft", "more_information_required"].includes(property.status)
            ) {
                const editButton = document.createElement("button");

                editButton.type = "button";
                editButton.textContent = "Edit Property";
                editButton.className = "edit-property-btn";

                editButton.style.marginTop = "16px";
                editButton.style.padding = "10px 18px";
                editButton.style.background = "#F28C28";
                editButton.style.color = "#ffffff";
                editButton.style.border = "none";
                editButton.style.borderRadius = "6px";
                editButton.style.cursor = "pointer";

                editButton.addEventListener("click", () => {
                    const editUrl = new URL(
                        "../properties/add-property.html",
                        window.location.href
                    );

                    editUrl.searchParams.set("id", property.id);

                    window.location.href = editUrl.toString();
                });

                card.appendChild(editButton);
            }

            propertyGrid.appendChild(card);
        });

    } catch (error) {
        console.error("My properties error:", error);

        message.textContent = error.message ||
            "Unable to load your properties.";
    }
}

loadMyProperties();
