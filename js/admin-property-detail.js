
import { supabase } from "./supabase.js";

// ========================================
// CONFIGURATION
// ========================================

const PHOTO_BUCKET = "property-unit-photos";
const OWNERSHIP_BUCKET = "property-ownership-documents";

const SIGNED_URL_EXPIRY = 3600;

let activeAdminRole = null;
let currentOwnershipRecord = null;

const OWNERSHIP_REVIEW_ROLES = [
    "super_admin",
    "verification_officer"
];

const REVIEW_BUTTONS = [
    "verify-property",
    "request-corrections",
    "reject-verification",
    "approve-publication",
    "publish-property"
];

const OWNERSHIP_REVIEW_BUTTONS = [
    "ownership-mark-review",
    "ownership-verify",
    "ownership-request-information",
    "ownership-reject"
];


// ========================================
// GENERAL HELPERS
// ========================================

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

function setOwnershipMessage(message) {
    const element = document.getElementById(
        "ownership-review-message"
    );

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

function setOwnershipButtonsDisabled(disabled) {
    OWNERSHIP_REVIEW_BUTTONS.forEach(id => {
        const button = document.getElementById(id);

        if (button) {
            button.disabled = disabled;
        }
    });
}

function showButton(id, visible) {
    const button = document.getElementById(id);

    if (button) {
        button.style.display = visible
            ? "inline-block"
            : "none";
    }
}


// ========================================
// OWNERSHIP REVIEW BUTTON VISIBILITY
// ========================================

function configureOwnershipReviewButtons(role, record) {
    const canReview =
        OWNERSHIP_REVIEW_ROLES.includes(role) &&
        Boolean(record) &&
        [
            "pending",
            "under_review",
            "more_information_required"
        ].includes(record.verification_status);

    const controls = document.getElementById(
        "ownership-review-controls"
    );

    if (controls) {
        controls.style.display = canReview ? "block" : "none";
    }

    return canReview;
}


// ========================================
// SECURE OWNERSHIP DOCUMENT DISPLAY
// ========================================

async function renderOwnershipDocument(container, path, label) {
    if (!container) {
        return;
    }

    if (!path) {
        const item = document.createElement("p");

        item.textContent = `${label}: Not submitted`;

        container.appendChild(item);

        return;
    }

    try {
        const { data, error } = await supabase.storage
            .from(OWNERSHIP_BUCKET)
            .createSignedUrl(path, SIGNED_URL_EXPIRY);

        if (error) {
            throw error;
        }

        if (!data || !data.signedUrl) {
            throw new Error("Signed document URL was not returned.");
        }

        const link = document.createElement("a");

        link.className = "ownership-document-link";
        link.href = data.signedUrl;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        link.textContent = `Open ${label}`;

        container.appendChild(link);

    } catch (error) {
        console.error(
            `${label} loading failed:`,
            error
        );

        const item = document.createElement("p");

        item.textContent =
            `${label}: Document could not be accessed.`;

        container.appendChild(item);
    }
}


// ========================================
// DISPLAY OWNERSHIP RECORD
// ========================================

async function displayOwnershipRecord(record) {
    console.log(
        "[LIVIO OWNERSHIP] Display function started."
    );

    currentOwnershipRecord = record;

    // Owner information.
    setText(
        "ownership-status",
        record.verification_status
    );

    setText(
        "ownership-owner-name",
        record.owner_full_name
    );

    setText(
        "ownership-owner-phone",
        record.owner_phone
    );

    setText(
        "ownership-owner-email",
        record.owner_email
    );

    setText(
        "ownership-owner-identification",
        record.identification_type
    );

    setText(
        "ownership-relationship",
        record.relationship === "registered_owner"
            ? "Registered Owner"
            : record.relationship === "authorised_representative"
                ? "Authorised Representative"
                : record.relationship
    );

    setText(
        "ownership-submitted-date",
        record.created_at
            ? new Date(record.created_at).toLocaleString()
            : null
    );

    // Clear old document links before displaying new ones.
    const documentsContainer = document.getElementById(
        "ownership-documents"
    );

    const representativeDocuments = document.getElementById(
        "representative-documents"
    );

    if (documentsContainer) {
        documentsContainer.innerHTML = "";
    }

    if (representativeDocuments) {
        representativeDocuments.innerHTML = "";
    }

    // Representative information.
    const isRepresentative =
        record.relationship === "authorised_representative";

    const representativeSection = document.getElementById(
        "representative-information"
    );

    if (representativeSection) {
        representativeSection.style.display =
            isRepresentative ? "block" : "none";
    }

    if (isRepresentative) {
        setText(
            "ownership-representative-name",
            record.representative_full_name
        );

        setText(
            "ownership-representative-phone",
            record.representative_phone
        );

        setText(
            "ownership-representative-email",
            record.representative_email
        );

        setText(
            "ownership-representative-identification",
            record.representative_identification_type
        );
    }

    // Registered owner documents.
    await renderOwnershipDocument(
        documentsContainer,
        record.ownership_document_path,
        "Ownership Proof"
    );

    await renderOwnershipDocument(
        documentsContainer,
        record.owner_identity_document_path,
        "Owner Identity Document"
    );

    // Authorised representative documents.
    if (isRepresentative) {
        await renderOwnershipDocument(
            documentsContainer,
            record.authorization_document_path,
            "Authorization Document"
        );

        await renderOwnershipDocument(
            representativeDocuments,
            record.representative_identity_document_path,
            "Representative Identity Document"
        );
    }

    // Configure ownership decision controls.
    configureOwnershipReviewButtons(
        activeAdminRole,
        record
    );

    setOwnershipMessage(
        "Ownership information loaded successfully."
    );

    console.log(
        "[LIVIO OWNERSHIP] Display function completed."
    );
}


// ========================================
// LOAD OWNERSHIP RECORD
// ========================================

async function loadOwnershipRecord(propertyId) {
    console.log(
        "[LIVIO OWNERSHIP] Loader started."
    );

    console.log(
        "[LIVIO OWNERSHIP] Active admin role:",
        activeAdminRole
    );

    console.log(
        "[LIVIO OWNERSHIP] Property ID:",
        propertyId
    );

    currentOwnershipRecord = null;

    const controls = document.getElementById(
        "ownership-review-controls"
    );

    if (controls) {
        controls.style.display = "none";
    }

    // Only authorised verification administrators
    // can access ownership information and documents.
    if (!OWNERSHIP_REVIEW_ROLES.includes(activeAdminRole)) {
        console.warn(
            "[LIVIO OWNERSHIP] Access restricted. Role:",
            activeAdminRole
        );

        setOwnershipMessage(
            "Ownership information is restricted to authorised verification administrators."
        );

        return null;
    }

    setOwnershipMessage(
        "Loading ownership information..."
    );

    try {
        console.log(
            "[LIVIO OWNERSHIP] Starting Supabase ownership query..."
        );

        const { data: record, error } = await supabase
            .from("property_ownership_records")
            .select("*")
            .eq("property_id", propertyId)
            .maybeSingle();

        console.log(
            "[LIVIO OWNERSHIP] Database query completed."
        );

        if (error) {
            console.error(
                "[LIVIO OWNERSHIP] Database query error:",
                error
            );

            throw error;
        }

        console.log(
            "[LIVIO OWNERSHIP] Record received:",
            Boolean(record)
        );

        if (record) {
            console.log(
                "[LIVIO OWNERSHIP] Record details:",
                {
                    id: record.id,
                    property_id: record.property_id,
                    verification_status: record.verification_status,
                    relationship: record.relationship,
                    has_owner_name: Boolean(record.owner_full_name),
                    has_ownership_document: Boolean(
                        record.ownership_document_path
                    ),
                    has_owner_identity_document: Boolean(
                        record.owner_identity_document_path
                    )
                }
            );
        }

        if (!record) {
            console.warn(
                "[LIVIO OWNERSHIP] No matching ownership record found."
            );

            const documents = document.getElementById(
                "ownership-documents"
            );

            if (documents) {
                documents.textContent =
                    "No ownership record has been submitted for this property.";
            }

            setText(
                "ownership-status",
                "No ownership record"
            );

            setOwnershipMessage(
                "Ownership verification cannot proceed because no ownership record exists."
            );

            return null;
        }

        console.log(
            "[LIVIO OWNERSHIP] Starting ownership record display..."
        );

        await displayOwnershipRecord(record);

        console.log(
            "[LIVIO OWNERSHIP] Ownership record displayed successfully."
        );

        return record;

    } catch (error) {
        console.error(
            "[LIVIO OWNERSHIP] Loading failed:",
            error
        );

        setOwnershipMessage(
            "Unable to load ownership information: " +
            (error.message || "Unknown error")
        );

        if (controls) {
            controls.style.display = "none";
        }

        return null;
    }
}


// ========================================
// PROPERTY DECISION BUTTON VISIBILITY
// ========================================

function configureDecisionButtons(role, property, ownershipRecord) {
    const ownershipVerified =
        ownershipRecord?.verification_status === "verified";

    const verificationPending =
        ["pending", "under_review"].includes(
            property.verification_status
        ) &&
        ["submitted", "under_review"].includes(
            property.status
        );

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

    // Property verification requires verified ownership.
    const canVerify =
        verificationRoles.includes(role) &&
        verificationPending &&
        ownershipVerified;

    // Property corrections remain available independently.
    const canRequestCorrections =
        verificationRoles.includes(role) &&
        verificationPending &&
        ["submitted", "under_review"].includes(
            property.status
        );

    // Publication follows successful property verification.
    const canApprovePublication =
        publicationRoles.includes(role) &&
        property.verification_status === "verified" &&
        publicationReviewStatuses.includes(property.status);

    const canPublish =
        role === "super_admin" &&
        property.verification_status === "verified" &&
        property.status === "approved";

    showButton(
        "verify-property",
        canVerify
    );

    showButton(
        "request-corrections",
        canRequestCorrections
    );

    showButton(
        "reject-verification",
        canVerify
    );

    showButton(
        "approve-publication",
        canApprovePublication
    );

    showButton(
        "publish-property",
        canPublish
    );

    if (
        verificationPending &&
        !ownershipVerified
    ) {
        setReviewMessage(
            "Property verification is locked until ownership has been verified."
        );
    }
}


// ========================================
// SECURE PROPERTY ADMINISTRATOR DECISIONS
// ========================================

async function executeReviewAction(action) {
    const propertyId = getPropertyId();

    if (!propertyId) {
        setReviewMessage(
            "Property ID is missing from the URL."
        );

        return;
    }

    const reasonElement = document.getElementById(
        "rejection-reason"
    );

    const reason = reasonElement
        ? reasonElement.value.trim()
        : "";

    const actions = {
        verify: {
            title: "Verify this property?",
            decision: "verified",
            reasonRequired: false,
            success: "Property verification completed successfully."
        },

        corrections: {
            title: "Request corrections for this property?",
            reasonRequired: true,
            success: "Corrections requested successfully."
        },

        reject: {
            title: "Reject property verification?",
            decision: "rejected",
            reasonRequired: true,
            success: "Property verification rejected successfully."
        },

        approve: {
            title: "Approve this property for publication?",
            decision: "approved",
            reasonRequired: false,
            success: "Publication approval recorded successfully."
        },

        publish: {
            title: "Publish this property publicly?",
            decision: "published",
            reasonRequired: false,
            success: "Property published successfully."
        }
    };

    const selectedAction = actions[action];

    if (!selectedAction) {
        setReviewMessage(
            "Invalid administrator action."
        );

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

    setReviewMessage(
        "Processing administrator decision..."
    );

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

        await loadAdminPropertyDetails(
            activeAdminRole
        );

        setReviewMessage(
            selectedAction.success
        );

        console.log(
            "PROPERTY REVIEW ACTION SUCCESSFUL:",
            {
                action,
                result: result.data
            }
        );

    } catch (error) {
        console.error(
            "Property review action failed:",
            error
        );

        setReviewMessage(
            "Unable to complete the decision: " +
            error.message
        );

    } finally {
        setButtonsDisabled(false);
    }
}


// ========================================
// CONNECT PROPERTY REVIEW BUTTONS
// ========================================

function connectReviewButtons() {
    const actions = {
        "verify-property": "verify",
        "request-corrections": "corrections",
        "reject-verification": "reject",
        "approve-publication": "approve",
        "publish-property": "publish"
    };

    Object.entries(actions).forEach(
        ([buttonId, action]) => {
            const button = document.getElementById(buttonId);

            if (button) {
                button.addEventListener("click", () => {
                    executeReviewAction(action);
                });
            }
        }
    );
}


// ========================================
// OWNERSHIP REVIEW DECISION PROCESSING
// ========================================

async function executeOwnershipReview(decision) {
    if (!currentOwnershipRecord) {
        setOwnershipMessage(
            "No ownership record is available."
        );

        return;
    }

    if (
        !OWNERSHIP_REVIEW_ROLES.includes(activeAdminRole)
    ) {
        setOwnershipMessage(
            "You are not authorised to review ownership records."
        );

        return;
    }

    const reasonElement = document.getElementById(
        "ownership-review-reason"
    );

    const reason = reasonElement
        ? reasonElement.value.trim()
        : "";

    const actions = {
        under_review: {
            title: "Mark ownership as under review?",
            success: "Ownership marked as under review."
        },

        verified: {
            title: "Verify the submitted ownership documents?",
            success: "Ownership verified successfully."
        },

        more_information_required: {
            title: "Request more ownership information?",
            success: "Additional ownership information requested."
        },

        rejected: {
            title: "Reject the submitted ownership record?",
            success: "Ownership record rejected."
        }
    };

    const selectedAction = actions[decision];

    if (!selectedAction) {
        setOwnershipMessage(
            "Invalid ownership review decision."
        );

        return;
    }

    if (
        [
            "rejected",
            "more_information_required"
        ].includes(decision) &&
        !reason
    ) {
        setOwnershipMessage(
            "Please enter review notes for this decision."
        );

        if (reasonElement) {
            reasonElement.focus();
        }

        return;
    }

    if (!window.confirm(selectedAction.title)) {
        return;
    }

    setOwnershipButtonsDisabled(true);

    setOwnershipMessage(
        "Processing ownership review..."
    );

    try {
        const { data, error } = await supabase.rpc(
            "review_property_ownership",
            {
                p_ownership_record_id: currentOwnershipRecord.id,
                p_decision: decision,
                p_reason: reason || null
            }
        );

        if (error) {
            throw error;
        }

        if (reasonElement) {
            reasonElement.value = "";
        }

        await loadAdminPropertyDetails(
            activeAdminRole
        );

        setOwnershipMessage(
            selectedAction.success
        );

        console.log(
            "OWNERSHIP REVIEW SUCCESSFUL:",
            data
        );

    } catch (error) {
        console.error(
            "Ownership review failed:",
            error
        );

        setOwnershipMessage(
            "Unable to complete ownership review: " +
            error.message
        );

    } finally {
        setOwnershipButtonsDisabled(false);
    }
}


// ========================================
// CONNECT OWNERSHIP REVIEW BUTTONS
// ========================================

function connectOwnershipReviewButtons() {
    const actions = {
        "ownership-mark-review": "under_review",
        "ownership-verify": "verified",
        "ownership-request-information": "more_information_required",
        "ownership-reject": "rejected"
    };

    Object.entries(actions).forEach(
        ([buttonId, decision]) => {
            const button = document.getElementById(buttonId);

            if (button) {
                button.addEventListener("click", () => {
                    executeOwnershipReview(decision);
                });
            }
        }
    );
}


// ========================================
// LOAD ADMIN PROPERTY DETAILS
// ========================================

export async function loadAdminPropertyDetails(role) {
    const message = document.getElementById(
        "review-message"
    );

    if (role) {
        activeAdminRole = role;
    }

    console.log(
        "[LIVIO ADMIN] Role received:",
        activeAdminRole
    );

    console.log(
        "[LIVIO ADMIN] Property detail loading started."
    );

    if (!activeAdminRole) {
        setReviewMessage(
            "Administrator role could not be verified."
        );

        return;
    }

    try {
        const propertyId = getPropertyId();

        if (!propertyId) {
            throw new Error(
                "Property ID is missing from the URL."
            );
        }

        if (message) {
            message.textContent =
                "Loading property information...";
        }

        // 1. Load property record.
        const { data: property, error } = await supabase
            .from("properties")
            .select("*")
            .eq("id", propertyId)
            .maybeSingle();

        if (error) {
            throw error;
        }

        if (!property) {
            throw new Error("Property not found.");
        }

        // 2. Load landlord profile.
        const {
            data: landlord,
            error: landlordError
        } = await supabase
            .from("profiles")
            .select("full_name, phone, role, account_status")
            .eq("id", property.landlord_id)
            .single();

        if (landlordError) {
            throw landlordError;
        }

        // 3. Load rental units.
        const {
            data: units,
            error: unitsError
        } = await supabase
            .from("property_units")
            .select(`
                id,
                unit_number,
                unit_address,
                unit_type,
                rent_amount,
                bedrooms,
                bathrooms,
                description,
                availability_status
            `)
            .eq("property_id", propertyId);

        if (unitsError) {
            throw unitsError;
        }

        // 4. Load rental-unit photographs.
        const unitIds = (units || []).map(
            unit => unit.id
        );

        let photos = [];

        if (unitIds.length > 0) {
            const {
                data: photoRecords,
                error: photoError
            } = await supabase
                .from("property_unit_images")
                .select("id, unit_id, storage_path")
                .in("unit_id", unitIds);

            if (photoError) {
                throw photoError;
            }

            photos = photoRecords || [];
        }

        // 5. Display property information.
        setText(
            "property-name",
            property.property_name
        );

        setText(
            "property-type",
            property.property_type
        );

        setText("property-category", property.property_category);
        setText("property-floors", property.total_floors);
        setText("property-total-units", property.total_units);
        setText("property-nearby-facilities", property.nearby_facilities);

        const mapLink = document.getElementById("property-map-link");

        if (mapLink) {
            let safeMapUrl = null;

            try {
                const parsedMapLink = property.map_link
                    ? new URL(property.map_link, window.location.origin)
                    : null;

                if (parsedMapLink && ["http:", "https:"].includes(parsedMapLink.protocol)) {
                    safeMapUrl = parsedMapLink.href;
                }
            } catch {
                safeMapUrl = null;
            }

            mapLink.textContent = safeMapUrl ? "Open map" : "Not provided";
            if (safeMapUrl) {
                mapLink.href = safeMapUrl;
            } else {
                mapLink.removeAttribute("href");
            }
            mapLink.hidden = false;
            mapLink.toggleAttribute("aria-disabled", !safeMapUrl);
        }

        setText(
            "property-county",
            property.county
        );

        setText(
            "property-town",
            property.town
        );

        setText(
            "property-address",
            property.address
        );

        setText(
            "property-location",
            property.location_details
        );

        setText(
            "property-latitude",
            property.latitude
        );

        setText(
            "property-longitude",
            property.longitude
        );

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

        setText(
            "property-description",
            property.description
        );

        setText(
            "property-status",
            property.status
        );

        // 6. Display landlord information.
        setText(
            "landlord-name",
            landlord.full_name
        );

        setText(
            "landlord-phone",
            landlord.phone
        );

        setText(
            "landlord-role",
            landlord.role
        );

        setText(
            "landlord-status",
            landlord.account_status
        );

        // 7. Load ownership record.
        console.log(
            "[LIVIO ADMIN] About to load ownership record."
        );

        const ownershipRecord = await loadOwnershipRecord(
            propertyId
        );

        console.log(
            "[LIVIO ADMIN] Ownership loading finished:",
            Boolean(ownershipRecord)
        );

        // 8. Configure administrator decision buttons.
        configureDecisionButtons(
            activeAdminRole,
            property,
            ownershipRecord
        );

        // 9. Display rental units.
        const unitsContainer = document.getElementById(
            "rental-units"
        );

        if (unitsContainer) {
            unitsContainer.innerHTML = "";

            if (!units || units.length === 0) {
                unitsContainer.textContent =
                    "No rental units found.";

            } else {
                units.forEach(unit => {
                    const card = document.createElement(
                        "article"
                    );

                    card.className = "unit-card";

                    const heading = document.createElement("h3");

                    heading.textContent =
                        unit.unit_number || "Unnamed unit";

                    const details = document.createElement("p");

                    details.textContent =
                        `Type: ${unit.unit_type || "Not specified"} | ` +
                        `Address: ${unit.unit_address || "Not provided"} | ` +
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

                    card.append(
                        heading,
                        details,
                        description
                    );

                    unitsContainer.appendChild(card);
                });
            }
        }

        // 10. Display rental-unit photographs.
        const photosContainer = document.getElementById(
            "property-photos"
        );

        if (photosContainer) {
            photosContainer.innerHTML = "";

            photosContainer.classList.add("photo-grid");

            if (photos.length === 0) {
                photosContainer.textContent =
                    "No photographs found.";

            } else {
                for (const photo of photos) {
                    const {
                        data,
                        error: signedUrlError
                    } = await supabase.storage
                        .from(PHOTO_BUCKET)
                        .createSignedUrl(
                            photo.storage_path,
                            SIGNED_URL_EXPIRY
                        );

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

        console.log(
            "PROPERTY DETAILS LOADED SUCCESSFULLY"
        );

    } catch (error) {
        console.error(
            "Property details loading error:",
            error
        );

        if (message) {
            message.textContent =
                "Unable to load property information: " +
                error.message;
        }
    }
}


// ========================================
// INITIALISE BUTTON CONNECTIONS
// ========================================

connectReviewButtons();
connectOwnershipReviewButtons();
