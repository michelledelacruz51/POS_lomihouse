(() => {
    const ownerKey = "foodHubBackendUserId";

    async function request(path, options = {}) {
        const headers = {
            ...(options.body ? { "Content-Type": "application/json" } : {}),
            ...options.headers
        };
        const response = await fetch(`/api${path}`, {
            ...options,
            headers
        });

        if (!response.ok) {
            let detail = response.statusText || "Request failed";
            let responseBody = null;

            try {
                const body = await response.json();
                responseBody = body;
                const errorDetail = body.detail;
                const message = typeof errorDetail === "string"
                    ? errorDetail
                    : errorDetail?.message ||
                        errorDetail?.detail ||
                        JSON.stringify(errorDetail);
                const context = [body.details, body.hint, body.code].filter(Boolean);
                detail = [message || detail, ...context].join(" — ");
            } catch {
                detail = response.statusText ||
                    "The server returned an unreadable error response.";
            }

            const error = new Error(detail);
            error.data = responseBody;
            throw error;
        }

        return response.status === 204 ? null : response.json();
    }

    async function load(ownerId, isCurrent = () => true) {
        if (!isCurrent()) {
            return false;
        }

        // Remember which database owner this browser last synced with, but
        // never block other browsers or devices. The server always returns
        // the one configured owner from its environment, and every query is
        // already scoped by user_id server-side, so a mismatch here would
        // only mean the owner changed on the server. In that case the cached
        // data is simply refreshed from the new owner.
        localStorage.setItem(ownerKey, ownerId);
        return isCurrent();
    }

    const getProducts = () => request("/products");
    const createProduct = product => request("/products", {
        method: "POST",
        body: JSON.stringify(product)
    });
    const updateProduct = (productId, product) => request(`/products/${productId}`, {
        method: "PUT",
        body: JSON.stringify(product)
    });
    const deleteProduct = productId => request(`/products/${productId}`, {
        method: "DELETE"
    });

    const getInventory = () => request("/inventory");
    const getInventoryMovements = () => request("/inventory/movements");
    const createInventory = inventory => request("/inventory", {
        method: "POST",
        body: JSON.stringify(inventory)
    });
    const updateInventory = (inventoryId, inventory) => request(`/inventory/${inventoryId}`, {
        method: "PUT",
        body: JSON.stringify(inventory)
    });
    const deleteInventory = inventoryId => request(`/inventory/${inventoryId}`, {
        method: "DELETE"
    });
    const deleteAllInventory = () => request("/inventory", {
        method: "DELETE"
    });
    const deductOrderInventory = orderId => request(`/orders/${orderId}/deduct-inventory`, {
        method: "POST"
    });

    const getOrders = () => request("/orders");
    const confirmOrder = order => request("/orders/confirm", {
        method: "POST",
        body: JSON.stringify(order)
    });
    const createOrder = order => request("/orders", {
        method: "POST",
        body: JSON.stringify(order)
    });
    const deleteOrders = () => request("/orders", {
        method: "DELETE"
    });
    const deleteOrder = orderId => request(`/orders/${orderId}`, {
        method: "DELETE"
    });
    const updateOrder = (orderId, order) => request(`/orders/${orderId}`, {
        method: "PUT",
        body: JSON.stringify(order)
    });
    const voidOrder = (orderId, reason) => request(`/orders/${orderId}/void`, {
        method: "POST",
        body: JSON.stringify({ reason })
    });
    const getOrderItems = orderId => request(`/orders/${orderId}/items`);
    const addOrderItem = (orderId, item) => request(`/orders/${orderId}/items`, {
        method: "POST",
        body: JSON.stringify(item)
    });
    const deleteOrderItems = orderId => request(`/orders/${orderId}/items`, {
        method: "DELETE"
    });
    const replaceOrderItems = (orderId, data) => request(`/orders/${orderId}/items`, {
        method: "PUT",
        body: JSON.stringify(data)
    });
    const recordPrepBatch = batch => request("/inventory/prep-batches", {
        method: "POST",
        body: JSON.stringify(batch)
    });

    const getPayments = orderId => request(`/orders/${orderId}/payments`);
    const createPayment = (orderId, payment) => request(`/orders/${orderId}/payments`, {
        method: "POST",
        body: JSON.stringify(payment)
    });

    const getKitchenOrders = () => request("/kitchen");
    const createKitchenOrder = kitchenOrder => request("/kitchen", {
        method: "POST",
        body: JSON.stringify(kitchenOrder)
    });
    const updateKitchenOrder = (kitchenId, kitchenOrder) => request(`/kitchen/${kitchenId}`, {
        method: "PUT",
        body: JSON.stringify(kitchenOrder)
    });

    const getStaff = () => request("/staff");
    const getStaffSession = () => request("/staff/session");
    const clockInStaff = staffId => request("/staff/clock-in", {
        method: "POST",
        body: JSON.stringify({ staff_id: staffId })
    });
    const clockOutStaff = () => request("/staff/clock-out", {
        method: "POST",
        body: JSON.stringify({})
    });
    const getAdminStaff = () => request("/admin/staff");
    const createStaff = staff => request("/staff", {
        method: "POST",
        body: JSON.stringify(staff)
    });
    const updateStaff = (staffId, staff) => request(`/staff/${staffId}`, {
        method: "PUT",
        body: JSON.stringify(staff)
    });
    const deleteStaff = staffId => request(`/staff/${staffId}`, {
        method: "DELETE"
    });
    const getAdminOrders = () => request("/admin/orders");
    const getAdminOrderAudit = orderId => request(`/admin/orders/${orderId}/audit`);
    const getManagerConfig = () => request("/manager/config");
    const verifyManager = (operation, pin, captchaToken = "", context = {}) => request(
        "/manager/verify",
        {
            method: "POST",
            body: JSON.stringify({
                operation,
                pin,
                captcha_token: captchaToken,
                context
            })
        }
    );
    const revokeManager = operation => request("/manager/revoke", {
        method: "POST",
        body: JSON.stringify({ operation })
    });
    const changeManagerPin = (newPin, confirmPin) => request("/manager/pin", {
        method: "PUT",
        body: JSON.stringify({
            new_pin: newPin,
            confirm_pin: confirmPin
        })
    });

    window.posBackend = {
        load,
        checkConnection: () => request("/connection"),
        getProducts,
        createProduct,
        updateProduct,
        deleteProduct,
        getInventory,
        getInventoryMovements,
        createInventory,
        updateInventory,
        deleteInventory,
        deleteAllInventory,
        deductOrderInventory,
        getOrders,
        getAdminOrders,
        getAdminOrderAudit,
        getManagerConfig,
        verifyManager,
        revokeManager,
        changeManagerPin,
        confirmOrder,
        createOrder,
        deleteOrders,
        deleteOrder,
        updateOrder,
        voidOrder,
        getOrderItems,
        addOrderItem,
        deleteOrderItems,
        replaceOrderItems,
        recordPrepBatch,
        getPayments,
        createPayment,
        getKitchenOrders,
        createKitchenOrder,
        updateKitchenOrder,
        getStaff,
        getStaffSession,
        clockInStaff,
        clockOutStaff,
        getAdminStaff,
        createStaff,
        updateStaff,
        deleteStaff,
    };
})();
