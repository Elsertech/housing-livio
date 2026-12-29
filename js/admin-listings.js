
import { supabase } from "./supabase.js";

const tableBody = document.getElementById("listing-table-body");
const searchInput = document.getElementById("listing-search");
const statusFilter = document.getElementById("listing-status");
const typeFilter = document.getElementById("listing-type");

let properties = [];

function setText(id, value) {
    const element = document.getElementById(id);
    if (element) element.textContent = value;
}

function isPending(property) {
    return property.status === "draft";
}

function isApproved(property) {
    return (
        property.status === "published" &&
        property.verification_status === "verified"
    );
}

function isRejected(property) {
    return (
        property.status === "rejected" ||
        property.verification_status === "rejected"
    );
}

function updateStatistics() {
    setText("total-listings", properties.length);

    setText(
        "pending-listings",
        properties.filter(isPending).length
    );

    setText(
        "approved-listings",
        properties.filter(isApproved).length
    );

    setText(
        "rejected-listings",
        properties.filter(isRejected).length
    );
}

function createCell(value) {
    const cell = document.createElement("td");
    cell.textContent = value || "Not specified";
    return cell;
}

function renderProperties() {
    if (!tableBody) return;

    const search = (searchInput?.value || "").trim().toLowerCase();
    const selectedStatus = statusFilter?.value || "";
    const selectedType = typeFilter?.value || "";

    const filtered = properties.filter(property => {
        const searchableText = [
            property.property_name,
            property.town,
            property.county,
            property.address
        ].filter(Boolean).join(" ").toLowerCase();

        const matchesSearch = searchableText.includes(search);

        let matchesStatus = true;

        if (selectedStatus === "pending") {
            matchesStatus = isPending(property);
        } else if (selectedStatus === "approved") {
            matchesStatus = isApproved(property);
        } else if (selectedStatus === "rejected") {
            matchesStatus = isRejected(property);
        }

        const actualType = (property.property_type || "").toLowerCase();
        const matchesType =
            !selectedType ||
            actualType.includes(selectedType);

        return matchesSearch && matchesStatus && matchesType;
    });

    tableBody.innerHTML = "";

    if (filtered.length === 0) {
        const row = document.createElement("tr");
        const cell = document.createElement("td");

        cell.colSpan = 6;
        cell.className = "listing-empty";
        cell.textContent = "No matching property records found.";

        row.appendChild(cell);
        tableBody.appendChild(row);
        return;
    }

    filtered.forEach(property => {
        const row = document.createElement("tr");

        const propertyCell = createCell(
            property.property_name || "Unnamed Property"
        );

        const locationCell = createCell(
            [property.town, property.county]
                .filter(Boolean)
                .join(", ")
        );

        const typeCell = createCell(property.property_type);
        const categoryAndUnits = [
            property.property_category,
            property.total_units === null || property.total_units === undefined
                ? null
                : `${property.total_units} declared units`
        ].filter(Boolean).join(" · ");

        if (categoryAndUnits) {
            typeCell.textContent = [property.property_type, categoryAndUnits]
                .filter(Boolean)
                .join(" · ");
        }

        const dateCell = createCell(
            property.created_at
                ? new Date(property.created_at).toLocaleDateString()
                : "Not available"
        );

        const statusCell = document.createElement("td");
        const statusBadge = document.createElement("span");

        statusBadge.className = "status-pill";

        statusBadge.textContent =
            `${property.status || "draft"} / ${
                property.verification_status || "pending"
            }`;

        statusCell.appendChild(statusBadge);

        const actionCell = document.createElement("td");
        const viewLink = document.createElement("a");

        viewLink.href =
            `../properties/property-details.html?id=${encodeURIComponent(property.id)}`;

        viewLink.textContent = "View Details";
        viewLink.className = "admin-button";

        actionCell.appendChild(viewLink);

        row.append(
            propertyCell,
            locationCell,
            typeCell,
            dateCell,
            statusCell,
            actionCell
        );

        tableBody.appendChild(row);
    });
}

async function loadAdminListings() {
    try {
        if (tableBody) {
            tableBody.innerHTML =
                `<tr><td colspan="6" class="listing-empty">
                    Loading property records...
                </td></tr>`;
        }

        const { data, error } = await supabase
            .from("properties")
            .select(`
                id,
                property_name,
                property_type,
                property_category,
                total_units,
                town,
                county,
                address,
                status,
                verification_status,
                created_at,
                property_units(id)
            `)
            .order("created_at", { ascending: false });

        if (error) throw error;

        properties = data || [];

        updateStatistics();
        renderProperties();

    } catch (error) {
        console.error("LIVIO Property Management error:", error);

        if (tableBody) {
            tableBody.innerHTML = "";

            const row = document.createElement("tr");
            const cell = document.createElement("td");

            cell.colSpan = 6;
            cell.className = "listing-empty";
            cell.textContent =
                "Unable to load properties: " + error.message;

            row.appendChild(cell);
            tableBody.appendChild(row);
        }
    }
}

searchInput?.addEventListener("input", renderProperties);
statusFilter?.addEventListener("change", renderProperties);
typeFilter?.addEventListener("change", renderProperties);

export { loadAdminListings };
