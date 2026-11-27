/* ================= DATE ================= */

const dateElement = document.getElementById("currentDate");

const today = new Date();

dateElement.textContent = today.toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric"
});


/* ================= PAGE NAVIGATION ================= */

function showPage(pageId, clickedButton = null) {
    const activeInterface = document.body.dataset.interface;
    const interfacePages = {
        staff: ["pos", "orders", "products"],
        admin: ["dashboard", "reports", "inventory", "staff", "settings"],
        kitchen: ["kitchen"]
    };

    if (activeInterface && !interfacePages[activeInterface]?.includes(pageId)) {
        return;
    }

    document.querySelectorAll("[data-nav-role]").forEach(section => {
        section.hidden = section.dataset.navRole !== activeInterface;
    });

    document.querySelectorAll(".page").forEach(page => {
        page.classList.remove("active-page");
    });
    const selectedPage = document.getElementById(pageId);
    if (selectedPage) {
        selectedPage.classList.add("active-page");
    }

    document.querySelectorAll(".nav-item").forEach(item => {
        item.classList.remove("active");
    });
    const activeNavButton = clickedButton ||
        document.querySelector(`[data-interface-page="${pageId}"]`);
    if (activeNavButton) {
        activeNavButton.classList.add("active");
    }

    // Page titles
    const titles = {
        dashboard: [
            "Dashboard",
            "Welcome back! Here's today's overview."
        ],

        pos: [
            "POS / New Order",
            "Create a new customer order."
        ],

        orders: [
            "Order Management",
            "Manage and monitor restaurant orders."
        ],

        kitchen: [
            "Kitchen Board",
            "Move orders from Preparing to Now Serving."
        ],

        inventory: [
            "Inventory",
            "Monitor ingredients and stock levels."
        ],

        products: [
            "Products",
            "Manage your restaurant menu."
        ],

        reports: [
            "Sales & Reports",
            "View restaurant sales and performance."
        ],

        settings: [
            "POS Settings",
            "Configure your restaurant operations and preferences."
        ],

        staff: [
            "Team",
            "Manage restaurant staff."
        ]
    };

    if (titles[pageId]) {

        document.getElementById("pageTitle").textContent =
            titles[pageId][0];

        document.getElementById("pageSubtitle").textContent =
            titles[pageId][1];
    }

    if (pageId === "products") {
        restoreProductEditorDraft();
    }

    window.scrollTo({
        top: 0,
        behavior: "smooth"
    });
}


/* ================= POS ORDER ================= */

let cart = [];
let editingConfirmedOrder = null;
let orderBeingViewed = null;
const savedOrderNumber = Number.parseInt(readStoredData("foodHubNextOrderNumber"), 10);

let nextOrderNumber = Number.isInteger(savedOrderNumber) && savedOrderNumber >= 1029 ? savedOrderNumber : 1029;
let orderConfirmationInProgress = false;
let selectedPaymentMethod = "Cash";
let selectedDeliveryChannel = "Grab";
const pendingKitchenOrders = {};
const productAvailability = {};
const removedProductCategories = new Set([
    "canton bihon",
    "sizzling with rice",
    "pulutan"
]);
const productEditorDraftKey = "foodHubProductEditorDraft";
const defaultProductImages = {
    "Lomi": "https://images.unsplash.com/photo-1569718212165-3a8278d5f624?auto=format&fit=crop&w=700&q=85",
    "Silog": "https://images.unsplash.com/photo-1546069901-ba9599a7e63c?auto=format&fit=crop&w=700&q=85",
    "Guisado": "https://images.unsplash.com/photo-1515003197210-e0cd71810b5f?auto=format&fit=crop&w=700&q=85",
    "Chami": "https://images.unsplash.com/photo-1569718212165-3a8278d5f624?auto=format&fit=crop&w=700&q=85",
    "Add Ons": "https://images.unsplash.com/photo-1512058564366-18510be2db19?auto=format&fit=crop&w=700&q=85",
    "Drinks": "https://images.unsplash.com/photo-1556679343-c7306c1976bc?auto=format&fit=crop&w=700&q=85"
};
const productImages = {
    "Lomi Regular": "image/regular.png",
    "Lomi Special": "image/special.png",
    "Lomi Jumbo": "image/jumbo.png",
    "Lomi Overload": "image/overload.png",
    "Hotdog Silog": "image/hotdog.png",
    "Tocilog": "image/tocilog.png",
    "Longsilog": "image/longsilog.png",
    "Sausage Silog": "image/sausage.png",
    "Bangsilog": "image/bangsilog.png",
    "Tapsilog": "image/tapsilog.png",
    "Chicksilog": "image/chicken.png",
    "Liempo Silog": "image/liempo.png",
    "Porkchop Silog": "image/porksilog.png",
    "Guisado Regular": "PASTE_IMAGE_URL_HERE",
    "Guisado with Chicken": "PASTE_IMAGE_URL_HERE",
    "Guisado with Liempo": "PASTE_IMAGE_URL_HERE",
    "Guisado with Lechon Kawali": "PASTE_IMAGE_URL_HERE",
    "Chami Tamis Anghang": "image/tamisanghang.png",
    "Chami with Chicken": "PASTE_IMAGE_URL_HERE",
    "Chami with Liempo": "PASTE_IMAGE_URL_HERE",
    "Chami with Lechon Kawali": "PASTE_IMAGE_URL_HERE",
    "Fried Rice": "image/friedrice.png",
    "Plain Rice": "image/rice.png",
    "Egg": "image/egg.png",
    "Double Toppings": "PASTE_IMAGE_URL_HERE",
    "Coke Mismo": "image/coke.jpg",
    "Sprite": "image/sprite.webp",
    "Mountain Dew": "image/mountaindew.webp",
    "Royal": "PASTE_IMAGE_URL_HERE",
    "Bottled Water": "image/water.webp",
    "Coke Kasalo": "PASTE_IMAGE_URL_HERE"
};
let editingProductCard = null;
let editingProductImage = "";
let editingProductImagePromise = Promise.resolve("");
let productSaveInProgress = false;
let pendingProductSyncTask = null;
let editingInventoryRow = null;

function getDefaultProductImage(category) {
    return defaultProductImages[category] || defaultProductImages[category.replace(/\b\w/g, character => character.toUpperCase())] || "";
}

function attachProductImageFallback(card, category) {
    const image = card.querySelector(".food-picture img");

    if (!image) {
        return;
    }

    image.addEventListener("error", () => {
        const fallback = getDefaultProductImage(category);

        if (fallback && image.src !== fallback) {
            image.src = fallback;
        }
    });
}

function saveNextOrderNumber() {
    writeStoredData("foodHubNextOrderNumber", nextOrderNumber);
}

function readStoredData(key) {
    try {
        return JSON.parse(localStorage.getItem(key));
    } catch {
        return null;
    }
}

function writeStoredData(key, value) {
    try {
        localStorage.setItem(key, JSON.stringify(value));
        return true;
    } catch {
        console.error(`Unable to cache ${key} in this browser.`);
        return false;
    }
}

function updateRestaurantLogo(imageData) {
    document.querySelectorAll(".logo-image").forEach(image => {
        image.src = imageData;
        image.closest(".logo-icon, .logo-upload-preview, .auth-logo").classList.add("has-image");
    });
}

function restoreRestaurantLogo() {
    const status = document.getElementById("logoUploadStatus");

    try {
        const savedLogo = readStoredData("foodHubRestaurantLogo");

        if (savedLogo) {
            updateRestaurantLogo(savedLogo);
        } else {
            document.querySelectorAll(".logo-image").forEach(image => {
                image.removeAttribute("src");
                image.closest(".logo-icon, .logo-upload-preview, .auth-logo")?.classList.remove("has-image");
            });
        }
        status.textContent = "";
    } catch {
        status.textContent = "Unable to load the saved logo from this browser.";
    }
}

const restaurantLogoInput = document.getElementById("restaurantLogoInput");
restaurantLogoInput.addEventListener("change", function () {
    const file = this.files[0];
    const status = document.getElementById("logoUploadStatus");

    if (!file) {
        return;
    }

    if (!file.type.startsWith("image/")) {
        status.textContent = "Choose an image file to use as the logo.";
        this.value = "";
        return;
    }

    const reader = new FileReader();
    reader.onload = event => {
        if (typeof event.target.result !== "string") {
            status.textContent = "The selected logo could not be read.";
            return;
        }

        writeStoredData("foodHubRestaurantLogo", event.target.result);

        updateRestaurantLogo(event.target.result);
        status.textContent = "Logo saved.";
    };
    reader.onerror = () => {
        status.textContent = "The selected logo could not be read.";
    };
    reader.readAsDataURL(file);
});

restoreRestaurantLogo();

function getStaffData() {
    return readStoredData("foodHubStaff") || [];
}

function getActiveAccount() {
    return readStoredData("foodHubActiveAccount") || {
        name: "Edwin's Lomi House",
        role: "Choose interface",
        initials: "EL"
    };
}

function updateVisibleAccount() {
    const account = getActiveAccount();
    const profiles = document.querySelectorAll(".profile-button, .user-mini, .role-switcher");

    profiles.forEach(profile => {
        const name = profile.querySelector("strong");
        const role = profile.querySelector("small");
        const avatar = profile.querySelector(".avatar");

        if (name) name.textContent = account.name;
        if (role) role.textContent = account.role;
        if (avatar) avatar.textContent = account.initials || account.name.split(" ").map(part => part[0]).join("").slice(0, 2).toUpperCase();
    });
}

function renderStaff() {
    const staffTableBody = document.getElementById("staffTableBody");

    if (!staffTableBody) {
        return;
    }

    const staff = getStaffData();
    staffTableBody.innerHTML = staff.length ? staff.map((member, index) => `
        <tr>
            <td><strong>${member.name}</strong></td>
            <td>${member.role}</td>
            <td>${member.contact || "—"}</td>
            <td><span class="status ${member.active !== false ? "completed" : "cancelled"}">${member.active !== false ? "Active" : "Inactive"}</span></td>
            <td><button class="small-btn" type="button" onclick="removeStaffMember(${index})">Remove</button></td>
        </tr>
    `).join("") : `<tr><td colspan="5">No staff added yet.</td></tr>`;

    updateStaffMovementOptions();
}

function openStaffEditor() {
    document.getElementById("staffNameInput").value = "";
    document.getElementById("staffRoleInput").value = "";
    document.getElementById("staffContactInput").value = "";
    document.getElementById("staffActiveInput").checked = true;
    document.getElementById("staffEditorModal").classList.remove("hidden");
}

function closeStaffEditor() {
    document.getElementById("staffEditorModal")?.classList.add("hidden");
}

async function saveStaffMember() {
    const name = document.getElementById("staffNameInput").value.trim();
    const role = document.getElementById("staffRoleInput").value.trim();
    const contact = document.getElementById("staffContactInput").value.trim();
    const active = document.getElementById("staffActiveInput").checked;

    if (!name || !role) {
        alert("Enter the staff member's name and role.");
        return;
    }

    const staff = getStaffData();
    const member = { name, role, contact, email: contact, active };
    staff.push(member);
    writeStoredData("foodHubStaff", staff);
    await syncStaffMemberToBackend(member);
    renderStaff();
    closeStaffEditor();
}

async function removeStaffMember(index) {
    const staff = getStaffData();

    if (confirm("Remove this staff member?")) {
        const member = staff[index];

        try {
            if (member?.databaseId != null) {
                await window.posBackend.deleteStaff(member.databaseId);
            }
        } catch (error) {
            showPOSSyncMessage(`Could not remove staff member: ${error.message}`, "error");
            return;
        }

        staff.splice(index, 1);
        writeStoredData("foodHubStaff", staff);
        renderStaff();
    }
}

/* ================= RELATIONAL BACKEND SYNC ================= */

let backendProducts = [];
let backendInventory = [];
let backendOrders = [];
let backendKitchenOrders = [];
let movementAdminPin = "";
const movementStatusSessionKey = "foodHubMovementStatusToken";
let movementStatusToken = "";
try {
    movementStatusToken = sessionStorage.getItem(movementStatusSessionKey) || "";
} catch (error) {
    console.warn("Could not restore movement status token for this tab:", error);
}
let movementStatusPollInterval = null;
let movementStatusPollInProgress = false;
const orderSyncTasks = new Map();

function storeMovementStatusToken(token) {
    movementStatusToken = token;
    try {
        if (token) {
            sessionStorage.setItem(movementStatusSessionKey, token);
        } else {
            sessionStorage.removeItem(movementStatusSessionKey);
        }
    } catch (error) {
        console.warn("Could not retain movement status token for this tab:", error);
    }
}

function backendReady() {
    return Boolean(window.posBackend?.getProducts && window.posBackend?.getOrders);
}

async function syncStaffMemberToBackend(member) {
    if (!window.posBackend?.createStaff) return;

    try {
        const payload = {
            name: member.name,
            role: member.role,
            email: member.email || member.contact || null,
            active: member.active !== false
        };

        const result = member.databaseId != null
            ? await window.posBackend.updateStaff(member.databaseId, payload)
            : await window.posBackend.createStaff(payload);
        const saved = Array.isArray(result) ? result[0] : result;

        if (saved?.id != null) {
            member.databaseId = saved.id;
            writeStoredData("foodHubStaff", getStaffData());
        }
    } catch (error) {
        console.error("Staff backend sync failed:", error);
        showPOSSyncMessage(`Could not sync staff: ${error.message}`, "error");
    }
}

async function syncStaffToBackend(staff = getStaffData()) {
    if (!Array.isArray(staff)) {
        throw new Error("Saved staff data must be a list.");
    }

    const remoteStaff = await window.posBackend.getStaff();

    for (const remoteMember of Array.isArray(remoteStaff) ? remoteStaff : []) {
        const existing = staff.find(member =>
            String(member.databaseId || "") === String(remoteMember.id) ||
            (
                String(member.name || "").trim().toLowerCase() ===
                    String(remoteMember.name || "").trim().toLowerCase() &&
                String(member.email || member.contact || "").trim().toLowerCase() ===
                    String(remoteMember.email || "").trim().toLowerCase()
            )
        );

        if (existing) {
            existing.databaseId = remoteMember.id;
        } else {
            staff.push({
                databaseId: remoteMember.id,
                name: remoteMember.name,
                role: remoteMember.role,
                email: remoteMember.email || "",
                contact: remoteMember.email || "",
                active: remoteMember.active !== false
            });
        }

        if (existing) {
            existing.active = remoteMember.active !== false;
        }
    }

    for (const member of staff) {
        await syncStaffMemberToBackend(member);
    }

    writeStoredData("foodHubStaff", staff);
    renderStaff();
}

function updateStaffMovementOptions() {
    const activeStaff = getStaffData().filter(member =>
        member.active !== false && member.databaseId != null
    );

    [
        ["staffMovementStaff", "Select your name"],
        ["movementPinStaff", "Select staff member"],
        ["confirmingStaff", "Select staff member"],
        ["prepBatchStaff", "Select staff member"]
    ].forEach(([selectId, placeholder]) => {
        const select = document.getElementById(selectId);
        if (!select) return;

        const selectedValue = select.value;
        select.replaceChildren();

        const firstOption = document.createElement("option");
        firstOption.value = "";
        firstOption.textContent = placeholder;
        select.appendChild(firstOption);

        activeStaff.forEach(member => {
            const option = document.createElement("option");
            option.value = String(member.databaseId);
            option.textContent = member.name;
            select.appendChild(option);
        });

        if (activeStaff.some(member => String(member.databaseId) === selectedValue)) {
            select.value = selectedValue;
        }
    });

    updatePrepBatchOptions();
}

function setMovementMessage(elementId, message, type = "") {
    const element = document.getElementById(elementId);
    if (!element) return;

    element.textContent = message;
    element.classList.toggle("backend-error", type === "error");
}

async function submitStaffMovementRequest() {
    const staffId = document.getElementById("staffMovementStaff").value;
    const pinInput = document.getElementById("staffMovementPin");
    const pin = pinInput.value.trim();

    if (!staffId) {
        setMovementMessage(
            "staffMovementMessage",
            "No active staff member is available. Ask the admin to add staff and assign a movement PIN.",
            "error"
        );
        return;
    }

    const requestButton = document.getElementById("requestStaffMovement");
    requestButton.disabled = true;
    try {
        const response = await window.posBackend.requestStaffMovement({
            staff_id: Number(staffId),
            movement_type: document.getElementById("staffMovementType").value,
            pin
        });
        if (!response?.status_token) {
            throw new Error("The request was accepted without a secure status token.");
        }

        pinInput.value = "";
        clearInterval(movementStatusPollInterval);
        storeMovementStatusToken(response.status_token);
        setMovementMessage(
            "staffMovementMessage",
            "Request sent. Present your valid physical ID to an admin for verification and approval. Waiting for the decision..."
        );
        void pollStaffMovementStatus(movementStatusToken);
        movementStatusPollInterval = window.setInterval(
            () => pollStaffMovementStatus(movementStatusToken),
            4000
        );
    } catch (error) {
        requestButton.disabled = false;
        pinInput.value = "";
        setMovementMessage(
            "staffMovementMessage",
            `Movement request failed: ${error.message}`,
            "error"
        );
    }
}

async function pollStaffMovementStatus(statusToken) {
    if (
        !statusToken ||
        statusToken !== movementStatusToken ||
        movementStatusPollInProgress ||
        document.hidden
    ) {
        return;
    }

    movementStatusPollInProgress = true;
    try {
        const movement = await window.posBackend.getStaffMovementStatus(statusToken);
        if (statusToken !== movementStatusToken) return;

        if (movement.status === "approved") {
            clearInterval(movementStatusPollInterval);
            movementStatusPollInterval = null;
            storeMovementStatusToken("");
            document.getElementById("requestStaffMovement").disabled = false;
            setMovementMessage(
                "staffMovementMessage",
                `Your ${movement.movement_type} request was approved and your ID was verified. You may continue using the POS.`
            );
        } else if (movement.status === "rejected") {
            clearInterval(movementStatusPollInterval);
            movementStatusPollInterval = null;
            storeMovementStatusToken("");
            document.getElementById("requestStaffMovement").disabled = false;
            setMovementMessage(
                "staffMovementMessage",
                `Your ${movement.movement_type} request was rejected. Please contact the admin.`,
                "error"
            );
        } else if (movement.status !== "pending") {
            clearInterval(movementStatusPollInterval);
            movementStatusPollInterval = null;
            storeMovementStatusToken("");
            document.getElementById("requestStaffMovement").disabled = false;
            setMovementMessage(
                "staffMovementMessage",
                "This movement request is no longer awaiting a decision.",
                "error"
            );
        }
    } catch (error) {
        if (statusToken === movementStatusToken && error.message.includes("expired")) {
            clearInterval(movementStatusPollInterval);
            movementStatusPollInterval = null;
            storeMovementStatusToken("");
            document.getElementById("requestStaffMovement").disabled = false;
            setMovementMessage(
                "staffMovementMessage",
                "This request's status link expired. Please submit a new request.",
                "error"
            );
        } else if (statusToken === movementStatusToken) {
            console.error("Could not refresh movement request status:", error);
            setMovementMessage(
                "staffMovementMessage",
                "Request is still being monitored. Status will update when the database is reachable."
            );
        }
    } finally {
        movementStatusPollInProgress = false;
    }
}

window.resumeStaffMovementStatus = function () {
    if (!movementStatusToken) return;

    clearInterval(movementStatusPollInterval);
    document.getElementById("requestStaffMovement").disabled = true;
    setMovementMessage(
        "staffMovementMessage",
        "Checking the pending movement request status..."
    );
    void pollStaffMovementStatus(movementStatusToken);
    movementStatusPollInterval = window.setInterval(
        () => pollStaffMovementStatus(movementStatusToken),
        4000
    );
};

function appendEmptyTableMessage(body, columns, message) {
    const row = body.insertRow();
    const cell = row.insertCell();
    cell.colSpan = columns;
    cell.className = "empty-order";
    cell.textContent = message;
}

function formatMovementDate(value) {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "Unknown date" : date.toLocaleString();
}

function appendMovementRequestRow(body, movement) {
    const row = body.insertRow();
    row.className = "movement-request-row";
    row.insertCell().textContent = movement.staff_name || "Unknown staff";
    row.insertCell().textContent = movement.movement_type === "entry"
        ? "Enter / Clock In"
        : "Leave / Clock Out";
    row.insertCell().textContent = formatMovementDate(movement.requested_at);

    const verificationCell = row.insertCell();
    const verification = document.createElement("select");
    verification.setAttribute(
        "aria-label",
        `ID verification result for ${movement.staff_name || "staff member"}`
    );
    [
        ["not_checked", "Not checked"],
        ["verified", "Verified in person"],
        ["failed", "Failed verification"]
    ].forEach(([value, label]) => {
        const option = document.createElement("option");
        option.value = value;
        option.textContent = label;
        verification.appendChild(option);
    });
    verificationCell.appendChild(verification);

    const actions = row.insertCell();
    actions.className = "movement-decision-actions";
    [
        ["approved", "Approve"],
        ["rejected", "Reject"]
    ].forEach(([status, label]) => {
        const button = document.createElement("button");
        button.className = "small-btn";
        button.type = "button";
        button.textContent = label;
        button.addEventListener("click", () => {
            void reviewStaffMovementRequest(
                movement.id,
                status,
                verification.value
            );
        });
        actions.appendChild(button);
    });
}

async function restoreStaffMovementAdmin() {
    if (!movementAdminPin) return;

    try {
        const response = await window.posBackend.getStaffMovements(
            movementAdminPin
        );
        if (
            !response ||
            !Array.isArray(response.movements) ||
            !Array.isArray(response.audit)
        ) {
            throw new Error("The movement history response was invalid.");
        }

        const requestsBody = document.getElementById("staffMovementRequestsBody");
        const pending = response.movements.filter(item => item.status === "pending");
        const approvalCount = document.getElementById("movementApprovalCount");
        approvalCount.textContent = pending.length > 99 ? "99+" : String(pending.length);
        approvalCount.classList.toggle("hidden", pending.length === 0);
        requestsBody.replaceChildren();
        if (pending.length) {
            pending.forEach(item => appendMovementRequestRow(requestsBody, item));
        } else {
            appendEmptyTableMessage(requestsBody, 5, "No movement requests are awaiting approval.");
        }

        const auditBody = document.getElementById("staffMovementAuditBody");
        auditBody.replaceChildren();
        if (response.audit.length) {
            response.audit.forEach(item => {
                const row = auditBody.insertRow();
                row.insertCell().textContent = formatMovementDate(item.created_at);
                row.insertCell().textContent = item.staff_name || "Unknown staff";
                row.insertCell().textContent = item.movement_type === "entry"
                    ? "Enter / Clock In"
                    : item.movement_type === "exit"
                        ? "Leave / Clock Out"
                        : "—";
                row.insertCell().textContent = String(item.action || "").replaceAll("_", " ");
                row.insertCell().textContent = item.actor_name || "Unknown";
                row.insertCell().textContent = [
                    String(item.outcome || "").replaceAll("_", " "),
                    `ID: ${String(item.verification_status || "not checked").replaceAll("_", " ")}`
                ].join(" · ");
            });
        } else {
            appendEmptyTableMessage(auditBody, 6, "No movement activity has been recorded.");
        }
    } catch (error) {
        console.error("Could not load staff movement approvals:", error);
        setMovementMessage(
            "movementAdminMessage",
            `Could not load movement requests: ${error.message}`,
            "error"
        );
    }
}

async function reviewStaffMovementRequest(
    movementId,
    status,
    verificationStatus
) {
    if (!movementAdminPin) return;

    if (status === "approved" && verificationStatus !== "verified") {
        setMovementMessage(
            "movementAdminMessage",
            "Check the staff member's valid physical ID in person and select Verified before approval.",
            "error"
        );
        return;
    }

    try {
        await window.posBackend.reviewStaffMovement(
            movementId,
            {
                status,
                verification_status: verificationStatus
            },
            movementAdminPin
        );
        setMovementMessage(
            "movementAdminMessage",
            `Movement ${status}. The decision and ID verification result were recorded.`
        );
        await restoreStaffMovementAdmin();
    } catch (error) {
        setMovementMessage(
            "movementAdminMessage",
            `Could not review movement: ${error.message}`,
            "error"
        );
    }
}

function lockMovementAdmin() {
    movementAdminPin = "";
    document.getElementById("movementAdminPin").value = "";
    document.getElementById("movementAdminControls").hidden = true;
    document.getElementById("lockMovementAdmin").hidden = true;
    setMovementMessage("movementAdminMessage", "Approvals are locked.");
}

window.lockMovementAdmin = lockMovementAdmin;

function closeMovementApprovalModal() {
    const modal = document.getElementById("movementApprovalModal");
    const button = document.getElementById("movementApprovalButton");
    modal?.classList.add("hidden");
    modal?.setAttribute("aria-hidden", "true");
    button?.setAttribute("aria-expanded", "false");
}

window.closeMovementApprovalModal = closeMovementApprovalModal;

document.getElementById("movementApprovalButton")?.addEventListener(
    "click",
    async () => {
        if (document.body.dataset.interface !== "admin") return;

        const modal = document.getElementById("movementApprovalModal");
        modal.classList.remove("hidden");
        modal.setAttribute("aria-hidden", "false");
        document.getElementById("movementApprovalButton").setAttribute(
            "aria-expanded",
            "true"
        );

        if (movementAdminPin) {
            await restoreStaffMovementAdmin();
        } else {
            document.getElementById("movementAdminPin").focus();
        }
    }
);

document.getElementById("closeMovementApprovalModal")?.addEventListener(
    "click",
    closeMovementApprovalModal
);
document.getElementById("movementApprovalModal")?.addEventListener(
    "click",
    event => {
        if (event.target.id === "movementApprovalModal") {
            closeMovementApprovalModal();
        }
    }
);
document.addEventListener("keydown", event => {
    if (
        event.key === "Escape" &&
        !document.getElementById("movementApprovalModal").classList.contains("hidden")
    ) {
        closeMovementApprovalModal();
    }
});

document.getElementById("staffMovementStaff")?.addEventListener(
    "change",
    () => setMovementMessage("staffMovementMessage", "")
);
document.getElementById("requestStaffMovement")?.addEventListener(
    "click",
    submitStaffMovementRequest
);
document.getElementById("movementAdminUnlockForm")?.addEventListener(
    "submit",
    async event => {
        event.preventDefault();
        const pinInput = document.getElementById("movementAdminPin");
        const candidatePin = pinInput.value;

        try {
            const response = await window.posBackend.getStaffMovements(candidatePin);
            if (
                !response ||
                !Array.isArray(response.movements) ||
                !Array.isArray(response.audit)
            ) {
                throw new Error("The movement history response was invalid.");
            }

            movementAdminPin = candidatePin;
            pinInput.value = "";
            document.getElementById("movementAdminControls").hidden = false;
            document.getElementById("lockMovementAdmin").hidden = false;
            updateStaffMovementOptions();
            await restoreStaffMovementAdmin();
            setMovementMessage("movementAdminMessage", "Approvals unlocked.");
        } catch (error) {
            pinInput.value = "";
            setMovementMessage(
                "movementAdminMessage",
                `Could not unlock approvals: ${error.message}`,
                "error"
            );
        }
    }
);
document.getElementById("lockMovementAdmin")?.addEventListener(
    "click",
    lockMovementAdmin
);
document.getElementById("saveMovementStaffPin")?.addEventListener(
    "click",
    async () => {
        const staffId = document.getElementById("movementPinStaff").value;
        const pinInput = document.getElementById("movementStaffPin");

        if (!movementAdminPin || !staffId) {
            setMovementMessage(
                "movementAdminMessage",
                "Choose a staff member before setting a PIN.",
                "error"
            );
            return;
        }

        try {
            await window.posBackend.setStaffMovementPin(
                Number(staffId),
                pinInput.value.trim(),
                movementAdminPin
            );
            pinInput.value = "";
            setMovementMessage(
                "movementAdminMessage",
                "Staff movement PIN saved securely."
            );
            await restoreStaffMovementAdmin();
        } catch (error) {
            pinInput.value = "";
            setMovementMessage(
                "movementAdminMessage",
                `Could not save staff PIN: ${error.message}`,
                "error"
            );
        }
    }
);

function normalizeProductForBackend(product) {
    return {
        name: String(product.name || "").trim(),
        category: String(product.category || "").trim(),
        description: String(product.description || "").trim(),
        price: Number(product.price || 0),
        recipe: product.recipe || {},
        active: product.available !== false
    };
}

function productsMatch(left, right) {
    if (left.databaseId != null && right.databaseId != null) {
        return String(left.databaseId) === String(right.databaseId);
    }

    const leftNames = [left.name, left.originalName]
        .filter(Boolean)
        .map(name => String(name).trim().toLowerCase());
    const rightNames = [right.name, right.originalName]
        .filter(Boolean)
        .map(name => String(name).trim().toLowerCase());
    return leftNames.some(name => rightNames.includes(name));
}

function upsertProductRecord(products, product) {
    const index = products.findIndex(existing => productsMatch(existing, product));
    const savedProduct = { ...product };
    delete savedProduct.originalName;

    if (index >= 0) {
        products[index] = {
            ...products[index],
            ...savedProduct,
            databaseId: savedProduct.databaseId ?? products[index].databaseId ?? null
        };
    } else {
        products.push(savedProduct);
    }

    return products;
}

function saveProductLocally(product) {
    const products = upsertProductRecord(getProductData(), product);
    const pending = readStoredData("foodHubPendingProductSync");
    const nextPending = (Array.isArray(pending) ? pending : [])
        .filter(existing => !productsMatch(existing, product));
    nextPending.push({ ...product });

    if (!writeStoredData("foodHubPendingProductSync", nextPending)) {
        return false;
    }

    return writeStoredData("foodHubProducts", products);
}

function normalizeInventoryItemKey(name) {
    return String(name || "")
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "_")
        .replace(/^_|_$/g, "");
}

function normalizeInventoryForBackend(item) {
    const name = String(item.name || "").trim();
    return {
        item_name: name,
        category: String(item.category || "Other"),
        stock: Number(item.stock || 0),
        unit: String(item.unit || ""),
        reorder_level: Number(item.reorderLevel || 0)
    };
}

function isRemovedProductCategory(category) {
    return removedProductCategories.has(
        String(category || "").trim().toLowerCase()
    );
}

function getProductData() {
    return Array.from(document.querySelectorAll(".product-management .product-card")).map(card => ({
        databaseId: card.dataset.databaseId || null,
        name: card.dataset.productName,
        price: Number(card.querySelector(".food-bottom strong")?.textContent.replace("₱", "")) || 0,
        category: card.dataset.productCategory ||
            card.querySelector(".product-category")?.textContent ||
            "LOMI",
        description: card.querySelector(".food-info p")?.textContent || "",
        available: card.dataset.productAvailable !== "false",
        image: card.querySelector(".food-picture img")?.src || "",
        recipe: card.recipe || {}
    }));
}

function toLocalOrder(remoteOrder, items = [], payment = null) {
    const orderNumber = remoteOrder.order_number ?? remoteOrder.external_id ?? remoteOrder.id;
    return {
        databaseId: remoteOrder.id,
        id: String(orderNumber).startsWith("#") ? String(orderNumber) : `#${orderNumber}`,
        createdAt: payment?.paid_at || new Date().toISOString(),
        type: remoteOrder.order_type || "Dine-in",
        table: remoteOrder.table_number || "—",
        items: Array.isArray(items) ? items.map(item => ({
            databaseId: item.product_id ?? null,
            name: item.product_name || item.name || "Unknown Product",
            category: item.category || "Other",
            price: Number(item.price || 0),
            quantity: Number(item.quantity || 0)
        })) : [],
        total: Number(remoteOrder.total || 0),
        status: remoteOrder.status || "New",
        paymentMethod: payment?.payment_method || remoteOrder.payment_method || null,
        deliveryChannel: remoteOrder.delivery_channel || null,
        deliveryOrderNumber: remoteOrder.delivery_order_number || null,
        staffId: remoteOrder.staff_id ?? null,
        staffName: remoteOrder.staff_name || null,
        inventoryDeducted: remoteOrder.inventory_deducted === true,
        inventoryRestored: remoteOrder.inventory_restored === true
    };
}

async function syncProductsToBackend(products = getProductData()) {
    if (!window.posBackend?.getProducts) {
        throw new Error("The restaurant database is unavailable.");
    }

    try {
        const remote = await window.posBackend.getProducts();
        backendProducts = Array.isArray(remote) ? remote : [];

        for (const product of products) {
            const payload = normalizeProductForBackend(product);
            const existing = backendProducts.find(item =>
                product.databaseId != null &&
                String(item.id) === String(product.databaseId)
            ) || backendProducts.find(item =>
                [payload.name, product.originalName].some(name =>
                    name &&
                    String(item.name || "").trim().toLowerCase() === name.toLowerCase()
                )
            );

            if (existing?.id != null) {
                product.databaseId = existing.id;
                const response = await window.posBackend.updateProduct(existing.id, payload);
                const updated = Array.isArray(response) ? response[0] : response;
                if (updated?.id == null) {
                    throw new Error(`The database did not confirm the update for "${product.name}".`);
                }
                product.databaseId = updated.id;
            } else {
                const response = await window.posBackend.createProduct(payload);
                const created = Array.isArray(response) ? response[0] : response;
                if (created?.id == null) {
                    throw new Error(`The database did not return an ID for "${product.name}".`);
                }
                product.databaseId = created.id;
                backendProducts.push(created);
            }
        }
    } catch (error) {
        console.error("Product backend sync failed:", error);
        throw error;
    }
}

async function retryPendingProductSync(showMessage = false) {
    if (pendingProductSyncTask) {
        return pendingProductSyncTask;
    }

    pendingProductSyncTask = (async () => {
        const storedPending = readStoredData("foodHubPendingProductSync");
        const pending = Array.isArray(storedPending) ? storedPending : [];

        for (const product of pending) {
            try {
                await syncProductsToBackend([product]);

                const storedProducts = readStoredData("foodHubProducts");
                const products = upsertProductRecord(
                    Array.isArray(storedProducts) ? storedProducts : [],
                    product
                );
                if (!writeStoredData("foodHubProducts", products)) {
                    throw new Error("The updated product ID could not be cached in this browser.");
                }
                const card = Array.from(
                    document.querySelectorAll(".product-management .product-card")
                ).find(productCard => productsMatch(product, {
                    databaseId: productCard.dataset.databaseId || null,
                    name: productCard.dataset.productName
                }));
                if (card && product.databaseId != null) {
                    card.dataset.databaseId = product.databaseId;
                }

                const currentPending = readStoredData("foodHubPendingProductSync");
                const remaining = (Array.isArray(currentPending) ? currentPending : [])
                    .filter(pendingProduct => !productsMatch(pendingProduct, product));
                if (!writeStoredData("foodHubPendingProductSync", remaining)) {
                    throw new Error("The pending product sync could not be cleared from this browser.");
                }
            } catch (error) {
                if (showMessage) {
                    showPOSSyncMessage(
                        `Product saved on this device. Shared database sync is pending: ${error.message}`,
                        "error"
                    );
                }
                return false;
            }
        }

        if (showMessage && pending.length) {
            showPOSSyncMessage("Product changes saved to the shared database.");
        }
        return true;
    })();

    try {
        return await pendingProductSyncTask;
    } finally {
        pendingProductSyncTask = null;
    }
}

async function saveInventoryItemToBackend(item) {
    if (!window.posBackend?.getInventory) {
        return item;
    }

    const payload = normalizeInventoryForBackend(item);
    let existing = item.databaseId == null
        ? null
        : { id: item.databaseId };

    if (!existing) {
        const remote = await window.posBackend.getInventory();
        if (!Array.isArray(remote)) {
            throw new Error("The inventory response was invalid.");
        }

        backendInventory = remote;
        existing = remote.find(remoteItem =>
            String(remoteItem.item_name || "").trim().toLowerCase() ===
            payload.item_name.toLowerCase()
        ) || null;
    }

    const response = existing
        ? await window.posBackend.updateInventory(existing.id, payload)
        : await window.posBackend.createInventory(payload);
    const saved = Array.isArray(response) ? response[0] : response;

    if (!saved || saved.id == null) {
        throw new Error("The server did not confirm the inventory change.");
    }

    const savedItem = {
        databaseId: saved.id,
        name: saved.item_name ?? item.name,
        category: saved.category ?? item.category,
        stock: Number(saved.stock ?? item.stock),
        unit: saved.unit ?? item.unit,
        reorderLevel: Number(saved.reorder_level ?? item.reorderLevel)
    };

    backendInventory = [
        ...backendInventory.filter(remoteItem =>
            String(remoteItem.id) !== String(saved.id)
        ),
        saved
    ];

    return savedItem;
}

function syncOrderToBackend(order) {
    const orderKey = String(order.id || "");
    const pendingSync = orderSyncTasks.get(orderKey);

    if (pendingSync) {
        return pendingSync;
    }

    const syncTask = syncOrderToBackendOnce(order).finally(() => {
        if (orderSyncTasks.get(orderKey) === syncTask) {
            orderSyncTasks.delete(orderKey);
        }
    });

    orderSyncTasks.set(orderKey, syncTask);
    return syncTask;
}

async function syncOrderToBackendOnce(order) {
    if (!window.posBackend?.createOrder) return null;

    try {
        let remote = null;
        const remoteOrders = await window.posBackend.getOrders();
        const orderNumber = String(order.id).replace(/^#/, "");

        remote = (Array.isArray(remoteOrders) ? remoteOrders : []).find(item =>
            String(item.order_number ?? "") === orderNumber ||
            String(item.order_number ?? "") === String(order.id)
        );

        const persistedStatus = remote?.status || "New";
        const orderPayload = {
            order_number: orderNumber,
            order_type: order.type,
            table_number: order.table || "—",
            delivery_fee: order.deliveryFee,
            total: Number(order.total || 0),
            status: persistedStatus,
            payment_method: order.paymentMethod || null,
            delivery_channel: order.deliveryChannel || null,
            delivery_order_number: order.deliveryOrderNumber || null
        };

        if (remote?.id != null) {
            order.databaseId = remote.id;
            await window.posBackend.updateOrder(remote.id, orderPayload);
        } else {
            remote = await window.posBackend.createOrder(orderPayload);
            if (remote?.id != null) order.databaseId = remote.id;
        }

        if (order.databaseId == null) return remote;

        const remoteItems = await window.posBackend.getOrderItems(order.databaseId);
        const productCategories = new Map(
            getProductData().map(product => [
                String(product.name).trim().toLowerCase(),
                product.category
            ])
        );
        const orderItems = (order.items || []).map(item => ({
            product_name: item.name,
            category: productCategories.get(String(item.name || "").trim().toLowerCase()) || "Other",
            quantity: Number(item.quantity || 0),
            price: Number(item.price || 0),
            total: Number(item.price || 0) * Number(item.quantity || 0)
        }));
        const itemSignature = item => [
            String(item.product_name || item.name || "").trim().toLowerCase(),
            String(item.category || "Other").trim().toLowerCase(),
            Number(item.quantity || 0),
            Number(item.price || 0)
        ].join("|");
        const existingItems = Array.isArray(remoteItems) ? remoteItems : [];
        const desiredSignatures = orderItems.map(itemSignature).sort();
        const existingSignatures = existingItems.map(itemSignature).sort();
        const itemsChanged =
            desiredSignatures.length !== existingSignatures.length ||
            desiredSignatures.some((signature, index) => signature !== existingSignatures[index]);

        if (itemsChanged) {
            if (existingItems.length && window.posBackend.deleteOrderItems) {
                await window.posBackend.deleteOrderItems(order.databaseId);
            }

            for (const item of orderItems) {
                await window.posBackend.addOrderItem(order.databaseId, {
                    product_name: item.product_name,
                    category: item.category,
                    quantity: item.quantity,
                    price: item.price,
                    total: item.total
                });
            }
        }

        const payments = await window.posBackend.getPayments(order.databaseId);
        if (
            order.paymentMethod &&
            (!Array.isArray(payments) || !payments.length)
        ) {
            await window.posBackend.createPayment(order.databaseId, {
                payment_method: order.paymentMethod,
                amount: Number(order.total || 0),
                status: "Paid",
                paid_at: order.createdAt || new Date().toISOString()
            });
        }

        await syncKitchenOrderToBackend({
            ...order,
            status: persistedStatus
        });
        return remote;
    } catch (error) {
        console.error("Order backend sync failed:", error);
        showPOSSyncMessage(`Could not sync order: ${error.message}`, "error");
        return null;
    }
}

async function syncKitchenOrderToBackend(order) {
    if (!window.posBackend?.getKitchenOrders || order.databaseId == null) return;

    try {
        const remoteKitchen = await window.posBackend.getKitchenOrders();
        backendKitchenOrders = Array.isArray(remoteKitchen) ? remoteKitchen : [];
        const existing = backendKitchenOrders.find(item => String(item.order_id) === String(order.databaseId));
        const payload = {
            order_id: order.databaseId,
            status: order.status || "New"
        };

        if (existing?.id != null) {
            await window.posBackend.updateKitchenOrder(existing.id, payload);
        } else {
            await window.posBackend.createKitchenOrder(payload);
        }
    } catch (error) {
        console.error("Kitchen backend sync failed:", error);
        showPOSSyncMessage(`Could not sync kitchen order: ${error.message}`, "error");
    }
}

async function syncOrderStatusToBackend(order, status, previousStatus, row, kitchenCard) {
    try {
        if (order.databaseId == null) {
            await syncOrderToBackend(order);
        }

        if (order.databaseId == null) {
            throw new Error("The order was not saved to the database.");
        }

        await window.posBackend.updateOrder(order.databaseId, { status });

        if (["Preparing", "Cancelled", "Rejected", "Refunded"].includes(status)) {
            const inventoryRefreshed = await restoreInventory();
            if (!inventoryRefreshed) {
                showPOSSyncMessage(
                    "Order status was saved, but inventory could not refresh. Check the Admin inventory page.",
                    "error"
                );
            } else if (status === "Preparing") {
                showPOSSyncMessage(
                    "Order moved to Preparing. Inventory was deducted when the order was confirmed."
                );
            } else {
                showPOSSyncMessage("Order status and any inventory adjustment were saved.");
            }
        }
    } catch (error) {
        console.error("Order status backend sync failed:", error);
        order.status = previousStatus;

        const storedOrders = readStoredData("foodHubOrders");
        if (Array.isArray(storedOrders)) {
            const storedOrder = storedOrders.find(item =>
                String(item.id) === String(order.id)
            );
            if (storedOrder) storedOrder.status = previousStatus;
            writeStoredData("foodHubOrders", storedOrders);
        }

        const storedStatuses = readStoredData("foodHubOrderStatuses") || {};
        storedStatuses[order.id] = previousStatus;
        writeStoredData("foodHubOrderStatuses", storedStatuses);

        const storedKitchenOrders = readStoredData("foodHubKitchenOrders");
        if (Array.isArray(storedKitchenOrders)) {
            const storedKitchenOrder = storedKitchenOrders.find(item =>
                String(item.id) === String(order.id)
            );
            if (storedKitchenOrder) storedKitchenOrder.status = previousStatus;
            writeStoredData("foodHubKitchenOrders", storedKitchenOrders);
        }

        if (row) {
            const statusElement = row.querySelector(".status");
            if (statusElement) {
                statusElement.textContent = previousStatus;
                statusElement.className = `status ${previousStatus.toLowerCase().replaceAll(" ", "-")}`;
            }
            const statusSelect = row.querySelector(".order-status-select");
            if (statusSelect) {
                statusSelect.value = previousStatus;
                statusSelect.disabled = false;
            }
            if (row.orderData) row.orderData.status = previousStatus;
        }

        if (kitchenCard?.orderData) {
            kitchenCard.orderData.status = previousStatus;
        }
        const kitchenButton = kitchenCard?.querySelector("button");
        if (kitchenButton) kitchenButton.disabled = false;
        if (getKitchenContainer(previousStatus)) {
            if (kitchenCard?.isConnected) {
                moveKitchenCard(order.id, previousStatus);
            } else {
                addKitchenOrder(order, false);
            }
        }
        filterOrders();
        updateSalesReports();
        updateDashboard();
        showPOSSyncMessage(`Could not update order status: ${error.message}`, "error");
    } finally {
        pendingOrderStatusUpdates.delete(String(order.id));
        if (row?.querySelector(".order-status-select")) {
            row.querySelector(".order-status-select").disabled = false;
        }
        const button = kitchenCard?.querySelector("button");
        if (button) button.disabled = false;
    }
}

async function loadRelationalProducts() {
    if (!window.posBackend?.getProducts) return false;

    try {
        let remote = await window.posBackend.getProducts();
        if (!Array.isArray(remote)) return false;

        const pending = readStoredData("foodHubPendingProductSync");
        if (Array.isArray(pending) && pending.length) {
            await retryPendingProductSync();
            const remaining = readStoredData("foodHubPendingProductSync");
            if (Array.isArray(remaining) && remaining.length) {
                return false;
            }
            remote = await window.posBackend.getProducts();
            if (!Array.isArray(remote)) return false;
        }

        backendProducts = remote.filter(product =>
            !isRemovedProductCategory(product.category)
        );
        const cachedProducts = readStoredData("foodHubProducts");
        const products = backendProducts.map(product => {
            const cached = Array.isArray(cachedProducts)
                ? cachedProducts.find(item => productsMatch(item, {
                    databaseId: product.id,
                    name: product.name
                }))
                : null;

            return {
                databaseId: product.id,
                name: product.name,
                price: Number(product.price || 0),
                category: product.category || "Lomi",
                description: product.description || "",
                available: product.active !== false,
                image: product.image || cached?.image || "",
                recipe: product.recipe || {}
            };
        });

        writeStoredData("foodHubProducts", products);
        return true;
    } catch (error) {
        console.error("Could not load relational products:", error);
        return false;
    }
}

async function loadRelationalInventory() {
    if (!window.posBackend?.getInventory) return false;

    try {
        const remote = await window.posBackend.getInventory();
        if (!Array.isArray(remote)) return false;

        backendInventory = remote;
        const cachedInventory = readStoredData("foodHubInventory");
        const cachedByName = new Map(
            (Array.isArray(cachedInventory) ? cachedInventory : []).map(item => [
                String(item.name || "").trim().toLowerCase(),
                item
            ])
        );

        const inventory = remote.map(item => ({
            databaseId: item.id,
            name: item.item_name,
            category: item.category && item.category !== "Other"
                ? item.category
                : cachedByName.get(String(item.item_name || "").trim().toLowerCase())?.category || item.category || "Other",
            stock: Number(item.stock || 0),
            unit: item.unit || cachedByName.get(String(item.item_name || "").trim().toLowerCase())?.unit || "",
            reorderLevel: Number(item.reorder_level ||
                cachedByName.get(String(item.item_name || "").trim().toLowerCase())?.reorderLevel ||
                0)
        }));

        localStorage.setItem("foodHubInventory", JSON.stringify(inventory));
        return true;
    } catch (error) {
        console.error("Could not load relational inventory:", error);
        return false;
    }
}

async function loadRelationalOrders() {
    if (!window.posBackend?.getOrders) return false;

    try {
        const remoteOrders = await window.posBackend.getOrders();
        if (!Array.isArray(remoteOrders)) return false;

        backendOrders = remoteOrders;

        if (remoteOrders.length === 0) {
            localStorage.setItem("foodHubOrders", JSON.stringify([]));
            localStorage.setItem("foodHubKitchenOrders", JSON.stringify([]));
            return true;
        }

        const localOrders = [];

        for (const remoteOrder of remoteOrders) {
            const items = remoteOrder.id != null && window.posBackend.getOrderItems
                ? await window.posBackend.getOrderItems(remoteOrder.id)
                : [];
            const payments = remoteOrder.id != null && window.posBackend.getPayments
                ? await window.posBackend.getPayments(remoteOrder.id)
                : [];
            const order = toLocalOrder(remoteOrder, items, payments?.[0]);
            localOrders.push(order);
        }

        localStorage.setItem("foodHubOrders", JSON.stringify(localOrders));

        const kitchen = window.posBackend.getKitchenOrders
            ? await window.posBackend.getKitchenOrders()
            : [];
        backendKitchenOrders = Array.isArray(kitchen) ? kitchen : [];

        const kitchenOrders = [];
        for (const order of localOrders) {
            const remoteKitchen = backendKitchenOrders.find(item =>
                String(item.order_id) === String(order.databaseId)
            );
            if (remoteKitchen?.status) {
                order.status = remoteKitchen.status;
            }
            if (["New", "Preparing", "Ready", "Ready for Pickup", "Ready for Dispatch", "Out for Delivery"].includes(order.status)) {
                kitchenOrders.push(order);
            }
        }

        localStorage.setItem("foodHubKitchenOrders", JSON.stringify(kitchenOrders));
        return true;
    } catch (error) {
        console.error("Could not load relational orders:", error);
        return false;
    }
}

function persistOrder(order, syncToBackend = true) {
    const storedOrders = readStoredData("foodHubOrders");
    const orders = Array.isArray(storedOrders) ? storedOrders : [];
    const existingIndex = orders.findIndex(storedOrder => storedOrder.id === order.id);

    if (existingIndex >= 0) {
        orders[existingIndex] = order;
    } else {
        orders.push(order);
    }

    try {
        localStorage.setItem("foodHubOrders", JSON.stringify(orders));
    } catch {
        console.error("Unable to cache foodHubOrders in this browser.");
    }

    if (syncToBackend) {
        void syncOrderToBackend(order);
    }
}

function persistKitchenOrder(order, syncToBackend = true) {
    const storedOrders = readStoredData("foodHubKitchenOrders");
    const orders = Array.isArray(storedOrders) ? storedOrders : [];
    const existingIndex = orders.findIndex(storedOrder => storedOrder.id === order.id);

    if (existingIndex >= 0) {
        orders[existingIndex] = order;
    } else {
        orders.push(order);
    }

    try {
        localStorage.setItem("foodHubKitchenOrders", JSON.stringify(orders));
    } catch {
        console.error("Unable to cache foodHubKitchenOrders in this browser.");
    }

    if (syncToBackend) {
        void syncKitchenOrderToBackend(order);
    }
}

async function restoreKitchenOrders() {
    const storedOrders = readStoredData("foodHubKitchenOrders");

    if (Array.isArray(storedOrders)) {
        const activeOrderIds = new Set(storedOrders.map(order => String(order.id)));
        Array.from(document.querySelectorAll("#kitchen .kitchen-card"))
            .filter(card => !activeOrderIds.has(card.dataset.orderId))
            .forEach(card => {
                delete pendingKitchenOrders[card.dataset.orderId];
                card.remove();
            });
        storedOrders.forEach(order => addKitchenOrder(order, false));
    }
}

function getKitchenContainer(status) {
    if (["Ready", "Ready for Pickup", "Ready for Dispatch", "Out for Delivery"].includes(status)) {
        return document.getElementById("servingKitchenOrders");
    }

    if (["Completed", "Delivered", "Cancelled", "Rejected", "Refunded"].includes(status)) {
        return null;
    }

    return document.getElementById("preparingKitchenOrders");
}

function moveKitchenCard(orderId, status) {
    const card = Array.from(
        document.querySelectorAll("#kitchen .kitchen-card")
    ).find(item => item.dataset.orderId === String(orderId));
    const container = getKitchenContainer(status);

    if (!card) {
        return;
    }

    if (!container) {
        card.remove();
        updateKitchenCounts();
        return;
    }

    if (card.orderData) {
        card.orderData.status = status;
    }
    container.appendChild(card);
    if (card.orderData) {
        renderKitchenCard(card, card.orderData);
    }
    updateKitchenCounts();
}

const pendingOrderStatusUpdates = new Set();

function updateOrderStatus(orderId, status) {
    const ordersTableBody = document.getElementById("ordersTableBody");
    const normalizedOrderId = String(orderId);
    if (pendingOrderStatusUpdates.has(normalizedOrderId)) return;

    const row = Array.from(ordersTableBody?.querySelectorAll("tr") || [])
        .find(item => item.dataset.orderId === normalizedOrderId) ||
        Array.from(ordersTableBody?.querySelectorAll("tr") || []).find(item => item.cells[0]?.textContent.trim() === orderId);
    const kitchenCard = Array.from(
        document.querySelectorAll("#kitchen .kitchen-card")
    ).find(item => item.dataset.orderId === normalizedOrderId);
    const storedOrders = readStoredData("foodHubOrders");
    const targetOrder = (Array.isArray(storedOrders) ? storedOrders : [])
        .find(order => String(order.id) === normalizedOrderId) ||
        pendingKitchenOrders[normalizedOrderId] ||
        kitchenCard?.orderData ||
        row?.orderData;
    const previousStatus = targetOrder?.status ||
        row?.querySelector(".status")?.textContent.trim() ||
        "New";

    pendingOrderStatusUpdates.add(normalizedOrderId);
    const statusClass = status.toLowerCase().replaceAll(" ", "-");

    if (row) {
        const statusElement = row.querySelector(".status");

        if (statusElement) {
            statusElement.textContent = status;
            statusElement.className = `status ${statusClass}`;
        }
        const statusSelect = row.querySelector(".order-status-select");
        if (statusSelect) {
            statusSelect.value = status;
            statusSelect.disabled = true;
        }

        if (row.orderData) {
            row.orderData.status = status;
        }
    }

    if (kitchenCard?.orderData) {
        kitchenCard.orderData.status = status;
    }
    const kitchenButton = kitchenCard?.querySelector("button");
    if (kitchenButton) kitchenButton.disabled = true;

    moveKitchenCard(normalizedOrderId, status);

    const storedStatuses = readStoredData("foodHubOrderStatuses") || {};
    storedStatuses[normalizedOrderId] = status;
    writeStoredData("foodHubOrderStatuses", storedStatuses);

    const kitchenOrders = readStoredData("foodHubKitchenOrders");
    if (Array.isArray(kitchenOrders)) {
        const kitchenOrder = kitchenOrders.find(order => String(order.id) === normalizedOrderId);
        if (kitchenOrder) {
            kitchenOrder.status = status;
            writeStoredData("foodHubKitchenOrders", kitchenOrders);
        }
    }

    if (Array.isArray(storedOrders)) {
        const storedOrder = storedOrders.find(order => String(order.id) === normalizedOrderId);
        if (storedOrder) storedOrder.status = status;
        writeStoredData("foodHubOrders", storedOrders);
    }

    if (targetOrder) {
        targetOrder.status = status;
        void syncOrderStatusToBackend(targetOrder, status, previousStatus, row, kitchenCard);
    } else {
        pendingOrderStatusUpdates.delete(normalizedOrderId);
    }

    filterOrders();
    updateSalesReports();
    updateDashboard();
}

function restoreOrderStatuses() {
    const storedStatuses = readStoredData("foodHubOrderStatuses");

    if (!storedStatuses || typeof storedStatuses !== "object") {
        return;
    }

    Object.entries(storedStatuses).forEach(([orderId, status]) => {
        const row = Array.from(document.querySelectorAll("#ordersTableBody tr")).find(item => item.cells[0]?.textContent.trim() === orderId);

        if (row) {
            const statusElement = row.querySelector(".status");

            if (statusElement) {
                statusElement.textContent = status;
                statusElement.className = `status ${status.toLowerCase().replaceAll(" ", "-")}`;
            }
        }
    });
}

function restoreOrders() {
    const storedOrders = readStoredData("foodHubOrders");

    if (Array.isArray(storedOrders)) {
        storedOrders.forEach(order => addOrderToOrders(order, false));
    }
}

function persistProducts() {
    const products = getProductData();
    writeStoredData("foodHubProducts", products);
}

async function restoreProducts() {
    await loadRelationalProducts();

    const storedProducts = readStoredData("foodHubProducts");
    const products = Array.isArray(storedProducts) ? storedProducts : [];
    const pending = readStoredData("foodHubPendingProductSync");
    if (Array.isArray(pending)) {
        pending.forEach(product => upsertProductRecord(products, product));
    }
    const availableProducts = products.filter(product =>
        !isRemovedProductCategory(product.category)
    );

    document.querySelector(".product-management").innerHTML = "";
    document.querySelector("#pos .food-grid").innerHTML = "";

    Object.keys(productAvailability).forEach(name => delete productAvailability[name]);

    const productGroups = new Map();

    availableProducts.forEach(product => {
        const category = product.category.toLowerCase().replace(/\b\w/g, character => character.toUpperCase());
        const configuredImage = productImages[product.name];
        const image = product.image || (
            configuredImage && configuredImage !== "PASTE_IMAGE_URL_HERE"
                ? configuredImage
                : getDefaultProductImage(category)
        );

        if (!productGroups.has(category)) {
            const group = document.createElement("section");
            group.className = "product-category-group";
            group.innerHTML = `<h2>${category}</h2><div class="product-category-grid"></div>`;
            document.querySelector(".product-management").appendChild(group);
            productGroups.set(category, group.querySelector(".product-category-grid"));
        }

        const productCard = createProductCard(
            product.name,
            product.price,
            category,
            product.description,
            product.available,
            image,
            product.recipe || {}
        );
        if (product.databaseId != null) productCard.dataset.databaseId = product.databaseId;
        productGroups.get(category).appendChild(productCard);

        const posCard = createPosProductCard(product.name, product.price, category, product.description, product.available, image);
        if (product.databaseId != null) posCard.dataset.databaseId = product.databaseId;
        document.querySelector("#pos .food-grid").appendChild(posCard);
        productAvailability[product.name] = product.available;
    });

    writeStoredData("foodHubProducts", availableProducts);
}

window.addEventListener("beforeunload", persistProducts);

function updateTotalOrders() {
    const ordersTableBody = document.getElementById("ordersTableBody");
    const totalOrdersCount = document.getElementById("totalOrdersCount");

    if (ordersTableBody && totalOrdersCount) {
        totalOrdersCount.textContent = ordersTableBody.querySelectorAll("tr").length;
    }

    updateDashboard();
}

function updateKitchenCounts() {
    const preparingCount = document.querySelectorAll("#preparingKitchenOrders .kitchen-card").length;
    const servingCount = document.querySelectorAll("#servingKitchenOrders .kitchen-card").length;
    const totalCount = preparingCount + servingCount;

    const preparingKitchenCount = document.getElementById("preparingKitchenCount");
    const servingKitchenCount = document.getElementById("servingKitchenCount");
    const kitchenNotification = document.getElementById("kitchenNotification");

    if (preparingKitchenCount) preparingKitchenCount.textContent = preparingCount;
    if (servingKitchenCount) servingKitchenCount.textContent = servingCount;
    if (kitchenNotification) kitchenNotification.textContent = totalCount;
}

function getNotificationStorageKey(type) {
    const userId = localStorage.getItem("foodHubBackendUserId") || "local";
    return `foodHub${type}:${userId}`;
}

function getAppNotifications() {
    const notifications = readStoredData(getNotificationStorageKey("Notifications"));
    return Array.isArray(notifications) ? notifications : [];
}

function renderNotifications() {
    const list = document.getElementById("notificationList");
    const badge = document.getElementById("notificationCount");
    const notifications = getAppNotifications();
    const unreadCount = notifications.filter(item => !item.read).length;

    if (badge) {
        badge.textContent = unreadCount > 99 ? "99+" : String(unreadCount);
        badge.classList.toggle("hidden", unreadCount === 0);
    }

    if (!list) {
        return;
    }

    list.replaceChildren();
    if (!notifications.length) {
        const empty = document.createElement("p");
        empty.className = "notification-empty";
        empty.textContent = "You're all caught up.";
        list.appendChild(empty);
        return;
    }

    notifications.slice(0, 30).forEach(item => {
        const button = document.createElement("button");
        const content = document.createElement("span");
        const title = document.createElement("strong");
        const message = document.createElement("span");
        const time = document.createElement("time");
        const marker = document.createElement("span");

        button.type = "button";
        button.className = `notification-item ${item.read ? "" : "unread"} ${item.type || ""}`;
        button.dataset.notificationId = item.id;
        marker.className = "notification-item-mark";
        content.className = "notification-item-content";
        title.textContent = item.title;
        message.textContent = item.message;
        time.dateTime = item.createdAt;
        time.textContent = new Date(item.createdAt).toLocaleString([], {
            month: "short",
            day: "numeric",
            hour: "numeric",
            minute: "2-digit"
        });
        content.append(title, message, time);
        button.append(marker, content);
        list.appendChild(button);
    });
}

function addAppNotification({ title, message, target, type = "order-alert", key = "" }) {
    const notifications = getAppNotifications();
    const now = Date.now();
    const duplicate = key && notifications.some(item =>
        item.key === key && now - new Date(item.createdAt).getTime() < 60_000
    );

    if (duplicate) {
        return;
    }

    notifications.unshift({
        id: `${now}-${Math.random().toString(36).slice(2, 8)}`,
        title,
        message,
        target,
        type,
        key,
        createdAt: new Date(now).toISOString(),
        read: false
    });

    writeStoredData(getNotificationStorageKey("Notifications"), notifications.slice(0, 30));
    renderNotifications();
}

function updateInventoryNotifications(rows) {
    const userId = localStorage.getItem("foodHubBackendUserId");
    if (!userId) {
        return;
    }

    const stateKey = getNotificationStorageKey("InventoryAlertStates");
    const previousStates = readStoredData(stateKey) || {};
    const currentStates = {};

    rows.forEach(item => {
        const name = String(item.name || "").trim();
        const normalizedName = name.toLowerCase();
        const stock = Number(item.stock) || 0;
        const reorderLevel = Number(item.reorderLevel) || 0;
        const status = stock <= 0 ? "out" : stock <= reorderLevel ? "low" : "good";

        if (!name || status === "good") {
            return;
        }

        currentStates[normalizedName] = status;
        if (previousStates[normalizedName] === status) {
            return;
        }

        const isOut = status === "out";
        addAppNotification({
            title: isOut ? "Ingredient out of stock" : "Ingredient running low",
            message: `${name} has ${stock} remaining${item.unit ? ` ${item.unit}` : ""}.`,
            target: "inventory",
            type: "stock-alert",
            key: `stock:${normalizedName}:${status}`
        });
    });

    writeStoredData(stateKey, currentStates);
}

function handleNotificationClick(notificationId) {
    const notifications = getAppNotifications();
    const notification = notifications.find(item => item.id === notificationId);
    if (!notification) {
        return;
    }

    notification.read = true;
    writeStoredData(getNotificationStorageKey("Notifications"), notifications);
    renderNotifications();
    document.getElementById("notificationPanel")?.classList.add("hidden");
    document.getElementById("notificationButton")?.setAttribute("aria-expanded", "false");

    const target = ["orders", "kitchen", "inventory", "settings"].includes(notification.target)
        ? notification.target
        : "dashboard";
    const navButton = Array.from(document.querySelectorAll(".nav-item")).find(button =>
        button.getAttribute("onclick")?.includes(`'${target}'`)
    );
    showPage(target, navButton || null);
}

document.getElementById("notificationButton")?.addEventListener("click", event => {
    event.stopPropagation();
    const button = event.currentTarget;
    const panel = document.getElementById("notificationPanel");
    const willOpen = panel?.classList.contains("hidden");
    panel?.classList.toggle("hidden", !willOpen);
    button.setAttribute("aria-expanded", String(Boolean(willOpen)));
});

document.getElementById("markNotificationsRead")?.addEventListener("click", () => {
    const notifications = getAppNotifications().map(item => ({ ...item, read: true }));
    writeStoredData(getNotificationStorageKey("Notifications"), notifications);
    renderNotifications();
});

document.getElementById("notificationList")?.addEventListener("click", event => {
    const notification = event.target.closest("[data-notification-id]");
    if (notification) {
        handleNotificationClick(notification.dataset.notificationId);
    }
});

document.addEventListener("click", event => {
    const center = document.querySelector(".notification-center");
    if (center && !center.contains(event.target)) {
        document.getElementById("notificationPanel")?.classList.add("hidden");
        document.getElementById("notificationButton")?.setAttribute("aria-expanded", "false");
    }
});

document.addEventListener("keydown", event => {
    if (event.key === "Escape") {
        document.getElementById("notificationPanel")?.classList.add("hidden");
        document.getElementById("notificationButton")?.setAttribute("aria-expanded", "false");
    }
});

function getChangeLabel(current, previous) {
    if (current === 0 && previous === 0) {
        return "No data yet";
    }

    if (previous === 0) {
        return "New data";
    }

    return `${(((current - previous) / previous) * 100).toFixed(1)}% from yesterday`;
}

function getOrdersForReport() {
    const storedOrders = readStoredData("foodHubOrders");
    const orders = Array.isArray(storedOrders) ? storedOrders : [];
    const period = document.getElementById("reportPeriod")?.value || "Today";

    if (period === "All") {
        return orders;
    }

    const start = new Date();
    start.setHours(0, 0, 0, 0);

    if (period === "This Week") {
        start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
    } else if (period === "This Month") {
        start.setDate(1);
    } else if (period === "This Year") {
        start.setMonth(0, 1);
    }

    return orders.filter(order => {
        const orderDate = new Date(order.createdAt);
        return !Number.isNaN(orderDate.getTime()) && orderDate >= start;
    });
}

function updateSalesReports() {
    const savedOrders = getOrdersForReport();
    const completedOrders = savedOrders.filter(order => order.status === "Completed");
    const cancelledOrders = savedOrders.filter(order =>
        ["Cancelled", "Rejected"].includes(order.status)
    );
    const totalSales = savedOrders
        .filter(order => !["Cancelled", "Rejected", "Refunded"].includes(order.status))
        .reduce((sum, order) => sum + Number(order.total || 0), 0);
    const averageOrder = savedOrders.length ? totalSales / savedOrders.length : 0;

    const reportTotalSales = document.getElementById("reportTotalSales");
    const reportTotalOrders = document.getElementById("reportTotalOrders");
    const reportAverageOrder = document.getElementById("reportAverageOrder");
    const reportCancelledOrders = document.getElementById("reportCancelledOrders");
    const reportSalesNote = document.getElementById("reportSalesNote");
    const reportOrdersNote = document.getElementById("reportOrdersNote");
    const reportAverageOrderNote = document.getElementById("reportAverageOrderNote");
    const reportCancelledNote = document.getElementById("reportCancelledNote");
    const salesReportBody = document.getElementById("salesReportBody");
    const salesTransactionsBody = document.getElementById("salesTransactionsBody");

    if (reportTotalSales) reportTotalSales.textContent = `₱${totalSales.toFixed(2)}`;
    if (reportTotalOrders) reportTotalOrders.textContent = savedOrders.length;
    if (reportAverageOrder) reportAverageOrder.textContent = `₱${averageOrder.toFixed(2)}`;
    if (reportCancelledOrders) reportCancelledOrders.textContent = cancelledOrders.length;
    const reportPeriod = document.getElementById("reportPeriod")?.value || "Today";
    if (reportSalesNote) reportSalesNote.textContent = savedOrders.length ? reportPeriod : "No data yet";
    if (reportOrdersNote) reportOrdersNote.textContent = savedOrders.length ? reportPeriod : "No data yet";
    if (reportAverageOrderNote) reportAverageOrderNote.textContent = savedOrders.length ? "Per transaction" : "No data yet";
    if (reportCancelledNote) reportCancelledNote.textContent = savedOrders.length
        ? `${((cancelledOrders.length / savedOrders.length) * 100).toFixed(1)}% of orders`
        : "No data yet";

    if (salesReportBody) {
        salesReportBody.innerHTML = "";

        if (savedOrders.length === 0) {
            salesReportBody.innerHTML = `<tr><td colspan="5">No orders recorded yet.</td></tr>`;
            if (salesTransactionsBody) {
                salesTransactionsBody.innerHTML = `<tr><td colspan="6">No transactions recorded yet.</td></tr>`;
            }
            return;
        }

        const ordersByDate = {};
        savedOrders.forEach(order => {
            const date = order.createdAt ? new Date(order.createdAt).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" }) : "Current session";
            ordersByDate[date] ||= { total: 0, completed: 0, cancelled: 0, sales: 0 };
            ordersByDate[date].total += 1;
            ordersByDate[date].completed += order.status === "Completed" ? 1 : 0;
            ordersByDate[date].cancelled += ["Cancelled", "Rejected"].includes(order.status) ? 1 : 0;
            ordersByDate[date].sales += ["Cancelled", "Rejected", "Refunded"].includes(order.status) ? 0 : Number(order.total || 0);
        });

        Object.entries(ordersByDate).forEach(([date, summary]) => {
            salesReportBody.insertAdjacentHTML("beforeend", `
                <tr>
                    <td>${date}</td>
                    <td>${summary.total}</td>
                    <td>${summary.completed}</td>
                    <td>${summary.cancelled}</td>
                    <td><strong>₱${summary.sales.toFixed(2)}</strong></td>
                </tr>
            `);
        });
    }

    if (salesTransactionsBody) {
        salesTransactionsBody.innerHTML = savedOrders.length
            ? savedOrders.slice().reverse().map(order => {
                const date = order.createdAt
                    ? new Date(order.createdAt).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })
                    : "Current session";
                const products = order.items.map(item => `${item.quantity}x ${item.name}`).join(", ");
                const status = order.status || "Preparing";

                return `
                    <tr>
                        <td><strong>${order.id}</strong></td>
                        <td>${date}</td>
                        <td>${products}</td>
                        <td>${order.paymentMethod || "—"}</td>
                        <td><span class="status ${status.toLowerCase().replaceAll(" ", "-")}">${status}</span></td>
                        <td><strong>₱${Number(order.total || 0).toFixed(2)}</strong></td>
                    </tr>
                `;
            }).join("")
            : `<tr><td colspan="6">No transactions recorded yet.</td></tr>`;
    }
}

function exportSalesReport() {
    const orders = getOrdersForReport();
    const activeOrders = orders.filter(order =>
        !["Cancelled", "Rejected", "Refunded"].includes(order.status)
    );
    const totalSales = activeOrders.reduce((sum, order) => sum + Number(order.total || 0), 0);
    const cancelledOrders = orders.filter(order =>
        ["Cancelled", "Rejected"].includes(order.status)
    ).length;
    const averageOrder = orders.length ? totalSales / orders.length : 0;
    const escapeCsv = value => `"${String(value ?? "").replaceAll('"', '""')}"`;
    const formatDate = order => order.createdAt
        ? new Date(order.createdAt).toLocaleString("en-US")
        : "Current session";
    const rows = [
        [`Sales Report — ${document.getElementById("reportPeriod")?.value || "Today"}`],
        ["Generated", new Date().toLocaleString("en-US")],
        [],
        ["Summary"],
        ["Total Sales", totalSales.toFixed(2)],
        ["Total Orders", orders.length],
        ["Average Order", averageOrder.toFixed(2)],
        ["Cancelled Orders", cancelledOrders],
        [],
        ["Order ID", "Date", "Products", "Payment", "Status", "Total"]
    ];

    orders.slice().reverse().forEach(order => {
        rows.push([
            order.id,
            formatDate(order),
            order.items.map(item => `${item.quantity}x ${item.name}`).join(", "),
            order.paymentMethod || "",
            order.status || "Preparing",
            Number(order.total || 0).toFixed(2)
        ]);
    });

    const csv = rows.map(row => row.map(escapeCsv).join(",")).join("\r\n");
    const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `sales-report-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
}

document.getElementById("exportSalesReport")?.addEventListener("click", exportSalesReport);
document.getElementById("reportPeriod")?.addEventListener("change", updateSalesReports);

function updateDashboard() {
    const savedOrders = readStoredData("foodHubOrders");
    const orders = Array.isArray(savedOrders) ? savedOrders : [];
    const todayKey = new Date().toDateString();
    const todayOrders = orders.filter(order => order.createdAt && new Date(order.createdAt).toDateString() === todayKey);
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    const yesterdayOrders = orders.filter(order => order.createdAt && new Date(order.createdAt).toDateString() === yesterday.toDateString());
    const todaySales = todayOrders.filter(order => !["Cancelled", "Rejected", "Refunded"].includes(order.status)).reduce((sum, order) => sum + Number(order.total || 0), 0);
    const yesterdaySales = yesterdayOrders.filter(order => !["Cancelled", "Rejected", "Refunded"].includes(order.status)).reduce((sum, order) => sum + Number(order.total || 0), 0);
    const completedOrders = orders.filter(order => order.status === "Completed").length;
    const lowStock = document.querySelectorAll("#inventoryTableBody .stock.low").length;

    const todaySalesElement = document.getElementById("dashboardTodaySales");
    const completedElement = document.getElementById("dashboardCompletedOrders");
    const completionRateElement = document.getElementById("dashboardCompletionRate");
    const lowStockElement = document.getElementById("dashboardLowStock");
    const salesChangeElement = document.getElementById("dashboardSalesChange");
    const ordersChangeElement = document.getElementById("dashboardOrdersChange");
    const recentOrdersElement = document.getElementById("dashboardRecentOrders");
    const topProductsElement = document.getElementById("dashboardTopProducts");

    if (todaySalesElement) todaySalesElement.textContent = `₱${todaySales.toFixed(2)}`;
    if (salesChangeElement) salesChangeElement.textContent = getChangeLabel(todaySales, yesterdaySales);
    if (ordersChangeElement) ordersChangeElement.textContent = getChangeLabel(todayOrders.length, yesterdayOrders.length);
    if (completedElement) completedElement.textContent = completedOrders;
    if (completionRateElement) completionRateElement.textContent = orders.length
        ? `${((completedOrders / orders.length) * 100).toFixed(1)}% completion rate`
        : "No data yet";
    if (lowStockElement) lowStockElement.textContent = lowStock;

    if (recentOrdersElement) {
        recentOrdersElement.innerHTML = orders.slice(-5).reverse().map(order => `
            <tr>
                <td><strong>${order.id}</strong></td>
                <td>${order.deliveryChannel ? `${order.deliveryChannel} #${order.deliveryOrderNumber}` : order.table}</td>
                <td>${order.items.map(item => `${item.quantity}x ${item.name}`).join(", ")}</td>
                <td>₱${Number(order.total || 0).toFixed(2)}</td>
                <td>${order.paymentMethod || "—"}</td>
                <td><span class="status ${(order.status || "Preparing").toLowerCase().replaceAll(" ", "-")}">${order.status || "Preparing"}</span></td>
            </tr>
        `).join("");
    }

    if (topProductsElement) {
        const productTotals = {};
        orders.forEach(order => order.items.forEach(item => {
            productTotals[item.name] ||= { quantity: 0, sales: 0 };
            productTotals[item.name].quantity += item.quantity;
            productTotals[item.name].sales += item.price * item.quantity;
        }));

        const topProducts = Object.entries(productTotals).sort((a, b) => b[1].quantity - a[1].quantity).slice(0, 4);
        topProductsElement.innerHTML = topProducts.length ? topProducts.map(([name, data], index) => `
            <div class="rank-item">
                <div class="rank">${String(index + 1).padStart(2, "0")}</div>
                <div class="rank-image"><i class="fa-solid fa-bowl-food"></i></div>
                <div class="rank-info"><strong>${name}</strong><span>${data.quantity} sold</span></div>
                <strong>₱${data.sales.toFixed(2)}</strong>
            </div>
        `).join("") : `<p class="empty-order">No product sales yet.</p>`;
    }

    const salesBars = document.getElementById("dashboardSalesBars");

    if (salesBars) {
        const period = document.getElementById("dashboardPeriod")?.value || "This Week";
        const now = new Date();
        let buckets;

        if (period === "This Year") {
            buckets = Array.from({ length: 12 }, (_, month) => ({
                label: new Date(now.getFullYear(), month, 1).toLocaleDateString("en-US", { month: "short" }),
                isCurrent: month === now.getMonth(),
                matches: date => date.getFullYear() === now.getFullYear() && date.getMonth() === month
            }));
        } else if (period === "This Month") {
            const weekCount = Math.ceil(new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate() / 7);
            buckets = Array.from({ length: weekCount }, (_, week) => ({
                label: `Week ${week + 1}`,
                isCurrent: Math.floor((now.getDate() - 1) / 7) === week,
                matches: date => date.getFullYear() === now.getFullYear() &&
                    date.getMonth() === now.getMonth() &&
                    Math.floor((date.getDate() - 1) / 7) === week
            }));
        } else {
            const weekStart = new Date(now);
            weekStart.setHours(0, 0, 0, 0);
            weekStart.setDate(weekStart.getDate() - ((weekStart.getDay() + 6) % 7));
            buckets = Array.from({ length: 7 }, (_, day) => {
                const date = new Date(weekStart);
                date.setDate(date.getDate() + day);
                return {
                    label: date.toLocaleDateString("en-US", { weekday: "short" }),
                    isCurrent: date.toDateString() === now.toDateString(),
                    matches: orderDate => orderDate.toDateString() === date.toDateString()
                };
            });
        }

        const bucketSales = buckets.map(bucket => orders
            .filter(order => {
                const orderDate = new Date(order.createdAt);
                return !["Cancelled", "Rejected", "Refunded"].includes(order.status) &&
                    !Number.isNaN(orderDate.getTime()) &&
                    bucket.matches(orderDate);
            })
            .reduce((sum, order) => sum + Number(order.total || 0), 0));
        const maxSales = Math.max(...bucketSales, 1);

        salesBars.innerHTML = buckets.map((bucket, index) => `
            <div class="bar-container">
                <div class="bar${bucket.isCurrent ? " today" : ""}" style="height:${(bucketSales[index] / maxSales) * 90}%"></div>
                <span>${bucket.label}</span>
            </div>
        `).join("");

        const subtitle = document.getElementById("dashboardSalesSubtitle");
        if (subtitle) {
            subtitle.textContent = `Sales performance for ${period.toLowerCase()}`;
        }
    }
}

document.getElementById("dashboardPeriod")?.addEventListener("change", updateDashboard);

async function clearPastOrders() {
    const confirmed = confirm("Remove unconfirmed order history? Confirmed orders are retained for sales and inventory audit.");

    if (!confirmed) {
        return;
    }

    try {
        await window.posBackend.deleteOrders();
    } catch (error) {
        showPOSSyncMessage(`Could not remove orders: ${error.message}`, "error");
        return;
    }

    removeOrderHistoryFromView();

    writeStoredData("foodHubOrders", []);
    writeStoredData("foodHubOrderStatuses", {});
    writeStoredData("foodHubKitchenOrders", []);
    writeStoredData("foodHubOrderHistoryCleared", true);
    updateTotalOrders();
    updateSalesReports();
}

async function refreshAllOrders() {
    const refreshed = await refreshOrdersFromBackend();
    if (!refreshed) {
        showPOSSyncMessage("Could not refresh orders from the database.", "error");
    }
}

function removeOrderHistoryFromView() {
    document.getElementById("ordersTableBody")?.replaceChildren();
    document.getElementById("preparingKitchenOrders")?.replaceChildren();
    document.getElementById("servingKitchenOrders")?.replaceChildren();
    document.querySelectorAll("#dashboard table tbody tr").forEach(row => row.remove());
    document.querySelectorAll("#kitchen .kitchen-card").forEach(card => card.remove());
    Object.keys(pendingKitchenOrders).forEach(orderId => delete pendingKitchenOrders[orderId]);
    updateKitchenCounts();
}

function updateInventoryStats() {
    const inventoryTableBody = document.getElementById("inventoryTableBody");

    if (!inventoryTableBody) {
        return;
    }

    const rows = inventoryTableBody.querySelectorAll("tr.inventory-item-row");
    const totalItems = document.getElementById("inventoryTotalItems");
    const lowStock = document.getElementById("inventoryLowStockCount");
    const outOfStock = document.getElementById("inventoryOutOfStockCount");

    if (totalItems) {
        totalItems.textContent = rows.length;
    }

    if (lowStock) {
        lowStock.textContent = inventoryTableBody.querySelectorAll(".stock.low").length;
    }

    if (outOfStock) {
        outOfStock.textContent = inventoryTableBody.querySelectorAll(".stock.out").length;
    }

    updateInventoryNotifications(getInventoryData());
    updateDashboard();
}

function showPOSSyncMessage(message, type = "") {
    if (type === "error") {
        addAppNotification({
            title: "POS sync problem",
            message,
            target: "settings",
            type: "sync-error",
            key: `sync:${message}`
        });
    }

    const toast = document.getElementById("settingsSavedToast");

    if (!toast) {
        return;
    }

    toast.textContent = message;
    toast.classList.toggle("backend-error", type === "error");
    toast.classList.remove("hidden");

    window.clearTimeout(showPOSSyncMessage.timeout);
    showPOSSyncMessage.timeout = window.setTimeout(() => {
        toast.classList.add("hidden");
        toast.classList.remove("backend-error");
        toast.innerHTML = '<i class="fa-solid fa-circle-check"></i> Settings saved successfully';
    }, 7000);
}

function getInventoryData() {
    return Array.from(document.querySelectorAll("#inventoryTableBody tr.inventory-item-row")).map(row => ({
        databaseId: row.dataset.databaseId || null,
        name: row.cells[0]?.textContent.trim() || "",
        category: row.cells[1]?.textContent.trim() || "",
        stock: Number(row.cells[2]?.textContent) || 0,
        unit: row.cells[3]?.textContent.trim() || "",
        reorderLevel: Number.parseFloat(row.cells[4]?.textContent) || 0
    }));
}

function persistInventory() {
    const inventory = getInventoryData();
    writeStoredData("foodHubInventory", inventory);
}

function createInventoryRow(item) {
    const statusClass = item.stock === 0 ? "out" : item.stock <= item.reorderLevel ? "low" : "good";
    const statusLabel = item.stock === 0 ? "Out of Stock" : item.stock <= item.reorderLevel ? "Low Stock" : "In Stock";
    const row = document.createElement("tr");
    row.className = "inventory-item-row";

    row.innerHTML = `
        <td><strong>${item.name}</strong></td>
        <td>${item.category}</td>
        <td>${item.stock}</td>
        <td>${item.unit}</td>
        <td>${item.reorderLevel} ${item.unit}</td>
        <td><span class="stock ${statusClass}">${statusLabel}</span></td>
        <td>
            <button class="small-btn" type="button" onclick="editInventoryRow(this)">Edit</button>
            <button class="small-btn" type="button" onclick="removeInventoryRow(this)">Remove</button>
        </td>
    `;

    if (item.databaseId != null) {
        row.dataset.databaseId = item.databaseId;
    }

    return row;
}

async function restoreInventoryMovements() {
    const body = document.getElementById("inventoryMovementsBody");
    if (!body || !window.posBackend?.getInventoryMovements) return;

    try {
        const movements = await window.posBackend.getInventoryMovements();
        if (!Array.isArray(movements)) {
            throw new Error("The inventory movement response was invalid.");
        }

        body.replaceChildren();
        if (movements.length === 0) {
            const row = body.insertRow();
            const cell = row.insertCell();
            cell.colSpan = 8;
            cell.className = "empty-order";
            cell.textContent = "No inventory movements yet.";
            return;
        }

        movements.forEach(movement => {
            const change = Number(movement.quantity_change);
            const quantity = Number(movement.movement_quantity) || Math.abs(change);
            const unit = movement.unit || "";
            const row = body.insertRow();
            row.insertCell().textContent = movement.item_name || "Inventory item";

            const changeCell = row.insertCell();
            const isWaste = movement.movement_type === "waste";
            changeCell.className = isWaste
                ? "movement-decrease"
                : change >= 0 ? "movement-increase" : "movement-decrease";
            changeCell.textContent = isWaste
                ? `Waste ${quantity.toLocaleString()} ${unit}`.trim()
                : `${change >= 0 ? "+" : "-"}${quantity.toLocaleString()} ${unit}`.trim();

            row.insertCell().textContent = `${Number(movement.previous_stock).toLocaleString()} ${unit}`.trim();
            row.insertCell().textContent = `${Number(movement.new_stock).toLocaleString()} ${unit}`.trim();
            row.insertCell().textContent = movement.order_id == null
                ? "—"
                : `#${movement.order_id}`;
            row.insertCell().textContent = movement.staff_name || "Unknown";
            row.insertCell().textContent = String(movement.reason || "adjustment")
                .replaceAll("_", " ");

            const timestamp = new Date(movement.created_at);
            row.insertCell().textContent = Number.isNaN(timestamp.getTime())
                ? "Unknown date"
                : timestamp.toLocaleString();
        });
    } catch (error) {
        console.error("Could not load inventory movements:", error);
        showPOSSyncMessage(`Could not load inventory movements: ${error.message}`, "error");
    }
}

function updatePrepBatchOptions() {
    const inventory = getInventoryData().filter(item => item.databaseId != null);
    const output = document.getElementById("prepBatchOutput");
    const outputUnit = document.getElementById("prepBatchOutputUnit");

    if (output) {
        const selected = output.value;
        const preparedItems = inventory.filter(item =>
            String(item.category || "").toLowerCase() === "prepared"
        );
        output.replaceChildren();
        const placeholder = document.createElement("option");
        placeholder.value = "";
        placeholder.textContent = preparedItems.length
            ? "Select prepared item"
            : "No prepared inventory items";
        output.appendChild(placeholder);

        preparedItems.forEach(item => {
            const option = document.createElement("option");
            option.value = String(item.databaseId);
            option.textContent = item.name;
            option.dataset.unit = item.unit || "";
            output.appendChild(option);
        });

        if (preparedItems.some(item => String(item.databaseId) === selected)) {
            output.value = selected;
        }
    }

    if (outputUnit) {
        outputUnit.textContent = output?.selectedOptions[0]?.dataset.unit || "";
    }

    const inputContainer = document.getElementById("prepBatchInputs");
    if (inputContainer && !inputContainer.children.length && inventory.length) {
        addPrepBatchInputRow();
    }
}

function addPrepBatchInputRow() {
    const container = document.getElementById("prepBatchInputs");
    if (!container) return;

    const inventory = getInventoryData().filter(item => item.databaseId != null);
    const row = document.createElement("div");
    row.className = "prep-batch-input-row";

    const ingredientLabel = document.createElement("label");
    ingredientLabel.textContent = "Ingredient";
    const ingredientSelect = document.createElement("select");
    ingredientSelect.required = true;
    const placeholder = document.createElement("option");
    placeholder.value = "";
    placeholder.textContent = inventory.length ? "Select ingredient" : "No inventory items";
    ingredientSelect.appendChild(placeholder);
    inventory.forEach(item => {
        const option = document.createElement("option");
        option.value = String(item.databaseId);
        option.textContent = `${item.name} (${item.stock} ${item.unit})`;
        option.dataset.unit = item.unit || "";
        ingredientSelect.appendChild(option);
    });
    ingredientLabel.appendChild(ingredientSelect);

    const quantityLabel = document.createElement("label");
    quantityLabel.textContent = "Quantity used";
    const quantityInput = document.createElement("input");
    quantityInput.type = "number";
    quantityInput.min = "0.000001";
    quantityInput.step = "any";
    quantityInput.required = true;
    quantityLabel.appendChild(quantityInput);

    const unitLabel = document.createElement("label");
    unitLabel.textContent = "Unit";
    const unitInput = document.createElement("input");
    unitInput.type = "text";
    unitInput.required = true;
    unitInput.setAttribute("aria-label", "Ingredient quantity unit");
    unitLabel.appendChild(unitInput);

    const removeButton = document.createElement("button");
    removeButton.type = "button";
    removeButton.className = "small-btn";
    removeButton.textContent = "Remove";
    removeButton.addEventListener("click", () => row.remove());

    ingredientSelect.addEventListener("change", () => {
        unitInput.value =
            ingredientSelect.selectedOptions[0]?.dataset.unit || "";
    });

    row.append(ingredientLabel, quantityLabel, unitLabel, removeButton);
    container.appendChild(row);
}

async function submitPrepBatch(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const submitButton = document.getElementById("submitPrepBatch");
    const output = document.getElementById("prepBatchOutput");
    const outputUnit = output?.selectedOptions[0]?.dataset.unit || "";
    const inputs = Array.from(
        document.querySelectorAll("#prepBatchInputs .prep-batch-input-row")
    ).map(row => ({
        inventory_id: row.querySelector("select")?.value,
        quantity: row.querySelector('input[type="number"]')?.value,
        unit: row.querySelector('input[type="text"]')?.value.trim()
    }));

    if (!output?.value || !inputs.length || inputs.some(item =>
        !item.inventory_id || !item.quantity || !item.unit ||
        item.inventory_id === output.value
    )) {
        setMovementMessage(
            "prepBatchMessage",
            "Select the prepared output and enter every raw ingredient used. The output cannot also be a raw input.",
            "error"
        );
        return;
    }

    if (!window.posBackend?.recordPrepBatch) {
        setMovementMessage(
            "prepBatchMessage",
            "The shared inventory database is unavailable. The batch was not recorded.",
            "error"
        );
        return;
    }

    const batchPayload = {
        staff_id: Number(document.getElementById("prepBatchStaff").value),
        output_inventory_id: Number(output.value),
        output_quantity: document.getElementById("prepBatchOutputQuantity").value,
        output_unit: outputUnit,
        inputs,
        notes: document.getElementById("prepBatchNotes").value.trim()
    };
    batchPayload.request_key = getIdempotencyKey(
        "foodHubPendingPrepBatch",
        batchPayload
    );

    submitButton.disabled = true;
    try {
        const result = await window.posBackend.recordPrepBatch(batchPayload);
        const inventoryRefreshed = await restoreInventory();
        if (!inventoryRefreshed) {
            showPOSSyncMessage(
                "The prep batch was recorded, but the inventory display could not refresh.",
                "error"
            );
        }
        form.reset();
        document.getElementById("prepBatchInputs").replaceChildren();
        addPrepBatchInputRow();
        updatePrepBatchOptions();
        writeStoredData("foodHubPendingPrepBatch", null);
        setMovementMessage(
            "prepBatchMessage",
            `Prep batch ${result.prep_batch_id} recorded; stock balances have been updated.`
        );
    } catch (error) {
        const shortages = error.data?.shortages;
        const shortageMessage = Array.isArray(shortages)
            ? shortages.map(item =>
                `${item.item_name}: need ${item.required} ${item.unit}, have ${item.available} ${item.unit}`
            ).join("; ")
            : "";
        setMovementMessage(
            "prepBatchMessage",
            [error.message, shortageMessage].filter(Boolean).join(" "),
            "error"
        );
    } finally {
        submitButton.disabled = false;
    }
}

async function restoreInventory() {
    const inventoryEditor = document.getElementById("inventoryEditorModal");
    if (inventoryEditor && !inventoryEditor.classList.contains("hidden")) {
        return false;
    }

    const inventoryLoaded = await loadRelationalInventory();
    if (inventoryEditor && !inventoryEditor.classList.contains("hidden")) {
        return inventoryLoaded;
    }

    const storedInventory = readStoredData("foodHubInventory");
    const inventoryTableBody = document.getElementById("inventoryTableBody");

    if (!inventoryTableBody) {
        return inventoryLoaded;
    }

    inventoryTableBody.innerHTML = "";
    const savedItems = Array.isArray(storedInventory) ? storedInventory : [];
    const groupedIngredients = new Map();

    savedItems.forEach(item => {
        if (!groupedIngredients.has(item.category)) {
            groupedIngredients.set(item.category, []);
        }

        groupedIngredients.get(item.category).push(item);
    });

    groupedIngredients.forEach((items, category) => {
        const categoryRow = document.createElement("tr");
        categoryRow.className = "inventory-category-row";
        categoryRow.innerHTML = `<td colspan="7">${category}</td>`;
        inventoryTableBody.appendChild(categoryRow);
        items.forEach(item => inventoryTableBody.appendChild(createInventoryRow(item)));
    });

    writeStoredData("foodHubInventory", savedItems);
    updatePrepBatchOptions();
    updateInventoryStats();
    await restoreInventoryMovements();
    return inventoryLoaded;
}

function openInventoryEditor() {
    editingInventoryRow = null;
    document.getElementById("inventoryEditorTitle").textContent = "Add Inventory Item";
    document.getElementById("inventoryNameInput").value = "";
    document.getElementById("inventoryCategoryInput").value = "";
    document.getElementById("inventoryStockInput").value = "";
    document.getElementById("inventoryUnitInput").value = "";
    document.getElementById("inventoryReorderInput").value = "";
    document.querySelector('#inventoryEditorModal .primary-btn').textContent = "Add Item";

    const modal = document.getElementById("inventoryEditorModal");
    modal.classList.remove("hidden");
    modal.setAttribute("aria-hidden", "false");
}

function editInventoryRow(button) {
    const row = button.closest("tr");

    if (!row) {
        return;
    }

    editingInventoryRow = row;
    document.getElementById("inventoryEditorTitle").textContent = "Edit Inventory Item";
    document.getElementById("inventoryNameInput").value = row.cells[0].textContent.trim();
    document.getElementById("inventoryCategoryInput").value = row.cells[1].textContent.trim();
    document.getElementById("inventoryStockInput").value = row.cells[2].textContent.trim();
    document.getElementById("inventoryUnitInput").value = row.cells[3].textContent.trim();
    document.getElementById("inventoryReorderInput").value = Number.parseFloat(row.cells[4].textContent) || 0;
    document.querySelector('#inventoryEditorModal .primary-btn').textContent = "Save Changes";

    const modal = document.getElementById("inventoryEditorModal");
    modal.classList.remove("hidden");
    modal.setAttribute("aria-hidden", "false");
}

function closeInventoryEditor() {
    const modal = document.getElementById("inventoryEditorModal");

    if (modal) {
        modal.classList.add("hidden");
        modal.setAttribute("aria-hidden", "true");
    }

    editingInventoryRow = null;
}

async function saveInventoryItem() {
    const name = document.getElementById("inventoryNameInput").value.trim();
    const category = document.getElementById("inventoryCategoryInput").value.trim();
    const stock = Number(document.getElementById("inventoryStockInput").value);
    const unit = document.getElementById("inventoryUnitInput").value.trim();
    const reorderLevel = Number(document.getElementById("inventoryReorderInput").value);

    if (!name || !category || !unit || !Number.isFinite(stock) || stock < 0 || !Number.isFinite(reorderLevel) || reorderLevel < 0) {
        alert("Enter the ingredient, category, stock, unit, and reorder level.");
        return;
    }

    const inventoryItem = {
        databaseId: editingInventoryRow?.dataset.databaseId || null,
        name,
        category,
        stock,
        unit,
        reorderLevel
    };

    const saveButton = document.querySelector("#inventoryEditorModal .primary-btn");
    if (saveButton?.disabled) return;

    if (saveButton) saveButton.disabled = true;
    try {
        const savedItem = await saveInventoryItemToBackend(inventoryItem);
        const replacementRow = createInventoryRow(savedItem);

        if (editingInventoryRow) {
            editingInventoryRow.replaceWith(replacementRow);
        } else {
            document.getElementById("inventoryTableBody")?.appendChild(replacementRow);
        }

        persistInventory();
        updateInventoryStats();
        closeInventoryEditor();
        showPOSSyncMessage("Inventory item saved successfully.");
    } catch (error) {
        showPOSSyncMessage(`Could not save inventory item: ${error.message}`, "error");
    } finally {
        if (saveButton) saveButton.disabled = false;
    }
}

async function removeInventoryRow(button) {
    const row = button.closest("tr");

    if (row && confirm(`Remove ${row.cells[0].textContent.trim()} from inventory?`)) {
        try {
            if (row.dataset.databaseId) {
                await window.posBackend.deleteInventory(row.dataset.databaseId);
            }
        } catch (error) {
            showPOSSyncMessage(`Could not remove inventory item: ${error.message}`, "error");
            return;
        }

        row.remove();
        const previousRow = row.previousElementSibling;
        if (previousRow?.classList.contains("inventory-category-row") &&
            !previousRow.nextElementSibling?.classList.contains("inventory-item-row")) {
            previousRow.remove();
        }
        persistInventory();
        updateInventoryStats();
    }
}

async function removeAllInventoryItems() {
    if (!confirm("Remove all inventory items? Products and Orders will not be affected.")) {
        return;
    }

    const databaseIds = Array.from(
        document.querySelectorAll("#inventoryTableBody tr.inventory-item-row[data-database-id]")
    ).map(row => row.dataset.databaseId);

    try {
        await Promise.all(databaseIds.map(id => window.posBackend.deleteInventory(id)));
    } catch (error) {
        showPOSSyncMessage(`Could not remove all inventory items: ${error.message}`, "error");
        return;
    }

    document.getElementById("inventoryTableBody")?.replaceChildren();
    persistInventory();
    updateInventoryStats();
}

function productDraftMatchesEditor(draft, card, isNew) {
    if (!draft || (draft.mode === "new") !== isNew) {
        return false;
    }

    return isNew
        ? true
        : productsMatch(draft, {
            databaseId: card?.dataset.databaseId || null,
            name: card?.dataset.productName || ""
        });
}

function applyProductEditorDraft(card, isNew) {
    const draft = readStoredData(productEditorDraftKey);
    if (!productDraftMatchesEditor(draft, card, isNew)) {
        return false;
    }

    document.getElementById("productNameInput").value = draft.name || "";
    document.getElementById("productPriceInput").value = draft.price ?? "";
    document.getElementById("productCategoryInput").value = draft.category || "Lomi";
    document.getElementById("productDescriptionInput").value = draft.description || "";
    document.getElementById("productRecipeInput").value = draft.recipeText || "";
    document.getElementById("productAvailableInput").checked = draft.available !== false;
    editingProductImage = draft.image || "";
    editingProductImagePromise = Promise.resolve(editingProductImage);
    return true;
}

function persistProductEditorDraft() {
    const modal = document.getElementById("productEditorModal");
    if (!modal || modal.classList.contains("hidden") || productSaveInProgress) {
        return;
    }

    writeStoredData(productEditorDraftKey, {
        mode: editingProductCard ? "edit" : "new",
        databaseId: editingProductCard?.dataset.databaseId || null,
        originalName: editingProductCard?.dataset.productName || "",
        name: document.getElementById("productNameInput").value,
        price: document.getElementById("productPriceInput").value,
        category: document.getElementById("productCategoryInput").value,
        description: document.getElementById("productDescriptionInput").value,
        recipeText: document.getElementById("productRecipeInput").value,
        available: document.getElementById("productAvailableInput").checked,
        image: editingProductImage ||
            editingProductCard?.querySelector(".food-picture img")?.src ||
            ""
    });
}

function restoreProductEditorDraft() {
    const modal = document.getElementById("productEditorModal");
    if (!modal || !modal.classList.contains("hidden")) {
        return;
    }

    const draft = readStoredData(productEditorDraftKey);
    if (!draft) {
        return;
    }

    if (draft.mode === "new") {
        openNewProductEditor();
        return;
    }

    const card = Array.from(
        document.querySelectorAll(".product-management .product-card")
    ).find(productCard => productDraftMatchesEditor(draft, productCard, false));

    if (!card) {
        showPOSSyncMessage(
            "An unsaved product edit is being kept on this device, but its product is not loaded yet.",
            "error"
        );
        return;
    }

    openProductEditor(card.querySelector(".edit-product"));
}

function openProductEditor(button) {
    const card = button.closest(".product-card");

    if (!card) {
        return;
    }

    const draft = readStoredData(productEditorDraftKey);
    if (draft && !productDraftMatchesEditor(draft, card, false)) {
        showPOSSyncMessage(
            "Finish or cancel the saved product draft before editing another product.",
            "error"
        );
        return;
    }

    editingProductCard = card;
    editingProductImage = card.querySelector(".food-picture img")?.src || "";
    editingProductImagePromise = Promise.resolve(editingProductImage);
    document.getElementById("productNameInput").value = card.dataset.productName || "";
    document.getElementById("productPriceInput").value = card.querySelector(".food-bottom strong")?.textContent.replace("₱", "") || "";
    const categorySelect = document.getElementById("productCategoryInput");
    const currentCategory = card.dataset.productCategory ||
        card.querySelector(".product-category")?.textContent.trim() ||
        "Lomi";
    const categoryOption = Array.from(categorySelect.options)
        .find(option => option.value.toLowerCase() === currentCategory.toLowerCase());
    categorySelect.value = categoryOption?.value || "Lomi";
    document.getElementById("productDescriptionInput").value = card.querySelector(".food-info p")?.textContent || "";
    document.getElementById("productRecipeInput").value = formatProductRecipe(card.recipe || {});
    document.getElementById("productAvailableInput").checked = card.dataset.productAvailable !== "false";
    document.getElementById("productImageInput").value = "";
    document.getElementById("productEditorTitle").textContent = "Edit Product";
    applyProductEditorDraft(card, false);

    const modal = document.getElementById("productEditorModal");
    modal.classList.remove("hidden");
    modal.setAttribute("aria-hidden", "false");
}

function openNewProductEditor() {
    const draft = readStoredData(productEditorDraftKey);
    if (draft && !productDraftMatchesEditor(draft, null, true)) {
        showPOSSyncMessage(
            "Finish or cancel the saved product draft before adding another product.",
            "error"
        );
        return;
    }

    editingProductCard = null;
    editingProductImage = "";
    editingProductImagePromise = Promise.resolve("");
    document.getElementById("productNameInput").value = "";
    document.getElementById("productPriceInput").value = "";
    document.getElementById("productCategoryInput").value = "Lomi";
    document.getElementById("productDescriptionInput").value = "";
    document.getElementById("productRecipeInput").value = "";
    document.getElementById("productAvailableInput").checked = true;
    document.getElementById("productImageInput").value = "";
    document.getElementById("productEditorTitle").textContent = "Add Product";
    applyProductEditorDraft(null, true);

    const modal = document.getElementById("productEditorModal");
    modal.classList.remove("hidden");
    modal.setAttribute("aria-hidden", "false");
}

function formatProductRecipe(recipe) {
    const inventoryByKey = new Map(getInventoryData().map(item => [
        normalizeInventoryItemKey(item.name),
        item
    ]));

    return Object.entries(recipe)
        .map(([itemKey, amount]) => {
            const inventoryItem = inventoryByKey.get(itemKey);
            const itemName = inventoryItem?.name || itemKey.replaceAll("_", " ");
            const quantity = typeof amount === "object" && amount !== null
                ? amount.quantity
                : amount;
            const unit = typeof amount === "object" && amount !== null
                ? amount.unit
                : inventoryItem?.unit;

            return `${itemName}: ${quantity}${unit ? ` ${unit}` : ""}`;
        })
        .join("\n");
}

function parseProductRecipe(value) {
    const recipe = {};
    const inventoryByKey = new Map(getInventoryData().map(item => [
        normalizeInventoryItemKey(item.name),
        item
    ]));

    for (const [index, rawLine] of value.split(/\r?\n/).entries()) {
        const line = rawLine.trim();

        if (!line) {
            continue;
        }

        const separatorIndex = line.lastIndexOf(":");

        if (separatorIndex < 1) {
            throw new Error(`Line ${index + 1} must use the format ingredient name: amount.`);
        }

        const itemName = line.slice(0, separatorIndex).trim();
        const itemKey = normalizeInventoryItemKey(itemName);
        const quantityMatch = line.slice(separatorIndex + 1).trim()
            .match(/^([0-9]+(?:\.[0-9]+)?)\s*([a-zA-Z]+)?$/);
        const amount = Number(quantityMatch?.[1]);

        if (!itemKey || !Number.isFinite(amount) || amount <= 0) {
            throw new Error(`Line ${index + 1} needs an ingredient name and an amount greater than zero.`);
        }

        const inventoryItem = inventoryByKey.get(itemKey);
        if (!inventoryItem) {
            throw new Error(`"${itemName}" is not in Inventory. Add the ingredient there first.`);
        }

        const unit = quantityMatch?.[2] || inventoryItem.unit;
        if (!unit) {
            throw new Error(`Set a unit for "${inventoryItem.name}" in Inventory or include one in the recipe.`);
        }
        if (recipe[itemKey]) {
            throw new Error(`Use only one recipe line for "${inventoryItem.name}".`);
        }

        recipe[itemKey] = { quantity: amount, unit };
    }

    if (Object.keys(recipe).length === 0) {
        throw new Error("Add at least one inventory ingredient to the product recipe.");
    }

    return recipe;
}

function closeProductEditor() {
    if (productSaveInProgress) {
        return;
    }

    const draft = readStoredData(productEditorDraftKey);
    if (productDraftMatchesEditor(draft, editingProductCard, !editingProductCard)) {
        localStorage.removeItem(productEditorDraftKey);
    }

    const modal = document.getElementById("productEditorModal");

    if (modal) {
        modal.classList.add("hidden");
        modal.setAttribute("aria-hidden", "true");
    }

    editingProductCard = null;
    editingProductImage = "";
    editingProductImagePromise = Promise.resolve("");
}

const productImageInput = document.getElementById("productImageInput");
if (productImageInput) {
    productImageInput.addEventListener("change", function () {
        const file = this.files[0];

        if (!file) {
            return;
        }

        editingProductImagePromise = new Promise(resolve => {
            const reader = new FileReader();
            reader.onload = event => {
                editingProductImage = event.target.result;
                persistProductEditorDraft();
                resolve(editingProductImage);
            };
            reader.onerror = () => resolve(editingProductImage);
            reader.readAsDataURL(file);
        });
    });
}

document.getElementById("productEditorModal")?.addEventListener(
    "input",
    persistProductEditorDraft
);
document.getElementById("productEditorModal")?.addEventListener(
    "change",
    persistProductEditorDraft
);

function updatePosProductCard(oldName, newName, price, available, image, category) {
    document.querySelectorAll("#pos .food-card").forEach(card => {
        const productName = card.querySelector("h3")?.textContent.trim();

        if (productName === oldName) {
            card.querySelector("h3").textContent = newName;
            card.querySelector(".food-bottom strong").textContent = `₱${price.toFixed(2)}`;
            card.dataset.productCategory = category;
            if (image) {
                card.querySelector(".food-picture").innerHTML = `<img src="${image}" alt="${newName}">`;
            }
            attachProductImageFallback(card, category || "Lomi");
            card.setAttribute("onclick", `addItem(${JSON.stringify(newName)}, ${price})`);
            card.classList.toggle("product-unavailable", !available);
            card.setAttribute("aria-disabled", String(!available));
        }
    });
}

async function saveProductChanges() {
    if (productSaveInProgress) {
        return;
    }

    const cardBeingEdited = editingProductCard;
    const saveButton = document.querySelector("#productEditorModal .payment-modal-actions .primary-btn");
    const saveButtonLabel = saveButton?.textContent;
    productSaveInProgress = true;
    if (saveButton) {
        saveButton.disabled = true;
        saveButton.textContent = "Saving...";
    }

    try {
        const oldName = cardBeingEdited?.dataset.productName || "";
        const name = document.getElementById("productNameInput").value.trim();
        const price = Number(document.getElementById("productPriceInput").value);
        const selectedCategory = document.getElementById("productCategoryInput").value;
        const originalCategory = cardBeingEdited?.dataset.productCategory ||
            cardBeingEdited?.querySelector(".product-category")?.textContent.trim() ||
            "";
        const category = selectedCategory || originalCategory || "Lomi";
        const image = await editingProductImagePromise;
        const description = document.getElementById("productDescriptionInput").value.trim();
        const available = document.getElementById("productAvailableInput").checked;
        let recipe;

        if (!name || !Number.isFinite(price) || price < 0) {
            alert("Enter a product name and a valid price.");
            return;
        }

        try {
            const recipeInput = document.getElementById("productRecipeInput").value;
            const originalRecipe = cardBeingEdited?.recipe || {};
            recipe = cardBeingEdited &&
                recipeInput.trim() === formatProductRecipe(originalRecipe).trim()
                ? originalRecipe
                : parseProductRecipe(recipeInput);
        } catch (error) {
            alert(error.message);
            return;
        }

        const product = {
            databaseId: cardBeingEdited?.dataset.databaseId || null,
            originalName: oldName,
            name,
            price,
            category,
            description,
            available,
            image: image || cardBeingEdited?.querySelector(".food-picture img")?.src || "",
            recipe
        };
        if (!saveProductLocally(product)) {
            showPOSSyncMessage(
                "Could not save this product in browser storage. The edit is still open; free browser storage and try again.",
                "error"
            );
            return;
        }

        if (!cardBeingEdited) {
            const productCard = createProductCard(
                name,
                price,
                category,
                description,
                available,
                image,
                recipe
            );
            if (product.databaseId != null) {
                productCard.dataset.databaseId = product.databaseId;
            }
            let categoryGrid = Array.from(document.querySelectorAll(".product-category-group")).find(group =>
                group.querySelector("h2")?.textContent.toLowerCase() === category.toLowerCase()
            )?.querySelector(".product-category-grid");

            if (!categoryGrid) {
                const categoryGroup = document.createElement("section");
                categoryGroup.className = "product-category-group";
                categoryGroup.innerHTML = `<h2>${category}</h2><div class="product-category-grid"></div>`;
                document.querySelector(".product-management")?.appendChild(categoryGroup);
                categoryGrid = categoryGroup.querySelector(".product-category-grid");
            }

            categoryGrid?.appendChild(productCard);
            const posCard = createPosProductCard(name, price, category, description, available, image);
            if (product.databaseId != null) {
                posCard.dataset.databaseId = product.databaseId;
            }
            document.querySelector("#pos .food-grid")?.appendChild(posCard);
            productAvailability[name] = available;
        } else {
            cardBeingEdited.dataset.productName = name;
            cardBeingEdited.dataset.productCategory = category;
            cardBeingEdited.dataset.productAvailable = String(available);
            if (product.databaseId != null) {
                cardBeingEdited.dataset.databaseId = product.databaseId;
            }
            cardBeingEdited.recipe = recipe;
            cardBeingEdited.querySelector(".product-category").textContent = category.toUpperCase();
            cardBeingEdited.querySelector(".food-info h3").textContent = name;
            cardBeingEdited.querySelector(".food-info p").textContent = description;
            cardBeingEdited.querySelector(".food-bottom strong").textContent = `₱${price.toFixed(2)}`;
            if (image) {
                cardBeingEdited.querySelector(".food-picture").innerHTML = `<img src="${image}" alt="${name}">`;
            }
            attachProductImageFallback(cardBeingEdited, category);

            const availabilityLabel = cardBeingEdited.querySelector(".product-availability");
            availabilityLabel.textContent = available ? "Available" : "Not available";
            availabilityLabel.classList.toggle("available", available);
            availabilityLabel.classList.toggle("unavailable", !available);

            delete productAvailability[oldName];
            productAvailability[name] = available;

            const currentCategoryGroup = cardBeingEdited.closest(".product-category-group");
            const targetCategoryGroup = Array.from(document.querySelectorAll(".product-category-group")).find(group =>
                group.querySelector("h2")?.textContent.toLowerCase() === category.toLowerCase()
            );

            if (currentCategoryGroup && targetCategoryGroup && currentCategoryGroup !== targetCategoryGroup) {
                targetCategoryGroup.querySelector(".product-category-grid")?.appendChild(cardBeingEdited);

                if (!currentCategoryGroup.querySelector(".product-card")) {
                    currentCategoryGroup.remove();
                }
            }

            updatePosProductCard(oldName, name, price, available, image, category);
        }

        persistProducts();
        showPOSSyncMessage("Product saved on this device. Syncing to the shared database.");
        productSaveInProgress = false;
        if (saveButton) {
            saveButton.disabled = false;
            saveButton.textContent = saveButtonLabel;
        }
        closeProductEditor();
        void retryPendingProductSync(true);
    } finally {
        productSaveInProgress = false;
        if (saveButton) {
            saveButton.disabled = false;
            saveButton.textContent = saveButtonLabel;
        }
    }
}

function createProductCard(name, price, category, description, available, image, recipe = {}) {
    const card = document.createElement("div");
    card.className = "food-card product-card";
    card.dataset.productName = name;
    card.dataset.productCategory = category;
    card.dataset.productAvailable = String(available);
    card.recipe = recipe;
    card.innerHTML = `
        <div class="food-picture">${image ? `<img src="${image}" alt="${name}">` : "<i class=\"fa-solid fa-bowl-food\"></i>"}</div>
        <div class="food-info">
            <span class="product-category">${category.toUpperCase()}</span>
            <span class="product-availability ${available ? "available" : "unavailable"}">${available ? "Available" : "Not available"}</span>
            <h3>${name}</h3>
            <p>${description}</p>
            <div class="food-bottom">
                <strong>₱${price.toFixed(2)}</strong>
                <button class="edit-product" type="button" aria-label="Edit ${name}"><i class="fa-solid fa-pen"></i></button>
            </div>
        </div>
    `;
    attachProductImageFallback(card, category);
    card.querySelector(".edit-product").addEventListener("click", () => openProductEditor(card.querySelector(".edit-product")));
    return card;
}

function createPosProductCard(name, price, category, description, available, image) {
    const card = document.createElement("div");
    card.className = `food-card${available ? "" : " product-unavailable"}`;
    card.dataset.productCategory = category;
    card.setAttribute("aria-disabled", String(!available));
    card.innerHTML = `
        <div class="food-picture">${image ? `<img src="${image}" alt="${name}">` : "<i class=\"fa-solid fa-bowl-food\"></i>"}</div>
        <div class="food-info">
            <h3>${name}</h3>
            <p>${description}</p>
            <div class="food-bottom"><strong>₱${price.toFixed(2)}</strong><button type="button">+</button></div>
        </div>
    `;
    attachProductImageFallback(card, category);
    card.addEventListener("click", () => addItem(name, price));
    return card;
}

function getCurrentOrderTypeLabel() {
    const activeButton = document.querySelector(".type-btn.active");
    const activeType = activeButton?.dataset.orderType || "dinein";

    if (activeType === "delivery") {
        return `Delivery (${selectedDeliveryChannel})`;
    }

    return activeButton?.textContent.trim() || "Dine-in";
}

function updateDeliveryChannelVisibility() {
    const deliveryWrap = document.getElementById("deliveryChannelWrap");
    const deliveryChannelSelect = document.getElementById("deliveryChannelSelect");
    const tableSelect = document.querySelector(".table-select");
    const activeType = document.querySelector(".type-btn.active")?.dataset.orderType;

    const foodpandaEnabled = document.querySelector('input[data-setting="foodpanda"]')?.checked !== false;
    const grabEnabled = document.querySelector('input[data-setting="grabfood"]')?.checked !== false;

    const isDelivery = activeType === "delivery";

    if (deliveryWrap) {
        deliveryWrap.classList.toggle("hidden", !isDelivery);
    }
    if (tableSelect) {
        tableSelect.classList.toggle("hidden", isDelivery);
    }

    if (deliveryChannelSelect && isDelivery) {
        const grabOption = deliveryChannelSelect.querySelector('option[value="Grab"]');
        const foodpandaOption = deliveryChannelSelect.querySelector('option[value="Foodpanda"]');

        if (grabOption) grabOption.disabled = !grabEnabled;
        if (foodpandaOption) foodpandaOption.disabled = !foodpandaEnabled;

        if (deliveryChannelSelect.selectedOptions[0]?.disabled) {
            const firstEnabledOption = Array.from(deliveryChannelSelect.options).find(option => !option.disabled);

            if (firstEnabledOption) {
                deliveryChannelSelect.value = firstEnabledOption.value;
            }
        }

        selectedDeliveryChannel = deliveryChannelSelect.value || "Grab";
    }

    const deliveryOrderNumber = document.getElementById("deliveryOrderNumber");
    if (deliveryOrderNumber) {
        deliveryOrderNumber.required = isDelivery;
    }

    const deliveryFeeInput = document.getElementById("deliveryFeeInput");
    if (deliveryFeeInput) {
        deliveryFeeInput.disabled = !isDelivery;
    }

    updateTotal();
}

function getDeliveryFee() {
    const isDelivery = document.querySelector(".type-btn.active")?.dataset.orderType === "delivery";

    if (!isDelivery) {
        return null;
    }

    const value = Number(document.getElementById("deliveryFeeInput")?.value || 0);
    return Number.isFinite(value) && value >= 0 ? value : 0;
}

function updateCurrentOrderNumber() {
    const currentOrderNumber = document.getElementById("currentOrderNumber");

    if (currentOrderNumber) {
        currentOrderNumber.textContent = `#${nextOrderNumber}`;
    }
}

updateCurrentOrderNumber();


function addItem(name, price) {

    if (productAvailability[name] === false) {
        alert(`${name} is currently not available.`);
        return;
    }

    const product = getProductData().find(item => item.name === name);
    const existingItem = cart.find(item => item.name === name);

    if (existingItem) {
        existingItem.quantity++;
    } else {
        cart.push({
            name: name,
            price: price,
            quantity: 1,
            databaseId: product?.databaseId || null
        });
    }

    renderCart();
}


function removeItem(index) {

    cart.splice(index, 1);

    renderCart();
}


function increaseQuantity(index) {

    cart[index].quantity++;

    renderCart();
}


function decreaseQuantity(index) {

    if (cart[index].quantity > 1) {

        cart[index].quantity--;

    } else {

        cart.splice(index, 1);

    }

    renderCart();
}


function renderCart() {

    const orderItems = document.getElementById("orderItems");

    if (cart.length === 0) {

        orderItems.innerHTML = `
            <div class="empty-order">
                <i class="fa-solid fa-cart-shopping"></i>
                <h3>No items yet</h3>
                <p>Select products to add them to the order.</p>
            </div>
        `;

        updateTotal();

        return;
    }


    orderItems.innerHTML = "";

    cart.forEach((item, index) => {

        const itemTotal = item.price * item.quantity;

        const div = document.createElement("div");

        div.className = "order-item";

        div.innerHTML = `

            <div class="order-item-info">

                <strong>${item.name}</strong>

                <span>₱${item.price.toFixed(2)} each</span>

            </div>


            <div class="quantity">

                <button onclick="decreaseQuantity(${index})">
                    -
                </button>

                <span>${item.quantity}</span>

                <button onclick="increaseQuantity(${index})">
                    +
                </button>

            </div>


            <div class="item-price">
                ₱${itemTotal.toFixed(2)}
            </div>


            <button
                onclick="removeItem(${index})"
                style="
                    border:none;
                    background:none;
                    color:#df5b5b;
                    cursor:pointer;
                "
            >
                <i class="fa-solid fa-trash"></i>
            </button>

        `;

        orderItems.appendChild(div);

    });

    updateTotal();
}


function updateTotal() {

    let subtotal = 0;

    cart.forEach(item => {

        subtotal += item.price * item.quantity;

    });

    const deliveryFee = getDeliveryFee() || 0;

    document.getElementById("subtotal").textContent =
        `₱${subtotal.toFixed(2)}`;

    document.getElementById("total").textContent =
        `₱${(subtotal + deliveryFee).toFixed(2)}`;
}


function clearOrder() {

    if (cart.length === 0) {
        return;
    }

    const confirmClear = confirm(
        "Are you sure you want to clear this order?"
    );

    if (confirmClear) {

        cart = [];

        renderCart();

    }
}


function openPaymentModal() {
    if (cart.length === 0) {
        alert("Please add items to the order first.");
        return;
    }

    const activeType = document.querySelector(".type-btn.active")?.dataset.orderType;
    const deliveryOrderNumber = document.getElementById("deliveryOrderNumber");

    if (activeType === "delivery" && !deliveryOrderNumber?.value.trim()) {
        alert(`Enter the ${selectedDeliveryChannel} order number first.`);
        deliveryOrderNumber?.focus();
        return;
    }

    const modal = document.getElementById("paymentModal");

    if (!modal) {
        return;
    }

    modal.classList.remove("hidden");
    modal.setAttribute("aria-hidden", "false");
}


function closePaymentModal() {
    const modal = document.getElementById("paymentModal");

    if (!modal) {
        return;
    }

    modal.classList.add("hidden");
    modal.setAttribute("aria-hidden", "true");
    if (editingConfirmedOrder) {
        editingConfirmedOrder = null;
        cart = [];
        renderCart();
        document.getElementById("confirmPaymentBtn").textContent =
            "Confirm Order & Payment";
    }
    document.querySelector(".payment-options").hidden = false;
}


function generateReceiptHtml(order) {
    const subtotal = order.items.reduce((sum, item) => sum + item.price * item.quantity, 0);
    const itemRows = order.items.map(item => `
        <div class="receipt-row">
            <span>${item.quantity}x ${item.name}</span>
            <strong>₱${(item.price * item.quantity).toFixed(2)}</strong>
        </div>
    `).join("");

    return `
        <div class="receipt-header">
            <h4>Edwin's Lomi House</h4>
            <small>Restaurant POS</small>
        </div>

        <div class="receipt-meta">
            <span>Order: ${order.id}</span>
            <span>${order.type}</span>
            ${order.deliveryChannel ? `<span>${order.deliveryChannel}</span>` : ""}
            ${order.deliveryOrderNumber ? `<span>App Order #: ${order.deliveryOrderNumber}</span>` : ""}
            <span>${order.table}</span>
            <span>${new Date().toLocaleString()}</span>
        </div>

        <div class="receipt-items">
            ${itemRows}
        </div>

        <div class="receipt-total">
            <span>Payment</span>
            <strong>${order.paymentMethod}</strong>
        </div>

        ${order.deliveryFee != null ? `
            <div class="receipt-total">
                <span>Delivery Fee</span>
                <strong>₱${Number(order.deliveryFee).toFixed(2)}</strong>
            </div>
        ` : ""}

        <div class="receipt-total grand-total">
            <span>Total</span>
            <strong>₱${Number(order.total || subtotal).toFixed(2)}</strong>
        </div>
    `;
}

function openReceiptModal(order) {
    const receiptContent = document.getElementById("receiptContent");

    if (!receiptContent) {
        return;
    }

    receiptContent.innerHTML = generateReceiptHtml(order);

    const receiptModal = document.getElementById("receiptModal");
    if (receiptModal) {
        receiptModal.classList.remove("hidden");
        receiptModal.setAttribute("aria-hidden", "false");
    }
}

function closeReceiptModal() {
    const receiptModal = document.getElementById("receiptModal");

    if (receiptModal) {
        receiptModal.classList.add("hidden");
        receiptModal.setAttribute("aria-hidden", "true");
    }
}

function printReceipt() {
    const receiptContent = document.getElementById("receiptContent");

    if (!receiptContent) {
        return;
    }

    const printWindow = window.open('', '_blank');
    printWindow.document.write(`
        <html>
            <head>
                <title>Receipt</title>
                <style>
                    body { font-family: Arial, sans-serif; max-width: 320px; margin: 20px auto; color: #222; }
                    .receipt-header { text-align: center; margin-bottom: 10px; }
                    .receipt-header h4 { margin: 0; font-size: 22px; }
                    .receipt-meta { font-size: 11px; line-height: 1.6; border-top: 1px dashed #999; border-bottom: 1px dashed #999; padding: 8px 0; margin: 12px 0; }
                    .receipt-row { display: flex; justify-content: space-between; gap: 10px; font-size: 12px; margin: 6px 0; }
                    .receipt-total { display: flex; justify-content: space-between; font-size: 12px; padding-top: 8px; }
                    .grand-total { font-size: 14px; font-weight: 700; border-top: 1px solid #444; margin-top: 8px; padding-top: 12px; }
                </style>
            </head>
            <body>${receiptContent.innerHTML}</body>
        </html>
    `);
    printWindow.document.close();
    printWindow.focus();
    printWindow.print();
}

function getIdempotencyKey(storageKey, payload) {
    const fingerprint = JSON.stringify(payload);
    const stored = readStoredData(storageKey);
    if (stored?.fingerprint === fingerprint && stored.key) {
        return stored.key;
    }

    let key;
    if (window.crypto?.randomUUID) {
        key = window.crypto.randomUUID();
    } else {
        key = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    }
    writeStoredData(storageKey, { key, fingerprint });
    return key;
}

async function confirmPayment() {
    const editingOrder = editingConfirmedOrder;
    if (cart.length === 0) {
        alert("Please add items to the order first.");
        return;
    }

    if (orderConfirmationInProgress) return;

    const staffId = document.getElementById("confirmingStaff")?.value;
    if (!staffId) {
        alert("Select the staff member completing this order.");
        document.getElementById("confirmingStaff")?.focus();
        return;
    }

    if (
        (editingOrder && !window.posBackend?.replaceOrderItems) ||
        (!editingOrder && !window.posBackend?.confirmOrder)
    ) {
        alert("The shared restaurant database is unavailable. The order was not saved and inventory was not changed.");
        return;
    }

    const order = {
        id: editingOrder?.id || `#${nextOrderNumber}`,
        databaseId: editingOrder?.databaseId || null,
        createdAt: editingOrder?.createdAt || new Date().toISOString(),
        type: editingOrder?.type || getCurrentOrderTypeLabel(),
        table: editingOrder?.table ||
            document.querySelector(".table-select select")?.value || "—",
        items: cart.map(item => ({ ...item })),
        deliveryFee: editingOrder ? editingOrder.deliveryFee : getDeliveryFee(),
        total: cart.reduce((sum, item) => sum + item.price * item.quantity, 0) +
            (editingOrder?.deliveryFee || getDeliveryFee() || 0),
        status: "New",
        paymentMethod: editingOrder?.paymentMethod || selectedPaymentMethod,
        deliveryChannel: editingOrder
            ? editingOrder.deliveryChannel
            : document.querySelector(".type-btn.active")?.dataset.orderType === "delivery"
                ? selectedDeliveryChannel
                : null,
        deliveryOrderNumber: editingOrder
            ? editingOrder.deliveryOrderNumber
            : document.querySelector(".type-btn.active")?.dataset.orderType === "delivery"
                ? document.getElementById("deliveryOrderNumber")?.value.trim()
                : null
    };

    const payload = {
        order_type: order.type,
        table_number: order.table,
        delivery_fee: order.deliveryFee,
        total: order.total,
        payment_method: order.paymentMethod,
        delivery_channel: order.deliveryChannel,
        delivery_order_number: order.deliveryOrderNumber,
        staff_id: Number(staffId),
        items: order.items.map(item => ({
            product_id: item.databaseId ? Number(item.databaseId) : null,
            product_name: item.name,
            price: Number(item.price),
            quantity: Number(item.quantity)
        }))
    };
    const confirmButton = document.getElementById("confirmPaymentBtn");
    orderConfirmationInProgress = true;
    if (confirmButton) {
        confirmButton.disabled = true;
        confirmButton.textContent = editingOrder
            ? "Saving Changes…"
            : "Confirming…";
    }

    try {
        const result = editingOrder
            ? await window.posBackend.replaceOrderItems(
                editingOrder.databaseId,
                {
                    items: payload.items,
                    staff_id: Number(staffId)
                }
            )
            : await window.posBackend.confirmOrder({
                ...payload,
                confirmation_key: getIdempotencyKey(
                    "foodHubPendingOrderConfirmation",
                    payload
                )
            });
        if (
            !result?.success ||
            result.order_id == null ||
            (!editingOrder && result.order_number == null)
        ) {
            throw new Error("The database did not save the order.");
        }

        order.databaseId = result.order_id;
        if (!editingOrder) {
            order.id = `#${result.order_number}`;
        }
        order.total = Number(result.total);
        order.status = result.status || "New";
        order.staffId = Number(staffId);
        order.inventoryDeducted = result.inventory_deducted === true;
        order.inventoryRestored = result.inventory_restored === true;
        order.staffName = getStaffData().find(member =>
            String(member.databaseId) === String(staffId)
        )?.name || "Staff";

        if (editingOrder) {
            Object.assign(editingOrder, order);
            editingConfirmedOrder = null;
            await refreshOrdersFromBackend();
        } else {
            nextOrderNumber = Math.max(
                nextOrderNumber + 1,
                Number.parseInt(result.order_number, 10) + 1 || nextOrderNumber + 1
            );
            saveNextOrderNumber();
            addKitchenOrder(order, false);
            addOrderToOrders(order, false);
            persistOrder(order, false);
            persistKitchenOrder(order, false);
            writeStoredData("foodHubOrderHistoryCleared", false);
            if (order.status === "New") {
                addAppNotification({
                    title: "New order received",
                    message: `${order.id} is ready for the kitchen.`,
                    target: "kitchen",
                    type: "order-alert",
                    key: `order:${order.id}`
                });
            }
        }
        const inventoryRefreshed = await restoreInventory();
        if (!inventoryRefreshed) {
            showPOSSyncMessage(
                editingOrder
                    ? "The order was edited, but the inventory display could not refresh. The database stock was updated; reload the inventory view."
                    : "The order was confirmed, but inventory could not refresh. The database stock was updated; reload the inventory view.",
                "error"
            );
        }
        closePaymentModal();
        resetCurrentOrder();
        if (!editingOrder) {
            writeStoredData("foodHubPendingOrderConfirmation", null);
        }
        openReceiptModal(order);
    } catch (error) {
        const shortages = error.data?.shortages;
        const shortageMessage = Array.isArray(shortages)
            ? shortages.map(item =>
                `${item.item_name}: required ${item.required} ${item.unit}, available ${item.available} ${item.unit}`
            ).join("\n")
            : "";
        alert([error.message, shortageMessage].filter(Boolean).join("\n\n"));
    } finally {
        orderConfirmationInProgress = false;
        if (confirmButton) {
            confirmButton.disabled = false;
            confirmButton.textContent = editingConfirmedOrder
                ? "Save Order Changes"
                : "Confirm Order & Payment";
        }
    }
}


function resetCurrentOrder() {
    cart = [];
    renderCart();
    updateCurrentOrderNumber();

    const deliveryOrderNumber = document.getElementById("deliveryOrderNumber");
    if (deliveryOrderNumber) {
        deliveryOrderNumber.value = "";
    }

    const deliveryFeeInput = document.getElementById("deliveryFeeInput");
    if (deliveryFeeInput) {
        deliveryFeeInput.value = "0";
    }
    updateTotal();
}


/* ================= SEND TO KITCHEN ================= */

function sendKitchen() {
    openPaymentModal();
}


function renderKitchenCard(card, order) {
    const status = order.status || "Preparing";
    const isServing = ["Ready", "Ready for Pickup", "Ready for Dispatch", "Out for Delivery"].includes(status);
    const buttonClass = status === "New"
        ? "accept-btn"
        : status === "Preparing"
            ? "ready-btn"
            : "served-btn";
    const buttonText = status === "New"
        ? "Start Preparing"
        : status === "Preparing"
            ? "Bump to Now Serving"
            : order.deliveryChannel && status === "Out for Delivery"
                ? "Mark as Delivered"
                : order.deliveryChannel && status === "Ready for Dispatch"
                    ? "Dispatch Order"
                    : "Mark as Served";

    card.classList.remove("kitchen-new", "kitchen-preparing", "kitchen-ready");
    card.classList.add(`kitchen-${status.toLowerCase().replaceAll(" ", "-")}`);
    card.innerHTML = `
        <div class="kitchen-card-header">
            <div>
                <strong>${order.id}</strong>
                ${isServing ? "" : `<span>${order.deliveryChannel ? `${order.deliveryChannel} #${order.deliveryOrderNumber || ""}` : order.table || "—"}</span>`}
            </div>
            ${isServing ? "" : "<small>Just now</small>"}
        </div>
        ${isServing ? "" : `
            <div class="kitchen-items">
                ${(order.items || []).map(item => `<p><b>${item.quantity}×</b> ${item.name}</p>`).join("")}
            </div>
        `}
        <button class="${buttonClass}" type="button">${buttonText}</button>
    `;
}

function addKitchenOrder(order, persist = true) {
    const container = getKitchenContainer(order.status || "Preparing");
    const existingCards = Array.from(
        document.querySelectorAll("#kitchen .kitchen-card")
    ).filter(card => card.dataset.orderId === String(order.id));

    if (!container) {
        existingCards.forEach(card => card.remove());
        updateKitchenCounts();
        return;
    }

    pendingKitchenOrders[order.id] = order;
    if (persist) {
        persistKitchenOrder(order);
    }

    const card = existingCards.shift() || document.createElement("div");
    existingCards.forEach(duplicate => duplicate.remove());
    card.classList.add("kitchen-card");
    card.dataset.orderId = order.id;
    card.orderData = order;
    renderKitchenCard(card, order);
    container.prepend(card);
    updateKitchenCounts();
}


function addOrderToOrders(order, persist = true) {

    const ordersTableBody = document.getElementById("ordersTableBody");

    if (!ordersTableBody || ordersTableBody.querySelector(`[data-order-id="${order.id}"]`)) {
        return;
    }

    const row = document.createElement("tr");
    const productSummary = order.items.map(item => `${item.quantity}x ${item.name}`).join(", ");

    row.dataset.orderId = order.id;
    row.orderData = order;
    row.innerHTML = `
        <td><strong>${order.id}</strong></td>
        <td>${order.type}</td>
        <td>${order.deliveryChannel ? `${order.deliveryChannel} #${order.deliveryOrderNumber}` : order.table}</td>
        <td>${productSummary}</td>
        <td>₱${order.total.toFixed(2)}</td>
        <td><span class="status ${(order.status || "Preparing").toLowerCase().replaceAll(" ", "-")}">${order.status || "Preparing"}</span></td>
        <td>
            <button class="small-btn orders-view-btn" type="button">View</button>
            <select class="order-status-select" aria-label="Update status for ${order.id}"></select>
        </td>
    `;

    const statusSelect = row.querySelector(".order-status-select");
    const statuses = [
        "New",
        "Preparing",
        "Ready for Pickup",
        "Ready for Dispatch",
        "Out for Delivery",
        "Completed",
        "Delivered",
        "Cancelled",
        "Rejected"
    ];
    if (order.status && !statuses.includes(order.status)) {
        statuses.push(order.status);
    }
    statuses.forEach(status => {
        const option = document.createElement("option");
        option.value = status;
        option.textContent = status;
        option.selected = status === order.status;
        statusSelect.appendChild(option);
    });

    ordersTableBody.prepend(row);
    if (persist) {
        writeStoredData("foodHubOrderHistoryCleared", false);
        persistOrder(order);
        addAppNotification({
            title: "New order received",
            message: `${order.id} is ready for the kitchen.`,
            target: "kitchen",
            type: "order-alert",
            key: `order:${order.id}`
        });
    }
    updateTotalOrders();
    updateSalesReports();
    updateDashboard();
    filterOrders();
}

function openOrderView(row) {
    const cells = row.cells;
    const order = row.orderData;
    orderBeingViewed = order || null;
    const productSummary = order
        ? order.items.map(item => `${item.quantity}x ${item.name}`).join(", ")
        : cells[3]?.textContent.trim() || "—";
    const details = {
        number: order?.id || cells[0]?.textContent.trim() || "—",
        type: order?.type || cells[1]?.textContent.trim() || "—",
        table: order?.table || cells[2]?.textContent.trim() || "—",
        products: productSummary,
        total: order ? `₱${order.total.toFixed(2)}` : cells[4]?.textContent.trim() || "—",
        payment: order?.paymentMethod || "—",
        status: cells[5]?.textContent.trim() || "—"
    };

    document.getElementById("orderViewContent").innerHTML = `
        <div class="order-view-row"><span>Order</span><strong>${details.number}</strong></div>
        <div class="order-view-row"><span>Type</span><strong>${details.type}</strong></div>
        <div class="order-view-row"><span>Table / Delivery</span><strong>${details.table}</strong></div>
        <div class="order-view-row"><span>Products</span><strong>${details.products}</strong></div>
        <div class="order-view-row"><span>Total</span><strong>${details.total}</strong></div>
        <div class="order-view-row"><span>Payment</span><strong>${details.payment}</strong></div>
        <div class="order-view-row"><span>Status</span><strong>${details.status}</strong></div>
    `;

    const editButton = document.getElementById("editOrderButton");
    if (editButton) {
        editButton.hidden = !(
            order?.databaseId != null &&
            order.inventoryDeducted &&
            order.status === "New"
        );
    }

    const modal = document.getElementById("orderViewModal");
    modal.classList.remove("hidden");
    modal.setAttribute("aria-hidden", "false");
}

function editOrderInPos() {
    const order = orderBeingViewed;
    if (
        !order?.databaseId ||
        !order.inventoryDeducted ||
        order.status !== "New"
    ) {
        return;
    }
    if (cart.length) {
        alert("Finish or clear the current POS cart before editing this order.");
        return;
    }

    editingConfirmedOrder = order;
    cart = order.items.map(item => ({
        name: item.name,
        price: Number(item.price),
        quantity: Number(item.quantity),
        databaseId: item.databaseId || null
    }));
    renderCart();
    selectedPaymentMethod = order.paymentMethod || "Cash";
    document.querySelectorAll(".payment-option").forEach(option => {
        option.classList.toggle(
            "active",
            option.dataset.payment === selectedPaymentMethod
        );
    });

    const staffSelect = document.getElementById("confirmingStaff");
    if (staffSelect && order.staffId != null) {
        staffSelect.value = String(order.staffId);
    }
    document.getElementById("confirmPaymentBtn").textContent = "Save Order Changes";
    document.querySelector(".payment-options").hidden = true;
    closeOrderView();
    showPage("pos");
    const modal = document.getElementById("paymentModal");
    modal.classList.remove("hidden");
    modal.setAttribute("aria-hidden", "false");
}

function closeOrderView() {
    const modal = document.getElementById("orderViewModal");

    if (modal) {
        modal.classList.add("hidden");
        modal.setAttribute("aria-hidden", "true");
    }
}


/* ================= ORDER TYPE BUTTONS ================= */

const typeButtons =
    document.querySelectorAll(".type-btn");

function syncOrderSettingStates() {
    const settingMap = {
        dinein: document.querySelector('input[data-setting="dinein"]'),
        takeout: document.querySelector('input[data-setting="takeout"]'),
        delivery: document.querySelector('input[data-setting="delivery"]'),
        foodpanda: document.querySelector('input[data-setting="foodpanda"]'),
        grabfood: document.querySelector('input[data-setting="grabfood"]')
    };

    const deliveryPlatformAvailable = settingMap.foodpanda?.checked || settingMap.grabfood?.checked;

    typeButtons.forEach(button => {
        const type = button.dataset.orderType;
        const isEnabled = !settingMap[type] || (type === "delivery"
            ? settingMap[type].checked && (deliveryPlatformAvailable || (!settingMap.foodpanda && !settingMap.grabfood))
            : settingMap[type].checked);

        button.disabled = !isEnabled;
        button.classList.toggle("disabled-order-type", !isEnabled);
        button.setAttribute("aria-disabled", String(!isEnabled));
    });

    const activeButton = document.querySelector(".type-btn.active");

    if (activeButton && activeButton.disabled) {
        const firstEnabledButton = Array.from(typeButtons).find(button => !button.disabled);

        if (firstEnabledButton) {
            typeButtons.forEach(btn => btn.classList.remove("active"));
            firstEnabledButton.classList.add("active");
        }
    }

    updateDeliveryChannelVisibility();
}

function syncCheckboxVisualState(checkbox) {
    const row = checkbox.closest(".toggle-row");

    if (!row) {
        return;
    }

    row.classList.toggle("disabled", !checkbox.checked);
}

function getSettingKey(checkbox) {
    return checkbox.dataset.setting || checkbox.closest(".toggle-row")?.querySelector("span")?.textContent.trim();
}

function restoreSettings() {
    const savedSettings = readStoredData("foodHubSettings");
    const checkboxes = document.querySelectorAll('#settings .toggle-row input[type="checkbox"]');

    checkboxes.forEach(checkbox => {
        checkbox.checked = checkbox.defaultChecked;
    });

    if (savedSettings && typeof savedSettings === "object") {
        checkboxes.forEach(checkbox => {
            const key = getSettingKey(checkbox);

            if (key in savedSettings) {
                checkbox.checked = savedSettings[key];
            }
        });
    }
}

function saveSettings() {
    const settings = {};

    document.querySelectorAll('#settings .toggle-row input[type="checkbox"]').forEach(checkbox => {
        const key = getSettingKey(checkbox);

        if (key) {
            settings[key] = checkbox.checked;
        }
    });

    writeStoredData("foodHubSettings", settings);
    settingsCheckboxes.forEach(syncCheckboxVisualState);
    syncOrderSettingStates();

    const saveButton = document.querySelector("#settings .settings-header .primary-btn");
    if (saveButton) {
        const originalText = saveButton.innerHTML;
        saveButton.innerHTML = '<i class="fa-solid fa-check"></i> Saved';
        setTimeout(() => {
            saveButton.innerHTML = originalText;
        }, 1400);
    }

    const toast = document.getElementById("settingsSavedToast");
    if (toast) {
        toast.classList.remove("hidden");
        setTimeout(() => toast.classList.add("hidden"), 2400);
    }
}

restoreSettings();
const settingsCheckboxes = document.querySelectorAll('.toggle-row input[type="checkbox"]');
settingsCheckboxes.forEach(checkbox => {
    syncCheckboxVisualState(checkbox);
    checkbox.addEventListener("change", () => {
        syncCheckboxVisualState(checkbox);
        syncOrderSettingStates();
    });
});

typeButtons.forEach(button => {

    button.addEventListener("click", function () {

        if (this.disabled) {
            return;
        }

        typeButtons.forEach(btn => {
            btn.classList.remove("active");
        });

        this.classList.add("active");
        updateDeliveryChannelVisibility();

    });

});

const deliveryChannelSelect = document.getElementById("deliveryChannelSelect");
if (deliveryChannelSelect) {
    deliveryChannelSelect.addEventListener("change", function () {
        selectedDeliveryChannel = this.value || "Grab";
    });
}

document.getElementById("deliveryFeeInput")?.addEventListener("input", updateTotal);

updateDeliveryChannelVisibility();

syncOrderSettingStates();


/* ================= CATEGORY BUTTONS ================= */

function filterProductCards(container, query) {
    if (!container) {
        return;
    }

    const normalizedQuery = query.trim().toLowerCase();
    const cards = Array.from(container.querySelectorAll(".food-card"));
    let visibleCards = 0;

    cards.forEach(card => {
        const searchableText = card.textContent.toLowerCase();
        const matches = !normalizedQuery || searchableText.includes(normalizedQuery);

        card.style.display = matches ? "" : "none";
        if (matches) {
            visibleCards++;
        }
    });

    let emptyState = container.querySelector(".product-search-empty");

    if (!visibleCards && normalizedQuery) {
        if (!emptyState) {
            emptyState = document.createElement("div");
            emptyState.className = "product-search-empty";
            container.appendChild(emptyState);
        }

        emptyState.innerHTML = `<i class="fa-solid fa-magnifying-glass"></i><strong>No products found</strong><span>Try a different name or description.</span>`;
    } else if (emptyState) {
        emptyState.remove();
    }
}

const posProductSearch = document.getElementById("posProductSearch");
const productManagementSearch = document.getElementById("productManagementSearch");
const inventorySearch = document.getElementById("inventorySearch");
let activeProductCategory = "All";

function filterInventoryRows(query = "") {
    const normalizedQuery = query.trim().toLowerCase();
    const tableBody = document.getElementById("inventoryTableBody");

    if (!tableBody) {
        return;
    }

    let categoryHasMatch = false;
    let categoryRow = null;

    Array.from(tableBody.children).forEach(row => {
        if (row.classList.contains("inventory-category-row")) {
            if (categoryRow) {
                categoryRow.style.display = categoryHasMatch ? "" : "none";
            }

            categoryRow = row;
            categoryHasMatch = false;
            return;
        }

        const matches = !normalizedQuery || row.textContent.toLowerCase().includes(normalizedQuery);
        row.style.display = matches ? "" : "none";
        categoryHasMatch ||= matches;
    });

    if (categoryRow) {
        categoryRow.style.display = categoryHasMatch ? "" : "none";
    }
}

function filterPosProducts() {
    const container = document.querySelector("#pos .food-grid");
    const query = posProductSearch?.value.trim().toLowerCase() || "";

    if (!container) {
        return;
    }

    container.querySelectorAll(".food-card").forEach(card => {
        const categoryMatches = activeProductCategory === "All" || card.dataset.productCategory === activeProductCategory;
        const queryMatches = !query || card.textContent.toLowerCase().includes(query);
        card.style.display = categoryMatches && queryMatches ? "" : "none";
    });
}

if (posProductSearch) {
    posProductSearch.addEventListener("input", event => {
        filterPosProducts();
    });
}

if (productManagementSearch) {
    productManagementSearch.addEventListener("input", event => {
        filterProductCards(document.querySelector(".product-management"), event.target.value);
    });
}

if (inventorySearch) {
    inventorySearch.addEventListener("input", event => {
        filterInventoryRows(event.target.value);
    });
}

const categories =
    document.querySelectorAll(".category");

categories.forEach(category => {

    category.addEventListener("click", function () {

        categories.forEach(btn => {
            btn.classList.remove("active");
        });

        this.classList.add("active");
        activeProductCategory = this.textContent.trim();
        filterPosProducts();

    });

});

/* ================= ORDER FILTER ================= */

const orderFilter = document.querySelector(".filter");
const orderSearch = document.getElementById("orderSearch");

function filterOrders() {
    const ordersTableBody = document.getElementById("ordersTableBody");

    if (!orderFilter || !ordersTableBody) {
        return;
    }

    const selectedStatus = orderFilter.value.toLowerCase();
    const searchText = orderSearch?.value.trim().toLowerCase() || "";

    ordersTableBody.querySelectorAll("tr").forEach(row => {
        const rowStatus = row.querySelector(".status")?.textContent.trim().toLowerCase() || "";
        const statusMatches = selectedStatus === "all orders" || rowStatus === selectedStatus;
        const searchMatches = !searchText || row.textContent.toLowerCase().includes(searchText);
        const showRow = statusMatches && searchMatches;

        row.style.display = showRow ? "" : "none";
    });
}

if (orderFilter) {
    orderFilter.addEventListener("change", filterOrders);
}
orderSearch?.addEventListener("input", filterOrders);


/* ================= PAYMENT MODAL ================= */

document.addEventListener("click", function(event) {
    const viewButton = event.target.closest(".orders-view-btn");
    const editButton = event.target.closest("#editOrderButton");

    if (viewButton) {
        const row = viewButton.closest("tr");

        if (row) {
            openOrderView(row);
        }
    }

    if (editButton) {
        editOrderInPos();
    }

    if (event.target.id === "orderViewModal") {
        closeOrderView();
    }

    const paymentOption = event.target.closest(".payment-option");

    if (paymentOption) {
        document.querySelectorAll(".payment-option").forEach(option => {
            option.classList.remove("active");
        });

        paymentOption.classList.add("active");
        selectedPaymentMethod = paymentOption.dataset.payment || "Cash";
    }

    if (event.target.id === "paymentModal") {
        closePaymentModal();
    }

    if (event.target.id === "confirmPaymentBtn") {
        void confirmPayment();
    }
});

document.getElementById("prepBatchForm")?.addEventListener(
    "submit",
    submitPrepBatch
);
document.getElementById("addPrepBatchInput")?.addEventListener(
    "click",
    addPrepBatchInputRow
);
document.getElementById("prepBatchOutput")?.addEventListener(
    "change",
    updatePrepBatchOptions
);

document.addEventListener("change", event => {
    const statusSelect = event.target.closest(".order-status-select");
    const row = statusSelect?.closest("tr");
    const orderId = row?.dataset.orderId;

    if (orderId && statusSelect.value) {
        updateOrderStatus(orderId, statusSelect.value);
    }
});

/* ================= KITCHEN BUTTONS ================= */

document.addEventListener("click", function(event) {

    if (event.target.classList.contains("accept-btn")) {

        const kitchenCard = event.target.closest(".kitchen-card");
        const orderId = kitchenCard?.dataset.orderId;
        if (orderId) {
            updateOrderStatus(orderId, "Preparing");
        }

    } else if (event.target.classList.contains("ready-btn")) {

        const kitchenCard = event.target.closest(".kitchen-card");
        const orderId = kitchenCard?.dataset.orderId;
        const order = kitchenCard?.orderData;
        const nextStatus = order?.deliveryChannel ? "Ready for Dispatch" : "Ready for Pickup";

        if (orderId) {
            updateOrderStatus(orderId, nextStatus);
        }

    } else if (event.target.classList.contains("served-btn")) {

        const kitchenCard = event.target.closest(".kitchen-card");
        const orderId = kitchenCard?.dataset.orderId;
        const order = kitchenCard?.orderData;

        if (orderId) {
            if (order?.deliveryChannel && order.status === "Ready for Dispatch") {
                updateOrderStatus(orderId, "Out for Delivery");
            } else if (order?.deliveryChannel && order.status === "Out for Delivery") {
                updateOrderStatus(orderId, "Delivered");
            } else {
                updateOrderStatus(orderId, "Completed");
            }
        }
    }
});

async function refreshOrdersFromBackend() {
    const loadedRemoteOrders = await loadRelationalOrders();
    if (!loadedRemoteOrders) {
        return false;
    }

    removeOrderHistoryFromView();
    restoreOrders();
    restoreKitchenOrders();
    restoreOrderStatuses();
    updateTotalOrders();
    updateSalesReports();
    updateKitchenCounts();
    updateDashboard();
    return true;
}

window.refreshPOSFromBackend = async function () {
    const remoteOrderNumber = Number.parseInt(readStoredData("foodHubNextOrderNumber"), 10);
    nextOrderNumber = Number.isInteger(remoteOrderNumber) && remoteOrderNumber >= 1029
        ? remoteOrderNumber
        : 1029;

    restoreRestaurantLogo();

    await restoreProducts();
    await restoreInventory();
    restoreSettings();
    settingsCheckboxes.forEach(syncCheckboxVisualState);
    syncOrderSettingStates();
    renderStaff();
    updateVisibleAccount();

    await syncStaffToBackend();
    if (!await refreshOrdersFromBackend()) {
        showPOSSyncMessage("Could not load orders from the database.", "error");
    }
    const highestOrderNumber = backendOrders.reduce((highest, order) => {
        const number = Number.parseInt(order.order_number, 10);
        return Number.isInteger(number) ? Math.max(highest, number) : highest;
    }, 1028);
    nextOrderNumber = Math.max(nextOrderNumber, highestOrderNumber + 1);
    saveNextOrderNumber();
    updateInventoryStats();
    updateCurrentOrderNumber();
};

let backendRefreshInterval = null;
let backendRefreshInProgress = false;

window.startBackendRefresh = function () {
    if (backendRefreshInterval) {
        return;
    }

    backendRefreshInterval = window.setInterval(async () => {
        if (
            document.hidden ||
            !document.body.classList.contains("is-authenticated") ||
            backendRefreshInProgress
        ) {
            return;
        }

        backendRefreshInProgress = true;
        try {
            await refreshOrdersFromBackend();

            if (document.getElementById("productEditorModal").classList.contains("hidden")) {
                await restoreProducts();
                filterPosProducts();
                filterProductCards(
                    document.querySelector(".product-management"),
                    productManagementSearch?.value || ""
                );
            }

            if (document.getElementById("inventoryEditorModal").classList.contains("hidden")) {
                await restoreInventory();
                filterInventoryRows(inventorySearch?.value || "");
            }

            if (
                document.body.dataset.interface === "admin" &&
                movementAdminPin
            ) {
                await restoreStaffMovementAdmin();
            }
        } catch (error) {
            console.error("Restaurant data refresh failed:", error);
            showPOSSyncMessage(`Could not refresh restaurant data: ${error.message}`, "error");
        } finally {
            backendRefreshInProgress = false;
        }
    }, 15000);
};

renderNotifications();
renderStaff();
updateVisibleAccount();
removeOrderHistoryFromView();
updateInventoryStats();
updateTotalOrders();
updateSalesReports();
updateKitchenCounts();
updateDashboard();