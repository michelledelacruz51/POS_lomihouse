(() => {
    const form = document.getElementById("staffForm");
    const startButton = document.getElementById("startVerification");
    const checkButton = document.getElementById("checkVerification");
    const deleteButton = document.getElementById("deleteVerification");
    const saveButton = document.getElementById("saveStaff");
    const message = document.getElementById("verificationMessage");
    const statusBadge = document.getElementById("identityStatusBadge");
    const sdkContainer = document.getElementById("sumsubWebSdkContainer");
    const extractedReview = document.getElementById("extractedReview");
    const reviewAcknowledged = document.getElementById("identityReviewAcknowledged");
    const confirmReviewButton = document.getElementById("confirmIdentityReview");
    const consent = document.getElementById("privacyConsent");

    let activeExternalUserId = "";
    let sdkPromise = null;
    let polling = false;
    let pollCount = 0;
    let identityReviewed = false;
    let statusRequestController = null;
    const maxPollCount = 100;

    function setMessage(text, kind) {
        message.textContent = text;
        message.className = `status-message ${kind || ""}`.trim();
    }

    function setStatus(status) {
        const labels = {
            "Not started": ["Not started", "status-idle"],
            "Pending Review": ["Pending Review", "status-pending"],
            Verified: ["Verified", "status-verified"],
            Failed: ["Failed", "status-failed"]
        };
        const [label, className] = labels[status] || labels["Not started"];
        statusBadge.textContent = label;
        statusBadge.className = `status-badge ${className}`;
    }

    async function readResponse(response) {
        const body = await response.json().catch(() => ({}));
        if (!response.ok) {
            throw new Error(
                body.detail || `The server returned ${response.status}.`
            );
        }
        return body;
    }

    async function loadSumsubSdk() {
        if (window.snsWebSdk) return;
        if (!sdkPromise) {
            sdkPromise = new Promise((resolve, reject) => {
                const script = document.createElement("script");
                script.src =
                    "https://static.sumsub.com/idensic/static/sns-websdk-builder.js";
                script.async = true;
                script.onload = () => window.snsWebSdk
                    ? resolve()
                    : reject(new Error("Sumsub WebSDK did not initialize."));
                script.onerror = () => reject(
                    new Error("Sumsub WebSDK could not be loaded.")
                );
                document.head.appendChild(script);
            }).catch(error => {
                sdkPromise = null;
                throw error;
            });
        }
        await sdkPromise;
    }

    async function requestFreshAccessToken() {
        const response = await fetch(
            `/api/staff/identity/sessions/${encodeURIComponent(activeExternalUserId)}/token`,
            {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: "{}"
            }
        );
        const body = await readResponse(response);
        return body.access_token;
    }

    function showProviderDetails(body) {
        const information = body.extracted_information || {};
        document.getElementById("detectedIdType").textContent =
            body.detected_id_type || "Not available";
        document.getElementById("extractedName").textContent =
            information.name || "Not provided by the document";
        document.getElementById("extractedBirthDate").textContent =
            information.date_of_birth || "Not provided by the document";
        document.getElementById("extractedCountry").textContent =
            information.country || "Not provided by the document";
        extractedReview.hidden = false;
        if (body.details_error) {
            setMessage(body.details_error, "error");
            return false;
        }
        return Boolean(body.detected_id_type);
    }

    async function checkStatus() {
        if (!activeExternalUserId || polling) return;
        polling = true;
        checkButton.disabled = true;
        const controller = new AbortController();
        statusRequestController = controller;
        try {
            const response = await fetch(
                `/api/staff/identity/sessions/${encodeURIComponent(activeExternalUserId)}`,
                { cache: "no-store", signal: controller.signal }
            );
            const body = await readResponse(response);
            setStatus(body.status);
            if (body.status === "Verified") {
                window.clearTimeout(checkStatus.timer);
                checkStatus.timer = null;
                const detailsReady = showProviderDetails(body);
                if (!detailsReady) {
                    setMessage(
                        body.details_error || "The provider did not return a recognized ID type.",
                        "error"
                    );
                    saveButton.disabled = true;
                    return;
                }
                setMessage(
                    "Provider verification passed. Review the extracted information before saving.",
                    "success"
                );
                return;
            }
            if (body.status === "Failed") {
                window.clearTimeout(checkStatus.timer);
                checkStatus.timer = null;
                extractedReview.hidden = true;
                identityReviewed = false;
                saveButton.disabled = true;
                startButton.disabled = true;
                startButton.textContent = "Delete this session before retrying";
                setMessage(
                    "The provider did not verify this identity. Delete this session before starting a new verification.",
                    "error"
                );
                return;
            }
            setMessage(
                "The provider is still reviewing the ID and selfie. Staff registration remains locked.",
                ""
            );
            if (pollCount < maxPollCount) {
                pollCount += 1;
                checkStatus.timer = window.setTimeout(checkStatus, 4000);
            } else {
                setMessage(
                    "Verification is still pending. Use Check verification status to check again later.",
                    ""
                );
                checkButton.hidden = false;
            }
        } catch (error) {
            if (error.name !== "AbortError") {
                setMessage(`Could not check the provider result: ${error.message}`, "error");
                checkButton.hidden = false;
            }
        } finally {
            if (statusRequestController === controller) {
                statusRequestController = null;
                polling = false;
                checkButton.disabled = false;
            }
        }
    }

    async function startVerification() {
        if (!form.reportValidity()) return;
        if (!consent.checked) {
            setMessage("Accept the privacy notice before starting verification.", "error");
            return;
        }

        startButton.disabled = true;
        extractedReview.hidden = true;
        reviewAcknowledged.checked = false;
        confirmReviewButton.disabled = true;
        identityReviewed = false;
        pollCount = 0;
        saveButton.disabled = true;
        setMessage("Requesting Manager approval...", "");
        try {
            const authorized = await window.requestManagerAuthorization(
                "staff_management"
            );
            if (!authorized) {
                throw new Error("Manager approval was cancelled.");
            }

            setMessage("Connecting securely to Sumsub...", "");
            const response = await fetch("/api/staff/identity/sessions", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ privacy_consent: true })
            });
            const body = await readResponse(response);
            activeExternalUserId = body.external_user_id;
            setStatus("Pending Review");
            deleteButton.hidden = false;
            setMessage(
                "Complete the Sumsub ID and selfie steps. Verification remains pending until Sumsub sends a signed final result.",
                ""
            );
            checkButton.hidden = false;
            await loadSumsubSdk();

            const sdk = window.snsWebSdk
                .init(body.access_token, requestFreshAccessToken)
                .withConf({ lang: "en", country: "PHL" })
                .withOptions({ addViewportTag: false, adaptIframeHeight: true })
                .on("idCheck.stepCompleted", () => {
                    if (!checkStatus.timer) {
                        checkStatus.timer = window.setTimeout(checkStatus, 4000);
                    }
                })
                .on("idCheck.onApplicantSubmitted", () => {
                    pollCount = 0;
                    void checkStatus();
                })
                .on("idCheck.onError", error => {
                    const detail = error?.message || "The provider verification flow reported an error.";
                    startButton.disabled = true;
                    startButton.textContent = "Delete this session before retrying";
                    setMessage(
                        `${detail} No approval was recorded; check the provider status or delete this session before retrying.`,
                        "error"
                    );
                })
                .build();
            sdk.launch("#sumsubWebSdkContainer");
            if (!checkStatus.timer) {
                checkStatus.timer = window.setTimeout(checkStatus, 4000);
            }
        } catch (error) {
            startButton.disabled = Boolean(activeExternalUserId);
            startButton.textContent = activeExternalUserId
                ? "Delete this session before retrying"
                : "Start ID & Face Verification";
            setStatus(activeExternalUserId ? "Pending Review" : "Not started");
            setMessage(`Could not start identity verification: ${error.message}`, "error");
        }
    }

    async function confirmReview() {
        if (!activeExternalUserId || !reviewAcknowledged.checked) return;
        confirmReviewButton.disabled = true;
        try {
            const response = await fetch(
                `/api/staff/identity/sessions/${encodeURIComponent(activeExternalUserId)}/review`,
                {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ reviewed: true })
                }
            );
            const body = await readResponse(response);
            identityReviewed = body.reviewed === true;
            saveButton.disabled = !identityReviewed;
            setMessage(
                identityReviewed
                    ? "Identity review recorded. You can now save the staff record."
                    : "The identity review was not recorded.",
                identityReviewed ? "success" : "error"
            );
        } catch (error) {
            identityReviewed = false;
            saveButton.disabled = true;
            setMessage(`Could not record identity review: ${error.message}`, "error");
        } finally {
            confirmReviewButton.disabled = !reviewAcknowledged.checked;
        }
    }

    async function saveStaff(event) {
        event.preventDefault();
        if (!activeExternalUserId || !identityReviewed) {
            setMessage("Complete provider verification and review the extracted details before saving.", "error");
            return;
        }
        if (!form.reportValidity()) return;

        saveButton.disabled = true;
        saveButton.textContent = "Saving...";
        try {
            const authorized = await window.requestManagerAuthorization(
                "staff_management"
            );
            if (!authorized) {
                throw new Error("Manager approval was cancelled.");
            }
            const response = await fetch("/api/staff", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    staff_name: document.getElementById("staffName").value.trim(),
                    role: document.getElementById("staffRole").value.trim(),
                    contact_information: document.getElementById("staffContact").value.trim(),
                    employment_status: document.getElementById("employmentStatus").value,
                    identity_verification_id: activeExternalUserId
                })
            });
            await readResponse(response);
            setMessage("Verified staff record saved.", "success");
            saveButton.textContent = "Staff Saved";
            window.setTimeout(() => {
                window.location.href = "/index.html";
            }, 900);
        } catch (error) {
            saveButton.disabled = false;
            saveButton.textContent = "Save Staff";
            setMessage(`Could not save staff record: ${error.message}`, "error");
        }
    }

    async function deleteVerification() {
        if (!activeExternalUserId) return;
        if (!window.confirm(
            "Permanently delete this verification session and its ID/selfie data from Sumsub? This cannot be undone."
        )) return;
        deleteButton.disabled = true;
        try {
            if (statusRequestController) statusRequestController.abort();
            const authorized = await window.requestManagerAuthorization(
                "staff_management"
            );
            if (!authorized) {
                throw new Error("Manager approval was cancelled.");
            }
            const response = await fetch(
                `/api/staff/identity/sessions/${encodeURIComponent(activeExternalUserId)}`,
                { method: "DELETE" }
            );
            await readResponse(response);
            window.clearTimeout(checkStatus.timer);
            checkStatus.timer = null;
            activeExternalUserId = "";
            identityReviewed = false;
            extractedReview.hidden = true;
            sdkContainer.replaceChildren();
            saveButton.disabled = true;
            checkButton.hidden = true;
            deleteButton.hidden = true;
            startButton.disabled = false;
            startButton.textContent = "Start ID & Face Verification";
            setStatus("Not started");
            setMessage("Verification data was deleted from Sumsub and this system.", "success");
        } catch (error) {
            setMessage(`Could not delete verification data: ${error.message}`, "error");
        } finally {
            deleteButton.disabled = false;
        }
    }

    startButton.addEventListener("click", () => void startVerification());
    checkButton.addEventListener("click", () => {
        pollCount = 0;
        checkButton.hidden = true;
        void checkStatus();
    });
    reviewAcknowledged.addEventListener("change", () => {
        confirmReviewButton.disabled = !reviewAcknowledged.checked;
    });
    confirmReviewButton.addEventListener("click", () => void confirmReview());
    deleteButton.addEventListener("click", () => void deleteVerification());
    form.addEventListener("submit", saveStaff);
})();
