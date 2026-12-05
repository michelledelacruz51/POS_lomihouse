const connectionNotice = document.getElementById("databaseConnectionNotice");
const connectionMessage = document.getElementById("databaseConnectionMessage");
const retryConnectionButton = document.getElementById("retryDatabaseConnection");
let backendConnected = false;
const initializedInterfaces = new Set();
let workspaceLoading = false;

function setConnectionStatus(message, visible = true, canRetry = false) {
    connectionMessage.textContent = message;
    connectionNotice.hidden = !visible;
    retryConnectionButton.hidden = !canRetry;
}

function setLaunchActionsEnabled(enabled) {
    document.querySelectorAll("[data-launch-interface], #adminDashboardEntry").forEach(button => {
        button.disabled = !enabled;
    });
}

function showHomePage() {
    window.clearManagerWorkspaceData?.();
    initializedInterfaces.clear();
    document.body.removeAttribute("data-interface");
    document.body.classList.add("interface-active", "home-active");
    window.managerAuth?.clearAuthorization();
    void window.revokeManagerAuthorization?.().catch(error => {
        document.getElementById("managerAccessMessage").textContent =
            `Manager access could not be revoked: ${error.message}`;
    });
    showPage("home");
}

window.showHomePage = showHomePage;

async function selectInterface(role) {
    const interfacePages = {
        staff: "pos",
        kitchen: "kitchen",
        admin: "dashboard"
    };

    if (!backendConnected || !interfacePages[role] || workspaceLoading) {
        return;
    }

    if (role !== "admin" && document.body.dataset.interface === "admin") {
        window.clearManagerWorkspaceData?.();
        initializedInterfaces.clear();
        window.managerAuth?.clearAuthorization();
        try {
            await window.revokeManagerAuthorization();
        } catch (error) {
            document.getElementById("managerAccessMessage").textContent =
                `Admin access could not be revoked: ${error.message}`;
            return;
        }
    }

    if (role === "admin") {
        const authorized = await window.requestManagerAuthorization(
            "admin_dashboard"
        );
        if (!authorized) {
            document.getElementById("managerAccessMessage").textContent =
                "Admin Dashboard access requires Manager PIN and reCAPTCHA verification.";
            return;
        }
    }

    document.body.dataset.interface = role;
    if (!initializedInterfaces.has(role)) {
        workspaceLoading = true;
        setLaunchActionsEnabled(false);
        try {
            await window.refreshPOSFromBackend();
            initializedInterfaces.add(role);
        } catch (error) {
            document.body.removeAttribute("data-interface");
            setConnectionStatus(
                `Unable to load restaurant data: ${error.message}`,
                true,
                true
            );
            workspaceLoading = false;
            setLaunchActionsEnabled(true);
            return;
        }
        workspaceLoading = false;
        setLaunchActionsEnabled(true);
    }

    const roleNames = {
        staff: "Staff",
        kitchen: "Kitchen",
        admin: "Manager"
    };
    const account = {
        name: "Edwin's Lomi House",
        role: roleNames[role],
        initials: "EL"
    };

    document.body.dataset.interface = role;
    document.body.classList.remove("home-active");
    document.body.classList.add("interface-active");
    writeStoredData("foodHubActiveAccount", account);
    updateVisibleAccount();

    const pageId = interfacePages[role];
    const workspaceNavIds = {
        staff: "staffWorkspaceNav",
        kitchen: "kitchenWorkspaceNav",
        admin: "adminWorkspaceNav"
    };
    const workspaceNavButton = document.querySelector(
        `#${workspaceNavIds[role]} [data-interface-page="${pageId}"]`
    );
    const sidebarNavButton = document.querySelector(
        `.sidebar [data-interface-page="${pageId}"]`
    );
    showPage(pageId, workspaceNavButton || sidebarNavButton);
    setConnectionStatus("", false);
    await window.loadStaffClockSession?.();
    window.startBackendRefresh?.();
}

window.selectInterface = selectInterface;

async function initializeRestaurantDatabase() {
    showHomePage();
    setLaunchActionsEnabled(false);
    setConnectionStatus("", false);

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
        backendConnected = true;
        setLaunchActionsEnabled(true);
        setConnectionStatus("", false);
    } catch (error) {
        backendConnected = false;
        setLaunchActionsEnabled(false);
        setConnectionStatus(
            `Unable to connect to the restaurant database: ${error.message}`,
            true,
            true
        );
    }
}

document.querySelectorAll("[data-launch-interface]").forEach(button => {
    button.addEventListener("click", () => {
        selectInterface(button.dataset.launchInterface);
    });
});

document.getElementById("adminDashboardEntry").addEventListener("click", () => {
    void selectInterface("admin");
});

document.getElementById("retryDatabaseConnection")?.addEventListener(
    "click",
    initializeRestaurantDatabase
);

initializeRestaurantDatabase();

if (new URLSearchParams(window.location.search).get("admin") === "1") {
    setTimeout(() => document.getElementById("adminDashboardEntry")?.click(), 1000);
}