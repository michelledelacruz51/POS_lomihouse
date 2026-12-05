(() => {
    if (!document.getElementById("managerAuthModal")) {
        document.body.insertAdjacentHTML("beforeend", `
            <div id="managerAuthModal" class="manager-auth-modal hidden" aria-hidden="true" hidden>
                <div class="manager-auth-dialog" role="dialog" aria-modal="true" aria-labelledby="managerAuthTitle">
                    <div class="manager-auth-heading">
                        <div>
                            <h2 id="managerAuthTitle">Manager Verification</h2>
                            <p id="managerAuthDescription">Enter the shared Manager PIN to continue.</p>
                        </div>
                        <button id="managerAuthClose" type="button" aria-label="Cancel manager verification">×</button>
                    </div>
                    <form id="managerAuthForm">
                        <label for="managerAuthPin">Manager PIN</label>
                        <div class="manager-auth-pin-field">
                            <input id="managerAuthPin" type="password" inputmode="numeric" autocomplete="off" minlength="8" maxlength="12" required>
                            <button id="toggleManagerAuthPin" type="button" aria-pressed="false">Show</button>
                        </div>
                        <div id="managerAuthCaptchaWrap" hidden><div id="managerAuthCaptcha"></div></div>
                        <p id="managerAuthMessage" class="manager-auth-message" role="status" aria-live="polite"></p>
                        <div class="manager-auth-actions">
                            <button id="managerAuthCancel" type="button">Cancel</button>
                            <button id="managerAuthConfirm" type="submit">Confirm</button>
                        </div>
                    </form>
                </div>
            </div>
        `);
    }

    const modal = document.getElementById("managerAuthModal");
    const form = document.getElementById("managerAuthForm");
    const pinInput = document.getElementById("managerAuthPin");
    const captchaWrap = document.getElementById("managerAuthCaptchaWrap");
    const message = document.getElementById("managerAuthMessage");
    const confirmButton = document.getElementById("managerAuthConfirm");
    const authorizations = new Map();
    let activeOperation = "";
    let activeContext = {};
    let resolveRequest = null;
    let captchaWidget = null;
    let captchaConfig = null;
    let captchaScriptPromise = null;

    function setMessage(text, kind = "") {
        message.textContent = text;
        message.className = `manager-auth-message ${kind === "error" ? "backend-error" : ""}`.trim();
    }

    function clearAuthorization(operation) {
        if (operation) {
            authorizations.delete(operation);
        } else {
            authorizations.clear();
        }
    }

    function hasAuthorization(operation) {
        const expiry = authorizations.get(operation);
        if (!expiry || expiry <= Date.now()) {
            authorizations.delete(operation);
            return false;
        }
        return true;
    }

    function scheduleAuthorizationExpiry(operation, expiresAt) {
        window.setTimeout(() => {
            if (hasAuthorization(operation)) return;
            if (
                operation === "admin_dashboard" &&
                document.body.dataset.interface === "admin"
            ) {
                window.showHomePage?.();
                const accessMessage = document.getElementById(
                    "managerAccessMessage"
                );
                if (accessMessage) {
                    accessMessage.textContent =
                        "Manager verification expired. Verify again to reopen Admin.";
                }
            }
        }, Math.max(0, expiresAt - Date.now()));
    }

    async function loadCaptchaConfig() {
        if (!captchaConfig) {
            captchaConfig = await window.posBackend.getManagerConfig();
        }
        return captchaConfig;
    }

    async function loadCaptchaScript() {
        if (window.grecaptcha?.render) return;
        if (!captchaScriptPromise) {
            captchaScriptPromise = new Promise((resolve, reject) => {
                window.managerRecaptchaApiReady = resolve;
                const script = document.createElement("script");
                script.src =
                    "https://www.google.com/recaptcha/api.js?onload=managerRecaptchaApiReady&render=explicit";
                script.async = true;
                script.defer = true;
                script.onerror = () => reject(
                    new Error("Google reCAPTCHA could not be loaded.")
                );
                document.head.appendChild(script);
            }).catch(error => {
                captchaScriptPromise = null;
                throw error;
            });
        }
        await captchaScriptPromise;
    }

    async function prepareCaptcha(reset = false) {
        const config = await loadCaptchaConfig();
        await loadCaptchaScript();
        if (captchaWidget === null) {
            captchaWidget = window.grecaptcha.render("managerAuthCaptcha", {
                sitekey: config.recaptcha_site_key
            });
        } else if (reset) {
            window.grecaptcha.reset(captchaWidget);
        }
    }

    function finish(authorized) {
        const resolver = resolveRequest;
        resolveRequest = null;
        activeOperation = "";
        activeContext = {};
        modal.classList.add("hidden");
        modal.hidden = true;
        modal.setAttribute("aria-hidden", "true");
        pinInput.value = "";
        if (captchaWidget !== null && window.grecaptcha?.reset) {
            window.grecaptcha.reset(captchaWidget);
        }
        if (resolver) resolver(authorized);
    }

    function requestManagerAuthorization(operation, context = {}) {
        if (resolveRequest) {
            return Promise.resolve(false);
        }

        activeOperation = operation;
        activeContext = context;
        const isAdmin = operation === "admin_dashboard";
        document.getElementById("managerAuthTitle").textContent = isAdmin
            ? "Admin Dashboard Verification"
            : "Manager Verification";
        document.getElementById("managerAuthDescription").textContent = isAdmin
            ? "Enter the shared Manager PIN and complete Google reCAPTCHA to continue."
            : "Enter the shared Manager PIN to approve this operation.";
        captchaWrap.hidden = !isAdmin;
        pinInput.value = "";
        setMessage("");
        modal.classList.remove("hidden");
        modal.hidden = false;
        modal.setAttribute("aria-hidden", "false");

        const result = new Promise(resolve => {
            resolveRequest = resolve;
        });
        if (isAdmin) {
            void prepareCaptcha(true).catch(error => {
                setMessage(error.message, "error");
            });
        }
        pinInput.focus();
        return result;
    }

    async function submit(event) {
        event.preventDefault();
        if (!activeOperation || !resolveRequest) return;
        confirmButton.disabled = true;
        setMessage("Verifying...");
        const operation = activeOperation;
        const context = activeContext;
        const pin = pinInput.value;
        let captchaToken = "";

        try {
            if (operation === "admin_dashboard") {
                await prepareCaptcha();
                captchaToken = window.grecaptcha.getResponse(captchaWidget);
                if (!captchaToken) {
                    throw new Error("Complete the reCAPTCHA check before continuing.");
                }
            }

            const result = await window.posBackend.verifyManager(
                operation,
                pin,
                captchaToken,
                context
            );
            const expiresAt = Number(result.expires_at) * 1000;
            authorizations.set(operation, expiresAt);
            scheduleAuthorizationExpiry(operation, expiresAt);
            setMessage("Manager verification successful.", "success");
            finish(true);
        } catch (error) {
            pinInput.value = "";
            if (captchaWidget !== null && window.grecaptcha?.reset) {
                window.grecaptcha.reset(captchaWidget);
            }
            setMessage(error.message, "error");
            pinInput.focus();
        } finally {
            confirmButton.disabled = false;
        }
    }

    async function revokeAuthorization(operation) {
        clearAuthorization(operation);
        await window.posBackend.revokeManager(operation);
    }

    form.addEventListener("submit", submit);
    document.getElementById("managerAuthCancel").addEventListener(
        "click",
        () => finish(false)
    );
    document.getElementById("managerAuthClose").addEventListener(
        "click",
        () => finish(false)
    );
    document.getElementById("toggleManagerAuthPin").addEventListener(
        "click",
        event => {
            const visible = pinInput.type === "text";
            pinInput.type = visible ? "password" : "text";
            event.currentTarget.textContent = visible ? "Show" : "Hide";
            event.currentTarget.setAttribute("aria-pressed", String(!visible));
            pinInput.focus();
        }
    );
    modal.addEventListener("click", event => {
        if (event.target === modal) finish(false);
    });
    document.addEventListener("keydown", event => {
        if (event.key === "Escape" && !modal.classList.contains("hidden")) {
            finish(false);
        }
    });

    window.managerAuth = {
        hasAuthorization,
        clearAuthorization
    };
    window.requestManagerAuthorization = requestManagerAuthorization;
    window.revokeManagerAuthorization = revokeAuthorization;
})();
