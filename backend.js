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

        const previousOwner = localStorage.getItem(ownerKey);
        if (previousOwner && previousOwner !== ownerId) {
            throw new Error(
                "This browser has restaurant data for a different database owner. Local data was kept; restore the previous database owner before continuing."
            );
        }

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
    const updateOrder = (orderId, order) => request(`/orders/${orderId}`, {
        method: "PUT",
        body: JSON.stringify(order)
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
    const requestStaffMovement = movement => request("/staff/movements", {
        method: "POST",
        body: JSON.stringify(movement)
    });
    const getStaffMovementStatus = statusToken => request(
        "/staff/movements/status",
        {
            headers: { "X-Request-Token": statusToken }
        }
    );
    const getStaffMovements = adminPin => request("/staff/movements", {
        headers: { "X-Admin-Pin": adminPin }
    });
    const setStaffMovementPin = (staffId, pin, adminPin) => request(
        `/staff/${staffId}/movement-pin`,
        {
            method: "POST",
            headers: { "X-Admin-Pin": adminPin },
            body: JSON.stringify({ pin })
        }
    );
    const reviewStaffMovement = (movementId, decision, adminPin) => request(
        `/staff/movements/${movementId}`,
        {
            method: "PUT",
            headers: { "X-Admin-Pin": adminPin },
            body: JSON.stringify(decision)
        }
    );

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
        deductOrderInventory,
        getOrders,
        confirmOrder,
        createOrder,
        deleteOrders,
        updateOrder,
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
        createStaff,
        updateStaff,
        deleteStaff,
        requestStaffMovement,
        getStaffMovementStatus,
        getStaffMovements,
        setStaffMovementPin,
        reviewStaffMovement
    };
})();
