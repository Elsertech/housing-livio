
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
                county,
                town,
                status,
                verification_status,
                created_at,
                property_units (
                    id,
                    unit_number,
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
                `${property.town || ""}, ${property.county || ""}`;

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

            card.append(
                imageContainer,
                title,
                location,
                status,
                details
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
