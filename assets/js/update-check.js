// Remote version check. Configure the API URL in index.html.
(function () {
    const { onBeforeUnmount, onMounted } = Vue;
    const apiUrl = String(document.querySelector('meta[name="rphub-update-api"]')?.content || '')
        .trim()
        .replace(/\/+$/, '');
    const parseVersionId = value => (typeof value === 'number' || typeof value === 'string') &&
        /^\d{5}$/.test(String(value).trim())
        ? Number(value)
        : null;
    const currentVersionId = parseVersionId(window.RPHubLatestUpdate.id);
    // The installed changelog and the upstream feed advance independently.
    const readKey = 'shore:upstream-read:' + apiUrl;
    let acknowledged = 0;
    let notifiedVersionId = 0;
    const readThrough = () => {
        try {
            acknowledged = Math.max(acknowledged, parseVersionId(localStorage.getItem(readKey)) || 0);
        } catch { /* In restricted storage, only deduplicate this page. */ }
        return acknowledged;
    };
    const unread = id => currentVersionId !== null && parseVersionId(id) !== null &&
        Number(id) > Math.max(currentVersionId, readThrough());
    const confirm = id => {
        if (!unread(id)) return;
        acknowledged = Number(id);
        try { localStorage.setItem(readKey, String(acknowledged)); } catch { /* Session fallback above. */ }
    };

    const useUpdateCheck = (isAllowed = () => true) => {
        let timer = null;
        const check = async () => {
            if (!apiUrl || currentVersionId === null || document.hidden || !isAllowed()) return;
            try {
                const response = await fetch(`${apiUrl}/v1/version?current=${currentVersionId}`, {
                    cache: 'no-store'
                });
                if (!response.ok) throw new Error(`HTTP ${response.status}`);
                const data = await response.json();
                const latestVersionId = parseVersionId(data.latestVersionId);
                if (data.updateAvailable === true && latestVersionId > notifiedVersionId && unread(latestVersionId)) {
                    notifiedVersionId = latestVersionId;
                    window.dispatchEvent(new CustomEvent('rphub:update-available', {
                        detail: { versionId: latestVersionId }
                    }));
                }
            } catch {
                // A failed check must not affect normal RP-Hub use.
            }
        };
        const handleVisibility = () => {
            if (!document.hidden) check();
        };
        onMounted(() => {
            check();
            timer = setInterval(check, 20_000);
            document.addEventListener('visibilitychange', handleVisibility);
        });
        onBeforeUnmount(() => {
            clearInterval(timer);
            document.removeEventListener('visibilitychange', handleVisibility);
        });
    };

    window.RPHubUpdateCheck = Object.freeze({ useUpdateCheck, readKey, unread, confirm });
})();
