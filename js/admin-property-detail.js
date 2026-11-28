
import { supabase } from "./supabase.js";

const PHOTO_BUCKET = "property-unit-photos";

let activeAdminRole = null;

const REVIEW_BUTTONS = [
    "verify-property",
    "request-corrections",
    "reject-verification",
    "approve-publication",
    "publish-property"
];

function setText(id, value) {
    const element = document.getElementById(id);

    if (element) {
        element.textContent =
            value === null || value === undefined || value === ""
                ? "Not provided"
                : value;
    }
}

function getPropertyId() {
    return new URLSearchParams(window.location.search).get("id");
}

function setReviewMessage(message) {
    const element = document.getElementById("review-message");

    if (element) {
        element.textContent = message;
    }
}

function setButtonsDisabled(disabled) {
    REVIEW_BUTTONS.forEach(id => {
        const button = document.getElementById(id);

        if (button) {
            button.disabled = disabled;
        }
    });
}

function showButton(id, visible) {
    const button = document.getElementById(id);

    if (button) {
        button.style.display = visible ? "inline-block" : "none";
    }
}

/* =========================================
   CONTROL BUTTON VISIBILITY BY ROLE
========================================= */

function configureDecisionButtons(role, property) {
    const verificationPending =
    ["pending", "under_review"].includes(property.verification_status) &&
    ["submitted", "under_review"].includes(property.status);

    const verificationRoles = [
        "super_admin",
        "verification_officer"
    ];

    const publicationRoles = [
        "super_admin",
        "property_admin"
    ];

    const publicationReviewStatuses = [
        "draft",
        "submitted",
        "under_review",
        "more_information_required"
    ];

    const canVerify =
        verificationRoles.includes(role) &&
        verificationPending;

    const canRequestCorrections =
        verificationRoles.includes(role) &&
        verificationPending &&
        ["submitted", "under_review"].includes(property.status);

    const canApprovePublication =
        publicationRoles.includes(role) &&
        property.verification_status === "verified" &&
        publicationReviewStatuses.includes(property.status);

    const canPublish =
        role === "super_admin" &&
        property.verification_status === "verified" &&
        property.status === "approved";

    showButton("verify-property", canVerify);
    showButton("request-corrections", canRequestCorrections);
    showButton("reject-verification", canVerify);
    showButton("approve-publication", canApprovePublication);
    showButton("publish-property", canPublish);
}

/* =========================================
   SECURE ADMINISTRATOR DECISIONS
========================================= */

async function executeReviewAction(action) {
    const propertyId = getPropertyId();

    if (!propertyId) {
        setReviewMessage("Property ID is missing from the URL.");
        return;
    }

    const reasonElement =
        document.getElementById("rejection-reason");

    const reason = reasonElement
        ? reasonElement.value.trim()
        : "";

    const actions = {
        verify: {
            title: "Verify this property?",
            functionName: "review_property_verification",
            decision: "verified",
            reasonRequired: false,
            success: "Property verification completed successfully."
        },

        corrections: {
            title: "Request corrections for this property?",
            functionName: "request_property_corrections",
            decision: null,
            reasonRequired: true,
            success: "Corrections requested successfully."
        },

        reject: {
            title: "Reject property verification?",
            functionName: "review_property_verification",
            decision: "rejected",
            reasonRequired: true,
            success: "Property verification rejected successfully."
        },

        approve: {
            title: "Approve this property for publication?",
            functionName: "review_property_publication",
            decision: "approved",
            reasonRequired: false,
            success: "Publication approval recorded successfully."
        },

        publish: {
            title: "Publish this property publicly?",
            functionName: "review_property_publication",
            decision: "published",
            reasonRequired: false,
            success: "Property published successfully."
        }
    };

    const selectedAction = actions[action];

    if (!selectedAction) {
        setReviewMessage("Invalid administrator action.");
        return;
    }

    if (
        selectedAction.reasonRequired &&
        !reason
    ) {
        setReviewMessage(
            "Please enter review notes before continuing."
        );

        if (reasonElement) {
            reasonElement.focus();
        }

        return;
    }

    if (!window.confirm(selectedAction.title)) {
        return;
    }

    setButtonsDisabled(true);
    setReviewMessage("Processing administrator decision...");

    try {
        let result;

        if (action === "corrections") {
            result = await supabase.rpc(
                "request_property_corrections",
                {
                    p_property_id: propertyId,
                    p_reason: reason
                }
            );

        } else if (
            action === "verify" ||
            action === "reject"
        ) {
            result = await supabase.rpc(
                "review_property_verification",
                {
                    p_property_id: propertyId,
                    p_decision: selectedAction.decision,
                    p_reason: reason || null
                }
            );

        } else {
            result = await supabase.rpc(
                "review_property_publication",
                {
                    p_property_id: propertyId,
                    p_decision: selectedAction.decision,
                    p_reason: reason || null
                }
            );
        }

        if (result.error) {
            throw result.error;
        }

        if (reasonElement) {
            reasonElement.value = "";
        }

        await loadAdminPropertyDetails(activeAdminRole);

        setReviewMessage(selectedAction.success);

        console.log("PROPERTY REVIEW ACTION SUCCESSFUL:", {
            action,
            result: result.data
        });

    } catch (error) {
        console.error("Property review action failed:", error);

        setReviewMessage(
            "Unable to complete the decision: " +
            error.message
        );

    } finally {
        setButtonsDisabled(false);
    }
}

/* =========================================
   CONNECT REVIEW BUTTONS
========================================= */

function connectReviewButtons() {
    const actions = {
        "verify-property": "verify",
        "request-corrections": "corrections",
        "reject-verification": "reject",
        "approve-publication": "approve",
        "publish-property": "publish"
    };

    Object.entries(actions).forEach(([buttonId, action]) => {
        const button = document.getElementById(buttonId);

        if (button) {
            button.addEventListener("click", () => {
                executeReviewAction(action);
            });
        }
    });
}

/* =========================================
   LOAD ADMIN PROPERTY DETAILS
========================================= */

export async function loadAdminPropertyDetails(role) {
    const message = document.getElementById("review-message");

    if (role) {
        activeAdminRole = role;
    }

    if (!activeAdminRole) {
        setReviewMessage(
            "Administrator role could not be verified."
        );
        return;
    }

    try {
        const propertyId = getPropertyId();

        if (!propertyId) {
            throw new Error("Property ID is missing from the URL.");
        }

        if (message) {
            message.textContent = "Loading property information...";
        }

        // 1. Load property record.
        const { data: property, error } = await supabase
            .from("properties")
            .select("*")
            .eq("id", propertyId)
            .maybeSingle();

        if (error) throw error;

        if (!property) {
            throw new Error("Property not found.");
        }

        // 2. Load landlord profile.
        const { data: landlord, error: landlordError } =
            await supabase
                .from("profiles")
                .select("full_name, phone, role, account_status")
                .eq("id", property.landlord_id)
                .single();

        if (landlordError) throw landlordError;

        // 3. Load rental units.
        const { data: units, error: unitsError } =
            await supabase
                .from("property_units")
                .select(`
                    id,
                    unit_number,
                    unit_type,
                    rent_amount,
                    bedrooms,
                    bathrooms,
                    description,
                    availability_status
                `)
                .eq("property_id", propertyId);

        if (unitsError) throw unitsError;

        // 4. Load rental-unit photographs.
        const unitIds = (units || []).map(unit => unit.id);

        let photos = [];

        if (unitIds.length > 0) {
            const { data: photoRecords, error: photoError } =
                await supabase
                    .from("property_unit_images")
                    .select("id, unit_id, storage_path")
                    .in("unit_id", unitIds);

            if (photoError) throw photoError;

            photos = photoRecords || [];
        }

        // 5. Display property information.
        setText("property-name", property.property_name);
        setText("property-type", property.property_type);
        setText("property-county", property.county);
        setText("property-town", property.town);
        setText("property-address", property.address);
        setText("property-location", property.location_details);
        setText("property-latitude", property.latitude);
        setText("property-longitude", property.longitude);

        setText(
            "property-verification",
            property.verification_status
        );

        setText(
            "property-date",
            property.created_at
                ? new Date(property.created_at).toLocaleString()
                : null
        );

        setText("property-description", property.description);
        setText("property-status", property.status);

        // 6. Display landlord information.
        setText("landlord-name", landlord.full_name);
        setText("landlord-phone", landlord.phone);
        setText("landlord-role", landlord.role);
        setText("landlord-status", landlord.account_status);

        // 7. Configure administrator decision buttons.
        configureDecisionButtons(activeAdminRole, property);

        // 8. Display rental units.
        const unitsContainer =
            document.getElementById("rental-units");

        if (unitsContainer) {
            unitsContainer.innerHTML = "";

            if (!units || units.length === 0) {
                unitsContainer.textContent = "No rental units found.";
            } else {
                units.forEach(unit => {
                    const card = document.createElement("article");
                    card.className = "unit-card";

                    const heading = document.createElement("h3");
                    heading.textContent =
                        unit.unit_number || "Unnamed unit";

                    const details = document.createElement("p");

                    details.textContent =
                        `Type: ${unit.unit_type || "Not specified"} | ` +
                        `Rent: KSh ${Number(
                            unit.rent_amount || 0
                        ).toLocaleString()} | ` +
                        `Bedrooms: ${unit.bedrooms ?? "Not specified"} | ` +
                        `Bathrooms: ${unit.bathrooms ?? "Not specified"} | ` +
                        `Availability: ${
                            unit.availability_status || "Not specified"
                        }`;

                    const description = document.createElement("p");

                    description.textContent =
                        unit.description ||
                        "No unit description provided.";

                    card.append(heading, details, description);
                    unitsContainer.appendChild(card);
                });
            }
        }

        // 9. Display rental-unit photographs.
        const photosContainer =
            document.getElementById("property-photos");

        if (photosContainer) {
            photosContainer.innerHTML = "";
            photosContainer.classList.add("photo-grid");

            if (photos.length === 0) {
                photosContainer.textContent =
                    "No photographs found.";
            } else {
                for (const photo of photos) {
                    const { data, error: signedUrlError } =
                        await supabase.storage
                            .from(PHOTO_BUCKET)
                            .createSignedUrl(photo.storage_path, 3600);

                    if (signedUrlError) {
                        console.error(
                            "Photo loading error:",
                            signedUrlError
                        );
                        continue;
                    }

                    const image = document.createElement("img");

                    image.src = data.signedUrl;
                    image.alt = "Rental unit photograph";
                    image.loading = "lazy";

                    photosContainer.appendChild(image);
                }

                if (!photosContainer.children.length) {
                    photosContainer.textContent =
                        "Photographs could not be displayed.";
                }
            }
        }

        if (message) {
            message.textContent =
                "Property information loaded successfully.";
        }

        console.log("PROPERTY DETAILS LOADED SUCCESSFULLY");

    } catch (error) {
        console.error("Property details loading error:", error);

        if (message) {
            message.textContent =
                "Unable to load property information: " +
                error.message;
        }
    }
}

// Connect the buttons once when this module loads.
connectReviewButtons();
