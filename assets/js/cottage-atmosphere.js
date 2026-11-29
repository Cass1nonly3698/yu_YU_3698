/* Visual-only room backgrounds. */
(function () {
    'use strict';
    const STORAGE_KEY = 'rp_hub_visual_cottage_v1';
    const DEFAULT_SCENE = 'cottage';
    const SCENES = {
        cottage: {
            label: '小房子',
            photos: {
                day: 'assets/images/cottage/balcony-day-v2.png',
                dusk: 'assets/images/cottage/balcony-dusk-v2.png',
                night: 'assets/images/cottage/balcony-night-v2.png'
            }
        },
        studio: {
            label: '白沙湾画室',
            photos: {
                day: 'assets/images/studio/day.webp',
                dusk: 'assets/images/studio/dusk.webp',
                night: 'assets/images/studio/night.webp'
            }
        }
    };
    const MODES = ['auto', 'day', 'dusk', 'night'];
    const LABELS = { day: '温柔日光', dusk: '一室晚霞', night: '留一盏灯' };
    const instances = new WeakMap();
    function phaseAt(timestamp) {
        const minutes = ((Math.floor(timestamp / 60000) + 480) % 1440 + 1440) % 1440;
        return minutes >= 360 && minutes < 1020 ? 'day' : minutes >= 1020 && minutes < 1140 ? 'dusk' : 'night';
    }
    function normalizePreference(value) {
        const scene = value?.scene;
        return {
            version: 1,
            scene: typeof scene === 'string' && Object.prototype.hasOwnProperty.call(SCENES, scene) ? scene : DEFAULT_SCENE,
            mode: MODES.includes(value?.mode) ? value.mode : 'auto'
        };
    }
    const scene = `<div class="cottage-atmosphere" aria-hidden="true">
      <div class="cottage-photo"></div><div class="cottage-reading-wash"></div>
    </div>`;

    function mount(root, options = {}) {
        if (!root) return null;
        if (instances.has(root)) return instances.get(root);
        const host = root.querySelector('[data-cottage-host]');
        if (!host) return null;
        const now = options.now || Date.now;
        let preference = normalizePreference(null), storage;
        try { storage = options.storage || window.localStorage; preference = normalizePreference(JSON.parse(storage.getItem(STORAGE_KEY))); } catch (_) { /* Visuals still work without storage. */ }
        host.innerHTML = scene + `<div class="cottage-toolbar"><span hidden data-cottage-place></span><span hidden data-cottage-caption></span><details class="cottage-controls"><summary aria-label="场景与光线"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true"><path d="M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 1 1 14 0Z"/><circle cx="12" cy="10" r="2.5"/></svg><span hidden data-cottage-icon></span><span hidden data-cottage-label></span></summary><div class="cottage-popover scene-sheet" role="dialog" aria-label="场景与光线"><header class="sheet-heading"><h2>场景与光线</h2><button type="button" class="icon-button" data-cottage-close aria-label="关闭场景与光线">${window.RPHubResidence.icon('close')}</button></header><div class="scene-choices" role="group" aria-label="场景">${Object.entries(SCENES).map(([id,d])=>`<button type="button" class="scene-choice" data-cottage-scene="${id}"><img data-cottage-thumb="${id}" alt=""><span>${window.RPHubResidence.icon(id==='cottage'?'home':'palette')}${d.label}</span></button>`).join('')}</div><div class="modes" role="group" aria-label="光线">${[['auto','clock','自动'],['day','sun','白天'],['dusk','sunset','黄昏'],['night','moon','夜晚']].map(([id,i,label])=>`<button type="button" class="mode" data-cottage-mode="${id}" ${id==='auto'?'aria-label="自动（跟随北京时间）"':''}>${window.RPHubResidence.icon(i)}${label}</button>`).join('')}</div><p class="cottage-save-status" role="status" aria-live="polite"></p></div></details></div>`;
        const details = host.querySelector('details');
        const status = host.querySelector('.cottage-save-status');
        const photo = host.querySelector('.cottage-photo');
        let renderedPhoto;
        function render() {
            const phase = preference.mode === 'auto' ? phaseAt(now()) : preference.mode;
            const definition = SCENES[preference.scene];
            const photoUrl = definition.photos[phase];
            host.querySelectorAll('[data-cottage-thumb]').forEach(img => { const src=SCENES[img.dataset.cottageThumb].photos[phase]; if(img.getAttribute('src')!==src) img.src=src; });
            if (renderedPhoto !== photoUrl) {
                photo.style.backgroundImage = `url("${photoUrl}")`;
                renderedPhoto = photoUrl;
            }
            root.dataset.cottageScene = preference.scene;
            root.dataset.cottagePhase = phase;
            root.dataset.cottageMode = preference.mode;
            host.querySelector('[data-cottage-place]').textContent = definition.label;
            host.querySelector('[data-cottage-caption]').textContent = LABELS[phase];
            host.querySelector('[data-cottage-icon]').textContent = { day: '☀', dusk: '◒', night: '☾' }[phase];
            host.querySelector('[data-cottage-label]').textContent = (preference.mode === 'auto' ? '自动' : '手动') + ' · ' + { day: '白天', dusk: '黄昏', night: '夜晚' }[phase];
            host.querySelectorAll('[data-cottage-mode]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.cottageMode === preference.mode)));
            host.querySelectorAll('[data-cottage-scene]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.cottageScene === preference.scene)));
        }
        function choose(event) {
            if (event.target.closest('[data-cottage-close]')) { details.open=false; details.querySelector('summary').focus(); return; }
            const button = event.target.closest('button[data-cottage-mode], button[data-cottage-scene]');
            if (!button || !host.contains(button)) return;
            const { cottageScene = preference.scene, cottageMode = preference.mode } = button.dataset;
            preference = normalizePreference({ scene: cottageScene, mode: cottageMode });
            try { storage.setItem(STORAGE_KEY, JSON.stringify(preference)); status.textContent = '已记住你的选择'; }
            catch (_) { status.textContent = '本次可预览；浏览器暂时无法保存选择。'; }
            render();
        }
        function outside(event) { if (!details.contains(event.target)) details.open = false; }
        function escape(event) { if (event.key === 'Escape' && details.open) { details.open = false; details.querySelector('summary').focus(); } }
        function sync(event) { if (event.key === STORAGE_KEY) { try { preference = normalizePreference(JSON.parse(event.newValue)); } catch (_) { preference = normalizePreference(null); } render(); } }
        host.addEventListener('click', choose);
        document.addEventListener('pointerdown', outside);
        document.addEventListener('keydown', escape);
        document.addEventListener('visibilitychange', render);
        window.addEventListener('pageshow', render);
        window.addEventListener('focus', render);
        window.addEventListener('storage', sync);
        const interval = window.setInterval(render, 30000);
        render();
        const controller = { render, destroy() {
            window.clearInterval(interval);
            host.removeEventListener('click', choose);
            document.removeEventListener('pointerdown', outside);
            document.removeEventListener('keydown', escape);
            document.removeEventListener('visibilitychange', render);
            window.removeEventListener('pageshow', render);
            window.removeEventListener('focus', render);
            window.removeEventListener('storage', sync);
            host.replaceChildren();
            delete root.dataset.cottageMounted;
            instances.delete(root);
        } };
        root.dataset.cottageMounted = 'true';
        instances.set(root, controller);
        return controller;
    }
    window.RPHubCottage = Object.freeze({ phaseAt, normalizePreference, mount, storageKey: STORAGE_KEY });
    // The Vue owner mounts this after its DOM is committed. Never inject into Vue's unmounted template.
})();
