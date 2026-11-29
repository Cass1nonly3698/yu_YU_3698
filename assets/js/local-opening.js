/* Independent device-local video settings. Playback is owned by the inline core. */
(function () {
    'use strict';
    const evaluatedAt = performance.now();
    const runtime = window.RPHubLocalOpening;
    if (!runtime) return;
    if (!runtime.settingsExecuting(evaluatedAt)) return;
    const { MAX_BYTES, MAX_SECONDS, videoType, entryKey, mediaTransaction, savedMedia,
        validDuration, validRecord, releaseVideo } = runtime;

    async function isMp4(file) {
        // iOS Files can omit the MIME type. Check the container header before handing bytes to the decoder.
        const header = await file.slice(0, 64).arrayBuffer();
        if (header.byteLength < 16) return false;
        const view = new DataView(header);
        const boxSize = view.getUint32(0);
        if (view.getUint32(4) !== 0x66747970 || boxSize < 16 || boxSize > file.size) return false;
        const bytes = new Uint8Array(header);
        const brand = offset => String.fromCharCode(...bytes.subarray(offset, offset + 4));
        const mp4Brand = /^(isom|iso[2-9]|mp4[12]|avc1|hvc1|hev1|M4V |dash|MSNV|mp71)$/;
        if (mp4Brand.test(brand(8))) return true;
        for (let offset = 16; offset + 4 <= Math.min(header.byteLength, boxSize); offset += 4) {
            if (mp4Brand.test(brand(offset))) return true;
        }
        return false;
    }

    function inspectVideo(blob) {
        const probe = document.createElement('video');
        const url = URL.createObjectURL(blob);
        probe.muted = true;
        probe.playsInline = true;
        probe.preload = 'auto';
        return new Promise((resolve, reject) => {
            const timer = setTimeout(() => reject(new Error('无法读取视频画面，请使用可播放的 H.264 MP4。')), 5000);
            const finish = callback => value => {
                clearTimeout(timer);
                callback(value);
            };
            const accept = finish(resolve);
            const fail = finish(reject);
            probe.addEventListener('loadedmetadata', () => {
                if (!validDuration(probe.duration)) {
                    fail(new Error('开场视频时长须为 5 秒以内。'));
                } else if (!probe.videoWidth || !probe.videoHeight) {
                    fail(new Error('所选 MP4 没有可播放的视频画面。'));
                } else if (probe.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) {
                    // Decode a frame even when only metadata was fetched initially.
                    probe.currentTime = Math.min(0.1, probe.duration / 2);
                }
            }, { once:true });
            probe.addEventListener('loadeddata', () => {
                if (validDuration(probe.duration) && probe.videoWidth && probe.videoHeight) {
                    accept(probe.duration);
                }
            }, { once:true });
            probe.addEventListener('error', () => fail(new Error('视频无法解码，请选择可播放的 MP4。')), { once:true });
            probe.src = url;
        }).finally(() => releaseVideo(probe, url));
    }

    function bindSettings(dialog) {
        const input = dialog.querySelector('input');
        const [choose, preview, remove] = dialog.querySelectorAll('[data-opening-action]');
        const status = dialog.querySelector('[role="status"]');
        const player = dialog.querySelector('video');
        const diagnosis = dialog.querySelector('[data-opening-diagnosis]');
        let previewUrl;
        let current;
        let busy = false;
        let visit = 0;

        function paint(message) {
            choose.textContent = validRecord(current) ? '替换视频' : '导入视频';
            choose.disabled = busy;
            preview.disabled = busy || !validRecord(current);
            remove.disabled = busy || !current;
            status.textContent = message ?? (validRecord(current) ? '已设置本机开场视频。' : '尚未设置开场视频。');
        }

        function stopPreview() {
            if (previewUrl) {
                const url = previewUrl;
                previewUrl = undefined;
                player.hidden = true;
                releaseVideo(player, url);
            }
        }

        async function update(action, onError) {
            const activeVisit = visit;
            busy = true;
            paint('正在处理…');
            try {
                const message = await action(activeVisit);
                if (activeVisit === visit) paint(message);
            } catch (error) {
                if (activeVisit === visit) paint(onError(error));
            } finally {
                busy = false;
                if (dialog.open) {
                    choose.disabled = false;
                    preview.disabled = !validRecord(current);
                    remove.disabled = !current;
                }
            }
        }

        function openSettings() {
            visit++;
            current = null;
            if (!dialog.open) {
                diagnosis.parentElement.open = false;
                dialog.showModal();
            }
            update(async activeVisit => {
                const record = await savedMedia();
                if (activeVisit === visit) current = record;
            }, () => '无法读取本机开场视频，请稍后重试。');
        }
        document.addEventListener('click', event => {
            if (!event.target.closest?.('[data-open-local-opening]') || dialog.open || busy) return;
            openSettings();
        });

        choose.addEventListener('click', () => input.click());
        input.addEventListener('change', () => {
            const [file] = input.files;
            input.value = '';
            if (!file || !dialog.open || busy) return;
            stopPreview();
            update(async activeVisit => {
                if (file.size > MAX_BYTES) throw new Error('视频超过 5 MiB。');
                if (!await isMp4(file)) throw new Error('请选择 MP4 视频文件。');
                const blob = file.slice(0, file.size, videoType);
                const duration = await inspectVideo(blob);
                if (activeVisit !== visit || !dialog.open) return;
                const record = { version:1, blob, duration };
                try {
                    await mediaTransaction('readwrite', store => store.put(record, entryKey), true);
                } catch (error) {
                    throw new Error(error?.name === 'QuotaExceededError'
                        ? '本机存储空间不足，原开场视频已保留。'
                        : '无法保存本机开场视频，原设置已保留。');
                }
                current = record;
                return '开场视频已保存在本机。';
            }, error => error.message);
        });

        preview.addEventListener('click', async () => {
            stopPreview();
            const url = URL.createObjectURL(current.blob);
            previewUrl = url;
            player.hidden = false;
            player.muted = true;
            player.src = url;
            try {
                await player.play();
            } catch (_) {
                if (previewUrl === url) {
                    stopPreview();
                    paint('无法预览该视频，请重试或替换。');
                }
            }
        });
        player.addEventListener('error', () => {
            if (!previewUrl) return;
            stopPreview();
            paint('无法预览该视频，请重试或替换。');
        });

        remove.addEventListener('click', () => {
            if (!window.confirm('移除本机开场视频？所选原文件会保留。')) return;
            stopPreview();
            update(async () => {
                await mediaTransaction('readwrite', store => store.delete(entryKey));
                current = null;
                return '本机开场视频已移除。';
            }, () => '无法移除本机开场视频，请重试。');
        });
        dialog.addEventListener('close', () => {
            visit++;
            stopPreview();
        });
        window.addEventListener('pagehide', stopPreview);
        if (dialog.open) openSettings();
    }

    const dialog = document.getElementById('local-opening-settings');
    if (dialog && typeof dialog.showModal === 'function' && globalThis.indexedDB) {
        bindSettings(dialog);
        runtime.settingsReady();
    }
})();
