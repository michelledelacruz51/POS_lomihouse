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

    if (
        activeInterface === "admin" &&
        pageId !== "home" &&
        !window.managerAuth?.hasAuthorization("admin_dashboard")
    ) {
        void window.requestManagerAuthorization("admin_dashboard").then(
            authorized => {
                if (authorized) showPage(pageId, clickedButton);
            }
        );
        return;
    }

    if (pageId === "home") {
        document.body.removeAttribute("data-interface");
        document.body.classList.add("home-active");
    } else {
        if (!interfacePages[activeInterface]?.includes(pageId)) {
            return;
        }
        document.body.classList.remove("home-active");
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
    if (pageId === "reports") void updateSalesReports();
    if (pageId === "inventory") {
        void restoreInventoryMovements();
    }

    document.querySelectorAll(".nav-item, .workspace-nav-link").forEach(item => {
        item.classList.remove("active");
        item.removeAttribute("aria-current");
    });
    const activeNavButton = clickedButton ||
        document.querySelector(`.workspace-nav-link[data-interface-page="${pageId}"]`) ||
        document.querySelector(`[data-interface-page="${pageId}"]`);
    if (activeNavButton) {
        activeNavButton.classList.add("active");
        activeNavButton.setAttribute("aria-current", "page");
    }

    // Page titles
    const titles = {
        dashboard: [
            "Overview",
            "Welcome back! Here's today's overview."
        ],

        pos: [
            "POS",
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
let discountBeneficiaries = [];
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
    const profiles = document.querySelectorAll(".profile-button, .user-mini");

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
            <td><span class="status ${member.active !== false ? "completed" : "cancelled"}">${member.employment_status || (member.active !== false ? "Active" : "Inactive")}</span></td>
            <td><button class="small-btn" type="button" onclick="removeStaffMember(${index})">Remove</button></td>
        </tr>
    `).join("") : `<tr><td colspan="5">No staff added yet.</td></tr>`;

    updateStaffMovementOptions();
}

async function removeStaffMember(index) {
    const staff = getStaffData();

    const hasIdentityRecord = Boolean(staff[index]?.identity_provider_reference);
    const confirmation = hasIdentityRecord
        ? "Remove this staff member and permanently delete their linked ID and selfie data from Sumsub?"
        : "Remove this staff member?";
    if (confirm(confirmation)) {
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
let activeStaffSession = null;
const orderSyncTasks = new Map();

function backendReady() {
    return Boolean(window.posBackend?.getProducts && window.posBackend?.getOrders);
}

async function syncStaffMemberToBackend(member) {
    if (!window.posBackend?.createStaff) return;
    if (member.demoLocal) return;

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

    const activeInterface = document.body.dataset.interface;
    const isAdmin = activeInterface === "admin";
    const remoteStaff = isAdmin
        ? await window.posBackend.getAdminStaff()
        : await window.posBackend.getStaff();
    if (document.body.dataset.interface !== activeInterface) return;

    for (const remoteMember of Array.isArray(remoteStaff) ? remoteStaff : []) {
        const byId = staff.find(member =>
            String(member.databaseId || "") === String(remoteMember.id)
        );
        const normalizedRemoteName = String(
            remoteMember.staff_name || remoteMember.name || ""
        ).trim().toLowerCase();
        const namedMatches = staff.filter(member =>
            String(member.name || "").trim().toLowerCase() === normalizedRemoteName
        );
        const remoteContact = String(
            remoteMember.contact_information || remoteMember.email || ""
        ).trim();
        const remoteEmail = remoteContact.toLowerCase();
        const existing = byId || (remoteEmail
            ? namedMatches.find(member =>
                String(member.email || member.contact || "")
                    .trim().toLowerCase() === remoteEmail
            )
            : namedMatches.length === 1 ? namedMatches[0] : null);

        if (existing) {
            existing.databaseId = remoteMember.id;
            existing.name = remoteMember.staff_name || remoteMember.name;
            existing.role = remoteMember.role || existing.role;
            existing.employment_status = remoteMember.employment_status ||
                (remoteMember.active !== false ? "Active" : "Inactive");
            if (remoteEmail) {
                existing.email = remoteContact;
                existing.contact = remoteContact;
            }
        } else {
            staff.push({
                databaseId: remoteMember.id,
                name: remoteMember.staff_name || remoteMember.name,
                role: remoteMember.role,
                email: remoteMember.contact_information || remoteMember.email || "",
                contact: remoteMember.contact_information || remoteMember.email || "",
                active: remoteMember.active !== false,
                employment_status: remoteMember.employment_status ||
                    (remoteMember.active !== false ? "Active" : "Inactive")
            });
        }

        if (existing) {
            existing.active = remoteMember.active !== false;
            existing.employment_status = remoteMember.employment_status ||
                (remoteMember.active !== false ? "Active" : "Inactive");
        }
    }

    if (isAdmin) {
        for (const member of staff) {
            await syncStaffMemberToBackend(member);
        }
    }

    writeStoredData("foodHubStaff", staff);
    renderStaff();
}

function updateStaffMovementOptions() {
    const select = document.getElementById("staffClockMember");
    if (!select || activeStaffSession) return;

    const selectedValue = select.value;
    select.replaceChildren();
    const placeholder = document.createElement("option");
    placeholder.value = "";
    placeholder.textContent = "Select staff member";
    select.appendChild(placeholder);

    getStaffData().filter(member =>
        member.active !== false && member.databaseId != null
    ).forEach(member => {
        const option = document.createElement("option");
        option.value = String(member.databaseId);
        option.textContent = member.name;
        select.appendChild(option);
    });

    if (Array.from(select.options).some(option => option.value === selectedValue)) {
        select.value = selectedValue;
    }
}

function setMovementMessage(elementId, message, type = "") {
    const element = document.getElementById(elementId);
    if (!element) return;

    element.textContent = message;
    element.classList.toggle("backend-error", type === "error");
}

function renderStaffClockSession() {
    const clockInControls = document.getElementById("staffClockInControls");
    const clockInButton = document.getElementById("staffClockInButton");
    const activeControls = document.getElementById("staffClockActiveControls");
    if (!clockInControls || !clockInButton || !activeControls) return;

    const isClockedIn = Boolean(activeStaffSession);
    clockInControls.hidden = isClockedIn;
    clockInButton.hidden = isClockedIn;
    activeControls.hidden = !isClockedIn;
    if (isClockedIn) {
        document.getElementById("staffClockActiveLabel").textContent =
            `${activeStaffSession.staff_name} ? Clocked in ${new Date(
                activeStaffSession.clock_in_at
            ).toLocaleString()}`;
    } else {
        updateStaffMovementOptions();
    }

    const orderStaffName = document.getElementById("activeOrderStaffName");
    if (orderStaffName) {
        orderStaffName.textContent = activeStaffSession?.staff_name ||
            "Clock in to continue";
    }
}

window.loadStaffClockSession = async function () {
    try {
        updateStaffMovementOptions();
        const response = await window.posBackend.getStaffSession();
        activeStaffSession = response.active_staff || null;
        renderStaffClockSession();
    } catch (error) {
        setMovementMessage(
            "staffMovementMessage",
            `Could not load this station's staff session: ${error.message}`,
            "error"
        );
    }
};

async function clockInSelectedStaff() {
    const staffId = Number(document.getElementById("staffClockMember").value);
    if (!Number.isInteger(staffId) || staffId < 1) {
        setMovementMessage(
            "staffMovementMessage",
            "Select your staff account before clocking in.",
            "error"
        );
        return;
    }

    const button = document.getElementById("staffClockInButton");
    button.disabled = true;
    try {
        const authorized = await window.requestManagerAuthorization(
            "staff_clock_in",
            { staff_id: staffId }
        );
        if (!authorized) return;

        const result = await window.posBackend.clockInStaff(staffId);
        activeStaffSession = result.active_staff;
        window.managerAuth.clearAuthorization("staff_clock_in");
        renderStaffClockSession();
        setMovementMessage(
            "staffMovementMessage",
            `${activeStaffSession.staff_name} is clocked in.`
        );
    } catch (error) {
        window.managerAuth?.clearAuthorization("staff_clock_in");
        setMovementMessage(
            "staffMovementMessage",
            `Could not clock in: ${error.message}`,
            "error"
        );
    } finally {
        button.disabled = false;
    }
}

async function clockOutActiveStaff() {
    if (!activeStaffSession) return;

    const button = document.getElementById("staffClockOutButton");
    button.disabled = true;
    try {
        const authorized = await window.requestManagerAuthorization(
            "staff_clock_out",
            { staff_id: Number(activeStaffSession.staff_id) }
        );
        if (!authorized) return;

        const name = activeStaffSession.staff_name;
        await window.posBackend.clockOutStaff();
        activeStaffSession = null;
        window.managerAuth.clearAuthorization("staff_clock_out");
        renderStaffClockSession();
        setMovementMessage("staffMovementMessage", `${name} is clocked out.`);
    } catch (error) {
        window.managerAuth?.clearAuthorization("staff_clock_out");
        setMovementMessage(
            "staffMovementMessage",
            `Could not clock out: ${error.message}`,
            "error"
        );
    } finally {
        button.disabled = false;
    }
}

document.getElementById("staffClockInButton")?.addEventListener(
    "click",
    clockInSelectedStaff
);
document.getElementById("staffClockOutButton")?.addEventListener(
    "click",
    clockOutActiveStaff
);

function normalizeProductForBackend(product) {
    return {
        name: String(product.name || "").trim(),
        category: String(product.category || "").trim(),
        description: String(product.description || "").trim(),
        price: Number(product.price || 0),
        recipe: product.recipe || {},
        image: product.image || "",
        active: product.available !== false,
        discount_eligible: product.discountEligible === true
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
        discountEligible: card.dataset.discountEligible === "true",
        image: card.querySelector(".food-picture img")?.src || "",
        recipe: card.recipe || {}
    }));
}

function toLocalOrder(remoteOrder, items = [], payment = null) {
    const orderNumber = remoteOrder.order_number ?? remoteOrder.external_id ?? remoteOrder.id;
    return {
        databaseId: remoteOrder.id,
        orderNumber: remoteOrder.order_number ?? null,
        id: String(orderNumber).startsWith("#") ? String(orderNumber) : `#${orderNumber}`,
        createdAt: payment?.paid_at || remoteOrder.confirmed_at || remoteOrder.created_at ||
            remoteOrder.kitchen_orders?.[0]?.completed_at ||
            remoteOrder.kitchen_orders?.[0]?.started_at || null,
        paymentStatus: payment?.status || "Pending",
        paidAmount: Number(payment?.amount || 0),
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
        voidReason: remoteOrder.void_reason || null,
        voidedAt: remoteOrder.voided_at || null,
        voidedByStaffName: remoteOrder.voided_by_staff_name || null,
        inventoryDeducted: Boolean(remoteOrder.inventory_deducted),
        inventoryRestored: Boolean(remoteOrder.inventory_restored),
        isConfirmed: Boolean(remoteOrder.confirmation_key || remoteOrder.confirmed_at),
        paymentMethod: payment?.payment_method || remoteOrder.payment_method || null,
        deliveryChannel: remoteOrder.delivery_channel || null,
        deliveryOrderNumber: remoteOrder.delivery_order_number || null,
        subtotalBeforeDiscount: Number(remoteOrder.subtotal_before_discount || 0),
        discountType: remoteOrder.discount_type || null,
        discountAmount: Number(remoteOrder.discount_amount || 0),
        seniorDiscountAmount: Number(remoteOrder.senior_discount_amount || 0),
        pwdDiscountAmount: Number(remoteOrder.pwd_discount_amount || 0),
        vatExemptSales: Number(remoteOrder.vat_exempt_sales || 0),
        vatRemoved: Number(remoteOrder.vat_removed || 0),
        vatAmount: Number(remoteOrder.vat_amount || 0),
        discountDetails: Array.isArray(remoteOrder.discount_details)
            ? remoteOrder.discount_details
            : [],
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
        throw new Error(
            "The shared inventory service is unavailable. The change was not saved."
        );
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

    const operationContext = existing
        ? { action: "update", inventory_id: Number(existing.id) }
        : { action: "create" };
    const authorized = await window.requestManagerAuthorization(
        "inventory_adjustment",
        operationContext
    );
    if (!authorized) return null;

    let response;
    try {
        response = existing
            ? await window.posBackend.updateInventory(existing.id, payload)
            : await window.posBackend.createInventory(payload);
    } finally {
        window.managerAuth?.clearAuthorization("inventory_adjustment");
    }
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
        await updateSalesReports();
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
        await updateSalesReports();

        if (
            document.body.dataset.interface === "admin" &&
            ["Preparing", "Cancelled", "Rejected", "Refunded"].includes(status)
        ) {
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
        } else if (document.body.dataset.interface !== "admin") {
            showPOSSyncMessage("Order status was saved.");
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
        if (["Cancelled", "Rejected"].includes(status)) {
            window.managerAuth?.clearAuthorization("order_void");
        }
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
                discountEligible: product.discount_eligible === true,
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
        const activeInterface = document.body.dataset.interface;
        const remote = await window.posBackend.getInventory();
        if (
            !Array.isArray(remote) ||
            document.body.dataset.interface !== activeInterface
        ) return false;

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
        const activeInterface = document.body.dataset.interface;
        const remoteOrders = activeInterface === "admin"
            ? await window.posBackend.getAdminOrders()
            : await window.posBackend.getOrders();
        if (
            !Array.isArray(remoteOrders) ||
            document.body.dataset.interface !== activeInterface
        ) return false;

        backendOrders = remoteOrders;

        if (remoteOrders.length === 0) {
            if (activeInterface !== "admin") {
                localStorage.setItem("foodHubOrders", JSON.stringify([]));
                localStorage.setItem("foodHubKitchenOrders", JSON.stringify([]));
            }
            return true;
        }

        const localOrders = remoteOrders.map(mapSavedOrder);

        if (activeInterface !== "admin") {
            localStorage.setItem("foodHubOrders", JSON.stringify(localOrders));
            writeStoredData("foodHubOrderStatuses", Object.fromEntries(
                localOrders.map(order => [order.id, order.status])
            ));
        }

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

        if (activeInterface !== "admin") {
            localStorage.setItem("foodHubKitchenOrders", JSON.stringify(kitchenOrders));
        }
        return true;
    } catch (error) {
        console.error("Could not load relational orders:", error);
        throw error;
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

    if (["Completed", "Delivered", "Cancelled", "Rejected", "Refunded", "VOIDED"].includes(status)) {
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

async function updateOrderStatus(orderId, status) {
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
    const statusSelect = row?.querySelector(".order-status-select");
    const restoreRequestedStatus = () => {
        if (statusSelect) statusSelect.value = previousStatus;
    };

    if (["Cancelled", "Rejected", "Refunded", "VOIDED"].includes(status)) {
        restoreRequestedStatus();
        showPOSSyncMessage(
            "Use the Void Order action with a reason and Manager PIN.",
            "error"
        );
        return;
    }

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
            product.recipe || {},
            product.discountEligible
        );
        if (product.databaseId != null) productCard.dataset.databaseId = product.databaseId;
        productGroups.get(category).appendChild(productCard);

        const posCard = createPosProductCard(
            product.name,
            product.price,
            category,
            product.description,
            product.available,
            image,
            product.discountEligible
        );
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

function isSystemErrorNotification(item) {
    const type = String(item?.type || "").toLowerCase();
    return type.includes("error") || item?.target === "system";
}

function getAppNotifications() {
    const notifications = readStoredData(getNotificationStorageKey("Notifications"));
    if (!Array.isArray(notifications)) {
        return [];
    }
    return notifications.filter(item => !isSystemErrorNotification(item));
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

// Reports never read localStorage. All views and exports share saved DB rows.
let reportOrders = [];
let reportLoadTask = null;
const restaurantTimeZone = "Asia/Manila";
function reportDateKey(value) {
    const date = new Date(value);
    return value && !Number.isNaN(date.getTime())
        ? new Intl.DateTimeFormat("en-CA", {
            timeZone: restaurantTimeZone, year: "numeric", month: "2-digit", day: "2-digit"
        }).format(date) : null;
}
function reportDateLabel(value, includeTime = false) {
    return value ? new Date(value).toLocaleString("en-US", {
        timeZone: restaurantTimeZone, dateStyle: "medium",
        ...(includeTime ? { timeStyle: "short" } : {})
    }) : "Unknown date";
}
function mapSavedOrder(remote) {
    const payments = (remote.payments || []).slice().sort((a, b) =>
        Number(b.id) - Number(a.id));
    return toLocalOrder(remote, remote.order_items || [], payments[0]);
}
function isValidSale(order) {
    return ["Completed", "Delivered"].includes(order.status) &&
        order.paymentStatus === "Paid" && order.paidAmount >= order.total &&
        order.items.length > 0 && Boolean(order.createdAt);
}
function isDiscountedSale(order) {
    return Number(order.discountAmount || 0) > 0 ||
        Number(order.vatRemoved || 0) > 0 ||
        Boolean(order.discountType);
}
function reportDailySummary(orders) {
    const days = new Map();
    orders.forEach(order => {
        const key = reportDateKey(order.createdAt) || "Unknown date";
        if (!days.has(key)) days.set(key, {
            date: reportDateLabel(order.createdAt),
            total: 0,
            completed: 0,
            cancelled: 0,
            sales: 0,
            regularSales: 0,
            discountedSales: 0,
            seniorDiscounts: 0,
            pwdDiscounts: 0
        });
        const day = days.get(key);
        day.total++;
        day.completed += ["Completed", "Delivered"].includes(order.status) ? 1 : 0;
        day.cancelled += ["Cancelled", "Rejected", "VOIDED"].includes(order.status) ? 1 : 0;
        if (isValidSale(order)) {
            day.sales += order.total;
            if (isDiscountedSale(order)) {
                day.discountedSales += order.total;
            } else {
                day.regularSales += order.total;
            }
            day.seniorDiscounts += order.seniorDiscountAmount || 0;
            day.pwdDiscounts += order.pwdDiscountAmount || 0;
        }
    });
    return [...days.entries()].sort(([a], [b]) => b.localeCompare(a)).map(([, day]) => day);
}
async function updateSalesReports() {
    if (
        document.body.dataset.interface !== "admin" ||
        !window.posBackend?.getAdminOrders
    ) return false;
    try {
        if (!reportLoadTask) {
            reportLoadTask = window.posBackend.getAdminOrders().finally(() => {
                reportLoadTask = null;
            });
        }
        const rows = await reportLoadTask;
        if (document.body.dataset.interface !== "admin") return false;
        if (!Array.isArray(rows)) throw new Error("Invalid transaction history response.");
        reportOrders = rows.map(mapSavedOrder);
        renderSalesReports();
        const incomplete = reportOrders.filter(order => !order.createdAt || !order.items.length);
        if (incomplete.length) {
            document.getElementById("reportOrdersNote").textContent =
                `${incomplete.length} historical order(s) have missing saved details; select All to inspect.`;
        }
        return true;
    } catch (error) {
        ["reportTotalSales", "reportTotalOrders", "reportAverageOrder", "reportCancelledOrders"]
            .forEach(id => { document.getElementById(id).textContent = "—"; });
        ["salesReportBody", "salesTransactionsBody"].forEach((id, index) => {
            const body = document.getElementById(id);
            body.replaceChildren();
            const cell = body.insertRow().insertCell();
            cell.colSpan = index === 0 ? 9 : 12;
            cell.textContent = `Unable to load saved transactions: ${error.message}`;
        });
        return false;
    }
}
function getOrdersForReport() {
    const period = document.getElementById("reportPeriod")?.value || "Today";
    if (period === "All") return reportOrders;
    const todayKey = reportDateKey(new Date());
    const start = new Date(`${todayKey}T00:00:00Z`);
    if (period === "This Week") start.setUTCDate(start.getUTCDate() - ((start.getUTCDay() + 6) % 7));
    else if (period === "This Month") start.setUTCDate(1);
    else if (period === "This Year") start.setUTCMonth(0, 1);
    const startKey = start.toISOString().slice(0, 10);
    return reportOrders.filter(order => {
        const key = reportDateKey(order.createdAt);
        return key && key >= startKey && key <= todayKey;
    });
}

function renderSalesReports() {
    const savedOrders = getOrdersForReport();
    const completedOrders = savedOrders.filter(order => order.status === "Completed");
    const cancelledOrders = savedOrders.filter(order =>
        ["Cancelled", "Rejected", "VOIDED"].includes(order.status)
    );
    const validSales = savedOrders.filter(isValidSale);
    const totalSales = validSales.reduce((sum, order) => sum + order.total, 0);
    const averageOrder = validSales.length ? totalSales / validSales.length : 0;
    const regularSales = validSales.reduce(
        (sum, order) => sum + (isDiscountedSale(order) ? 0 : order.total),
        0
    );
    const discountedSales = validSales.reduce(
        (sum, order) => sum + (isDiscountedSale(order) ? order.total : 0),
        0
    );
    const seniorDiscounts = validSales.reduce(
        (sum, order) => sum + (order.seniorDiscountAmount || 0),
        0
    );
    const pwdDiscounts = validSales.reduce(
        (sum, order) => sum + (order.pwdDiscountAmount || 0),
        0
    );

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
    const reportRegularSales = document.getElementById("reportRegularSales");
    const reportDiscountedSales = document.getElementById("reportDiscountedSales");
    const reportSeniorDiscounts = document.getElementById("reportSeniorDiscounts");
    const reportPwdDiscounts = document.getElementById("reportPwdDiscounts");

    if (reportTotalSales) reportTotalSales.textContent = `₱${totalSales.toFixed(2)}`;
    if (reportRegularSales) reportRegularSales.textContent = `₱${regularSales.toFixed(2)}`;
    if (reportDiscountedSales) reportDiscountedSales.textContent = `₱${discountedSales.toFixed(2)}`;
    if (reportSeniorDiscounts) reportSeniorDiscounts.textContent = `₱${seniorDiscounts.toFixed(2)}`;
    if (reportPwdDiscounts) reportPwdDiscounts.textContent = `₱${pwdDiscounts.toFixed(2)}`;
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
            salesReportBody.innerHTML = `<tr><td colspan="9">No orders recorded yet.</td></tr>`;
            if (salesTransactionsBody) {
                salesTransactionsBody.innerHTML = `<tr><td colspan="12">No transactions recorded yet.</td></tr>`;
            }
            return;
        }

        reportDailySummary(savedOrders).forEach(summary => {
            const date = summary.date;
            salesReportBody.insertAdjacentHTML("beforeend", `
                <tr>
                    <td>${date}</td>
                    <td>${summary.total}</td>
                    <td>${summary.completed}</td>
                    <td>${summary.cancelled}</td>
                    <td><strong>₱${summary.sales.toFixed(2)}</strong></td>
                    <td>₱${summary.regularSales.toFixed(2)}</td>
                    <td>₱${summary.discountedSales.toFixed(2)}</td>
                    <td>₱${summary.seniorDiscounts.toFixed(2)}</td>
                    <td>₱${summary.pwdDiscounts.toFixed(2)}</td>
                </tr>
            `);
        });
    }

    if (salesTransactionsBody) {
        populateReportStaffFilter();
        const transactions = getFilteredTransactions();
        const subtitle = document.getElementById("reportTransactionsSubtitle");
        if (subtitle) {
            subtitle.textContent = transactions.length === savedOrders.length
                ? `Complete transaction history with staff accountability (${savedOrders.length})`
                : `Showing ${transactions.length} of ${savedOrders.length} transactions`;
        }
        salesTransactionsBody.innerHTML = transactions.length
            ? transactions.map(order => {
                const status = order.status || "Preparing";
                const products = order.items.map(item => `${item.quantity}x ${escapeReportHtml(item.name)}`).join(", ") || "Missing saved product details";
                const discountLabel = Number(order.discountAmount || 0) > 0
                    ? `-₱${Number(order.discountAmount).toFixed(2)}`
                    : "—";
                const staffName = order.staffName || "Unattributed";
                const staffId = order.staffId != null ? String(order.staffId) : "—";
                const subtotal = Number(order.subtotalBeforeDiscount ||
                    order.items.reduce((sum, item) => sum + item.price * item.quantity, 0));

                return `
                    <tr>
                        <td><strong>#${escapeReportHtml(order.databaseId ?? order.id)}</strong></td>
                        <td>${escapeReportHtml(order.id)}</td>
                        <td>${escapeReportHtml(staffName)}</td>
                        <td>${escapeReportHtml(staffId)}</td>
                        <td>${reportDateLabel(order.createdAt, true)}</td>
                        <td>${products}</td>
                        <td>${escapeReportHtml(order.paymentMethod || "—")}</td>
                        <td>₱${subtotal.toFixed(2)}</td>
                        <td>${discountLabel}</td>
                        <td><strong>₱${Number(order.total || 0).toFixed(2)}</strong></td>
                        <td>
                            <span class="status ${status.toLowerCase().replaceAll(" ", "-")}">${escapeReportHtml(status)}</span>
                            ${order.voidReason ? `<small class="void-reason">Reason: ${escapeReportHtml(order.voidReason)}</small>` : ""}
                        </td>
                        <td>
                            <button class="small-btn transaction-detail-btn" type="button" data-order-database-id="${escapeReportHtml(order.databaseId ?? "")}">View</button>
                        </td>
                    </tr>
                `;
            }).join("")
            : `<tr><td colspan="12">No transactions match the current filters.</td></tr>`;

        salesTransactionsBody.querySelectorAll(".transaction-detail-btn").forEach(button => {
            button.addEventListener("click", () => {
                void openTransactionDetail(button.dataset.orderDatabaseId);
            });
        });
    }
}

// Normalise any stored status into one of the four accountability states.
function transactionStatusGroup(status) {
    const value = String(status || "").trim().toLowerCase();
    if (["voided", "cancelled", "rejected"].includes(value)) return "voided";
    if (["refunded"].includes(value)) return "refunded";
    if (["completed", "delivered"].includes(value)) return "completed";
    return "pending";
}

let lastTransactionStaffOptions = "";
function populateReportStaffFilter() {
    const select = document.getElementById("reportStaffFilter");
    if (!select) return;
    const options = new Map();
    reportOrders.forEach(order => {
        if (order.staffId == null) return;
        const label = order.staffName || `Staff ${order.staffId}`;
        options.set(String(order.staffId), `${label} (#${order.staffId})`);
    });
    const signature = [...options.entries()].map(([id, label]) => `${id}:${label}`).join("|");
    if (signature === lastTransactionStaffOptions) return;
    lastTransactionStaffOptions = signature;
    const selected = select.value;
    select.replaceChildren();
    const all = document.createElement("option");
    all.value = "";
    all.textContent = "All staff";
    select.appendChild(all);
    [...options.entries()]
        .sort((a, b) => a[1].localeCompare(b[1]))
        .forEach(([id, label]) => {
            const option = document.createElement("option");
            option.value = id;
            option.textContent = label;
            select.appendChild(option);
        });
    if ([...select.options].some(option => option.value === selected)) {
        select.value = selected;
    }
}

function getFilteredTransactions() {
    let orders = getOrdersForReport();
    const staffId = document.getElementById("reportStaffFilter")?.value || "";
    const staffIdSearch = document.getElementById("reportStaffIdFilter")?.value.trim() || "";
    const statusFilter = document.getElementById("reportStatusFilter")?.value || "";
    const transactionSearch = document.getElementById("reportTransactionFilter")?.value
        .trim().replace(/^#/, "") || "";
    const dateFilter = document.getElementById("reportDateFilter")?.value || "";

    if (staffId) {
        orders = orders.filter(order => String(order.staffId) === staffId);
    }
    if (staffIdSearch) {
        orders = orders.filter(order => order.staffId != null &&
            String(order.staffId).includes(staffIdSearch));
    }
    if (statusFilter) {
        const wanted = transactionStatusGroup(statusFilter);
        orders = orders.filter(order => transactionStatusGroup(order.status) === wanted);
    }
    if (transactionSearch) {
        const needle = transactionSearch.toLowerCase();
        orders = orders.filter(order =>
            String(order.databaseId ?? "").includes(needle) ||
            String(order.id ?? "").toLowerCase().includes(needle) ||
            String(order.orderNumber ?? "").toLowerCase().includes(needle));
    }
    if (dateFilter) {
        orders = orders.filter(order => reportDateKey(order.createdAt) === dateFilter);
    }

    return orders.slice().sort((a, b) =>
        (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0));
}

function clearReportFilters() {
    [
        "reportStaffFilter",
        "reportStaffIdFilter",
        "reportStatusFilter",
        "reportTransactionFilter",
        "reportDateFilter"
    ].forEach(id => {
        const element = document.getElementById(id);
        if (element) element.value = "";
    });
    renderSalesReports();
}

let transactionDetailRequestToken = 0;
function closeTransactionDetail() {
    const modal = document.getElementById("transactionDetailModal");
    if (modal) {
        modal.classList.add("hidden");
        modal.setAttribute("aria-hidden", "true");
    }
    transactionDetailRequestToken++;
}

function transactionDetailRow(label, value) {
    return `<div class="order-view-row"><span>${escapeReportHtml(label)}</span><strong>${value}</strong></div>`;
}

function renderTransactionDetail(data) {
    const order = data.order || {};
    const staff = data.staff;
    const items = Array.isArray(order.order_items) ? order.order_items : [];
    const payments = Array.isArray(order.payments) ? order.payments : [];
    const discountDetails = Array.isArray(order.discount_details) ? order.discount_details : [];
    const voidAudit = Array.isArray(data.void_audit) ? data.void_audit : [];
    const managerAuth = Array.isArray(data.manager_authorizations) ? data.manager_authorizations : [];
    const status = order.status || "Pending";

    const itemRows = items.length
        ? items.map(item => `<div class="receipt-row"><span>${Number(item.quantity)}x ${escapeReportHtml(item.product_name)}</span><strong>₱${(Number(item.price || 0) * Number(item.quantity || 0)).toFixed(2)}</strong></div>`).join("")
        : `<p class="discount-empty-state">No saved line items.</p>`;

    const paymentRows = payments.length
        ? payments.map(payment => `<div class="receipt-row"><span>${escapeReportHtml(payment.payment_method)} · ${escapeReportHtml(payment.status)}${payment.paid_at ? ` · ${reportDateLabel(payment.paid_at, true)}` : ""}</span><strong>₱${Number(payment.amount || 0).toFixed(2)}</strong></div>`).join("")
        : `<p class="discount-empty-state">No payment recorded.</p>`;

    const discountRows = discountDetails.length
        ? discountDetails.map(detail => `<div class="receipt-row receipt-discount-beneficiary"><span>${escapeReportHtml(detail.type === "SC" ? "Senior Citizen" : "PWD")}: ${escapeReportHtml(detail.beneficiary_name || "")} <small>${escapeReportHtml(detail.id_type || "")} · Ref ${escapeReportHtml(detail.reference_masked || "")}</small></span><strong>-₱${Number(detail.discount_amount || 0).toFixed(2)}</strong></div>`).join("")
        : `<p class="discount-empty-state">No statutory discount applied.</p>`;

    const staffBlock = staff
        ? `
            ${transactionDetailRow("Staff name", escapeReportHtml(staff.name || order.staff_name || "—"))}
            ${transactionDetailRow("Staff ID", escapeReportHtml(staff.id))}
            ${transactionDetailRow("Staff role", escapeReportHtml(staff.role || "—"))}
            ${transactionDetailRow("Staff account", staff.active === false ? "Deactivated (history retained)" : "Active")}
        `
        : `
            ${transactionDetailRow("Staff name", escapeReportHtml(order.staff_name || "Unattributed"))}
            ${transactionDetailRow("Staff ID", order.staff_id != null ? escapeReportHtml(order.staff_id) : "—")}
            <p class="void-order-notice">No linked staff record was found for this transaction. This may be a legacy order created before staff attribution was enforced.</p>
        `;

    const managerRows = managerAuth.length
        ? managerAuth.map(entry => `<div class="receipt-row"><span>${escapeReportHtml(entry.operation)} · ${escapeReportHtml(entry.result)}${entry.requesting_staff_name ? ` · ${escapeReportHtml(entry.requesting_staff_name)}` : ""}</span><small>${reportDateLabel(entry.created_at, true)}</small></div>`).join("")
        : `<p class="discount-empty-state">No manager authorization records.</p>`;

    const voidRows = voidAudit.length
        ? voidAudit.map(entry => `
            <div class="transaction-detail-section">
                ${transactionDetailRow("Voided by", escapeReportHtml(entry.requesting_staff_name || "—"))}
                ${transactionDetailRow("Void reason", escapeReportHtml(entry.reason || "—"))}
                ${transactionDetailRow("Original amount", `₱${Number(entry.original_amount || 0).toFixed(2)}`)}
                ${transactionDetailRow("Payment status at void", escapeReportHtml(entry.payment_status || "—"))}
                ${transactionDetailRow("Inventory restored", entry.inventory_restored ? "Yes" : "No")}
                ${transactionDetailRow("Voided at", reportDateLabel(entry.created_at, true))}
            </div>
        `).join("")
        : `<p class="discount-empty-state">No void or refund history for this transaction.</p>`;

    return `
        <section class="transaction-detail-section">
            <h4>Transaction</h4>
            ${transactionDetailRow("Transaction ID", escapeReportHtml(order.id))}
            ${transactionDetailRow("Order number", escapeReportHtml(order.order_number || "—"))}
            ${transactionDetailRow("Date and time", reportDateLabel(order.created_at || order.confirmed_at, true))}
            ${transactionDetailRow("Type", escapeReportHtml(order.order_type || "—"))}
            ${transactionDetailRow("Status", `<span class="status ${status.toLowerCase().replaceAll(" ", "-")}">${escapeReportHtml(status)}</span>`)}
        </section>

        <section class="transaction-detail-section">
            <h4>Staff accountability</h4>
            ${staffBlock}
        </section>

        <section class="transaction-detail-section">
            <h4>Order details</h4>
            <div class="receipt-items">${itemRows}</div>
        </section>

        <section class="transaction-detail-section">
            <h4>Payment</h4>
            ${transactionDetailRow("Payment method", escapeReportHtml(order.payment_method || "—"))}
            ${paymentRows}
            ${transactionDetailRow("Subtotal", `₱${Number(order.subtotal_before_discount || 0).toFixed(2)}`)}
            ${transactionDetailRow("Discount", `-₱${Number(order.discount_amount || 0).toFixed(2)}`)}
            ${Number(order.vat_removed || 0) > 0 ? transactionDetailRow("VAT removed", `-₱${Number(order.vat_removed || 0).toFixed(2)}`) : ""}
            ${Number(order.delivery_fee || 0) > 0 ? transactionDetailRow("Delivery fee", `₱${Number(order.delivery_fee || 0).toFixed(2)}`) : ""}
            ${transactionDetailRow("Total amount", `<strong>₱${Number(order.total || 0).toFixed(2)}</strong>`)}
        </section>

        <section class="transaction-detail-section">
            <h4>Applied discounts</h4>
            ${discountRows}
        </section>

        <section class="transaction-detail-section">
            <h4>Manager authorization records</h4>
            ${managerRows}
        </section>

        <section class="transaction-detail-section">
            <h4>Void / refund history</h4>
            ${voidRows}
        </section>
    `;
}

async function openTransactionDetail(databaseId) {
    if (!databaseId || !window.posBackend?.getAdminOrderAudit) return;
    const modal = document.getElementById("transactionDetailModal");
    const content = document.getElementById("transactionDetailContent");
    if (!modal || !content) return;

    const token = ++transactionDetailRequestToken;
    content.innerHTML = `<p class="transaction-detail-loading">Loading transaction record...</p>`;
    modal.classList.remove("hidden");
    modal.setAttribute("aria-hidden", "false");

    try {
        const data = await window.posBackend.getAdminOrderAudit(databaseId);
        if (token !== transactionDetailRequestToken) return;
        content.innerHTML = renderTransactionDetail(data);
    } catch (error) {
        if (token !== transactionDetailRequestToken) return;
        content.innerHTML = `<p class="void-order-error">Could not load the transaction record: ${escapeReportHtml(error.message)}</p>`;
    }
}

function escapeReportHtml(value) {
    const span = document.createElement("span");
    span.textContent = String(value);
    return span.innerHTML;
}
async function exportSalesReport() {
    if (!await updateSalesReports()) {
        alert("Export cancelled: saved transactions could not be retrieved.");
        return;
    }
    const orders = getOrdersForReport();
    const activeOrders = orders.filter(isValidSale);
    const totalSales = activeOrders.reduce((sum, order) => sum + Number(order.total || 0), 0);
    const cancelledOrders = orders.filter(order =>
        ["Cancelled", "Rejected", "VOIDED"].includes(order.status)
    ).length;
    const averageOrder = activeOrders.length ? totalSales / activeOrders.length : 0;
    const regularSales = activeOrders.reduce(
        (sum, order) => sum + (isDiscountedSale(order) ? 0 : Number(order.total || 0)),
        0
    );
    const discountedSales = activeOrders.reduce(
        (sum, order) => sum + (isDiscountedSale(order) ? Number(order.total || 0) : 0),
        0
    );
    const seniorDiscounts = activeOrders.reduce(
        (sum, order) => sum + Number(order.seniorDiscountAmount || 0),
        0
    );
    const pwdDiscounts = activeOrders.reduce(
        (sum, order) => sum + Number(order.pwdDiscountAmount || 0),
        0
    );
    const escapeCsv = value => `"${String(value ?? "").replaceAll('"', '""')}"`;
    const formatDate = order => reportDateLabel(order.createdAt, true);
    const rows = [
        [`Sales Report — ${document.getElementById("reportPeriod")?.value || "Today"}`],
        ["Generated", new Date().toLocaleString("en-US")],
        [],
        ["Summary"],
        ["Total Sales", totalSales.toFixed(2)],
        ["Regular Sales", regularSales.toFixed(2)],
        ["Discounted Sales", discountedSales.toFixed(2)],
        ["Senior Citizen Discounts", seniorDiscounts.toFixed(2)],
        ["PWD Discounts", pwdDiscounts.toFixed(2)],
        ["Total Orders", orders.length],
        ["Average Order", averageOrder.toFixed(2)],
        ["Cancelled / Voided Orders", cancelledOrders],
        [],
        [
            "Date", "Total Orders", "Completed", "Cancelled / Voided", "Total Sales",
            "Regular Sales", "Discounted Sales", "SC Discounts", "PWD Discounts"
        ],
        ...reportDailySummary(orders).map(day => [
            day.date, day.total, day.completed, day.cancelled, day.sales.toFixed(2),
            day.regularSales.toFixed(2), day.discountedSales.toFixed(2),
            day.seniorDiscounts.toFixed(2), day.pwdDiscounts.toFixed(2)
        ]),
        [],
        [
            "Transaction ID", "Order Number", "Staff Name", "Staff ID", "Date and Time",
            "Order Details", "Payment", "Subtotal", "Discount", "Total", "Status",
            "Void reason", "Discount type", "SC discount", "PWD discount"
        ]
    ];

    orders.slice().reverse().forEach(order => {
        const subtotal = Number(order.subtotalBeforeDiscount ||
            order.items.reduce((sum, item) => sum + item.price * item.quantity, 0));
        rows.push([
            order.databaseId ?? order.id,
            order.orderNumber ?? order.id,
            order.staffName || "Unattributed",
            order.staffId ?? "",
            formatDate(order),
            order.items.map(item => `${item.quantity}x ${item.name}`).join(", "),
            order.paymentMethod || "",
            subtotal.toFixed(2),
            Number(order.discountAmount || 0).toFixed(2),
            Number(order.total || 0).toFixed(2),
            order.status || "Pending",
            order.voidReason || "",
            order.discountType || "",
            Number(order.seniorDiscountAmount || 0).toFixed(2),
            Number(order.pwdDiscountAmount || 0).toFixed(2)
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
[
    "reportStaffFilter",
    "reportStaffIdFilter",
    "reportStatusFilter",
    "reportTransactionFilter",
    "reportDateFilter"
].forEach(id => {
    const element = document.getElementById(id);
    if (!element) return;
    element.addEventListener(element.tagName === "SELECT" ? "change" : "input", () => {
        renderSalesReports();
    });
});
document.getElementById("clearReportFilters")?.addEventListener("click", clearReportFilters);
document.getElementById("transactionDetailModal")?.addEventListener("click", event => {
    if (event.target.id === "transactionDetailModal") closeTransactionDetail();
});
document.getElementById("managerPinChangeForm")?.addEventListener(
    "submit",
    async event => {
        event.preventDefault();
        const form = event.currentTarget;
        const newPin = document.getElementById("managerNewPin").value;
        const confirmPin = document.getElementById("managerConfirmPin").value;
        const message = document.getElementById("managerPinChangeMessage");

        message.textContent = "";
        message.classList.remove("backend-error");
        try {
            const authorized = window.managerAuth?.hasAuthorization(
                "manager_pin_change"
            ) || await window.requestManagerAuthorization("manager_pin_change");
            if (!authorized) return;

            await window.posBackend.changeManagerPin(newPin, confirmPin);
            form.reset();
            window.managerAuth.clearAuthorization();
            document.getElementById("managerAccessMessage").textContent =
                "Manager PIN updated. Verify again to reopen the Admin Dashboard.";
            window.showHomePage();
        } catch (error) {
            message.textContent = error.message;
            message.classList.add("backend-error");
        }
    }
);

function updateDashboard() {
    if (document.body.dataset.interface !== "admin") return;

    const orders = backendOrders.map(mapSavedOrder);
    const todayKey = new Date().toDateString();
    const todayOrders = orders.filter(order => order.createdAt && new Date(order.createdAt).toDateString() === todayKey);
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    const yesterdayOrders = orders.filter(order => order.createdAt && new Date(order.createdAt).toDateString() === yesterday.toDateString());
    const todaySales = todayOrders.filter(order => !["Cancelled", "Rejected", "Refunded", "VOIDED"].includes(order.status)).reduce((sum, order) => sum + Number(order.total || 0), 0);
    const yesterdaySales = yesterdayOrders.filter(order => !["Cancelled", "Rejected", "Refunded", "VOIDED"].includes(order.status)).reduce((sum, order) => sum + Number(order.total || 0), 0);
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
        const recentOrders = orders.slice(-5).reverse();
        recentOrdersElement.innerHTML = recentOrders.map(order => `
            <tr>
                <td><strong>${order.id}</strong></td>
                <td>${order.deliveryChannel ? `${order.deliveryChannel} #${order.deliveryOrderNumber}` : order.table}</td>
                <td>${order.items.map(item => `${item.quantity}x ${item.name}`).join(", ")}</td>
                <td>${order.staffName || "—"}</td>
                <td>₱${Number(order.total || 0).toFixed(2)}</td>
                <td>${order.paymentMethod || "â€”"}</td>
                <td><span class="status ${(order.status || "Preparing").toLowerCase().replaceAll(" ", "-")}">${order.status || "Preparing"}</span></td>
                <td>
                    <button class="recent-order-void" type="button" ${orderCanBeVoided(order) ? "" : "hidden"}>
                        Void
                    </button>
                    <button class="recent-order-delete" type="button" title="Delete order" aria-label="Delete order ${order.id}" ${order.isConfirmed || order.inventoryDeducted || order.status === "VOIDED" ? "hidden" : ""}>
                        <i class="fa-solid fa-trash-can"></i>
                    </button>
                </td>
            </tr>
        `).join("");

        recentOrdersElement.querySelectorAll("tr").forEach((row, index) => {
            row.dataset.orderId = String(recentOrders[index].id);
            row.orderData = recentOrders[index];
        });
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
                return !["Cancelled", "Rejected", "Refunded", "VOIDED"].includes(order.status) &&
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
        if (!activeStaffSession) {
            showPOSSyncMessage(
                "A staff member must be clocked in before deleting orders.",
                "error"
            );
            return;
        }
        const authorized = await window.requestManagerAuthorization(
            "order_void",
            { action: "delete_all" }
        );
        if (!authorized) return;
        await window.posBackend.deleteOrders();
        window.managerAuth?.clearAuthorization("order_void");
    } catch (error) {
        window.managerAuth?.clearAuthorization("order_void");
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
    try {
        const refreshed = await refreshOrdersFromBackend();
        if (!refreshed) {
            showPOSSyncMessage("Could not refresh orders from the database.", "error");
        }
    } catch (error) {
        showPOSSyncMessage(
            `Could not refresh orders from the database: ${error.message}`,
            "error"
        );
    }
}

function readStoredOrders() {
    const storedOrders = readStoredData("foodHubOrders");
    return Array.isArray(storedOrders) ? storedOrders : [];
}

function menuOrderMatches(order, orderId, databaseId) {
    if (String(order?.id) === orderId) {
        return true;
    }

    return databaseId != null && String(order?.databaseId) === String(databaseId);
}

// Deletes one order from the browser cache and every list that mirrors it.
function removeOrderFromLocalState(orderId, databaseId) {
    writeStoredData(
        "foodHubOrders",
        readStoredOrders().filter(order => !menuOrderMatches(order, orderId, databaseId))
    );

    const storedStatuses = readStoredData("foodHubOrderStatuses");
    if (storedStatuses && typeof storedStatuses === "object" && orderId in storedStatuses) {
        delete storedStatuses[orderId];
        writeStoredData("foodHubOrderStatuses", storedStatuses);
    }

    const kitchenOrders = readStoredData("foodHubKitchenOrders");
    if (Array.isArray(kitchenOrders)) {
        writeStoredData(
            "foodHubKitchenOrders",
            kitchenOrders.filter(order => !menuOrderMatches(order, orderId, databaseId))
        );
    }

    delete pendingKitchenOrders[orderId];
}

function removeOrderRowsFromView(orderId) {
    Array.from(document.querySelectorAll("#ordersTableBody tr"))
        .filter(row => String(row.dataset.orderId) === orderId)
        .forEach(row => row.remove());

    Array.from(document.querySelectorAll("#kitchen .kitchen-card"))
        .filter(card => String(card.dataset.orderId) === orderId)
        .forEach(card => card.remove());

    updateKitchenCounts();
}

async function deleteRecentOrder(orderId) {
    if (!orderId) return;

    const normalizedId = String(orderId);
    const order = readStoredOrders().find(item => String(item.id) === normalizedId);
    const databaseId = order?.databaseId ?? null;

    if (!confirm(`Delete order ${normalizedId}? Confirmed orders are kept for sales and inventory audit.`)) {
        return;
    }

    if (!activeStaffSession) {
        showPOSSyncMessage(
            "A staff member must be clocked in before deleting orders.",
            "error"
        );
        return;
    }
    if (databaseId == null || !window.posBackend?.deleteOrder) {
        showPOSSyncMessage(
            "This order is not saved in the shared database and cannot be deleted here.",
            "error"
        );
        return;
    }

    try {
        const authorized = await window.requestManagerAuthorization(
            "order_void",
            { action: "delete", order_id: Number(databaseId) }
        );
        if (!authorized) return;
        await window.posBackend.deleteOrder(databaseId);
        window.managerAuth?.clearAuthorization("order_void");
    } catch (error) {
        window.managerAuth?.clearAuthorization("order_void");
        showPOSSyncMessage(`Could not delete ${normalizedId}: ${error.message}`, "error");
        return;
    }

    removeOrderFromLocalState(normalizedId, databaseId);
    removeOrderRowsFromView(normalizedId);
    updateTotalOrders();
    updateSalesReports();
    updateDashboard();
    showPOSSyncMessage(`${normalizedId} was deleted.`);
}

document.getElementById("dashboardRecentOrders")?.addEventListener("click", event => {
    const voidButton = event.target.closest(".recent-order-void");
    if (voidButton) {
        const row = voidButton.closest("tr");
        if (row?.orderData) openVoidOrderModal(row.orderData);
        return;
    }

    const deleteButton = event.target.closest(".recent-order-delete");
    if (!deleteButton) return;

    const row = deleteButton.closest("tr");
    void deleteRecentOrder(row?.dataset.orderId);
});

function removeOrderHistoryFromView() {
    document.getElementById("ordersTableBody")?.replaceChildren();
    document.getElementById("preparingKitchenOrders")?.replaceChildren();
    document.getElementById("servingKitchenOrders")?.replaceChildren();
    document.querySelectorAll("#dashboard table tbody tr").forEach(row => row.remove());
    document.querySelectorAll("#kitchen .kitchen-card").forEach(card => card.remove());
    Object.keys(pendingKitchenOrders).forEach(orderId => delete pendingKitchenOrders[orderId]);
    updateKitchenCounts();
}

window.clearManagerWorkspaceData = function () {
    backendOrders = [];
    backendInventory = [];
    reportOrders = [];
    const cachedOrders = readStoredOrders();
    const today = new Date().toDateString();
    const operationalOrders = cachedOrders.filter(order =>
        ["New", "Preparing", "Ready for Pickup", "Ready for Dispatch",
            "Out for Delivery"].includes(order.status) ||
        (order.createdAt && new Date(order.createdAt).toDateString() === today)
    );
    writeStoredData("foodHubOrders", operationalOrders);
    const retainedOrderIds = new Set(operationalOrders.map(order => String(order.id)));
    const orderStatuses = readStoredData("foodHubOrderStatuses");
    if (orderStatuses && typeof orderStatuses === "object") {
        Object.keys(orderStatuses).forEach(id => {
            if (!retainedOrderIds.has(String(id))) delete orderStatuses[id];
        });
        writeStoredData("foodHubOrderStatuses", orderStatuses);
    }
    writeStoredData("foodHubKitchenOrders", []);
    writeStoredData("foodHubInventory", []);
    removeOrderHistoryFromView();
    [
        "salesReportBody",
        "salesTransactionsBody",
        "dashboardRecentOrders",
        "inventoryTableBody",
        "inventoryMovementsBody"
    ].forEach(id => document.getElementById(id)?.replaceChildren());
    [
        "reportTotalSales",
        "reportTotalOrders",
        "reportAverageOrder",
        "reportCancelledOrders",
        "dashboardTodaySales",
        "dashboardCompletedOrders",
        "dashboardCompletionRate",
        "dashboardLowStock",
        "dashboardSalesChange",
        "dashboardOrdersChange"
    ].forEach(id => {
        const element = document.getElementById(id);
        if (element) element.textContent = "—";
    });
    document.getElementById("dashboardTopProducts")?.replaceChildren();

    const staff = getStaffData();
    staff.forEach(member => {
        if (member.demoLocal) return;
        ["email", "contact", "contact_information", "valid_id_type", "valid_id_reference",
            "face_verification_status", "face_verification_date",
            "identity_provider_reference"]
            .forEach(field => delete member[field]);
    });
    writeStoredData("foodHubStaff", staff);
};

function updateInventoryStats() {
    if (document.body.dataset.interface !== "admin") return;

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
        if (
            document.body.dataset.interface !== "admin" ||
            !window.managerAuth?.hasAuthorization("admin_dashboard")
        ) return;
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
        const authorized = await window.requestManagerAuthorization(
            "inventory_adjustment",
            { action: "prep_batch" }
        );
        if (!authorized) return;
        const result = await window.posBackend.recordPrepBatch(batchPayload);
        window.managerAuth?.clearAuthorization("inventory_adjustment");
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
        window.managerAuth?.clearAuthorization("inventory_adjustment");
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
        if (!savedItem) return;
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
        if (!row.dataset.databaseId) {
            showPOSSyncMessage(
                "This inventory item is not saved in the shared database, so it cannot be deleted here.",
                "error"
            );
            return;
        }
        try {
            const inventoryId = Number(row.dataset.databaseId);
            const authorized = await window.requestManagerAuthorization(
                "inventory_adjustment",
                { action: "delete", inventory_id: inventoryId }
            );
            if (!authorized) return;
            await window.posBackend.deleteInventory(row.dataset.databaseId);
            window.managerAuth?.clearAuthorization("inventory_adjustment");
        } catch (error) {
            window.managerAuth?.clearAuthorization("inventory_adjustment");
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

    try {
        const authorized = await window.requestManagerAuthorization(
            "inventory_adjustment",
            { action: "delete_all" }
        );
        if (!authorized) return;
        await window.posBackend.deleteAllInventory();
        window.managerAuth?.clearAuthorization("inventory_adjustment");
    } catch (error) {
        window.managerAuth?.clearAuthorization("inventory_adjustment");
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
    document.getElementById("productDiscountEligibleInput").checked =
        draft.discountEligible === true;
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
        discountEligible: document.getElementById("productDiscountEligibleInput").checked,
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
    document.getElementById("productDiscountEligibleInput").checked =
        card.dataset.discountEligible === "true";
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
    document.getElementById("productDiscountEligibleInput").checked = false;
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
        const discountEligible = document.getElementById(
            "productDiscountEligibleInput"
        ).checked;
        const previousDiscountEligibility =
            cardBeingEdited?.dataset.discountEligible === "true";
        let recipe;

        if (discountEligible !== previousDiscountEligibility) {
            const authorized = await window.requestManagerAuthorization(
                "restricted_discount",
                {
                    action: "product_discount_eligibility",
                    product_id: cardBeingEdited?.dataset.databaseId
                        ? Number(cardBeingEdited.dataset.databaseId)
                        : null
                }
            );
            if (!authorized) return;
        }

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
            discountEligible,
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
                recipe,
                discountEligible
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
            const posCard = createPosProductCard(
                name,
                price,
                category,
                description,
                available,
                image,
                discountEligible
            );
            if (product.databaseId != null) {
                posCard.dataset.databaseId = product.databaseId;
            }
            document.querySelector("#pos .food-grid")?.appendChild(posCard);
            productAvailability[name] = available;
        } else {
            cardBeingEdited.dataset.productName = name;
            cardBeingEdited.dataset.productCategory = category;
            cardBeingEdited.dataset.productAvailable = String(available);
            cardBeingEdited.dataset.discountEligible = String(discountEligible);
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
        const syncTask = retryPendingProductSync(true);
        if (discountEligible !== previousDiscountEligibility) {
            await syncTask;
            window.managerAuth?.clearAuthorization("restricted_discount");
        } else {
            void syncTask;
        }
    } finally {
        productSaveInProgress = false;
        if (saveButton) {
            saveButton.disabled = false;
            saveButton.textContent = saveButtonLabel;
        }
    }
}

function createProductCard(name, price, category, description, available, image, recipe = {}, discountEligible = false) {
    const card = document.createElement("div");
    card.className = "food-card product-card";
    card.dataset.productName = name;
    card.dataset.productCategory = category;
    card.dataset.productAvailable = String(available);
    card.dataset.discountEligible = String(discountEligible);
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

function createPosProductCard(name, price, category, description, available, image, discountEligible = false) {
    const card = document.createElement("div");
    card.className = `food-card${available ? "" : " product-unavailable"}`;
    card.dataset.productCategory = category;
    card.dataset.discountEligible = String(discountEligible);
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
            databaseId: product?.databaseId || null,
            discountEligible: product?.discountEligible === true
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
    const discountPreview = calculateCheckoutDiscountPreview();

    document.getElementById("subtotal").textContent =
        `₱${subtotal.toFixed(2)}`;
    document.getElementById("discountTotal").textContent =
        `₱${discountPreview.discountAmount.toFixed(2)}`;
    document.getElementById("vatRemovedTotal").textContent =
        `₱${discountPreview.vatRemoved.toFixed(2)}`;

    document.getElementById("total").textContent =
        `₱${discountPreview.total.toFixed(2)}`;

    updateCheckoutDiscountSummary(discountPreview);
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
        discountBeneficiaries = [];

        renderCart();
        renderDiscountBeneficiaries();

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
    renderDiscountBeneficiaries();
    updateTotal();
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
    document.querySelector(".checkout-discount").hidden = false;
}

function escapeDiscountHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, character => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
    })[character]);
}

function findCartProduct(item) {
    return getProductData().find(product =>
        item.databaseId != null &&
        String(product.databaseId) === String(item.databaseId)
    ) || getProductData().find(product =>
        String(product.name || "").trim().toLowerCase() ===
        String(item.name || "").trim().toLowerCase()
    );
}

function calculateCheckoutDiscountPreview() {
    const subtotalCents = cart.reduce(
        (sum, item) => sum + Math.round(Number(item.price || 0) * 100) *
            Number(item.quantity || 0),
        0
    );
    const allocationsByProduct = new Map();
    let qualifiedGrossCents = 0;
    let vatExemptSalesCents = 0;
    let vatRemovedCents = 0;
    let seniorDiscountCents = 0;
    let pwdDiscountCents = 0;

    discountBeneficiaries.forEach(beneficiary => {
        let beneficiaryGrossCents = 0;
        Object.entries(beneficiary.allocations || {}).forEach(([productId, rawQuantity]) => {
            const quantity = Number(rawQuantity || 0);
            if (!Number.isInteger(quantity) || quantity <= 0) return;
            const item = cart.find(cartItem =>
                String(cartItem.databaseId) === String(productId)
            );
            if (!item) return;
            const product = findCartProduct(item);
            if (product?.discountEligible !== true) return;
            const previousAllocation =
                allocationsByProduct.get(String(productId)) || 0;
            const eligibleQuantity = Math.min(
                quantity,
                Math.max(0, Number(item.quantity || 0) - previousAllocation)
            );
            if (!eligibleQuantity) return;
            const grossCents =
                Math.round(Number(item.price || 0) * 100) * eligibleQuantity;
            beneficiaryGrossCents += grossCents;
            allocationsByProduct.set(
                String(productId),
                previousAllocation + eligibleQuantity
            );
        });

        if (!beneficiaryGrossCents) return;
        const exemptSalesCents = Math.round(beneficiaryGrossCents * 100 / 112);
        const discountCents = Math.round(exemptSalesCents * 0.2);
        qualifiedGrossCents += beneficiaryGrossCents;
        vatExemptSalesCents += exemptSalesCents;
        vatRemovedCents += beneficiaryGrossCents - exemptSalesCents;
        if (beneficiary.type === "SC") {
            seniorDiscountCents += discountCents;
        } else {
            pwdDiscountCents += discountCents;
        }
    });

    const deliveryFeeCents = Math.round((getDeliveryFee() || 0) * 100);
    const vatAmountCents = Math.round(
        Math.max(0, subtotalCents - qualifiedGrossCents) * 12 / 112
    );
    const discountCents = seniorDiscountCents + pwdDiscountCents;
    const totalCents = subtotalCents - vatRemovedCents - discountCents +
        deliveryFeeCents;

    return {
        subtotal: subtotalCents / 100,
        discountAmount: discountCents / 100,
        seniorDiscountAmount: seniorDiscountCents / 100,
        pwdDiscountAmount: pwdDiscountCents / 100,
        vatExemptSales: vatExemptSalesCents / 100,
        vatRemoved: vatRemovedCents / 100,
        vatAmount: vatAmountCents / 100,
        deliveryFee: deliveryFeeCents / 100,
        total: totalCents / 100,
        allocationsByProduct
    };
}

function updateCheckoutDiscountSummary(preview) {
    const values = {
        checkoutOriginalSubtotal: preview.subtotal,
        checkoutVatExemptSales: preview.vatExemptSales,
        checkoutVatRemoved: preview.vatRemoved,
        checkoutVatAmount: preview.vatAmount,
        checkoutSeniorDiscount: preview.seniorDiscountAmount,
        checkoutPwdDiscount: preview.pwdDiscountAmount,
        checkoutDeliveryFee: preview.deliveryFee,
        checkoutFinalTotal: preview.total
    };
    Object.entries(values).forEach(([id, value]) => {
        const element = document.getElementById(id);
        if (element) element.textContent = `₱${Number(value || 0).toFixed(2)}`;
    });
}

function getDiscountValidationMessage() {
    if (!discountBeneficiaries.length) return "";
    const seenReferences = new Set();
    const allocatedByProduct = new Map();

    for (const beneficiary of discountBeneficiaries) {
        if (!beneficiary.name.trim()) {
            return "Enter the name of each eligible cardholder.";
        }
        if (!beneficiary.idType.trim()) {
            return "Enter the type of ID presented by each cardholder.";
        }
        const reference = beneficiary.idReference.trim().toUpperCase()
            .replace(/[^A-Z0-9]/g, "");
        if (reference.length < 4) {
            return "Enter a valid ID/reference number for each cardholder.";
        }
        if (seenReferences.has(reference)) {
            return "The same eligibility ID cannot be applied more than once to one order.";
        }
        seenReferences.add(reference);

        let allocatedSomething = false;
        for (const [productId, rawQuantity] of Object.entries(beneficiary.allocations)) {
            const quantity = Number(rawQuantity || 0);
            if (!quantity) continue;
            if (!Number.isInteger(quantity) || quantity < 1) {
                return "Enter whole item quantities for each cardholder.";
            }
            const item = cart.find(cartItem =>
                String(cartItem.databaseId) === String(productId)
            );
            if (!item) {
                return "Remove discount portions for items that are no longer in this order.";
            }
            const product = findCartProduct(item);
            if (!product || product.discountEligible !== true) {
                return `${item.name} is not configured as eligible for statutory discounts.`;
            }
            const allocated = (allocatedByProduct.get(String(productId)) || 0) +
                quantity;
            if (allocated > Number(item.quantity || 0)) {
                return "Discounted quantities cannot exceed the quantities ordered.";
            }
            allocatedByProduct.set(String(productId), allocated);
            allocatedSomething = true;
        }
        if (!allocatedSomething) {
            return `Select the qualifying items consumed by ${beneficiary.name}.`;
        }
    }

    return "";
}

function renderDiscountBeneficiaries() {
    const container = document.getElementById("discountBeneficiaries");
    if (!container) return;
    if (!discountBeneficiaries.length) {
        container.innerHTML =
            '<p class="discount-empty-state">No statutory discount selected.</p>';
        const message = document.getElementById("discountValidationMessage");
        if (message) message.textContent = "";
        return;
    }

    container.innerHTML = discountBeneficiaries.map((beneficiary, index) => {
        const productRows = cart.map(item => {
            const product = findCartProduct(item);
            const productId = String(item.databaseId ?? "");
            const allocatedByOthers = discountBeneficiaries.reduce(
                (sum, other, otherIndex) => otherIndex === index
                    ? sum
                    : sum + Number(other.allocations?.[productId] || 0),
                0
            );
            const remaining = Math.max(
                0,
                Number(item.quantity || 0) - allocatedByOthers
            );
            const eligible = Boolean(
                product?.databaseId != null &&
                product.discountEligible === true
            );
            const value = Number(beneficiary.allocations[productId] || 0);
            return `
                <label class="discount-allocation-row">
                    <span>
                        <strong>${escapeDiscountHtml(item.name)}</strong>
                        <small>${eligible
                            ? `${remaining} of ${item.quantity} available`
                            : "Not configured as eligible"}</small>
                    </span>
                    <input type="number" min="0" max="${eligible ? remaining : 0}"
                        step="1" value="${value}" inputmode="numeric"
                        aria-label="Quantity of ${escapeDiscountHtml(item.name)} for cardholder ${index + 1}"
                        data-discount-beneficiary="${index}"
                        data-discount-product="${escapeDiscountHtml(productId)}"
                        ${eligible && remaining > 0 ? "" : "disabled"}>
                </label>
            `;
        }).join("");

        return `
            <section class="discount-beneficiary" aria-label="Eligible cardholder ${index + 1}">
                <div class="discount-beneficiary-heading">
                    <strong>Cardholder ${index + 1}</strong>
                    <button class="text-button" type="button"
                        data-remove-discount-beneficiary="${index}">Remove</button>
                </div>
                <label>Benefit type
                    <select data-discount-beneficiary="${index}" data-discount-field="type">
                        <option value="SC" ${beneficiary.type === "SC" ? "selected" : ""}>Senior Citizen (SC)</option>
                        <option value="PWD" ${beneficiary.type === "PWD" ? "selected" : ""}>Person with Disability (PWD)</option>
                    </select>
                </label>
                <label>Cardholder name
                    <input type="text" maxlength="120" autocomplete="off"
                        value="${escapeDiscountHtml(beneficiary.name)}"
                        data-discount-beneficiary="${index}" data-discount-field="name">
                </label>
                <div class="discount-id-fields">
                    <label>ID type
                        <input type="text" maxlength="60" autocomplete="off"
                            placeholder="SC/PWD ID or accepted government ID"
                            value="${escapeDiscountHtml(beneficiary.idType)}"
                            data-discount-beneficiary="${index}" data-discount-field="idType">
                    </label>
                    <label>ID/reference number
                        <input type="text" maxlength="80" autocomplete="off" autocapitalize="characters"
                            value="${escapeDiscountHtml(beneficiary.idReference)}"
                            data-discount-beneficiary="${index}" data-discount-field="idReference">
                    </label>
                </div>
                <div class="discount-allocation-list">
                    <strong>Qualifying items consumed by this cardholder</strong>
                    ${productRows || '<p class="discount-empty-state">Add items to the order first.</p>'}
                </div>
            </section>
        `;
    }).join("");

    const message = document.getElementById("discountValidationMessage");
    if (message) message.textContent = getDiscountValidationMessage();
}

function handleDiscountBeneficiaryInput(event) {
    const target = event.target;
    const beneficiaryIndex = Number(target.dataset.discountBeneficiary);
    const beneficiary = discountBeneficiaries[beneficiaryIndex];
    if (!beneficiary) return;

    if (target.dataset.discountProduct != null) {
        const productId = target.dataset.discountProduct;
        beneficiary.allocations[productId] = target.value === ""
            ? 0
            : Number(target.value);
    } else if (target.dataset.discountField) {
        const field = target.dataset.discountField;
        const stateField = {
            type: "type",
            name: "name",
            idType: "idType",
            idReference: "idReference"
        }[field];
        if (stateField) beneficiary[stateField] = target.value;
    } else {
        return;
    }

    const message = document.getElementById("discountValidationMessage");
    if (message) message.textContent = getDiscountValidationMessage();
    updateTotal();
}

document.getElementById("addDiscountBeneficiary")?.addEventListener(
    "click",
    () => {
        discountBeneficiaries.push({
            type: "SC",
            name: "",
            idType: "",
            idReference: "",
            allocations: {}
        });
        renderDiscountBeneficiaries();
        updateTotal();
    }
);
document.getElementById("discountBeneficiaries")?.addEventListener(
    "input",
    handleDiscountBeneficiaryInput
);
document.getElementById("discountBeneficiaries")?.addEventListener(
    "change",
    handleDiscountBeneficiaryInput
);
document.getElementById("discountBeneficiaries")?.addEventListener(
    "click",
    event => {
        const button = event.target.closest("[data-remove-discount-beneficiary]");
        if (!button) return;
        discountBeneficiaries.splice(
            Number(button.dataset.removeDiscountBeneficiary),
            1
        );
        renderDiscountBeneficiaries();
        updateTotal();
    }
);


function generateReceiptHtml(order) {
    const itemSubtotal = order.items.reduce(
        (sum, item) => sum + item.price * item.quantity,
        0
    );
    const subtotal = Number(order.subtotalBeforeDiscount || itemSubtotal);
    const cashierName = order.staffName || activeStaffSession?.staff_name || "Unknown";
    const transactionId = order.databaseId || order.id;
    const createdAt = order.createdAt ? new Date(order.createdAt) : new Date();
    const amountTendered = Number(order.paidAmount || order.total || 0);
    const change = Math.max(0, amountTendered - Number(order.total || 0));
    const discountType = order.discountType || (order.discountDetails?.length ? (order.discountDetails[0].type === "SC" ? "Senior Citizen" : "PWD") : null);
    const itemRows = order.items.map(item => `
        <div class="receipt-row">
            <span>${item.quantity}x ${escapeDiscountHtml(item.name)}</span>
            <span>₱${Number(item.price).toFixed(2)}</span>
            <strong>₱${(item.price * item.quantity).toFixed(2)}</strong>
        </div>
    `).join("");
    const discountRows = (order.discountDetails || []).map(detail => `
        <div class="receipt-row receipt-discount-beneficiary">
            <span>${escapeDiscountHtml(
                detail.type === "SC" ? "Senior Citizen" : "PWD"
            )}: ${escapeDiscountHtml(detail.beneficiary_name)}
                <small>${escapeDiscountHtml(detail.id_type)}</small>
            </span>
            <strong>-₱${Number(detail.discount_amount || 0).toFixed(2)}</strong>
        </div>
    `).join("");

    return `
        <div class="receipt-header">
            <h4>Edwin's Lomi House</h4>
            <small>Restaurant POS Receipt</small>
        </div>

        <div class="receipt-meta">
            <span>Transaction ID: ${escapeDiscountHtml(String(transactionId))}</span>
            <span>Order #: ${escapeDiscountHtml(String(order.orderNumber || order.id))}</span>
            <span>Date/Time: ${createdAt.toLocaleString()}</span>
            <span>Cashier: ${escapeDiscountHtml(cashierName)}</span>
            <span>Type: ${escapeDiscountHtml(order.type || "Dine-in")}</span>
            ${order.table ? `<span>Table: ${escapeDiscountHtml(order.table)}</span>` : ""}
            ${order.deliveryChannel ? `<span>Channel: ${escapeDiscountHtml(order.deliveryChannel)}</span>` : ""}
            ${order.deliveryOrderNumber ? `<span>App Order #: ${escapeDiscountHtml(order.deliveryOrderNumber)}</span>` : ""}
            ${order.reprinted ? `<span>REPRINTED RECEIPT</span>` : ""}
        </div>

        <div class="receipt-items">
            <div class="receipt-row"><span>Item</span><span>Price</span><strong>Subtotal</strong></div>
            ${itemRows}
        </div>

        <div class="receipt-total">
            <span>Original subtotal</span>
            <strong>₱${subtotal.toFixed(2)}</strong>
        </div>
        ${discountType ? `
            <div class="receipt-total">
                <span>Discount Type</span>
                <strong>${escapeDiscountHtml(discountType === "SC" ? "Senior Citizen" : discountType === "PWD" ? "PWD" : discountType)}</strong>
            </div>
        ` : ""}
        ${Number(order.vatExemptSales || 0) > 0 ? `
            <div class="receipt-total">
                <span>VAT-exempt eligible sales</span>
                <strong>₱${Number(order.vatExemptSales).toFixed(2)}</strong>
            </div>
            <div class="receipt-total">
                <span>VAT removed</span>
                <strong>-₱${Number(order.vatRemoved || 0).toFixed(2)}</strong>
            </div>
        ` : ""}
        ${discountRows}
        ${Number(order.discountAmount || 0) > 0 ? `
            <div class="receipt-total">
                <span>Discount Amount</span>
                <strong>-₱${Number(order.discountAmount).toFixed(2)}</strong>
            </div>
        ` : ""}
        ${Number(order.vatAmount || 0) > 0 ? `
            <div class="receipt-total">
                <span>VAT included on other items</span>
                <strong>₱${Number(order.vatAmount).toFixed(2)}</strong>
            </div>
        ` : ""}

        <div class="receipt-total">
            <span>Payment Method</span>
            <strong>${escapeDiscountHtml(order.paymentMethod || "—")}</strong>
        </div>

        ${order.deliveryFee != null ? `
            <div class="receipt-total">
                <span>Delivery Fee</span>
                <strong>₱${Number(order.deliveryFee).toFixed(2)}</strong>
            </div>
        ` : ""}

        <div class="receipt-total">
            <span>Amount Tendered</span>
            <strong>₱${amountTendered.toFixed(2)}</strong>
        </div>
        <div class="receipt-total">
            <span>Change</span>
            <strong>₱${change.toFixed(2)}</strong>
        </div>

        <div class="receipt-total grand-total">
            <span>Final Amount Payable</span>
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

async function getIdempotencyKey(storageKey, payload) {
    if (!window.crypto?.subtle || !window.TextEncoder) {
        throw new Error(
            "A secure browser connection is required to process an order safely."
        );
    }
    const bytes = new TextEncoder().encode(JSON.stringify(payload));
    const digest = await window.crypto.subtle.digest("SHA-256", bytes);
    const fingerprint = Array.from(new Uint8Array(digest))
        .map(byte => byte.toString(16).padStart(2, "0"))
        .join("");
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
    const saved = writeStoredData(storageKey, { key, fingerprint });
    if (!saved && payload.discount_beneficiaries?.length) {
        throw new Error(
            "Secure retry information could not be saved. Check browser storage and try again."
        );
    }
    return key;
}

async function confirmPayment() {
    const editingOrder = editingConfirmedOrder;
    if (cart.length === 0) {
        alert("Please add items to the order first.");
        return;
    }

    if (orderConfirmationInProgress) return;

    if (!activeStaffSession) {
        alert("Clock in with Manager approval before confirming an order.");
        return;
    }

    if (!editingOrder) {
        const discountValidation = getDiscountValidationMessage();
        if (discountValidation) {
            const message = document.getElementById("discountValidationMessage");
            if (message) message.textContent = discountValidation;
            document.querySelector("#discountBeneficiaries input")?.focus();
            return;
        }
    }

    if (
        (editingOrder && !window.posBackend?.replaceOrderItems) ||
        (!editingOrder && !window.posBackend?.confirmOrder)
    ) {
        alert("The shared restaurant database is unavailable. The order was not saved and inventory was not changed.");
        return;
    }

    const discountPreview = calculateCheckoutDiscountPreview();
    const order = {
        id: editingOrder?.id || `#${nextOrderNumber}`,
        databaseId: editingOrder?.databaseId || null,
        createdAt: editingOrder?.createdAt || new Date().toISOString(),
        type: editingOrder?.type || getCurrentOrderTypeLabel(),
        table: editingOrder?.table ||
            document.querySelector(".table-select select")?.value || "—",
        items: cart.map(item => ({ ...item })),
        deliveryFee: editingOrder ? editingOrder.deliveryFee : getDeliveryFee(),
        total: editingOrder
            ? cart.reduce((sum, item) => sum + item.price * item.quantity, 0) +
                (editingOrder.deliveryFee || 0)
            : discountPreview.total,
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
        items: order.items.map(item => ({
            product_id: item.databaseId ? Number(item.databaseId) : null,
            product_name: item.name,
            price: Number(item.price),
            quantity: Number(item.quantity)
        })),
        discount_beneficiaries: editingOrder
            ? []
            : discountBeneficiaries.map(beneficiary => ({
                type: beneficiary.type,
                name: beneficiary.name.trim(),
                id_type: beneficiary.idType.trim(),
                id_reference: beneficiary.idReference.trim(),
                allocations: Object.entries(beneficiary.allocations)
                    .filter(([, quantity]) => Number(quantity) > 0)
                    .map(([productId, quantity]) => ({
                        product_id: Number(productId),
                        quantity: Number(quantity)
                    }))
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
                    items: payload.items
                }
            )
            : await window.posBackend.confirmOrder({
                ...payload,
                confirmation_key: await getIdempotencyKey(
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
        order.subtotalBeforeDiscount = Number(
            result.subtotal_before_discount || 0
        );
        order.discountType = result.discount_type || null;
        order.discountAmount = Number(result.discount_amount || 0);
        order.seniorDiscountAmount = Number(
            result.senior_discount_amount || 0
        );
        order.pwdDiscountAmount = Number(result.pwd_discount_amount || 0);
        order.vatExemptSales = Number(result.vat_exempt_sales || 0);
        order.vatRemoved = Number(result.vat_removed || 0);
        order.vatAmount = Number(result.vat_amount || 0);
        order.discountDetails = Array.isArray(result.discount_details)
            ? result.discount_details
            : [];
        order.status = result.status || "New";
        order.staffId = Number(activeStaffSession.staff_id);
        order.inventoryDeducted = result.inventory_deducted === true;
        order.inventoryRestored = result.inventory_restored === true;
        order.staffName = activeStaffSession.staff_name;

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
        if (document.body.dataset.interface === "admin") {
            const inventoryRefreshed = await restoreInventory();
            if (!inventoryRefreshed) {
                showPOSSyncMessage(
                    "The order was saved, but the Admin inventory view could not refresh.",
                    "error"
                );
            }
        } else if (result.inventory_deducted === true) {
            restaurantSyncChannel?.postMessage({ type: "inventory-updated" });
        }
        if (!editingOrder) {
            restaurantSyncChannel?.postMessage({ type: "order-confirmed" });
        }
        await updateSalesReports();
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
    discountBeneficiaries = [];
    renderCart();
    renderDiscountBeneficiaries();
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


const FINAL_ORDER_STATUSES = new Set([
    "VOIDED",
    "Cancelled",
    "Rejected",
    "Refunded",
    "Completed",
    "Delivered"
]);

function orderCanBeVoided(order) {
    return order?.databaseId != null &&
        !FINAL_ORDER_STATUSES.has(String(order.status || ""));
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
            <div class="orders-row-actions">
                <button class="small-btn orders-view-btn" type="button">View</button>
                <button class="small-btn void-order-btn" type="button" ${orderCanBeVoided(order) ? "" : "hidden"}>Void Order</button>
                <select class="order-status-select" aria-label="Update status for ${order.id}"></select>
            </div>
        </td>
    `;
    const statusElement = row.querySelector(".status");
    if (statusElement && order.voidReason) {
        statusElement.title = `Void reason: ${order.voidReason}`;
    }

    const statusSelect = row.querySelector(".order-status-select");
    const statuses = [
        "New",
        "Preparing",
        "Ready for Pickup",
        "Ready for Dispatch",
        "Out for Delivery",
        "Completed",
        "Delivered"
    ];
    if (order.status && !statuses.includes(order.status)) {
        statuses.push(order.status);
    }
    statuses.forEach(status => {
        const option = document.createElement("option");
        option.value = status;
        option.textContent = status;
        option.selected = status === order.status;
        option.disabled = FINAL_ORDER_STATUSES.has(status);
        statusSelect.appendChild(option);
    });
    statusSelect.disabled = FINAL_ORDER_STATUSES.has(String(order.status || ""));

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
        discounts: order
            ? [
                order.seniorDiscountAmount > 0
                    ? `SC ₱${Number(order.seniorDiscountAmount).toFixed(2)}`
                    : "",
                order.pwdDiscountAmount > 0
                    ? `PWD ₱${Number(order.pwdDiscountAmount).toFixed(2)}`
                    : ""
            ].filter(Boolean).join(" / ") || order.discountType || "—"
            : "—",
        vatExempt: order?.vatExemptSales > 0
            ? `₱${Number(order.vatExemptSales).toFixed(2)}`
            : "—",
        payment: order?.paymentMethod || "—",
        status: cells[5]?.textContent.trim() || "—",
        voidReason: order?.voidReason || null
    };

    document.getElementById("orderViewContent").innerHTML = `
        <div class="order-view-row"><span>Order</span><strong>${details.number}</strong></div>
        <div class="order-view-row"><span>Type</span><strong>${details.type}</strong></div>
        <div class="order-view-row"><span>Table / Delivery</span><strong>${details.table}</strong></div>
        <div class="order-view-row"><span>Products</span><strong>${details.products}</strong></div>
        <div class="order-view-row"><span>SC/PWD discount</span><strong>${escapeDiscountHtml(details.discounts)}</strong></div>
        <div class="order-view-row"><span>VAT-exempt sales</span><strong>${escapeDiscountHtml(details.vatExempt)}</strong></div>
        <div class="order-view-row"><span>Total</span><strong>${details.total}</strong></div>
        <div class="order-view-row"><span>Payment</span><strong>${details.payment}</strong></div>
        <div class="order-view-row"><span>Status</span><strong>${details.status}</strong></div>
        ${details.voidReason ? `<div class="order-view-row"><span>Void reason</span><strong>${escapeDiscountHtml(details.voidReason)}</strong></div>` : ""}
    `;

    const editButton = document.getElementById("editOrderButton");
    if (editButton) {
        editButton.hidden = !(
            order?.databaseId != null &&
            order.inventoryDeducted &&
            order.status === "New" &&
            !isDiscountedSale(order)
        );
    }
    const voidButton = document.getElementById("voidOrderFromDetailsBtn");
    if (voidButton) voidButton.hidden = !orderCanBeVoided(order);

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
    if (Number(order.discountAmount || 0) > 0) {
        alert("A discounted transaction cannot be edited after confirmation. Void it with Manager approval and create a corrected order.");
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

    document.getElementById("confirmPaymentBtn").textContent = "Save Order Changes";
    document.querySelector(".payment-options").hidden = true;
    document.querySelector(".checkout-discount").hidden = true;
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

let orderBeingVoided = null;

function openVoidOrderModal(order) {
    if (!orderCanBeVoided(order)) return;
    orderBeingVoided = order;
    document.getElementById("voidOrderSummary").textContent =
        `${order.id} — original amount ₱${Number(order.total || 0).toFixed(2)}.`;
    document.getElementById("voidOrderReason").value = "";
    document.getElementById("voidOrderError").hidden = true;
    const modal = document.getElementById("voidOrderModal");
    modal.classList.remove("hidden");
    modal.setAttribute("aria-hidden", "false");
    document.getElementById("voidOrderReason").focus();
}

function closeVoidOrderModal() {
    const modal = document.getElementById("voidOrderModal");
    modal.classList.add("hidden");
    modal.setAttribute("aria-hidden", "true");
    orderBeingVoided = null;
}

function updateOrderAfterVoid(order, reason, result) {
    order.status = "VOIDED";
    order.voidReason = reason;
    order.voidedAt = result.voided_at || new Date().toISOString();
    order.voidedByStaffName = result.requesting_staff_name || activeStaffSession?.staff_name || null;
    order.inventoryRestored = Boolean(result.inventory_restored);
    persistOrder(order, false);

    const statusMap = readStoredData("foodHubOrderStatuses") || {};
    statusMap[order.id] = "VOIDED";
    writeStoredData("foodHubOrderStatuses", statusMap);

    const kitchenOrders = readStoredData("foodHubKitchenOrders");
    if (Array.isArray(kitchenOrders)) {
        writeStoredData(
            "foodHubKitchenOrders",
            kitchenOrders.filter(item =>
                String(item.id) !== String(order.id) &&
                String(item.databaseId) !== String(order.databaseId)
            )
        );
    }
    delete pendingKitchenOrders[order.id];

    const row = Array.from(document.querySelectorAll("#ordersTableBody tr"))
        .find(item => String(item.dataset.orderId) === String(order.id));
    if (row) {
        row.orderData = order;
        const status = row.querySelector(".status");
        if (status) {
            status.textContent = "VOIDED";
            status.className = "status voided";
            status.title = `Void reason: ${reason}`;
        }
        row.querySelector(".order-status-select").disabled = true;
        row.querySelector(".void-order-btn").hidden = true;
    }
    document.querySelectorAll("#kitchen .kitchen-card")
        .forEach(card => {
            if (String(card.dataset.orderId) === String(order.id)) card.remove();
        });
    updateKitchenCounts();
    updateTotalOrders();
    updateSalesReports();
    updateDashboard();
}

async function submitVoidOrder(event) {
    event.preventDefault();
    const order = orderBeingVoided;
    const reason = document.getElementById("voidOrderReason").value.trim();
    const errorElement = document.getElementById("voidOrderError");
    const submitButton = document.getElementById("continueVoidOrderBtn");
    const showError = message => {
        errorElement.textContent = message;
        errorElement.hidden = false;
    };

    if (!orderCanBeVoided(order)) {
        showError("This order is no longer eligible to be voided.");
        return;
    }
    if (!activeStaffSession) {
        showError("A staff member must be clocked in before voiding an order.");
        return;
    }
    if (reason.length < 3 || reason.length > 500) {
        showError("Enter a reason between 3 and 500 characters.");
        return;
    }

    submitButton.disabled = true;
    submitButton.textContent = "Verifying...";
    errorElement.hidden = true;
    try {
        const authorized = await window.requestManagerAuthorization(
            "order_void",
            {
                action: "void",
                order_id: Number(order.databaseId),
                reason
            }
        );
        if (!authorized) return;

        const result = await window.posBackend.voidOrder(
            order.databaseId,
            reason
        );
        updateOrderAfterVoid(order, reason, result);
        closeVoidOrderModal();

        try {
            if (!await refreshOrdersFromBackend()) {
                showPOSSyncMessage(
                    "Order was voided, but the latest order list could not be refreshed.",
                    "error"
                );
                return;
            }
        } catch (refreshError) {
            showPOSSyncMessage(
                `Order was voided, but the latest order list could not be refreshed: ${refreshError.message}`,
                "error"
            );
            return;
        }
        const inventoryMessage = result.inventory_restored
            ? "Inventory was restored."
            : "No inventory had been deducted.";
        showPOSSyncMessage(`${order.id} was voided. ${inventoryMessage}`);
    } catch (error) {
        showError(error.message);
    } finally {
        window.managerAuth?.clearAuthorization("order_void");
        submitButton.disabled = false;
        submitButton.textContent = "Continue to Manager PIN";
    }
}

document.getElementById("voidOrderForm")?.addEventListener(
    "submit",
    submitVoidOrder
);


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
    const voidButton = event.target.closest(".void-order-btn");

    if (viewButton) {
        const row = viewButton.closest("tr");

        if (row) {
            openOrderView(row);
        }
    }

    if (editButton) {
        editOrderInPos();
    }

    if (voidButton) {
        const row = voidButton.closest("tr");
        const order = row?.orderData || orderBeingViewed;
        if (order) openVoidOrderModal(order);
    }

    if (event.target.closest("[data-close-void-order]") ||
        event.target.id === "voidOrderModal") {
        closeVoidOrderModal();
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
    await updateSalesReports();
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
    if (document.body.dataset.interface === "admin") {
        await restoreInventory();
    }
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
    if (document.body.dataset.interface === "admin") {
        updateInventoryStats();
    }
    updateCurrentOrderNumber();
};

let backendRefreshInterval = null;
let backendRefreshInProgress = false;

const restaurantSyncChannel = typeof BroadcastChannel === "function"
    ? new BroadcastChannel("edwins-lomi-house-sync")
    : null;

restaurantSyncChannel?.addEventListener("message", event => {
    if (
        event.data?.type === "order-confirmed" &&
        document.body.dataset.interface === "kitchen"
    ) {
        void refreshOrdersFromBackend().catch(error => {
            showPOSSyncMessage(
                `Could not refresh kitchen orders: ${error.message}`,
                "error"
            );
        });
        return;
    }

    if (
        event.data?.type === "inventory-updated" &&
        document.body.dataset.interface === "admin" &&
        document.getElementById("inventoryEditorModal").classList.contains("hidden")
    ) {
        void restoreInventory().then(refreshed => {
            if (!refreshed) {
                showPOSSyncMessage(
                    "Inventory changed, but the Admin inventory view could not refresh.",
                    "error"
                );
            }
        }).catch(error => {
            showPOSSyncMessage(
                `Inventory changed, but the Admin inventory view could not refresh: ${error.message}`,
                "error"
            );
        });
    }
});

window.startBackendRefresh = function () {
    if (backendRefreshInterval) {
        return;
    }

    backendRefreshInterval = window.setInterval(async () => {
        if (
            document.hidden ||
            !document.body.classList.contains("is-authenticated") ||
            document.body.classList.contains("home-active") ||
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

            if (
                document.body.dataset.interface === "admin" &&
                document.getElementById("inventoryEditorModal").classList.contains("hidden")
            ) {
                await restoreInventory();
                filterInventoryRows(inventorySearch?.value || "");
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
if (document.body.dataset.interface === "admin") {
    updateSalesReports();
}
updateKitchenCounts();
updateDashboard();
