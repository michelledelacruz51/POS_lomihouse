const roleSelector = document.getElementById("interfaceRoleSelect");
const connectionNotice = document.getElementById("databaseConnectionNotice");
const connectionMessage = document.getElementById("databaseConnectionMessage");
const retryConnectionButton = document.getElementById("retryDatabaseConnection");
let backendConnected = false;

function setConnectionStatus(message, visible = true, canRetry = false) {
    connectionMessage.textContent = message;
    connectionNotice.hidden = !visible;
    retryConnectionButton.hidden = !canRetry;
}

function selectInterface(role) {
    const interfacePages = {
        staff: "pos",
        admin: "dashboard",
        kitchen: "kitchen"
    };

    if (!backendConnected || !interfacePages[role]) {
        return;
    }

    if (role !== "admin") {
        window.lockMovementAdmin?.();
        window.closeMovementApprovalModal?.();
    }

    const roleNames = {
        staff: "Staff",
        admin: "Admin",
        kitchen: "Kitchen"
    };
    const account = {
        name: "Edwin's Lomi House",
        role: roleNames[role],
        initials: "EL"
    };

    document.body.dataset.interface = role;
    document.body.classList.add("interface-active");
    roleSelector.value = role;
    roleSelector.disabled = false;
    document.getElementById("movementApprovalButton").hidden = role !== "admin";
    writeStoredData("foodHubActiveAccount", account);
    updateVisibleAccount();

    const pageId = interfacePages[role];
    showPage(pageId, document.querySelector(`[data-interface-page="${pageId}"]`));
}

window.selectInterface = selectInterface;

async function initializeRestaurantDatabase() {
    roleSelector.disabled = true;
    setConnectionStatus("Connecting to the restaurant database...");

    try {
        const connection = await window.posBackend.checkConnection();
        if (!connection.owner_id) {
            throw new Error("The restaurant database did not return its configured owner.");
        }

        const loaded = await window.posBackend.load(connection.owner_id);
        if (!loaded) {
            throw new Error("Restaurant data initialization was interrupted.");
        }

        document.body.classList.add("is-authenticated");
        await window.refreshPOSFromBackend();
        backendConnected = true;
        window.resumeStaffMovementStatus?.();
        const savedRole = {
            Staff: "staff",
            Admin: "admin",
            Kitchen: "kitchen"
        }[readStoredData("foodHubActiveAccount")?.role] || "staff";
        roleSelector.disabled = false;
        roleSelector.value = savedRole;
        setConnectionStatus("", false);
        selectInterface(savedRole);
        window.startBackendRefresh?.();
    } catch (error) {
        backendConnected = false;
        roleSelector.disabled = true;
        setConnectionStatus(
            `Unable to connect to the restaurant database: ${error.message}`,
            true,
            true
        );
    }
}

roleSelector.addEventListener("change", () => {
    selectInterface(roleSelector.value);
});

document.getElementById("retryDatabaseConnection")?.addEventListener(
    "click",
    initializeRestaurantDatabase
);

initializeRestaurantDatabase();
