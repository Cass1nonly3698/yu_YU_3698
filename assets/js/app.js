const { createApp, ref, reactive, computed, onMounted, onBeforeUnmount, watch, nextTick } = Vue;
const { useTokenUsage } = window.RPHubComposables;
const { createMessageRenderer } = window.RPHubMessageRenderer;
const { AppNavigation } = window.RPHubLayoutComponents;
const { requestChatCompletion, requestJson } = window.RPHubApiClient;
const { buildApiEndpoint, buildUserInputToolMessages } = window.RPHubApiUtils;
const realTimeClock = window.RPHubRealTime;
const {
    ActionConfirmModal,
    ActiveToolEditorModal,
    AddCharacterModal,
    AutoImageGenModal,
    CharacterExportModal,
    CharacterEditorModal,
    CharacterCard,
    CharacterDeck,
    ContextViewerModal,
    EmbeddedViewContent,
    GenerationTimer,
    ExportSelectionModal,
    ModelSelectorModal,
    ModalHeader,
    ModalShell,
    PaginationControls,
    PresetEditorModal,
    RegexEditorModal,
    RetryConfirmModal,
    SecretInput,
    SettingsHelp,
    SettingsPageHeader,
    MemoryBackfillModal,
    MemoryCitationModal,
    StoryBranchModal,
    TokenUsageView,
    UiTemplatesView,
    UiTemplateEditorModal,
    UiTemplatePending,
    UpdateNotificationModal,
    UserSetupModal,
    WorldInfoEditorModal
} = window.RPHubComponents;
const {
    compressImage,
    defaultAvatar,
    generateUUID,
    getApiUsagePayload,
    getImageTagRegex,
    getToastIcon,
    normalizeApiUsage,
    parseCot,
    stringifyErrorDetail
} = window.RPHubUtils;
const {
    buildSummaryEmbeddingText,
    cosineSimilarity,
    flattenClassicMemories,
    getClassicMemoryKey,
    getNextClassicMemoryNo,
    getSummaryEmbedding,
    getSummarySources,
    markRuntimeRaw,
    normalizeEmbedding,
    numberClassicMemories,
    prepareClassicMemoriesForRuntime,
    quantizeEmbeddingForStorage,
    trimMemoryText
} = window.RPHubMemoryUtils;
const {
    appendEnhancedMemoryRecall,
    buildContextViewerState,
    buildConversationTurnSnapshot: createConversationTurnSnapshot,
    escapeXmlAttribute,
    getConversationTurnAtIndexFromSnapshot,
    getPostprocessedChatMessages: postprocessChatHistory,
    indentXmlText,
    injectContextMessages,
    isRoleMemoryContextContent,
    postprocessContextMessages,
    resolveWorldInfoEntries
} = window.RPHubContextUtils;
const {
    STORY_BRANCH_CHAT_EXPORT_TYPE,
    STORY_BRANCH_CHAT_EXPORT_VERSION,
    STORY_BRANCH_MAIN_ID,
    createStoryRouteMap,
    getConversationBodyLength,
    getStoryBranchOwnerId,
    getStoryBranchScopeId: buildStoryBranchScopeId,
    normalizeStoryBranches
} = window.RPHubStoryBranches;
const {
    buildCotPresetContent,
    corePresets: BUILTIN_CORE_PRESETS,
    managedPresets: BUILTIN_PRESETS
} = window.RPHubBuiltinPresets;
const {
    applyUiTemplateUpdateListToTemplate,
    cloneUiObject,
    createExecutableHtmlIframe,
    findUiTemplateUpdateBlock,
    inferInitialUiTemplateState,
    normalizeUiTemplate,
    normalizeUiTemplateUpdateList,
    parseUiTemplateUpdates,
    renderUiTemplateHtml,
    sanitizeUiTemplateImportEntry,
    setUiTemplateValue,
    stringifyUiSchema,
    stripUiTemplateUpdateBlock
} = window.RPHubUiTemplateUtils;
const {
    cloneForStorage,
    deleteScopedStoredValue,
    deleteStoredValue,
    getLegacyDb,
    getMainDb,
    getScopedStoredValue,
    getStoredValue,
    getStorageLogicalKey,
    initDB,
    isDatabaseClosingError,
    readStorageKeys,
    setScopedStoredValue,
    setStoredValue,
    unwrapForStorage
} = window.RPHubStorage;
const { prompts: BUILTIN_PROMPTS } = window.RPHubBuiltinContent;
const {
    activeTools: activeToolConfig,
    apiProviderOptions,
    defaultApiConfig: DEFAULT_API_CONFIG,
    defaultApiProviderId: DEFAULT_API_PROVIDER_ID,
    imageGenBaseUrl: IMAGE_GEN_BASE_URL,
    latestUpdate: latestUpdateConfig,
    systemRegexNames,
    systemWorldInfoNames,
    uiOptions
} = window.RPHubConfig;

// Configure marked to disable indented code blocks
// This allows indented HTML (like details/summary) to be rendered as HTML instead of code
marked.use({
    breaks: true,
    tokenizer: {
        // Disable the indentation-based code block tokenizer
        code(src) {
            return undefined;
        }
    }
});

const RollingText = {
    props: { value: { type: [String, Number], default: '' } },
    setup(props) {
        const text = computed(() => String(props.value ?? ''));
        const characters = computed(() => Array.from(text.value));
        return { characters, text };
    },
    template: `
        <span class="inline-flex" :aria-label="text">
            <span v-for="(character, index) in characters" :key="index" class="inline-grid overflow-hidden">
                <transition name="usage-roll" appear>
                    <span :key="character" class="col-start-1 row-start-1" aria-hidden="true">{{ character }}</span>
                </transition>
            </span>
        </span>`
};

const app = createApp({
    components: {
        ActionConfirmModal,
        ActiveToolEditorModal,
        AddCharacterModal,
        AppNavigation, WeatherMeter: window.ShoreWeatherMeter,
        ResidenceSpaces: window.RPHubResidence.ResidenceSpaces,
        FryPage: Vue.defineAsyncComponent(()=>import('./fry-page.js?v=journal-6')),
        LemuriaPage: Vue.defineAsyncComponent(()=>import('./lemuria-page.js?v=1')),
        ShellPage: Vue.defineAsyncComponent(()=>import('./shell-page.js?v=fry-1')),
        CalendarPage: Vue.defineAsyncComponent(() => import('./calendar-page.js?v=series-1')),
        ArchiveCabinet: Vue.defineAsyncComponent({
            loader: () => import('./archive-cabinet.js?v=joint-1'),
            errorComponent: { emits:['back'], template:'<section class="an-residence-page study"><header class="app-topbar"><button class="icon-button" @click="$emit(&quot;back&quot;)" aria-label="返回上一页">‹</button><h1>档案柜</h1></header><p class="page-scroll">档案柜资源未能载入，请返回后重试。</p></section>' }
        }),
        FloatingNavigation: window.RPHubResidence.FloatingNavigation,
        ResidenceThemeControl: window.RPHubResidence.ResidenceThemeControl,
        AutoImageGenModal,
        CharacterExportModal,
        CharacterEditorModal,
        CharacterCard,
        CharacterDeck,
        CustomSelect: window.RPHubCustomSelect,
        ContextViewerModal,
        EmbeddedViewContent,
        GenerationTimer,
        ExportSelectionModal,
        ModelSelectorModal,
        PaginationControls,
        PresetEditorModal,
        RegexEditorModal,
        RetryConfirmModal,
        RollingText,
        SecretInput,
        SettingsHelp,
        SettingsPageHeader,
        MemoryBackfillModal,
        MemoryCitationModal,
        StoryBranchModal,
        TokenUsageView,
        UiTemplatesView,
        UiTemplateEditorModal,
        UpdateNotificationModal,
        UiTemplatePending,
        UserSetupModal,
        WorldInfoEditorModal
    },
    setup() {
        const cardUtils = window.RPHubCardUtils;
        const {
            fontSizes: fontSizeOptions,
            imageCounts: imageGenCountOptions,
            imageModels: imageModelOptions,
            imageSizes: imageSizeOptions,
            imageStyles: imageStyleOptions,
            popularModelFamilies,
            presetRoleDisplayLabels,
            presetRoles: presetRoleOptions,
            uiTemplatePlacements: uiTemplatePlacementOptions,
            worldInfoPositions: worldInfoPositionOptions
        } = uiOptions;
        const ACTIVE_TOOL_KEYWORD_TYPE = activeToolConfig.types.keyword;
        const ACTIVE_TOOL_WEB_TYPE = activeToolConfig.types.web;
        const ACTIVE_TOOL_RANDOM_TYPE = activeToolConfig.types.random;
        const ACTIVE_TOOL_MIN_RESULT_COUNT = activeToolConfig.resultCount.min;
        const ACTIVE_TOOL_DEFAULT_RESULT_COUNT = activeToolConfig.resultCount.default;
        const ACTIVE_TOOL_MAX_RESULT_COUNT = activeToolConfig.resultCount.max;
        const ACTIVE_TOOL_RESULT_COUNT_VERSION = activeToolConfig.resultCount.version;
        const ACTIVE_TOOL_MAX_AUTO_CONTINUE = activeToolConfig.maxAutoContinue;
        const ACTIVE_TOOL_AGGRESSIVENESS_ADAPTIVE = activeToolConfig.aggressiveness.adaptive;
        const ACTIVE_TOOL_AGGRESSIVENESS_OPTIONS = activeToolConfig.aggressiveness.options;
        const ACTIVE_TOOL_REMINDERS = activeToolConfig.aggressiveness.reminders;
        const ACTIVE_TOOL_TAVILY_ENDPOINT = activeToolConfig.tavily.searchEndpoint;
        const ACTIVE_TOOL_TAVILY_EXTRACT_ENDPOINT = activeToolConfig.tavily.extractEndpoint;
        const ACTIVE_TOOL_TAVILY_SEARCH_DEPTH = activeToolConfig.tavily.searchDepth;
        const ACTIVE_TOOL_TAVILY_EXTRACT_MAX_URLS = ACTIVE_TOOL_DEFAULT_RESULT_COUNT;
        const getDefaultActiveToolDefinitions = () => activeToolConfig.defaults.map(tool => ({ ...tool }));

        // --- State ---
        const globalConfirmModal = ref({
            show: false,
            title: '',
            message: '',
            onConfirm: null,
            onCancel: null
        });
        const updateModalRef = ref(null);

        const showVueConfirmModal = (title, message) => {
            return new Promise((resolve) => {
                globalConfirmModal.value = {
                    show: true,
                    title,
                    message,
                    onConfirm: () => {
                        globalConfirmModal.value.show = false;
                        resolve(true);
                    },
                    onCancel: () => {
                        globalConfirmModal.value.show = false;
                        resolve(false);
                    }
                };
            });
        };

        const currentView = ref('chat');
        const isNavigationOpen = ref(false);
        const showDescriptionPanel = ref(false);
        const showModelSelector = ref(false);
        const modelSelectionTarget = ref('model');
        const showChatModelSelector = ref(false);
        const showCharacterEditor = ref(false);
        const showPresetEditor = ref(false);
        const showUiTemplateEditor = ref(false);
        const uiTemplateUpdateStatus = reactive({ state: 'idle', message: '待命', targetMessageId: null });
        let uiTemplateUpdateSeq = 0;
        let uiTemplateUpdateAbortController = null;
        const showRegexEditor = ref(false);
        const showWorldInfoEditor = ref(false);
        const showActiveToolEditor = ref(false);
        const showUserSetupModal = ref(false);
        const showAutoImageGenModal = ref(false);
        // 仅保存本轮原生 assistant/tool 消息，不写入用户消息或长期记忆。
        const activeToolMessages = [];
        const tempUserSetup = reactive({ name: '', description: '', person: 'second' });
        const characterDisplayLimit = ref(8);
        const hasOpenedCharacterManager = ref(false);
        const isDesktopCharacterLayout = ref(window.innerWidth >= 768);

        // Quota State
        const quotaValue = ref(0);
        const quotaLoading = ref(false);
        const quotaError = ref(false);

        const fetchQuota = async () => {
            quotaLoading.value = true;
            quotaError.value = false;
            try {
                const imageGenToken = settings.imageGenKey.trim();
                if (!imageGenToken) {
                    quotaValue.value = 0;
                    return;
                }
                const baseUrl = IMAGE_GEN_BASE_URL;
                const response = await fetch(`${baseUrl}/api/api/getUser`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ toUserId: imageGenToken })
                });
                const data = await response.json();
                if (data.status === 'ok' && data.type === 'sta1n') {
                    const val = Number.parseInt(data.data?.value, 10);
                    if (!Number.isFinite(val)) throw new Error('Invalid quota value');
                    quotaValue.value = val;
                } else {
                    quotaError.value = true;
                }
            } catch (e) {
                console.error('Quota fetch error:', e);
                quotaError.value = true;
            } finally {
                quotaLoading.value = false;
            }
        };

        const showConfirmModal = ref(false);
        const confirmMessage = ref('');
        const confirmCallback = ref(null);
        const showMemoryBackfillModal = ref(false);
        const isGenerating = ref(false);
        const isReceiving = ref(false);
        const isThinking = ref(false);
        const activeToolContinuationMessageId = ref(null);
        const activeToolContinuationToolCallId = ref(null);
        const activeToolContinuationHasResponse = ref(false);
        const activeToolHandoffPending = ref(false);
        const activeToolQueueRunning = ref(false);
        const activeToolContinuationPending = ref(false);
        let activeToolQueueAbortController = null;
        const abortController = ref(null);
        const userInput = ref('');
        const pendingCardInteraction = ref('');
        const pendingChatImages = ref([]);
        const pendingChatImageReadCount = ref(0);
        let chatImageSelectionEpoch = 0;
        const modelSearchQuery = ref('');
        const activeModelTag = ref('all');
        const characterSearchQuery = ref('');
        const availableModels = ref([]);
        const toasts = ref([]);
        let toastIdSeed = 0;
        const chatContainer = ref(null);
        const isChatFullscreen = ref(false);
        const isMobileKeyboardOpen = ref(false);
        const inputBox = ref(null);
        const messageElements = ref([]);
        let mobileViewportRaf = null;
        let mobileKeyboardBlurTimer = null;
        let lastAppliedMobileViewportHeight = 0;
        let lastAppliedMobileKeyboardInset = 0;
        let lastAppliedMobileBackgroundHeight = 0;

        let scrollRevealObserver = null;
        const initScrollReveal = () => {
            if (window.IntersectionObserver) {
                scrollRevealObserver = new IntersectionObserver((entries) => {
                    entries.forEach(entry => {
                        if (entry.isIntersecting) {
                            entry.target.dataset.revealed = 'true';
                            entry.target.classList.add('reveal-active');
                            scrollRevealObserver.unobserve(entry.target);
                        }
                    });
                }, {
                    threshold: 0,
                    rootMargin: '50px 0px 50px 0px'
                });
            }
        };

        // Watch for changes in the message list to observe new bubbles
        watch(messageElements, (newEls) => {
            if (!scrollRevealObserver) initScrollReveal();
            if (scrollRevealObserver && newEls) {
                newEls.forEach(el => {
                    if (el instanceof HTMLElement && el.dataset.revealed !== 'true' && !el.classList.contains('reveal-active')) {
                        scrollRevealObserver.observe(el);
                    }
                });
            }
        }, { deep: true, flush: 'post' });


        const autoResizeInput = () => {
            if (inputBox.value) {
                inputBox.value.style.height = 'auto';
                if (userInput.value === '') {
                    inputBox.value.style.height = '';
                } else {
                    inputBox.value.style.height = inputBox.value.scrollHeight + 'px';
                }
            }
        };

        watch(userInput, () => {
            nextTick(autoResizeInput);
        });

        const isMobileViewport = () => (
            (window.matchMedia && window.matchMedia('(max-width: 768px)').matches)
            || window.innerWidth <= 768
        );

        const toggleNavigation = () => {
            isNavigationOpen.value = !isNavigationOpen.value;
        };

        const closeNavigation = () => {
            isNavigationOpen.value = false;
        };

        const applyMobileVisualViewportHeight = (height, { force = false } = {}) => {
            if (!Number.isFinite(height) || height <= 0) return;
            const safeHeight = Math.max(320, Math.round(height));
            if (!force && Math.abs(safeHeight - lastAppliedMobileViewportHeight) < 2) return;
            lastAppliedMobileViewportHeight = safeHeight;
            document.documentElement.style.setProperty('--app-visual-height', `${safeHeight}px`);
            const appElement = document.getElementById('app');
            if (appElement?.style.height) appElement.style.height = '';
        };

        const applyMobileKeyboardInset = (inset, { force = false } = {}) => {
            const safeInset = Math.max(0, Math.round(Number(inset) || 0));
            if (!force && Math.abs(safeInset - lastAppliedMobileKeyboardInset) < 2) return;
            lastAppliedMobileKeyboardInset = safeInset;
            document.documentElement.style.setProperty('--keyboard-inset', `${safeInset}px`);
        };

        const applyMobileBackgroundHeight = (height, { force = false } = {}) => {
            if (!Number.isFinite(height) || height <= 0) return;
            const safeHeight = Math.max(
                320,
                Math.round(height),
                lastAppliedMobileBackgroundHeight
            );
            if (!force && Math.abs(safeHeight - lastAppliedMobileBackgroundHeight) < 2) return;
            lastAppliedMobileBackgroundHeight = safeHeight;
            document.documentElement.style.setProperty('--chat-bg-height', `${safeHeight}px`);
        };

        const syncMobileVisualViewport = ({ force = false } = {}) => {
            if (!isMobileViewport()) {
                closeNavigation();
                isMobileKeyboardOpen.value = false;
                lastAppliedMobileViewportHeight = 0;
                lastAppliedMobileKeyboardInset = 0;
                lastAppliedMobileBackgroundHeight = 0;
                document.documentElement.style.removeProperty('--app-visual-height');
                document.documentElement.style.removeProperty('--keyboard-inset');
                document.documentElement.style.removeProperty('--chat-bg-height');
                return;
            }

            const viewport = window.visualViewport;
            const height = viewport?.height || window.innerHeight || document.documentElement.clientHeight;
            const layoutHeight = window.innerHeight || document.documentElement.clientHeight || height;
            const viewportOffsetTop = viewport?.offsetTop || 0;
            const visualHeightForLayout = viewport ? height + viewportOffsetTop : height;
            const inputFocused = document.activeElement === inputBox.value;
            const keyboardInset = viewport
                ? Math.max(0, layoutHeight - height - viewportOffsetTop)
                : 0;
            const viewportCompressed = viewport && height < layoutHeight - 80;
            const keyboardOpen = !!(viewportCompressed || keyboardInset > 40);
            const keyboardInsetForLayout = keyboardOpen ? keyboardInset : 0;
            const appHeightForLayout = keyboardInsetForLayout > 0 ? layoutHeight : visualHeightForLayout;
            const freezeBackground = inputFocused || keyboardOpen || isMobileKeyboardOpen.value;
            const backgroundHeight = freezeBackground
                ? Math.max(lastAppliedMobileBackgroundHeight, lastAppliedMobileViewportHeight, appHeightForLayout)
                : Math.max(layoutHeight, visualHeightForLayout);

            applyMobileVisualViewportHeight(appHeightForLayout, { force });
            applyMobileKeyboardInset(keyboardInsetForLayout, { force });
            applyMobileBackgroundHeight(backgroundHeight, { force });
            isMobileKeyboardOpen.value = !!(inputFocused || keyboardOpen);

        };

        const scheduleMobileVisualViewportSync = (options = {}) => {
            if (mobileViewportRaf) cancelAnimationFrame(mobileViewportRaf);
            mobileViewportRaf = requestAnimationFrame(() => {
                mobileViewportRaf = null;
                syncMobileVisualViewport(options);
            });
        };

        const handleChatInputFocus = () => {
            if (!isMobileViewport()) return;
            clearTimeout(mobileKeyboardBlurTimer);
            isMobileKeyboardOpen.value = true;
            scheduleMobileVisualViewportSync({ force: true });
        };

        const handleChatInputBlur = () => {
            clearTimeout(mobileKeyboardBlurTimer);
            mobileKeyboardBlurTimer = setTimeout(() => {
                isMobileKeyboardOpen.value = false;
                scheduleMobileVisualViewportSync({ force: true });
            }, 180);
        };

        const handleMobileViewportResize = () => {
            isDesktopCharacterLayout.value = window.innerWidth >= 768;
            scheduleMobileVisualViewportSync();
        };
        const handleMobileOrientationChange = () => {
            lastAppliedMobileBackgroundHeight = 0;
            document.documentElement.style.removeProperty('--chat-bg-height');
            scheduleMobileVisualViewportSync({ force: true });
        };

        // Service Status
        const apiStatus = ref('unknown'); // 'unknown', 'checking', 'connected', 'error'
        const apiLatency = ref(0);
        const imageGenStatus = ref('unknown');
        const imageGenLatency = ref(0);

        const user = reactive({
            name: '请前往设置自定义你的名称',
            description: '',
            preferences: '',
            avatar: '',
            person: 'second', //记录人称偏好：second 或 third
        });
        const replaceUserNamePlaceholder = (value) => String(value ?? '')
            .replace(/\{\{\s*user\s*\}\}/gi, () => String(user.name || '').trim());
        const buildUserInfoPrompt = () => BUILTIN_PROMPTS.buildUserInfoPrompt(user);
        const getCurrentCharacterPrompt = () => BUILTIN_PROMPTS.buildCharacterPrompt(currentCharacter.value);

        const userProfiles = ref([]);
        const activeProfileId = ref(null);
        const showProfileDropdown = ref(false);

        watch(user, (newVal) => {
            if (activeProfileId.value) {
                const profileIndex = userProfiles.value.findIndex(p => p.uuid === activeProfileId.value);
                if (profileIndex !== -1) {
                    const currentProfile = userProfiles.value[profileIndex];
                    if (currentProfile.name !== newVal.name ||
                        currentProfile.description !== newVal.description ||
                        currentProfile.preferences !== newVal.preferences ||
                        currentProfile.avatar !== newVal.avatar ||
                        currentProfile.person !== newVal.person) {
                        userProfiles.value[profileIndex] = JSON.parse(JSON.stringify(newVal));
                        userProfiles.value[profileIndex].uuid = activeProfileId.value;
                    }
                }
            }
        }, { deep: true });

        const MAX_CONTEXT_SIZE = 1000000;

        const settings = reactive({
            apiUrl: DEFAULT_API_CONFIG.apiUrl,
            apiKey: DEFAULT_API_CONFIG.apiKey,
            apiProviderId: DEFAULT_API_PROVIDER_ID,
            apiProviderKeys: {},
            recallChannelLimits: [],
            customApiUrl: '',
            model: DEFAULT_API_CONFIG.qualityModel,
            contextSize: MAX_CONTEXT_SIZE,
            temperature: 1.0,
            selectedModelSlot: 'quality',
            reasoningEffort: '',
            stream: true,
            activeToolAggressiveness: 'adaptive',
            weatherCity: null,
            realTimePreference: { ...realTimeClock.defaults },

            useCharacterBackground: true,
            immersiveMode: false,
            showLatestUsageBar: false,
            showMemoryCitations: false,
            residenceNavPosition: null,
            preventTruncation: false,
            styleFilterEnabled: true,
            uiTemplateEnabled: false,
            uiTemplateModel: '',
            uiTemplateAnalysisDepth: 4,
            uiTemplateInjectContext: false,
            uiTemplateMainModelAnalysis: true,
            fontSize: window.innerWidth > 768 ? 16 : 14,
            imageGenKey: '',
            imageStyle: 'vertical',
            customImageArtists: '',
            imageModel: 'nai-diffusion-4-5-full',
            imageSize: '竖图',
            imageGenCount: 2,
            qualityModel: DEFAULT_API_CONFIG.qualityModel,
            balancedModel: DEFAULT_API_CONFIG.balancedModel,
            fastModel: DEFAULT_API_CONFIG.fastModel
        });
        const realTimeDraft = reactive({ mode: 'beijing', ianaZone: '' });
        const realTimeSaving = ref(false);
        const realTimeSettingsStatus = ref('');
        const externalRealTime = ref(false);
        const lastRealTimeRequest = ref('');
        let realTimeRequestCount = 0;
        const newTimedReplies = new WeakSet();
        try { externalRealTime.value = localStorage.getItem(realTimeClock.legacyKey) === '1'; } catch (_) { }
        const realTimeNeedsFallback = computed(() => settings.realTimePreference.mode === 'manual'
            && !realTimeClock.isSupportedZone(settings.realTimePreference.ianaZone));
        const setExternalRealTime = enabled => {
            externalRealTime.value = enabled;
            lastRealTimeRequest.value = '';
            try {
                if (enabled) localStorage.setItem(realTimeClock.legacyKey, '1');
                else localStorage.removeItem(realTimeClock.legacyKey);
                realTimeSettingsStatus.value = enabled ? '当前浏览器已切到旧脚本兼容模式。' : '当前浏览器已切到原生现实时间。';
            } catch (_) { realTimeSettingsStatus.value = '此次打开时已切换，浏览器未能保存这个选择。'; }
        };
        const formatRealTimeHeading = realTimeClock.formatHeading;
        const formatRealTimeHeadingZone = value => `${value.zone} · UTC${realTimeClock.formatOffset(value.offsetMinutes)}`;
        const v5UnsupportedImageStyles = new Set(['r18', 'lolita25d', 'anime']);
        const availableImageStyleOptions = computed(() => settings.imageModel === 'nai-diffusion-5-full'
            ? imageStyleOptions.filter(option => !v5UnsupportedImageStyles.has(option.value))
            : imageStyleOptions);
        const getImageModelName = (value) => (imageModelOptions.find(option => option.value === value)?.label
            || imageModelOptions[0].label).replace(/（[^）]*）$/, '');
        const normalizeFontSize = (value) => {
            const size = Number(value);
            return Number.isFinite(size) ? Math.max(12, Math.min(20, Math.round(size))) : 16;
        };

        const showApiProviderSelector = ref(false);
        const customApiProviderOption = {
            id: 'custom',
            name: '自定义',
            apiUrl: '',
            icon: ''
        };
        const customApiProviderOptions = [customApiProviderOption];
        const isCustomApiProviderId = (id) => id === 'custom';
        const normalizeApiProviderUrl = (url) => String(url || '').replace(/\/+$/, '').toLowerCase();
        const getApiProviderById = (id) => apiProviderOptions.find(provider => provider.id === id);
        const getApiProviderByUrl = (url) => {
            const currentUrl = normalizeApiProviderUrl(url);
            return apiProviderOptions.find(provider => normalizeApiProviderUrl(provider.apiUrl) === currentUrl);
        };
        const syncCurrentApiKeyToProvider = () => {
            const providerId = settings.apiProviderId;
            settings.apiProviderKeys[providerId] = settings.apiKey || '';
            if (isCustomApiProviderId(providerId)) {
                settings.customApiUrl = settings.apiUrl || '';
            }
        };
        const normalizeApiProviderSettings = (savedSettings = settings) => {
            if (!settings.apiProviderKeys || typeof settings.apiProviderKeys !== 'object' || Array.isArray(settings.apiProviderKeys)) {
                settings.apiProviderKeys = {};
            }
            // 将旧的当前自定义2配置并入唯一的自定义入口。
            if (settings.apiProviderId === 'custom2') {
                settings.apiProviderId = 'custom';
                settings.customApiUrl = savedSettings.customApiUrl2 || settings.apiUrl || '';
                settings.apiProviderKeys.custom = settings.apiKey || settings.apiProviderKeys.custom2 || '';
            }
            delete settings.apiProviderKeys.custom2;
            [...apiProviderOptions, ...customApiProviderOptions].forEach(provider => {
                if (typeof settings.apiProviderKeys[provider.id] !== 'string') {
                    settings.apiProviderKeys[provider.id] = '';
                }
            });

            let provider = getApiProviderById(settings.apiProviderId);
            if (!provider && !isCustomApiProviderId(settings.apiProviderId)) {
                provider = getApiProviderByUrl(settings.apiUrl);
                settings.apiProviderId = provider?.id || DEFAULT_API_PROVIDER_ID;
            }
            if (isCustomApiProviderId(settings.apiProviderId)) {
                settings.customApiUrl = settings.customApiUrl || settings.apiUrl || '';
                settings.apiUrl = settings.customApiUrl;
            } else {
                provider = getApiProviderById(settings.apiProviderId) || getApiProviderById(DEFAULT_API_PROVIDER_ID);
                settings.apiProviderId = provider.id;
                settings.apiUrl = provider.apiUrl;
            }

            if (settings.apiKey && !settings.apiProviderKeys[settings.apiProviderId]) {
                settings.apiProviderKeys[settings.apiProviderId] = settings.apiKey;
            }
            settings.apiKey = settings.apiProviderKeys[settings.apiProviderId] || '';
        };
        const selectedApiProvider = computed(() => {
            if (isCustomApiProviderId(settings.apiProviderId)) return customApiProviderOption;
            const selectedProvider = getApiProviderById(settings.apiProviderId);
            if (selectedProvider) return selectedProvider;
            return getApiProviderByUrl(settings.apiUrl) || customApiProviderOption;
        });
        const isCustomApiProvider = computed(() => isCustomApiProviderId(selectedApiProvider.value.id));
        const selectApiProvider = (provider) => {
            syncCurrentApiKeyToProvider();
            settings.apiProviderId = provider.id;
            settings.apiUrl = isCustomApiProviderId(provider.id)
                ? settings.customApiUrl || ''
                : provider.apiUrl;
            settings.apiKey = settings.apiProviderKeys[provider.id] || '';
            showApiProviderSelector.value = false;
        };
        normalizeApiProviderSettings();

        watch(() => settings.apiKey, (newKey) => {
            const providerId = settings.apiProviderId;
            if (settings.apiProviderKeys[providerId] !== (newKey || '')) {
                settings.apiProviderKeys[providerId] = newKey || '';
            }
        });

        watch(() => settings.apiUrl, (newUrl) => {
            if (isCustomApiProviderId(settings.apiProviderId)) {
                settings.customApiUrl = newUrl || '';
            }
        });

        const syncSettingsToGenerator = () => {
            const iframe = document.querySelector('iframe[src*="character"]');
            if (iframe && iframe.contentWindow) {
                try {
                    const syncData = {
                        type: 'SYNC_SETTINGS',
                        settings: JSON.parse(JSON.stringify(settings))
                    };
                    iframe.contentWindow.postMessage(syncData, '*');
                } catch (e) {
                    console.error('Settings sync failed:', e);
                }
            }
        };

        let workshopImportPending = false;
        let squareImportPending = false;
        const getSquareFrame = () => document.querySelector(`iframe[src="${squareUrl.value}"]`);
        // The plaza follows RP-Hub's day/night theme while it is embedded here.
        const sendSquareTheme = (target = getSquareFrame()?.contentWindow) => target?.postMessage(
            { type: 'RPHUB_THEME', theme: document.documentElement.dataset.appTheme }, new URL(squareUrl.value).origin
        );
        window.addEventListener('rphub-theme-change', () => sendSquareTheme());
        // Each embedded page may only use its own message bridge.
        window.addEventListener('message', async (event) => {
            if (['RPH_FORUM_READY', 'RPH_FORUM_IMPORT_CARD', 'RPH_FORUM_THEME_REQUEST'].includes(event.data?.type)) {
                const iframe = getSquareFrame();
                if (!iframe || event.source !== iframe.contentWindow || event.origin !== new URL(squareUrl.value).origin) return;
                if (event.data.type === 'RPH_FORUM_THEME_REQUEST') {
                    sendSquareTheme(event.source);
                    return;
                }
                if (event.data.type === 'RPH_FORUM_READY') {
                    event.source.postMessage({ type: 'RPHUB_IMPORT_READY' }, event.origin);
                    return;
                }
                const { requestId, buffer } = event.data;
                if (typeof requestId !== 'string' || !/^[\w-]{1,80}$/.test(requestId)) return;
                const reply = (result) => event.source.postMessage({ type: 'RPHUB_IMPORT_RESULT', requestId, ...result }, event.origin);
                if (squareImportPending) {
                    reply({ error: '上一张角色卡仍在导入，请稍后再试' });
                    return;
                }
                squareImportPending = true;
                try {
                    if (!(buffer instanceof ArrayBuffer) || !buffer.byteLength || buffer.byteLength > 100 * 1024 * 1024) {
                        throw new Error('角色卡文件无效或超过 100 MB');
                    }
                    const { data } = cardUtils.parsePngCharacterData(buffer);
                    const source = data?.data || data;
                    if (!source || typeof source.name !== 'string' || !source.name.trim()) throw new Error('角色卡缺少有效名称');
                    const avatar = await cardUtils.blobToDataUrl(new Blob([buffer], { type: 'image/png' }));
                    const char = await importCharacterData(data, avatar, { activate: false });
                    try {
                        const index = characters.value.findIndex(item => item.uuid === char.uuid);
                        if (!await selectCharacter(index, false, { silent: true })) throw new Error('切换未完成');
                    } catch (error) {
                        console.error('Square character switch failed:', error);
                        throw new Error('角色卡已导入，但自动切换未完成，请在角色库手动选择，无需重复导入');
                    }
                    reply({ name: char.name });
                } catch (error) {
                    console.error('Square import failed:', error);
                    reply({ error: error.message || '导入失败，请重试' });
                } finally {
                    squareImportPending = false;
                }
                return;
            }

            if (event.data && event.data.type === 'WORKSHOP_READY') {
                if (event.source !== document.querySelector('iframe[src*="character/index.html"]')?.contentWindow) return;
                syncSettingsToGenerator();
            }

            if (event.data?.type === 'WORKSHOP_IMPORT_AND_PLAY') {
                const iframe = document.querySelector('iframe[src*="character/index.html"]');
                if (!iframe || event.source !== iframe.contentWindow || workshopImportPending) return;
                workshopImportPending = true;
                try {
                    if (!event.data.card?.data || typeof event.data.card.data.name !== 'string' || !event.data.card.data.name.trim()) {
                        throw new Error('角色卡缺少名称，请先完善角色卡');
                    }
                    const char = await importCharacterData(event.data.card, event.data.avatar, { askImageGeneration: false });
                    if (currentCharacter.value?.uuid !== char.uuid || currentView.value !== 'chat') {
                        throw new Error('角色卡已导入，暂时未能进入对话，请从角色卡管理中打开');
                    }
                } catch (error) {
                    console.error('Workshop import failed:', error);
                    event.source.postMessage({ type: 'WORKSHOP_IMPORT_RESULT', error: error.message || '导入失败，请重试' }, '*');
                    showToast(error.message || '导入失败，请重试', 'error');
                } finally {
                    workshopImportPending = false;
                }
                return;
            }

            if (event.data?.type === 'REQUEST_RPHUB_API_SETTINGS') {
                const iframe = document.querySelector('iframe[src*="novel/index.html"]');
                if (event.source !== iframe?.contentWindow) return;

                const providers = [
                    ...apiProviderOptions.map(({ id, name, apiUrl, icon }) => ({ id, name, apiUrl, icon })),
                    ...customApiProviderOptions.map(({ id, name }) => ({
                        id,
                        name,
                        apiUrl: settings.customApiUrl || '',
                        icon: ''
                    }))
                ];
                event.source.postMessage({
                    type: 'RPHUB_API_SETTINGS',
                    requestId: event.data.requestId,
                    settings: {
                        apiProviderId: settings.apiProviderId,
                        apiProviderKeys: JSON.parse(JSON.stringify(settings.apiProviderKeys)),
                        apiKey: settings.apiKey,
                        customApiUrl: settings.customApiUrl
                    },
                    providers
                }, '*');
            }
        });

        watch(() => [settings.apiUrl, settings.apiKey, settings.model], ([, , newModel]) => {
            if (!_initComplete) { syncSettingsToGenerator(); return; }
            if (newModel !== settings.fastModel && newModel !== settings.balancedModel) {
                settings.qualityModel = newModel; // 确保 qualityModel 也同步更新
            }



            // Update currentModelMode based on the actual selected model
            if (settings[`${currentModelMode.value}Model`] === newModel) {
                // Preserve the explicitly selected slot even when two slots use the same model.
            } else if (newModel === settings.fastModel) {
                currentModelMode.value = 'fast';
            } else if (newModel === settings.balancedModel) {
                currentModelMode.value = 'balanced';
            } else {
                currentModelMode.value = 'quality';
            }

            syncSettingsToGenerator();
        });

        // Watch image gen and model settings for sync
        watch(() => [settings.imageGenKey, settings.imageModel, settings.imageStyle, settings.customImageArtists, settings.imageGenCount, settings.qualityModel, settings.balancedModel, settings.fastModel, settings.uiTemplateModel], () => {
            syncSettingsToGenerator();
        });

        const currentModelMode = computed({
            get: () => settings.selectedModelSlot,
            set: mode => { settings.selectedModelSlot = mode; }
        });
        const isGeminiModel = computed(() => /gemini/i.test(String(settings.model || '')));
        const isTruncationEnabled = computed(() => isGeminiModel.value && settings.preventTruncation);
        const modelMode = computed({
            get: () => {
                return currentModelMode.value;
            },
            set: (val) => {
                currentModelMode.value = val;
                if (val === 'fast') {
                    settings.model = settings.fastModel;
                } else if (val === 'balanced') {
                    settings.model = settings.balancedModel;
                } else {
                    settings.model = settings.qualityModel;
                }
                showModelSelector.value = false;
                showChatModelSelector.value = false;
            }
        });
        const reasoningEffortOptions = [
            { value: 'none', label: '关闭' },
            { value: 'low', label: '低（Low）' },
            { value: 'medium', label: '中（Medium）' },
            { value: 'high', label: '高（High）' },
            { value: 'max', label: '最高（Max）' },
            { value: '', label: '默认' }
        ];
        const reasoningEffortSlider = computed({
            get: () => Math.max(0, reasoningEffortOptions.findIndex(option => option.value === settings.reasoningEffort)),
            set: index => { settings.reasoningEffort = reasoningEffortOptions[index]?.value || ''; }
        });
        const reasoningEffortLabel = computed(() => reasoningEffortOptions[reasoningEffortSlider.value].label);
        const chatModelSlots = computed(() => [
            { mode: 'quality', model: settings.qualityModel },
            { mode: 'balanced', model: settings.balancedModel },
            { mode: 'fast', model: settings.fastModel }
        ]);
        const selectChatModelSlot = (slot) => {
            if (!slot?.model) return;
            currentModelMode.value = slot.mode;
            settings.model = slot.model;
        };


        const characters = ref([]);
        const showAddCharacterMenu = ref(false);
        const currentCharacterIndex = ref(-1);
        const switchingCharacterIndex = ref(-1);

        const chatHistory = ref([]);
        const savingEdit = ref(null);
        const failedEdits = reactive(new WeakSet());
        const CHAT_RENDER_INITIAL_LIMIT = 20;
        const CHAT_RENDER_BATCH_SIZE = 10;
        const chatRenderLimit = ref(CHAT_RENDER_INITIAL_LIMIT);
        let isLoadingEarlierChatMessages = false;
        let isChatTopUnlockArmed = true;
        const lastActiveCharacterId = ref(null); // For persistence
        function hasActiveToolContinuationWork() {
            return !!(activeToolContinuationPending.value || (
                activeToolContinuationMessageId.value
                && isGenerating.value
            ));
        }

        const hasActiveToolInlineWork = computed(() => {
            if (activeToolHandoffPending.value || hasActiveToolContinuationWork() || activeToolQueueRunning.value) return true;
            if (!isGenerating.value) return false;
            return chatHistory.value.some(msg => (
                msg?.role === 'assistant'
                && Array.isArray(msg.toolCalls)
                && msg.toolCalls.some(toolCall => ['receiving', 'queued', 'running'].includes(toolCall?.status))
            ));
        });
        const proactiveBusy = ref(false);
        const isConversationBusy = computed(() => proactiveBusy.value || isGenerating.value || hasActiveToolInlineWork.value);

        const presets = ref([]);
        // 抗截断只临时停用 COT，不改写用户保存的开关状态。
        const isPresetEnabled = preset => preset.enabled !== false
            && (preset.name !== 'COT' || !isTruncationEnabled.value);
        const isStoryPanelsEnabled = computed(() => presets.value.some(preset => preset.name === BUILTIN_PRESETS.storyPanels.name
            && preset.enabled !== false && String(preset.content || '').trim()));
        const normalizePresetRole = (role) => (
            ['system', 'user', 'assistant'].includes(role) ? role : 'system'
        );
        const normalizePreset = (preset = {}) => ({
            ...preset,
            name: preset.name || 'New Preset',
            content: String(preset.content || ''),
            enabled: preset.enabled !== false,
            role: normalizePresetRole(preset.role || preset.presetRole || preset.type)
        });
        const syncBuiltinPreset = ({
            name,
            content,
            aliases = [],
            role,
            enabled = true,
            syncEnabled = false,
            before,
            after,
            move = false
        }) => {
            const names = new Set([name, ...aliases]);
            let index = presets.value.findIndex(preset => names.has(preset?.name));
            const preset = index === -1 ? { name, content, enabled } : presets.value[index];

            preset.name = name;
            preset.content = content;
            if (role) preset.role = role;
            if (syncEnabled) preset.enabled = enabled;

            if (index === -1 || move) {
                if (index !== -1) presets.value.splice(index, 1);
                const beforeIndex = before ? presets.value.findIndex(item => item?.name === before) : -1;
                const afterIndex = after ? presets.value.findIndex(item => item?.name === after) : -1;
                index = beforeIndex !== -1
                    ? beforeIndex
                    : afterIndex !== -1 ? afterIndex + 1 : presets.value.length;
                presets.value.splice(index, 0, normalizePreset(preset));
            }
            return preset;
        };
        const getPresetRoleLabel = (preset) => {
            const role = normalizePresetRole(preset?.role);
            return presetRoleOptions.find(option => option.value === role)?.label || '系统提示词';
        };
        const getPresetRoleDisplayLabel = (preset) => {
            const role = normalizePresetRole(preset?.role);
            return presetRoleDisplayLabels[role] || '系统';
        };
        const getPresetRoleBadgeClass = (preset) => {
            return `meta-badge--${normalizePresetRole(preset?.role)}`;
        };
        const blockedStyleSentencePattern = /[^。！？!?\n]*(?:不容置疑|(?:不易|难以)(?:察觉|觉察)|(?:微|几)不可察|一抹|弧度|生理性|微微泛|因为用力|像在|风箱|手术刀|上扬|带着一种|语气很平|声音很平|(?:指尖|指节|指关节)[^。！？!?\n]*(?:发白|泛白)|像(?:是)?[^。！？!?\n]*?[，,]\s*又像(?:是)?|不是[^。！？!?\n]*?(?:而是|就是|[，,]\s*(?:是|(?:更|倒|反倒)?像是)))[^。！？!?\n]*(?:[。！？!?]+[”’」』】）)]*(?:\*\*|__)?)?/g;
        const standaloneWordCountSentencePattern = /(^|[。！？!?\n]+[”’」』】）)]*)[ \t]*(?:\*\*|__)?(?:\d+|[零〇一二两三四五六七八九十百千万]+)个字[^。！？!?\n]*(?:[。！？!?]+[”’」』】）)]*(?:\*\*|__)?)?/gm;
        const paleFingerClausePattern = /(?:^|[，,；;])[^，,。！？!?；;\n]*(?:指尖|指节|指关节)[^，,。！？!?；;\n]*(?:发白|泛白)[^，,。！？!?；;\n]*(?=$|[，,。！？!?；;\n])/gm;
        const blockedStyleClausePattern = /(?:^|[，,；;])[^，,。！？!?；;\n*_]*(?:微微泛|因为用力|像在|风箱|手术刀|上扬|带着一种)[^，,。！？!?；;\n*_]*(?=(?:\*\*|__)?[ \t]*(?:$|[，,。！？!?；;\n]))/gm;
        const blockedStyleWordPattern = /极其/g;
        const quotedDialoguePattern = /(“[\s\S]*?”|『[\s\S]*?』|"[\s\S]*?")/g;
        const standaloneRenderedContentPattern = /^(?:```|<!doctype\b|<\?xml\b|<html\b|<(?:head|body|style|script|template|svg|canvas|iframe|div|section|article|aside|header|footer|main|nav|form|table|ul|ol|pre|p|img)\b)/i;
        const isStandaloneRenderedContent = (text) => {
            let content = String(text || '').trimStart();
            // Skip each leading comment once; repeated regex matches can backtrack exponentially.
            while (content.startsWith('<!--')) {
                const end = content.indexOf('-->', 4);
                if (end < 0) return false;
                content = content.slice(end + 3).trimStart();
            }
            return standaloneRenderedContentPattern.test(content);
        };
        const loggedBlockedStyleFragments = new Set();
        const openStyleFilterMessageKey = ref('');
        const getStyleFilterMessageKey = (message, index) => String(message?.id || `message-${index}`);
        const isStyleFilterDetailsOpen = (message, index) => (
            openStyleFilterMessageKey.value === getStyleFilterMessageKey(message, index)
        );
        const toggleStyleFilterDetails = (message, index) => {
            const key = getStyleFilterMessageKey(message, index);
            openStyleFilterMessageKey.value = openStyleFilterMessageKey.value === key ? '' : key;
        };
        const normalizeStyleFilterHit = fragment => String(fragment || '')
            .trim()
            .replace(/^[，,；;]\s*/, '')
            .replace(/^(?:\*\*|__)/, '')
            .replace(/(?:\*\*|__)$/, '')
            .trim();
        const styleFilterHighlightPattern = /(?:不容置疑|(?:不易|难以)(?:察觉|觉察)|(?:微|几)不可察|一抹|弧度|生理性|微微泛|因为用力|像在|风箱|手术刀|上扬|带着一种|语气很平|声音很平|(?:\d+|[零〇一二两三四五六七八九十百千万]+)个字|指尖|指节|指关节|发白|泛白|不是|而是|就是|又像(?:是)?|(?:更|倒|反倒)?像是|极其)/g;
        const getStyleFilterHitSegments = fragment => {
            const text = String(fragment || '');
            const segments = [];
            let lastIndex = 0;
            for (const match of text.matchAll(styleFilterHighlightPattern)) {
                if (match.index > lastIndex) segments.push({ text: text.slice(lastIndex, match.index), matched: false });
                segments.push({ text: match[0], matched: true });
                lastIndex = match.index + match[0].length;
            }
            if (lastIndex < text.length) segments.push({ text: text.slice(lastIndex), matched: false });
            return segments.length ? segments : [{ text, matched: false }];
        };
        const filterBlockedStyleText = (text, { log = false, collect = null } = {}) => {
            const source = String(text || '');
            if (!settings.styleFilterEnabled) return source;
            if (isStandaloneRenderedContent(source)) return source;
            const removedFragments = [];
            const updateBlock = findUiTemplateUpdateBlock(source);
            const filterEnd = updateBlock?.index ?? source.length;
            const filtered = cardUtils.transformUnprotectedText(source.slice(0, filterEnd), part => part
                .split(quotedDialoguePattern)
                .map((fragment, index) => index % 2 ? fragment : fragment
                    .replace(standaloneWordCountSentencePattern, (match, prefix = '') => {
                        removedFragments.push(match.slice(prefix.length).trim());
                        return prefix;
                    })
                    .replace(blockedStyleSentencePattern, match => { removedFragments.push(match.trim()); return ''; })
                    .replace(paleFingerClausePattern, match => { removedFragments.push(match.trim()); return ''; })
                    .replace(blockedStyleClausePattern, match => { removedFragments.push(match.trim()); return ''; })
                    .replace(blockedStyleWordPattern, match => { removedFragments.push(match); return ''; })
                    .replace(/^[ \t]*[，,；;]+/gm, '')
                    .replace(/[，,；;]{2,}/g, marks => marks.at(-1))
                    .replace(/[，,；;]+([。！？!?])/g, '$1')
                    .replace(/[ \t]+\n/g, '\n')
                    .replace(/\n{3,}/g, '\n\n'))
                .join(''));
            if (Array.isArray(collect)) {
                collect.push(...removedFragments.map(normalizeStyleFilterHit).filter(Boolean));
            }
            if (log) {
                const newFragments = removedFragments.filter(fragment => fragment && !loggedBlockedStyleFragments.has(fragment));
                newFragments.forEach(fragment => loggedBlockedStyleFragments.add(fragment));
                if (newFragments.length) console.info(`[文风过滤] 已过滤 ${newFragments.length} 处`, newFragments);
            }
            return filtered + source.slice(filterEnd);
        };
        // 历史回复的文风过滤结果按原文缓存，长对话每次组装上下文不必全部重跑；开关变化时清空。
        const styleFilteredContentCache = new Map();
        watch(() => settings.styleFilterEnabled, () => styleFilteredContentCache.clear());
        const getStyleFilteredContent = (content) => {
            if (styleFilteredContentCache.has(content)) return styleFilteredContentCache.get(content);
            const filtered = filterBlockedStyleText(content);
            styleFilteredContentCache.set(content, filtered);
            if (styleFilteredContentCache.size > 2000) styleFilteredContentCache.delete(styleFilteredContentCache.keys().next().value);
            return filtered;
        };
        const getPostprocessedChatMessages = (messages = chatHistory.value, options = {}) => (
            postprocessChatHistory(messages, options).map(message => message.role === 'assistant'
                ? { ...message, content: getStyleFilteredContent(message.content) }
                : message)
        );
        const buildConversationTurnSnapshot = (messages = chatHistory.value, options = {}) => (
            createConversationTurnSnapshot(messages, options)
        );

        const getConversationTurnAtIndex = (index) => {
            return getConversationTurnAtIndexFromSnapshot(buildConversationTurnSnapshot(), index);
        };

        const getLatestCompleteConversationTurn = () => {
            const snapshot = buildConversationTurnSnapshot();
            return snapshot.turns[snapshot.turns.length - 1] || null;
        };

        const latestDeletableMessageIndexes = computed(() => {
            let latestUserIndex = -1;
            for (let index = chatHistory.value.length - 1; index >= 0; index--) {
                if (chatHistory.value[index]?.role === 'user') {
                    latestUserIndex = index;
                    break;
                }
            }
            if (latestUserIndex < 0) return new Set();
            const indexes = new Set([latestUserIndex]);
            for (let index = latestUserIndex + 1; index < chatHistory.value.length; index++) {
                if (['assistant', 'system'].includes(chatHistory.value[index]?.role)) indexes.add(index);
            }
            return indexes;
        });
        const canDeleteMessage = (index) => latestDeletableMessageIndexes.value.has(index);

        const regexScripts = ref([]);
        const globalRegexScripts = ref([]);
        const LEGACY_USER_REGEX_NAME = 'Auto Replace {{user}}';
        const isLegacyUserRegex = (script) => (script?.name || script?.scriptName) === LEGACY_USER_REGEX_NAME;
        const removeLegacyUserRegex = () => {
            regexScripts.value = regexScripts.value.filter(script => !isLegacyUserRegex(script));
            globalRegexScripts.value = globalRegexScripts.value.filter(script => !isLegacyUserRegex(script));
            characters.value.forEach(character => {
                if (Array.isArray(character.regexScripts)) {
                    character.regexScripts = character.regexScripts.filter(script => !isLegacyUserRegex(script));
                }
            });
        };
        const globalWorldInfo = ref([]);
        const worldInfo = ref([]);
        const importingBook=ref(false),bookPage=ref(1),bookSize=48;
        const bookPages=computed(()=>Math.max(1,Math.ceil(worldInfo.value.length/bookSize)));
        watch(bookPages,n=>{bookPage.value=Math.min(n,bookPage.value)});
        const bookStart=computed(()=>(bookPage.value-1)*bookSize);
        const bookRows=computed(()=>worldInfo.value.slice(bookStart.value,bookStart.value+bookSize));
        function showBookPage(page){
            bookPage.value=page;
            nextTick(()=>document.querySelector('#worldinfo-list')?.scrollIntoView({block:'start'}));
        }
        let installingBook=false,bookRevision=0;
        const globalUiTemplates = ref([]);
        const recentGenerationTimes = ref([]);
        const currentWaitTime = ref('0.0');
        let waitTimer = null;
        // --- Memory System State ---
        const SUMMARY_EMBEDDING_BATCH_SIZE = 16;
        const SUMMARY_RECALL_LIMIT = 10;
        const SUMMARY_RECALL_MIN_SIMILARITY = 0.48;
        const CLASSIC_MEMORY_MIN_CONCURRENCY = 1;
        const CLASSIC_MEMORY_MAX_CONCURRENCY = 10;
        const CLASSIC_MEMORY_DEFAULT_CONCURRENCY = 5;
        const CLASSIC_SECONDARY_KEEP_TURNS = 25;
        const CLASSIC_SECONDARY_GROUP_SIZE = 5;
        const MEMORY_MODE_ENHANCED = 'enhanced';
        const MEMORY_MODE_CLASSIC = 'classic';
        const SUMMARY_KEEP_FLOORS_MIN = 10;
        // 50 楼约等于 25 轮，正好接上二次压缩的起点（25 轮以前）；再高会让被切开的合并总结与保留的原文重复。
        const SUMMARY_KEEP_FLOORS_MAX = 50;
        const SUMMARY_KEEP_FLOORS_DEFAULT = 20;
        const LIST_PAGE_SIZE = 10;
        const classicMemories = ref([]);
        const classicMemoryPage = ref(1);
        const memorySettings = reactive({
            enabled: false,
            worldRecall: false,
            mode: MEMORY_MODE_CLASSIC,
            embeddingModel: '',
            classicModel: '',
            summaryKeepFloors: SUMMARY_KEEP_FLOORS_DEFAULT,
            classicConcurrency: CLASSIC_MEMORY_DEFAULT_CONCURRENCY
        });
        const isClassicBatchExtracting = ref(false);
        const memoryBackfillProgress = ref({ status: 'idle', message: '', phase: '', stages: [] });
        const retryingClassicMemoryId = ref('');
        let _isApplyingCharacterScopedData = false;
        let _classicMemoriesLoaded = false;
        let _characterSwitchEpoch = 0;
        let _characterSwitchSavePromise = Promise.resolve();
        let _initComplete = false; // 守卫标志：防止 onMounted 初始化阶段写入默认值覆盖服务端数据

        // --- Active Tool System State ---
        const normalizeActiveToolAggressiveness = (value) => (
            ACTIVE_TOOL_AGGRESSIVENESS_OPTIONS.some(option => option.value === value)
                ? value
                : ACTIVE_TOOL_AGGRESSIVENESS_ADAPTIVE
        );
        const getActiveToolAggressiveness = () => {
            const normalized = normalizeActiveToolAggressiveness(settings.activeToolAggressiveness);
            if (settings.activeToolAggressiveness !== normalized) {
                settings.activeToolAggressiveness = normalized;
            }
            return normalized;
        };
        const getActiveToolAggressivenessLabel = () => (
            ACTIVE_TOOL_AGGRESSIVENESS_OPTIONS.find(option => option.value === getActiveToolAggressiveness())?.label || '自适应'
        );
        const getActiveToolLatestUserReminder = () => ACTIVE_TOOL_REMINDERS[getActiveToolAggressiveness()];
        const normalizeActiveToolAggressivenessSettings = () => {
            settings.activeToolAggressiveness = normalizeActiveToolAggressiveness(settings.activeToolAggressiveness);
            delete settings.activeToolAggressivenessVersion;
        };
        const activeTools = ref(getDefaultActiveToolDefinitions());

        const normalizeKeepFloors = (value, min, max, fallback) => {
            const floors = Number(value);
            if (!Number.isFinite(floors)) return fallback;
            return Math.max(min, Math.min(max, Math.round(floors / 2) * 2));
        };

        const normalizeClassicMemoryConcurrency = (value) => {
            const concurrency = Number(value);
            if (!Number.isFinite(concurrency)) return CLASSIC_MEMORY_DEFAULT_CONCURRENCY;
            return Math.max(CLASSIC_MEMORY_MIN_CONCURRENCY, Math.min(CLASSIC_MEMORY_MAX_CONCURRENCY, Math.round(concurrency)));
        };

        const normalizeMemorySettings = () => {
            if (!memorySettings.classicModel && memorySettings.model) {
                memorySettings.classicModel = String(memorySettings.model).trim();
            }
            const fields = new Set(['enabled', 'worldRecall', 'mode', 'embeddingModel', 'classicModel', 'summaryKeepFloors', 'classicConcurrency']);
            Object.keys(memorySettings).forEach(key => {
                if (!fields.has(key)) delete memorySettings[key];
            });
            memorySettings.worldRecall = memorySettings.worldRecall === true;
            // 只迁移旧模式选择，不读取旧分片。
            memorySettings.mode = [MEMORY_MODE_ENHANCED, 'vector'].includes(memorySettings.mode)
                ? MEMORY_MODE_ENHANCED : MEMORY_MODE_CLASSIC;
            memorySettings.classicModel = String(memorySettings.classicModel || '').trim();
            memorySettings.embeddingModel = String(memorySettings.embeddingModel || '').trim();
            memorySettings.summaryKeepFloors = normalizeKeepFloors(
                memorySettings.summaryKeepFloors,
                SUMMARY_KEEP_FLOORS_MIN,
                SUMMARY_KEEP_FLOORS_MAX,
                SUMMARY_KEEP_FLOORS_DEFAULT
            );
            memorySettings.classicConcurrency = normalizeClassicMemoryConcurrency(memorySettings.classicConcurrency);
        };

        const normalizeActiveToolCallName = (value) => {
            const raw = String(value || '').trim();
            const matched = raw.match(/^<\s*([^:\s>]+)\s*:/);
            const source = matched ? matched[1] : raw;
            return source
                .replace(/[<>：:]/g, '')
                .replace(/\s+/g, '_')
                .trim() || 'tool_grep';
        };

        const normalizeActiveToolBaseCallName = (value) => normalizeActiveToolCallName(value)
            .replace(/_(?:add|cover)$/i, '');

        const getActiveToolResultCountMin = () => ACTIVE_TOOL_MIN_RESULT_COUNT;

        const getActiveToolResultCountMax = () => ACTIVE_TOOL_MAX_RESULT_COUNT;

        const normalizeActiveTool = (tool = {}) => {
            const resultCount = Number(tool.resultCount);
            const rawCallName = normalizeActiveToolBaseCallName(tool.callName || tool.callPattern || 'tool_grep');
            const isLegacyWebTool = rawCallName === 'tool_web'
                || ['web_search', 'tavily', 'tavily_search'].includes(tool.type)
                || ['tool_web', 'tool_web_add', 'tool_web_cover'].includes(tool.id)
                || /tavily|联网搜索/i.test(String(tool.name || ''));
            const callName = isLegacyWebTool ? 'tool_web' : rawCallName;
            const defaultTool = getDefaultActiveToolDefinitions()
                .find(item => item.id === (isLegacyWebTool ? 'tool_web' : tool.id) || item.callName === callName);
            if (!defaultTool) return null;
            const fallback = defaultTool;
            if (fallback.type === ACTIVE_TOOL_RANDOM_TYPE) return { ...fallback, enabled: tool.enabled !== false };
            const normalizedCallName = fallback.callName;
            const resultCountVersion = Number(tool.resultCountVersion) || 1;
            const normalizedType = fallback.type;
            const countMin = getActiveToolResultCountMin();
            const countMax = getActiveToolResultCountMax();
            let normalizedResultCount = Number.isFinite(resultCount)
                ? Math.max(countMin, Math.min(countMax, Math.round(resultCount)))
                : (fallback.resultCount || ACTIVE_TOOL_DEFAULT_RESULT_COUNT);
            if (resultCountVersion < ACTIVE_TOOL_RESULT_COUNT_VERSION
                && normalizedType !== ACTIVE_TOOL_WEB_TYPE
                && (!Number.isFinite(resultCount) || Math.round(resultCount) <= ACTIVE_TOOL_MIN_RESULT_COUNT || Math.round(resultCount) === 10)) {
                normalizedResultCount = ACTIVE_TOOL_DEFAULT_RESULT_COUNT;
            }
            const normalized = {
                id: fallback.id,
                name: fallback.name,
                enabled: tool.enabled !== false,
                type: normalizedType,
                callName: normalizedCallName,
                resultCount: normalizedResultCount,
                resultCountVersion: ACTIVE_TOOL_RESULT_COUNT_VERSION,
                description: fallback.description,
                displayDescription: fallback.displayDescription
            };
            if (normalizedType === ACTIVE_TOOL_WEB_TYPE) {
                normalized.tavilyApiKey = String(tool.tavilyApiKey || tool.apiKey || fallback.tavilyApiKey || '').trim();
            }
            return normalized;
        };

        const normalizeActiveTools = (items = activeTools.value) => {
            const normalized = [];
            (Array.isArray(items) ? items : [])
                .map(normalizeActiveTool)
                .filter(tool => tool)
                .forEach(tool => {
                    const duplicateIndex = normalized.findIndex(item => item.id === tool.id || item.callName === tool.callName);
                    if (duplicateIndex >= 0) {
                        normalized[duplicateIndex] = {
                            ...normalized[duplicateIndex],
                            enabled: normalized[duplicateIndex].enabled || tool.enabled
                        };
                        return;
                    }
                    normalized.push(tool);
                });
            getDefaultActiveToolDefinitions().forEach(defaultTool => {
                const hasDefaultTool = normalized.some(tool => tool.id === defaultTool.id || tool.callName === defaultTool.callName);
                if (!hasDefaultTool) normalized.push(defaultTool);
            });
            if (JSON.stringify(activeTools.value) !== JSON.stringify(normalized)) {
                activeTools.value = normalized;
            }
            return normalized;
        };

        const estimatedGenerationTime = computed(() => {
            if (recentGenerationTimes.value.length === 0) return null;
            const total = recentGenerationTimes.value.reduce((sum, item) => {
                // Compatibility: handle both number and object
                const duration = typeof item === 'number' ? item : item.duration;
                return sum + duration;
            }, 0);
            return (total / recentGenerationTimes.value.length / 1000).toFixed(1);
        });

        const showWorldInfoSettings = ref(false);
        const showMemorySettings = ref(false);
        const settingsHelpTopic = ref('');
        const showActiveToolSettings = ref(false);
        const showUiTemplateSettings = ref(false);
        const worldInfoSettings = reactive({
            scanDepth: 2,
            maxDepth: 0,
        });

        // Editing States
        const editingCharacter = reactive({ id: undefined, data: {} });
        const editorTab = ref('basic'); // 'basic', 'description', 'personality', 'first_mes'
        const isBatchDeleteMode = ref(false);
        const characterGridView = ref(false);
        const characterDeck = ref(null);
        const useCharacterDeck = computed(() => !isBatchDeleteMode.value && !characterGridView.value);
        const selectedCharacterIndices = ref(new Set());
        const editingPreset = reactive({ id: undefined, data: {} });
        const editingUiTemplate = reactive({ id: undefined, data: {}, tab: 'history' });
        const editingRegex = reactive({ id: undefined, data: {} });
        const editingWorldInfo = reactive({ id: undefined, data: {} });
        const worldInfoKeysText = ref('');
        const editingActiveTool = reactive({ id: undefined, data: {} });

        const showContextViewerModal = ref(false);
        const showStoryBranchModal = ref(false);
        const showStoryBranchNameEditor = ref(false);
        const storyBranchNameDraft = ref('');
        const storyBranches = ref([]);
        const activeStoryBranchId = ref('main');
        const storyBranchSwitching = ref(false);
        const selectedStoryBranchId = ref('main');
        const storyRouteMapDragging = ref(false);
        let storyRouteDragState = null;
        let suppressStoryRouteNodeClick = false;
        const lastContextMessages = ref([]);
        const lastTriggeredWorldInfos = ref([]);
        const lastContextTotalLength = computed(() => lastContextMessages.value.reduce(
            (total, message) => total + String(message?.content || '').length,
            0
        ));
        const CHARACTER_SCOPED_STORAGE_NAMES = ['chat', 'classic_memories', 'branches'];
        const {
            clearTokenUsageHistory,
            displayedTokenUsageHistory,
            filteredTokenUsageHistory,
            formatTokenAggregate,
            formatLatestTokenCount,
            formatTokenCount,
            formatTokenUsageTime,
            getTokenUsageCategory,
            getUncachedInputTokens,
            recordApiUsage,
            showTokenUsageTimeFilter,
            tokenUsageFilter,
            tokenUsageHistory,
            tokenUsagePage,
            tokenUsagePageCount,
            tokenUsageStats,
            tokenUsageTimeFilter,
            tokenUsageTimeFilterLabel,
            tokenUsageTimeFilterOptions,
            latestMainTokenUsage
        } = useTokenUsage({
            pageSize: LIST_PAGE_SIZE,
            cloneForStorage,
            confirm: (...args) => confirmAction(...args),
            ensureStorage: async () => {
                if (!getMainDb()) await initDB();
            },
            generateUUID,
            getApiKey: () => settings.apiKey,
            getApiUrl: () => settings.apiUrl,
            normalizeApiUsage,
            saveStoredValue: setStoredValue,
            toast: (...args) => showToast(...args)
        });
        const requestTrackedChatCompletion = (options, type) => {
            const apiUrl = settings.apiUrl;
            const request = { url: buildApiEndpoint(apiUrl, 'chat/completions'), apiKey: settings.apiKey, ...options };
            return requestChatCompletion({ ...request, onUsage: (usage, metrics) => recordApiUsage(usage, {
                type, model: request.model, apiUrl, apiKey: request.apiKey, ...metrics
            }) });
        };
        const {
            cloudBackup,
            closeCloudBackup,
            copyCloudBackupKey,
            formatCloudBackupTime,
            openCloudBackup,
            startCloudBackup,
            startCloudRestore
        } = window.RPHubCloudBackup.useCloudBackup({
            saveAll: () => saveData(),
            toast: (...args) => showToast(...args)
        });
        const openFullLocalBackup = async (residenceReturnToken = null, prepared = false) => {
            if (!startupChatReady.value || isConversationBusy.value || isClassicBatchExtracting.value || _classicSummaryInFlightKeys.size || storyBranchSwitching.value) {
                showToast('请先结束聊天生成与记忆任务，再进入完整备份', 'warning');
                return false;
            }
            try {
                // The embedded caller has already flushed its own conversation. Do not
                // re-save unrelated mainline history merely to switch documents.
                if (!prepared && !await saveData()) { showToast('当前资料未能保存，已取消进入完整备份', 'error'); return false; }
                if(await flushPendingChatHistorySave()===false)throw Error('聊天保存未完成');
                // A readonly transaction waits for earlier store writes to finish before leaving this page.
                await new Promise((resolve, reject) => {
                    const tx = getMainDb().transaction('store', 'readonly');
                    tx.oncomplete = resolve;
                    tx.onerror = tx.onabort = () => reject(new Error('备份前保存核对失败'));
                });
            } catch (_) {
                showToast('保存核对失败，已取消进入完整备份，请保留当前页面并重试', 'error');
                return false;
            }
            const destination=new URL('full-backup.html',window.location.href);
            if(openHomeTool('backup'))return true;
            const token=residenceReturnToken===true?residenceNavigation.prepareReturn():residenceReturnToken;
            if(typeof token==='string')destination.searchParams.set('an-return',token);
            window.location.assign(destination.href);return true;
        };
        // Export Modal State
        const showExportModal = ref(false);
        const exportType = ref(null); // 'presets', 'regex', 'worldinfo', 'uitemplates'
        const exportItems = ref([]);
        const selectedExportIndices = ref(new Set());

        // Character Export Modal State
        const showCharacterExportModal = ref(false);
        const characterToExportIndex = ref(null);

        const openCharacterExportModal = (index) => {
            characterToExportIndex.value = index;
            showCharacterExportModal.value = true;
        };

        const confirmCharacterExport = (type) => {
            showCharacterExportModal.value = false;
            if (characterToExportIndex.value !== null) {
                if (type === 'json') {
                    exportCharacterJson(characterToExportIndex.value);
                } else if (type === 'chat') {
                    exportCharacterChat(characterToExportIndex.value);
                } else {
                    exportCharacterPng(characterToExportIndex.value);
                }
                characterToExportIndex.value = null;
            }
        };

        // Generator State
        const isGeneratorLoading = ref(true);
        const generatorUrl = ref('./character/index.html');

        const onGeneratorLoad = () => {
            isGeneratorLoading.value = false;
            syncSettingsToGenerator();
        };

        // Square State
        const isSquareLoading = ref(true);
        const squareUrl = ref('https://rphforum.zeabur.app/');

        const onSquareLoad = () => {
            isSquareLoading.value = false;
            getSquareFrame()?.contentWindow.postMessage({ type: 'RPHUB_IMPORT_READY' }, new URL(squareUrl.value).origin);
        };

        // Novel State
        const isNovelLoading = ref(true);
        const novelUrl = ref('./novel/index.html');

        const onNovelLoad = () => {
            isNovelLoading.value = false;
        };

        // 排序只改变位置，不改变条目的渲染身份，也不向导出数据添加内部字段。
        const sortableItemKeys = new WeakMap();
        let sortableItemSequence = 0;
        const getSortableItemKey = (item) => {
            if (!sortableItemKeys.has(item)) sortableItemKeys.set(item, ++sortableItemSequence);
            return sortableItemKeys.get(item);
        };
        let activeSortable = null;
        const initializeSortableList = (elementId, items) => {
            nextTick(() => {
                const element = document.getElementById(elementId);
                if (!element || typeof Sortable === 'undefined') return;
                activeSortable?.destroy();
                activeSortable = new Sortable(element, {
                    handle: '.sortable-list-handle',
                    draggable: '.sortable-list-item',
                    direction: 'vertical',
                    animation: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 260,
                    easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
                    forceFallback: true,
                    fallbackOnBody: true,
                    fallbackTolerance: 4,
                    ghostClass: 'sortable-list-placeholder',
                    chosenClass: 'sortable-list-chosen',
                    fallbackClass: 'sortable-list-preview',
                    onEnd: ({ item: movedElement, oldIndex, newIndex }) => {
                        if (!Number.isInteger(oldIndex) || !Number.isInteger(newIndex) || oldIndex === newIndex) return;
                        // 先还原 Sortable 移动过的 DOM，再让 Vue 按稳定 key 更新顺序。
                        element.insertBefore(
                            movedElement,
                            element.children[oldIndex < newIndex ? oldIndex : oldIndex + 1]
                        );
                        if(elementId==='worldinfo-list'){oldIndex+=bookStart.value;newIndex+=bookStart.value}
                        const item = items.value.splice(oldIndex, 1)[0];
                        items.value.splice(newIndex, 0, item);
                        saveData();
                    }
                });
            });
        };

        // Watch view change to refresh embedded pages and sortable lists
        watch(currentView, (newView) => {
            activeSortable?.destroy();
            activeSortable = null;
            settingsHelpTopic.value = '';
            if (newView === 'characters') {
                characterGridView.value = false;
                isBatchDeleteMode.value = false;
                selectedCharacterIndices.value.clear();
                hasOpenedCharacterManager.value = true;
            } else if (newView === 'generator') {
                isGeneratorLoading.value = true;
                generatorUrl.value = `./character/index.html?t=${Date.now()}`;
            } else if (newView === 'square') {
                isSquareLoading.value = true;
                squareUrl.value = `https://rphforum.zeabur.app/?t=${Date.now()}`;
            } else if (newView === 'novel') {
                isNovelLoading.value = true;
                novelUrl.value = `./novel/index.html?t=${Date.now()}`;
            } else {
                const sortable = {
                    presets: ['presets-list', presets],
                    regex: ['regex-list', regexScripts],
                    worldinfo: ['worldinfo-list', worldInfo]
                }[newView];
                if (sortable) initializeSortableList(...sortable);
            }
        });


        // --- Character-scoped persistence ---
        const getStoryBranchScopeId = (characterId, branchId = activeStoryBranchId.value) => (
            buildStoryBranchScopeId(characterId, branchId)
        );
        const getCurrentStoryBranchScopeId = () => getStoryBranchScopeId(currentCharacter.value?.uuid);

        let boundChat = null;
        const bindLoadedChat = (removed = false) => {
            if (chatHistorySaveTimer) clearTimeout(chatHistorySaveTimer);
            chatHistorySaveTimer = null;
            boundChat = {
                scope: getCurrentStoryBranchScopeId(), history: chatHistory.value,
                emptyAllowed: chatHistory.value.length === 0, removed
            };
        };
        const ownsChat = (token, scope = getCurrentStoryBranchScopeId(), history = chatHistory.value) =>
            _initComplete && token && token === boundChat && token.scope === scope &&
            scope === getCurrentStoryBranchScopeId() && token.history === history && history === chatHistory.value &&
            (history.length > 0 || token.emptyAllowed);
        const afterChatCommit = async (scope, rows) => {
            if (globalThis.ChantLab?.enabled && scope === ChantLab.owner()) {
                try {
                    if (await ChantArchive.afterCommit(rows))
                        showToast('如果改了微信原话，请点消息下的对话图标核对补存。','info');
                } catch { showToast('主线已保存，微信档案更新未完成。请从原消息补存。','warning'); }
            }
            try { globalThis.ChantConnection?.afterSave?.(scope); } catch {}
        };

        let chatHistorySaveTimer = null;
        let chatHistorySaveQueue = Promise.resolve(true);
        let lastChatSaveErrorToastAt = 0;

        const isRetryableChatStorageError = (error) => {
            const name = String(error?.name || '');
            return isDatabaseClosingError(error)
                || ['AbortError', 'UnknownError', 'InvalidStateError', 'TransactionInactiveError'].includes(name);
        };

        const notifyChatSaveFailure = (error) => {
            console.error('Failed to save chat history after retries:', error);
            const now = Date.now();
            if (now - lastChatSaveErrorToastAt < 5000) return;
            lastChatSaveErrorToastAt = now;
            const message = error?.name === 'StaleRecord' ? error.message
                : error?.name === 'QuotaExceededError'
                ? '存储空间不足，聊天记录未能保存，请先释放浏览器存储空间'
                : '聊天记录保存失败，旧记录未被覆盖，请不要刷新并稍后重试';
            showToast(message, 'error', 5000);
        };

        const saveChatHistoryNow = (storyScopeId = getCurrentStoryBranchScopeId(), history = chatHistory.value, together = false, edit = null) => {
            const token = boundChat;
            const current = () => !clearingChat && ownsChat(token, storyScopeId, history) && (!edit || edit.current());
            // A concurrent save must take its snapshot *after* the staged edit settles.
            if (token?.editCommit) return token.editCommit.then(() =>
                current() && saveChatHistoryNow(storyScopeId, history, together, edit));
            if (!current() || (together && !_classicMemoriesLoaded)) return Promise.resolve(false);
            if (chatHistorySaveTimer) {
                clearTimeout(chatHistorySaveTimer);
                chatHistorySaveTimer = null;
            }
            if (!storyScopeId) return Promise.resolve(false);

            try {
                const historyToSave = cloneForStorage(history);
                // Editor controls and unsaved text belong only to the current page.
                for (const row of historyToSave) if (row?.isEditing_Message) clearMessageEditState(row);
                let memories = together ? cloneForStorage(globalThis.ChantConnection && globalThis.ChantHistory
                    ? ChantHistory.prune(classicMemories.value) : classicMemories.value) : null;
                const saveTask = async () => {
                    if (edit) {
                        if (!current()) return false;
                        try { memories = await edit.prepare(historyToSave, memories); }
                        catch (error) { notifyChatSaveFailure(error); return false; }
                    }
                    for (let attempt = 1; attempt <= 3; attempt++) {
                        try {
                            if (!getMainDb()) await initDB();
                            if (!current()) return false;
                            if (together) await RPHubStorage.commitConversation(storyScopeId, historyToSave, memories, current, false, token.removed);
                            else await setScopedStoredValue('chat', storyScopeId, historyToSave, { clone: false, current, reconcileLetters:token.removed });
                            break;
                        } catch (error) {
                            if (attempt === 3 || !isRetryableChatStorageError(error)) {
                                notifyChatSaveFailure(error);
                                return false;
                            }
                            await new Promise(resolve => setTimeout(resolve, attempt * 250));
                        }
                    }
                    // A post-commit update must never cause another database attempt.
                    if (current() && (historyToSave.length || token.removed)) {
                        if (edit) edit.publish(historyToSave, memories);
                        token.removed = false;
                        await afterChatCommit(storyScopeId, historyToSave);
                    }
                    return true;
                };

                chatHistorySaveQueue = chatHistorySaveQueue.then(saveTask, saveTask);
                if (edit) {
                    token.editCommit = chatHistorySaveQueue;
                    const release = () => { delete token.editCommit; };
                    token.editCommit.then(release, release);
                }
                return chatHistorySaveQueue;
            } catch (error) {
                notifyChatSaveFailure(error);
                return Promise.resolve(false);
            }
        };

        const scheduleChatHistorySave = () => {
            const token = boundChat;
            if (!ownsChat(token)) return;
            if (chatHistorySaveTimer) clearTimeout(chatHistorySaveTimer);
            const delay = isGenerating.value ? 1500 : 300;
            chatHistorySaveTimer = setTimeout(() => {
                chatHistorySaveTimer = null;
                if (ownsChat(token)) saveChatHistoryNow();
            }, delay);
        };

        const flushPendingChatHistorySave = async () => {
            if (chatHistorySaveTimer) {
                return saveChatHistoryNow();
            }
            return chatHistorySaveQueue;
        };

        const saveMemorySettingsNow = async () => {
            if (!_initComplete) return;
            if (!getMainDb()) await initDB();
            await setStoredValue('memory_settings', cloneForStorage(memorySettings), { clone: false });
        };

        const saveClassicMemoriesNow = async (
            storyScopeId = getCurrentStoryBranchScopeId(),
            memorySource = classicMemories.value
        ) => {
            const token = boundChat;
            const current = () => !clearingChat && ownsChat(token, storyScopeId) && _classicMemoriesLoaded && memorySource === classicMemories.value;
            if (token?.editCommit) await token.editCommit;
            if (!current()) return false;
            if (!getMainDb()) await initDB();
            const snapshot = globalThis.ChantConnection && globalThis.ChantHistory ? ChantHistory.prune(memorySource) : memorySource;
            return setScopedStoredValue('classic_memories', storyScopeId, cloneForStorage(snapshot), { clone: false, current });
        };

        const observedMemorySave = async (ticket,...args) => {
            try {
                const result=await saveClassicMemoriesNow(...args);
                ticket?.end(result===true ? true : null);
                return result;
            } catch(error) {ticket?.end(false);throw error}
        };

        const saveCharactersNow = async () => {
            if (!getMainDb()) await initDB();
            await setStoredValue('characters', unwrapForStorage(characters.value), { clone: false });
        };

        const outdoorState = reactive({city:ShoreOutdoorWeather.presets[0],reading:null,loading:false,failed:false});
        const outdoorService = ShoreOutdoorWeather.create(outdoorState, {
            getItem: key => localStorage.getItem(key), setItem: (key,value) => localStorage.setItem(key,value)
        });
        const weatherSaving = ref(false);
        async function chooseWeatherCity(city) {
            if (!_initComplete || weatherSaving.value) return;
            weatherSaving.value = true;
            const previous=settings.weatherCity;
            settings.weatherCity={name:city.name,lat:city.lat,lon:city.lon};
            try {
                if (!await saveGeneralSettingsNow()) throw Error('City preference not saved');
                outdoorService.select(settings.weatherCity);
                void outdoorService.refresh();
            } catch (_) {
                settings.weatherCity=previous;
                showToast('未能保存天气城市，请重试','warning');
            } finally {weatherSaving.value=false;}
        }
        const resumeWeather = () => {if (!document.hidden && _initComplete) void outdoorService.refresh();};
        const saveRealTimePreference = async () => {
            if (!_initComplete || realTimeSaving.value) return;
            const preference = realTimeClock.normalizePreference({ version: 1, ...realTimeDraft });
            if (preference.mode === 'manual' && !realTimeClock.isSupportedZone(preference.ianaZone)) {
                realTimeSettingsStatus.value = '请输入设备支持的 IANA 时区，例如 Africa/Cairo。原设置仍在使用。';
                return;
            }
            realTimeSaving.value = true;
            const previous = settings.realTimePreference;
            settings.realTimePreference = preference;
            try {
                await saveGeneralSettingsNow();
                realTimeSettingsStatus.value = '现实时间设置已保存。';
            } catch (_) {
                settings.realTimePreference = previous;
                realTimeSettingsStatus.value = '未能保存现实时间设置，已恢复原选择。';
            } finally { realTimeSaving.value = false; }
        };

        const saveData = async (options = {}) => {
            if (!_initComplete || RPHubStorage.writesArePaused()) return false;
            const { saveMemories = true, saveCharacters = true, saveChat = true } = options;
            const token = boundChat;
            if (saveChat && currentCharacterIndex.value >= 0 && !ownsChat(token)) return false;
            try {
                if (!getMainDb()) await initDB();
                settings.contextSize = MAX_CONTEXT_SIZE;
                normalizeActiveToolAggressivenessSettings();
                if (saveCharacters) await saveCharactersNow();
                if (!await saveGeneralSettingsNow()) return false;
                await setStoredValue('presets', presets.value);
                await setStoredValue('regex', regexScripts.value);
                await setStoredValue('global_regex', globalRegexScripts.value);
                await setStoredValue('worldinfo', worldInfo.value);
                await setStoredValue('global_worldinfo', globalWorldInfo.value);
                await setStoredValue('worldinfo_settings', worldInfoSettings);
                await setStoredValue('global_ui_templates', globalUiTemplates.value);
                await setStoredValue('active_tools', normalizeActiveTools(), { clone: false });
                await setStoredValue('user', user);
                await setStoredValue('user_profiles', JSON.parse(JSON.stringify(userProfiles.value)));
                if (activeProfileId.value) await setStoredValue('active_profile_id', activeProfileId.value);

                if (saveChat && currentCharacterIndex.value >= 0) {
                    if (!ownsChat(token)) return false;
                    await setStoredValue('last_active_char', currentCharacterIndex.value);
                    if (!ownsChat(token) || !await saveChatHistoryNow(token.scope, token.history, saveMemories)) return false;
                }
                await saveMemorySettingsNow();
                return true;
            } catch (e) {
                console.error('Save failed:', e);
                if (e.name === 'QuotaExceededError') {
                    showToast('存储空间不足，无法保存', 'error');
                }
                return false;
            }
        };

        const saveConversationMutationNow = async ({ saveTemplateRuntime = false } = {}) => {
            try {
                const storyScopeId = getCurrentStoryBranchScopeId();
                const historySource = chatHistory.value;
                if (saveTemplateRuntime) {
                    saveGlobalUiTemplateRuntimeForCharacter(currentCharacter.value, activeStoryBranchId.value);
                }
                if (!getMainDb()) await initDB();
                if (!await saveChatHistoryNow(storyScopeId, historySource, true)) return false;
                if (saveTemplateRuntime) {
                    await saveCharactersNow();
                    await setStoredValue('global_ui_templates', globalUiTemplates.value);
                }
                return true;
            } catch (e) {
                notifyChatSaveFailure(e);
                return false;
            }
        };

        // Auto-save memory settings when changed (debounced to avoid lag on slider drag)
        let _memorySettingsSaveTimer = null;
        let lastWorldRecall = memorySettings.worldRecall;
        watch(memorySettings, () => {
            clearTimeout(_memorySettingsSaveTimer);
            const consentChanged = lastWorldRecall !== memorySettings.worldRecall;
            lastWorldRecall = memorySettings.worldRecall;
            if (!_initComplete) return;
            if (consentChanged) {
                saveMemorySettingsNow().catch(() => {
                    if (lastWorldRecall) memorySettings.worldRecall = false;
                    showToast('跨世界记忆偏好保存失败，请确认本机存储可用后重试。','error');
                });
                return;
            }
            _memorySettingsSaveTimer = setTimeout(() => {
                saveMemorySettingsNow().catch(e => console.error('Save memory settings failed:', e));
            }, 500);
        }, { deep: true });

        const migration = { original: null, owners: [] };
        const readStartupValue = async (name, array = false) => {
            const value = await getStoredValue(name);
            if (value !== undefined && (array ? !Array.isArray(value)
                : !value || typeof value !== 'object' || Array.isArray(value))) {
                throw Error('本机资料格式无法核对');
            }
            return value;
        };
        const loadData = async () => {
            try {
                await initDB();

                // Load from DB
                const savedChars = await getStoredValue('characters');
                if (savedChars !== undefined) {
                    if (!Array.isArray(savedChars)) throw Error('角色列表无法读取');
                    const ids = new Set();
                    characters.value = savedChars.map((card, index) => {
                        if (!card || typeof card !== 'object' || Array.isArray(card)) throw Error('角色归属不明');
                        const char = { ...card };
                        if (char.uuid == null || char.uuid === '') {
                            char.uuid = generateUUID();
                            migration.owners.push({ index, uuid:char.uuid });
                        }
                        if (typeof char.uuid !== 'string' || !char.uuid.trim() || char.uuid !== char.uuid.trim() ||
                            char.uuid === 'preferences_v2' || char.uuid.includes('__branch__') || ids.has(char.uuid))
                            throw Error('角色标识无法核对');
                        ids.add(char.uuid);
                        if (!char.createdAt) char.createdAt = Date.now() - (savedChars.length - index) * 1000;
                        delete char.scenario;
                        return char;
                    });
                    if (migration.owners.length) {
                        if ([...ids].some(id => /^\d+$/.test(id))) throw Error('旧角色编号存在歧义');
                        migration.original = savedChars;
                        await RPHubStorage.stageOwners(migration.owners);
                    }
                }

                const savedSettings = await readStartupValue('settings');
                lastSavedChannel=channelIdentity(savedSettings);
                if (savedSettings) {
                    Object.keys(savedSettings).forEach(key => {
                        if (Object.prototype.hasOwnProperty.call(settings, key)) {
                            settings[key] = savedSettings[key];
                        }
                    });
                    if (!Object.prototype.hasOwnProperty.call(savedSettings, 'apiProviderId')) {
                        const legacyProvider = getApiProviderByUrl(savedSettings.apiUrl);
                        settings.apiProviderId = legacyProvider?.id || (savedSettings.apiUrl ? 'custom' : DEFAULT_API_PROVIDER_ID);
                        if (!legacyProvider && savedSettings.apiUrl) settings.customApiUrl = savedSettings.apiUrl;
                    }
                    normalizeApiProviderSettings(savedSettings);
                } else {
                    normalizeApiProviderSettings();
                }
                restoreCapacityBindings();
                settings.realTimePreference = realTimeClock.normalizePreference(settings.realTimePreference);
                Object.assign(realTimeDraft, { mode: settings.realTimePreference.mode, ianaZone: settings.realTimePreference.ianaZone || '' });
                RPHubChatPreferences.restore(settings, await readStartupValue('chat_preferences_v2'));
                resetCapacityDraft();
                settings.fontSize = normalizeFontSize(settings.fontSize);
                if (settings.reasoningEffort === 'xhigh') settings.reasoningEffort = 'max';
                if (!imageModelOptions.some(option => option.value === settings.imageModel)) {
                    settings.imageModel = imageModelOptions[0].value;
                }
                if (!imageSizeOptions.some(option => option.value === settings.imageSize)) {
                    const legacySize = String(settings.imageSize || '');
                    settings.imageSize = legacySize.includes('横') ? '横图' : legacySize.includes('方') ? '方图' : '竖图';
                }
                settings.imageGenCount = Math.min(8, Math.max(2, Math.round(Number(settings.imageGenCount) || 2)));
                // Fonts are chosen per context now; drop the retired global font setting.
                delete settings.fontFamily;
                delete settings.fontFamilyVersion;
                delete settings.renderLayerLimit;
                settings.contextSize = MAX_CONTEXT_SIZE;
                settings.stream = true;
                normalizeActiveToolAggressivenessSettings();

                const savedPresets = await readStartupValue('presets', true);
                if (savedPresets) presets.value = savedPresets.map(normalizePreset);

                const savedGlobalRegex = await readStartupValue('global_regex', true);
                if (savedGlobalRegex) globalRegexScripts.value = savedGlobalRegex.map(script => normalizeRegexScript(script, 'global'));

                const savedRegex = await readStartupValue('regex', true);
                if (savedGlobalRegex) {
                    regexScripts.value = JSON.parse(JSON.stringify(globalRegexScripts.value)).map(script => normalizeRegexScript(script, 'global'));
                } else if (savedRegex) {
                    regexScripts.value = savedRegex.map(script => normalizeRegexScript(script, 'character'));
                }

                const savedGlobalWI = await readStartupValue('global_worldinfo', true);
                if (savedGlobalWI) globalWorldInfo.value = savedGlobalWI.map(entry => normalizeWorldInfoEntry({ ...entry, scope: 'global' }));

                const savedWI = await readStartupValue('worldinfo', true);
                if (savedGlobalWI) {
                    worldInfo.value = JSON.parse(JSON.stringify(globalWorldInfo.value)).map(entry => normalizeWorldInfoEntry({ ...entry, scope: 'global' }));
                } else if (savedWI) {
                    worldInfo.value = savedWI.map(normalizeWorldInfoEntry);
                }

                const savedGlobalUiTemplates = await readStartupValue('global_ui_templates', true);
                if (savedGlobalUiTemplates) globalUiTemplates.value = savedGlobalUiTemplates.map(template => normalizeUiTemplate({ ...template, scope: 'global' }));

                const savedActiveTools = await readStartupValue('active_tools', true);
                normalizeActiveTools(savedActiveTools || activeTools.value);

                const savedWISettings = await readStartupValue('worldinfo_settings');
                if (savedWISettings) {
                    ['scanDepth', 'maxDepth'].forEach(key => {
                        if (savedWISettings[key] !== undefined) worldInfoSettings[key] = savedWISettings[key];
                    });
                }

                const savedUser = await readStartupValue('user');
                if (savedUser) Object.assign(user, savedUser);
                if (!user.uuid) user.uuid = generateUUID(); // Ensure UUID

                const savedProfiles = await readStartupValue('user_profiles', true);
                const savedActiveId = await getStoredValue('active_profile_id');

                if (savedProfiles && savedProfiles.length > 0) {
                    userProfiles.value = savedProfiles.map(profile => ({ ...profile, preferences: String(profile?.preferences || '') }));
                    activeProfileId.value = savedActiveId || savedProfiles[0].uuid;
                    const activeProfile = userProfiles.value.find(p => p.uuid === activeProfileId.value);
                    if (activeProfile) {
                        Object.assign(user, activeProfile);
                        if (!user.uuid) user.uuid = activeProfileId.value;
                    }
                } else {
                    // Migrate single user to profiles
                    const firstProfile = JSON.parse(JSON.stringify(user));
                    if (!firstProfile.uuid) firstProfile.uuid = generateUUID();
                    user.uuid = firstProfile.uuid;
                    userProfiles.value = [firstProfile];
                    activeProfileId.value = firstProfile.uuid;
                }

                // Load Last Active Character Index
                const lastCharIndex = await getStoredValue('last_active_char');
                if (lastCharIndex !== undefined) {
                    lastActiveCharacterId.value = lastCharIndex;
                }

                // Load Memory Settings
                const savedMemorySettings = await readStartupValue('memory_settings');
                if (savedMemorySettings) Object.assign(memorySettings, savedMemorySettings);
                normalizeMemorySettings();

                const savedTokenUsageHistory = await readStartupValue('token_usage_history', true);
                if (Array.isArray(savedTokenUsageHistory)) {
                    tokenUsageHistory.value = savedTokenUsageHistory
                        .filter(record => record && typeof record === 'object')
                        .map(record => ({
                            ...record,
                            cacheWriteTokens: Number.isFinite(record.cacheWriteTokens) ? record.cacheWriteTokens : 0
                        }))
                        .sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
                }

            } catch (error) {
                // Fail closed. initializeApp must not continue with defaults.
                console.error('Startup read failed', error?.name || 'StorageError');
                throw error;
            }
        };

        // Sync World Info and Regex to Current Character
        watch(worldInfo, (newVal) => {
            // 切换或加载角色时世界书本就是“全局 + 该角色”拼出来的，无需反向同步，省下整份世界书的几轮序列化。
            ++bookRevision;
            if (_isApplyingCharacterScopedData||installingBook) return;
            const normalized = newVal.map(normalizeWorldInfoEntry);
            const globalEntries = normalized.filter(entry => entry.scope === 'global');
            if (JSON.stringify(globalWorldInfo.value) !== JSON.stringify(globalEntries)) {
                globalWorldInfo.value = globalEntries;
            }
            if (currentCharacterIndex.value !== -1 && characters.value[currentCharacterIndex.value]) {
                // Only update if different to avoid infinite loops or unnecessary updates
                const char = characters.value[currentCharacterIndex.value];
                const characterEntries = normalized.filter(entry => entry.scope !== 'global');
                if (JSON.stringify(char.worldInfo) !== JSON.stringify(characterEntries)) {
                    char.worldInfo = characterEntries;
                }
            }
        }, { deep: true });

        watch(regexScripts, (newVal) => {
            const normalized = JSON.parse(JSON.stringify(newVal)).map(script => normalizeRegexScript(script));
            const globalScripts = normalized.filter(script => script.scope === 'global');
            if (JSON.stringify(globalRegexScripts.value) !== JSON.stringify(globalScripts)) {
                globalRegexScripts.value = globalScripts;
            }
            if (currentCharacterIndex.value !== -1 && characters.value[currentCharacterIndex.value]) {
                if (_isApplyingCharacterScopedData) return;
                const char = characters.value[currentCharacterIndex.value];
                const characterScripts = normalized.filter(script => script.scope !== 'global');
                if (JSON.stringify(char.regexScripts) !== JSON.stringify(characterScripts)) {
                    char.regexScripts = characterScripts;
                }
            }
        }, { deep: true });

        watch(recentGenerationTimes, (newVal) => {
            if (currentCharacterIndex.value !== -1 && characters.value[currentCharacterIndex.value]) {
                const char = characters.value[currentCharacterIndex.value];
                if (JSON.stringify(char.recentGenerationTimes) !== JSON.stringify(newVal)) {
                    char.recentGenerationTimes = JSON.parse(JSON.stringify(newVal));
                }
            }
        }, { deep: true });

        // Auto Image Gen & Stream Linkage
        const isAutoImageGenEnabled = computed({
            get: () => {
                const entry = worldInfo.value.find(w => w.comment === '自动生图');
                return entry ? entry.enabled : false;
            },
            set: (val) => {
                const entry = worldInfo.value.find(w => w.comment === '自动生图');
                if (entry) {
                    entry.enabled = val;
                } else {
                    showToast('未找到“自动生图”世界书条目，请确认配置', 'warning');
                }
            }
        });

        const showAutoImageGenToggleToast = (enabled) => {
            showToast(enabled ? '自动生图已开启' : '自动生图已关闭', enabled ? 'success' : 'info');
        };

        const setAutoImageGenEnabled = (enabled) => {
            isAutoImageGenEnabled.value = enabled;
            const changed = isAutoImageGenEnabled.value === enabled;
            if (changed) showAutoImageGenToggleToast(enabled);
            return changed;
        };

        const toggleAutoImageGen = () => {
            setAutoImageGenEnabled(!isAutoImageGenEnabled.value);
        };

        const setWorldInfoEnabled = (entry, enabled, event) => {
            if (entry?.comment === '自动生图') {
                const changed = setAutoImageGenEnabled(enabled);
                if (!changed && event?.target) event.target.checked = isAutoImageGenEnabled.value;
                return;
            }

            if (entry) entry.enabled = enabled;
        };

        const generatedImageTasks = new Map();
        let generatedImageObserver = null;

        const fetchImageJobJson = async (url, options) => {
            const response = await fetch(url, options);
            const text = await response.text();
            let payload = {};
            try { payload = text ? JSON.parse(text) : {}; } catch { /* 交给下方统一报错 */ }
            if (!response.ok) throw new Error(payload.error || text || `HTTP ${response.status}`);
            return payload;
        };

        const renderGeneratedImageJob = (card, task, job) => {
            if (!card.isConnected) return task.cards.delete(card);
            task.job = job;
            card.dataset.imageJobId = job.id || '';
            const progress = Math.max(0, Math.min(100, Number(job.generationProgress?.percent || 0)));
            const label = card.querySelector('.generated-image-progress-label');
            const bar = card.querySelector('.generated-image-progress-bar');
            card.classList.toggle('is-waiting', job.status === 'queued');
            if (bar) bar.style.width = `${progress}%`;

            if (job.status === 'queued') {
                if (label) label.textContent = job.queuePosition
                    ? `排队中 · 第 ${job.queuePosition} / ${job.queuedCount || job.queuePosition} 个`
                    : '排队中';
                return;
            }
            if (job.status === 'running') {
                if (label) label.textContent = `生成中 ${Math.round(progress)}%`;
                return;
            }

            const imageUrl = job.imageUrl
                ? new URL(job.imageUrl, task.baseUrl).href
                : job.id
                    ? `${task.baseUrl}/api/jobs/${encodeURIComponent(job.id)}/content?token=${encodeURIComponent(task.token)}`
                    : '';
            if (!imageUrl) {
                card.classList.remove('is-generating');
                card.classList.add('is-generation-error');
                if (label) label.textContent = job.error || '生成失败';
                return;
            }

            const image = card.querySelector('img');
            image.style.height = '100%';
            image.src = imageUrl;
            card.classList.remove('is-generating', 'is-generation-error', 'is-waiting');
            card.dataset.imageJobState = job.status;
        };

        const startGeneratedImageTask = (requestUrl, fresh = false) => {
            const request = new URL(requestUrl, window.location.href);
            const token = request.searchParams.get('token') || settings.imageGenKey.trim();
            request.searchParams.set('token', token);
            const key = fresh ? `${request.href}#${Date.now()}-${Math.random()}` : request.href;
            if (generatedImageTasks.has(key)) return generatedImageTasks.get(key);
            const task = { key, requestUrl: request.href, baseUrl: request.origin, token, cards: new Set(), job: null };
            const publish = (job) => {
                task.job = job;
                [...task.cards].forEach(card => renderGeneratedImageJob(card, task, job));
            };
            task.promise = (async () => {
                let job = await fetchImageJobJson(`${task.baseUrl}/api/jobs`, {
                    method: 'POST',
                    headers: { 'content-type': 'application/json' },
                    body: JSON.stringify(Object.fromEntries(request.searchParams.entries()))
                });
                publish(job);
                let pollFailures = 0;
                while (!['done', 'failed'].includes(job.status)) {
                    await new Promise(resolve => setTimeout(resolve, 150));
                    try {
                        job = await fetchImageJobJson(`${task.baseUrl}/api/jobs/${encodeURIComponent(job.id)}?token=${encodeURIComponent(task.token)}`);
                        pollFailures = 0;
                    } catch (error) {
                        if (++pollFailures < 5) continue;
                        throw error;
                    }
                    publish(job);
                }
                if (fresh && job.status === 'done') {
                    const reusableRequest = new URL(task.requestUrl);
                    reusableRequest.searchParams.set('nocache', '0');
                    generatedImageTasks.delete(task.key);
                    task.key = reusableRequest.href;
                    generatedImageTasks.set(task.key, task);
                }
                return job;
            })().catch((error) => {
                const job = { status: 'failed', error: error.message || '生成失败' };
                publish(job);
                return job;
            });
            generatedImageTasks.set(key, task);
            return task;
        };

        const ensureGeneratedImageProgressUi = (card) => {
            if (card.querySelector('.generated-image-progress')) return;
            const progress = document.createElement('div');
            progress.className = 'generated-image-progress';
            progress.setAttribute('aria-live', 'polite');
            progress.innerHTML = '<svg class="generated-image-spinner" viewBox="0 0 50 50" aria-hidden="true"><circle class="generated-image-spinner-path" cx="25" cy="25" r="20" fill="none" stroke-width="2"></circle></svg><span class="generated-image-progress-label">等待生成</span><span class="generated-image-progress-track"><i class="generated-image-progress-bar"></i></span>';
            card.appendChild(progress);
        };

        const loadGeneratedImageCard = (card, requestUrl = card.dataset.imageRequest, options = {}) => {
            if (!requestUrl) return Promise.resolve({ status: 'failed' });
            ensureGeneratedImageProgressUi(card);
            generatedImageTasks.forEach(task => task.cards.delete(card));
            card.querySelector('img')?.setAttribute('alt', '');
            const animationTime = performance.now();
            card.querySelector('.generated-image-spinner')?.style.setProperty('animation-delay', `-${animationTime % 2000}ms`);
            card.querySelector('.generated-image-spinner-path')?.style.setProperty('animation-delay', `-${animationTime % 1500}ms`);
            const label = card.querySelector('.generated-image-progress-label');
            const bar = card.querySelector('.generated-image-progress-bar');
            const task = startGeneratedImageTask(requestUrl, options.fresh === true);
            if (!task.job) {
            if (label) label.textContent = '等待生成';
                if (bar) bar.style.width = '0%';
            }
            task.cards.add(card);
            card.dataset.imageRequest = requestUrl;
            card.dataset.imageJobState = 'loading';
            card.classList.add('is-generating');
            card.classList.remove('is-generation-error');
            const size = new URL(requestUrl, window.location.href).searchParams.get('size');
            card.style.aspectRatio = size === '横图' ? '1216 / 832' : size === '方图' ? '1' : '832 / 1216';
            if (task.job) renderGeneratedImageJob(card, task, task.job);
            return task.promise;
        };

        async function hydrateChatImage(card) {
            if(card.dataset.imageJobState)return;
            card.dataset.imageJobState='checking';
            try {
                const node=card.closest('[data-chat-index]'), i=Number(node?.dataset.chatIndex);
                const row=chatHistory.value[i],owner=currentCharacter.value?.uuid,world=activeStoryBranchId.value;
                if(node && row && owner && getMainDb()){
                    const data=await ShoreShells.read(getMainDb());
                    const items=data.items.filter(item=>item.owner===owner && item.world===world && Object.keys(item.generated).length);
                    if(items.length){
                        const api=await import('./shell-snapshot.js?v=1');
                        const key=await api.requestKey(card.dataset.imageRequest);
                        let match;
                        for(const item of items){
                            if(item.generated[key] && await api.locate(item,chatHistory.value)===i){match=item;break;}
                        }
                        if(match){
                            const id=match.generated[key],pool=await ShoreShells.read(getMainDb(),ShoreShells.poolKey);
                            if(!card.isConnected || chatHistory.value[i]!==row || activeStoryBranchId.value!==world)return;
                            if(!pool[id])throw Error('已收藏的原图无法读取');
                            card.querySelector('img').src=api.dataUrls({[id]:pool[id]})[id];
                            card.dataset.imageJobState='done';card.dataset.shellStored=id;
                            card.classList.remove('is-generating','is-waiting','is-generation-error');return;
                        }
                    }
                }
            }catch(_){
                card.dataset.imageJobState='unavailable';
                card.classList.remove('is-generating');card.classList.add('is-generation-error');
                const label=card.querySelector('.generated-image-progress-label');
                if(label)label.textContent='本机原图暂不可用';return;
            }
            if(card.isConnected)loadGeneratedImageCard(card);
        }
        const hydrateGeneratedImages = (root) => {
            const cards = root.matches('.generated-image-card[data-image-request]')
                ? [root]
                : [...root.querySelectorAll('.generated-image-card[data-image-request]')];
            cards.forEach(card => {
                if (!card.dataset.imageJobState) hydrateChatImage(card);
            });
        };

        watch(chatContainer, (container) => {
            generatedImageObserver?.disconnect();
            if (!container) return;
            generatedImageObserver = new MutationObserver(records => {
                records.forEach(record => record.addedNodes.forEach(node => {
                    if (node.nodeType === Node.ELEMENT_NODE) hydrateGeneratedImages(node);
                }));
            });
            generatedImageObserver.observe(container, { childList: true, subtree: true });
            hydrateGeneratedImages(container);
        });

        const handleGeneratedImageReroll = async (event, messageIndex) => {
            const button = event.target.closest('.generated-image-reroll');
            if (!button) return;
            event.preventDefault();
            event.stopPropagation();
            if (isConversationBusy.value) {
                showToast('请等待当前回复完成后再重新生成图片', 'warning');
                return;
            }

            const card = button.closest('.generated-image-card');
            const cards = [...event.currentTarget.querySelectorAll('.generated-image-card')];
            const imageIndex = cards.indexOf(card);
            const message = chatHistory.value[messageIndex];
            const sourceText = String(message?.content || '');
            const imageMatches = cardUtils.findUnprotectedMatches(sourceText, getImageTagRegex());
            const imageMatch = imageMatches[imageIndex];
            if (!message || imageIndex < 0 || !imageMatch) return;
            if (card.classList.contains('is-rerolling')) return;

            const tags = imageMatch[1].split(',').map(tag => tag.trim()).filter(Boolean);
            if (tags.length < 2) {
                showToast('提示词太短，无法重新生成', 'warning');
                return;
            }
            const swapIndex = Math.floor(Math.random() * (tags.length - 1));
            [tags[swapIndex], tags[swapIndex + 1]] = [tags[swapIndex + 1], tags[swapIndex]];
            const updatedToken = `image###${tags.join(', ')}###`;
            const updatedContent = sourceText.slice(0, imageMatch.index)
                + updatedToken
                + sourceText.slice(imageMatch.index + imageMatch[0].length);
            const sourceUrl = card.dataset.imageRequest || card.querySelector('img')?.getAttribute('src');
            if (!sourceUrl) return;
            const nextImageUrl = new URL(sourceUrl, window.location.href);
            nextImageUrl.searchParams.set('tag', tags.join(', '));
            nextImageUrl.searchParams.set('nocache', '1');

            const originalContent = message.content;
            const finishLoading = () => {
                card.classList.remove('is-rerolling');
                button.disabled = false;
            };
            card.classList.add('is-rerolling');
            button.disabled = true;

            const job = await loadGeneratedImageCard(card, nextImageUrl.href, { fresh: true });
            if (job.status === 'done') {
                if (chatHistory.value[messageIndex] !== message || message.content !== originalContent) {
                    finishLoading();
                    return;
                }
                message.content = updatedContent;
                message.shouldAnimate = false;
                scheduleChatHistorySave();
                showToast('已重新生成图片', 'success');
                nextTick(finishLoading);
                return;
            }
            finishLoading();
        };

        const updateImageGenRegexState = ({ enableRegex = false } = {}) => {
            const imageGenRegexName = 'NAI画图正则';
            let regex = regexScripts.value.find(r => r.name === imageGenRegexName);
            if (!regex) {
                enforceSpecialRules();
                regex = regexScripts.value.find(r => r.name === imageGenRegexName);
                if (!regex) return [];
            }

            const targetArtists = cardUtils.getImageStyleArtists(settings.imageStyle, settings.customImageArtists);
            const styleName = imageStyleOptions.find(option => option.value === settings.imageStyle)?.label
                || imageStyleOptions[0].label;
            const modelName = getImageModelName(settings.imageModel);

            // 动态替换 URL 中的 model、artist 和 size 参数
            const encodedTargetArtists = encodeURIComponent(targetArtists);
            const oldReplacement = regex.replacement;
            let newReplacement = oldReplacement.replace(/artist=[\s\S]*?(&size=)/, 'artist=' + encodedTargetArtists + '$1');
            if (newReplacement === oldReplacement) {
                newReplacement = oldReplacement.replace(/artist=[^&]+/, 'artist=' + encodedTargetArtists);
            }
            newReplacement = newReplacement.replace(/model=[^&]+/, 'model=' + settings.imageModel);
            newReplacement = newReplacement.replace(/size=[^&]+/, 'size=' + settings.imageSize);
            regex.replacement = newReplacement;

            let messages = [];
            // 检查 Artist 变化
            const oldArtist = oldReplacement.match(/artist=([\s\S]*?)&size=/)?.[1] || oldReplacement.match(/artist=([^&]+)/)?.[1];
            if (oldArtist !== encodedTargetArtists) {
                messages.push(styleName);
            }
            const oldModel = oldReplacement.match(/model=([^&]+)/)?.[1];
            if (oldModel !== settings.imageModel) {
                messages.push(modelName);
            }
            // 检查 Size 变化
            const oldSize = oldReplacement.match(/size=([^&]+)/)?.[1];
            if (oldSize !== settings.imageSize) {
                messages.push(`比例: ${settings.imageSize}`);
            }

            if (enableRegex && !regex.enabled) {
                regex.enabled = true;
                messages.push(`${imageGenRegexName} 已启用`);
            }

            return messages;
        };

        watch(isAutoImageGenEnabled, (newVal) => {
            if (newVal) {
                const messages = updateImageGenRegexState({ enableRegex: true });
                if (messages.length > 0) {
                    showToast('为适配生图：' + messages.join('，'), 'info');
                }
            }
        });

        watch(() => settings.imageStyle, () => {
            const messages = updateImageGenRegexState({ enableRegex: isAutoImageGenEnabled.value });
            if (isAutoImageGenEnabled.value && messages.length > 0) {
                showToast('生图风格已切换：' + messages.join('，'), 'success');
            }
        });

        watch(() => settings.customImageArtists, () => {
            if (settings.imageStyle === 'custom') {
                updateImageGenRegexState({ enableRegex: isAutoImageGenEnabled.value });
            }
        });

        watch(() => settings.imageModel, (imageModel) => {
            if (imageModel === 'nai-diffusion-5-full' && v5UnsupportedImageStyles.has(settings.imageStyle)) {
                settings.imageStyle = 'vertical';
            }
            const messages = updateImageGenRegexState({ enableRegex: isAutoImageGenEnabled.value });
            if (isAutoImageGenEnabled.value && messages.length > 0) {
                showToast(`生图版本已切换：${getImageModelName(imageModel)}`, 'success');
            }
        }, { flush: 'sync' });

        watch(() => settings.imageSize, () => {
            const messages = updateImageGenRegexState({ enableRegex: isAutoImageGenEnabled.value });
            if (isAutoImageGenEnabled.value && messages.length > 0) {
                showToast('生图比例已切换：' + messages.join('，'), 'success');
            }
        });

        watch(() => settings.imageGenCount, () => {
            enforceSpecialRules();
        });

        // Debounce function
        const debounce = (fn, delay) => {
            let timeoutId;
            return (...args) => {
                clearTimeout(timeoutId);
                timeoutId = setTimeout(() => fn(...args), delay);
            };
        };

        // Debounced Save
        const debouncedSave = debounce(() => {
            saveData({ saveMemories: false, saveCharacters: false, saveChat: false });
        }, 1000);
        const debouncedCharacterSave = debounce(() => {
            saveCharactersNow().catch(error => console.error('Save characters failed:', error));
        }, 1000);
        let suspendCharacterAutoSave = false;

        // Watch for changes to auto-save
        watch(() => characters.value.map(char => [
            char,
            char?.uuid,
            char?.favoriteAt,
            char?.worldInfo,
            char?.regexScripts,
            char?.uiTemplates,
            char?.recentGenerationTimes
        ]), () => {
            if (_initComplete && !suspendCharacterAutoSave && !installingBook) debouncedCharacterSave();
        });
        // This display-only toggle saves its allowlisted preference without resaving chat or memory.
        const settingsForAutoSave = () => Object.fromEntries(Object.keys(settings)
            .filter(key => key !== 'showMemoryCitations' && key !== 'residenceNavPosition' && key !== 'recallChannelLimits').map(key => [key, settings[key]]));
        watch([settingsForAutoSave, presets, regexScripts, globalRegexScripts, worldInfo, globalWorldInfo, globalUiTemplates, activeTools, user, recentGenerationTimes], () => {
            if (!_initComplete||installingBook) return;
            debouncedSave();
        }, { deep: true });

        const saveChatPreferencesNow = () => {
            if (!_initComplete) return Promise.resolve();
            return setStoredValue('chat_preferences_v2', RPHubChatPreferences.snapshot(settings), { clone: false });
        };
        watch(() => [settings.temperature, settings.selectedModelSlot, settings.model,
            settings.qualityModel, settings.balancedModel, settings.fastModel], () => {
            saveChatPreferencesNow().catch(() => showToast('模型与温度设置未能保存，请稍后重试', 'warning'));
        }, { flush: 'post' });

        watch(() => settings.showMemoryCitations, () => {
            saveChatPreferencesNow().catch(() => showToast('记忆引用显示偏好未能保存，请稍后重试', 'warning'));
        }, { flush: 'post' });

        // Watch chat history length only so large histories do not get traversed on load.
        // Message edits and generation completion still call saveData/saveChatHistoryNow directly.
        watch(() => chatHistory.value.length, length => {
            if (length && boundChat?.history === chatHistory.value) boundChat.emptyAllowed = false;
            if (_isApplyingCharacterScopedData || clearingChat) return;
            scheduleChatHistorySave();
        });

        // --- Computed ---
        const currentCharacter = computed(() => {
            return currentCharacterIndex.value >= 0 ? characters.value[currentCharacterIndex.value] : null;
        });
        // PNG 角色卡的头像连同整张卡的数据一起保存，可达十几 MB。界面显示改用短的 blob 地址，
        // 否则每次重绘背景样式、每新建一个消息头像，浏览器都要重新解析整段 data URL。
        let avatarDisplayCache = { source: '', url: '' };
        const lightScope = () => [currentCharacter.value?.uuid, activeStoryBranchId.value];
        const light = window.ShoreLight?.mount(lightScope);
        const openLight = () => light?.show();
        watch([() => currentCharacter.value?.uuid, activeStoryBranchId], () => light?.pause(), {flush:'sync'});
        const currentCharacterAvatar = computed(() => {
            const source = currentCharacter.value?.avatar || '';
            const comma = source.indexOf(',');
            if (source.length < 1e6 || !/^data:[^,]*;base64$/.test(source.slice(0, comma))) return source;
            if (avatarDisplayCache.source !== source) {
                if (avatarDisplayCache.url) URL.revokeObjectURL(avatarDisplayCache.url);
                try {
                    const binary = atob(source.slice(comma + 1));
                    const bytes = new Uint8Array(binary.length);
                    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
                    const type = source.slice(5, comma).split(';')[0];
                    avatarDisplayCache = { source, url: URL.createObjectURL(new Blob([bytes], { type })) };
                } catch (_) {
                    avatarDisplayCache = { source, url: source };
                }
            }
            return avatarDisplayCache.url;
        });
        const scopeOptions = computed(() => [
            { value: 'character', label: '绑定当前角色卡', disabled: !currentCharacter.value },
            { value: 'global', label: '全局生效' }
        ]);

        const normalizeRegexScript = (script = {}, fallbackScope = 'character') => (
            cardUtils.normalizeRegexScript(script, { fallbackScope, systemNames: systemRegexNames })
        );

        const toRegexExportEntry = (script = {}, fallbackScope = 'character') => (
            cardUtils.toRegexExportEntry(normalizeRegexScript(script, fallbackScope))
        );

        const combineRegexScriptsForCharacter = (char = currentCharacter.value) => {
            const globalScripts = JSON.parse(JSON.stringify(globalRegexScripts.value))
                .map(script => normalizeRegexScript(script, 'global'));
            const characterScripts = Array.isArray(char?.regexScripts)
                ? JSON.parse(JSON.stringify(char.regexScripts)).map(script => normalizeRegexScript(script, 'character')).filter(script => script.scope !== 'global')
                : [];
            regexScripts.value = [...globalScripts, ...characterScripts];
        };

        const finishApplyingCharacterScopedData = () => {
            nextTick(() => {
                _isApplyingCharacterScopedData = false;
            });
        };

        const toUiTemplateExportEntry = (template = {}) => {
            const normalized = normalizeUiTemplate(template);
            return cardUtils.toUiTemplateExportEntry(normalized);
        };

        const ensureCurrentUiTemplates = () => {
            if (!currentCharacter.value) return [];
            if (!Array.isArray(currentCharacter.value.uiTemplates)) currentCharacter.value.uiTemplates = [];
            if (currentCharacter.value.uiTemplates.some(template => template.scope !== 'character' || !template.id)) {
                currentCharacter.value.uiTemplates = currentCharacter.value.uiTemplates.map(template => normalizeUiTemplate({ ...template, scope: 'character' }));
            }
            return currentCharacter.value.uiTemplates;
        };

        const ensureGlobalUiTemplates = () => {
            if (globalUiTemplates.value.some(template => template.scope !== 'global' || !template.id)) {
                globalUiTemplates.value = globalUiTemplates.value.map(template => normalizeUiTemplate({ ...template, scope: 'global' }));
            }
            return globalUiTemplates.value;
        };

        const getUiTemplateListByScope = (scope) => scope === 'global' ? ensureGlobalUiTemplates() : ensureCurrentUiTemplates();

        const currentUiTemplates = computed(() => [
            ...ensureGlobalUiTemplates(),
            ...ensureCurrentUiTemplates()
        ].map((template, index) => ({ template, index }))
            .sort((a, b) => (Number(b.template.order) || 0) - (Number(a.template.order) || 0) || a.index - b.index)
            .map(item => item.template));
        const activeUiTemplates = computed(() => currentUiTemplates.value.filter(t => t.enabled !== false));
        const isUiTemplateAnalysisEnabled = () => settings.uiTemplateEnabled
            && settings.uiTemplateMainModelAnalysis
            && activeUiTemplates.value.length > 0;

        const handleUiTemplateClick = (event) => {
            const trigger = event.target?.closest?.('[data-slash]');
            if (!trigger) return;
            const command = trigger.getAttribute('data-slash');
            if (!command) return;
            event.preventDefault();
            event.stopPropagation();
            window.triggerSlash(command);
        };

        const renderEditingUiTemplatePreview = () => {
            let variableState = editingUiTemplate.data.previewVariableState || {};
            try {
                variableState = JSON.parse(editingUiTemplate.data.variableStateText || '{}');
            } catch (e) {
                // 预览里 JSON 写错时，先沿用打开弹窗时的变量，避免整个弹窗空掉。
            }
            return renderUiTemplateHtml({
                htmlTemplate: editingUiTemplate.data.htmlTemplate,
                variableState
            });
        };

        const getLastAssistantMessage = () => [...chatHistory.value].reverse().find(msg => msg && msg.role === 'assistant');
        const summarizeUiTemplateFailure = (reason) => {
            const text = String(reason || 'UI模板变量校验失败').replace(/\s+/g, ' ').trim();
            return text.length > 800 ? `${text.slice(0, 797)}...` : text;
        };
        const buildMainModelUiTemplateUpdatePrompt = () => {
            if (!settings.uiTemplateEnabled || !settings.uiTemplateMainModelAnalysis) return '';
            const templates = activeUiTemplates.value;
            if (!templates.length) return '';

            const templatePayload = templates.map(template => ({
                id: template.id,
                name: template.name || 'UI模板',
                currentVariables: template.variableState || {},
                variableSchema: template.variableSchema || ''
            }));

            return replaceUserNamePlaceholder(BUILTIN_PROMPTS.buildMainModelUiTemplatePrompt({
                templatePayload,
                userName: user.name
            }));
        };

        const applyMainModelUiTemplateUpdates = (targetMessage, model = settings.model) => {
            const templates = activeUiTemplates.value;
            if (!settings.uiTemplateEnabled || !settings.uiTemplateMainModelAnalysis || !targetMessage || !templates.length) {
                return { handled: false, changed: false };
            }
            delete targetMessage.uiTemplateAnalysisFailure;
            const recordFailure = (reason) => {
                const summary = summarizeUiTemplateFailure(reason);
                targetMessage.uiTemplateAnalysisFailure = {
                    summary,
                    reason: summary,
                    sourceMessageId: targetMessage.id || null
                };
                failUiTemplateAnalysis('变量分析失败，下次请求将自动修正', targetMessage.id || null);
                console.warn('[UI模板] 主模型变量分析失败:', summary);
                return { handled: true, changed: false };
            };
            const match = findUiTemplateUpdateBlock(targetMessage.content);
            if (!match) {
                const missingTemplates = templates
                    .map(template => `模板“${template.name || '未命名'}”（ID：${template.id}）`)
                    .join('；');
                return recordFailure(`未输出UI模板变量块：${missingTemplates}`);
            }

            let updates = [];
            try {
                const updateContent = match[1];
                const parsed = parseUiTemplateUpdates(updateContent, templates);
                updates = normalizeUiTemplateUpdateList(parsed, templates);
            } catch (e) {
                const reason = e instanceof SyntaxError
                    ? `变量块格式错误：${e.message}`
                    : e.message;
                return recordFailure(reason);
            }

            const targetMessageIndex = chatHistory.value.findIndex(msg => msg === targetMessage || (targetMessage.id && msg.id === targetMessage.id));
            const turn = targetMessageIndex >= 0 ? getAssistantTurnAtIndex(targetMessageIndex) : null;
            let changedFieldCount = 0;
            updates.forEach(update => {
                const targets = update?.id
                    ? activeUiTemplates.value.filter(template => template.id === update.id)
                    : (activeUiTemplates.value.length === 1 ? [activeUiTemplates.value[0]] : []);
                targets.forEach(template => {
                    const result = applyUiTemplateUpdateListToTemplate(template, [update], { model, turn, source: 'main_model' });
                    if (result.changed) {
                        changedFieldCount += result.fieldCount;
                    }
                });
            });

            attachUiTemplateBlocksToLastAssistant({ targetMessageId: targetMessage.id });

            if (changedFieldCount > 0) {
                saveGlobalUiTemplateRuntimeForCharacter();
                saveData({ saveMemories: false });
                markUiTemplateStatus('success', `更新 ${changedFieldCount} 项`, targetMessage.id || null);
                return { handled: true, changed: true };
            }

            markUiTemplateStatus('skipped', '无变化', targetMessage.id || null);
            return { handled: true, changed: false };
        };

        const appendPendingUiTemplateCorrection = (messageList) => {
            if (!settings.uiTemplateEnabled || !settings.uiTemplateMainModelAnalysis) return;

            let failureMessage = null;
            let failureIndex = -1;
            for (let index = chatHistory.value.length - 1; index >= 0; index--) {
                const message = chatHistory.value[index];
                if (message?.role === 'assistant' && message.uiTemplateAnalysisFailure) {
                    failureMessage = message;
                    failureIndex = index;
                    break;
                }
            }
            if (!failureMessage) return;

            let userIndex = -1;
            for (let index = chatHistory.value.length - 1; index > failureIndex; index--) {
                if (chatHistory.value[index]?.role === 'user') {
                    userIndex = index;
                    break;
                }
            }
            if (userIndex < 0) return;

            const target = [...messageList].reverse().find(message => (
                message?.role === 'user'
                && Array.isArray(message._sourceIndexes)
                && message._sourceIndexes.includes(userIndex)
            ));
            if (!target) return;

            const userMessage = chatHistory.value[userIndex];
            const failure = failureMessage.uiTemplateAnalysisFailure;
            const correctionPrompt = BUILTIN_PROMPTS.buildMainModelUiTemplateCorrectionPrompt({
                failureSummary: failure.summary || summarizeUiTemplateFailure(failure.reason),
                failureReason: failure.reason
            });
            userMessage.uiTemplateCorrection = {
                summary: failure.summary || summarizeUiTemplateFailure(failure.reason),
                sourceMessageId: failure.sourceMessageId || failureMessage.id || null
            };
            delete failureMessage.uiTemplateAnalysisFailure;
            scheduleChatHistorySave();
            target.content = `${correctionPrompt}\n\n${String(target.content || '').trimStart()}`;
        };

        const removeOrphanedUiTemplateCorrections = () => {
            const messageIds = new Set(chatHistory.value.map(message => message?.id).filter(Boolean));
            chatHistory.value.forEach(message => {
                const sourceMessageId = message?.uiTemplateCorrection?.sourceMessageId;
                if (sourceMessageId && !messageIds.has(sourceMessageId)) {
                    delete message.uiTemplateCorrection;
                }
            });
        };

        const attachUiTemplateBlocksToLastAssistant = ({ excludeTemplateIds = new Set(), targetMessageId = null } = {}) => {
            const targetMessage = targetMessageId
                ? chatHistory.value.find(msg => msg && msg.role === 'assistant' && msg.id === targetMessageId)
                : getLastAssistantMessage();
            if (!targetMessage) return false;
            const top = activeUiTemplates.value
                .filter(template => template.placement === 'top' && !excludeTemplateIds.has(template.id))
                .map(renderUiTemplateHtml)
                .filter(Boolean);
            const bottom = activeUiTemplates.value
                .filter(template => template.placement === 'bottom' && !excludeTemplateIds.has(template.id))
                .map(renderUiTemplateHtml)
                .filter(Boolean);
            targetMessage.uiTemplateBlocks = {
                top,
                bottom,
                updatedAt: Date.now()
            };
            return top.length > 0 || bottom.length > 0;
        };

        const getAssistantTurnAtIndex = (index) => {
            const normalizedIndex = Math.max(0, Math.min(index, chatHistory.value.length - 1));
            return getConversationTurnAtIndex(normalizedIndex);
        };

        const buildUiTemplateStateAtTurn = (template, turn) => {
            let state = cloneUiObject(inferInitialUiTemplateState(template));
            const logs = Array.isArray(template.changeLog)
                ? template.changeLog
                    .filter(log => Number(log.turn || 0) <= turn)
                    .sort((a, b) => (a.turn || 0) - (b.turn || 0) || (a.time || 0) - (b.time || 0))
                : [];
            logs.forEach(log => {
                Object.entries(log.changes || {}).forEach(([key, change]) => {
                    if (change && Object.prototype.hasOwnProperty.call(change, 'to')) {
                        state = setUiTemplateValue(state, key, change.to);
                    }
                });
            });
            return state;
        };

        const UI_TEMPLATE_CONTEXT_OPEN_TAG = '<ui_template_state_context>';
        const UI_TEMPLATE_CONTEXT_CLOSE_TAG = '</ui_template_state_context>';

        const stripUiTemplateContextInjection = (text) => String(text || '')
            .replace(/<ui_template_state_context>[\s\S]*?<\/ui_template_state_context>/gi, '')
            .replace(/<ui_template_state_context>[\s\S]*$/gi, '');

        const stripNextResponsePrompt = (text) => String(text || '')
            .replace(/<next_response>[\s\S]*?<\/next_response>/gi, '')
            .replace(/<next_response>[\s\S]*$/gi, '');
        // 正文里的记忆引用 [M12] 只给界面展示，发回模型、做总结、检索和复制时去掉。
        const stripMemoryCitations = (text) => String(text || '').replace(/\[M\d{1,6}\]/g, '');

        const buildUiTemplateContextSystemPrompt = () => {
            if (!settings.uiTemplateEnabled || !settings.uiTemplateInjectContext || settings.uiTemplateMainModelAnalysis) return '';
            const turn = getLatestCompleteConversationTurn()?.turn;
            const referenceTurn = Number(turn) || 0;
            if (referenceTurn <= 0) return '';

            const sections = activeUiTemplates.value
                .map(template => {
                    const state = buildUiTemplateStateAtTurn(template, referenceTurn);
                    if (!state || Object.keys(state).length === 0) return null;
                    const title = escapeXmlAttribute(template.name || template.id || 'UI模板');
                    return [
                        `  <template_state name="${title}">`,
                        indentXmlText(JSON.stringify(state, null, 2), 4),
                        '  </template_state>'
                    ].join('\n');
                })
                .filter(Boolean);

            if (!sections.length) return '';
            return [
                UI_TEMPLATE_CONTEXT_OPEN_TAG,
                `  <description>${BUILTIN_PROMPTS.uiTemplateContextDescription}</description>`,
                ...sections,
                UI_TEMPLATE_CONTEXT_CLOSE_TAG
            ].join('\n');
        };

        const rebuildUiTemplateStateFromLogs = (template, remainingLogs) => {
            let rebuilt = cloneUiObject(inferInitialUiTemplateState(template));
            [...remainingLogs]
                .sort((a, b) => (a.turn || 0) - (b.turn || 0) || (a.time || 0) - (b.time || 0))
                .forEach(log => {
                    Object.entries(log.changes || {}).forEach(([key, change]) => {
                        if (change && Object.prototype.hasOwnProperty.call(change, 'to')) {
                            rebuilt = setUiTemplateValue(rebuilt, key, change.to);
                        }
                    });
                });
            template.variableState = rebuilt;
        };

        const pruneUiTemplateChangesFromTurn = (turn) => {
            if (!Number.isFinite(turn) || turn < 1) return { logs: 0, blocks: 0 };
            let removedLogs = 0;
            currentUiTemplates.value.forEach(template => {
                const allLogs = Array.isArray(template.changeLog) ? template.changeLog : [];
                const remainingLogs = allLogs.filter(log => (log.turn || 0) < turn);
                removedLogs += allLogs.length - remainingLogs.length;
                if (allLogs.length !== remainingLogs.length) {
                    rebuildUiTemplateStateFromLogs(template, remainingLogs);
                    template.changeLog = remainingLogs;
                }
            });

            let removedBlocks = 0;
            const snapshot = buildConversationTurnSnapshot();
            const blockMessageIndexes = new Set();
            snapshot.turns.forEach(turnInfo => {
                if ((turnInfo.turn || 0) < turn) return;
                turnInfo.sourceIndexes.forEach(sourceIndex => blockMessageIndexes.add(sourceIndex));
            });
            blockMessageIndexes.forEach(msgIndex => {
                const msg = chatHistory.value[msgIndex];
                if (msg?.role === 'assistant' && msg.uiTemplateBlocks) {
                    delete msg.uiTemplateBlocks;
                    removedBlocks++;
                }
            });

            if (uiTemplateUpdateStatus.targetMessageId) {
                const targetStillExists = chatHistory.value.some(msg => msg.id === uiTemplateUpdateStatus.targetMessageId);
                if (!targetStillExists) {
                    abortUiTemplateUpdate(uiTemplateUpdateStatus.targetMessageId);
                }
            }

            return { logs: removedLogs, blocks: removedBlocks };
        };

        const resetUiTemplateRuntimeState = () => {
            abortUiTemplateUpdate();
            currentUiTemplates.value.forEach(template => {
                template.variableState = cloneUiObject(template.initialVariableState || {});
                template.changeLog = [];
            });
            saveGlobalUiTemplateRuntimeForCharacter();
            chatHistory.value.forEach(msg => {
                if (msg.uiTemplateBlocks) delete msg.uiTemplateBlocks;
            });
            markUiTemplateStatus('idle', '待命');
        };

        const getUiTemplateRuntimeKey = (char = currentCharacter.value, branchId = activeStoryBranchId.value) => (
            getStoryBranchScopeId(char?.uuid, branchId)
        );

        const getUiTemplatesForRuntime = (char = currentCharacter.value) => [
            ...ensureGlobalUiTemplates(),
            ...(Array.isArray(char?.uiTemplates) ? char.uiTemplates : [])
        ];

        const saveGlobalUiTemplateRuntimeForCharacter = (
            char = currentCharacter.value,
            branchId = activeStoryBranchId.value
        ) => {
            const key = getUiTemplateRuntimeKey(char, branchId);
            if (!key) return;
            getUiTemplatesForRuntime(char).forEach(template => {
                if (!template.runtimeByCharacter || typeof template.runtimeByCharacter !== 'object') {
                    template.runtimeByCharacter = {};
                }
                template.runtimeByCharacter[key] = {
                    variableState: cloneUiObject(template.variableState || template.initialVariableState || {}),
                    changeLog: Array.isArray(template.changeLog) ? JSON.parse(JSON.stringify(template.changeLog)) : []
                };
            });
        };

        const loadGlobalUiTemplateRuntimeForCharacter = (char = currentCharacter.value) => {
            const key = getUiTemplateRuntimeKey(char);
            getUiTemplatesForRuntime(char).forEach(template => {
                const runtime = key && template.runtimeByCharacter ? template.runtimeByCharacter[key] : null;
                const legacyCharacterState = activeStoryBranchId.value === STORY_BRANCH_MAIN_ID && template.scope === 'character';
                template.variableState = cloneUiObject(runtime?.variableState
                    || (legacyCharacterState ? template.variableState : null)
                    || template.initialVariableState
                    || {});
                const changeLog = runtime?.changeLog || (legacyCharacterState ? template.changeLog : []);
                template.changeLog = Array.isArray(changeLog) ? JSON.parse(JSON.stringify(changeLog)) : [];
            });
            markUiTemplateStatus('idle', '待命');
        };

        const getCharacterFavoriteTime = (char) => {
            const time = Number(char?.favoriteAt || 0);
            return Number.isFinite(time) && time > 0 ? time : 0;
        };

        const isCharacterFavorite = (char) => getCharacterFavoriteTime(char) > 0;

        const filteredCharacters = computed(() => {
            let result = characters.value.map((char, originalIndex) => ({ char, originalIndex }));

            if (characterSearchQuery.value) {
                const query = characterSearchQuery.value.toLowerCase();
                result = result.filter(({ char }) =>
                    String(char.name || '').toLowerCase().includes(query) ||
                    String(char.description || '').toLowerCase().includes(query)
                );
            }

            // Favorites stay on top, with the most recently favorited first.
            result.sort((a, b) => {
                const favoriteDiff = getCharacterFavoriteTime(b.char) - getCharacterFavoriteTime(a.char);
                if (favoriteDiff !== 0) return favoriteDiff;
                const timeA = a.char.createdAt || 0;
                const timeB = b.char.createdAt || 0;
                if (timeB !== timeA) return timeB - timeA;
                // Fallback to UUID if timestamps are missing or identical
                return (b.char.uuid || '').localeCompare(a.char.uuid || '');
            });

            return result;
        });

        const displayedCharacters = computed(() => {
            return filteredCharacters.value.slice(0, characterDisplayLimit.value).map(({ char, originalIndex }) => ({
                originalIndex,
                uuid: char.uuid,
                name: char.name,
                avatar: char.avatar,
                favoriteAt: char.favoriteAt,
                worldInfoCount: getCharacterWICount(char),
                regexCount: getCharacterRegexCount(char)
            }));
        });

        const loadMoreCharacters = () => {
            characterDisplayLimit.value += 8;
        };

        const resetChatRenderWindow = () => {
            chatRenderLimit.value = CHAT_RENDER_INITIAL_LIMIT;
            isChatTopUnlockArmed = true;
        };

        const hiddenChatMessageCount = computed(() => Math.max(0, chatHistory.value.length - chatRenderLimit.value));

        const displayedChatMessages = computed(() => {
            const startIndex = Math.max(0, chatHistory.value.length - chatRenderLimit.value);
            return chatHistory.value.slice(startIndex).map((msg, offset) => ({
                msg,
                index: startIndex + offset
            }));
        });

        const getChatScrollAnchor = () => {
            const container = chatContainer.value;
            const elements = (messageElements.value || [])
                .filter(el => el && el.dataset && el.dataset.chatIndex)
                .sort((a, b) => Number(a.dataset.chatIndex) - Number(b.dataset.chatIndex));
            if (!container || elements.length === 0) return null;

            const containerTop = container.getBoundingClientRect().top;
            const anchorElement = elements.find(el => el.getBoundingClientRect().bottom >= containerTop + 8) || elements[0];

            return {
                index: anchorElement.dataset.chatIndex,
                topOffset: anchorElement.getBoundingClientRect().top - containerTop
            };
        };

        const restoreChatScrollAnchor = async (anchor, scrollSnapshot = null) => {
            const container = chatContainer.value;
            if (!container) return;

            await nextTick();

            const restoreByHeight = () => {
                if (!scrollSnapshot) return;
                container.scrollTop = scrollSnapshot.scrollTop + (container.scrollHeight - scrollSnapshot.scrollHeight);
            };

            if (!anchor) {
                restoreByHeight();
                return;
            }

            const anchorElement = container.querySelector(`[data-chat-index="${anchor.index}"]`);
            if (!anchorElement) {
                restoreByHeight();
                return;
            }

            const containerTop = container.getBoundingClientRect().top;
            const newTopOffset = anchorElement.getBoundingClientRect().top - containerTop;
            container.scrollTop += newTopOffset - anchor.topOffset;
        };

        const loadEarlierChatMessages = async (batchSize = CHAT_RENDER_BATCH_SIZE) => {
            if (hiddenChatMessageCount.value <= 0 || isLoadingEarlierChatMessages) return;
            isLoadingEarlierChatMessages = true;
            const anchor = getChatScrollAnchor();
            const container = chatContainer.value;
            const scrollSnapshot = container ? {
                scrollTop: container.scrollTop,
                scrollHeight: container.scrollHeight
            } : null;
            const previousStartIndex = Math.max(0, chatHistory.value.length - chatRenderLimit.value);
            const nextRenderLimit = Math.min(
                chatHistory.value.length,
                chatRenderLimit.value + batchSize
            );
            const nextStartIndex = Math.max(0, chatHistory.value.length - nextRenderLimit);

            for (let i = nextStartIndex; i < previousStartIndex; i++) {
                const message = chatHistory.value[i];
                if (!message || !['user', 'assistant'].includes(message.role)) continue;
                message.skipReveal = true;
                message.shouldAnimate = false;
            }

            chatRenderLimit.value = nextRenderLimit;

            await restoreChatScrollAnchor(anchor, scrollSnapshot);
            isLoadingEarlierChatMessages = false;
        };

        const handleChatScroll = () => {
            const container = chatContainer.value;
            // A pending scroll can arrive after v-show hid the chat. Its zero offset
            // is not a request to prepend history above the saved reading position.
            if (currentView.value !== 'chat' || !container?.clientHeight) return;
            measureChatEnd();
            if (hiddenChatMessageCount.value <= 0) return;
            if (container.scrollTop > 160) {
                isChatTopUnlockArmed = true;
                return;
            }
            if (isChatTopUnlockArmed && container.scrollTop <= 80) {
                isChatTopUnlockArmed = false;
                loadEarlierChatMessages();
            }
        };

        // Reset limit when search query changes
        watch(characterSearchQuery, () => {
            characterDisplayLimit.value = 8;
        });

        const conversationBodyLength = computed(() => getConversationBodyLength(chatHistory.value));
        // 楼层数只看条数，不必给每条回复跑文风过滤。
        const chatRoundStats = computed(() => ({
            floors: postprocessChatHistory(chatHistory.value, { includeSystem: false }).length
        }));
        const currentStoryBranch = computed(() => (
            storyBranches.value.find(branch => branch.id === activeStoryBranchId.value) || null
        ));
        const storyRouteMap = computed(() => createStoryRouteMap({
            branches: storyBranches.value,
            activeBranchId: activeStoryBranchId.value,
            selectedBranchId: selectedStoryBranchId.value,
            activeWordCount: conversationBodyLength.value,
            activeFloorCount: chatRoundStats.value.floors
        }));
        const selectedStoryRouteNode = computed(() => (
            storyRouteMap.value.nodes.find(node => node.id === selectedStoryBranchId.value)
            || null
        ));
        const selectedStoryRouteCanDelete = computed(() => (
            Boolean(selectedStoryRouteNode.value && selectedStoryRouteNode.value.id !== STORY_BRANCH_MAIN_ID)
        ));
        const startStoryRouteDrag = (event) => {
            if (event.pointerType === 'mouse' && event.button !== 0) return;
            const container = event.currentTarget;
            storyRouteDragState = {
                container,
                pointerId: event.pointerId,
                startX: event.clientX,
                startY: event.clientY,
                scrollLeft: container.scrollLeft,
                scrollTop: container.scrollTop,
                moved: false
            };
            if (!event.target?.closest?.('.story-route-node')) {
                container.setPointerCapture?.(event.pointerId);
            }
        };
        const moveStoryRouteDrag = (event) => {
            const state = storyRouteDragState;
            if (!state || state.pointerId !== event.pointerId) return;
            const container = state.container;
            const deltaX = event.clientX - state.startX;
            const deltaY = event.clientY - state.startY;
            if (!state.moved) {
                if (Math.hypot(deltaX, deltaY) < 4) return;
                state.moved = true;
                storyRouteMapDragging.value = true;
                container.setPointerCapture?.(event.pointerId);
            }
            container.scrollLeft = state.scrollLeft - deltaX;
            container.scrollTop = state.scrollTop - deltaY;
            event.preventDefault();
        };
        const endStoryRouteDrag = (event) => {
            const state = storyRouteDragState;
            if (!state || state.pointerId !== event.pointerId) return;
            storyRouteDragState = null;
            storyRouteMapDragging.value = false;
            if (state.container.hasPointerCapture?.(event.pointerId)) {
                state.container.releasePointerCapture(event.pointerId);
            }
            if (state.moved) {
                suppressStoryRouteNodeClick = true;
                setTimeout(() => { suppressStoryRouteNodeClick = false; }, 0);
            }
        };
        const handleStoryRouteNodeClick = (branchId) => {
            if (suppressStoryRouteNodeClick) return;
            selectStoryBranchNode(branchId);
        };

        const isSecondaryClassicMemory = (memory) => memory?.secondaryCompressed === true;
        const getClassicMemoryTurnRange = (memory) => {
            const fallbackTurn = Math.max(1, Number(memory?.turn) || 1);
            const start = Math.max(1, Number(memory?.turnStart) || fallbackTurn);
            const end = Math.max(start, Number(memory?.turnEnd) || fallbackTurn);
            return { start, end };
        };
        const getClassicSecondaryMemoryMarker = (memory) => {
            const range = getClassicMemoryTurnRange(memory);
            return `总结记忆 第 ${range.start}-${range.end} 轮`;
        };

        const buildClassicMemoryLookup = () => {
            const byAssistantId = new Map();
            const byTurn = new Map();
            const secondaryByAssistantId = new Map();
            const secondaryRanges = [];
            classicMemories.value.filter(memory => memory.enabled !== false && !memory.chantSource).forEach(memory => {
                if (isSecondaryClassicMemory(memory)) {
                    (memory.sourceAssistantIds || []).forEach(id => secondaryByAssistantId.set(id, memory));
                    secondaryRanges.push({
                        memory, ...getClassicMemoryTurnRange(memory),
                        turns: memory.sourceMemories?.length
                            ? new Set(memory.sourceMemories.map(source => Number(source.turn)))
                            : null
                    });
                    return;
                }
                (memory.sourceAssistantIds || []).forEach(id => byAssistantId.set(id, memory));
                if (memory.turn > 0 && !byTurn.has(memory.turn)) byTurn.set(memory.turn, memory);
            });
            return { byAssistantId, byTurn, secondaryByAssistantId, secondaryRanges };
        };

        const findClassicMemoryForTurn = (turnInfo, lookup) => {
            const sourceIds = (turnInfo.assistant?._sourceIndexes || [])
                .map(index => chatHistory.value[index]?.id)
                .filter(Boolean);
            return sourceIds.map(id => lookup.byAssistantId.get(id)).find(Boolean)
                || lookup.byTurn.get(turnInfo.turn);
        };

        const findSecondaryClassicMemoryForTurn = (turnInfo, lookup) => {
            const sourceIds = (turnInfo.assistant?._sourceIndexes || [])
                .map(index => chatHistory.value[index]?.id)
                .filter(Boolean);
            return sourceIds.map(id => lookup.secondaryByAssistantId.get(id)).find(Boolean)
                || lookup.secondaryRanges.find(range => range.turns
                    ? range.turns.has(turnInfo.turn)
                    : turnInfo.turn >= range.start && turnInfo.turn <= range.end)?.memory;
        };

        const summaryCompressedBodyLength = computed(() => {
            let predictedLength = conversationBodyLength.value;
            if (!memorySettings.enabled
                || classicMemories.value.length === 0) return predictedLength;

            const messages = getPostprocessedChatMessages(chatHistory.value, { includeSystem: false });
            const candidateCount = Math.max(0, messages.length - memorySettings.summaryKeepFloors);
            if (candidateCount === 0) return predictedLength;

            const lookup = buildClassicMemoryLookup();
            const snapshot = buildConversationTurnSnapshot(messages, { alreadyPostprocessed: true });
            const eligibleTurns = snapshot.turns.filter(turnInfo => turnInfo.messageIndexes[1] < candidateCount);
            const getRoleLength = (turnInfo, role) => {
                const sourceMessages = (turnInfo[role]?._sourceIndexes || [])
                    .map(index => chatHistory.value[index])
                    .filter(message => message?.role === role);
                const originalMessages = sourceMessages.length > 0 ? sourceMessages : [turnInfo[role]];
                return originalMessages.reduce(
                    (total, message) => total + parseCot(message?.content || '').main.length,
                    0
                );
            };
            const secondaryGroups = new Map();
            eligibleTurns.forEach(turnInfo => {
                const memory = findSecondaryClassicMemoryForTurn(turnInfo, lookup);
                if (!memory) return;
                if (!secondaryGroups.has(memory.id)) secondaryGroups.set(memory.id, { memory, turns: [] });
                secondaryGroups.get(memory.id).turns.push(turnInfo);
            });
            const secondaryTurnSet = new Set();
            secondaryGroups.forEach(({ memory, turns }) => {
                const originalLength = turns.reduce(
                    (total, turnInfo) => total + getRoleLength(turnInfo, 'user') + getRoleLength(turnInfo, 'assistant'),
                    0
                );
                predictedLength += getClassicSecondaryMemoryMarker(memory).length
                    + parseCot(memory.summary || '').main.length
                    - originalLength;
                turns.forEach(turnInfo => secondaryTurnSet.add(turnInfo.turn));
            });

            eligibleTurns.forEach(turnInfo => {
                if (secondaryTurnSet.has(turnInfo.turn)) return;
                const memory = findClassicMemoryForTurn(turnInfo, lookup);
                if (!memory?.summary) return;
                const originalLength = getRoleLength(turnInfo, 'assistant');
                predictedLength += parseCot(memory.summary).main.length - originalLength;
            });
            return Math.max(0, predictedLength);
        });
        const summaryCompressionRate = computed(() => {
            const floorCount = postprocessChatHistory(chatHistory.value, { includeSystem: false }).length;
            if (floorCount <= memorySettings.summaryKeepFloors) return null;
            return conversationBodyLength.value > 0
                ? Math.max(0, Math.round((1 - summaryCompressedBodyLength.value / conversationBodyLength.value) * 100))
                : 0;
        });

        // Chat, summary and analysis models must write text, so embedding models are left out of their lists, and one
        // already saved as the summary or analysis model (picked earlier, or brought in with old settings) is cleared.
        const isEmbeddingModelId = id => /embedding/i.test(String(id || ''));
        const selectableModels = computed(() => ['quickModels', 'memoryClassicModel', 'uiTemplateModel'].includes(modelSelectionTarget.value)
            ? availableModels.value.filter(model => !isEmbeddingModelId(model.id))
            : availableModels.value);
        watch(() => [memorySettings.classicModel, settings.uiTemplateModel], ([classicModel, analysisModel]) => {
            if (isEmbeddingModelId(classicModel)) memorySettings.classicModel = '';
            if (isEmbeddingModelId(analysisModel)) settings.uiTemplateModel = '';
        }, { immediate: true });

        const modelTags = computed(() => {
            const counts = { all: selectableModels.value.length, other: 0 };
            const tags = new Set();

            selectableModels.value.forEach(m => {
                const id = m.id.toLowerCase();
                let found = false;
                for (const family of popularModelFamilies) {
                    if (id.includes(family)) {
                        tags.add(family);
                        counts[family] = (counts[family] || 0) + 1;
                        found = true;
                        break;
                    }
                }
                if (!found) {
                    counts.other++;
                }
            });
            const result = [{ name: 'all', count: counts.all }];
            Array.from(tags).sort().forEach(t => result.push({ name: t, count: counts[t] }));
            if (counts.other > 0) result.push({ name: 'other', count: counts.other });
            return result;
        });

        const filteredModels = computed(() => {
            let result = selectableModels.value;

            if (activeModelTag.value && activeModelTag.value !== 'all') {
                if (activeModelTag.value === 'other') {
                    result = result.filter(m => {
                        const id = m.id.toLowerCase();
                        return !popularModelFamilies.some(family => id.includes(family));
                    });
                } else {
                    result = result.filter(m => m.id.toLowerCase().includes(activeModelTag.value));
                }
            }

            const searchQuery = modelSelectionTarget.value === 'memoryEmbeddingModel' ? 'embedding' : modelSearchQuery.value;
            if (searchQuery) {
                const query = searchQuery.toLowerCase();
                result = result.filter(m => m.id.toLowerCase().includes(query));
            }

            return [...result].sort((a, b) => a.id.localeCompare(b.id));
        });

        const getCharacterWICount = (char) => {
            if (!char.worldInfo) return 0;
            return char.worldInfo.reduce((count, entry) => (
                count + (systemWorldInfoNames.includes(entry.comment) ? 0 : 1)
            ), 0);
        };

        const getCharacterRegexCount = (char) => {
            if (!char.regexScripts) return 0;
            return char.regexScripts.reduce((count, script) => (
                count + (systemRegexNames.includes(script.name || script.scriptName) ? 0 : 1)
            ), 0);
        };

        // --- Methods ---

        // Toast Notification
        const showToast = (message, type = 'info', duration = 2000) => {
            const id = `${Date.now()}-${toastIdSeed++}`;
            toasts.value.push({ id, message, type, icon: getToastIcon(message, type) });
            setTimeout(() => {
                toasts.value = toasts.value.filter(t => t.id !== id);
            }, duration);
        };

        // Confirmation Dialog
        const yieldToUi = () => new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve, 0)));

        const confirmAction = (message, callback) => {
            confirmMessage.value = message;
            confirmCallback.value = callback;
            showConfirmModal.value = true;
        };

        const runConfirmCallback = async (callback) => {
            try {
                await yieldToUi();
                await callback();
            } catch (error) {
                console.error('Confirm action failed:', error);
                showToast(error?.message || '操作失败', 'error');
            }
        };

        const handleConfirm = () => {
            const callback = confirmCallback.value;
            showConfirmModal.value = false;
            confirmCallback.value = null;
            document.activeElement?.blur?.();
            if (callback) runConfirmCallback(callback);
        };

        const handleCancel = () => {
            showConfirmModal.value = false;
            confirmCallback.value = null;
            document.activeElement?.blur?.();
        };

        // Regex Processing
        // 辅助函数：当自动生图关闭时，只从发送给模型的上下文里移除可生图替换的内容
        const stripDisabledImageGenContext = (text) => {
            if (!text) return text;
            if (isAutoImageGenEnabled.value) return text; // 生图开启时保留
            return String(text)
                .replace(/<image\b[^>]*>[\s\S]*?<\/image>/gi, '')
                .replace(getImageTagRegex(), '')
                .replace(/[ \t]+\n/g, '\n')
                .replace(/\n{3,}/g, '\n\n')
                .trim();
        };
        // 先确认能匹配再替换：全局替换不论命中与否都会先解析整段替换文本，
        // 卡里几百 KB 的界面模板会在每条消息的每个片段上被重复解析。
        const replaceMatched = (text, re, replacement) => {
            re.lastIndex = 0;
            const matched = re.test(text);
            re.lastIndex = 0;
            return matched ? text.replace(re, replacement) : text;
        };
        const processRegex = (text, options = {}) => {
            if (!text) return '';
            // options: { isDisplay, isPrompt, role, depth }
            const { isDisplay = false, isPrompt = false, role = null, depth = 0 } = options;
            let result = replaceUserNamePlaceholder(text);
            if (role === 'system') return result;
            const orderedScripts = [...regexScripts.value].sort((a, b) => {
                const aIsImageGen = (a.name || a.scriptName) === 'NAI画图正则';
                const bIsImageGen = (b.name || b.scriptName) === 'NAI画图正则';
                return aIsImageGen === bIsImageGen ? 0 : (aIsImageGen ? 1 : -1);
            });

            orderedScripts.forEach(script => {
                // 明确检查 enabled 字段：只有显式设置为 false 才跳过
                if (script.enabled === false) return;

                // Placement Check (1=User, 2=AI)
                // 如果 placement 未定义，默认为全部生效 (兼容旧数据)
                const placement = script.placement || [1, 2];
                if (role === 'user' && !placement.includes(1)) return;
                if (role === 'assistant' && !placement.includes(2)) return;

                // Mode Check
                const userOnly = script.markdownOnly || (!script.markdownOnly && !script.promptOnly);
                if (isDisplay && script.promptOnly) return; // 显示模式下，跳过仅AI可见的正则
                if (isPrompt && userOnly) return; // 发送给AI前，跳过仅用户可见的正则；两项都没勾也按仅用户可见处理

                // Depth Check
                if (script.minDepth !== null && script.minDepth !== undefined && depth < script.minDepth) return;
                if (script.maxDepth !== null && script.maxDepth !== undefined && depth > script.maxDepth) return;

                try {
                    // 兼容外部正则字段：findRegex/regex, replaceString/replacement
                    let regexPattern = script.regex || script.findRegex;
                    let flags = script.flags || script.regexFlags || 'g';
                    const replacement = script.hasOwnProperty('replacement')
                        ? script.replacement
                        : (script.replaceString || '');

                    if (!regexPattern) return;
                    const isImageGenScript = (script.name || script.scriptName) === 'NAI画图正则';

                    // 解析 /pattern/flags 格式
                    if (regexPattern.startsWith('/') && regexPattern.lastIndexOf('/') > 0) {
                        const lastSlash = regexPattern.lastIndexOf('/');
                        const potentialFlags = regexPattern.substring(lastSlash + 1);
                        // 简单的 flags 验证
                        if (/^[gimsuy]*$/.test(potentialFlags)) {
                            flags = potentialFlags;
                            regexPattern = regexPattern.substring(1, lastSlash);
                        }
                    }

                    ({ pattern: regexPattern, flags } = cardUtils.normalizeRegexModifiers(regexPattern, flags));
                    const re = isImageGenScript
                        ? getImageTagRegex()
                        : new RegExp(regexPattern, flags);

                    // 普通正则保护 HTML/代码；明确匹配标签或代码围栏的规则仍直接执行。
                    if (!/[<>]/.test(regexPattern) && !regexPattern.includes('```')) {
                        const wholeMatch = re.exec(result);
                        re.lastIndex = 0;
                        const wrapped = wholeMatch?.[0] === result ? result.replace(re, replacement) : null;
                        re.lastIndex = 0;
                        // 完整保留原文的整条包裹只执行一次，避免给面板内每段文字重复套壳。
                        result = wrapped !== null && wrapped.includes(result)
                            ? wrapped
                            : cardUtils.transformUnprotectedText(result, part => replaceMatched(part, re, replacement));
                    } else {
                        result = replaceMatched(result, re, replacement);
                    }

                } catch (e) {
                    console.error(`Regex error in script "${script.name || 'Unnamed'}":`, e.message);
                }
            });
            return role === 'assistant' ? filterBlockedStyleText(result) : result;
        };
        // 记忆编号对应的轮次（单轮 3，合并总结 1-5），正文角标和判断依据弹窗都显示轮次。
        const memoryCitationLabels = computed(() => new Map(flattenClassicMemories(classicMemories.value)
            .filter(memory => Number.isInteger(memory.no))
            .map(memory => {
                const range = getClassicMemoryTurnRange(memory);
                return [memory.no, range.start === range.end ? String(range.start) : `${range.start}-${range.end}`];
            })));
        const memoryCitationVersion = computed(() => [...memoryCitationLabels.value].map(entry => entry.join(':')).join(','));
        const {
            clearCaches: clearMessageRenderCaches,
            contentUsesHtmlFrame,
            decorateMemoryCitations,
            refreshMemoryCitationLabels,
            renderMarkdown
        } = createMessageRenderer({
            processRegex,
            replaceUserPlaceholder: replaceUserNamePlaceholder,
            createExecutableHtmlIframe,
            marked,
            DOMPurify,
            getMemoryCitationLabel: no => memoryCitationLabels.value.get(no),
            getMemoryCitationVersion: () => memoryCitationVersion.value
        });
        watch(() => [settings.styleFilterEnabled, regexScripts.value, user.name], () => {
            clearMessageRenderCaches();
        }, { deep: true });

        watch(() => [settings.showMemoryCitations, memoryCitationVersion.value], () => {
            // Refresh decoration in place; card inputs and scripts keep their current state.
            document.querySelectorAll('iframe.executable-html-frame').forEach(frame => {
                try {
                    const doc = frame.contentDocument;
                    const style = doc?.querySelector('style[data-memory-citation-style]');
                    if (style) {
                        style.textContent = window.RPHubMemoryCitations.frameStyle();
                        refreshMemoryCitationLabels(doc);
                    }
                } catch (_) { /* A card may have navigated away from its original document. */ }
            });
        }, { flush: 'post' });

        const messageUsesHtmlFrame = (msg) => {
            if (!msg || !msg.content) return false;
            if (msg.isTriggered) return msg.showRaw && contentUsesHtmlFrame(msg.content, msg.role);
            const parsed = parseCot(msg.content);
            return contentUsesHtmlFrame(parsed.main || msg.content, msg.role);
        };

        const messageHasUiTemplateBlocks = (msg) => {
            const blocks = msg?.uiTemplateBlocks;
            if (!blocks) return false;
            return (Array.isArray(blocks.top) && blocks.top.length > 0)
                || (Array.isArray(blocks.bottom) && blocks.bottom.length > 0);
        };

        const messageHasPendingUiTemplate = (msg) => (
            !!msg
            && uiTemplateUpdateStatus.state === 'running'
            && uiTemplateUpdateStatus.targetMessageId === msg.id
            && activeUiTemplates.value.length > 0
        );

        const messageUsesWideLayout = (msg) => {
            if (!msg) return false;
            return !!(
                msg.reasoning
                || parseCot(msg.content || '').cot
                || (Array.isArray(msg.toolCalls) && msg.toolCalls.length > 0)
                || messageUsesHtmlFrame(msg)
                || messageHasUiTemplateBlocks(msg)
                || messageHasPendingUiTemplate(msg)
            );
        };

        const collapseNativeReasoning = (message) => {
            if (message && message.role === 'assistant' && typeof message.reasoning === 'string' && message.reasoning.trim()) {
                if (message.isReasoningUserToggled || message.isReasoningAutoCollapsed) return;
                message.isReasoningOpen = false;
                message.isReasoningAutoCollapsed = true;
            }
        };

        const appendAssistantResponseError = (message, errorMessage) => {
            message.responseError = [
                message.responseError,
                String(errorMessage || '生成失败')
            ].filter(Boolean).join('\n\n');
            message.shouldAnimate = false;
            collapseNativeReasoning(message);
        };

        const collapseActiveNativeReasoning = () => {
            collapseNativeReasoning(chatHistory.value[chatHistory.value.length - 1]);
        };

        // A profile belongs to one provider configuration generation. Endpoint and
        // key are compared in memory only. Changing either invalidates that
        // provider's saved limits; switching slots/providers keeps their profiles.
        const capacityRoutes = new Map();
        const capacityRevision = ref(0);
        let availableModelsRoute=null, lastSavedChannel=null;
        const capacitySaving = ref(false);
        const capacityDraft = reactive({kind:'input',value:''});
        const capacityStatus = ref('');
        const capacityProfiles = () => Array.isArray(settings.recallChannelLimits) ? settings.recallChannelLimits : [];
        const profileFor = provider => capacityProfiles().find(p=>p && p.provider===provider);
        const manualFor = (provider,model) => {
            const records=profileFor(provider)?.models;
            return Array.isArray(records) ? records.find(m=>m?.id===model && ['input','total'].includes(m.kind) &&
                Number.isSafeInteger(m.value) && m.value>0) : undefined;
        };
        const capacityEndpoint = url => buildApiEndpoint(url, 'chat/completions');
        const configuredCapacityEndpoint=(record,provider)=>capacityEndpoint(
            provider===record.apiProviderId ? record.apiUrl :
            isCustomApiProviderId(provider) ? record.customApiUrl : getApiProviderById(provider)?.apiUrl);
        const configuredCapacityKey=(record,provider)=>String(
            (provider===record.apiProviderId ? record.apiKey : record.apiProviderKeys?.[provider]) || '').trim();
        const channelFields=['apiProviderId','apiUrl','apiKey','customApiUrl','apiProviderKeys'];
        // Exact route configuration last read or committed in this tab. The
        // comparison stays in memory, including keys. Nothing is hashed or logged.
        function channelIdentity(record={}){
            record=record || {};
            const keys=record.apiProviderKeys || {};
            return JSON.stringify([record.apiProviderId,record.apiUrl,record.apiKey,record.customApiUrl,
                Object.keys(keys).sort().map(provider=>[provider,keys[provider]])]);
        }
        async function saveGeneralSettingsNow(){
            const previous=settings.recallChannelLimits;
            let wroteOwnChannel=true;
            const preserveChannel=(prior,next)=>{
                if(channelIdentity(prior)===lastSavedChannel || channelIdentity(prior)===channelIdentity(next))return;
                // A competing window saved its channel first. Ordinary preference
                // changes still save, without reverting that window's configuration.
                wroteOwnChannel=false;
                for(const field of channelFields){
                    if(Object.hasOwn(prior,field))next[field]=prior[field];
                    else delete next[field];
                }
            };
            const committed=await RPHubStorage.saveGeneralSettings(settings,preserveChannel,(provider,prior,next)=>
                configuredCapacityEndpoint(prior,provider)===configuredCapacityEndpoint(next,provider) &&
                configuredCapacityKey(prior,provider)===configuredCapacityKey(next,provider));
            if(!committed)return false;
            if(!wroteOwnChannel)return true;
            lastSavedChannel=channelIdentity(committed);
            const actual=committed.recallChannelLimits;
            if(actual && previous===settings.recallChannelLimits && JSON.stringify(previous)!==JSON.stringify(actual)){
                const manual=manualFor(settings.apiProviderId,settings.model);
                const clean=capacityDraft.value===String(manual?.value ?? '') && capacityDraft.kind===(manual?.kind || 'input');
                settings.recallChannelLimits=actual;
                if(clean)resetCapacityDraft();
            }
            return true;
        }
        const makeCapacityRoute = (provider,endpoint,key) => ({
            provider,endpoint,key,scope:profileFor(provider)?.scope || generateUUID(),metadata:new Map(),metadataAt:0,samples:new Map(),generation:0
        });
        function restoreCapacityBindings() {
            capacityRoutes.clear();
            for(const profile of capacityProfiles()){
                if(!profile || !Array.isArray(profile.models))continue;
                const provider=profile.provider;
                const url=provider===settings.apiProviderId ? settings.apiUrl
                    : isCustomApiProviderId(provider) ? settings.customApiUrl : getApiProviderById(provider)?.apiUrl;
                if(url)capacityRoutes.set(provider,makeCapacityRoute(provider,capacityEndpoint(url),String(settings.apiProviderKeys?.[provider]||'').trim()));
            }
        }
        function getCapacityRoute(){
            const provider=settings.apiProviderId, endpoint=capacityEndpoint(settings.apiUrl), key=String(settings.apiKey || '').trim();
            const previous=capacityRoutes.get(provider);
            if(previous?.endpoint===endpoint && previous.key===key)return previous;
            if(previous && profileFor(provider))settings.recallChannelLimits=capacityProfiles().filter(p=>p?.provider!==provider);
            const route=makeCapacityRoute(provider,endpoint,key);
            capacityRoutes.set(provider,route);
            return route;
        }
        const routeIsCurrent = route => route.provider===settings.apiProviderId && route.endpoint===capacityEndpoint(settings.apiUrl) &&
            route.key===String(settings.apiKey || '').trim() && capacityRoutes.get(route.provider)===route;
        function declaredFor(route,model){
            const age=Date.now()-route.metadataAt;
            return age>=0 && age<86400000 ? route.metadata.get(model) : undefined;
        }
        watch(currentView,view=>{if(view==='models')capacityRevision.value++;});
        function getRecallCapacity(model=settings.model){
            const route=getCapacityRoute();
            let observations=route.samples.get(model);
            if(!observations){observations=[];route.samples.set(model,observations);}
            const manual=manualFor(route.provider,model), declared=declaredFor(route,model);
            const sameLimits=()=>{
                const updated=manualFor(route.provider,model), limits=declaredFor(route,model);
                return manual?.kind===updated?.kind && manual?.value===updated?.value &&
                    (declared?.input ?? null)===(limits?.input ?? null) && (declared?.total ?? null)===(limits?.total ?? null);
            };
            return RPHubChannelCapacity.makeSession({manual,declared,observations,
                current:()=>routeIsCurrent(route) && settings.model===model &&
                    sameLimits()});
        }
        const capacityDisplay=computed(()=>{
            void capacityRevision.value;
            const route=getCapacityRoute(), declared=declaredFor(route,settings.model), manual=manualFor(route.provider,settings.model);
            const values=[];
            if(declared?.input)values.push('通道最大输入 '+declared.input.toLocaleString());
            if(declared?.total)values.push('通道总窗口 '+declared.total.toLocaleString());
            if(manual)values.push('手动'+(manual.kind==='input'?'最大输入 ':'总窗口 ')+manual.value.toLocaleString());
            return {text:values.join(' · ') || '通道尚未提供容量。长对话可在这里填写服务商给出的数值。',hasManual:!!manual};
        });
        function resetCapacityDraft(){
            const route=getCapacityRoute(), m=manualFor(route.provider,settings.model);
            capacityDraft.kind=m?.kind==='total'?'total':'input';
            capacityDraft.value=m ? String(m.value):'';
            capacityStatus.value='';
        }
        watch(()=>[settings.model,settings.apiProviderId,settings.apiUrl,settings.apiKey],()=>{
            if(!_initComplete)return;
            if(availableModelsRoute && !routeIsCurrent(availableModelsRoute)){
                availableModels.value=[];
                availableModelsRoute=null;
            }
            resetCapacityDraft();
        });
        async function storeChannelCapacity(clear=false){
            if(capacitySaving.value || !_initComplete)return false;
            const model=settings.model, route=getCapacityRoute(), value=Number(capacityDraft.value);
            if(!model || !settings.apiUrl || !route.key){
                capacityStatus.value='请先配置当前聊天模型、API 地址及密钥。';return false;
            }
            if(!clear && (!/^\d+$/.test(String(capacityDraft.value).trim()) || !Number.isSafeInteger(value) || value<1)){
                capacityStatus.value='请输入大于零的整数，单位为 tokens。';return false;
            }
            const kind=capacityDraft.kind==='total'?'total':'input', expected=manualFor(route.provider,model);
            const routeMismatch=()=>Object.assign(Error('通道已变动。'),{code:'CAPACITY_ROUTE_CHANGED'});
            let ownsChannel=false;
            const apply=(saved={})=>{
                if(!routeIsCurrent(route) || settings.model!==model)throw routeMismatch();
                const provider=route.provider;
                ownsChannel=channelIdentity(saved)===lastSavedChannel;
                const savedProvider=saved.apiProviderId || getApiProviderByUrl(saved.apiUrl)?.id || 'custom';
                const matching=savedProvider===provider && capacityEndpoint(saved.apiUrl)===route.endpoint &&
                    String(saved.apiKey || '').trim()===route.key &&
                    (!saved.apiProviderKeys?.[provider] || String(saved.apiProviderKeys[provider]).trim()===route.key);
                let next=saved,profiles=Array.isArray(saved.recallChannelLimits)?saved.recallChannelLimits:[];
                if(!matching){
                    // Commit this tab's unsaved channel and capacity atomically.
                    // An intervening channel edit in another tab wins.
                    if(!ownsChannel)throw routeMismatch();
                    next={...saved,apiProviderId:provider,apiUrl:settings.apiUrl,apiKey:settings.apiKey,
                        apiProviderKeys:{...saved.apiProviderKeys,[provider]:settings.apiKey}};
                    if(isCustomApiProviderId(provider))next.customApiUrl=settings.apiUrl;
                    if(configuredCapacityEndpoint(saved,provider)!==route.endpoint || configuredCapacityKey(saved,provider)!==route.key)
                        profiles=profiles.filter(p=>p?.provider!==provider);
                }
                const profile=profiles.find(p=>p?.provider===provider);
                const localScope=profileFor(provider)?.scope;
                if(localScope && profile?.scope && localScope!==profile.scope)throw routeMismatch();
                const models=Array.isArray(profile?.models)?profile.models:[];
                const latest=models.find(m=>m?.id===model);
                if(latest?.kind!==expected?.kind || latest?.value!==expected?.value)
                    throw Object.assign(Error('此模型的容量已在其他窗口修改。'),{code:'CAPACITY_CONFLICT'});
                const edited=models.filter(m=>m?.id!==model);
                if(!clear)edited.push({id:model,kind,value});
                const result=profiles.filter(p=>p?.provider!==provider);
                if(edited.length)result.push({provider,scope:profile?.scope || route.scope,models:edited});
                return {...next,recallChannelLimits:result};
            };
            capacitySaving.value=true;
            try{
                const committed=await RPHubStorage.updateRecallChannelLimits(apply);
                if(ownsChannel)lastSavedChannel=channelIdentity(committed);
                if(routeIsCurrent(route)){
                    settings.recallChannelLimits=committed.recallChannelLimits;
                    if(settings.model===model){
                        resetCapacityDraft();
                        capacityStatus.value=clear?'已清除当前模型的手动容量。':'当前模型的容量已保存。';
                    }
                }
                return true;
            }catch(error){
                if(error.code==='CAPACITY_ROUTE_CHANGED' || error.code==='CAPACITY_CONFLICT'){
                    capacityStatus.value='通道或容量已变动。请重新打开应用核对当前配置后再保存。';
                }else capacityStatus.value='容量未能保存，原配置已保留。';
                return false;
            }finally{capacitySaving.value=false;}
        }
        const saveChannelCapacity=()=>storeChannelCapacity();
        const clearChannelCapacity=()=>storeChannelCapacity(true);

        // API & Models
        const fetchModels = async (isManual = false) => {
            const apiKey = String(settings.apiKey || '').trim();
            if (!apiKey) {
                if (isManual) showToast('请先填写当前 API 预设的 Key', 'info');
                return;
            }
            const route=getCapacityRoute(), generation=++route.generation;
            try {
                if (isManual) showToast('正在获取模型列表...', 'info');
                const url = buildApiEndpoint(settings.apiUrl, 'models');
                const data = await requestJson({ url, apiKey });
                if(!routeIsCurrent(route) || route.generation!==generation)return;
                availableModelsRoute=route;
                availableModels.value = Array.isArray(data.data)?data.data:[];
                const metadata=new Map(), duplicateIds=new Set();
                for(const entry of availableModels.value){
                    if(typeof entry?.id!=='string')continue;
                    if(metadata.has(entry.id))duplicateIds.add(entry.id);
                    metadata.set(entry.id,RPHubChannelCapacity.declaration(entry));
                }
                duplicateIds.forEach(id=>metadata.delete(id));
                for(const [model,samples] of route.samples){
                    const old=declaredFor(route,model), next=metadata.get(model);
                    if((old?.input??null)!==(next?.input??null) || (old?.total??null)!==(next?.total??null))samples.length=0;
                }
                route.metadata=metadata;
                route.metadataAt=Date.now();
                capacityRevision.value++;
                if (isManual) showToast(`成功获取 ${availableModels.value.length} 个模型`, 'success');
            } catch (error) {
                console.error(error);
                if(routeIsCurrent(route) && route.generation===generation){
                    route.metadata.clear();
                    capacityRevision.value++;
                    showToast('获取模型失败: ' + error.message, 'error');
                }
            }
        };

        const openModelSelector = (target) => {
            modelSelectionTarget.value = target;
            if (target === 'memoryEmbeddingModel') {
                modelSearchQuery.value = 'embedding';
                activeModelTag.value = 'all';
            } else if (modelSearchQuery.value === 'embedding') {
                modelSearchQuery.value = '';
            }
            showModelSelector.value = true;
        };

        const selectQuickModels = (models) => {
            const previousModel = settings.model;
            const [qualityModel, balancedModel, fastModel] = models;
            settings.qualityModel = qualityModel || '';
            settings.balancedModel = balancedModel || '';
            settings.fastModel = fastModel || '';
            const activeSlot = chatModelSlots.value.find(slot => slot.mode === currentModelMode.value && slot.model)
                || chatModelSlots.value.find(slot => slot.model);
            if (activeSlot) {
                currentModelMode.value = activeSlot.mode;
                settings.model = activeSlot.model;
            } else {
                settings.model = previousModel;
            }
        };

        const selectModel = (modelId) => {
            if (modelSelectionTarget.value === 'memoryEmbeddingModel') {
                memorySettings.embeddingModel = modelId;
                showModelSelector.value = false;
                return;
            }
            if (modelSelectionTarget.value === 'memoryClassicModel') {
                memorySettings.classicModel = modelId;
                showModelSelector.value = false;
                return;
            }

            settings[modelSelectionTarget.value] = modelId;

            if (
                (modelSelectionTarget.value === 'qualityModel' && currentModelMode.value === 'quality') ||
                (modelSelectionTarget.value === 'balancedModel' && currentModelMode.value === 'balanced') ||
                (modelSelectionTarget.value === 'fastModel' && currentModelMode.value === 'fast')
            ) {
                settings.model = modelId;
            }

            showModelSelector.value = false;
        };

        const checkConnectionStatus = async (status, latency, label, request) => {
            status.value = 'checking';
            const controller = new AbortController();
            const timeoutId = setTimeout(() => controller.abort(), 10000);
            const startTime = performance.now();
            try {
                await request(controller.signal);
                status.value = 'connected';
                latency.value = Math.round(performance.now() - startTime);
            } catch (error) {
                console.warn(`${label} Status Check Failed:`, error);
                status.value = 'error';
            } finally {
                clearTimeout(timeoutId);
            }
        };

        const checkApiStatus = async () => {
            if (!settings.apiUrl || !settings.apiKey) {
                apiStatus.value = 'error';
                return;
            }
            await checkConnectionStatus(apiStatus, apiLatency, 'API', signal => (
                requestJson({ url: buildApiEndpoint(settings.apiUrl, 'models'), apiKey: settings.apiKey, signal })
            ));
        };

        const checkImageGenStatus = async () => {
            await checkConnectionStatus(imageGenStatus, imageGenLatency, 'Image API', signal => (
                fetch(IMAGE_GEN_BASE_URL, {
                    method: 'HEAD',
                    mode: 'no-cors',
                    signal
                })
            ));
        };

        const checkAllStatuses = () => {
            checkApiStatus();
            checkImageGenStatus();
            fetchQuota();
        };

        const createAbortReason = (message = 'Operation aborted') => new DOMException(message, 'AbortError');
        const abortSafely = (controller, message) => {
            if (!controller || controller.signal.aborted) return;
            controller.abort(createAbortReason(message));
        };

        // Chat Logic
        const markActiveToolInlineWorkCancelled = () => {
            let changed = false;
            chatHistory.value.forEach(msg => {
                if (!msg || msg.role !== 'assistant' || !Array.isArray(msg.toolCalls)) return;
                msg.toolCalls.forEach(toolCall => {
                    if (!toolCall || !['receiving', 'queued', 'running', 'continuing'].includes(toolCall.status)) return;
                    toolCall.status = 'error';
                    toolCall.error = '生成已中止';
                    toolCall.resultText = toolCall.resultText || toolCall.error;
                    changed = true;
                });
            });
            if (changed) {
                activeToolContinuationMessageId.value = null;
                activeToolContinuationToolCallId.value = null;
                activeToolContinuationHasResponse.value = false;
                activeToolHandoffPending.value = false;
                activeToolContinuationPending.value = false;
                saveChatHistoryNow();
            }
        };

        const stopGeneration = () => {
            abortUiTemplateUpdate();
            abortSafely(abortController.value, 'Generation cancelled by user');
            abortSafely(activeToolQueueAbortController, 'Generation cancelled by user');
            if (hasActiveToolInlineWork.value) {
                markActiveToolInlineWorkCancelled();
            }
        };

        const waitForConversationIdle = async (timeoutMs = 3000) => {
            const startedAt = Date.now();
            while (isConversationBusy.value && Date.now() - startedAt < timeoutMs) {
                await new Promise(resolve => setTimeout(resolve, 50));
            }
            return !isConversationBusy.value;
        };

        const MAX_CHAT_IMAGES = 3;
        const getMessageImages = (message) => {
            if (message?.role !== 'user') return [];
            const sources = Array.isArray(message._sourceIndexes)
                ? message._sourceIndexes.map(index => chatHistory.value[index])
                : [message];
            return sources.flatMap(source => source?.worldDiscussion ? [] : source?.imageAttachments || []);
        };
        const appendMessageImageDescriptions = (message, content) => {
            const descriptions = getMessageImages(message).map((image, index) =>
                `图片 ${index + 1}：${image.description?.trim() || '用户上传的图片'}`
            );
            return [String(content || '').trim(), ...descriptions].filter(Boolean).join('\n\n');
        };
        const buildChatMessageContent = (message, content) =>
            window.RPHubUtils.chatImageContent(content, getMessageImages(message));
        const clearPendingChatImages = () => {
            chatImageSelectionEpoch++;
            pendingChatImages.value = [];
        };
        const clearPendingCardInteraction = () => {
            pendingCardInteraction.value = '';
        };
        const removePendingChatImage = (id) => {
            pendingChatImages.value = pendingChatImages.value.filter(image => image.id !== id);
        };
        const requestChatImageSelection = (input) => {
            if (pendingChatImages.value.length + pendingChatImageReadCount.value >= MAX_CHAT_IMAGES) {
                showToast(`单次最多上传 ${MAX_CHAT_IMAGES} 张图片`, 'warning');
                return;
            }
            if(globalThis.ChantLab?.owner()===currentCharacter.value?.uuid&&activeStoryBranchId.value==='main'&&globalThis.ShoreAssets){
                // Keep the OS picker inside a user gesture. No permission is granted by selecting an image.
                const d=document.createElement('dialog');d.className='chant-select';
                d.innerHTML='<header><button>取消</button><strong>选择图片</strong><button>相册</button></header><section><div class="chant-shelf"></div></section>';
                document.body.append(d);d.onclose=()=>d.remove();d.querySelector('button').onclick=()=>d.close();
                d.querySelector('button:last-child').onclick=()=>{d.close();input?.click()};
                d.showModal();
                ShoreAssets.load().then(()=>{
                  if(!d.open)return;
                  const box=d.querySelector('.chant-shelf');
                  for(const a of ShoreAssets.library()){
                    const b=document.createElement('button'),img=document.createElement('img'),url=URL.createObjectURL(a.blob);
                    d.addEventListener('close',()=>URL.revokeObjectURL(url),{once:true});
                    img.src=url;b.append(img,a.label);
                    b.onclick=()=>{d.close();handleChatImageSelection({target:{files:[a.blob]}})};
                    box.append(b);
                  }
                  if(!box.children.length)d.querySelector('section').textContent='从相册选择一张图片吧。';
                }).catch(()=>{d.querySelector('section').textContent='表情暂时打不开，还可以从相册选择。'});
                return;
            }
            input?.click();
        };
        const handleChatImageSelection = async (event) => {
            const input = event.target;
            const availableSlots = MAX_CHAT_IMAGES - pendingChatImages.value.length - pendingChatImageReadCount.value;
            const selectedFiles = Array.from(input.files || []);
            input.value = '';
            if (selectedFiles.length === 0 || availableSlots <= 0) return;

            const imageFiles = selectedFiles.filter(file => file.type.startsWith('image/') && file.size <= 20 * 1024 * 1024);
            const files = imageFiles.slice(0, availableSlots);
            if (files.length < selectedFiles.length) {
                showToast(`单次最多发送 ${MAX_CHAT_IMAGES} 张图片，且每张不能超过 20 MB`, 'warning');
            }
            if (files.length === 0) return;

            const selectionEpoch = chatImageSelectionEpoch;
            pendingChatImageReadCount.value += files.length;
            try {
                const images = await Promise.all(files.map(async file => ({
                    id: generateUUID(),
                    name: file.name,
                    dataUrl: await window.RPHubUtils.prepareChatImage(file,true),
                    ...(['image/png','image/gif','image/webp'].includes(file.type)?{original:await new Promise((ok,no)=>{
                       const r=new FileReader();r.onload=()=>ok(r.result);r.onerror=no;r.readAsDataURL(file);
                    })}:{})
                })));
                if (selectionEpoch !== chatImageSelectionEpoch) return;
                pendingChatImages.value.push(...images);
            } catch (error) {
                console.error('Image selection failed:', error);
                showToast(error.message || '图片读取失败', 'error');
            } finally {
                pendingChatImageReadCount.value -= files.length;
            }
        };

        const sendMessage = async () => {
            if (savingEdit.value) { showToast('正在保存修改，请稍后再发送。', 'info'); return; }
            if (!ownsChat(boundChat) || clearingChat || storyBranchSwitching.value ||
                switchingCharacterIndex.value !== -1 || RPHubStorage.writesArePaused()) return;
            if ((!userInput.value.trim() && pendingChatImages.value.length === 0 && !pendingCardInteraction.value) || isConversationBusy.value || pendingChatImageReadCount.value > 0) return;

            recordProactiveInteraction();
            const content = userInput.value.trim();
            const cardInteraction = pendingCardInteraction.value;
            const imageAttachments = pendingChatImages.value.map(({ dataUrl,original }) => original?{dataUrl,original}:{dataUrl});
            const startTime = Date.now(); // Record click time
            userInput.value = '';
            clearPendingCardInteraction();
            clearPendingChatImages();

            let finalContent = content;
            if (cardInteraction) {
                chatHistory.value.push({
                    id: generateUUID(),
                    role: 'user',
                    content: cardInteraction,
                    shellSentAt:realTimeClock.capture(settings.realTimePreference,startTime).display,
                    isSelf: true,
                    isTriggered: true,
                    shouldAnimate: true,
                    skipReveal: true
                });
            }
            if (finalContent || imageAttachments.length) {
                // Add user message locally with NAME
                chatHistory.value.push({
                    id: generateUUID(),
                    role: 'user',
                    name: user.name,
                    content: finalContent,
                    shellSentAt:realTimeClock.capture(settings.realTimePreference,startTime).display,
                    shouldAnimate: true,
                    skipReveal: true,
                    isSelf: true,
                    avatar: user.avatar,
                    imageAttachments
                });
            }
            await nextTick();

            await generateResponse(startTime);
        };

        const scrollChatToBottom = async () => {
            await nextTick();
            const container = chatContainer.value;
            if (!container) return;
            container.scrollTop = chatHistory.value.length > 1 ? container.scrollHeight : 0;
        };

        let clearingChat = false;
        const clearChat = () => {
            const token = boundChat;
            const count = token?.history.length;
            const last = token?.history.at(-1);
            const current = () => !savingEdit.value && ownsChat(token) && !RPHubStorage.writesArePaused() && token.history.length === count && token.history.at(-1) === last &&
                !storyBranchSwitching.value &&
                switchingCharacterIndex.value === -1 && !isConversationBusy.value;
            if (!current() || clearingChat) return;
            confirmAction('确定要清空聊天记录吗？记忆也将一并清空，此操作无法撤销。', async () => {
                if (!current() || clearingChat) return;
                clearingChat = true;
                abortConversationBackgroundWork();
                clearTimeout(chatHistorySaveTimer);
                chatHistorySaveTimer = null;
                try {
                    await chatHistorySaveQueue;
                    if (!current()) return;
                    const rows = createInitialChatHistory(currentCharacter.value);
                    // Empty is valid only for an explicit, confirmed mutation of this session.
                    await RPHubStorage.commitConversation(token.scope, rows, [], current, false, true);
                    clearPendingChatImages();
                    clearPendingCardInteraction();
                    resetWorldSession();
                    resetChatRenderWindow();
                    chatHistory.value = rows;
                    classicMemories.value = [];
                    bindLoadedChat();
                    resetUiTemplateRuntimeState();
                    await afterChatCommit(token.scope, rows);
                    await saveCharactersNow();
                    await setStoredValue('global_ui_templates', globalUiTemplates.value);
                    showToast('聊天记录、记忆和变量记录已清空', 'success');
                } catch (error) {
                    if (boundChat === token) notifyChatSaveFailure(error);
                    else showToast('聊天和记忆已清空，变量记录未能保存。请检查存储空间。','warning');
                } finally { clearingChat = false; }
            });
        };

        const getNativeFullscreenElement = () => document.fullscreenElement || document.webkitFullscreenElement || null;
        const requestNativeFullscreen = (element) => {
            if (element.requestFullscreen) return element.requestFullscreen();
            if (element.webkitRequestFullscreen) return element.webkitRequestFullscreen();
        };
        const exitNativeFullscreen = () => {
            if (document.exitFullscreen) return document.exitFullscreen();
            if (document.webkitExitFullscreen) return document.webkitExitFullscreen();
            return Promise.resolve();
        };

        const toggleChatFullscreen = async () => {
            try {
                if (getNativeFullscreenElement()) {
                    isChatFullscreen.value = false;
                    await exitNativeFullscreen();
                    return;
                }
                const fullscreenTarget = document.documentElement;
                if (!fullscreenTarget.requestFullscreen && !fullscreenTarget.webkitRequestFullscreen) {
                    showToast('当前浏览器不支持全屏', 'warning');
                    return;
                }
                closeNavigation();
                isChatFullscreen.value = true;
                await requestNativeFullscreen(fullscreenTarget);
            } catch (err) {
                isChatFullscreen.value = !!getNativeFullscreenElement();
                console.error('Toggle fullscreen failed:', err);
                showToast('全屏失败', 'error');
            }
        };

        const syncChatFullscreenState = () => {
            isChatFullscreen.value = !!getNativeFullscreenElement();
        };

        const copyMessage = (content) => {
            navigator.clipboard.writeText(stripMemoryCitations(stripUiTemplateUpdateBlock(content))).then(() => {
                showToast('已复制到剪贴板', 'success');
            }).catch(err => {
                console.error('Copy failed:', err);
                showToast('复制失败', 'error');
            });
        };

        const editMessage = (index) => {
            const msg = chatHistory.value[index];
            if (msg?.isEditing_Message) return;
            if (msg) {
                const messageEl = chatContainer.value?.querySelector(`[data-chat-index="${index}"] .message-content-wrapper`);
                const messageHeight = messageEl?.getBoundingClientRect?.().height || 0;
                msg.isEditing_Message = true;
                const cotInfo = parseCot(msg.content);
                const uiTemplateUpdateMatch = findUiTemplateUpdateBlock(msg.content);
                msg.originalCot = cotInfo.ranges.map(({ start, end }) => msg.content.slice(start, end)).join('\n\n')
                    + cotInfo.closingTags;
                msg.originalUiTemplateUpdate = uiTemplateUpdateMatch ? uiTemplateUpdateMatch[0] : '';
                msg.originalEditMessageContent = stripUiTemplateUpdateBlock(cotInfo.main);
                msg.editMessageContent = msg.originalEditMessageContent;
                msg.editMessageHeight = Math.min(0.7 * window.innerHeight, Math.max(88, Math.round(messageHeight || 160)));
            }
        };

        const clearMessageEditState = (message) => {
            message.isEditing_Message = false;
            delete message.editMessageContent;
            delete message.editMessageHeight;
            delete message.originalCot;
            delete message.originalUiTemplateUpdate;
            delete message.originalEditMessageContent;
        };

        const saveEditMessage = async (index) => {
            const token = boundChat;
            const msg = chatHistory.value[index];
            if (!msg?.isEditing_Message || savingEdit.value || !ownsChat(token) || clearingChat ||
                storyBranchSwitching.value || switchingCharacterIndex.value !== -1) return;
            if (!_classicMemoriesLoaded || RPHubStorage.writesArePaused() || isConversationBusy.value || retryingClassicMemoryId.value) {
                failedEdits.add(msg);
                showToast('请等当前操作结束后再保存。', 'warning');
                return;
            }
            const draft = String(msg.editMessageContent ?? '');
            if (draft === String(msg.originalEditMessageContent ?? '')) {
                failedEdits.delete(msg);
                clearMessageEditState(msg);
                showToast('消息未改动', 'info');
                return;
            }

            const history = token.history, source = classicMemories.value;
            const original = msg.content, count = history.length;
            const sameMessage = () => ownsChat(token) && history[index] === msg;
            let affectedTurn = null;
            savingEdit.value = msg;
            try {
                abortConversationBackgroundWork();
                const saved = await saveChatHistoryNow(token.scope, history, true, {
                    current: () => sameMessage() && history.length === count && msg.content === original && msg.isEditing_Message &&
                        msg.editMessageContent === draft && classicMemories.value === source && _classicMemoriesLoaded,
                    async prepare(rows, memories) {
                        // Work only on detached copies, including legacy IDs and compressed children.
                        const staged = rows[index];
                        staged.content = draft;
                        if (msg.originalUiTemplateUpdate) staged.content = draft.trimEnd() + '\n\n' + msg.originalUiTemplateUpdate;
                        if (msg.originalCot) staged.content = msg.originalCot + '\n\n' + staged.content;
                        invalidateWorldEdit(staged, false);
                        delete staged.styleFilterHits;
                        const snapshot = await ensureConversationMessageIds(rows);
                        affectedTurn = snapshot.turns.find(t => t.sourceIndexes.includes(index))?.turn || null;
                        syncMemoryConversationBindings(snapshot, { backfill: true, memories, rows });
                        return memoriesWithoutTurn(snapshot, affectedTurn, memories, rows);
                    },
                    publish(rows, memories) {
                        // The original pair is still visible here. Archive reconciliation follows publication.
                        try {
                            if (globalThis.ChantLab?.enabled && ChantLab.owner() === currentCharacter.value?.uuid &&
                                activeStoryBranchId.value === 'main') ChantArchive.beforeEdit(history, index);
                        } catch { showToast('微信档案需要核对，请从原消息补存。', 'warning'); }
                        rows.forEach((row, i) => { if (row?.id && !history[i]?.id) history[i].id = row.id; });
                        msg.content = rows[index].content;
                        invalidateWorldEdit(msg);
                        delete msg.styleFilterHits;
                        openStyleFilterMessageKey.value = '';
                        classicMemories.value = memories.map(markRuntimeRaw);
                        clearMessageEditState(msg);
                        failedEdits.delete(msg);
                    }
                });
                if (!sameMessage()) return;
                if (!saved) { failedEdits.add(msg); return; }
            } finally {
                savingEdit.value = null;
            }
            try { await saveMemorySettingsNow(); }
            catch {
                if (sameMessage()) showToast('消息已保存，记忆设置未能保存，请稍后核对。', 'warning');
                return;
            }
            if (!sameMessage()) return;
            if (affectedTurn && memorySettings.enabled) nextTick(() => {
                if (sameMessage()) startAutomaticMemoryPatrol();
            });
            showToast('消息已保存', 'success');
        };

        const cancelEditMessage = (index) => {
            const msg = chatHistory.value[index];
            if (msg && savingEdit.value !== msg) {
                failedEdits.delete(msg);
                clearMessageEditState(msg);
            }
        };

        const markUiTemplateStatus = (state, message, targetMessageId = null) => {
            uiTemplateUpdateStatus.state = state;
            uiTemplateUpdateStatus.message = message;
            uiTemplateUpdateStatus.targetMessageId = targetMessageId;
        };

        const failUiTemplateAnalysis = (message, targetMessageId = null) => {
            markUiTemplateStatus('error', message, targetMessageId);
            showToast(message, 'error');
        };

        const startUiTemplateUpdateRun = () => {
            if (uiTemplateUpdateAbortController) {
                uiTemplateUpdateAbortController.abort();
            }
            uiTemplateUpdateAbortController = new AbortController();
            const seq = ++uiTemplateUpdateSeq;
            return { seq, signal: uiTemplateUpdateAbortController.signal };
        };

        const isUiTemplateUpdateRunCurrent = (seq, targetMessageId) => (
            seq === uiTemplateUpdateSeq
            && uiTemplateUpdateAbortController
            && !uiTemplateUpdateAbortController.signal.aborted
            && (!targetMessageId || chatHistory.value.some(msg => msg && msg.id === targetMessageId))
        );

        const abortUiTemplateUpdate = (targetMessageId = null) => {
            if (targetMessageId && uiTemplateUpdateStatus.targetMessageId && uiTemplateUpdateStatus.targetMessageId !== targetMessageId) return;
            if (uiTemplateUpdateAbortController) {
                uiTemplateUpdateAbortController.abort();
                uiTemplateUpdateAbortController = null;
            }
            uiTemplateUpdateSeq++;
            if (!targetMessageId || uiTemplateUpdateStatus.targetMessageId === targetMessageId) {
                markUiTemplateStatus('idle', '待命');
            }
        };

        const updateUiTemplatesFromChat = async ({ targetMessageId = null } = {}) => {
            if (!settings.uiTemplateEnabled) {
                markUiTemplateStatus('skipped', '未开启');
                return false;
            }
            if (!currentCharacter.value) {
                markUiTemplateStatus('skipped', '未选择角色卡');
                return false;
            }
            const templates = activeUiTemplates.value;
            if (!templates.length) {
                markUiTemplateStatus('skipped', '无启用模板');
                return false;
            }
            if (buildConversationTurnSnapshot().turns.length < 1) {
                markUiTemplateStatus('skipped', '对话不足');
                return false;
            }

            const targetMessage = targetMessageId
                ? chatHistory.value.find(msg => msg && msg.role === 'assistant' && msg.id === targetMessageId)
                : getLastAssistantMessage();
            if (!targetMessage) {
                markUiTemplateStatus('skipped', '无AI回复');
                return false;
            }
            if (!targetMessage.id) targetMessage.id = generateUUID();
            const lockedTargetMessageId = targetMessage.id;
            const targetMessageIndex = chatHistory.value.findIndex(msg => msg === targetMessage || msg.id === lockedTargetMessageId);
            const contextMessages = targetMessageIndex >= 0 ? chatHistory.value.slice(0, targetMessageIndex + 1) : chatHistory.value;

            const uiTemplateAnalysisDepth = Number(settings.uiTemplateAnalysisDepth);
            const normalizedUiTemplateAnalysisDepth = Number.isFinite(uiTemplateAnalysisDepth)
                ? Math.max(4, Math.min(10, uiTemplateAnalysisDepth))
                : 4;
            const sourceMessages = getPostprocessedChatMessages(contextMessages.map(localMessage), { includeSystem: false })
                .map(m => ({
                    role: m.role,
                    name: m.role === 'user' ? user.name : (m.name || currentCharacter.value.name),
                    content: replaceUserNamePlaceholder(appendMessageImageDescriptions(
                        m,
                        parseCot(stripUiTemplateUpdateBlock(m.content || '')).main
                    ))
                }));
            const recentMessages = sourceMessages.slice(-normalizedUiTemplateAnalysisDepth);

            const fallbackModel = (settings.uiTemplateModel || '').trim();
            if (!fallbackModel) {
                markUiTemplateStatus('skipped', '未选模型');
                return false;
            }
            try {
                const updateRun = startUiTemplateUpdateRun();
                const isCurrentRun = () => isUiTemplateUpdateRunCurrent(updateRun.seq, lockedTargetMessageId);
                markUiTemplateStatus('running', '分析中', lockedTargetMessageId);
                const turn = getAssistantTurnAtIndex(targetMessageIndex);
                let hasChanges = false;
                let changedFieldCount = 0;
                let failedTemplateCount = 0;
                const failedTemplateIds = new Set();
                const pendingTemplateUpdates = [];

                const applyTemplateUpdates = (template, updates, model) => {
                    updates.forEach(update => {
                        const result = applyUiTemplateUpdateListToTemplate(template, [update], { model, turn });
                        if (result.changed) {
                            changedFieldCount += result.fieldCount;
                            hasChanges = true;
                        }
                    });
                };

                await Promise.all(templates.map(async (template) => {
                    const model = fallbackModel;
                    try {
                        const currentVariableJson = JSON.stringify(template.variableState || {}, null, 2);
                        const variableSchemaText = stringifyUiSchema(template.variableSchema).trim();
                        const result = await requestTrackedChatCompletion({
                            model, temperature: 0.4, stream: false,
                            messages: [
                                {
                                    role: 'system',
                                    content: replaceUserNamePlaceholder(BUILTIN_PROMPTS.buildUiTemplateAnalysisSystemPrompt({
                                        templateId: template.id,
                                        userInfo: buildUserInfoPrompt(),
                                        currentVariableJson,
                                        variableSchemaText,
                                        userName: user.name
                                    }))
                                },
                                { role: 'user', content: JSON.stringify({ recentMessages }, null, 2) }
                            ],
                            signal: updateRun.signal
                        }, 'ui_template');
                        if (!isCurrentRun()) return;
                        const content = parseCot(result.content).main;
                        const latestUiTemplateAnalysis = {
                            time: new Date().toISOString(),
                            model,
                            templateId: template.id,
                            templateName: template.name || template.id,
                            content: String(content)
                        };
                        window.__RPHubLastUiTemplateAnalysis = latestUiTemplateAnalysis;
                        console.info('[UI模板][副模型] 最新一次变量输出：', latestUiTemplateAnalysis);
                        const updateBlock = findUiTemplateUpdateBlock(content);
                        const parsed = parseUiTemplateUpdates(updateBlock ? updateBlock[1] : content, [template]);
                        const updates = normalizeUiTemplateUpdateList(parsed, [template]);
                        pendingTemplateUpdates.push({ template, updates, model });
                    } catch (e) {
                        if (updateRun.signal.aborted || !isCurrentRun()) return;
                        failedTemplateCount++;
                        failedTemplateIds.add(template.id);
                        console.warn(`[UI模板] ${template.name || template.id} 未成功:`, e.message);
                    }
                }));

                if (!isCurrentRun()) {
                    if (uiTemplateUpdateSeq === updateRun.seq) {
                        uiTemplateUpdateAbortController = null;
                        markUiTemplateStatus('idle', '待命');
                    }
                    return false;
                }
                pendingTemplateUpdates.forEach(({ template, updates, model }) => {
                    applyTemplateUpdates(template, updates, model);
                });

                const inserted = attachUiTemplateBlocksToLastAssistant({ excludeTemplateIds: failedTemplateIds, targetMessageId: lockedTargetMessageId });

                if (hasChanges) {
                    saveGlobalUiTemplateRuntimeForCharacter();
                    saveData({ saveMemories: false });
                    await saveChatHistoryNow();
                } else if (inserted) {
                    await saveChatHistoryNow();
                }
                if (failedTemplateCount) {
                    failUiTemplateAnalysis(`${failedTemplateCount} 个失败`, lockedTargetMessageId);
                } else if (hasChanges) {
                    markUiTemplateStatus('success', `更新 ${changedFieldCount} 项`, lockedTargetMessageId);
                } else {
                    markUiTemplateStatus('skipped', '无变化', lockedTargetMessageId);
                }
                if (uiTemplateUpdateSeq === updateRun.seq) {
                    uiTemplateUpdateAbortController = null;
                }
                return failedTemplateCount < templates.length;
            } catch (e) {
                if (e?.name === 'AbortError') {
                    return false;
                }
                uiTemplateUpdateAbortController = null;
                console.warn('[UI模板] 未成功:', e.message);
                const failedCount = templates.length;
                const message = `${failedCount} 个失败`;
                failUiTemplateAnalysis(message, lockedTargetMessageId);
                return false;
            }
        };



        const filterClassicMemoriesAsync = async (source, keepMemory) => {
            const kept = [];
            for (let i = 0; i < source.length; i++) {
                if (keepMemory(source[i], i)) kept.push(source[i]);
                if (i > 0 && i % 512 === 0) await yieldToUi();
            }
            return kept;
        };

        const memoriesWithoutTurn = async (snapshot, turn, memories, rows) => {
            if (!Number.isFinite(turn) || turn <= 0) return memories;
            const turnInfo = snapshot.turns.find(item => item.turn === turn);
            const assistantIds = new Set(getClassicTurnSourceIds(turnInfo, 'assistant', rows));
            const expanded = memories.flatMap(memory => {
                if (memory.chantSource || !isSecondaryClassicMemory(memory)) return [memory];
                const range = getClassicMemoryTurnRange(memory);
                const matchesSource = (memory.sourceAssistantIds || []).some(id => assistantIds.has(id));
                return matchesSource || (turn >= range.start && turn <= range.end)
                    ? getSecondaryClassicSourceMemories(memory)
                    : [memory];
            });
            return filterClassicMemoriesAsync(expanded, memory => {
                const memoryIds = memory.sourceAssistantIds || [];
                const matchesSource = memoryIds.some(id => assistantIds.has(id));
                return memory.chantSource || (!matchesSource && Number(memory.turn) !== turn);
            });
        };

        const removeClassicMemoriesForConversationTurn = async (snapshot, turn) => {
            const token = boundChat, source = classicMemories.value;
            const kept = await memoriesWithoutTurn(snapshot, turn, source, chatHistory.value);
            if (ownsChat(token) && source === classicMemories.value) classicMemories.value = kept;
        };

        const syncMemoryConversationBindings = (snapshot, { backfill = false, memories = classicMemories.value, rows = chatHistory.value } = {}) => {
            const turns = snapshot.turns;
            const turnByMessageId = new Map();
            const sourcesByTurn = new Map();
            turns.forEach(turnInfo => {
                const userIds = getClassicTurnSourceIds(turnInfo, 'user', rows);
                const assistantIds = getClassicTurnSourceIds(turnInfo, 'assistant', rows);
                const messageIds = [...new Set([...userIds, ...assistantIds])];
                sourcesByTurn.set(Number(turnInfo.turn), { userIds, assistantIds });
                messageIds.forEach(id => turnByMessageId.set(id, Number(turnInfo.turn)));
            });

            memories.flatMap(memory => [memory, ...(memory.sourceMemories || [])]).forEach(memory => {
                if (backfill && !(memory.sourceUserIds || []).length && !(memory.sourceAssistantIds || []).length) {
                    const sources = sourcesByTurn.get(Number(memory.turn));
                    if (sources) {
                        memory.sourceUserIds = sources.userIds;
                        memory.sourceAssistantIds = sources.assistantIds;
                    }
                }
                const sourceIds = (memory.sourceAssistantIds || []).length
                    ? memory.sourceAssistantIds
                    : (memory.sourceUserIds || []);
                const liveTurns = sourceIds.map(id => turnByMessageId.get(id)).filter(Number.isFinite);
                if (!liveTurns.length) return;
                if (isSecondaryClassicMemory(memory)) {
                    memory.turnStart = Math.min(...liveTurns);
                    memory.turnEnd = Math.max(...liveTurns);
                    memory.turn = memory.turnEnd;
                } else {
                    memory.turn = liveTurns[0];
                }
            });
        };

        const playMessageActionFeedback = (event) => {
            const button = event?.currentTarget;
            if (!button) return;
            button.classList.remove('is-tapped');
            void button.offsetWidth;
            button.classList.add('is-tapped');
            setTimeout(() => {
                button.classList.remove('is-tapped');
                button.blur();
            }, 280);
        };

        const removeClassicMemoriesFromTurn = (firstRemovedTurn) => {
            classicMemories.value = trimClassicMemoriesToTurn(classicMemories.value, firstRemovedTurn - 1);
        };

        const deleteMessage = (index) => {
            const targetMessage = chatHistory.value[index];
            if (!targetMessage || !canDeleteMessage(index)) return;
            const deletesUserTurn = targetMessage.role === 'user';
            const message = deletesUserTurn
                ? '确定要删除该轮次吗？该轮的相关项也将一并删除。'
                : '确定要删除这条 AI 消息吗？该轮的相关项也将一并删除。';
            const token = boundChat;
            const sameTarget = () => !savingEdit.value && ownsChat(token) && canDeleteMessage(index) && chatHistory.value[index] === targetMessage &&
                !clearingChat && !storyBranchSwitching.value && switchingCharacterIndex.value === -1;
            confirmAction(message, async () => {
                if (!sameTarget()) return;
                abortConversationBackgroundWork();
                const snapshot = await ensureConversationMessageIds();
                if (!sameTarget()) return;
                const removedIndexes = new Set([index]);
                if (deletesUserTurn) {
                    for (let nextIndex = index + 1; nextIndex < chatHistory.value.length; nextIndex++) {
                        const role = chatHistory.value[nextIndex]?.role;
                        if (role === 'user') break;
                        if (role === 'assistant' || role === 'system') removedIndexes.add(nextIndex);
                    }
                }
                const affectedTurnInfo = snapshot.turns.find(turnInfo =>
                    turnInfo.sourceIndexes.some(sourceIndex => removedIndexes.has(sourceIndex))
                );
                const affectedTurn = affectedTurnInfo?.turn || null;
                const removedMessageIds = new Set([...removedIndexes]
                    .map(messageIndex => chatHistory.value[messageIndex]?.id)
                    .filter(Boolean));
                recentGenerationTimes.value = recentGenerationTimes.value.filter(t => !removedMessageIds.has(t.id || t));
                const nextHistory = chatHistory.value.filter((_, messageIndex) => !removedIndexes.has(messageIndex));
                const uiCleanup = pruneUiTemplateChangesFromTurn(affectedTurn);
                if (affectedTurn) {
                    await removeClassicMemoriesForConversationTurn(snapshot, affectedTurn);
                }
                if (!sameTarget()) return;
                resetWorldSession();
                chatHistory.value = nextHistory;
                bindLoadedChat(true);
                restoreSecondaryClassicMemoriesForTurnCount(
                    buildConversationTurnSnapshot(nextHistory, { includeSystem: false }).turns.length
                );
                if (!await saveConversationMutationNow({ saveTemplateRuntime: uiCleanup.logs > 0 || uiCleanup.blocks > 0 })) return;
                await saveMemorySettingsNow();
                const deletedLabel = deletesUserTurn ? '该轮次' : 'AI 消息';
                showToast(`${deletedLabel}已删除，相关项已一并清除`, 'success');
            });
        };

        const regenerateMessage = async (index) => {
            if (savingEdit.value || isConversationBusy.value) return;

            const startTime = Date.now(); // Record click time
            const startRegenerationStatus = () => {
                isGenerating.value = true;
                isReceiving.value = false;
                isThinking.value = false;
                currentWaitTime.value = '0.0';
            };

            const msg = chatHistory.value[index];

            if (msg.role === 'user') {
                startRegenerationStatus();
                // 如果是用户消息，直接基于当前上下文生成（重试/继续）
                abortConversationBackgroundWork();
                // 只删除最新一轮的记忆，保留之前的
                const snapshot = await ensureConversationMessageIds();
                syncMemoryConversationBindings(snapshot, { backfill: true });
                const currentTurn = getConversationTurnAtIndexFromSnapshot(snapshot, index);
                removeClassicMemoriesFromTurn(currentTurn);
                await Promise.all([saveClassicMemoriesNow(), saveMemorySettingsNow()]);
                await generateResponse(startTime, { reuseGeneratingState: true });
            } else {
                // 如果是 AI 消息，删除它（及之后）然后重新生成
                const token = boundChat;
                const sameTarget = () => !savingEdit.value && ownsChat(token) && chatHistory.value[index] === msg &&
                    !clearingChat && !storyBranchSwitching.value && switchingCharacterIndex.value === -1;
                confirmAction('确定要重新生成这条消息吗？该楼层的记忆将被清除。', async () => {
                    if (!sameTarget()) return;
                    try { await preserveSkippedCalendarSources(index); }
                    catch(err){showToast(err.message,'warning');return;}
                    if (!sameTarget()) return;
                    startRegenerationStatus();
                    abortConversationBackgroundWork();
                    // 计算被删除区间的 assistant 轮次，只删除 >= 该轮次的记忆
                    const snapshot = await ensureConversationMessageIds();
                    syncMemoryConversationBindings(snapshot, { backfill: true });
                    const turnAtIndex = getConversationTurnAtIndexFromSnapshot(snapshot, index);
                    const uiTurnAtIndex = turnAtIndex;
                    removeClassicMemoriesFromTurn(turnAtIndex);
                    const uiCleanup = pruneUiTemplateChangesFromTurn(uiTurnAtIndex);
                    // Remove timing record for the message being regenerated
                    if (msg.id) {
                        recentGenerationTimes.value = recentGenerationTimes.value.filter(t => (t.id || t) !== msg.id);
                    }
                    chatHistory.value = chatHistory.value.slice(0, index);
                    bindLoadedChat(true);
                    syncMemoryConversationBindings(buildConversationTurnSnapshot());
                    removeOrphanedUiTemplateCorrections();
                    if (!await saveConversationMutationNow({ saveTemplateRuntime: uiCleanup.logs > 0 || uiCleanup.blocks > 0 })) {
                        isGenerating.value = false;
                        isReceiving.value = false;
                        return;
                    }
                    await saveMemorySettingsNow();
                    await generateResponse(startTime, { reuseGeneratingState: true });
                });
            }
        };

        const getEnabledActiveTools = () => normalizeActiveTools()
            .filter(tool => tool.enabled !== false);

        const isWebActiveTool = (tool) => tool?.type === ACTIVE_TOOL_WEB_TYPE;

        const getActiveToolDisplayDescription = (tool) => tool?.displayDescription || '暂无说明';

        const appendActiveToolReminderToLatestUserMessage = (msgArray) => {
            if (getEnabledActiveTools().length === 0) return msgArray;
            const reminder = getActiveToolLatestUserReminder();
            const latestUserMessage = [...msgArray].reverse().find(message => {
                const content = String(message?.content || '');
                return message?.role === 'user'
                    && content.trim()
                    && !isRoleMemoryContextContent(content);
            });
            if (!latestUserMessage) return msgArray;

            const currentContent = String(latestUserMessage.content || '').trimEnd();
            if (!currentContent.includes(reminder)) {
                latestUserMessage.content = currentContent
                    ? `${currentContent}\n${reminder}`
                    : reminder;
            }
            return msgArray;
        };

        const buildActiveToolDefinitions = (tools) => tools.map(tool => (['family-calendar','family-journal'].includes(tool.type) && tool.definition) || ({
            type: 'function',
            function: {
                name: tool.callName,
                description: tool.resultCount ? `${tool.description} 每次最多返回 ${tool.resultCount} 条。` : tool.description,
                parameters: tool.type === ACTIVE_TOOL_RANDOM_TYPE ? {
                    type: 'object',
                    properties: {
                        min: { type: 'integer', minimum: Number.MIN_SAFE_INTEGER, maximum: Number.MAX_SAFE_INTEGER, description: '随机整数的下限，包含该值。' },
                        max: { type: 'integer', minimum: Number.MIN_SAFE_INTEGER, maximum: Number.MAX_SAFE_INTEGER, description: '随机整数的上限，包含该值，不小于 min。' },
                        choices: { type: 'array', items: { type: 'string', minLength: 1 }, minItems: 1, description: '自定义候选名称，从中等概率抽取一项；与 min、max 二选一，不可同时传入。' },
                        reason: { type: 'string', description: '可选，一句话说明随机判定的用途。' }
                    },
                    additionalProperties: false
                } : {
                    type: 'object',
                    properties: {
                        query: { type: 'string', description: isWebActiveTool(tool) ? '具体搜索词，或需要读取的真实网页 URL。' : '前文原文中可能出现的关键词。' },
                        reason: { type: 'string', description: '可选，一句话说明检索用途。' }
                    },
                    required: ['query'],
                    additionalProperties: false
                }
            }
        }));

        const buildActiveToolSystemPrompt = (tools, continuing = false) => {
            if (tools.length === 0) return '';
            return BUILTIN_PROMPTS.buildActiveToolSystemPrompt({
                tools,
                reminder: continuing
                    ? '本轮已经使用过工具。优先用近期对话和已有结果回复；只有缺少新的具体事实时才继续检索。'
                    : getActiveToolLatestUserReminder(),
                aggressivenessLabel: getActiveToolAggressivenessLabel(),
                maxRounds: ACTIVE_TOOL_MAX_AUTO_CONTINUE
            });
        };
        const usesThinkingCotTag = (model) => /(?:deepseek|glm|kimi)/i.test(String(model || ''));
        const getMessageThinkingText = (message, includeNativeReasoning = true) => {
            const parts = includeNativeReasoning ? [String(message?.reasoning || '').trim()] : [];
            parts.push(parseCot(message?.content || '').rawCot);
            return [...new Set(parts)].filter(Boolean).join('\n\n');
        };
        const wrapAnalysis = (tag, text) => text
            ? `<${tag}>\n${text.replace(/<\s*\/?\s*(?:thinking|think|cot)\s*>/gi, '')}\n</${tag}>\n`
            : '';
        const appendNextResponsePrompt = (messageList, { cotEnabled = false, useThinkingTag = false, writingStylePrompt = '' } = {}) => {
            const target = [...messageList].reverse().find(message => (
                message?.role === 'user'
                && Array.isArray(message._sourceIndexes)
                && message._sourceIndexes.length > 0
            ));
            if (!target) return;

            const prompt = BUILTIN_PROMPTS.buildNextResponsePrompt({
                autoImageGenEnabled: isAutoImageGenEnabled.value,
                cotEnabled,
                imageGenCount: settings.imageGenCount,
                memoryEnabled: memorySettings.enabled,
                useThinkingTag,
                writingStylePrompt,
                storyPanelsEnabled: isStoryPanelsEnabled.value,
                uiTemplateEnabled: isUiTemplateAnalysisEnabled()
            });
            const replyToolReminder = isTruncationEnabled.value
                ? `(${BUILTIN_PROMPTS.replyToolInstruction.replace(/。$/, '')})` : '';
            target.content = `${String(target.content || '').trimEnd()}${replyToolReminder}\n\n${prompt}`;
        };
        const loadWorldRecall = () => import('./world-recall.js?v=7');
        const referenceChoice=ref(null), referenceOptions=ref([]), referenceMode=ref('once'), referenceId=ref(''), referenceOpen=ref(false), referenceHint=ref('');
        const canReference=computed(()=>activeStoryBranchId.value==='main' && memorySettings.enabled && memorySettings.worldRecall===true && !!currentCharacter.value);
        // A stored citation can be opened again, but is never a standing request.
        let turnReferences=new WeakMap(), followParents=new WeakMap(), groundedReply=null, usedChoice=null;
        function resetWorldSession(){
            groundedReply=null;
            usedChoice=null;
            turnReferences=new WeakMap();
            followParents=new WeakMap();
            referenceChoice.value=null;
        }
        function invalidateWorldEdit(message, reset = true) {
            if (reset) resetWorldSession();
            if(message.worldDiscussion || message.worldRecallSources?.length)message.discussionEdited=true;
            delete message.discussionOrigin;
            delete message.worldRecallReceiptVersion;
            delete message.worldRecallSources;
            delete message.worldRecallSourceGroups;
            // An existing assistant response can still contain the old story.
            // Do not reclassify that response as ordinary solely on a user edit.
            if(message.role==='user') {
                if(window.RPHubDialogueMemory.classify(message.content).reported)message.worldDiscussion=true;
                else delete message.worldDiscussion;
            }
        }
        // Only this generation and its existing continuations share this lease.
        // Keep it outside prompts, chat history and backup serialization.
        const archiveTurns=new WeakMap();
        let pickerVersion=0;
        function clearReference(){resetWorldSession();}
        watch([()=>currentCharacter.value?.uuid,activeStoryBranchId,()=>memorySettings.enabled,()=>memorySettings.worldRecall],clearReference,{flush:'sync'});
        watch(canReference,()=>{pickerVersion++;referenceOpen.value=false;},{flush:'sync'});
        async function openReferences(){
            if(!canReference.value || isConversationBusy.value)return;
            const epoch=++pickerVersion, owner=currentCharacter.value.uuid;
            referenceOpen.value=true;referenceOptions.value=[];referenceHint.value='正在核对剧情起点…';
            referenceId.value='';referenceMode.value=referenceChoice.value?.mode || 'once';
            try{
                const worlds=await (await loadWorldRecall()).selectableWorlds(owner);
                if(epoch!==pickerVersion)return;
                referenceOptions.value=worlds;
                referenceId.value=worlds.find(w=>w.id===referenceChoice.value?.id)?.id || worlds[0]?.id || '';
                referenceHint.value=worlds.length?'':'暂无可引用的番外，请先设置本世界剧情起点并记录独有剧情。';
            }catch{if(epoch===pickerVersion)referenceHint.value='暂时无法核对来源，请重新打开。';}
        }
        function applyReference(){
            const world=referenceOptions.value.find(w=>w.id===referenceId.value);
            if(!world || !canReference.value || isConversationBusy.value)return;
            referenceChoice.value={...world,mode:referenceMode.value,owner:currentCharacter.value.uuid};
            referenceOpen.value=false;showChatModelSelector.value=false;
        }
        watch(showChatModelSelector,on=>{if(!on){referenceOpen.value=false;pickerVersion++;}});
        const worldRecallAvailable = true; // A compatibility rollback keeps attribution readers and disables new recall.
        const worldDiscussionNote = '主线对话曾提及独立平行世界，剧情细节须按需核验原世界。';
        const localWorldDiscussionText = message => {
            if (!message?.worldDiscussion) return message?.content || '';
            const words=window.RPHubDialogueMemory.mainlineWords(message.content);
            if(!words)return worldDiscussionNote;
            return '【主线对话原话 · 只保留当下的交流，转述不代表亲历】\n'+words;
        };
        const localMessage = message => !message?.worldDiscussion ? message : {
            role:message.role, id:message.id, name:message.name, proactive:message.proactive,
            _preventContextMerge:message._preventContextMerge, content:localWorldDiscussionText(message)
        };
        const generateResponse = async (startTime = null, options = {}) => {
            const proactive = options.proactive || null;
            const mailbox = proactive?.mailbox === true;
            if (proactive && !proactive.isCurrent()) return;
            const generationCharacterId = currentCharacter.value?.uuid;
            const generationScope = proactive?.scope;
            const generationHistory = proactive?.history;
            const reuseGeneratingState = options.reuseGeneratingState === true;
            if (isGenerating.value && !reuseGeneratingState) return;
            const activeToolDepth = Number(options.activeToolDepth) || 0;
            const continueAssistantMessageId = options.continueAssistantMessageId || null;
            const continuationToolCallId = options.continuationToolCallId || null;
            const requestModel = settings.model;
            const obfuscateInput = !proactive && /gemini/i.test(String(requestModel || ''));
            const latestUserMessage = [...chatHistory.value].reverse().find(message => message?.role === 'user');
            const latestUserIndex = chatHistory.value.indexOf(latestUserMessage);
            const userQuery = String(latestUserMessage?.content || '');
            const requestBranch = activeStoryBranchId.value;
            const sameScope = () => currentCharacter.value?.uuid === generationCharacterId
                && activeStoryBranchId.value === requestBranch && chatHistory.value[latestUserIndex] === latestUserMessage
                && String(latestUserMessage?.content || '')===userQuery;
            const allowWorldRecall = () => {
                if (!worldRecallAvailable || !memorySettings.enabled || memorySettings.worldRecall !== true || proactive ||
                    requestBranch !== STORY_BRANCH_MAIN_ID || !sameScope()) return false;
                try { return !localStorage.getItem('rp_hub_full_backup_pending_v1'); } catch { return false; }
            };
            const mainInput=!proactive && requestBranch===STORY_BRANCH_MAIN_ID;
            const scope=window.RPHubDialogueMemory.classify(mainInput ? userQuery : '');
            if(mainInput && !activeToolDepth){
                dismissWorldRecallNotice();
                if(scope.exit || (scope.independent && !scope.explicit && usedChoice && usedChoice===referenceChoice.value))resetWorldSession();
            }
            const previous=chatHistory.value[latestUserIndex-1];
            // Re-generating an unchanged follow-up may revalidate its own parent;
            // it cannot inherit a later reply or rehydrate a stored conversation.
            const parent=reuseGeneratingState ? followParents.get(latestUserMessage) : groundedReply;
            const linked=mainInput && !activeToolDepth && previous && previous===parent
                && !previous.responseError && previous.worldDiscussion && previous.role==='assistant';
            const previousRefs=linked ? previous.worldRecallSourceGroups?.at(-1)?.sources || previous.worldRecallSources || [] : [];
            if(mainInput && !activeToolDepth)groundedReply=null;
            // This state belongs to one user action, including its native-tool continuations.
            // The assistant bubble records only evidence for visible output.
            const recallTurn = options.recallTurn || { owner:generationCharacterId, branch:requestBranch, user:latestUserMessage,
                reference:allowWorldRecall() ? (referenceChoice.value || (reuseGeneratingState && turnReferences.get(latestUserMessage)) || null) : null,
                enabled:allowWorldRecall(), picks:[], assessment:{status:'not_found'}, grepIds:new Set() };
            if(recallTurn.discussion && (recallTurn.owner!==generationCharacterId || recallTurn.branch!==requestBranch
                || recallTurn.user!==latestUserMessage))return;
            const lens = proactive ? null : light?.frame(recallTurn,activeToolDepth,latestUserMessage);
            lens?.count?.(_classicMemoriesLoaded && memorySettings.enabled ? classicMemories.value.length : null);
            let calendarTurn;
            // Narrating a dream needs attribution, not access to another world.
            let worldApi, liveWorldPicks = [], worldDiscussion = !!(recallTurn.discussion || recallTurn.reference || scope.reported);
            let measurement, pendingReceipt, capacity, stopRecallGuard, assemblyStart = performance.now();
            const allowFurtherTools = !recallTurn.finishAfterGrep && activeToolDepth < ACTIVE_TOOL_MAX_AUTO_CONTINUE;
            let requestTools = !proactive && allowFurtherTools ? getEnabledActiveTools() : [];

            if (!currentCharacter.value) {
                showToast('请先选择一个角色', 'error');
                return;
            }

            const continuationTargetMessage = continueAssistantMessageId
                ? chatHistory.value.find(msg => msg && msg.role === 'assistant' && msg.id === continueAssistantMessageId) || null
                : null;
            if (!continuationTargetMessage && activeToolDepth === 0) {
                resetActiveToolResultContext();
            }

            isGenerating.value = true;
            // 工具续写时内容会回填到旧气泡里，这里先占住“已在接收”的状态，
            // 避免底部全局 typing 占位气泡冒出来。
            isReceiving.value = !!continuationTargetMessage;
            isThinking.value = false;
            const isToolContinuation = !!(continuationTargetMessage && continuationToolCallId);
            activeToolContinuationMessageId.value = isToolContinuation ? continuationTargetMessage.id : null;
            activeToolContinuationToolCallId.value = isToolContinuation ? continuationToolCallId : null;
            activeToolContinuationHasResponse.value = false;
            abortController.value = new AbortController();
            let generationStartTime = startTime || Date.now();

            // Start Timer
            const startTimer = () => {
                if (waitTimer) clearInterval(waitTimer);
                currentWaitTime.value = '0.0';
                waitTimer = setInterval(() => {
                    const now = Date.now();
                    currentWaitTime.value = ((now - generationStartTime) / 1000).toFixed(1);
                }, 100);
            };
            startTimer(); // Start timer immediately upon request initiation
            // 组装上下文是一段较长的同步计算，先让刚发出的气泡和等待动画画到屏幕上。
            try {
            await yieldToUi();
            if (proactive && !proactive.isCurrent()) throw createAbortReason();

            // --- Advanced World Info Processing ---

            // 中途检索的 assistant 已由原生调用消息携带，不能再作为普通聊天重复注入。
            const postprocessedChatHistory = getPostprocessedChatMessages(chatHistory.value.map(message => (
                message === continuationTargetMessage ? null : (message === latestUserMessage && !proactive ? message : localMessage(message))
            )), { includeSystem: false });
            const {
                entries: budgetedEntries,
                groups: wiGroups,
                triggerMap: triggeredEntries
            } = resolveWorldInfoEntries(worldInfo.value, postprocessedChatHistory, worldInfoSettings);

            // Construct Prompt Parts
            const enabledPresets = presets.value
                .map(normalizePreset)
                .filter(p => isPresetEnabled(p) && p.content.trim());
            const writingStylePresets = enabledPresets.filter(p => p.name === BUILTIN_PRESETS.writingStyle.name);
            const cotPresets = enabledPresets.filter(p => p.name === 'COT');
            const systemPresets = enabledPresets.filter(p => p.name !== 'COT'
                && (p.role === 'system' || p.name === BUILTIN_PRESETS.writingStyle.name));
            const messagePresets = enabledPresets.filter(p => p.name !== 'COT'
                && p.name !== BUILTIN_PRESETS.writingStyle.name
                && (p.role === 'user' || p.role === 'assistant'));
            const systemPresetPrompt = systemPresets
                .filter(p => p.name === '破限')
                .map(p => p.content)
                .join('\n\n');
            const otherPresets = systemPresets.filter(p => p.name !== '破限');

            const charPrompt = getCurrentCharacterPrompt();
            const mesExample = currentCharacter.value.mes_example;

            let userPrompt = buildUserInfoPrompt();

            // Helper to join content with comments
            const joinContent = (entries) => entries.map(e => `[${e.comment || 'Entry'}]\n${e.content}`).join('\n\n');
            // Build System Prompt
            let systemPromptParts = [];

            // 1. Presets (只有设定环境的破限预设保留在 system 中)
            if (systemPresetPrompt) systemPromptParts.push(systemPresetPrompt);

            // 2. System Top WI
            if (wiGroups.system_top.length > 0) systemPromptParts.push(joinContent(wiGroups.system_top));

            // 3. Global Notes
            if (wiGroups.global_note.length > 0) systemPromptParts.push(joinContent(wiGroups.global_note));

            // 4. Other Presets (辅助约束 - 提前于角色设定)
            if (otherPresets.length > 0) {
                systemPromptParts.push(`[System Presets]\n${otherPresets.map(p => p.content).join('\n\n---\n\n')}`);
            }

            // 5. Character pre-dialogue context (user side)
            const characterPreludeParts = [];
            if (wiGroups.before_char.length > 0) {
                characterPreludeParts.push(joinContent(wiGroups.before_char));
            }
            let charDefinitionParts = [`[Character]`, charPrompt];
            if (mesExample && mesExample.trim()) {
                charDefinitionParts.push(mesExample);
            }
            characterPreludeParts.push(charDefinitionParts.join('\n\n'));
            if (wiGroups.after_char.length > 0) {
                characterPreludeParts.push(joinContent(wiGroups.after_char));
            }
            const characterPreludePrompt = characterPreludeParts.join('\n\n');

            // 6. User Info (Moved to end)
            systemPromptParts.push(userPrompt);

            // 7. 记忆引用：正文承接某条总结记忆时在句末标注编号，界面据此展示判断依据。
            // 聊天还没超过保留楼层时上下文里没有总结记忆，不发送引用要求。
            const memoryCitationEnabled = memorySettings.enabled && classicMemories.value.length > 0
                && postprocessedChatHistory.length > memorySettings.summaryKeepFloors;
            if (memoryCitationEnabled) systemPromptParts.push(BUILTIN_PROMPTS.memoryCitationInstruction);

            const activeToolPrompt = buildActiveToolSystemPrompt(requestTools, activeToolDepth > 0);
            if (activeToolPrompt) systemPromptParts.push(activeToolPrompt);

            const uiTemplateContextPrompt = mailbox ? '' : buildUiTemplateContextSystemPrompt();
            if (uiTemplateContextPrompt) systemPromptParts.push(uiTemplateContextPrompt);

            const mainModelUiTemplatePrompt = mailbox ? '' : buildMainModelUiTemplateUpdatePrompt();
            if (mainModelUiTemplatePrompt) systemPromptParts.push(mainModelUiTemplatePrompt);

            if (cotPresets.length > 0) {
                const cotContent = cotPresets.map(p => p.content).join('\n\n---\n\n');
                systemPromptParts.push(memoryCitationEnabled ? cotContent : cotContent.replace(`${BUILTIN_PROMPTS.memoryCitationCotLine}\n`, ''));
            }

            const systemPrompt = systemPromptParts.join('\n\n');
            const systemWorldInfo = [
                ...wiGroups.system_top,
                ...wiGroups.global_note
            ];

            // Base Messages
            let messages = [
                {
                    role: 'system',
                    content: systemPrompt,
                    _worldInfoEntries: systemWorldInfo
                }
            ];

            let safeTargetLimit = 1;
            messagePresets.forEach(preset => {
                messages.push({
                    role: preset.role,
                    content: preset.content
                });
            });
            safeTargetLimit += messagePresets.length;

            if (characterPreludePrompt) {
                messages.push({
                    role: 'user',
                    content: characterPreludePrompt,
                    _worldInfoEntries: [
                        ...wiGroups.before_char,
                        ...wiGroups.after_char
                    ]
                });
                safeTargetLimit += 1;
            }

            // 确保开场白存在 (Double check for First Message)
            // 如果聊天记录为空，或者第一条不是开场白，且角色有开场白，则手动添加
            // 注意：通常 chatHistory 会包含开场白，这里是为了响应用户反馈的强制保险
            const hasFirstMesInHistory = chatHistory.value.length > 0 &&
                chatHistory.value[0].role === 'assistant' &&
                chatHistory.value[0].content === currentCharacter.value.first_mes;

            const useThinkingTag = usesThinkingCotTag(requestModel);
            const retainedThinkingTag = useThinkingTag ? 'thinking' : 'cot';
            const openingText = String(currentCharacter.value.first_mes || '').trim();
            const openingSourceMessage = openingText
                ? chatHistory.value.find(source => source?.role === 'assistant'
                    && parseCot(source.content || '').main.trim() === openingText)
                : null;
            const openingThinking = cotPresets.length > 0
                ? wrapAnalysis(retainedThinkingTag, BUILTIN_PROMPTS.buildOpeningAnalysisContent({
                    memoryEnabled: memorySettings.enabled,
                    uiTemplateEnabled: isUiTemplateAnalysisEnabled(),
                    characterName: currentCharacter.value.name
                }))
                : '';

            if (!hasFirstMesInHistory && currentCharacter.value.first_mes) {
                messages.push({
                    role: 'assistant',
                    name: currentCharacter.value.name,
                    content: `${openingThinking}${currentCharacter.value.first_mes}`
                });
            }

            // 记忆压缩：一次总结替换旧 AI 消息；二次总结合并每五轮中有效的记忆。
            const recentThinkingByMessage = new Map();
            if (cotPresets.length > 0) {
                for (let index = chatHistory.value.length - 1; index >= 0 && recentThinkingByMessage.size < 2; index--) {
                    const source = chatHistory.value[index];
                    if (source?.role !== 'assistant' || source === openingSourceMessage || source === continuationTargetMessage) continue;
                    const thinking = getMessageThinkingText(source, useThinkingTag);
                    if (thinking) recentThinkingByMessage.set(source, thinking);
                }
            }
            let chatHistoryForContext = postprocessedChatHistory.map((message, index) => ({
                ...message,
                _contextFloor: index + 1
            }));
            const suppressedUiTemplateCorrectionIndexes = new Set();

            if (memorySettings.enabled
                && classicMemories.value.length > 0) {
                const candidateCount = Math.max(0, chatHistoryForContext.length - memorySettings.summaryKeepFloors);
                if (candidateCount > 0) {
                    const lookup = buildClassicMemoryLookup();
                    const contextSnapshot = buildConversationTurnSnapshot(chatHistoryForContext, { alreadyPostprocessed: true });
                    const secondaryGroups = new Map();
                    contextSnapshot.turns.forEach(turnInfo => {
                        const assistantIndex = turnInfo.messageIndexes[1];
                        if (assistantIndex >= candidateCount) return;
                        const secondaryMemory = findSecondaryClassicMemoryForTurn(turnInfo, lookup);
                        if (secondaryMemory) {
                            if (!secondaryGroups.has(secondaryMemory.id)) {
                                secondaryGroups.set(secondaryMemory.id, { memory: secondaryMemory, turns: [] });
                            }
                            secondaryGroups.get(secondaryMemory.id).turns.push(turnInfo);
                        }
                    });

                    const secondaryTurnSet = new Set();
                    const removableIndices = new Set();
                    secondaryGroups.forEach(({ memory, turns }) => {
                        const orderedTurns = [...turns].sort((a, b) => a.turn - b.turn);
                        const retainedIndexes = orderedTurns[orderedTurns.length - 1]?.messageIndexes || [];
                        const retainedUserIndex = retainedIndexes[0];
                        const retainedAssistantIndex = retainedIndexes[1];
                        if (!Number.isFinite(retainedAssistantIndex)) return;
                        orderedTurns.forEach(turnInfo => {
                            secondaryTurnSet.add(turnInfo.turn);
                            turnInfo.messageIndexes.forEach(messageIndex => {
                                if (Number.isInteger(messageIndex) && messageIndex !== retainedUserIndex && messageIndex !== retainedAssistantIndex) {
                                    removableIndices.add(messageIndex);
                                }
                            });
                        });
                        if (Number.isInteger(retainedUserIndex)) chatHistoryForContext[retainedUserIndex] = {
                            ...chatHistoryForContext[retainedUserIndex],
                            content: getClassicSecondaryMemoryMarker(memory),
                            _sourceIndexes: [],
                            _preventContextMerge: true,
                            _classicMemory: true,
                            _suppressUiTemplateCorrection: true
                        };
                        lens?.placed(memory);
                        chatHistoryForContext[retainedAssistantIndex] = {
                            ...chatHistoryForContext[retainedAssistantIndex],
                            content: Number.isInteger(retainedUserIndex) ? memory.summary
                                : `${getClassicSecondaryMemoryMarker(memory)}\n${memory.summary}`,
                            _memoryNo: memory.no,
                            _classicMemory: true,
                            _sourceIndexes: []
                        };
                    });

                    contextSnapshot.turns.forEach(turnInfo => {
                        if (secondaryTurnSet.has(turnInfo.turn)) return;
                        const assistantIndex = turnInfo.messageIndexes[1];
                        if (assistantIndex >= candidateCount) return;
                        const memory = findClassicMemoryForTurn(turnInfo, lookup);
                        if (!memory?.summary) return;
                        if (Number.isInteger(turnInfo.messageIndexes[0])) {
                            suppressedUiTemplateCorrectionIndexes.add(turnInfo.messageIndexes[0]);
                            chatHistoryForContext[turnInfo.messageIndexes[0]] = {
                                ...chatHistoryForContext[turnInfo.messageIndexes[0]],
                                _suppressUiTemplateCorrection: true
                            };
                        }
                        lens?.placed(memory);
                        chatHistoryForContext[assistantIndex] = {
                            ...chatHistoryForContext[assistantIndex],
                            content: memory.summary,
                            _memoryNo: memory.no,
                            _classicMemory: true,
                            _sourceIndexes: []
                        };
                    });
                    if (removableIndices.size > 0) {
                        chatHistoryForContext = chatHistoryForContext.filter((_, index) => !removableIndices.has(index));
                    }
                }
            }

            // 添加聊天记录
            messages = messages.concat(chatHistoryForContext
                .map((m, messageIndex) => {
                    const sourceIndexes = Array.isArray(m._sourceIndexes) ? m._sourceIndexes : [];
                    const suppressUiTemplateCorrection = m._suppressUiTemplateCorrection === true
                        || suppressedUiTemplateCorrectionIndexes.has(messageIndex);
                    const sourceMessages = sourceIndexes.length > 0
                        ? sourceIndexes.map(sourceIndex => chatHistory.value[sourceIndex]).filter(source => source && source.role === m.role)
                        : [m];
                    if (lens && m.role==='assistant' && sourceIndexes.length===1) lens.raw(sourceMessages[0]);
                    const cleanSourceContent = (source) => {
                        // Remove internal thinking/COT from history before sending, then restore only the retained recent blocks.
                        const attributedHistory = source.worldDiscussion && (source !== latestUserMessage || proactive);
                        if (attributedHistory) {
                            return localWorldDiscussionText(source);
                        }
                        const parsedData = parseCot(source.content || '');
                        let content = stripUiTemplateContextInjection(parsedData.main);
                        if (!settings.uiTemplateEnabled || !settings.uiTemplateMainModelAnalysis) content = stripUiTemplateUpdateBlock(content);
                        content = stripMemoryCitations(stripDisabledImageGenContext(stripNextResponsePrompt(content)));
                        const recentThinking = source.role === 'assistant' ? recentThinkingByMessage.get(source) : '';
                        if (recentThinking) content = `${wrapAnalysis(retainedThinkingTag, recentThinking)}${content}`;
                        if (source === openingSourceMessage && openingThinking) content = `${openingThinking}${content}`;
                        if (source.role === 'user') content = appendMessageImageDescriptions(source, content);
                        if (settings.uiTemplateEnabled
                            && settings.uiTemplateMainModelAnalysis
                            && source.role === 'user'
                            && !suppressUiTemplateCorrection
                            && source.uiTemplateCorrection) {
                            content = `${BUILTIN_PROMPTS.buildMainModelUiTemplateCorrectionPrompt({
                                failureSummary: source.uiTemplateCorrection.summary,
                                failureReason: source.uiTemplateCorrection.reason
                            })}\n\n${content.trimStart()}`;
                        }
                        return content.trim();
                    };
                    const cleanContent = sourceMessages
                        .map(cleanSourceContent)
                        .filter(Boolean)
                        .join('\n\n');

                    return {
                        role: m.role === 'user' ? 'user' : 'assistant',
                        name: m.name || (m.role === 'user' ? user.name : currentCharacter.value.name),
                        // 总结前带上编号（清理引用标记之后再加），召回片段用同一编号，模型才能在正文里引用。
                        content: Number.isInteger(m._memoryNo) ? `[M${m._memoryNo}]\n${cleanContent}` : cleanContent,
                        _sourceIndexes: sourceIndexes,
                        _contextFloor: m._contextFloor,
                        _preventContextMerge: m._preventContextMerge === true,
                        // 被记忆替换的楼层（总结和合并标记），查看器把它们算作记忆而不是原文。
                        _classicMemory: m._classicMemory === true
                    };
                })
                .filter(m => String(m.content || '').trim())
            );
            if (!mailbox) appendPendingUiTemplateCorrection(messages);
            if (!mailbox) appendNextResponsePrompt(messages, {
                cotEnabled: cotPresets.length > 0,
                useThinkingTag,
                writingStylePrompt: writingStylePresets
                    .map(preset => preset.content
                        .replace(/^\s*<writing_style>\s*/i, '')
                        .replace(/\s*<\/writing_style>\s*$/i, ''))
                .concat(/deepseek/i.test(requestModel) ? '正文最少700字。' : [])
                    .join('\n\n')
            });

            // 世界书与其他提示处理完成后，再把召回附在最新用户消息末尾。
            messages = injectContextMessages({
                messages,
                worldInfoGroups: wiGroups,
                safeTargetLimit
            });
            if (activeToolDepth === 0) messages = appendActiveToolReminderToLatestUserMessage(messages);
            messages = postprocessContextMessages(messages).map((message, index, array) => ({
                ...message,
                content: processRegex(message.content || '', {
                    isPrompt: true,
                    role: message.role,
                    depth: array.length - 1 - index
                })
            }));

            let generatedAssistantMessageId = null;
            let assistantMessage = null;
            let continuingAssistantMessage = continuationTargetMessage;
            let continuationToolCall = null;
            let continuationContentStarted = false;
            let continuationReasoningStarted = false;
            let generationFailed = false;
            let mailboxBody;
            let wasCancelled = false;
            let toolResponse = null;
            let archiveOffered=false,lifeTicket;
            const handoff=activeToolDepth && archiveTurns.get(recallTurn);
            const resumesArchive=!!handoff && handoff.owner===generationCharacterId && handoff.user===latestUserMessage &&
                handoff.reply===continueAssistantMessageId && requestBranch===STORY_BRANCH_MAIN_ID && !proactive && !mailbox;
            let archiveQuotes=resumesArchive?handoff.quotes:null,archiveScene=resumesArchive?handoff.scene:null;
            const mediaLease=resumesArchive?handoff.lease:{};
            const requestToolUis = new Map();
            const requestSignal = abortController.value.signal;

            if (continuingAssistantMessage && continuationToolCallId && Array.isArray(continuingAssistantMessage.toolCalls)) {
                continuationToolCall = continuingAssistantMessage.toolCalls.find(call => call && call.id === continuationToolCallId) || null;
                if (continuationToolCall && typeof continuationToolCall.reasoning !== 'string') continuationToolCall.reasoning = '';
            }

            const prepareAssistantMessageForAppend = (message) => {
                delete message.responseError;
                if (!message.id) message.id = generateUUID();
                if (typeof message.content !== 'string') message.content = '';
                if (typeof message.reasoning !== 'string') message.reasoning = '';
                if (message.isCotOpen === undefined) message.isCotOpen = false;
                if (message.isReasoningOpen === undefined) message.isReasoningOpen = true;
                if (message.isReasoningUserToggled === undefined) message.isReasoningUserToggled = false;
                if (message.isReasoningAutoCollapsed === undefined) message.isReasoningAutoCollapsed = false;
                message.shouldAnimate = !continuingAssistantMessage;
                return message;
            };

            const appendAssistantText = (message, field, text) => {
                const isContinuation = continuingAssistantMessage && message.id === continuingAssistantMessage.id;
                const startedKey = field === 'reasoning' ? 'continuationReasoningStarted' : 'continuationContentStarted';
                const hasStarted = field === 'reasoning' ? continuationReasoningStarted : continuationContentStarted;

                const existing = String(message[field] || '');
                const appendValue = isContinuation && field === 'content' && !hasStarted
                    ? String(text).replace(/^\s+/, '')
                    : text;
                if (!appendValue) return;

                if (isContinuation && !hasStarted && existing.trim()) {
                    message[field] = existing.replace(/\s+$/, '') + '\n\n' + appendValue;
                } else {
                    message[field] = existing + appendValue;
                }

                if (isContinuation && !hasStarted) {
                    if (startedKey === 'continuationReasoningStarted') continuationReasoningStarted = true;
                    else continuationContentStarted = true;
                }
                if (isContinuation) activeToolContinuationHasResponse.value = true;
            };

            const createAssistantMessage = (content = '', reasoning = '') => reactive({
                role: 'assistant',
                ...(globalThis.ShoreShells ? {shellSentAt:realTimeClock.capture(settings.realTimePreference).display} : {}),
                ...(proactive ? { proactive: true, _preventContextMerge: true } : {}),
                name: currentCharacter.value.name,
                content: content || '',
                reasoning: reasoning || '',
                id: generateUUID(),
                shouldAnimate: true,
                isCotOpen: false,
                isReasoningOpen: true,
                isReasoningUserToggled: false,
                isReasoningAutoCollapsed: false
            });

            const tagWorldDiscussion = message => {
                if (!sameScope()) return;
                if(mainInput && reuseGeneratingState && !activeToolDepth && latestUserMessage)
                    delete latestUserMessage.discussionEdited;
                if(!worldDiscussion) {
                    if(mainInput && reuseGeneratingState && latestUserMessage?.worldDiscussion &&
                        !chatHistory.value.slice(latestUserIndex+1).some(m=>m.worldDiscussion))delete latestUserMessage.worldDiscussion;
                    return;
                }
                message.worldDiscussion = true;
                if(!continuingAssistantMessage && mainInput && (recallTurn.origin || scope.dream))
                    message.discussionOrigin=recallTurn.origin || 'report';
                if (latestUserMessage) latestUserMessage.worldDiscussion = true;
            };
            const ensureAssistantMessage = (content = '', reasoning = '') => {
                if (assistantMessage) return assistantMessage;
                if (continuingAssistantMessage) {
                    assistantMessage = prepareAssistantMessageForAppend(continuingAssistantMessage);
                    tagWorldDiscussion(assistantMessage);
                    if (reasoning) appendAssistantText(assistantMessage, 'reasoning', reasoning);
                    if (content) appendAssistantText(assistantMessage, 'content', content);
                    isReceiving.value = true;
                    return assistantMessage;
                }

                assistantMessage = createAssistantMessage(content, reasoning);
                tagWorldDiscussion(assistantMessage);
                if (!mailbox && attemptRealTime) newTimedReplies.add(assistantMessage);
                if (!mailbox) chatHistory.value.push(assistantMessage);
                isReceiving.value = !mailbox;
                return assistantMessage;
            };

            let committedReceipt = null;
            const previousContent = continuingAssistantMessage?.content || '';
            const previousText = parseCot(previousContent).main;
            const visibleReplyText = text => stripMemoryCitations(processMainContent(parseCot(text).main, false).text).trim();
            const previousVisible = visibleReplyText(previousContent);
            const visibleReplyLength = addition => {
                if (!addition) return 0;
                const combined = visibleReplyText(previousContent ? previousContent + '\n\n' + addition : addition);
                return combined.startsWith(previousVisible) ? combined.slice(previousVisible.length).trim().length : combined.length;
            };
            const priorReceipt=continuingAssistantMessage && {
                version:continuingAssistantMessage.worldRecallReceiptVersion,
                sources:continuingAssistantMessage.worldRecallSources,
                groups:continuingAssistantMessage.worldRecallSourceGroups
            };
            const commitVisibleEvidence = () => {
                if (!worldDiscussion || !sameScope() || !assistantMessage || !pendingReceipt?.sent
                    || committedReceipt===pendingReceipt) return;
                const visible = parseCot(assistantMessage.content).main;
                if (!visible?.trim() || visible===previousText) return;
                committedReceipt=pendingReceipt;
                const sources=liveWorldPicks.map(p=>p.ref);
                const previous=assistantMessage.worldRecallSources || [];
                const lastGroup=assistantMessage.worldRecallSourceGroups?.at(-1)?.sources || previous;
                if (previousText && JSON.stringify(lastGroup)!==JSON.stringify(sources)) {
                    const groups=assistantMessage.worldRecallSourceGroups?.slice() || [{part:1,sources:previous}];
                    groups.push({part:groups.length+1,sources});
                    assistantMessage.worldRecallSourceGroups=groups;
                    const distinct=new Map(groups.flatMap(g=>g.sources).map(ref=>[JSON.stringify(ref),ref]));
                    assistantMessage.worldRecallSources=[...distinct.values()];
                } else if (!assistantMessage.worldRecallSourceGroups) {
                    assistantMessage.worldRecallSources=sources;
                }
                assistantMessage.worldRecallReceiptVersion=1;
            };
            let attemptRealTime = null;
            const stampReplyTime = () => {
                commitVisibleEvidence();
                if (mailbox || !attemptRealTime || !assistantMessage || !newTimedReplies.has(assistantMessage)
                    || !parseCot(assistantMessage.content).main) return;
                assistantMessage.realTimeDisplay = attemptRealTime;
                newTimedReplies.delete(assistantMessage);
            };

            try {
                // 召回与主请求共用取消处理，避免停止时遗漏状态和计时器的清理。
                let existingQueryEmbedding;
                if (memorySettings.enabled && memorySettings.mode === MEMORY_MODE_ENHANCED) {
                    const recalled = await selectEnhancedMemories(requestSignal, embedding => { existingQueryEmbedding = embedding; }, proactive, lens);
                    lens?.selected(recalled);
                    messages = appendEnhancedMemoryRecall(messages, recalled);
                }
                if (requestSignal.aborted || (proactive && !proactive.isCurrent())) throw createAbortReason();

                if (allowWorldRecall() || recallTurn.discussion) {
                    worldApi=await loadWorldRecall().catch(()=>null);
                    // Capacity and selection are separate. Pick at most the existing incremental guard;
                    // fit once the input slot, signed protocol history and actual tool list are known.
                    if (!activeToolDepth && worldApi && latestUserMessage) {
                        const liveWorld=previousRefs[0]?.world;
                        const {named,follow,connected,direct,probe}=worldApi.route(userQuery,storyBranches.value,liveWorld);
                        recallTurn.origin=recallTurn.reference ? 'manual' : (follow || connected) ? 'follow' : probe ? 'auto' : 'report';
                        recallTurn.retrieving=!!recallTurn.reference || direct;
                        worldDiscussion ||= recallTurn.retrieving;
                        try {
                            if(recallTurn.reference){
                                const choice=recallTurn.reference;
                                recallTurn.picks=await worldApi.select({owner:generationCharacterId,query:userQuery,
                                    selectedWorld:choice.id,namedIntent:true,assessment:recallTurn.assessment,signal:requestSignal,
                                    embedding:existingQueryEmbedding,budget:worldApi.storyBudget(userQuery,true)});
                            } else if(follow) {
                                const refs=previousRefs;
                                recallTurn.assessment.worldId=refs[0]?.world;
                                recallTurn.picks=await worldApi.continueRecall(refs,generationCharacterId,requestSignal,
                                    worldApi.storyBudget(userQuery),userQuery);
                                if(!recallTurn.picks.length && refs.length) {
                                    const focus=refs.find(r=>r.range?.focus) || refs[0];
                                    try { await worldApi.resolve(focus,generationCharacterId,requestSignal); }
                                    catch { recallTurn.assessment.status='source_invalid'; }
                                }
                            } else if(probe) {
                                function* mainlineTexts() {
                                    for(const row of chatHistory.value)if(row && row!==latestUserMessage && !row.worldDiscussion)yield row.content;
                                    for(const item of getSummarySources(classicMemories.value))if(!item.worldDiscussion&&!item.chantSource)yield item.summary;
                                }
                                recallTurn.picks=await worldApi.select({owner:generationCharacterId,query:userQuery,namedIntent:named,
                                    budget:worldApi.storyBudget(userQuery,named),assessment:recallTurn.assessment,
                                    embedding:existingQueryEmbedding,signal:requestSignal,localTexts:mainlineTexts(),
                                    liveWorld, previousTopic:liveWorld && chatHistory.value[latestUserIndex-2]?.role==='user'
                                        ? chatHistory.value[latestUserIndex-2].content : ''});
                            }
                        } catch(error) {
                            if(requestSignal.aborted)throw error;
                            recallTurn.assessment.status='source_invalid';
                        }
                    }
                    if(!worldApi && (recallTurn.reference || scope.explicit)){
                        recallTurn.origin=recallTurn.reference?'manual':'auto';
                        recallTurn.retrieving=true;
                    }
                    if(worldApi) {
                        capacity=recallTurn.capacity || await getRecallCapacity(requestModel);
                        recallTurn.capacity=capacity;
                    }
                }
                // An automatic miss must not change the outgoing request, disable
                // tools or set a sticky marker. Never reuse a persisted flag as intent.
                recallTurn.retrieving ||= recallTurn.picks.length>0;
                worldDiscussion ||= !!(recallTurn.retrieving || continuationTargetMessage?.worldDiscussion);
                recallTurn.discussion=worldDiscussion;
                if (worldDiscussion && requestTools.some(isWebActiveTool)) {
                    requestTools = requestTools.filter(tool=>!isWebActiveTool(tool));
                    if (activeToolPrompt) messages = messages.map(m=>m.role==='system' && typeof m.content==='string'
                        ? {...m,content:m.content.replace(activeToolPrompt,buildActiveToolSystemPrompt(requestTools, activeToolDepth > 0))} : m);
                }

                if (!proactive && !mailbox && !worldDiscussion && requestBranch===STORY_BRANCH_MAIN_ID &&
                    globalThis.ChantLab?.enabled && sameScope() && latestUserMessage && !journalForeign(latestUserMessage)) {
                    if(generationCharacterId===ChantLab.owner()&&!recallTurn.reference){
                        try{lifeTicket=globalThis.ChantConnection?.consent?.()}catch{}
                    }
                    archiveOffered=generationCharacterId===ChantLab.owner() && !activeToolDepth && !continuingAssistantMessage &&
                        !recallTurn.reference && !localStorage.getItem('rp_hub_full_backup_pending_v1') &&
                        !(requestTools.length && getActiveToolAggressiveness()==='force');
                    const long=archiveOffered?await globalThis.ChantTrial?.recall(parseCot(latestUserMessage.content).main,'shore').catch(()=>null):null;
                    if(long&&sameScope())messages=[{role:'system',content:'来自已授权的微信长期记忆：'+long.text},...messages];
                    if(archiveOffered){
                        try{
                            const r=await ChantConnection.request('/chant-api/sharing',{signal:AbortSignal.timeout(1200)});
                            const consent=r.ok?await r.json():null;
                            if(consent?.incoming&&!consent.paused&&!ChantGroups.names.family)await ChantConnection.session(AbortSignal.timeout(1200));
                            archiveOffered=!!(consent?.incoming && !consent.paused && sameScope() && ChantGroups.names.family);
                        }catch{archiveOffered=false}
                    }
                    const note=await ChantLab.context(generationCharacterId);
                    if(note && sameScope()) messages=[{role:'system',content:note},...messages];
                }
                if (!proactive && globalThis.CoupleCalendarChat && globalThis.CoupleCalendar && requestBranch===STORY_BRANCH_MAIN_ID && latestUserMessage?.id && !worldDiscussion && sameScope()) {
                    const previous=chatHistory.value[latestUserIndex-1];
                    const crossWorld=journalForeign;
                    // Do not borrow an agreement, date or annotation from a narrated
                    // turn. A new ordinary request may still use its own evidence.
                    const familyBoundary=crossWorld(previous);
                    const separate=!familyBoundary || scope.independent;
                    const calendarEligible=!crossWorld(latestUserMessage) && separate;
                    const stamp=calendarClock().display;
                    const turn={world:requestBranch,owner:generationCharacterId,today:stamp.localMinute.slice(0,10),zone:stamp.zone,
                        source:String(latestUserMessage.id),text:userQuery};
                    const ready=()=>startupChatReady.value && !localStorage.getItem('rp_hub_full_backup_pending_v1') && sameScope() && !storyBranchSwitching.value;
                    const forcedOther=activeToolDepth===0 && requestTools.length>0 && getActiveToolAggressiveness()==='force';
                    if(calendarEligible && !mailbox){
                        try {
                            const data=await CoupleCalendar.read(getMainDb());
                            const info=CoupleCalendarChat.calendarContext(data,generationCharacterId,stamp,userQuery,familyBoundary?'':String(previous?.content || '').slice(-440));
                            const current=()=>ready() && !crossWorld(latestUserMessage) &&
                                !chatHistory.value.slice(latestUserIndex+1).some(row=>row.role==='user');
                            if(current()){
                                const notes=[info.prompt];
                                if(allowFurtherTools && !forcedOther){
                                    const sources=CoupleCalendarChat.semanticSources(chatHistory.value,latestUserIndex,messages,crossWorld);
                                    const tools=CoupleCalendarChat.toolsFor(userQuery).filter(tool=>
                                        tool.callName==='family_calendar_find' ||
                                        (!recallTurn.calendarWriteHandled && (tool.callName!=='family_calendar_propose' || sources.some(s=>s.id===turn.source))));
                                    requestTools=[...requestTools,...tools];
                                    const anchor=CoupleCalendarChat.sourceEvidence(latestUserMessage);
                                    calendarTurn={...turn,data,sources,current,anchor,today:anchor?.day || turn.today,zone:anchor?.zone || turn.zone};
                                    if(tools.some(tool=>tool.callName==='family_calendar_propose')){
                                        notes.push(CoupleCalendarChat.semanticPrompt(sources));
                                        const ids=new Set(sources.map(row=>row.id));
                                        const cards=CoupleCalendar.decisionStates(data,turn.owner)
                                            .filter(({decision:d})=>ids.has(d.proposal) && ids.has(d.agreement))
                                            .slice(-6).map(({decision:d,state})=>({proposal:d.proposal,agreement:d.agreement,state:calendarDecisionLabels[state]}));
                                        if(cards.length)notes.push('本机确认卡状态：'+JSON.stringify(cards)+
                                            '。补充待确认卡时沿用原提议；尊重已略过、已撤销或已保存的决定。');
                                    }
                                }
                                const prompt=notes.filter(Boolean).join('\n');
                                if(prompt){
                                    messages=messages.slice();
                                    const firstUser=messages.findIndex(m=>m.role==='user');
                                    messages.splice(firstUser<0?0:firstUser,0,{role:'system',content:prompt});
                                }
                            }
                        } catch (_) { /* A failed local read must not interrupt an ordinary reply. */ }
                    }
                    if(globalThis.FryChat && allowFurtherTools && !forcedOther && ready() &&
                        !journalForeign(latestUserMessage) && separate){
                        const journalDates=FryChat.dateContext(chatHistory.value,latestUserIndex,journalForeign,messages);
                        const previousText=previous?.content;
                        const current=()=>ready() && chatHistory.value[latestUserIndex-1]===previous && previous?.content===previousText &&
                            !chatHistory.value.slice(latestUserIndex+1).some(m=>m.role==='user') && !journalForeign(latestUserMessage) && separate;
                        const journal={...turn,journalDates,current};
                        calendarTurn={...calendarTurn,journal};
                        const tools=FryChat.toolsFor(userQuery,journalDates).filter(t=>!recallTurn.journalWriteFinished || t.callName!=='fry_journal_write');
                        if(!mailbox && !recallTurn.journalWriteFinished && !latestUserMessage.proactive){
                            try {
                                const entry=await currentAnnotationEntry(latestUserIndex,messages,recallTurn.journalOpened);
                                if(entry && current()){
                                    journal.annotation=entry;
                                    tools.push(FryChat.annotationTool(entry));
                                }
                            } catch { /* A missing link must not interrupt chat or open write access. */ }
                        }
                        requestTools=[...requestTools,...tools];
                    }
                }
                if(activeToolDepth>0 && !activeToolPrompt && !requestTools.some(t=>t.callName==='family_calendar_propose') && (!requestTools.some(t=>t.type==='family-journal') || recallTurn.journalWriteFinished))
                    messages=[{role:'system',content:'本轮工具调用已结束，请依据已有结果完成回复，不再调用工具；无法确认的信息明确说明。'},...messages];
                // 最后再搬移整条用户消息，连同世界书、召回和本轮附加要求一起交给工具。
                const latestUserSlot = proactive ? -1 : messages.findIndex(message => message.role === 'user'
                    && message._sourceIndexes?.includes(latestUserIndex));
                const inputIndex = obfuscateInput && latestUserSlot >= 0
                    && getMessageImages(messages[latestUserSlot]).length === 0 ? latestUserSlot : -1;
                if (inputIndex >= 0) {
                    const inputMessage = messages[inputIndex];
                    const [inputCall, inputResult] = buildUserInputToolMessages(inputMessage.content, `call_${generateUUID()}`);
                    inputMessage.content = '读取 read_user_input 的返回内容，作为本轮用户输入继续回复。'
                        + (isTruncationEnabled.value ? `(${BUILTIN_PROMPTS.replyToolInstruction.replace(/。$/, '')})` : '');
                    for (const key of ['_worldInfoEntries', '_enhancedMemoryRecallCount']) {
                        inputResult[key] = inputMessage[key];
                        delete inputMessage[key];
                    }
                    messages.splice(inputIndex + 1, 0, inputCall, inputResult);
                }

                // 必须在正则、角色合并和记忆处理之后追加，保留 tool_call_id 及服务端签名。
                messages.push(...activeToolMessages);
                if (mailbox) {
                    // A trailing system message can leave the model in assistant continuation mode.
                    messages.unshift({role:'system',content:'本次是独立的留言箱任务。下文历史只作背景，不复述已有回复，不用引用编号。仅回答最后的留言请求。'});
                    messages.push({role:'user',content:proactive.instruction});
                } else if (proactive) messages.push({ role: 'system', content: proactive.instruction });
                // 上下文查看器的数据只给弹窗用，长对话里整理一次要上百毫秒，等请求发出后再做。
                const contextViewerInput = { messages, budgetedEntries, triggeredEntries, postprocessedChatHistory, worldInfoSettings };
                const inputPrompt = inputIndex >= 0 ? messages[inputIndex].content : '';
                const apiMessages = messages.map(({ role, name, content, _sourceIndexes, tool_calls, tool_call_id, reasoning_content, reasoning, reasoning_details, extra_content }) => ({
                    role,
                    name,
                    content: buildChatMessageContent({ role, _sourceIndexes }, content),
                    ...(tool_calls ? { tool_calls } : {}),
                    ...(tool_call_id ? { tool_call_id } : {}),
                    ...(reasoning_content ? { reasoning_content } : {}),
                    ...(reasoning ? { reasoning } : {}),
                    ...(reasoning_details ? { reasoning_details } : {}),
                    ...(extra_content ? { extra_content } : {})
                }));
                // The clock can insert a system message and clone the input. Track the
                // designated user by ordinal, or the paired input-tool result by call ID.
                const userOrdinal=apiMessages.slice(0,latestUserSlot+1).filter(m=>m.role==='user').length;
                const inputCallId=inputIndex>=0 ? apiMessages[inputIndex+2]?.tool_call_id : null;
                const finalInputIndex=wire=>{
                    if(latestUserSlot<0)return -1;
                    if(inputCallId)return wire.findIndex(m=>m.role==='tool' && m.tool_call_id===inputCallId);
                    let count=0;
                    return wire.findIndex(m=>m.role==='user' && ++count===userOrdinal);
                };
                const prepareRequest = () => {
                    if (inputIndex >= 0) {
                        // UUID 转成零宽字符，每次实际请求（含自动重试）生成新的前缀。
                        const alphabet = '\u200B\u200C\u200D\u2060';
                        const prefix = [...generateUUID().replace(/-/g, '')].map(char => {
                            const value = parseInt(char, 16);
                            return alphabet[value >> 2] + alphabet[value & 3];
                        }).join('');
                        messages[inputIndex].content = apiMessages[inputIndex].content = prefix + inputPrompt;
                    }
                    setTimeout(() => {
                        const contextViewerState = buildContextViewerState(contextViewerInput);
                        lastContextMessages.value = contextViewerState.contextMessages;
                        lastTriggeredWorldInfos.value = contextViewerState.triggeredWorldInfos;
                    }, 0);
                };
                const withWorldInstruction = (outgoing, note) => {
                    const copy = outgoing.slice(), i = copy.findIndex(m=>m.role==='system');
                    if (i<0) copy.unshift({role:'system',content:note});
                    else copy[i] = {...copy[i],content:copy[i].content+'\n\n'+note};
                    return copy;
                };
                const mapRequestMessages = (outgoing, attempt) => {
                    attemptRealTime = null;
                    if (requestSignal.aborted) return outgoing;
                    const withoutMailboxClock = now => {
                        if (!mailbox || !Number.isFinite(proactive.lastInteraction)) return outgoing;
                        const copy = outgoing.slice();
                        copy[copy.length - 1] = { ...copy.at(-1), content: RPHubMailbox.prompt(
                            proactive.lastInteraction, now, { includeBeijingTime: false }) };
                        return copy;
                    };
                    if (externalRealTime.value) {
                        lastRealTimeRequest.value = '由旧脚本提供时间，原生时间未附带。';
                        return withoutMailboxClock(Date.now());
                    }
                    try {
                        const now = Date.now();
                        const snapshot = realTimeClock.capture(settings.realTimePreference, now);
                        const result = realTimeClock.addReference(withoutMailboxClock(now), latestUserSlot, snapshot);
                        attemptRealTime = snapshot.display;
                        const placement = result.positions === 2 ? '双位置' : '仅系统位置';
                        lastRealTimeRequest.value = `${placement} · 本页 ${++realTimeRequestCount} 次 · 尝试 ${attempt} · ${realTimeClock.describe(snapshot)}${snapshot.fallback ? '（时区不可用，暂用北京时间）' : ''}`;
                        return result.messages;
                    } catch (_) {
                        lastRealTimeRequest.value = '设备时钟或时区无法读取，本次未附带原生时间。';
                        return outgoing;
                    }
                };
                if (recallTurn.retrieving && recallTurn.enabled) {
                    const controller=abortController.value;
                    stopRecallGuard=watch([()=>memorySettings.enabled,()=>memorySettings.worldRecall,()=>currentCharacter.value?.uuid,
                        activeStoryBranchId,()=>settings.model,()=>settings.apiUrl,()=>settings.apiKey],()=>{
                        if (!allowWorldRecall() || !capacity?.current()) abortSafely(controller,'Recall scope changed');
                    },{flush:'sync'});
                }
                const responseResult = await requestTrackedChatCompletion({
                    model: requestModel,
                    messages: apiMessages,
                    observeReady: lens?.packet,
                    onBeforeRequest: prepareRequest,
                    mapRequestMessages: async (outgoing,attempt,tools) => {
                        if(attempt>1)assemblyStart=performance.now();
                        pendingReceipt=null; measurement=null; liveWorldPicks=[];
                        let timed=mapRequestMessages(outgoing,attempt);
                        if (!proactive && !mailbox && !worldDiscussion && requestBranch===STORY_BRANCH_MAIN_ID && sameScope() && !requestSignal.aborted) {
                            const environment=outdoorService.context();
                            if(environment) timed=withWorldInstruction(timed,'<rphub_outdoor_weather>'+environment+'</rphub_outdoor_weather>');
                        }
                        if(!recallTurn.retrieving || !recallTurn.enabled) {
                            if(capacity?.current())measurement=capacity.measure(timed,tools);
                            return timed;
                        }

                        const stage=attempt>1?'retry':activeToolDepth?'continuation':reuseGeneratingState?'regenerate':'send';
                        const receipt=(status,room,base=timed)=>({
                            status,stage,attempt,turnStart:!activeToolDepth && attempt===1,sent:false,
                            worldId:recallTurn.assessment.worldId || recallTurn.picks[0]?.ref.world,
                            baseTokens:room?.baseTokens ?? null,roomTokens:room?.total ?? null,extraTokens:0,storyChars:0,briefChars:0,
                            limit:room?.inputLimit,capacitySource:room?.limitSource,margin:room?.margin,outputReserve:room?.outputReserve,
                            toolReserve:room?.toolReserve,calibrated:room?.calibrated,localTokens:room?.localTokens,assemblyMs:Math.round(performance.now()-assemblyStart),
                            ...(worldApi?.grepReceipt(base,recallTurn.grepIds) || {grep:'absent',grepCounts:{hit:0,empty:0,error:0}})
                        });
                        const hold=(status,room,base)=>{
                            if(requestSignal.aborted || !sameScope())throw createAbortReason();
                            recordWorldReceipt(receipt(status,room,base));
                            throw Object.assign(new Error('本次跨线回忆已暂停，请查看聊天中的提示。'),{recallBlocked:true});
                        };
                        if(!worldApi || !capacity?.current() || !allowWorldRecall())hold('source_invalid');
                        const room=capacity.room(timed,tools);
                        if(recallTurn.assessment.status==='source_invalid')hold('source_invalid',room);
                        if(recallTurn.reference && !recallTurn.picks.length)hold(recallTurn.assessment.status,room);
                        if(!recallTurn.picks.length) {
                            const status=recallTurn.assessment.status;
                            const note=worldApi.followup(userQuery)?
                                '用户正在追问已经谈起的番外。本轮没有核验到更晚的剧情，别虚构后续，也别因此否认记得这篇番外。':
                                '用户提到了平行世界。本轮没有核验到对应剧情，细节不清楚时自然询问，不补写为主线经历。';
                            const copy=withWorldInstruction(timed,note);
                            if(capacity.room(copy,tools).rawInputExceeded)hold('capacity_insufficient',room);
                            measurement=capacity.measure(copy,tools);
                            pendingReceipt=receipt(status,room);
                            pendingReceipt.extraTokens=Math.max(0,measurement.localTokens-room.localTokens);
                            return copy;
                        }
                        const result=await worldApi.composeRecall({messages:timed,tools,index:finalInputIndex(timed),
                            picks:recallTurn.picks,query:userQuery,capacity,grepIds:recallTurn.grepIds,canContinue:requestTools.length>0,signal:requestSignal});
                        // The fitted ranges are slices of these originals. Revalidate the entire
                        // plan at the last await, including material referenced by earlier signed calls.
                        const confirmed=await worldApi.refresh(recallTurn.picks,generationCharacterId,requestSignal);
                        if(confirmed.length!==recallTurn.picks.length || !allowWorldRecall() || !capacity.current())hold('source_invalid',result.room);
                        if(!result.messages)hold(result.status,result.room,result.base);
                        liveWorldPicks=result.picks;
                        if(requestSignal.aborted || !sameScope())throw createAbortReason();
                        pendingReceipt=receipt(result.status,result.room,result.base);
                        pendingReceipt.extraTokens=result.extraTokens;
                        for(const p of liveWorldPicks)pendingReceipt[p.ref.range.brief?'briefChars':'storyChars']+=Array.from(p.excerpt).length;
                        measurement=result.measured;
                        return result.messages;
                    },
                    mailbox: mailbox ? { http: status => RPHubMailbox.trace('http', proactive.messageId, status) } : undefined,
                    onDispatch: mailbox ? proactive.markDispatched : !recallTurn.retrieving || !recallTurn.enabled ? undefined : () => {
                        if(!pendingReceipt)return;
                        if(!allowWorldRecall() || !capacity?.current())throw createAbortReason();
                        if(recallTurn.origin==='follow' && linked)followParents.set(latestUserMessage,previous);
                        if(recallTurn.reference){
                            if(recallTurn.reference.mode==='once')turnReferences.set(latestUserMessage,recallTurn.reference);
                            if(referenceChoice.value===recallTurn.reference){
                                if(referenceChoice.value.mode==='once')referenceChoice.value=null;
                                else usedChoice=referenceChoice.value;
                            }
                        }
                        pendingReceipt.sent=true;
                        recordWorldReceipt(pendingReceipt);
                    },
                    logResponse: true,
                    // On a tool-enabled turn keep shape and counts only. Inspect the same
                    // main content as the bubble, including inline image and HTML card markup.
                    toolReplyDiagnostic: requestTools.length || activeToolDepth ? {
                        depth: activeToolDepth, closing: !allowFurtherTools,
                        visibleLength: visibleReplyLength
                    } : null,
                    maxAttempts: proactive ? 1 : 3,
                    replyInTool: isTruncationEnabled.value,
                    tools: [...buildActiveToolDefinitions(requestTools),...(archiveOffered?[await ChantArchive.toolDefinition(chatHistory.value,latestUserMessage.id,mediaLease)]:[])],
                    requireTool: activeToolDepth === 0 && requestTools.some(t=>!['family-calendar','family-journal'].includes(t.type)) && getActiveToolAggressiveness() === 'force',
                    temperature: settings.temperature,
                    reasoningEffort: settings.reasoningEffort,
                    stream: settings.stream,
                    signal: requestSignal,
                    onDelta: async ({ content: rawContent, reasoning, toolCalls }) => {
                        if(archiveOffered&&toolCalls)toolCalls=toolCalls.filter(c=>c.function?.name!==ChantArchive.toolName);
                        if (proactive && !proactive.isCurrent()) throw createAbortReason();
                        if (mailbox) return; // Display once, after validation and commit.
                        const content = !assistantMessage && !String(rawContent).trim() ? '' : rawContent;
                        if (!content && !reasoning && !toolCalls?.length) return;

                        let seededContent = false;
                        let seededReasoning = false;
                        if (!assistantMessage) {
                            assistantMessage = ensureAssistantMessage(content, reasoning);
                            stampReplyTime();
                            seededContent = !!content;
                            seededReasoning = !!reasoning;
                            if (seededReasoning) {
                                isThinking.value = true;
                            }
                            if (seededContent && !reasoning) {
                                isThinking.value = false;
                                collapseNativeReasoning(assistantMessage);
                            }
                            await nextTick();
                        }
                        if (reasoning && !seededReasoning) {
                            // 原生思考中的文字标签不能改变 API 已指定的通道。
                            appendAssistantText(assistantMessage, 'reasoning', reasoning);
                            isThinking.value = true;
                        }
                        if (content && !seededContent) {
                            appendAssistantText(assistantMessage, 'content', content);
                            stampReplyTime();
                            isThinking.value = false;
                            collapseNativeReasoning(assistantMessage);
                        }
                        if (toolCalls?.length) syncNativeActiveToolUis(assistantMessage, toolCalls, requestToolUis, requestTools);
                    }
                }, activeToolDepth > 0 ? 'tool_continuation' : 'chat');
                if (requestSignal.aborted || (proactive && !proactive.isCurrent())) throw createAbortReason();
                lens?.response(responseResult.toolCalls?.length,responseResult.finishReason);
                if(archiveOffered){
                    const calls=responseResult.toolCalls.filter(call=>call.function?.name===ChantArchive.toolName);
                    if(calls.length){
                        responseResult.toolCalls=responseResult.toolCalls.filter(call=>call.function?.name!==ChantArchive.toolName);
                        const completedCalls=calls.flatMap(call=>{
                            try{const item=JSON.parse(call.function.arguments);return item&&typeof item==='object'?[item]:[]}catch{return []}
                        });
                        const args=completedCalls[0];
                        const complete=['stop','tool_calls'].includes(responseResult.finishReason);
                        if(complete&&args){
                            archiveQuotes=completedCalls.flatMap(item=>Array.isArray(item.sent)?item.sent:[]);
                            archiveScene=completedCalls.at(-1).scene;
                        }
                        if(!responseResult.toolCalls.length){
                            if(!responseResult.content?.trim()){
                                if(!complete||typeof args?.reply!=='string'||!args.reply.trim())throw Error('这次没有收到完整回复。');
                                responseResult.content=args.reply;
                                if(responseResult.isStream){
                                    if(assistantMessage)appendAssistantText(assistantMessage,'content',args.reply);
                                    else assistantMessage=ensureAssistantMessage(args.reply);
                                    stampReplyTime();
                                }
                            }
                        }else if(responseResult.assistantMessage?.tool_calls){
                            responseResult.assistantMessage.tool_calls=responseResult.toolCalls.map(({index,...call})=>call);
                        }
                    }
                }
                if (activeToolDepth > 0 && !responseResult.toolCalls.length
                    && !visibleReplyLength(responseResult.content)) {
                    throw new Error('工具调用完成，但本次续答没有可显示的正文。');
                }
                if(capacity?.current() && measurement && ['stop','tool_calls'].includes(responseResult.finishReason)) {
                    const input=window.RPHubChannelCapacity.calibrationInput(responseResult.usage);
                    if(input!==null)capacity.record(measurement,input);
                }
                if (mailbox || !responseResult.isStream) {
                    const { content, reasoning } = responseResult;
                    isThinking.value = !!(reasoning && !content);
                    if (content || reasoning) {
                        assistantMessage = ensureAssistantMessage(content, reasoning);
                        stampReplyTime();
                        const hasReasoning = !!String(assistantMessage.reasoning || '').trim();
                        const hasContent = !!String(assistantMessage.content || '').trim();
                        isThinking.value = hasReasoning && !hasContent;
                        const hasReasoningAndContent = hasReasoning && hasContent;
                        if (!continuingAssistantMessage) {
                            assistantMessage.isReasoningOpen = !hasReasoningAndContent;
                            assistantMessage.isReasoningAutoCollapsed = hasReasoningAndContent;
                        } else if (hasReasoningAndContent) {
                            collapseNativeReasoning(assistantMessage);
                        }
                    }
                }
                if (mailbox && responseResult.toolCalls.length) throw RPHubMailbox.contentError('tool');
                if (responseResult.toolCalls.length) {
                    assistantMessage = ensureAssistantMessage();
                    syncNativeActiveToolUis(assistantMessage, responseResult.toolCalls, requestToolUis, requestTools, true);
                    toolResponse = responseResult;
                    activeToolHandoffPending.value = true;
                }
                if (mailbox) mailboxBody = RPHubMailbox.independent(responseResult.content,chatHistory.value);
                const duration = Date.now() - generationStartTime;

                if (assistantMessage) {
                    generatedAssistantMessageId = assistantMessage.id;
                    if (!mailbox && !toolResponse && !worldDiscussion && settings.uiTemplateEnabled && settings.uiTemplateMainModelAnalysis) {
                        applyMainModelUiTemplateUpdates(assistantMessage, requestModel);
                    }

                    if (!mailbox) {
                        recentGenerationTimes.value.push({ id: assistantMessage.id, duration });
                        if (recentGenerationTimes.value.length > 5) recentGenerationTimes.value.shift();
                    }
                }
            } catch (error) {
                generationFailed = true;
                for (const toolUi of requestToolUis.values()) {
                    toolUi.status = 'error';
                    toolUi.error = error.name === 'AbortError' ? '生成已中止' : (error.message || '工具调用未完整返回');
                }
                const cancelled = error.name === 'AbortError';
                const errorMessage = cancelled ? '生成已中止' : (error.message || '生成失败');
                if (mailbox) {
                    RPHubMailbox.trace(cancelled ? 'cancelled' : error.mailboxReason || 'channel_error', proactive.messageId);
                    if (!cancelled) recordMailboxIssue(generationCharacterId, proactive.messageId, error.mailboxReason || 'channel');
                } else if (proactive && !cancelled) showToast(`主动消息失败，本次回访不再重试：${errorMessage}`, 'warning');
                const targetMessage = assistantMessage || continuingAssistantMessage;
                if(error.contextLimitExceeded && pendingReceipt && sameScope()) {
                    recordWorldReceipt({...pendingReceipt,status:'capacity_rejected',sent:false,turnStart:false,
                        extraTokens:0,storyChars:0,briefChars:0,providerRejected:true});
                }
                if (cancelled) {
                    wasCancelled = true;
                    showToast('生成已中止', 'info');
                    isGenerating.value = false;
                    isThinking.value = false;
                }
                if (error.recallBlocked) {
                    if(continuationToolCall) {
                        continuationToolCall.status='error';
                        continuationToolCall.error='本次跨线回忆已暂停';
                    }
                } else if (targetMessage) {
                    appendAssistantResponseError(targetMessage, errorMessage);
                    if (continuingAssistantMessage) activeToolContinuationHasResponse.value = true;
                } else if (!proactive) {
                    chatHistory.value.push({ role: 'system', name: currentCharacter.value.name, content: errorMessage, skipReveal: true, shouldAnimate: true });
                }
            } finally {
                if (!mailbox && assistantMessage?.content) {
                    const styleFilterHits = [];
                    assistantMessage.content = filterBlockedStyleText(assistantMessage.content, {
                        log: !mailbox,
                        collect: styleFilterHits
                    });
                    const previousHits = continuingAssistantMessage && Array.isArray(assistantMessage.styleFilterHits)
                        ? assistantMessage.styleFilterHits
                        : [];
                    const combinedHits = [...previousHits, ...styleFilterHits]
                        .map(normalizeStyleFilterHit)
                        .filter(Boolean);
                    if(committedReceipt && parseCot(assistantMessage.content).main===previousText){
                        // The style filter removed this stage's entire visible text.
                        for(const [key,value] of [['worldRecallReceiptVersion',priorReceipt?.version],
                            ['worldRecallSources',priorReceipt?.sources],['worldRecallSourceGroups',priorReceipt?.groups]]) {
                            if(value===undefined)delete assistantMessage[key];
                            else assistantMessage[key]=value;
                        }
                    }
                    if (combinedHits.length) assistantMessage.styleFilterHits = combinedHits;
                    else delete assistantMessage.styleFilterHits;
                }
                if (continuationToolCall && continuationToolCall.status === 'continuing') {
                    continuationToolCall.status = 'done';
                }
                if (mailbox) {
                    if (!generationFailed && !wasCancelled && !requestSignal.aborted && proactive.isCurrent()) {
                        const letter = {
                            id: proactive.messageId, characterId: generationCharacterId,
                            characterName: currentCharacter.value?.name || '',
                            content: mailboxBody,
                            createdAt: Date.now(), sourceMainScopeId: generationScope,
                            sourceMainMessageId: generationHistory.at(-1)?.id || null,
                            developmentTest: proactive.developmentTest === true
                        };
                        RPHubMailbox.keepDraft(letter);
                        try {
                            await RPHubMailbox.append(getMainDb(), letter, requestSignal);
                        } catch (error) {
                            if (requestSignal.aborted || !proactive.isCurrent()) {
                                RPHubMailbox.removeDraft(RPHubMailbox.draftKey(letter));
                                throw error;
                            }
                            refreshMailboxDrafts();
                            RPHubMailbox.trace(error.mailboxContent ? 'content_rejected' : 'save_unconfirmed', proactive.messageId);
                            recordMailboxIssue(generationCharacterId, proactive.messageId, error.mailboxReason || 'storage');
                            throw error;
                        }
                        RPHubMailbox.removeDraft(RPHubMailbox.draftKey(letter));
                        RPHubMailbox.trace('saved', proactive.messageId);
                        if (proactive.isCurrent()) {
                            showMailbox.value = true;
                            if (await refreshMailbox(proactive.messageId)) showToast('老公的新留言已放进留言箱 💌', 'success');
                        }
                    }
                } else {
                    collapseActiveNativeReasoning();
                    const saved=await saveChatHistoryNow(generationScope, generationHistory);
                    if(lens && saved && sameScope() && !generationFailed && !wasCancelled && !toolResponse && !requestSignal.aborted)
                        lens.reply(assistantMessage?.id);
                    if(saved && mainInput && sameScope() && !generationFailed && !wasCancelled && !toolResponse &&
                       !requestSignal.aborted && allowWorldRecall() && assistantMessage?.worldRecallSources?.length &&
                       assistantMessage===chatHistory.value.at(-1) && !scope.exit)groundedReply=assistantMessage;
                    if(saved && lifeTicket && !worldDiscussion && sameScope() && !generationFailed && !wasCancelled &&
                       !requestSignal.aborted && !toolResponse && !archiveQuotes?.length && assistantMessage?.id){
                        try{
                            if(!journalForeign(assistantMessage))globalThis.ChantConnection?.completed?.(lifeTicket,latestUserMessage.id,assistantMessage.id,!!(memorySettings.enabled&&memorySettings.classicModel));
                        }catch{}
                    }
                    if(saved && (archiveOffered||resumesArchive) && sameScope() && !worldDiscussion && !recallTurn.reference &&
                        generationCharacterId===globalThis.ChantLab?.owner() && !generationFailed && !wasCancelled &&
                        !requestSignal.aborted && assistantMessage?.id){
                        if(toolResponse){
                            archiveTurns.set(recallTurn,{owner:generationCharacterId,user:latestUserMessage,reply:assistantMessage.id,
                                lease:mediaLease,quotes:archiveQuotes,scene:archiveScene});
                        }else{
                            archiveTurns.delete(recallTurn);
                            try{await ChantArchive.capture(latestUserMessage.id,assistantMessage.id,archiveQuotes,archiveScene,mediaLease)}
                            catch{showToast('部分微信还没核对好，点这轮消息的「补存微信」查看。','warning')}
                        }
                    }
                }
                if (!proactive) recordProactiveInteraction();
                else if (!mailbox && assistantMessage?.content) {
                    await RPHubProactive.touch(getMainDb(), generationCharacterId, Date.now())
                        .catch(error => console.warn('[主动消息] 记录互动失败', error));
                }
                isThinking.value = false;
                isGenerating.value = false;
                isReceiving.value = false;
                if (!continueAssistantMessageId || activeToolContinuationMessageId.value === continueAssistantMessageId) {
                    activeToolContinuationMessageId.value = null;
                    activeToolContinuationToolCallId.value = null;
                    activeToolContinuationHasResponse.value = false;
                }
                abortController.value = null;
                if (waitTimer) {
                    clearInterval(waitTimer);
                    waitTimer = null;
                }

                wasCancelled ||= requestSignal.aborted;
                const activeToolContinued = !wasCancelled && !generationFailed && toolResponse
                    ? await handleActiveToolCallFromAssistant(assistantMessage, toolResponse, requestToolUis, requestTools, activeToolDepth, recallTurn, calendarTurn)
                    : false;
                if (!activeToolContinued) {
                    resetActiveToolResultContext();
                    activeToolHandoffPending.value = false;
                }
                const needsPostGenerationTurns = !mailbox && !wasCancelled && !generationFailed
                    && !toolResponse
                    && ((settings.uiTemplateEnabled && generatedAssistantMessageId)
                        || memorySettings.enabled);
                const hasCompletedTurns = !activeToolContinued && needsPostGenerationTurns && buildConversationTurnSnapshot().turns.length > 0;

                if (hasCompletedTurns && settings.uiTemplateEnabled && generatedAssistantMessageId && !settings.uiTemplateMainModelAnalysis) {
                    nextTick(() => {
                        updateUiTemplatesFromChat({ targetMessageId: generatedAssistantMessageId });
                    });
                }

                // 记忆提取：在对话正常完成后异步提取记忆（用户取消时不触发）
                if (hasCompletedTurns && memorySettings.enabled) {
                    nextTick(startAutomaticMemoryPatrol);
                }
            }
            } finally {
                // Also clean up if prompt/context preparation fails before the API try block.
                stopRecallGuard?.();
                isGenerating.value = false;
                isReceiving.value = false;
                isThinking.value = false;
                if (waitTimer) { clearInterval(waitTimer); waitTimer = null; }
                abortController.value = null;
            }
        };

        // Manual-confirmation pilot. No background timers or synthetic user messages.
        const proactiveSettings = reactive({ ...RPHubProactive.defaults });
        const proactiveOffer = ref(null);
        const showMailbox = ref(false);
        const mailboxMessages = ref([]);
        const mailboxLoading = ref(false);
        const mailboxLoadError = ref('');
        const mailboxIssue = ref(null);
        const mailboxDrafts = ref([]);
        let mailboxExpiryTimer;
        const refreshMailboxDrafts = () => {
            clearTimeout(mailboxExpiryTimer);
            mailboxDrafts.value = RPHubMailbox.draftsFor(currentCharacter.value?.uuid);
            const next = mailboxDrafts.value.at(-1);
            if (next) mailboxExpiryTimer = setTimeout(refreshMailboxDrafts, Math.max(1, next.expiresAt - Date.now()));
        };
        // iOS may suspend timers while the app is closed.
        RPHubMailbox.draftsFor(null);
        window.addEventListener('pageshow', refreshMailboxDrafts);
        const restoreMailboxDraft = async key => {
            const owner = currentCharacter.value?.uuid;
            const draft = RPHubMailbox.draftsFor(owner).find(item => item.key === key);
            if (!draft) {
                refreshMailboxDrafts();
                showToast('这份临时副本已取走或已到期。', 'info');
                return;
            }
            try {
                const saved = await RPHubMailbox.append(getMainDb(), draft.record);
                if (saved.content !== draft.record.content) {
                    showToast('留言箱里已有一封编号相同、内容不同的信。两份都已保留。', 'warning');
                    return;
                }
                RPHubMailbox.removeDraft(key);
                refreshMailboxDrafts();
                if (currentCharacter.value?.uuid === owner && await refreshMailbox(saved.id))
                    showToast('原信已放进留言箱。', 'success');
            } catch {
                refreshMailboxDrafts();
                showToast('原信还没能存好，可以先打开副本复制正文。', 'warning');
            }
        };
        const deleteLetter = message => {
            const owner=currentCharacter.value?.uuid;
            confirmAction('删除这封小纸条？其他留言和聊天都不会变。',async()=>{
                if(currentCharacter.value?.uuid!==owner)return;
                try{
                    await navigator.locks.request('rp-hub-local-data-v1',{mode:'shared'},()=>RPHubMailbox.remove(getMainDb(),owner,message));
                    if(currentCharacter.value?.uuid!==owner)return;
                    mailboxMessages.value=mailboxMessages.value.filter(m=>m.id!==message.id);
                    if(showMailbox.value)await refreshMailbox();
                    showToast('已删除这封小纸条。','success');
                }catch{showToast('没能确认删除，请重新打开留言箱核对。','warning')}
            });
        };
        const discardMailboxDraft = key => {
            const owner = currentCharacter.value?.uuid;
            confirmAction('丢弃这份小纸条的临时副本？', () => {
                if (currentCharacter.value?.uuid !== owner) return;
                const draft = RPHubMailbox.draftsFor(owner).find(item => item.key === key);
                if (draft) {
                    RPHubMailbox.removeDraft(key);
                    if (mailboxIssue.value?.id === draft.record.id) dismissMailboxIssue();
                }
                refreshMailboxDrafts();
            });
        };
        const recordMailboxIssue = (owner, id, reason) => {
            const issue = RPHubMailbox.rememberIssue(owner, id, reason);
            if (currentCharacter.value?.uuid === owner) {
                mailboxIssue.value = issue;
                showToast(RPHubMailbox.issueMessages[reason], 'warning');
            }
        };
        const dismissMailboxIssue = () => {
            if (!mailboxIssue.value) return;
            RPHubMailbox.clearIssue(currentCharacter.value?.uuid, mailboxIssue.value.id);
            mailboxIssue.value = null;
        };
        const mailboxDevelopmentEnabled = ref(false); // intentionally not persisted; reset on every reload
        let mailboxLoadEpoch = 0;
        const refreshMailbox = async (savedId = null) => {
            const epoch = ++mailboxLoadEpoch;
            const id = currentCharacter.value?.uuid;
            mailboxLoadError.value = '';
            if (!id) return;
            refreshMailboxDrafts();
            mailboxIssue.value = RPHubMailbox.readIssue(id) || mailboxIssue.value;
            mailboxLoading.value = true;
            try {
                const read = async () => {
                    const messages = await RPHubMailbox.read(getMainDb(), id);
                    if (savedId && !messages.some(message => message.id === savedId)) throw new Error('Missing saved note');
                    return messages;
                };
                let messages;
                try { messages = await read(); }
                catch (error) {
                    if (!savedId || epoch !== mailboxLoadEpoch) throw error;
                    RPHubMailbox.trace('read_failed', savedId);
                    messages = await read();
                }
                if (epoch !== mailboxLoadEpoch || currentCharacter.value?.uuid !== id) return false;
                mailboxMessages.value = messages;
                for (const draft of mailboxDrafts.value) {
                    if (messages.some(m => m.id === draft.record.id && m.content === draft.record.content))
                        RPHubMailbox.removeDraft(draft.key);
                }
                if (mailboxDrafts.value.length) refreshMailboxDrafts();
                if (mailboxIssue.value && messages.some(m => m.id === mailboxIssue.value.id ||
                    (mailboxIssue.value.reason!=='storage' && m.createdAt>mailboxIssue.value.at))) dismissMailboxIssue();
                mailboxLoadError.value = '';
                return true;
            } catch (_) {
                if (epoch === mailboxLoadEpoch) {
                    RPHubMailbox.trace('read_failed', savedId);
                    mailboxLoadError.value = savedId ? '小纸条已经收好，暂时没能打开。' : '暂时没能打开留言箱。';
                }
                return false;
            } finally {
                if (epoch === mailboxLoadEpoch) mailboxLoading.value = false;
            }
        };
        const openMailbox = async () => { showMailbox.value = true; await refreshMailbox(); };
        watch(() => currentCharacter.value?.uuid, () => {
            showMailbox.value = false;
            mailboxMessages.value = [];
            mailboxIssue.value = null;
            clearTimeout(mailboxExpiryTimer);
            mailboxDrafts.value = [];
            mailboxLoadError.value = '';
            ++mailboxLoadEpoch;
        });
        let proactiveReady = false;
        let proactiveVisitConsumed = false;
        let proactiveHiddenAt = null;
        let proactiveCheckEpoch = 0;
        const proactiveConfigKey = 'rp_hub_proactive_config_v1';
        const proactiveScopeReady = () => proactiveReady && !_isApplyingCharacterScopedData
            && switchingCharacterIndex.value === -1 && !storyBranchSwitching.value
            && !isConversationBusy.value && currentView.value === 'chat'
            && document.visibilityState === 'visible'
            && activeStoryBranchId.value === STORY_BRANCH_MAIN_ID && !!currentCharacter.value?.uuid;
        const proactiveOfferVisible = computed(() => !!proactiveOffer.value && proactiveScopeReady()
            && proactiveSettings.enabled && !proactiveVisitConsumed
            && proactiveOffer.value.id === currentCharacter.value?.uuid);
        const checkProactiveOffer = async () => {
            const epoch = ++proactiveCheckEpoch;
            proactiveOffer.value = null;
            if (!proactiveScopeReady() || proactiveVisitConsumed) {
                if (!proactiveVisitConsumed && proactiveSettings.enabled && document.visibilityState === 'visible')
                    RPHubMailbox.trace('not_ready');
                return;
            }
            const id = currentCharacter.value.uuid;
            try {
                const state = await RPHubProactive.read(getMainDb());
                if (epoch !== proactiveCheckEpoch || !proactiveScopeReady() || currentCharacter.value?.uuid !== id) return;
                const now = Date.now();
                if (!state.characters[id]) {
                    // Existing histories have no reliable real-world timestamp: start observing now.
                    await RPHubProactive.touch(getMainDb(), id, now);
                    return;
                }
                if (chatHistory.value.some(message => message.role === 'user')
                    && RPHubProactive.eligible(state, id, RPHubProactive.normalize(proactiveSettings), now)) {
                    proactiveOffer.value = { id, lastInteraction: state.characters[id].lastInteraction,
                        history: chatHistory.value, length: chatHistory.value.length };
                } else if (proactiveSettings.enabled) {
                    RPHubMailbox.trace('not_eligible');
                }
            } catch (error) {
                RPHubMailbox.trace('eligibility_read_failed');
            }
        };
        const recordProactiveInteraction = (id = currentCharacter.value?.uuid) => {
            proactiveOffer.value = null;
            ++proactiveCheckEpoch;
            if (!proactiveReady || !id || activeStoryBranchId.value !== STORY_BRANCH_MAIN_ID) return;
            // Store even while disabled, so enabling later has a genuine baseline.
            RPHubProactive.touch(getMainDb(), id, Date.now()).catch(error => console.warn('[主动消息] 记录互动失败', error));
        };
        const confirmProactiveMessage = async ({ developmentTest = false } = {}) => {
            const offer = proactiveOffer.value;
            const canConfirm = developmentTest
                ? mailboxDevelopmentEnabled.value && proactiveSettings.enabled && proactiveScopeReady()
                : proactiveOfferVisible.value;
            if (!offer || !canConfirm || chatHistory.value !== offer.history
                || chatHistory.value.length !== offer.length || !settings.apiUrl || !settings.apiKey || !settings.model) {
                RPHubMailbox.trace('not_ready');
                showToast('请先回到主线聊天，确认聊天模型已设置好，再来收小纸条。', 'warning');
                return;
            }
            const scope = getCurrentStoryBranchScopeId();
            const epoch = _characterSwitchEpoch;
            const isCurrent = () => currentCharacter.value?.uuid === offer.id
                && getCurrentStoryBranchScopeId() === scope && chatHistory.value === offer.history
                && epoch === _characterSwitchEpoch && !storyBranchSwitching.value
                && switchingCharacterIndex.value === -1;
            if (proactiveBusy.value) return;
            const messageId = generateUUID();
            let dispatched = false;
            let reservation;
            const markDispatched = kind => {
                if (!isCurrent() || !proactiveSettings.enabled || document.visibilityState !== 'visible') throw createAbortReason();
                dispatched = true;
                RPHubMailbox.trace(kind === 'embedding' ? 'embedding_dispatched' : 'dispatched', messageId);
            };
            proactiveBusy.value = true;
            proactiveVisitConsumed = true;
            proactiveOffer.value = null;
            try {
                // Reject a stale tab before the existing full-history save can overwrite newer content.
                const storedHistory = await getScopedStoredValue('chat', scope);
                const signature = messages => JSON.stringify((messages || []).filter(Boolean).map(message => ({
                    id: message.id, role: message.role, content: message.content,
                    reasoning: message.reasoning, images: message.imageAttachments
                })));
                if (!isCurrent() || signature(storedHistory) !== signature(offer.history)) {
                    showToast('会话记录已变化或尚未保存，请刷新确认后再回访', 'warning');
                    return;
                }
                const now = Date.now();
                reservation = await RPHubProactive.claim(getMainDb(), offer.id,
                    RPHubProactive.normalize(proactiveSettings), now, offer.lastInteraction,
                    { developmentTest, receipt: true, expectedSerial: offer.attemptSerial || 0 });
                if (!reservation) {
                    RPHubMailbox.trace('not_eligible', messageId);
                    showToast('这次暂时不能再收小纸条，稍后回来看一眼吧。', 'info');
                    return;
                }
                if (!isCurrent() || !proactiveSettings.enabled
                    || chatHistory.value.length !== offer.length || document.visibilityState !== 'visible') return;
                await generateResponse(now, { proactive: { scope, history: offer.history, isCurrent,
                    mailbox: true, messageId, markDispatched, developmentTest, lastInteraction: offer.lastInteraction,
                    instruction: RPHubMailbox.prompt(offer.lastInteraction, now) } });
            } catch (error) {
                if (isCurrent() && mailboxIssue.value?.id !== messageId) {
                    showToast(dispatched ? '这次没能确认小纸条是否收好，可以先打开留言箱看看。' : '这次没能发出请求，稍后回到聊天再看看吧。', 'warning');
                }
            } finally {
                try {
                    if (!dispatched) {
                        RPHubMailbox.trace('not_dispatched', messageId);
                        if (reservation) {
                            if (await RPHubProactive.releaseUnsent(getMainDb(), offer.id, reservation)) {
                                showToast('这次没有发出请求，名额已留好。', 'info');
                            } else {
                                RPHubMailbox.trace('reservation_changed', messageId);
                                showToast('这次没有发出请求，但名额记录已变化。请稍后再看。', 'info');
                            }
                        }
                        proactiveVisitConsumed = false;
                    }
                } catch {
                    showToast('暂时无法核对本次名额，请稍后再打开。', 'warning');
                } finally {
                    proactiveBusy.value = false;
                }
            }
        };
        const requestMailboxDevelopmentTest = async () => {
            if (!mailboxDevelopmentEnabled.value || !proactiveSettings.enabled || !proactiveScopeReady()
                || !chatHistory.value.some(message => message.role === 'user')) return;
            const id = currentCharacter.value.uuid;
            const history = chatHistory.value;
            try {
                let state = await RPHubProactive.read(getMainDb());
                if (!state.characters[id]) {
                    await RPHubProactive.touch(getMainDb(), id, Date.now());
                    state = await RPHubProactive.read(getMainDb());
                }
                if (!proactiveScopeReady() || currentCharacter.value?.uuid !== id || chatHistory.value !== history) return;
                proactiveOffer.value = { id, history, length: history.length,
                    lastInteraction: state.characters[id].lastInteraction,
                    attemptSerial: state.characters[id].attemptSerial || 0 };
                await confirmProactiveMessage({ developmentTest: true });
            } catch (_) { showToast('暂时没能准备好这次留言，稍后重新打开看看。', 'warning'); }
        };
        const handleProactiveVisibility = () => {
            if (document.visibilityState === 'hidden') {
                proactiveHiddenAt = Date.now();
                proactiveOffer.value = null;
                ++proactiveCheckEpoch;
            } else {
                if (proactiveHiddenAt !== null && Date.now() - proactiveHiddenAt >=
                    RPHubProactive.normalize(proactiveSettings).intervalHours * 3600000) proactiveVisitConsumed = false;
                proactiveHiddenAt = null;
                checkProactiveOffer();
            }
        };
        const handleProactivePageShow = () => handleProactiveVisibility();
        watch(isConversationBusy, (busy, previous) => {
            if (!busy && previous) checkProactiveOffer();
        }, { flush: 'sync' });
        watch(proactiveSettings, () => {
            if (!proactiveReady) return;
            try { localStorage.setItem(proactiveConfigKey, JSON.stringify(RPHubProactive.normalize(proactiveSettings))); }
            catch (_) { showToast('主动消息设置无法保存，本次回访将禁用', 'warning'); proactiveSettings.enabled = false; }
            checkProactiveOffer();
        });
        watch([() => currentCharacter.value?.uuid, activeStoryBranchId, switchingCharacterIndex,
            storyBranchSwitching, currentView], checkProactiveOffer);

        // --- Memory Extraction ---
        let _classicBatchExtractAbort = null;
        let _classicExtractionEpoch = 0;
        let _classicBatchRescanRequested = false;
        const _classicSummaryInFlightKeys = new Set();

        const getMemoryEmbeddingModel = () => String(memorySettings.embeddingModel || '').trim();
        const memoryMessageSources = message => {
            if (!message) return [];
            const indexes = message._sourceIndexes || [];
            return indexes.length
                ? indexes.map(index => chatHistory.value[index]).filter(source => source?.role === message.role)
                : [message];
        };
        const visibleMemoryText = source =>
            stripMemoryCitations(stripNextResponsePrompt(stripUiTemplateContextInjection(parseCot(source.content || '').main)));
        const getMemoryMessageText = message => memoryMessageSources(message)
            .map(source => appendMessageImageDescriptions(source, visibleMemoryText(source)))
            .filter(Boolean).join('\n\n');

        const getClassicTurnSourceIds = (turnInfo, role, rows = chatHistory.value) => {
            const sourceIndexes = turnInfo?.[role]?._sourceIndexes || [];
            return sourceIndexes
                .map(index => rows[index])
                .filter(message => message?.role === role && message.id)
                .map(message => message.id);
        };

        const ensureConversationMessageIds = async (rows = chatHistory.value) => {
            const snapshot = buildConversationTurnSnapshot(rows, { includeSystem: false });
            let changed = false;
            snapshot.turns.forEach(turnInfo => {
                turnInfo.sourceIndexes.forEach(index => {
                    const message = rows[index];
                    if (!message || !['user', 'assistant'].includes(message.role) || message.id) return;
                    message.id = generateUUID();
                    changed = true;
                });
            });
            if (changed && rows === chatHistory.value) await saveChatHistoryNow();
            return changed
                ? buildConversationTurnSnapshot(rows, { includeSystem: false })
                : snapshot;
        };

        const hasClassicMemoryForJob = (job) => {
            const targetIds = new Set(job.sourceAssistantIds);
            return classicMemories.value.some(memory => {
                const memoryIds = memory.sourceAssistantIds || [];
                if (targetIds.size > 0 && memoryIds.some(id => targetIds.has(id))) return true;
                return targetIds.size === 0 && Number(memory.turn) === Number(job.turn);
            });
        };

        const buildClassicSummaryJob = (snapshot, targetIndex) => {
            const turns = snapshot.turns;
            const targetTurn = turns[targetIndex];
            if (!targetTurn || !currentCharacter.value?.uuid) return null;

            let discussion = {};
            const contextTurns = turns.slice(Math.max(0, targetIndex - 3), targetIndex + 1).map(turnInfo => {
                const userRows = memoryMessageSources(turnInfo.user);
                const assistantRows = memoryMessageSources(turnInfo.assistant);
                const rows = [...userRows, ...assistantRows];
                const isTarget = turnInfo === targetTurn;
                let userContent, assistantContent;
                if (rows.some(row => row.worldDiscussion)) {
                    // Even the unmarked half of a mixed turn can recount the other world's plot.
                    const inMain = activeStoryBranchId.value === STORY_BRANCH_MAIN_ID;
                    const dialogue = rows.map(row => ({role:row.role, worldDiscussion:!!row.worldDiscussion, content:visibleMemoryText(row)}));
                    const localSummary = inMain ? window.RPHubDialogueMemory.turnSummary(dialogue) : worldDiscussionNote;
                    userContent = userRows.length ? '用户在主线参与了本轮对话。' : '';
                    assistantContent = assistantRows.some(row => visibleMemoryText(row).trim()) ? localSummary : '';
                    const origins=[...new Set(assistantRows.map(row=>row.discussionOrigin).filter(Boolean))];
                    if (isTarget) discussion = {
                        ...(origins.length===1 ? {discussionOrigin:origins[0]} : {}),
                        worldDiscussion: true, ...(inMain ? {dialogueMemoryVersion:1} : {}), localSummary,
                        worldRecallSources: rows.flatMap(row => row.worldRecallSources || [])
                    };
                } else {
                    userContent = getMemoryMessageText(turnInfo.user);
                    assistantContent = getMemoryMessageText(turnInfo.assistant);
                }
                return {turn:turnInfo.turn, isTarget, userContent, assistantContent};
            });
            const targetContext = contextTurns[contextTurns.length - 1];
            if (!targetContext?.assistantContent || (!targetContext.userContent && !targetTurn.assistant?.proactive)) return null;

            const sourceUserIds = getClassicTurnSourceIds(targetTurn, 'user');
            const sourceAssistantIds = getClassicTurnSourceIds(targetTurn, 'assistant');
            return {
                characterId: currentCharacter.value.uuid,
                storyScopeId: getCurrentStoryBranchScopeId(),
                epoch: _classicExtractionEpoch,
                turn: targetTurn.turn,
                contextTurns,
                ...discussion,
                sourceUserIds,
                sourceAssistantIds,
                sourceUserText: discussion.worldDiscussion ? targetContext.userContent : (targetTurn.user?._sourceIndexes || [])
                    .map(index => chatHistory.value[index])
                    .filter(message => message?.role === 'user')
                    .map(message => String(message.content || ''))
                    .join('\n\n') || String(targetTurn.user?.content || ''),
                sourceAssistantText: targetContext.assistantContent,
                key: getClassicMemoryKey(sourceAssistantIds, targetTurn.turn)
            };
        };

        const requestClassicMemoryCompletion = async (requestMessages, signal, explicitModel) => {
            const model = String(explicitModel || memorySettings.classicModel || '').trim();
            if (!settings.apiUrl || !settings.apiKey) throw new Error('请先配置 API 地址和 Key');
            if (!model) throw new Error('请先选择总结模型');

            const result = await requestTrackedChatCompletion({
                model, temperature: 0.2, stream: false, messages: requestMessages, signal
            }, 'summary');
            const summary = parseCot(result.content).main
                .replace(/^```(?:text|markdown)?\s*/i, '')
                .replace(/\s*```$/, '')
                .replace(/^(?:最新对话总结|总结)[:：]\s*/i, '')
                .trim();
            if (!summary) throw new Error('副模型没有返回有效总结');
            return summary.replace(/\n{3,}/g, '\n\n');
        };

        const requestClassicMemorySummary = async (job, signal) => {
            if (job.worldDiscussion) return job.localSummary;
            const requestMessages = [{
                role: 'system',
                content: BUILTIN_PROMPTS.buildClassicSummarySystemPrompt({
                    userName: user.name,
                    characterName: currentCharacter.value?.name
                }) + (job.characterId && job.storyScopeId===job.characterId
                    ? '\n讨论作品时保留作品名、讲述者的家庭回忆、当下感受、双方回应及明确约定。作品中的情节只作讨论对象，勿作为双方亲历。保留计划、否定和提议原意。' : '')
                    + (job.contextTurns.some(turn => turn.isTarget && !turn.userContent)
                    ? '\n本轮是角色主动消息，没有用户新发言；仅总结标记的角色正文，不得补写用户行为或回应。' : '')
            }];

            job.contextTurns.forEach(turnInfo => {
                const marker = turnInfo.isTarget
                    ? `【最新对话：唯一总结目标｜第 ${turnInfo.turn} 轮】`
                    : `【历史背景：仅供理解，不得作为总结目标｜第 ${turnInfo.turn} 轮】`;
                if (turnInfo.userContent) requestMessages.push({ role: 'user', content: `${marker}\n${turnInfo.userContent}` });
                requestMessages.push({ role: 'assistant', content: `${marker}\n${turnInfo.assistantContent}` });
            });
            const life=globalThis.ChantConnection?.forTurn?.(job);
            requestMessages.push({
                role: 'user',
                content: BUILTIN_PROMPTS.buildClassicSummaryFinalInstruction(job.turn)+(life?.prompt||'')
            });
            const summary=await requestClassicMemoryCompletion(requestMessages, signal);
            if(!life||signal?.aborted)return summary;
            const plain=life.finish(summary);
            if(!plain)throw new Error('副模型没有返回有效总结');
            return plain;
        };

        const discussionMemoryFields = job => job.worldDiscussion ? {
            worldDiscussion: true, worldRecallSources: job.worldRecallSources,
            ...(job.discussionOrigin ? {discussionOrigin:job.discussionOrigin} : {}),
            ...(job.dialogueMemoryVersion === 1 ? {dialogueMemoryVersion:1, summaryModel:''} : {})
        } : {};

        const requestClassicSecondarySummary = async (group, signal) => {
            if(group.some(m=>m.chantSource))throw Error('微信记忆仅由家庭授权通道整理。');
            const ordered = [...group].sort((a, b) => Number(a.turn) - Number(b.turn));
            const startTurn = Number(ordered[0]?.turn) || 1;
            const endTurn = Number(ordered[ordered.length - 1]?.turn) || startTurn;
            const ordinary = ordered.filter(memory=>!memory.worldDiscussion);
            const localNotes = [...new Set(ordered.filter(memory=>memory.worldDiscussion).map(memory=>memory.summary))];
            if (!ordinary.length) return localNotes.join('\n');
            const requestMessages = [{
                role: 'system',
                content: BUILTIN_PROMPTS.buildClassicSecondarySummaryPrompt({
                    userName: user.name,
                    characterName: currentCharacter.value?.name,
                    startTurn,
                    endTurn
                })
            }, {
                role: 'user',
                content: ordinary.map(memory => `【第 ${memory.turn} 轮】\n${memory.summary}`).join('\n\n')
            }];
            const summary = await requestClassicMemoryCompletion(requestMessages, signal);
            return [summary,...localNotes].join('\n');
        };

        const getSecondaryClassicSourceMemories = (memory) => prepareClassicMemoriesForRuntime(
            Array.isArray(memory?.sourceMemories) ? memory.sourceMemories : []
        ).filter(item => !isSecondaryClassicMemory(item));

        const trimClassicMemoriesToTurn = (items, lastTurn) => items.flatMap(memory => {
            if(memory.chantSource)return [memory];
            if (!isSecondaryClassicMemory(memory)) {
                return Number(memory?.turn) <= lastTurn ? [memory] : [];
            }
            const range = getClassicMemoryTurnRange(memory);
            if (range.end <= lastTurn) return [memory];
            if (range.start > lastTurn) return [];
            return getSecondaryClassicSourceMemories(memory)
                .filter(sourceMemory => Number(sourceMemory.turn) <= lastTurn);
        });

        const getEligibleClassicSecondaryGroups = (totalTurns, memories = classicMemories.value) => {
            const compressionLimit = Math.max(0, Number(totalTurns) - CLASSIC_SECONDARY_KEEP_TURNS);
            if (compressionLimit < CLASSIC_SECONDARY_GROUP_SIZE) return [];
            const { turns } = buildConversationTurnSnapshot(chatHistory.value, { includeSystem: false });
            const byTurn = new Map();
            memories.forEach(memory => {
                const turn = Number(memory?.turn);
                if (!isSecondaryClassicMemory(memory) && turn > 0 && turn <= compressionLimit) byTurn.set(turn, memory);
            });
            const groups = [];
            for (let start = 1; start + CLASSIC_SECONDARY_GROUP_SIZE - 1 <= compressionLimit; start += CLASSIC_SECONDARY_GROUP_SIZE) {
                const group = Array.from({ length: CLASSIC_SECONDARY_GROUP_SIZE }, (_, offset) => byTurn.get(start + offset));
                // 仅跳过确认没有正文的空轮；有正文却缺总结的轮次必须先补录。
                const complete = group.every((memory, offset) => {
                    const turnInfo = turns[start + offset - 1];
                    return memory || (turnInfo && !getMemoryMessageText(turnInfo.assistant).trim());
                });
                const summaries = group.filter(Boolean);
                if (complete && summaries.length > 1) groups.push(summaries);
            }
            return groups;
        };

        const compressEligibleClassicMemories = async (totalTurns, signal, interactive = false, onProgress) => {
            const groups = getEligibleClassicSecondaryGroups(totalTurns);
            if (!groups.length) return;
            const characterId = currentCharacter.value?.uuid;
            const storyScopeId = getCurrentStoryBranchScopeId();
            const epoch = _classicExtractionEpoch;
            const concurrency = normalizeClassicMemoryConcurrency(memorySettings.classicConcurrency);
            let completed = 0;
            let memorySourceForSave = null;
            const groupReceipt=light?.ticket();
            onProgress?.(0, groups.length);
            try {
                for (let offset = 0; offset < groups.length; offset += concurrency) {
                    if (signal?.aborted || epoch !== _classicExtractionEpoch
                        || currentCharacter.value?.uuid !== characterId
                        || getCurrentStoryBranchScopeId() !== storyScopeId) break;
                    const results = await Promise.all(groups.slice(offset, offset + concurrency).map(async group => {
                        try {
                            return { group, summary: await requestClassicSecondarySummary(group, signal) };
                        } catch (error) {
                            return { group, error };
                        }
                    }));
                    if (signal?.aborted || epoch !== _classicExtractionEpoch
                        || currentCharacter.value?.uuid !== characterId
                        || getCurrentStoryBranchScopeId() !== storyScopeId) break;
                    let failed = false;
                    for (let result of results) {
                        if (result.error) {
                            if (result.error.name === 'AbortError') throw result.error;
                            if (interactive) {
                                let retryError = result.error;
                                const range = `${result.group[0].turn}-${result.group[result.group.length - 1].turn}`;
                                while (true) {
                                    const retry = await showVueConfirmModal(
                                        '基础模式补录遇到错误',
                                        `第 ${range} 轮二次压缩失败：\n${retryError.message}\n\n是否立即重试？`
                                    );
                                    if (signal?.aborted || epoch !== _classicExtractionEpoch) throw createAbortReason();
                                    if (!retry) {
                                        const abortError = new Error('用户取消了重试并中止了二次压缩');
                                        abortError.name = 'AbortError';
                                        throw abortError;
                                    }
                                    try {
                                        result = {
                                            group: result.group,
                                            summary: await requestClassicSecondarySummary(result.group, signal)
                                        };
                                        break;
                                    } catch (error) {
                                        if (error.name === 'AbortError') throw error;
                                        retryError = error;
                                    }
                                }
                            } else {
                                console.warn('Classic memory secondary compression failed:', result.error);
                                failed = true;
                                continue;
                            }
                        }
                        const { group, summary } = result;
                        const sourceIds = new Set(group.map(memory => memory.id));
                        if (!group.every(memory => classicMemories.value.some(item => item.id === memory.id))) continue;
                        const startTurn = Number(group[0].turn);
                        const endTurn = Number(group[group.length - 1].turn);
                        const sourceMemories = group.map(memory => cloneForStorage(memory));
                        const mergedMemory = markRuntimeRaw({
                            id: generateUUID(),
                            no: getNextClassicMemoryNo(classicMemories.value),
                            timestamp: Date.now(),
                            turn: endTurn,
                            turnStart: startTurn,
                            turnEnd: endTurn,
                            summary,
                            enabled: true,
                            classicMemory: true,
                            secondaryCompressed: true,
                            summaryModel: String(memorySettings.classicModel || '').trim(),
                            sourceUserIds: [...new Set(group.flatMap(memory => memory.sourceUserIds || []))],
                            sourceAssistantIds: [...new Set(group.flatMap(memory => memory.sourceAssistantIds || []))],
                            sourceMemories
                        });
                        classicMemories.value = [
                            ...classicMemories.value.filter(memory => !sourceIds.has(memory.id)),
                            mergedMemory
                        ];
                        groupReceipt?.mark(mergedMemory);
                        memorySourceForSave = classicMemories.value;
                        completed++;
                        onProgress?.(completed, groups.length);
                    }
                    if (failed) break;
                }
            } finally {
                if (completed > 0) await observedMemorySave(groupReceipt,storyScopeId, memorySourceForSave);
            }
        };

        const restoreSecondaryClassicMemoriesForTurnCount = (totalTurns) => {
            const compressionLimit = Math.max(0, Number(totalTurns) - CLASSIC_SECONDARY_KEEP_TURNS);
            classicMemories.value = classicMemories.value.flatMap(memory => {
                if (memory.chantSource || !isSecondaryClassicMemory(memory) || getClassicMemoryTurnRange(memory).end <= compressionLimit) return [memory];
                const sourceMemories = getSecondaryClassicSourceMemories(memory);
                if (!sourceMemories.length) return [memory];
                return sourceMemories;
            });
        };

        const retryClassicMemory = async (memory) => {
            if(memory?.chantSource){showToast("请从 Chant 的原微信更新这条记忆","warning");return}
            if (!memory?.id || retryingClassicMemoryId.value) return;
            const oldDiscussion = entry => entry.dialogueMemoryVersion !== 1
                && (entry.worldDiscussion || String(entry.summary || '').includes(worldDiscussionNote));
            if (oldDiscussion(memory) || memory.sourceMemories?.some(oldDiscussion)) {
                showToast('这条记忆含旧版番外摘要，请先查看历史修复预览', 'warning');
                return;
            }
            if (memorySettings.mode === MEMORY_MODE_ENHANCED && !getMemoryEmbeddingModel()) {
                showToast('请先选择向量模型', 'warning');
                return;
            }
            if (isClassicBatchExtracting.value) {
                showToast('请先等待补录完成', 'warning');
                return;
            }

            const memoryId = memory.id;
            const retryEpoch = _classicExtractionEpoch;
            const retryCharacterId = currentCharacter.value?.uuid;
            const retryStoryScopeId = getCurrentStoryBranchScopeId();
            retryingClassicMemoryId.value = memoryId;
            try {
                if (isSecondaryClassicMemory(memory)) {
                    const sourceMemories = getSecondaryClassicSourceMemories(memory);
                    if (sourceMemories.length !== CLASSIC_SECONDARY_GROUP_SIZE) {
                        showToast('找不到这条二次压缩记忆的原始总结', 'warning');
                        return;
                    }
                    const summary = await requestClassicSecondarySummary(sourceMemories);
                    if (retryEpoch !== _classicExtractionEpoch || currentCharacter.value?.uuid !== retryCharacterId
                        || getCurrentStoryBranchScopeId() !== retryStoryScopeId) return;
                    const memoryIndex = classicMemories.value.findIndex(item => item.id === memoryId);
                    if (memoryIndex < 0) return;
                    classicMemories.value[memoryIndex] = markRuntimeRaw({
                        ...classicMemories.value[memoryIndex],
                        summary,
                        summaryModel: String(memorySettings.classicModel || '').trim()
                    });
                    await saveClassicMemoriesNow(retryStoryScopeId, classicMemories.value);
                    const range = getClassicMemoryTurnRange(memory);
                    showToast(`第 ${range.start}-${range.end} 轮总结已重新生成`, 'success');
                    return;
                }
                const snapshot = await ensureConversationMessageIds();
                const sourceAssistantIds = new Set((memory.sourceAssistantIds || []).filter(Boolean));
                const targetIndex = snapshot.turns.findIndex(turnInfo => {
                    if (sourceAssistantIds.size > 0) {
                        return getClassicTurnSourceIds(turnInfo, 'assistant')
                            .some(id => sourceAssistantIds.has(id));
                    }
                    return Number(turnInfo.turn) === Number(memory.displayTurn || memory.turn);
                });
                const job = buildClassicSummaryJob(snapshot, targetIndex);
                if (!job) {
                    showToast('找不到这条记忆对应的原始对话', 'warning');
                    return;
                }
                if (memory.worldDiscussion || job.worldDiscussion) {
                    const sameIds = (stored, current) => Array.isArray(stored) && stored.length > 0
                        && stored.length === current.length && stored.every((id, index) => id === current[index]);
                    if (job.dialogueMemoryVersion !== 1 || !sameIds(memory.sourceUserIds, job.sourceUserIds)
                        || !sameIds(memory.sourceAssistantIds, job.sourceAssistantIds)) {
                        showToast('未能核实这条记忆的原文，已保留原总结', 'warning');
                        return;
                    }
                }
                const summary = await requestClassicMemorySummary(job);
                if (retryEpoch !== _classicExtractionEpoch || currentCharacter.value?.uuid !== job.characterId || getCurrentStoryBranchScopeId() !== job.storyScopeId) return;

                const memoryIndex = classicMemories.value.findIndex(item => item.id === memoryId);
                if (memoryIndex < 0) return;
                classicMemories.value[memoryIndex] = markRuntimeRaw({
                    ...classicMemories.value[memoryIndex],
                    turn: job.turn,
                    summary,
                    summaryModel: String(memorySettings.classicModel || '').trim(),
                    sourceUserIds: job.sourceUserIds,
                    sourceAssistantIds: job.sourceAssistantIds,
                    ...discussionMemoryFields(job),
                    sourceUserText: job.sourceUserText,
                    sourceAssistantText: job.sourceAssistantText
                });
                const updated = classicMemories.value[memoryIndex];
                ['embeddingQ', 'embeddingScale', 'embeddingDims', 'embeddingEncoding', 'embeddingModel', 'embeddingApiUrl']
                    .forEach(key => delete updated[key]);
                await saveClassicMemoriesNow();
                if (memorySettings.mode === MEMORY_MODE_ENHANCED) await indexSummaryMemories(snapshot, undefined, [updated]);
                showToast(`第 ${job.turn} 轮总结已重新生成`, 'success');
            } catch (error) {
                console.error('Retry classic memory failed:', error);
                showToast(`重试失败：${error.message}`, 'error');
            } finally {
                if (retryingClassicMemoryId.value === memoryId) retryingClassicMemoryId.value = '';
            }
        };

        const generateAndStoreClassicMemory = async (job, signal, receipt) => {
            if (!job || job.epoch !== _classicExtractionEpoch) return false;
            if (currentCharacter.value?.uuid !== job.characterId || getCurrentStoryBranchScopeId() !== job.storyScopeId || hasClassicMemoryForJob(job)) return false;
            const inFlightKey = `${job.epoch}:${job.key}`;
            if (_classicSummaryInFlightKeys.has(inFlightKey)) return false;

            _classicSummaryInFlightKeys.add(inFlightKey);
            try {
                const summary = await requestClassicMemorySummary(job, signal);
                if (signal?.aborted || job.epoch !== _classicExtractionEpoch) return false;
                if (currentCharacter.value?.uuid !== job.characterId || getCurrentStoryBranchScopeId() !== job.storyScopeId || hasClassicMemoryForJob(job)) return false;
                classicMemories.value.push(markRuntimeRaw({
                    id: generateUUID(),
                    no: getNextClassicMemoryNo(classicMemories.value),
                    timestamp: Date.now(),
                    turn: job.turn,
                    summary,
                    enabled: true,
                    classicMemory: true,
                    summaryModel: String(memorySettings.classicModel || '').trim(),
                    sourceUserIds: job.sourceUserIds,
                    sourceAssistantIds: job.sourceAssistantIds,
                    ...discussionMemoryFields(job),
                    sourceUserText: job.sourceUserText,
                    sourceAssistantText: job.sourceAssistantText
                }));
                receipt?.mark(classicMemories.value.at(-1));
                return true;
            } finally {
                _classicSummaryInFlightKeys.delete(inFlightKey);
            }
        };

        const requestMemoryEmbeddings = async (inputs, signal, model = getMemoryEmbeddingModel(), onDispatch, verifyOrder = false) => {
            if (!settings.apiUrl || !settings.apiKey) throw new Error('请先配置 API 地址和 Key');
            if (!model) throw new Error('请先选择向量模型');

            const normalizedInputs = inputs.map(input => String(input || '').trim());
            if (normalizedInputs.some(input => !input)) throw new Error('嵌入内容不能为空');

            const requestStartedAt = Date.now();
            const apiUrl = settings.apiUrl;
            const apiKey = settings.apiKey;
            const data = await requestJson({
                url: buildApiEndpoint(apiUrl, 'embeddings'), apiKey, signal, onDispatch,
                body: { model, input: normalizedInputs.length === 1 ? normalizedInputs[0] : normalizedInputs }
            });
            recordApiUsage(getApiUsagePayload(data), {
                type: 'embedding', model, apiUrl, apiKey, isStream: false,
                durationMs: Date.now() - requestStartedAt, outputCharacters: 0
            });
            const rows = Array.isArray(data.data) ? [...data.data] : [];
            rows.sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
            if (verifyOrder && rows.some((row,index)=>row.index!==index)) throw Error('索引顺序无法核实');
            const vectors = rows.map(row => normalizeEmbedding(row.embedding));

            if (signal?.aborted) {
                const abortError = new Error('Aborted');
                abortError.name = 'AbortError';
                throw abortError;
            }
            if (vectors.length !== normalizedInputs.length || vectors.some(vector => vector.length === 0 || vector.length !== vectors[0].length)) {
                throw new Error('嵌入接口返回的数据不完整');
            }

            return vectors;
        };

        const hasCurrentSummaryEmbedding = (memory, model = getMemoryEmbeddingModel(), apiUrl = settings.apiUrl) =>
            memory.embeddingModel === model && memory.embeddingApiUrl === apiUrl
            && getSummaryEmbedding(memory).length > 0;

        const canIndexMainlineSummary = memory => !memory.chantSource && (!memory.worldDiscussion
            || (activeStoryBranchId.value === STORY_BRANCH_MAIN_ID && memory.dialogueMemoryVersion === 1));
        const getSummaryEmbeddingJobs = (snapshot, sources = getSummarySources(classicMemories.value)) => {
            const model = getMemoryEmbeddingModel();
            const apiUrl = settings.apiUrl;
            const messagesById = new Map(chatHistory.value.filter(message => message.id).map(message => [message.id, message]));
            const turnsByNumber = new Map(snapshot.turns.map(turn => [turn.turn, turn]));
            return sources.filter(canIndexMainlineSummary).map(memory => {
                // Indexed dialogue memories use only the local interaction, including after reload or recompression.
                if (memory.worldDiscussion || memory.reviewedSummaryOnly === true) return { memory, sourceUserText:memory.sourceUserText || '' };
                const inputs = (memory.sourceUserIds || []).map(id => messagesById.get(id))
                    .filter(message => message?.role === 'user').map(message => String(message.content || ''));
                const turn = turnsByNumber.get(Number(memory.turn));
                const sourceUserText = inputs.length ? inputs.join('\n\n')
                    : memory.sourceUserText || String(turn?.user?.content || '');
                return { memory, sourceUserText };
            }).filter(({ memory, sourceUserText }) =>
                !hasCurrentSummaryEmbedding(memory, model, apiUrl) || sourceUserText !== memory.sourceUserText
            );
        };

        const indexSummaryMemories = async (snapshot, signal, sources, onProgress) => {
            const model = getMemoryEmbeddingModel();
            const apiUrl = settings.apiUrl;
            const epoch = _classicExtractionEpoch;
            const scopeId = getCurrentStoryBranchScopeId();
            const isCurrent = () => !signal?.aborted && epoch === _classicExtractionEpoch
                && scopeId === getCurrentStoryBranchScopeId()
                && memorySettings.mode === MEMORY_MODE_ENHANCED;
            const jobs = getSummaryEmbeddingJobs(snapshot, sources);
            if (!jobs.length) return;
            if (!model) throw new Error('请先选择向量模型');
            onProgress?.(0, jobs.length);
            let completed = 0;
            for (let offset = 0; offset < jobs.length; offset += SUMMARY_EMBEDDING_BATCH_SIZE) {
                if (!isCurrent()) return;
                const batch = jobs.slice(offset, offset + SUMMARY_EMBEDDING_BATCH_SIZE);
                if (batch.some(job => !job.memory.worldDiscussion && !job.sourceUserText.trim())) {
                    throw new Error('部分总结找不到用户原输入，无法生成坐标，请重新补录对应对话');
                }
                const vectors = await requestMemoryEmbeddings(batch.map(job => (job.memory.worldDiscussion || job.memory.reviewedSummaryOnly === true) ? job.memory.summary : buildSummaryEmbeddingText({
                    ...job.memory, sourceUserText: job.sourceUserText
                })), signal, model);
                if (!isCurrent()) return;
                const packed = vectors.map(quantizeEmbeddingForStorage);
                if (packed.some(value => !value)) throw new Error('嵌入接口返回了无效坐标');
                const currentSources = new Set(getSummarySources(classicMemories.value));
                batch.forEach((job, index) => {
                    if (!currentSources.has(job.memory)) return;
                    Object.assign(job.memory, packed[index], {
                        embeddingModel: model,
                        embeddingApiUrl: apiUrl,
                        sourceUserText: job.sourceUserText
                    });
                    completed++;
                });
                classicMemories.value = [...classicMemories.value];
                await saveClassicMemoriesNow(scopeId, classicMemories.value);
                if (isCurrent()) onProgress?.(completed, jobs.length);
            }
        };

        const selectEnhancedMemories = async (signal, reuseQuery, proactive, lens) => {
            const sources = getSummarySources(classicMemories.value).filter(memory => {
                const eligible=canIndexMainlineSummary(memory);
                const current=eligible && hasCurrentSummaryEmbedding(memory);
                if(!current && !memory.chantSource) lens?.skip(memory,eligible?'index':'excluded');
                return current;
            });
            lens?.candidates(sources.length);
            if (!sources.length) return [];
            const latestUser = [...chatHistory.value].reverse().find(message => message.role === 'user');
            const query = String((proactive && latestUser?.worldDiscussion ? localWorldDiscussionText(latestUser) : latestUser?.content) || '').trim();
            if (!query) return [];
            const epoch = _classicExtractionEpoch;
            const scopeId = getCurrentStoryBranchScopeId();
            const isCurrent = () => !signal?.aborted && epoch === _classicExtractionEpoch
                && scopeId === getCurrentStoryBranchScopeId() && memorySettings.enabled
                && memorySettings.mode === MEMORY_MODE_ENHANCED;
            try {
                const model = getMemoryEmbeddingModel(), apiUrl = settings.apiUrl;
                const onEmbeddingDispatch = proactive?.markDispatched ? () => proactive.markDispatched('embedding') : undefined;
                const [queryVector] = await requestMemoryEmbeddings([query], signal, getMemoryEmbeddingModel(), onEmbeddingDispatch);
                if (!isCurrent()) return [];
                if (model === getMemoryEmbeddingModel() && apiUrl === settings.apiUrl)
                    reuseQuery?.({vector:queryVector, model, apiUrl});
                const selected = [];
                for (let index = 0; index < sources.length; index++) {
                    const memory = sources[index];
                    const score = cosineSimilarity(queryVector, getSummaryEmbedding(memory));
                    if (score >= SUMMARY_RECALL_MIN_SIMILARITY) selected.push({ ...memory, score });
                    else if(!memory.chantSource) lens?.skip(memory,'threshold');
                    if (index > 0 && index % 256 === 0) {
                        await yieldToUi();
                        if (!isCurrent()) return [];
                    }
                }
                const ranked=selected.sort((a, b) => b.score - a.score || a.turn - b.turn);
                lens?.ranks(ranked,SUMMARY_RECALL_LIMIT);
                return ranked.slice(0, SUMMARY_RECALL_LIMIT).sort((a, b) => a.turn - b.turn);
            } catch (error) {
                if (signal?.aborted || error.name === 'AbortError') throw error;
                if (isCurrent()) {
                    lens?.failed();
                    console.warn('[增强记忆] 召回失败：', error.message);
                    showToast('记忆召回失败，本次仍使用总结上下文', 'warning');
                }
                return [];
            }
        };

        // The authenticated adapter shares the existing mainline memory store. Preview calls stay on loopback.
        if(globalThis.ChantLab?.enabled){
            if(window.ChantConnection){
                const pruneChant=()=>{
                    const rows=ChantHistory.prune(classicMemories.value);
                    if(rows!==classicMemories.value)classicMemories.value=rows;
                };
                window.addEventListener('chant-prune',pruneChant);
                window.addEventListener('storage',e=>{if(e.key===ChantHistory.fence)pruneChant()});
                document.addEventListener('shore-classic-ready',pruneChant);
            }
            const scopeReady=()=>startupChatReady.value && !storyBranchSwitching.value &&
                activeStoryBranchId.value===STORY_BRANCH_MAIN_ID && currentCharacter.value?.uuid===ChantLab.owner() &&
                !!ChantLab.owner() && window.ChantConnection && !localStorage.getItem('rp_hub_full_backup_pending_v1');
            const safe=()=>scopeReady()&&_classicMemoriesLoaded;
            async function ready(){
                if(scopeReady()&&!_classicMemoriesLoaded){
                    // Readiness is gated by both stores. Keep the timeout for older callers.
                    await new Promise(resolve=>{
                        const done=()=>{clearTimeout(timer);document.removeEventListener('shore-classic-ready',done);resolve()};
                        const timer=setTimeout(done,1200);
                        document.addEventListener('shore-classic-ready',done,{once:true});
                    });
                }
                return safe();
            }
            async function nativeSources(id=''){
                const response=await (window.ChantConnection?.request||fetch.bind(window))('/chant-api/native-sources'+(id?'/'+id:''),{cache:'no-store'});
                if(!response.ok)throw Error('暂时读不到已授权的微信。');
                return response.json();
            }
            const organize=(generation,op,data)=>window.ChantConnection.api('/chant-api/organize',{generation,op,...data});
            const leafOf=m=>({id:m.chantSource.id,text:m.summary,proof:m.chantSource.proof});
            async function ingestNative(){
                if(!await ready())return;
                const access=await nativeSources();
                if(!access.grant||!safe())return;
                const allowed=new Set(access.ids);
                for(const id of allowed){
                    if(!safe())return;
                    if(getSummarySources(classicMemories.value).some(m=>m.chantSource?.id===id))continue;
                    const source=await nativeSources(id);
                    if(!safe()||source?.grant!==access.grant||!source.group)return;
                    let proof;
                    const entry=await ChantLongMemory.prepare(source.group,null,{
                        summarize:async()=>{
                            const result=await organize(access.grant,'summary',{id});
                            proof=result.proof;
                            return result.summary;
                        },
                        index:async text=>{
                            if(!safe())throw Error('请回到已配对的主线。');
                            const {vector,space}=await organize(access.grant,'index',{leaf:{id,text,proof}});
                            return {...quantizeEmbeddingForStorage(vector),embeddingModel:space||'chant-family-v1',embeddingApiUrl:'chant-family'};
                        }
                    });
                    if(proof&&entry)entry.chantSource.proof=proof;
                    const check=await nativeSources();
                    if(!entry||!safe()||check.grant!==access.grant||!check.ids.includes(id))return;
                    if(window.ChantConnection&&!ChantHistory.prune([entry]).length)return;
                    entry.no=getNextClassicMemoryNo(classicMemories.value);
                    classicMemories.value=[...classicMemories.value,markRuntimeRaw(entry)];
                    await saveClassicMemoriesNow();
                }
                const group=await ChantLongMemory.compact(classicMemories.value,CLASSIC_SECONDARY_GROUP_SIZE,m=>safe()&&allowed.has(m.chantSource?.id),
                    window.ChantConnection?async rows=>(await organize(access.grant,'compress',{leaves:rows.map(leafOf)})).summary:requestClassicSecondarySummary);
                if(group){
                    const check=await nativeSources();
                    if(!safe()||check.grant!==access.grant||!group.sourceMemories.every(m=>check.ids.includes(m.chantSource.id)&&classicMemories.value.includes(m)))return;
                    group.no=getNextClassicMemoryNo(classicMemories.value);
                    classicMemories.value=[...classicMemories.value.filter(m=>!group.sourceMemories.includes(m)),markRuntimeRaw(group)];
                    await saveClassicMemoriesNow();
                }
            }
            let tail=Promise.resolve();
            window.ChantTrial={
                collect(){const work=tail.then(ingestNative);tail=work.catch(()=>{});return work;},
                async recall(query,direction){
                    if(!await ready()||!['shore','chant'].includes(direction))return null;
                    const native=await nativeSources();
                    if(!safe())return null;
                    const permits=native.grant&&(direction==='shore'||native.incoming);
                    const leaves=permits?getSummarySources(classicMemories.value).filter(m=>m.enabled!==false&&native.ids.includes(m.chantSource?.id)):[];
                    // Mainline query text stays on the device. Reuse the existing local summary text for the match.
                    if(window.ChantConnection&&direction==='shore'){
                        const chars=Array.from(query.replace(/[^\p{L}\p{N}]/gu,''));
                        const terms=[...new Set(chars.slice(1).map((c,i)=>chars[i]+c))];
                        const ranked=leaves.map(m=>({m,score:terms.filter(t=>m.summary.includes(t)).length})).sort((a,b)=>b.score-a.score);
                        if(!safe()||!ranked.length||ranked[0].score<Math.max(2,terms.length*0.15))return null;
                        const access=await nativeSources();
                        if(!safe()||access.grant!==native.grant||!access.ids.includes(ranked[0].m.chantSource.id))return null;
                        return {text:ranked[0].m.summary};
                    }
                    const lookup=leaves.length&&window.ChantConnection?
                        await organize(native.grant,'query',{query,direction,requestId:crypto.randomUUID()}):null;
                    const qvec=lookup?.vector;
                    let best=null,score=SUMMARY_RECALL_MIN_SIMILARITY;
                    for(const leaf of leaves){
                        if(window.ChantConnection&&(lookup?.space||'chant-family-v1')!==leaf.embeddingModel)continue;
                        const embedded=getSummaryEmbedding(leaf);
                        if(!embedded?.length||qvec?.length!==embedded.length)continue;
                        const v=cosineSimilarity(qvec,embedded);if(v>=score){best=leaf;score=v;}
                    }
                    if(best){
                        const check=await nativeSources();
                        if(safe()&&native.grant===check.grant&&check.ids.includes(best.chantSource.id)&&(direction==='shore'||check.incoming))return {native:true,proof:best.chantSource.proof,id:best.chantSource.id,grant:check.grant,revision:1,text:best.summary};
                    }
                    return null;
                }
            };
        }

        const extractKeywordToolTerms = (query) => {
            const cleanQuery = trimMemoryText(query, 300);
            if (!cleanQuery) return [];
            const parts = cleanQuery
                .split(/[\s,，、;；|｜/\\]+/u)
                .map(term => term.trim())
                .filter(Boolean);
            return Array.from(new Set([cleanQuery, ...parts]))
                .filter(term => term.length > 0)
                .slice(0, 12);
        };

        const getKeywordToolMessageText = (message) => {
            if (!message || typeof message.content !== 'string') return '';
            const parsedData = parseCot(message.content || '');
            const cleanMain = stripUiTemplateContextInjection(parsedData.main || '');
            return trimMemoryText(stripMemoryCitations(stripDisabledImageGenContext(stripNextResponsePrompt(stripUiTemplateUpdateBlock(cleanMain)))), 5000);
        };

        const buildKeywordToolSnippet = (text, matchedTerms, cut) => {
            const source = String(text || '').trim();
            if (source.length <= 1400) return source;
            const lowerSource = source.toLowerCase();
            cut?.();
            const firstIndex = matchedTerms
                .map(term => lowerSource.indexOf(String(term || '').toLowerCase()))
                .filter(index => index >= 0)
                .sort((a, b) => a - b)[0] ?? 0;
            const start = Math.max(0, firstIndex - 420);
            const end = Math.min(source.length, firstIndex + 900);
            return `${start > 0 ? '...' : ''}${source.slice(start, end).trim()}${end < source.length ? '...' : ''}`;
        };

        const searchDialogueByKeywordForTool = (query, limit, options = {}) => {
            const terms = extractKeywordToolTerms(query);
            if (terms.length === 0) return [];
            const lowerTerms = terms.map(term => term.toLowerCase());
            const messages = getPostprocessedChatMessages(chatHistory.value.map(localMessage), { includeSystem: false });
            const snapshot = buildConversationTurnSnapshot(messages, { alreadyPostprocessed: true });
            const turnByMessageIndex = new Map();
            snapshot.turns.forEach(turnInfo => {
                turnInfo.messageIndexes.forEach(messageIndex => {
                    turnByMessageIndex.set(messageIndex, turnInfo.turn);
                });
            });

            const scored = [], clips = options.onCut ? new WeakSet() : null;
            messages.forEach((message, index) => {
                if (!message || message.role === 'system') return;
                if (options.excludeMessageId && message.id === options.excludeMessageId) return;
                const text = getKeywordToolMessageText(message);
                if (!text || isRoleMemoryContextContent(text)) return;

                const lowerText = text.toLowerCase();
                const matchedTerms = terms.filter((term, termIndex) => lowerText.includes(lowerTerms[termIndex]));
                if (matchedTerms.length === 0) return;

                const fullQueryMatched = lowerText.includes(lowerTerms[0]);
                const roleLabel = message.role === 'user' ? '用户' : '角色卡';
                const speaker = message.name || (message.role === 'user' ? user.name : currentCharacter.value?.name) || roleLabel;
                let clipped=false;
                scored.push({
                    turn: turnByMessageIndex.get(index) || getConversationTurnAtIndexFromSnapshot(snapshot, index) || '?',
                    role: message.role,
                    speaker,
                    matchedTerms,
                    score: (fullQueryMatched ? 100 : 0) + matchedTerms.length,
                    messageIndex: index,
                    dialogueText: `${roleLabel}：${buildKeywordToolSnippet(text, matchedTerms, ()=>{clipped=true})}`
                });
                if(clipped)clips?.add(scored.at(-1));
            });

            const hits=scored
                .sort((a, b) => {
                    const scoreDiff = b.score - a.score;
                    if (scoreDiff !== 0) return scoreDiff;
                    return b.messageIndex - a.messageIndex;
                })
                .slice(0, Math.max(ACTIVE_TOOL_MIN_RESULT_COUNT, Math.min(ACTIVE_TOOL_MAX_RESULT_COUNT, Number(limit) || ACTIVE_TOOL_DEFAULT_RESULT_COUNT)))
                .sort((a, b) => a.messageIndex - b.messageIndex);
            if(clips && hits.length)options.onCut(hits.some(hit=>clips.has(hit)));
            return hits;
        };

        const getTavilyErrorDetailText = (detail) => {
            if (detail === null || detail === undefined) return '';
            if (typeof detail === 'string') return detail.trim();
            if (typeof detail === 'number' || typeof detail === 'boolean') return String(detail);
            if (Array.isArray(detail)) {
                return detail
                    .map(item => getTavilyErrorDetailText(item))
                    .filter(Boolean)
                    .join('；');
            }
            if (typeof detail === 'object') {
                const directKeys = ['msg', 'message', 'error_message', 'error', 'detail', 'reason', 'description'];
                for (const key of directKeys) {
                    const text = getTavilyErrorDetailText(detail[key]);
                    if (text) return text;
                }
                return stringifyErrorDetail(detail).trim();
            }
            return String(detail).trim();
        };

        const buildTavilyErrorMessage = (response, data) => {
            const detail = data?.detail ?? data?.message ?? data?.error ?? data?.error_message;
            const message = getTavilyErrorDetailText(detail);
            if (response.status === 401) return 'Tavily API Key 无效，请检查工具设置里的 API Key。';
            if (response.status === 429) return 'Tavily 请求太频繁或额度不足，请稍后再试。';
            if (response.status === 432 || response.status === 433) return message || 'Tavily 账户额度或权限不足。';
            return message || `Tavily 搜索失败：HTTP ${response.status}`;
        };

        const requestTavily = async (endpoint, apiKey, body, signal) => {
            const response = await fetch(endpoint, {
                method: 'POST',
                headers: {
                    'Authorization': `Bearer ${apiKey}`,
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify(body),
                signal
            });
            const data = await response.json().catch(() => ({}));
            return { response, data };
        };

        const normalizeTavilyExtractUrl = (value) => {
            let text = String(value || '').trim().replace(/[，。；、）)\].,;]+$/g, '');
            if (!text) return '';
            if (/^www\./i.test(text)) text = `https://${text}`;
            try {
                const url = new URL(text);
                if (!['http:', 'https:'].includes(url.protocol)) return '';
                return url.href;
            } catch (err) {
                return '';
            }
        };

        const extractWebUrlsFromToolQuery = (query) => {
            const matches = String(query || '').match(/https?:\/\/[^\s<>"'，。；、）)\]]+|www\.[^\s<>"'，。；、）)\]]+/gi) || [];
            const urls = matches
                .map(normalizeTavilyExtractUrl)
                .filter(Boolean);
            return [...new Set(urls)].slice(0, ACTIVE_TOOL_TAVILY_EXTRACT_MAX_URLS);
        };

        const getWebTitleFromUrl = (url) => {
            try {
                return new URL(url).hostname || url;
            } catch (err) {
                return url || '网页';
            }
        };

        const extractWebPagesByTavilyForTool = async (urls, tool, signal) => {
            const apiKey = String(tool?.tavilyApiKey || '').trim();
            if (!apiKey) {
                throw new Error('请先在工具设置里填写 Tavily API Key。');
            }

            const body = {
                urls: urls.length === 1 ? urls[0] : urls,
                extract_depth: ACTIVE_TOOL_TAVILY_SEARCH_DEPTH,
                format: 'markdown',
                include_favicon: true,
                timeout: 30
            };

            const { response, data } = await requestTavily(ACTIVE_TOOL_TAVILY_EXTRACT_ENDPOINT, apiKey, body, signal);
            if (!response.ok) {
                throw new Error(buildTavilyErrorMessage(response, data).replace('搜索失败', '网页读取失败'));
            }

            const results = (Array.isArray(data.results) ? data.results : [])
                .map((item, index) => {
                    const url = String(item?.url || urls[index] || '').trim();
                    return {
                        index: index + 1,
                        title: String(item?.title || getWebTitleFromUrl(url)).trim(),
                        url,
                        content: trimMemoryText(item?.raw_content || item?.content || '', 6000),
                        favicon: item?.favicon || '',
                        sourceType: 'extract'
                    };
                })
                .filter(item => item.url || item.content);
            results.tavilyMode = 'extract';
            results.tavilyResponseTime = data.response_time || '';
            results.tavilyFailedResults = Array.isArray(data.failed_results)
                ? data.failed_results.map(item => ({
                    url: String(item?.url || '').trim(),
                    error: getTavilyErrorDetailText(item?.error ?? item?.message ?? item?.detail)
                }))
                : [];
            return results;
        };

        const searchWebByTavilyForTool = async (query, tool, signal) => {
            const cleanQuery = trimMemoryText(query, 800);
            if (!cleanQuery) return [];
            const extractUrls = extractWebUrlsFromToolQuery(cleanQuery);
            if (extractUrls.length > 0) {
                return extractWebPagesByTavilyForTool(extractUrls, tool, signal);
            }

            const apiKey = String(tool?.tavilyApiKey || '').trim();
            if (!apiKey) {
                throw new Error('请先在工具设置里填写 Tavily API Key。');
            }

            const maxResults = Math.max(ACTIVE_TOOL_MIN_RESULT_COUNT, Math.min(ACTIVE_TOOL_MAX_RESULT_COUNT, Number(tool?.resultCount) || ACTIVE_TOOL_DEFAULT_RESULT_COUNT));
            const body = {
                query: cleanQuery,
                search_depth: ACTIVE_TOOL_TAVILY_SEARCH_DEPTH,
                max_results: maxResults,
                topic: 'general',
                include_favicon: true
            };

            const { response, data } = await requestTavily(ACTIVE_TOOL_TAVILY_ENDPOINT, apiKey, body, signal);
            if (!response.ok) {
                throw new Error(buildTavilyErrorMessage(response, data));
            }

            const results = (Array.isArray(data.results) ? data.results : [])
                .slice(0, maxResults)
                .map((item, index) => ({
                    index: index + 1,
                    title: String(item?.title || '未命名网页').trim(),
                    url: String(item?.url || '').trim(),
                    content: trimMemoryText(item?.content || '', 1800),
                    score: Number(item?.score),
                    publishedDate: item?.published_date || item?.publishedDate || '',
                    favicon: item?.favicon || '',
                    sourceType: 'search'
                }));
            results.tavilyMode = 'search';
            results.tavilyResponseTime = data.response_time || '';
            return results;
        };

        const resetActiveToolResultContext = () => {
            activeToolMessages.length = 0;
        };

        const appendActiveToolResult = (callId, payload) => {
            activeToolMessages.push({ role: 'tool', tool_call_id: callId, content: JSON.stringify(payload) });
        };

        const getRandomToolRangeSize = (min, max) => {
            const size = max - min + 1;
            if (!Number.isSafeInteger(min) || !Number.isSafeInteger(max) || min > max || !Number.isSafeInteger(size)) {
                throw new Error('min 和 max 必须为安全整数，min 不大于 max，范围内整数个数不能超过 9007199254740991');
            }
            return size;
        };

        const generateRandomResultForTool = ({ min, max, choices }) => {
            const size = choices ? choices.length : getRandomToolRangeSize(min, max);
            // 丢弃不能均分到范围内的尾部，避免取余后某些数字更容易出现。
            const sampleSpace = 2 ** 53;
            const limit = sampleSpace - (sampleSpace % size);
            const words = new Uint32Array(2);
            let sample;
            do {
                crypto.getRandomValues(words);
                sample = (words[0] & 0x1fffff) * 2 ** 32 + words[1];
            } while (sample >= limit);
            return choices
                ? { choices, value: choices[sample % size] }
                : { min, max, value: min + sample % size };
        };

        const parseNativeActiveToolCall = (call, tools) => {
            const tool = tools.find(item => item.callName === call.function.name);
            const parsed = { tool, callLabel: call.function.name, query: '', reason: '', raw: call.function.arguments };
            try {
                if (!tool) throw new Error('该工具未开启或不存在');
                const args = JSON.parse(call.function.arguments);
                if (!args || typeof args !== 'object' || Array.isArray(args)
                    || (args.reason !== undefined && typeof args.reason !== 'string')) {
                    throw new Error('工具参数必须为 JSON 对象，reason 为可选字符串');
                }
                if (['family-calendar','family-journal'].includes(tool.type)) {
                    const keys=tool.definition.function.parameters.properties;
                    if(Object.keys(args).some(key=>!Object.hasOwn(keys,key))) throw new Error('未知家庭记录参数');
                    parsed.calendar=args;
                    parsed.query=String(args.target || args.title || args.name || args.from || args.entry || args.day || (tool.type==='family-journal'?'成长手札':'近期日历'));
                } else if (tool.type === ACTIVE_TOOL_RANDOM_TYPE) {
                    if (Object.keys(args).some(key => !['min', 'max', 'choices', 'reason'].includes(key))) {
                        throw new Error('随机生成仅接受 min、max 或 choices，以及可选的 reason');
                    }
                    if (args.choices !== undefined) {
                        if (args.min !== undefined || args.max !== undefined) {
                            throw new Error('choices 与 min、max 只能选择一种方式');
                        }
                        if (!Array.isArray(args.choices) || !args.choices.length
                            || args.choices.some(item => typeof item !== 'string' || !item.trim())) {
                            throw new Error('choices 必须是至少包含一个非空名称的数组');
                        }
                        parsed.choices = [...new Set(args.choices.map(item => item.trim()))];
                        parsed.query = parsed.choices.join('、');
                    } else {
                        getRandomToolRangeSize(args.min, args.max);
                        Object.assign(parsed, { min: args.min, max: args.max, query: `${args.min} ～ ${args.max}` });
                    }
                    parsed.reason = (args.reason || '').trim();
                } else {
                    if (Object.keys(args).some(key => !['query', 'reason'].includes(key))
                        || typeof args.query !== 'string' || !args.query.trim()) {
                        throw new Error('检索工具仅接受非空 query 字符串和可选的 reason');
                    }
                    Object.assign(parsed, { query: args.query.trim(), reason: (args.reason || '').trim() });
                }
            } catch (error) {
                parsed.error = error instanceof SyntaxError ? '工具参数不是完整有效的 JSON 对象' : error.message;
            }
            return parsed;
        };

        const syncNativeActiveToolUis = (message, calls, requestUis, tools, complete = false) => {
            if (!Array.isArray(message.toolCalls)) message.toolCalls = [];
            calls.forEach((call, position) => {
                const key = call.index ?? position;
                const parsed = parseNativeActiveToolCall(call, tools);
                let ui = requestUis.get(key);
                if (!ui) {
                    ui = reactive(createActiveToolUi(parsed, 'receiving'));
                    requestUis.set(key, ui);
                    message.toolCalls.push(ui);
                }
                Object.assign(ui, {
                    toolId: parsed.tool?.id || '',
                    toolType: parsed.tool?.type || '',
                    name: parsed.tool?.name || call.function.name || '工具调用',
                    callName: call.function.name,
                    baseCallName: call.function.name,
                    query: parsed.query || (complete ? '无有效参数' : '正在接收工具参数…'),
                    raw: parsed.raw,
                    reason: parsed.reason,
                    status: complete ? 'queued' : 'receiving'
                });
            });
        };

        const cleanActiveToolCallReason = (value) => String(value || '').trim();

        const createActiveToolUi = (toolCall, initialStatus = 'queued') => ({
            id: generateUUID(),
            toolId: toolCall.tool?.id || '',
            toolType: toolCall.tool?.type || '',
            name: toolCall.tool?.name || '工具调用',
            callName: toolCall.callLabel || toolCall.tool?.callName || '',
            baseCallName: toolCall.tool?.callName || toolCall.callLabel || '',
            query: toolCall.query || '',
            raw: toolCall.raw,
            reason: cleanActiveToolCallReason(toolCall.reason),
            status: initialStatus,
            isOpen: false,
            reasoning: '',
            isReasoningOpen: false,
            resultCount: 0,
            resultText: '',
            error: ''
        });

        const getActiveToolUiGroupKey = (toolCall) => {
            const baseCallName = normalizeActiveToolBaseCallName(
                toolCall?.baseCallName
                || toolCall?.callName
                || ''
            );
            if (toolCall?.toolType === ACTIVE_TOOL_WEB_TYPE || baseCallName === 'tool_web') {
                return ACTIVE_TOOL_WEB_TYPE;
            }
            if (toolCall?.toolType === ACTIVE_TOOL_KEYWORD_TYPE || baseCallName === 'tool_grep') {
                return ACTIVE_TOOL_KEYWORD_TYPE;
            }
            if (toolCall?.toolType === ACTIVE_TOOL_RANDOM_TYPE || baseCallName === 'tool_random') {
                return ACTIVE_TOOL_RANDOM_TYPE;
            }
            return '';
        };

        const getToolCallDisplayName = (toolCall) => {
            const groupKey = getActiveToolUiGroupKey(toolCall);
            if (groupKey === ACTIVE_TOOL_WEB_TYPE) return 'Tavily 联网搜索';
            if (groupKey === ACTIVE_TOOL_KEYWORD_TYPE) return '关键词检索';
            if (groupKey === ACTIVE_TOOL_RANDOM_TYPE) return '随机生成';
            return toolCall?.name || '工具调用';
        };

        const getToolCallModeText = (toolCall) => {
            const groupKey = getActiveToolUiGroupKey(toolCall);
            const query = String(toolCall?.query || '');

            if (groupKey === ACTIVE_TOOL_WEB_TYPE) {
                const hasUrl = extractWebUrlsFromToolQuery(query).length > 0;
                return hasUrl ? '读取网页' : '联网搜索';
            }

            if (groupKey === ACTIVE_TOOL_KEYWORD_TYPE) {
                return '关键词检索';
            }
            if (groupKey === ACTIVE_TOOL_RANDOM_TYPE) return '随机生成';
            return '工具调用';
        };

        const TOOL_CALL_RUNNING_STATUSES = ['running', 'receiving', 'queued'];
        const getToolCallEffectiveStatus = (toolCall) => (
            toolCall?.status === 'continuing' ? 'done' : (toolCall?.status || 'queued')
        );

        const getCurrentThinkingToolCall = (message) => {
            const toolCalls = Array.isArray(message?.toolCalls) ? message.toolCalls : [];
            const runningToolCall = toolCalls.find(toolCall => TOOL_CALL_RUNNING_STATUSES.includes(getToolCallEffectiveStatus(toolCall)));
            if (runningToolCall) return runningToolCall;
            if (
                activeToolContinuationMessageId.value === message?.id
                && !activeToolContinuationHasResponse.value
                && (isGenerating.value || activeToolContinuationPending.value)
            ) {
                return toolCalls.find(toolCall => toolCall?.id === activeToolContinuationToolCallId.value) || null;
            }
            return null;
        };

        const getToolCallReasoningParts = (toolCalls) => (Array.isArray(toolCalls) ? toolCalls : [])
            .map(item => String(item?.reasoning || '').trim())
            .filter(Boolean)
            .filter((text, index, items) => items.indexOf(text) === index);

        const getAssistantReasoningText = (message) => {
            const parts = [];
            const seen = new Set();
            const appendPart = (value) => {
                const text = String(value || '').trim();
                if (!text || seen.has(text)) return;
                seen.add(text);
                parts.push(text);
            };

            appendPart(message?.reasoning);
            getToolCallReasoningParts(message?.toolCalls).forEach(appendPart);
            return parts.join('\n\n');
        };

        const hasThinkingOrTools = (message) => {
            if (!message) return false;
            return !!(
                getAssistantReasoningText(message)
                || (Array.isArray(message.toolCalls) && message.toolCalls.length > 0)
                || (parseCot(message.content || '').cot)
            );
        };

        const isMessageThinkingOrRunning = (message) => {
            const isLast = chatHistory.value[chatHistory.value.length - 1] === message;
            if (isLast && isThinking.value) return true;
            if (getCurrentThinkingToolCall(message)) return true;
            const cotInfo = parseCot(message.content || '');
            if (isLast && isGenerating.value && cotInfo.cot && !cotInfo.isFinished) {
                return true;
            }
            return false;
        };

        const isThinkingSummaryOpen = (message) => {
            if (message?.isSummaryOpen !== undefined) return message.isSummaryOpen !== false;
            return isMessageThinkingOrRunning(message);
        };

        const toggleThinkingSummary = (message) => {
            if (!message) return;
            message.isSummaryOpen = !isThinkingSummaryOpen(message);
            saveChatHistoryNow();
        };

        const markThinkingSummaryDetailOpened = (message, event) => {
            if (!message || !event?.target?.open) return;
            message.hasOpenedSummaryDetail = true;
            if (message.isSummaryOpen === undefined && isMessageThinkingOrRunning(message)) {
                message.isSummaryOpen = true;
            }
            saveChatHistoryNow();
        };

        const getToolCallStepText = (toolCall) => {
            const modeText = getToolCallModeText(toolCall);
            return `${modeText}: ${toolCall.query}`;
        };

        const getTimelineCharCount = (text) => Array.from(String(text || '')).length;

        const getTimelineSteps = (message) => {
            const steps = [];
            const isLastMessage = chatHistory.value[chatHistory.value.length - 1] === message;
            const isGeneratingMessage = isLastMessage && isGenerating.value;
            const cotInfo = parseCot(message.content || '');

            // 1. 初始原生思考
            const reasoningText = getAssistantReasoningText(message);
            if (reasoningText) {
                steps.push({
                    id: 'init-reasoning',
                    type: 'thinking',
                    text: reasoningText,
                    title: '原生思考',
                    charCount: getTimelineCharCount(reasoningText),
                    isLive: isLastMessage && isThinking.value
                });
            }

            // 2. 工具调用列表
            if (Array.isArray(message.toolCalls) && message.toolCalls.length > 0) {
                message.toolCalls.forEach((toolCall, idx) => {
                    const status = getToolCallEffectiveStatus(toolCall);
                    const reason = cleanActiveToolCallReason(toolCall?.reason);
                    if (reason) {
                        steps.push({
                            id: `tool-reason-${toolCall.id || idx}`,
                            type: 'thinking',
                            text: reason,
                            title: reason,
                            isReason: true
                        });
                    }
                    steps.push({
                        id: `tool-call-${toolCall.id || idx}`,
                        type: 'tool',
                        toolCall: toolCall,
                        title: getToolCallDisplayName(toolCall),
                        text: getToolCallStepText(toolCall),
                        status
                    });
                });
            }

            // 3. 分析过程 (CoT)
            const cotText = String(cotInfo.rawCot || '').trim();
            if (cotText) {
                steps.push({
                    id: 'cot-reasoning',
                    type: 'thinking',
                    text: cotText,
                    title: '分析过程',
                    charCount: getTimelineCharCount(cotText),
                    isLive: isGeneratingMessage && !cotInfo.isFinished
                });
            }

            return steps;
        };

        const calendarClock = () => realTimeClock.capture(settings.realTimePreference);
        const sourceFingerprint = async text => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text))),
            byte=>byte.toString(16).padStart(2,'0')).join('');
        const journalRecoveryBusy = ref('');
        const journalRecoveryTarget = ref(null);

        const journalCardPicker = ref(null);
        function captureJournalSelection(field, leavingSource=false) {
            const picker=journalCardPicker.value;
            if(!picker || picker.saving || field?.dataset?.journalSource!==String(picker.id))return;
            if(!leavingSource && field!==document.activeElement)return;
            const start=field.selectionStart, end=field.selectionEnd;
            // A collapsed selection is normal when the focus moves to the date or the save button.
            if(end<=start || (start===picker.start && end===picker.end))return;
            picker.start=start;picker.end=end;
            picker.excerpt=field.value.slice(start,end);
            picker.feedback='';
        }
        const journalSelectionChanged=()=>captureJournalSelection(document.activeElement);
        onMounted(()=>document.addEventListener('selectionchange',journalSelectionChanged));
        onBeforeUnmount(()=>document.removeEventListener('selectionchange',journalSelectionChanged));
        // Resolve an explicit manual selection within this turn only. Never search past
        // another reply, or use the topic of the preceding turn as source authority.
        function journalQuestionIndex(index){
            const rows=chatHistory.value;
            let n=index-1;
            while(n>=0 && ['tool','system'].includes(rows[n]?.role)){
                if(!journalRowOwned(rows[n]) || rows[n].proactive || rows[n].responseError)return -1;
                n--;
            }
            return rows[n]?.role==='user'?n:-1;
        }
        function journalRowOwned(row){
            const owner=currentCharacter.value?.uuid;
            return !!row && !!owner && !row.worldDiscussion && !row.worldRecallSources?.length &&
                !row.worldRecallSourceGroups?.length && (!row.world||row.world==='main') &&
                (!row.branchId||row.branchId===STORY_BRANCH_MAIN_ID) &&
                (!row.storyBranchId||row.storyBranchId===STORY_BRANCH_MAIN_ID) &&
                (!row.storyScopeId||row.storyScopeId===owner) &&
                (!row.owner||row.owner===owner) && (!row.characterId||row.characterId===owner);
        }
        function cardDraftAt(msg,index){
            return cardPair(msg,index)?.journalDrafts?.findLast(d=>d.owner===currentCharacter.value?.uuid && d.cardSource?.id===msg.id);
        }
        const journalIssue=ref(null);
        watch([currentView,activeStoryBranchId,()=>currentCharacter.value?.uuid],()=>{
            journalIssue.value=null;
            if(!journalCardPicker.value?.saving)journalCardPicker.value=null;
        });
        // Presentation only. Any eligible mainline reply also has a manual action.
        const journalInline = msg => msg?.role==='assistant' && (
            journalCardPicker.value?.id===msg.id || /<[a-z][^>]*>/i.test(msg.content) ||
            msg.toolCalls?.some(t=>t.callName==='fry_journal_write'||t.baseCallName==='fry_journal_write'));
        function proposedMeasurement(msg) {
            for(const t of msg.toolCalls||[]){
                if(t.status!=='done' || (t.callName!=='fry_journal_write' && t.baseCallName!=='fry_journal_write'))continue;
                try{
                    const m=JSON.parse(t.resultText).results?.[0]?.proposedMeasurement;
                    if(m){FryJournal.validRules(m);return m;}
                }catch{ /* No usable suggestion; allow manual confirmation. */ }
            }
        }
        const journalForeign = m => m?.worldDiscussion || CoupleCalendarChat.offWorld(parseCot(String(m?.content || '')).main,storyBranches.value);
        // Share one in-flight projection read. Edit/commit guards always read a fresh snapshot.
        let archiveRead;
        if(globalThis.ChantLab?.enabled)ChantArchive.bind(async (ids,committed,focus)=>{
            const ready=()=>startupChatReady.value && currentCharacter.value?.uuid===ChantLab.owner() &&
                activeStoryBranchId.value===STORY_BRANCH_MAIN_ID && !storyBranchSwitching.value &&
                !localStorage.getItem('rp_hub_full_backup_pending_v1');
            if(!committed&&!ready())return [];
            const owner=ChantLab.owner();
            let saved=committed;
            if(!saved&&focus==='projection'){
                if(archiveRead?.owner!==owner){
                    const task=getScopedStoredValue('chat',owner).finally(()=>{if(archiveRead?.task===task)archiveRead=null});
                    archiveRead={owner,task};
                }
                saved=await archiveRead.task;
                if(owner!==ChantLab.owner())return [];
                focus=null;
            }
            if(!saved)saved=await getScopedStoredValue('chat',owner);
            if((!committed&&!ready())||!Array.isArray(saved))return [];
            if(focus!=null){
                const i=saved.findIndex(m=>m.id===focus);
                if(i<0)return [];
                const start=saved[i].role==='assistant'?i-1:i;
                return start<0?[]:archiveSourceRows(saved.slice(start,start+2));
            }
            return archiveSourceRows(saved,ids);
        },getMainDb,archiveSourceRows);

        function archiveSourceRows(saved,ids){
            return saved.map((m,i)=>{
                const sourceId=m?.role==='user'?m.id:saved[i-1]?.id;
                if(ids&&!ids.has(sourceId)&&!ids.has(String(sourceId)))return null;
                if(!m?.id||m.chantSource||m.source==='chant'||!['user','assistant'].includes(m.role)||m.proactive||m.responseError||m.worldRecallSources?.length||
                    m.deleted||m.hidden||m.noSync||m.secret||m.sensitive||m.private||m.isPrivate||m.confidential||journalForeign(m)||
                    [m.world,m.storyBranchId,m.branchId].some(w=>w&&w!=='main')||
                    [m.owner,m.storyScopeId,m.characterId].some(owner=>owner&&owner!==ChantLab.owner()))return null;
                const images=ChantArchive.attachmentImages(m.imageAttachments);
                const raw=stripUiTemplateUpdateBlock(parseCot(String(m.content||'')).main);
                const visible=ChantArchive.visibleSource(raw,images);
                return visible?.trim()||images.length?{id:m.id,role:m.role,content:visible,html:/<[a-z][^>]*>/i.test(raw)?raw:null,images,realAt:realTimeClock.sent(m)?.instant??null}:null;
            });
        }

        function cardProblem(msg,index){
            if(!startupChatReady.value||storyBranchSwitching.value||isConversationBusy.value||
                localStorage.getItem('rp_hub_full_backup_pending_v1'))return '请等当前对话或恢复操作结束，再点补存手札。';
            if(activeStoryBranchId.value!==STORY_BRANCH_MAIN_ID||!currentCharacter.value?.uuid||
                chatHistory.value[index]!==msg||msg?.role!=='assistant')return '请回到原来的主线回复再试。';
            if(msg.proactive||msg.responseError||typeof msg.content!=='string')return '请从主线中完整的原回复补存。';
            const user=chatHistory.value[journalQuestionIndex(index)];
            if(!user||user.proactive||user.responseError||typeof user.content!=='string'||!user.id||!msg.id)
                return '没有找到能配对的原消息，请核对这条回复和前面的提问。';
            if(!journalRowOwned(user)||!journalRowOwned(msg))return '这轮有其他世界的来源标记，不能直接写入家庭手札。请核对原消息。';
            return '';
        }
        function cardPair(msg,index) {
            return cardProblem(msg,index)?null:chatHistory.value[journalQuestionIndex(index)];
        }

        // Parse only the source's static text in an inert template. Never attach card markup to a document.
        function cardPlainText(content, legacy=false, whole=false) {
            const raw=stripUiTemplateUpdateBlock(parseCot(content).main);
            const template=document.createElement('template');
            template.innerHTML=raw;
            const fragment=template.content;
            if(!legacy)for(const frame of fragment.querySelectorAll('iframe[srcdoc]')){
                const embedded=document.createElement('template');
                embedded.innerHTML=frame.getAttribute('srcdoc');
                frame.replaceWith(embedded.content);
            }
            if(whole)for(const form of fragment.querySelectorAll('form:not([hidden]):not([aria-hidden="true"])')){
                if(form.style.display!=='none'&&!['hidden','collapse'].includes(form.style.visibility))
                    form.replaceWith(...form.childNodes);
            }
            fragment.querySelectorAll('script,style,template,link,meta,head,title,iframe,object,embed,img,picture,video,audio,svg,math,canvas,noscript,form,button,input,textarea,[hidden],[aria-hidden="true"]').forEach(el=>el.remove());
            fragment.querySelectorAll('[style]').forEach(el=>{
                if(el.style.display==='none'||['hidden','collapse'].includes(el.style.visibility))el.remove();
            });
            const selector='article,section,div,main,p,table,blockquote,ul,ol';
            const blocks=fragment.querySelectorAll(selector);
            if(!legacy){
                // A block boundary is one separator, not an extra break on each side.
                // Empty paragraphs and explicit BRs each occupy a line; wrappers do not.
                const lines=[];
                let inline='';
                const flush=()=>{if(inline){lines.push(inline);inline='';}};
                const walk=node=>{
                    const first=lines.length;
                    for(const child of node.childNodes){
                        if(child.nodeType===3){
                            const value=child.data.replace(/\r\n?/g,'\n');
                            if(!value.trim() && (value.includes('\n')||!inline))continue;
                            inline+=value;
                        }else if(child.nodeType===1){
                            if(child.tagName==='BR'){lines.push(inline);inline='';continue;}
                            if(child.matches(selector+',li,tr,h1,h2,h3,h4,h5,h6,header,footer,figure,figcaption,dt,dd,pre')){
                                flush();walk(child);flush();
                            }else {
                                if(child.matches('td,th') && inline)inline+=' ';
                                walk(child);
                            }
                        }
                    }
                    if(!inline && lines.length===first && node.matches?.('p,div,li,blockquote'))lines.push('');
                };
                // Do not depend on a particular card tag. Keep non-card narration
                // outside distinct HTML cards out of the default selection.
                const root=fragment.childElementCount===1 && fragment.firstElementChild;
                if(!whole && root && root.matches('article,section,main,div,table,blockquote,ul,ol'))walk(root);
                else walk(fragment);
                flush();
                return lines.join('\n').trim();
            }
            // Unfinished drafts from older builds use offsets in the former representation.
            const pieces=[];
            for(const el of blocks){
                if(el.parentElement?.closest(selector))continue;
                el.querySelectorAll('br').forEach(br=>br.replaceWith('\n'));
                el.querySelectorAll('p,section,article,div,li,tr,h1,h2,h3,h4,blockquote').forEach(block=>{
                    block.before('\n');block.after('\n');
                });
                const text=el.textContent.trim();
                if(text)pieces.push(text);
            }
            return pieces.join('\n\n');
        }

        // Compare only for provenance. Keep the exact edited line breaks in the note.
        // Never join two text lines or permit a missing sentence in the source range.
        const blankLines=/\n(?:[ \t\u00a0\u3000]*\n)+/g;
        const compactLines=text=>text.replace(blankLines,'\n');
        function journalSourceRange(original,{excerpt,start,end}) {
            if(start>=0 && end>start && compactLines(original.slice(start,end))===compactLines(excerpt))
                return {start,end};
            const exact=original.indexOf(excerpt);
            if(exact>=0)return {start:exact,end:exact+excerpt.length};
            // Pasting a section or shortening the selection may have lost the original offsets.
            const target=compactLines(excerpt), at=compactLines(original).indexOf(target);
            if(at<0)return null;
            let left=at,right=at+target.length;
            for(const gap of original.matchAll(blankLines)){
                if(gap.index>=right)break;
                if(gap.index<left)left+=gap[0].length-1;
                right+=gap[0].length-1;
            }
            return {start:left,end:right};
        }

        async function openJournalCard(msg,index,whole=false) {
            if(journalCardPicker.value?.saving)return;
            const report=message=>{journalIssue.value={index,id:msg.id,message};};
            journalIssue.value=null;
            const problem=cardProblem(msg,index);
            if(problem){report(problem);return;}
            const question=journalQuestionIndex(index),user=chatHistory.value[question];
            if([msg,user].some(row=>chatHistory.value.filter(m=>m.role===row.role&&String(m.id)===String(row.id)).length!==1)){
                report('这轮的原消息标识有重复，暂时不能安全补存。');return;
            }
            if(journalCardPicker.value?.id===msg.id&&journalCardPicker.value.owner===currentCharacter.value.uuid){
                const open=journalCardPicker.value;
                if(whole&&!open.whole){
                    open.whole=true;open.plain=cardPlainText(msg.content,false,true);
                    open.start=-1;open.end=-1;
                }
                document.querySelector('.journal-card-recovery textarea')?.scrollIntoView({block:'center'});return;
            }
            const owner=currentCharacter.value.uuid, html=msg.content, text=user.content;
            const plain=cardPlainText(html,false,whole),suggestion=proposedMeasurement(msg);
            if(!plain && !suggestion){report('这条回复没有可核对的静态正文，请检查原卡片是否完整。');return;}
            const first=Math.max(0,question-15);
            const rows=chatHistory.value.slice(first,question+1).map((m,i)=>({role:m.role,content:parseCot(String(m.content||'')).main,_sourceIndexes:[first+i]}));
            const dates=FryChat.dateContext(chatHistory.value,question,m=>!journalRowOwned(m),rows);
            const days=[...new Set([...dates.days,dates.turnDay])].filter(FryJournal.date).sort();
            const today=calendarClock().display.localMinute.slice(0,10);
            const latestDay=[today,msg.shellSentAt?.localMinute?.slice(0,10),msg.realTimeDisplay?.localMinute?.slice(0,10)].filter(FryJournal.date).sort()[0];
            try {
                const [assistantHash,userHash,data]=await Promise.all([sourceFingerprint(html),sourceFingerprint(text),FryJournal.read(getMainDb())]);
                const book=FryJournal.bookFor(data,owner)||FryJournal.newBook(owner);
                const source=String(user.id);
                const receipt=FryJournal.receiptFor(book,source,JSON.stringify([source,'journal-text']));
                const entry=book.entries.find(e=>e.id===receipt?.entry);
                const prior=book.receipts.find(r=>r.request===JSON.stringify([source,'state','','']));
                const anchored=entry?.day || prior?.measurementDay;
                if(anchored && !days.includes(anchored))days.push(anchored);
                if(cardPair(msg,index)!==user || currentCharacter.value.uuid!==owner || msg.content!==html || user.content!==text)
                    throw Error('原对话已变化，请重新打开卡片核对');
                journalCardPicker.value={id:msg.id,whole,userId:String(user.id),owner,assistantHash,userHash,plain,dates,days,latestDay,
                    day:anchored||(days.length===1 ? days[0] : ''),action:'create',start:-1,end:-1,excerpt:'',feedback:'',saving:false,
                    weight:suggestion?.weight??'',length:suggestion?.length??'',proposed:!!suggestion,
                    measured:!!prior,revision:book.revision,entry:entry?.id,rev:entry?.rev,anchored:!!anchored,
                    noted:!!entry && !receipt.undone};
                await nextTick();
                document.querySelector('.journal-card-recovery textarea')?.scrollIntoView({block:'center'});
            } catch(e){report('暂时无法核对原文，请重新打开这条回复。');}
        }

        async function saveCardMeasurement(msg,index) {
            const picker=journalCardPicker.value,user=cardPair(msg,index);
            if(!picker || picker.saving || picker.measured || journalRecoveryBusy.value)return;
            picker.saving=true;
            try {
                const {day,owner,userId}=picker;
                if(!user || picker.id!==msg.id || userId!==String(user.id) ||
                    chatHistory.value.filter(m=>m.role==='user'&&String(m.id)===userId).length!==1)
                    throw Error('无法核对原对话，请重新打开。');
                if(!FryJournal.date(day)||day>picker.latestDay||(picker.days.length&&!picker.days.includes(day)))
                    throw Error('请先核对测量当天的日期。');
                const html=msg.content,text=user.content;
                const guard=()=>journalCardPicker.value===picker && cardPair(msg,index)===user &&
                    owner===currentCharacter.value?.uuid && msg.content===html && user.content===text && picker.day===day;
                const patch={};
                for(const k of FryJournal.metrics){
                    const raw=String(picker[k]).trim();
                    if(!raw)continue;
                    if(!/^\d+(?:\.\d+)?$/.test(raw))throw Error('请填写实测数字，没量的项目留空。');
                    patch[k]=Number(raw);
                }
                if(!Object.keys(patch).length)throw Error('请先填写体重或尾长。');
                FryJournal.validRules(patch);
                const [a,u]=await Promise.all([sourceFingerprint(html),sourceFingerprint(text)]);
                if(!guard()||a!==picker.assistantHash||u!==picker.userHash)
                    throw Error('原消息已变化，请重新打开核对。');
                const result=await FryJournal.write(getMainDb(),{world:'main',owner,by:'mom',guard,
                    request:JSON.stringify([userId,'state','',''])},{op:'confirm-measurement',turn:userId,day,
                    id:picker.entry,rev:picker.rev,revision:picker.revision,patch});
                picker.measured=true;picker.anchored=true;
                picker.feedback=result.repeated?'本轮测量已记过，没有重复保存。':
                    picker.noted?'正文和测量都已保存。':'测量已保存，正文还没有补存。';
            } catch(e){picker.feedback=e.message||'测量没能保存，请重新核对。';}
            finally{picker.saving=false;}
        }

        async function openJournalCardAfterSave(msg,index,picker) {
            const data=await FryJournal.read(getMainDb());
            if(journalCardPicker.value!==picker || !cardPair(msg,index))return;
            const book=FryJournal.bookFor(data,picker.owner);
            const receipt=FryJournal.receiptFor(book,picker.userId,JSON.stringify([picker.userId,'journal-text']));
            const entry=book?.entries.find(e=>e.id===receipt?.entry);
            if(entry){
                Object.assign(picker,{revision:book.revision,entry:entry.id,rev:entry.rev,day:entry.day,
                    anchored:true,noted:true,feedback:'正文已记录，测量还需要核对。'});
            }
        }

        async function saveJournalSelection(msg,index) {
            const picker=journalCardPicker.value, user=cardPair(msg,index);
            if(!picker || picker.saving || picker.noted)return;
            picker.saving=true;
            const {day,action,excerpt}=picker;
            try {
                if(!user || picker.id!==msg.id || picker.owner!==currentCharacter.value?.uuid || picker.userId!==String(user.id))
                    throw Error('原对话已变化，请重新打开卡片核对');
                if(!excerpt.trim())throw Error('请先选择或粘贴要补存的原文');
                if(!FryJournal.date(day))throw Error('请先选择这篇留言的剧情日期');
                if(picker.days.length ? !picker.days.includes(day) : day>picker.latestDay)
                    throw Error('日期无效，请核对原剧情日期，不能选择未来的日期');
                if(!['create','append'].includes(action))throw Error('请选择写入方式');
                if(journalRecoveryBusy.value)throw Error('另一段留言正在补存，请稍后再试');
                const html=msg.content,text=user.content;
                const stillCurrent=()=>cardPair(msg,index)===user && picker.owner===currentCharacter.value?.uuid && msg.content===html && user.content===text;
                picker.feedback='正在核对原文…';
                const [a,u]=await Promise.all([sourceFingerprint(html),sourceFingerprint(text)]);
                if(!stillCurrent() || a!==picker.assistantHash || u!==picker.userHash)throw Error('原消息已变化，请重新选取');
                const original=cardPlainText(html,false,picker.whole);
                const range=journalSourceRange(original,picker);
                if(!range)throw Error('请保留原卡片里连续的文字。可以调整空行，或重新选一段原文。');
                const args={action,day,text:excerpt};
                // Only a human recovering an undated card can explicitly provide this date.
                const journalDates=picker.days.length ? picker.dates : {...picker.dates,days:[day]};
                const ctx={world:'main',owner:picker.owner,source:picker.userId,today:picker.dates.turnDay,
                    journalDates,text,current:stillCurrent};
                FryChat.groundedDay(ctx,args);
                const cardSource={id:msg.id,fingerprint:a,layout:picker.whole?3:2,...range};
                const draft=await keepJournalDraft(ctx,args,'原稿已保留，尚未写入手札',action==='append',false,cardSource,user);
                if(!draft || !stillCurrent())throw Error('原对话已变化，请核对原稿后再试');
                await retryJournalDraft(user,draft);
                if(journalCardPicker.value===picker){
                    if(draft.status && !picker.measured && (String(picker.weight).trim() || String(picker.length).trim())){
                        await openJournalCardAfterSave(msg,index,picker);
                    }else journalCardPicker.value=null;
                }
            } catch(e){
                picker.feedback=e.message || '补存失败，待补存原文仍在';
                if(!cardPair(msg,index))showToast(picker.feedback,'warning');
            } finally {picker.saving=false;}
        }

        async function keepJournalDraft(ctx, args, error, selectable, readOnly = false, cardSource = null, sourceMessage = null) {
            if (!ctx?.current() || ctx.world !== 'main' || !['create','append'].includes(args?.action) ||
                typeof args.text !== 'string' || !args.text.trim()) return;
            const matches = chatHistory.value.filter(m => m.role === 'user' && String(m.id) === ctx.source);
            if(sourceMessage && (matches.length!==1 || matches[0]!==sourceMessage))
                throw Error('原用户消息标识不唯一，请先复制保留原文');
            const msg = sourceMessage || matches[0];
            const fingerprint = await sourceFingerprint(ctx.text);
            if (!ctx.current() || !msg || msg.content !== ctx.text) return;
            msg.journalDrafts ||= [];
            const drafts = msg.journalDrafts;
            const existing = drafts.find(d => d.owner === ctx.owner && d.fingerprint === fingerprint &&
                JSON.stringify(d.args) === JSON.stringify(args) && JSON.stringify(d.cardSource || null) === JSON.stringify(cardSource));
            if (!existing) drafts.push({id:generateUUID(), owner:ctx.owner, source:ctx.source, fingerprint,
                today:ctx.today, journalDates:ctx.journalDates, args, selectable, readOnly, error, ...(cardSource ? {cardSource} : {})});
            const retained = existing || drafts.at(-1);
            if (!await saveChatHistoryNow())
                showToast('本机暂时存不下草稿。请先展开手札原稿，复制留存。','warning');
            return retained;
        }

        // Only a visible mainline exchange with a real receipt (or a precise lookup
        // in this same tool turn) can nominate an entry. Never infer it from a date.
        async function currentAnnotationEntry(index,messages,lookup) {
            const seen=new Set(messages.filter(m=>!m._classicMemory && ['user','assistant'].includes(m.role))
                .flatMap(m=>m._sourceIndexes||[]));
            const sources=[];
            for(let i=index-1;i>=Math.max(1,index-16);i--){
                const m=chatHistory.value[i];
                if(journalForeign(m))break;
                if(m?.role!=='assistant'||m.proactive||m.responseError||!seen.has(i))continue;
                const u=chatHistory.value[i-1];
                if(u?.role!=='user'||!u.id||u.proactive||journalForeign(u))break;
                const linked=m.toolCalls?.some(c=>c.status==='done' && [c.callName,c.baseCallName].some(n=>n==='fry_journal_write'||n==='fry_journal_annotate')) ||
                    u.journalDrafts?.some(d=>d.status&&d.owner===currentCharacter.value?.uuid);
                if(linked)sources.push({id:String(u.id),direct:i===index-1});
                else if(journalInline(m)||u.journalDrafts?.length)break; // Never fall back past an unsaved card.
            }
            if(!lookup && !sources.length)return null;
            const book=FryJournal.bookFor(await FryJournal.read(getMainDb()),currentCharacter.value.uuid);
            if(!book)return null;
            const entries=new Map();
            const target=id=>book.entries.find(e=>e.id===id && e.notes.some(n=>n.by==='dad'));
            if(lookup){
                const entry=target(lookup.id);
                return entry?.rev===lookup.rev?entry:null;
            }
            for(const source of sources){
                const r=FryJournal.receiptFor(book,source.id,JSON.stringify([source.id,'journal-text'])) ||
                    book.receipts.find(r=>r.request===JSON.stringify([source.id,'journal-mom']));
                const e=r&&!r.undone&&target(r.entry);
                if(!e || !e.notes.some(n=>n.id===(r.annotationNote||r.note)))return null;
                if(source.direct)return e;
                entries.set(e.id,e);
            }
            return entries.size===1?entries.values().next().value:null;
        }

        // Manual import is bound to the selected mainline row, never to its prose.
        const manualEntry=ref(null);
        let manualSequence=0;
        const manualAuthor=m=>['user','assistant'].includes(m?.role)?m.role:
            (!m?.role&&typeof m?.isSelf==='boolean'?(m.isSelf?'user':'assistant'):'');
        const sourceValid=(m,i,owner)=>!!m&&chatHistory.value[i]===m&&currentCharacter.value?.uuid===owner&&
            activeStoryBranchId.value==='main'&&getCurrentStoryBranchScopeId()===owner&&!!owner&&
            startupChatReady.value&&!storyBranchSwitching.value&&journalRowOwned(m)&&!m.chantSource&&
            !m.responseError&&!m.proactive&&!!manualAuthor(m)&&typeof m.content==='string'&&
            !localStorage.getItem('rp_hub_full_backup_pending_v1');
        function closeManual(){
            manualSequence++;manualEntry.value=null;
            document.getElementById('manual-journal')?.close();
        }
        watch([activeStoryBranchId,currentView,()=>currentCharacter.value?.uuid],closeManual);
        function manualSelect(el){
            const p=manualEntry.value;
            if(!p||p.busy||p.noted||el.selectionStart>=el.selectionEnd)return;
            if(el.selectionStart===p.start&&el.selectionEnd===p.end)return;
            p.start=el.selectionStart;p.end=el.selectionEnd;
            p.excerpt=p.plain.slice(p.start,p.end);p.feedback='';
        }
        function manualFeedback(e){
            if(e?.name==='QuotaExceededError')return '手机空间不足，请腾出空间后重试。';
            if(e?.name==='Error'&&e.message&&/[\u4e00-\u9fff]/.test(e.message))return e.message;
            return '还没能确认保存结果。请重新打开原消息核对，已保存的内容不会重复添加。';
        }
        async function openManual(m,i){
            if(manualEntry.value)return;
            const owner=currentCharacter.value?.uuid,seq=++manualSequence;
            const p=manualEntry.value=reactive({busy:true,mom:manualAuthor(m)==='user',feedback:'',entries:[],start:-1,end:-1,
                index:i,owner,original:m?.content,role:manualAuthor(m),rawId:m?.id,weight:'',length:'',target:'',day:''});
            document.getElementById('manual-journal').showModal();
            try{
                if(!journalRowOwned(m)||m.chantSource)throw Error('这条消息来自番外或其他来源，请回到原主线选择。');
                if(m.responseError)throw Error('这条回复没有接收完整，请选一条已收到的原消息。');
                if(!sourceValid(m,i,owner))throw Error('当前主线或原消息已变化，请回到原消息重新打开。');
                if(isConversationBusy.value||m.isEditing_Message)throw Error('请先结束编辑或等待回复完成，再打开这条消息。');
                const raw=p.mom?m.content:stripUiTemplateUpdateBlock(parseCot(m.content).main);
                const plain=p.mom||!/<[a-z][^>]*>/i.test(raw)?raw:cardPlainText(m.content,false,true);
                p.plain=plain.replace(/\r\n?/g,'\n');
                p.excerpt=p.plain;
                const digest=await sourceFingerprint(p.original);
                const hasId=m.id!=null&&String(m.id)!=='';
                const rows=chatHistory.value;
                const unique=row=>row?.id!=null&&String(row.id)!==''&&
                    rows.filter(x=>manualAuthor(x)===manualAuthor(row)&&String(x.id)===String(row.id)).length===1;
                const token=hasId&&unique(m)?'id:'+String(m.id):'legacy:'+p.role+':'+digest+':'+
                    rows.slice(0,i).filter(x=>manualAuthor(x)===p.role&&x.content===p.original).length;
                // Reuse the automatic receipt when the original turn can be verified. No
                // question is required for an old independent reply or a second message.
                const question=p.mom?-1:journalQuestionIndex(i);
                const u=rows[question],linked=unique(u)&&journalRowOwned(u)&&!u.proactive&&!u.responseError;
                p.source=p.mom&&unique(m)?String(m.id):linked?String(u.id):'manual:'+token;
                p.link=linked?{index:question,id:u.id,text:u.content}:null;
                p.origin={role:p.role,key:token,digest};
                const book=FryJournal.bookFor(await FryJournal.read(getMainDb()),owner)||FryJournal.newBook(owner);
                if(seq!==manualSequence)return;
                if(!manualCurrent(p))throw Error('原消息有变化，请重新打开。');
                const key=JSON.stringify([p.source,p.mom?'journal-mom':'journal-text']);
                const receipt=p.mom?book.receipts.find(r=>r.request===key):FryJournal.receiptFor(book,p.source,key);
                const entry=book.entries.find(e=>e.id===receipt?.entry);
                if(receipt&&(!entry||receipt.undone))throw Error('原来的留言已经撤销或移除，请到手札核对。');
                const measured=!p.mom&&book.receipts.find(r=>r.request===JSON.stringify([p.source,'state','','']));
                p.entries=book.entries.map(e=>({id:e.id,rev:e.rev,day:e.day,label:e.day+' · '+e.notes[0].text.slice(0,22)})).reverse();
                p.latest=calendarClock().display.localMinute.slice(0,10);
                const known=m.shellSentAt?.localMinute?.slice(0,10)||m.realTimeDisplay?.localMinute?.slice(0,10);
                if(receipt?.manual && receipt.manual.digest!==digest)throw Error('这条消息补存后有过修改，请先到手札核对原留言。');
                p.day=entry?.day||measured?.measurementDay||(FryJournal.date(known)&&known<=p.latest?known:'');
                p.anchored=!!(entry||measured?.measurementDay);p.revision=book.revision;
                p.noted=!!entry;p.measured=!!measured;p.target=entry?.id||'';
                p.action=entry?'append':p.mom&&p.entries.length?'append':'create';
                const suggested=proposedMeasurement(m);
                p.weight=suggested?.weight??'';p.length=suggested?.length??'';
                p.loaded=true;
            }catch(e){p.feedback=manualFeedback(e)}finally{p.busy=false}
        }
        function manualCurrent(p){
            const m=chatHistory.value[p.index],u=chatHistory.value[p.link?.index];
            return manualEntry.value===p&&sourceValid(m,p.index,p.owner)&&m.id===p.rawId&&m.content===p.original&&
                manualAuthor(m)===p.role&&!m.isEditing_Message&&!isConversationBusy.value&&
                (!p.link||(u?.id===p.link.id&&u.content===p.link.text&&journalQuestionIndex(p.index)===p.link.index));
        }
        function chooseManualTarget(){
            const p=manualEntry.value;
            const e=p.entries.find(e=>e.id===p.target);
            if(e&&!p.anchored)p.day=e.day;
        }
        async function saveManual(measure=false){
            const p=manualEntry.value;
            if(!p||p.busy||!p.loaded||(measure?(p.mom||p.measured):p.noted))return;
            p.busy=true;p.feedback='';
            try{
                const {source,owner,day,action}=p;
                const guard=()=>manualCurrent(p);
                if(!guard())throw Error('原消息、主线或编辑状态有变化，请关闭后重新选取。');
                if(!FryJournal.date(day)||day>p.latest)throw Error('请选择实际记录的日期，不能晚于今天。');
                const target=p.entries.find(x=>x.id===p.target);
                const ctx={world:'main',owner,guard,manual:p.origin};
                let change;
                if(measure){
                    const patch={};
                    for(const key of FryJournal.metrics){
                        const v=String(p[key]).trim();if(!v)continue;
                        if(!/^\d+(?:\.\d+)?$/.test(v))throw Error('请填写实测数字，没量的留空。');
                        patch[key]=Number(v);
                    }
                    if(!Object.keys(patch).length)throw Error('请先填写体重或尾长。');
                    FryJournal.validRules(patch);
                    Object.assign(ctx,{by:'mom',request:JSON.stringify([source,'state','',''])});
                    change={op:'confirm-measurement',turn:source,day,patch,revision:p.revision,
                        id:p.noted?target?.id:undefined,rev:p.noted?target?.rev:undefined};
                }else{
                    if(!p.excerpt?.trim())throw Error('请先选取要保存的原文。');
                    const range=journalSourceRange(p.plain,p);
                    if(!range||compactLines(p.plain.slice(range.start,range.end))!==compactLines(p.excerpt))
                        throw Error('请选取一段连续的原话。可以增减空行，请保留文字和表情。');
                    if(action==='append'&&(!target||target.day!==day))throw Error('请选择同一天的目标手札，或改为新写一篇。');
                    ctx.manual={...p.origin,...range};
                    Object.assign(ctx,{by:p.mom?'mom':'dad',source:p.mom?undefined:source,
                        request:JSON.stringify([source,p.mom?'journal-mom':'journal-text'])});
                    change={op:action,day,explicitDay:true,text:p.excerpt,
                        ...(action==='append'?{id:target.id,rev:target.rev}:{})};
                }
                const result=await FryJournal.write(getMainDb(),ctx,change);
                const book=FryJournal.bookFor(await FryJournal.read(getMainDb()),owner);
                const receipt=book?.receipts.find(r=>r.request===ctx.request);
                const entry=book?.entries.find(e=>e.id===result.id);
                if(!receipt||receipt.undone||(!measure&&(!entry||!entry.notes.some(n=>n.id===(receipt.note||receipt.annotationNote)&&n.by===ctx.by&&n.text===change.text)))||
                   (measure&&(receipt.measurementDay!==day||!book.rules.some(r=>r.day===day&&Object.entries(change.patch).every(([k,v])=>r.patch[k]===v)))))
                    throw Error('保存结果与所选内容不一致，请先打开手札核对，不要重复提交。');
                p.revision=book.revision;p.anchored=true;
                if(measure)p.measured=true;
                else{
                    p.noted=true;p.target=entry.id;p.action='append';
                    p.entries=[{id:entry.id,rev:entry.rev,day,label:day+' · '+entry.notes[0].text.slice(0,22)}];
                }
                p.feedback=result.repeated?'已经保存过了，没有重复添加。':p.mom?'妈咪的留言已保存。':
                    p.noted&&p.measured?'正文和测量都已保存。':measure?'测量已保存，正文还没有补存。':'爹地的留言已保存。';
            }catch(e){p.feedback=manualFeedback(e)}finally{p.busy=false}
        }


        async function runJournalTool(ctx, name, args, signal, turn) {
            if(name==='fry_journal_find'){
                const result=await FryChat.execute(getMainDb(),ctx,name,args,signal);
                if(args.entry&&result.entry===args.entry)turn.journalOpened={id:result.entry,rev:result.rev};
                return result;
            }
            if(name==='fry_journal_annotate'){
                if(turn.journalWriteFinished||!ctx?.annotation||Object.keys(args).some(k=>k!=='quote'))
                    throw Error('请核对批注对应的手札');
                turn.journalWriteFinished=true;
                if(chatHistory.value.filter(m=>m.role==='user'&&String(m.id)===ctx.source).length!==1)
                    throw Error('批注来源不唯一');
                return FryChat.annotate(getMainDb(),ctx,args.quote,ctx.annotation,signal);
            }
            if (name !== 'fry_journal_write' || !['create','append'].includes(args.action))
                return FryChat.execute(getMainDb(),ctx,name,args,signal);
            if (signal.aborted || !ctx?.current()) throw Error('主线会话已变化');
            let selectable = args.action === 'append' && args.entry === undefined && args.rev === undefined;
            try {
                args = await FryChat.pinTarget(getMainDb(),ctx,args);
                selectable = false;
                const result=await FryChat.execute(getMainDb(),ctx,name,args,signal);
                turn.journalWriteFinished=true;
                return result;
            } catch (error) {
                if (!signal.aborted && ctx.current()) {
                    turn.journalWriteFinished = true;
                    await keepJournalDraft(ctx,args,error.message || '写入失败',selectable,error.code === 'JOURNAL_CLOSED');
                }
                throw error;
            }
        }

        async function copyJournalDraft(draft) {
            try {
                await navigator.clipboard.writeText(draft.args.text);
                showToast('已复制留言原稿','success');
            } catch { showToast('请长按原稿文字复制','info'); }
        }

        async function retryJournalDraft(msg, draft) {
            if (!msg || journalRecoveryBusy.value || isConversationBusy.value || draft.status || draft.readOnly) return;
            journalRecoveryBusy.value = draft.id;
            const text = msg.content;
            const cardSource = draft.cardSource;
            const index = cardSource ? chatHistory.value.findIndex(row=>row.role==='assistant'&&row.id===cardSource.id) : -1;
            const assistant = cardSource ? chatHistory.value[index] : null;
            const original = assistant?.content;
            const current = () => (!cardSource || (assistant?.id===cardSource.id && assistant.content===original &&
                cardPair(assistant,index)===msg)) && startupChatReady.value && !isConversationBusy.value && !storyBranchSwitching.value &&
                activeStoryBranchId.value === STORY_BRANCH_MAIN_ID && currentCharacter.value?.uuid === draft.owner &&
                chatHistory.value.includes(msg) && msg.role === 'user' && String(msg.id) === draft.source &&
                msg.content === text && msg.journalDrafts?.includes(draft) && !msg.worldDiscussion &&
                (cardSource || !CoupleCalendarChat.offWorld(parseCot(String(text)).main,storyBranches.value)) &&
                !localStorage.getItem('rp_hub_full_backup_pending_v1');
            try {
                if (!current() || await sourceFingerprint(text) !== draft.fingerprint || !current())
                    throw Error('原消息或主线已变化。可展开并复制留言原稿。');
                if (cardSource) {
                    const legacy=![2,3].includes(cardSource.layout);
                    const selected=cardPlainText(original,legacy,cardSource.layout===3).slice(cardSource.start,cardSource.end);
                    const matches=legacy ? selected===draft.args.text : compactLines(selected)===compactLines(draft.args.text);
                    if(!matches || await sourceFingerprint(original)!==cardSource.fingerprint || !current())
                        throw Error('原卡片已变化。已选原稿仍可复制。');
                }
                const ctx = {world:STORY_BRANCH_MAIN_ID, owner:draft.owner, source:draft.source, text,
                    today:draft.today, journalDates:draft.journalDates, current};
                let args = {...draft.args,...draft.choice};
                if (!['create','append'].includes(args.action)) throw Error('只能补存爹地的新留言');
                function choose(kind,label,options) {
                    const picker = journalRecoveryTarget.value;
                    // A changed revision or a new option requires a fresh confirmation.
                    if (picker?.draft !== draft.id || picker.kind !== kind ||
                        JSON.stringify(options) !== JSON.stringify(picker.options)) {
                        journalRecoveryTarget.value = {draft:draft.id,kind,label,options,selected:''};
                        return null;
                    }
                    const selected = options.find(o => o.value === picker.selected);
                    if (!selected) throw Error(label);
                    journalRecoveryTarget.value = null;
                    return selected;
                }
                if (args.action === 'create' || !args.entry) {
                    try { FryChat.groundedDay(ctx,args); }
                    catch (error) {
                        const dates = draft.journalDates;
                        const days = [...new Set(dates ? [...dates.days,dates.turnDay] : [draft.today])]
                            .filter(day => FryJournal.date(day) && (!dates?.turnDay || day<=dates.turnDay)).sort();
                        if (!days.length) throw error;
                        const picked = choose('day','请核对这篇留言所属的剧情日期',days.map(day=>({value:day,label:day})));
                        if (!picked) return;
                        args = {...args,day:picked.value};
                        FryChat.groundedDay(ctx,args);
                        draft.choice = {...draft.choice,day:picked.value};
                    }
                }
                if (args.action === 'append') {
                    const book = FryJournal.bookFor(await FryJournal.read(getMainDb()),draft.owner);
                    if (!current()) throw Error('主线会话已变化');
                    const entries = book?.entries || [];
                    const explicit = args.entry !== undefined;
                    const target = explicit ? entries.find(e => e.id === args.entry) : null;
                    if (explicit && !target) throw Error('原篇已移除，请保留留言原稿');
                    if (!explicit || target.rev !== args.rev) {
                        if (!explicit && !draft.selectable) throw Error('补写目标不完整，请保留留言原稿');
                        const candidates = explicit ? [target] : entries.filter(e=>e.day === FryChat.groundedDay(ctx,args));
                        if (!candidates.length) throw Error('该日没有可补写的篇目，请保留原稿');
                        const options = candidates.map(e => ({value:e.id,rev:e.rev,
                            label:e.day+' · '+(e.notes.at(-1)?.text || '').slice(0,60)}));
                        const label = explicit ? '原篇已有后续修改，请核对最新留言后确认补写' : '请选择要补写的篇目';
                        const picked = choose('entry',label,options);
                        if (!picked) return;
                        args = {...args,entry:picked.value,rev:picked.rev};
                        draft.choice = {...draft.choice,entry:picked.value,rev:picked.rev};
                    }
                }
                const result = await FryChat.execute(getMainDb(),ctx,'fry_journal_write',args,new AbortController().signal);
                if (current()) {
                    draft.status = result.repeated ? '本轮已有记录，未重复写入' : '已补存到成长手札';
                    journalRecoveryTarget.value = null;
                    await saveChatHistoryNow();
                }
            } catch (error) {
                if (current()) { draft.error = error.message; await saveChatHistoryNow(); }
                showToast(error.message || '补存失败，原稿仍在','warning');
            } finally { journalRecoveryBusy.value = ''; }
        }

        // The decision belongs to the mainline user turn and survives replacing its reply.
        const calendarDecisionCards=Vue.shallowRef(new Map());
        const calendarDecisionLabels={pending:'等你确认',written:'已新增',skipped:'已略过',undone:'已撤销'};
        let calendarRefresh=0;
        function calendarCardsFor(msg) {
            if(msg.role==='user')return calendarDecisionCards.value.get(String(msg.id));
            if(msg.role==='assistant')return msg.calendarActions;
        }
        function decisionCard(result) {
            const d=result.decision, value=d.cmd.value;
            return {owner:d.owner,source:d.source,request:d.id,decisionId:d.id,rev:d.rev,evidence:d.evidence,
                label:'夫妻日历 · '+calendarDecisionLabels[result.state],title:value.title,pending:result.state==='pending',
                detail:[value.date,CoupleCalendar.repeatLabel(d.cmd.repeat),value.time,value.zone,value.timing,value.note].filter(Boolean).join(' · '),
                change:result.state==='written'?{id:result.change.id,event:result.change.event}:null,
                confirmedBy:result.change?.confirmedBy};
        }
        async function refreshCalendarDecisions() {
            const epoch=++calendarRefresh, owner=currentCharacter.value?.uuid;
            if(!startupChatReady.value || !owner || activeStoryBranchId.value!==STORY_BRANCH_MAIN_ID){
                calendarDecisionCards.value=new Map();
                return;
            }
            const data=await CoupleCalendar.read(getMainDb());
            if(epoch!==calendarRefresh || owner!==currentCharacter.value?.uuid || activeStoryBranchId.value!==STORY_BRANCH_MAIN_ID)return;
            const cards=new Map();
            for(const result of CoupleCalendar.decisionStates(data,owner)){
                const card=decisionCard(result);
                if(!cards.has(card.source))cards.set(card.source,[]);
                cards.get(card.source).push(card);
            }
            calendarDecisionCards.value=cards;
        }
        const refreshVisibleCalendar=()=>{
            if(!document.hidden && currentView.value==='chat')refreshCalendarDecisions().catch(()=>{});
        };
        function calendarRows(ids,ordered=true) {
            const wanted=new Set(ids);
            const history=chatHistory.value, rows=history.filter(row=>wanted.has(String(row.id)));
            if(!rows.length || rows.length!==ids.length || new Set(rows.map(row=>String(row.id))).size!==ids.length ||
                rows.some((row,i)=>(ordered && String(row.id)!==ids[i]) || row.proactive || row.responseError))
                throw Error('原约定的主线消息已变化，请重新核对');
            for(let i=history.indexOf(rows[0]),last=history.indexOf(rows.at(-1));i<=last;i++){
                if(journalForeign(history[i]))throw Error('原约定的来源跨越了番外或梦境，请重新核对');
            }
            return rows;
        }
        async function prepareCalendarDecision(ctx,args,current) {
            const pending=ctx.data.decisions?.find(d=>d.owner===ctx.owner && d.state==='pending' &&
                d.proposal===args.proposal && !d.keys.includes(ctx.source));
            let previousValue=pending && {...pending.cmd.value,repeat:pending.cmd.repeat};
            if(pending?.dateSource){
                const [dateRow]=calendarRows([pending.dateSource]);
                previousValue={...previousValue,dateZone:CoupleCalendarChat.sourceEvidence(dateRow)?.zone || ''};
            }
            const plan=CoupleCalendarChat.semanticProposal(ctx.sources,args,previousValue);
            const ids=new Set(plan.sourceIds);
            if(chatHistory.value.some(row=>row.calendarActions?.some(card=>card.owner===ctx.owner &&
                ids.has(card.source) && skippedLegacyCreate(card))))throw Error('这段约定已略过，不能重复新增');
            const previousEvidence=new Map(pending?.evidence.map(item=>[item.id,item]));
            for(const id of previousEvidence.keys())ids.add(id);
            const rows=calendarRows([...ids],false);
            const snapshots=rows.map(row=>{
                const id=String(row.id), stamp=CoupleCalendarChat.sourceStamp(row);
                const sent=ctx.sources.find(s=>s.id===id);
                if(sent && (row.content!==sent.rawText || stamp!==sent.sourceStamp))throw Error('原约定已变化，请重新核对');
                return {id,role:row.role,content:row.content,stamp};
            });
            const evidence=await Promise.all(rows.map(async (row,i)=>{
                const {id,role}=snapshots[i], prior=previousEvidence.get(id);
                const fingerprint=await sourceFingerprint(CoupleCalendarChat.sourceSignature(row));
                if(prior && (prior.role!==role || prior.fingerprint!==fingerprint))throw Error('先前确认卡的原文已变化，请重新核对');
                return {id,role,fingerprint};
            }));
            const orderedIds=snapshots.map(row=>row.id);
            const guard=()=>current() && calendarRows(orderedIds).every((row,i)=>
                row.content===snapshots[i].content && CoupleCalendarChat.sourceStamp(row)===snapshots[i].stamp);
            const result=await CoupleCalendar.offer(getMainDb(),ctx.owner,{
                source:ctx.source,proposal:plan.proposal,agreement:plan.agreement,
                dateSource:plan.dateSource || pending?.dateSource || '',cmd:plan.cmd,evidence,expectedRev:pending?.rev || 0
            },guard);
            await refreshCalendarDecisions();
            const card=decisionCard(result);
            return {state:card.label,title:card.title,details:card.detail,saved:result.state==='written',
                instruction:card.pending?'请用户核对并点击确认，当前尚未写入日历。':'只说明此项实际回执。'};
        }
        async function reviewCalendarDecision(msg,card,action) {
            const valid=()=>currentCharacter.value?.uuid===card.owner && activeStoryBranchId.value===STORY_BRANCH_MAIN_ID &&
                !storyBranchSwitching.value && !localStorage.getItem('rp_hub_full_backup_pending_v1') &&
                msg.role==='user' && String(msg.id)===card.source && chatHistory.value.includes(msg);
            try {
                if(!valid())throw Error('主线或角色已变化');
                let proof=()=>true;
                if(action==='confirm'){
                    const ids=card.evidence.map(item=>item.id);
                    const signatures=calendarRows(ids).map(CoupleCalendarChat.sourceSignature);
                    const hashes=await Promise.all(signatures.map(sourceFingerprint));
                    if(hashes.some((hash,i)=>hash!==card.evidence[i].fingerprint))throw Error('原约定已变化，请重新核对');
                    proof=d=>d.evidence.length===ids.length && calendarRows(ids).every((row,i)=>
                        CoupleCalendarChat.sourceSignature(row)===signatures[i] && row.role===d.evidence[i].role &&
                        d.evidence[i].id===ids[i] && d.evidence[i].fingerprint===hashes[i]);
                }
                if(action==='undo'){
                    const target=card.change;
                    await CoupleCalendar.write(getMainDb(),card.owner,{scope:'undo',id:target.event,rev:target.id,target:target.id},
                        {by:'user',source:card.source},valid);
                }else{
                    await CoupleCalendar.decide(getMainDb(),card.owner,card.decisionId,card.rev,action,d=>valid() && proof(d));
                }
            } catch(err){showToast(err.message,'warning');}
            finally {await refreshCalendarDecisions().catch(()=>{});}
        }

        const receiptLabel = c => c.scope==='create'?'夫妻日历 · 已新增':'夫妻日历 · 已修改';
        function calendarWritten(card,result) {
            card.pending=false;
            card.confirmedBy=result.change.confirmedBy;
            card.label=result.undone?'夫妻日历 · 已撤销':receiptLabel(result.change);
            card.change=result.undone?null:{id:result.change.id,event:result.change.event};
            delete card.cmd;
        }
        async function runCalendarTool(toolCall,ctx,message,signal) {
            const current=()=>!!ctx && ctx.current() && !signal.aborted && !localStorage.getItem('rp_hub_full_backup_pending_v1');
            if(!current()) throw new Error('主线会话已变化');
            const a=toolCall.calendar;
            if(toolCall.tool.callName==='family_calendar_find') {
                const data=await CoupleCalendar.read(getMainDb());
                if(!current())throw new Error('主线会话已变化');
                return CoupleCalendarChat.search(data,ctx.owner,a,ctx.today);
            }
            if(toolCall.tool.callName==='family_calendar_propose')
                return prepareCalendarDecision(ctx,a,current);
            if(toolCall.tool.callName!=='family_calendar_record')throw Error('日历工具未开放');
            const plan=CoupleCalendarChat.maintenanceProposal(ctx.data,ctx,a);
            const {cmd,prior}=plan;
            const value=cmd?.value || prior.value;
            const request=plan.request || prior.request;
            const card={owner:ctx.owner,source:ctx.source,fingerprint:await sourceFingerprint(ctx.text),request,
                title:value.title || a.target || a.title || '原约定',pending:false,
                detail:[cmd?.annual?'每年重复':'',cmd?.scope==='future'?'本次及以后':cmd?.scope==='year'?'仅本次':'',value.date,value.time,value.timing,value.category,
                    CoupleCalendar.statusLabel(value.status),value.note].filter(Boolean).join(' · ')};
            if(!current())throw new Error('主线会话已变化');
            const actions=message.calendarActions ||= [];
            let result;
            if(prior) {
                const latest=await CoupleCalendar.read(getMainDb());
                const saved=latest.changes.find(c=>c.id===prior.id && c.owner===ctx.owner && c.request===request);
                if(!saved || !current())throw new Error('原日历记录已变化，请重新查看');
                result={change:saved,undone:latest.changes.some(c=>c.target===saved.id),duplicate:true};
            }
            else if(plan.direct && cmd.scope!=='create') result=await CoupleCalendar.write(getMainDb(),ctx.owner,cmd,{by:'character',source:ctx.source,request},current);
            if(result)calendarWritten(card,result);
            else Object.assign(card,{label:'夫妻日历 · 等你确认',pending:true,cmd});
            const existing=actions.find(x=>x.request===request);
            if(existing)Object.assign(existing,card); else actions.push(card);
            return {state:card.label,title:card.title,details:card.detail,duplicate:!!result?.duplicate};
        }
        function validCalendarCard(msg,card) {
            return currentCharacter.value?.uuid===card.owner && activeStoryBranchId.value===STORY_BRANCH_MAIN_ID &&
                !storyBranchSwitching.value && chatHistory.value.includes(msg) && msg.calendarActions?.includes(card) &&
                !localStorage.getItem('rp_hub_full_backup_pending_v1');
        }
        async function confirmCalendarCard(msg,card) {
            if(card.decisionId)return reviewCalendarDecision(msg,card,'confirm');
            if(!card.pending || !validCalendarCard(msg,card))return;
            const userMsg=chatHistory.value.find(m=>m.role==='user' && String(m.id)===card.source);
            try {
                const text=String(userMsg?.content || '');
                if(!userMsg || userMsg.worldDiscussion || CoupleCalendarChat.offWorld(text,storyBranches.value) ||
                    await sourceFingerprint(text)!==card.fingerprint)throw new Error('原约定已变化，请重新确认');
                const result=await CoupleCalendar.write(getMainDb(),card.owner,card.cmd,{by:'character',source:card.source,request:card.request,confirmedBy:'user'},
                    ()=>validCalendarCard(msg,card) && card.pending && userMsg.content===text && chatHistory.value.includes(userMsg));
                calendarWritten(card,result);
                await saveChatHistoryNow();
            } catch(err){showToast(err.message,'warning');}
        }
        function skippedLegacyCreate(card) {
            if(card.pending || card.label!=='夫妻日历 · 已略过')return false;
            try {
                const [source,action]=JSON.parse(card.request);
                return source===card.source && action==='create';
            } catch {return false;}
        }
        async function preserveSkippedCalendarSources(index) {
            if(activeStoryBranchId.value!==STORY_BRANCH_MAIN_ID)return;
            const owner=currentCharacter.value?.uuid;
            for(const row of chatHistory.value.slice(index)){
                for(const card of row.calendarActions || []){
                    if(card.owner===owner && skippedLegacyCreate(card))
                        await CoupleCalendar.skipLegacy(getMainDb(),owner,card.source,()=>validCalendarCard(row,card));
                }
            }
        }
        async function dismissCalendarCard(msg,card) {
            if(card.decisionId)return reviewCalendarDecision(msg,card,'skip');
            if(!validCalendarCard(msg,card) || !card.pending)return;
            try {
                if(card.cmd?.scope==='create')await CoupleCalendar.skipLegacy(getMainDb(),card.owner,card.source,()=>validCalendarCard(msg,card));
                card.pending=false;card.label='夫妻日历 · 已略过';delete card.cmd;
                await saveChatHistoryNow();
            } catch(err){showToast(err.message,'warning');}
        }
        async function undoCalendarCard(msg,card) {
            if(card.decisionId)return reviewCalendarDecision(msg,card,'undo');
            if(!card.change || !validCalendarCard(msg,card))return;
            try {
                const target=card.change;
                await CoupleCalendar.write(getMainDb(),card.owner,{scope:'undo',id:target.event,rev:target.id,target:target.id},
                    {by:'user',source:card.source},()=>validCalendarCard(msg,card));
                card.label='夫妻日历 · 已撤销';card.change=null;await saveChatHistoryNow();
            } catch(err){showToast(err.message,'warning');}
        }

        const handleActiveToolCallFromAssistant = async (assistantMessage, response, requestUis, requestTools, activeToolDepth, recallTurn, calendarTurn) => {
            const toolAbort = new AbortController();
            activeToolQueueAbortController = toolAbort;
            activeToolQueueRunning.value = true;
            activeToolHandoffPending.value = false;
            const toolUis = [...requestUis.values()];
            try {
                if (recallTurn.finishAfterGrep || activeToolDepth >= ACTIVE_TOOL_MAX_AUTO_CONTINUE) {
                    throw new Error('本轮已进入正文收尾，接口仍返回了工具调用。');
                }
                activeToolMessages.push(response.assistantMessage);
                // 即使接口一次返回多个调用，也逐一配对结果；并发执行，按原始调用顺序追加。
                const records = await Promise.all(response.toolCalls.map(async (call, position) => {
                    const toolUi = requestUis.get(call.index ?? position);
                    const toolCall = parseNativeActiveToolCall(call, requestTools);
                    if (toolCall.tool?.type===ACTIVE_TOOL_KEYWORD_TYPE && recallTurn) recallTurn.grepIds.add(call.id);
                    let payload, lightPage, lightCut;
                    try {
                        if (toolAbort.signal.aborted) throw createAbortReason();
                        if (position >= 5) throw new Error('单次最多执行 5 项工具调用');
                        if (['fry_journal_write','fry_journal_annotate'].includes(call.function.name) &&
                            response.toolCalls.some(c=>c.function.name==='fry_journal_annotate') &&
                            (response.toolCalls.filter(c=>['fry_journal_write','fry_journal_annotate'].includes(c.function.name)).length!==1 ||
                             ['length','content_filter'].includes(response.finishReason)))
                            throw Error('请只核对本轮一条完整的妈咪批注');
                        if (toolCall.tool?.callName === 'fry_journal_write' &&
                            (toolCall.error || ['length','content_filter'].includes(response.finishReason))) {
                            const reason = toolCall.error || '书写请求不完整，本轮未写入';
                            let args;
                            try { args = JSON.parse(call.function.arguments); } catch { /* No complete structured draft. */ }
                            if (args && ['create','append'].includes(args.action) && typeof args.text === 'string') {
                                recallTurn.journalWriteFinished = true;
                                await keepJournalDraft(calendarTurn?.journal,{action:args.action,text:args.text},reason,false,true);
                            }
                            throw Error(reason);
                        }
                        if (['family_calendar_propose','family_calendar_record'].includes(call.function.name)) {
                            const writes=response.toolCalls.filter(x=>['family_calendar_propose','family_calendar_record'].includes(x.function.name));
                            if(writes.length!==1 || recallTurn.calendarWriteHandled || ['length','content_filter'].includes(response.finishReason))
                                throw Error('日历候选不完整或包含多个写入请求，请先核对一个约定。');
                            recallTurn.calendarWriteHandled=true;
                        }
                        if (toolCall.error) throw new Error(toolCall.error);
                        if (!['family-calendar','family-journal'].includes(toolCall.tool.type) && !getEnabledActiveTools().some(tool => tool.callName === call.function.name)) throw new Error('该工具已关闭');
                        toolUi.status = 'running';
                        const isRandom = toolCall.tool.type === ACTIVE_TOOL_RANDOM_TYPE;
                        const results = toolCall.tool.type === 'family-journal'
                            ? [await runJournalTool(calendarTurn?.journal,call.function.name,toolCall.calendar,toolAbort.signal,recallTurn)]
                            : toolCall.tool.type === 'family-calendar'
                            ? [await runCalendarTool(toolCall,calendarTurn,assistantMessage,toolAbort.signal)]
                            : isRandom
                            ? [generateRandomResultForTool(toolCall)]
                            : isWebActiveTool(toolCall.tool)
                                ? await searchWebByTavilyForTool(toolCall.query, toolCall.tool, toolAbort.signal)
                                : searchDialogueByKeywordForTool(toolCall.query, toolCall.tool.resultCount, { excludeMessageId: assistantMessage.id, onCut:light?.state()==='on'?value=>{lightCut=value}:undefined });
                        if (toolAbort.signal.aborted) throw createAbortReason();
                        payload = {
                            status: results.length ? 'ok' : 'empty',
                            query: toolCall.query,
                            results,
                            ...(isRandom ? { operation: 'random' } : {}),
                            ...(results.tavilyMode ? { operation: results.tavilyMode } : {}),
                            ...(results.tavilyFailedResults?.length ? { failed_sources: results.tavilyFailedResults } : {})
                        };
                        toolUi.status = 'done';
                        toolUi.resultCount = results.length;
                    } catch (error) {
                        if (error.name === 'AbortError') throw error;
                        payload = { status: 'error', query: toolCall.query, error: error.message || '工具执行失败' };
                        toolUi.status = 'error';
                        toolUi.error = payload.error;
                    }
                    if (light?.state()==='on' && payload.status==='ok' && call.function.name==='fry_journal_find') {
                        const item=payload.results?.[0];
                        lightPage=item?.entry ? (toolCall?.calendar?.offset?'page':'detail') : 'list';
                        lightCut=item?.next!=null ? true : lightPage==='list'?undefined:false;
                    }
                    light?.tool(recallTurn,call.id,call.function.name,payload.status,lightPage,lightCut);
                    toolUi.resultText = JSON.stringify(payload, null, 2);
                    console.info('[工具调用]', { 工具: call.function.name, 状态: payload.status, 条数: toolUi.resultCount, ...(payload.error ? { 错误: payload.error } : {}) });
                    let repeatedGrep = false;
                    if (toolCall.tool?.type === ACTIVE_TOOL_KEYWORD_TYPE && payload.status !== 'error') {
                        const history = recallTurn.grepHistory ||= new Map();
                        const key = JSON.stringify([toolCall.query.toLowerCase().trim(), toolCall.tool.resultCount]);
                        const previous = history.get(key);
                        // Include the snippet: an edited hit in the same message can add genuine evidence.
                        const hits = payload.results.map(hit => JSON.stringify([hit.messageIndex, hit.dialogueText]));
                        repeatedGrep = !!previous && hits.every(hit => previous.has(hit));
                        history.set(key, new Set([...(previous || []), ...hits]));
                    }
                    return { callId: call.id, payload, repeatedGrep };
                }));
                if (toolAbort.signal.aborted) throw createAbortReason();
                records.forEach(record => appendActiveToolResult(record.callId, record.payload));
                recallTurn.finishAfterGrep = records.every(record => record.repeatedGrep);
                const continuationToolUi = toolUis[toolUis.length - 1];
                if (continuationToolUi.status !== 'error') continuationToolUi.status = 'continuing';
                activeToolQueueRunning.value = false;
                activeToolContinuationPending.value = true;
                await saveChatHistoryNow();
                if (toolAbort.signal.aborted) throw createAbortReason();
                await generateResponse(Date.now(), {
                    activeToolDepth: activeToolDepth + 1, recallTurn,
                    continueAssistantMessageId: assistantMessage.id,
                    continuationToolCallId: continuationToolUi.id
                });
                if (continuationToolUi.status === 'continuing') continuationToolUi.status = 'done';
                return true;
            } catch (error) {
                if (error.name === 'AbortError') {
                    markActiveToolInlineWorkCancelled();
                } else {
                    toolUis.filter(ui => TOOL_CALL_RUNNING_STATUSES.includes(ui.status)).forEach(ui => {
                        ui.status = 'error';
                        ui.error = error.message || '工具处理失败';
                    });
                    appendAssistantResponseError(assistantMessage, error.message || '工具处理失败');
                }
                return false;
            } finally {
                if (activeToolQueueAbortController === toolAbort) activeToolQueueAbortController = null;
                activeToolHandoffPending.value = false;
                activeToolQueueRunning.value = false;
                activeToolContinuationPending.value = false;
                await saveChatHistoryNow();
            }
        };

        const waitForMemoryConversationIdle = (signal) => new Promise(resolve => {
            if (!isConversationBusy.value || signal?.aborted) {
                resolve();
                return;
            }
            let stopWatching = () => { };
            const finish = () => {
                stopWatching();
                signal?.removeEventListener('abort', finish);
                resolve();
            };
            stopWatching = watch(isConversationBusy, busy => {
                if (!busy) finish();
            });
            signal?.addEventListener('abort', finish, { once: true });
        });

        const abortClassicBatchExtraction = () => {
            _classicExtractionEpoch++;
            if (_classicBatchExtractAbort) _classicBatchExtractAbort.abort();
            _classicBatchExtractAbort = null;
            _classicBatchRescanRequested = false;
            isClassicBatchExtracting.value = false;
            if (memoryBackfillProgress.value.status === 'running') {
                memoryBackfillProgress.value.status = 'stopped';
                memoryBackfillProgress.value.message = '已停止补录，已完成的记忆已保留。';
            }
        };

        const abortConversationBackgroundWork = () => {
            abortUiTemplateUpdate();
            abortClassicBatchExtraction();
        };

        const startClassicBatchMemoryExtraction = async (options = {}) => {
            if (boundChat?.editCommit) return;
            const { manual = true } = options;
            if (isClassicBatchExtracting.value) return;
            memoryBackfillProgress.value = { status: 'running', message: '正在检查待补录记忆…', phase: '', stages: [] };
            const progress = memoryBackfillProgress.value;
            if (!currentCharacter.value || chatHistory.value.length === 0) {
                progress.status = 'done';
                progress.message = '当前没有可补录的对话。';
                return;
            }
            if (memorySettings.mode === MEMORY_MODE_ENHANCED && !getMemoryEmbeddingModel()) {
                progress.status = 'error';
                progress.message = '请先在记忆系统设置中选择向量模型。';
                return;
            }
            if (!String(memorySettings.classicModel || '').trim()) {
                progress.status = 'error';
                progress.message = '请先在记忆系统设置中选择总结模型。';
                return;
            }

            const batchController = new AbortController();
            _classicBatchExtractAbort = batchController;
            _classicBatchRescanRequested = false;
            isClassicBatchExtracting.value = true;
            progress.stages = [
                { key: 'summary', title: '逐轮总结', unit: '轮' },
                { key: 'vector', title: '向量记忆', unit: '条' },
                { key: 'secondary', title: '二次压缩', unit: '组' }
            ].map(stage => ({ ...stage, current: 0, total: 0, elapsedMs: 0 }));
            const stageProgress = key => {
                const stage = progress.stages.find(item => item.key === key);
                const previous = stage.current;
                const previousElapsed = stage.elapsedMs;
                const startedAt = Date.now();
                return (current, total) => {
                    if (!total || _classicBatchExtractAbort !== batchController || batchController.signal.aborted) return;
                    progress.phase = key;
                    progress.message = '';
                    stage.current = previous + current;
                    stage.total = previous + total;
                    stage.elapsedMs = previousElapsed + Date.now() - startedAt;
                };
            };

            try {
                while (_classicBatchExtractAbort === batchController && !batchController.signal.aborted) {
                    _classicBatchRescanRequested = false;
                    const snapshot = await ensureConversationMessageIds();
                    if (_classicBatchExtractAbort !== batchController || batchController.signal.aborted) return;
                    const safeTurnCount = isConversationBusy.value
                        ? Math.max(0, snapshot.turns.length - 1)
                        : snapshot.turns.length;
                    const jobs = snapshot.turns
                        .slice(0, safeTurnCount)
                        .map((_, index) => buildClassicSummaryJob(snapshot, index))
                        .filter(job => job && !hasClassicMemoryForJob(job));
                    const remaining = {
                        summary: jobs.length,
                        vector: memorySettings.mode === MEMORY_MODE_ENHANCED
                            ? getSummaryEmbeddingJobs(snapshot).length + jobs.length : 0,
                        secondary: getEligibleClassicSecondaryGroups(safeTurnCount, [...classicMemories.value, ...jobs]).length
                    };
                    progress.stages.forEach(stage => { stage.total = stage.current + remaining[stage.key]; });
                    const reportSummary = stageProgress('summary');
                    let summarized = 0;
                    reportSummary(0, jobs.length);

                    const receipt=light?.ticket();
                    const runClassicJob = async job => {
                        try {
                            const added = await generateAndStoreClassicMemory(job, batchController.signal, receipt);
                            if (added || hasClassicMemoryForJob(job)) reportSummary(++summarized, jobs.length);
                            return { job, added };
                        } catch (error) {
                            return { job, error };
                        }
                    };
                    const concurrency = normalizeClassicMemoryConcurrency(memorySettings.classicConcurrency);
                    for (let offset = 0; offset < jobs.length; offset += concurrency) {
                        if (_classicBatchExtractAbort !== batchController || batchController.signal.aborted) break;
                        const group = jobs.slice(offset, offset + concurrency);
                        const results = await Promise.all(group.map(runClassicJob));
                        if (_classicBatchExtractAbort !== batchController || batchController.signal.aborted) break;

                        if (results.some(result => result.added)) await observedMemorySave(receipt);
                        for (const failed of results.filter(result => result.error)) {
                            if (!manual) throw failed.error;
                            let retryError = failed.error;
                            while (true) {
                                if (retryError.name === 'AbortError') throw retryError;
                                const retry = await showVueConfirmModal(
                                    '基础模式补录遇到错误',
                                    `第 ${failed.job.turn} 轮生成失败：\n${retryError.message}\n\n是否立即重试？`
                                );
                                if (_classicBatchExtractAbort !== batchController || batchController.signal.aborted) return;
                                if (!retry) throw retryError;
                                const retryResult = await runClassicJob(failed.job);
                                if (!retryResult.error) {
                                    if (retryResult.added) {
                                        await observedMemorySave(receipt);
                                    }
                                    break;
                                }
                                retryError = retryResult.error;
                            }
                        }
                    }

                    if (isConversationBusy.value) {
                        progress.message = '等待当前回复结束后继续补录。';
                        await waitForMemoryConversationIdle(batchController.signal);
                        continue;
                    }
                    const currentTurnCount = buildConversationTurnSnapshot(chatHistory.value, { includeSystem: false }).turns.length;
                    if (jobs.length > 0 || _classicBatchRescanRequested || currentTurnCount !== safeTurnCount) continue;
                    if (memorySettings.mode === MEMORY_MODE_ENHANCED) {
                        await indexSummaryMemories(snapshot, batchController.signal, undefined,
                            stageProgress('vector'));
                    }
                    if (_classicBatchExtractAbort !== batchController || batchController.signal.aborted) break;
                    await compressEligibleClassicMemories(
                        currentTurnCount,
                        batchController.signal,
                        manual,
                        stageProgress('secondary')
                    );
                    if (_classicBatchExtractAbort !== batchController || batchController.signal.aborted) break;
                    if (isConversationBusy.value) {
                        progress.message = '等待当前回复结束后继续补录。';
                        await waitForMemoryConversationIdle(batchController.signal);
                        continue;
                    }
                    const finalTurnCount = buildConversationTurnSnapshot(
                        chatHistory.value,
                        { includeSystem: false }
                    ).turns.length;
                    if (_classicBatchRescanRequested || finalTurnCount !== currentTurnCount) continue;
                    break;
                }

                if (_classicBatchExtractAbort === batchController) {
                    const incomplete = progress.stages.some(stage => stage.current < stage.total);
                    progress.status = incomplete ? 'error' : 'done';
                    progress.message = incomplete ? '部分任务未完成，已完成的记忆已保留，可再次补录。'
                        : progress.stages.some(stage => stage.total > 0) ? '' : '当前没有需要补录的记忆。';
                }
            } catch (error) {
                if (_classicBatchExtractAbort !== batchController) return;
                progress.status = error.name === 'AbortError' ? 'stopped' : 'error';
                progress.message = error.name === 'AbortError' ? '已停止补录，已完成的记忆已保留。'
                    : `补录未完成：${error.message}。已完成的记忆已保留。`;
                if (error.name !== 'AbortError') console.error('[记忆补录] 失败：', error.message);
            } finally {
                if (_classicBatchExtractAbort === batchController) {
                    _classicBatchExtractAbort = null;
                    isClassicBatchExtracting.value = false;
                }
            }
        };

        const startAutomaticMemoryPatrol = () => {
            if (!memorySettings.enabled || !currentCharacter.value || !_classicMemoriesLoaded) return Promise.resolve(false);
            if (isClassicBatchExtracting.value) {
                _classicBatchRescanRequested = true;
                return Promise.resolve(false);
            }
            return startClassicBatchMemoryExtraction({ manual: false });
        };

        const startBatchMemoryExtraction = () => {
            showMemoryBackfillModal.value = true;
            return startClassicBatchMemoryExtraction({ manual: true });
        };

        watch(() => [memorySettings.enabled, memorySettings.mode, memorySettings.classicModel, memorySettings.embeddingModel, settings.apiUrl], () => {
            abortClassicBatchExtraction();
        });

        // Character Management
        const createNewCharacter = () => {
            editingCharacter.id = undefined;
            editingCharacter.data = {
                name: 'New Character',
                description: '',
                first_mes: 'Hello!',
                avatar: defaultAvatar,
                personality: '',
                mes_example: '',
                uuid: generateUUID(),
                createdAt: Date.now(),
                uiTemplates: []
            };
            editorTab.value = 'basic';
            showCharacterEditor.value = true;
        };

        const editCharacter = (index) => {
            const char = characters.value[index];
            if (!char) {
                console.error('Invalid character index:', index);
                return;
            }
            editingCharacter.id = index;
            editingCharacter.data = JSON.parse(JSON.stringify(char));
            editorTab.value = 'basic';
            showCharacterEditor.value = true;
        };

        const saveCharacter = () => {
            const characterRegexScripts = (editingCharacter.data.regexScripts || [])
                .map(script => normalizeRegexScript({ ...script, scope: 'character' }, 'character'))
                .filter(script => script.scope !== 'global');
            const normalizedCharacterData = {
                ...editingCharacter.data,
                regexScripts: characterRegexScripts,
                uiTemplates: (editingCharacter.data.uiTemplates || []).map(template => normalizeUiTemplate({ ...template, scope: 'character' }))
            };
            delete normalizedCharacterData.scenario;
            if (editingCharacter.id !== undefined) {
                characters.value[editingCharacter.id] = normalizedCharacterData;
            } else {
                characters.value.push(normalizedCharacterData);
            }
            showCharacterEditor.value = false;
            showToast('角色已保存', 'success');
        };

        const createUiTemplate = () => {
            editingUiTemplate.id = undefined;
            editingUiTemplate.tab = 'edit';
            const data = normalizeUiTemplate({ scope: currentCharacter.value ? 'character' : 'global' });
            editingUiTemplate.data = {
                ...data,
                previewVariableState: cloneUiObject(data.initialVariableState || data.variableState),
                variableStateText: JSON.stringify(data.initialVariableState || data.variableState, null, 2),
                variableSchemaText: stringifyUiSchema(data.variableSchema)
            };
            showUiTemplateEditor.value = true;
        };

        const editUiTemplate = (index) => {
            const template = currentUiTemplates.value[index];
            if (!template) return;
            editingUiTemplate.id = template.id;
            editingUiTemplate.tab = 'history';
            const data = normalizeUiTemplate(JSON.parse(JSON.stringify(template)));
            editingUiTemplate.data = {
                ...data,
                previewVariableState: cloneUiObject(data.initialVariableState || data.variableState),
                variableStateText: JSON.stringify(data.initialVariableState || data.variableState || {}, null, 2),
                variableSchemaText: stringifyUiSchema(data.variableSchema)
            };
            showUiTemplateEditor.value = true;
        };

        const saveUiTemplate = () => {
            if (!currentCharacter.value && editingUiTemplate.data.scope !== 'global') return;
            let initialVariableState = {};
            try {
                initialVariableState = JSON.parse(editingUiTemplate.data.variableStateText || '{}');
            } catch (e) {
                showToast('变量 JSON 格式不正确', 'error');
                return;
            }
            let variableSchema = '';
            const schemaText = (editingUiTemplate.data.variableSchemaText || '').trim();
            if (schemaText) {
                try {
                    variableSchema = JSON.parse(schemaText);
                } catch (e) {
                    variableSchema = schemaText;
                }
            }
            const existingTemplate = editingUiTemplate.id !== undefined ? currentUiTemplates.value.find(template => template.id === editingUiTemplate.id) : null;
            const runtimeVariableState = existingTemplate ? cloneUiObject(existingTemplate.variableState || initialVariableState) : initialVariableState;
            const template = normalizeUiTemplate({
                ...editingUiTemplate.data,
                initialVariableState,
                variableState: runtimeVariableState,
                variableSchema
            });
            delete template.variableStateText;
            delete template.variableSchemaText;
            delete template.previewVariableState;
            if (editingUiTemplate.id !== undefined) {
                const oldScope = existingTemplate?.scope || 'character';
                const oldList = getUiTemplateListByScope(oldScope);
                const oldIndex = oldList.findIndex(item => item.id === editingUiTemplate.id);
                if (oldIndex !== -1) oldList.splice(oldIndex, 1);
            }
            const list = getUiTemplateListByScope(template.scope);
            const targetIndex = list.findIndex(item => item.id === template.id);
            if (targetIndex !== -1) {
                list[targetIndex] = template;
            } else {
                list.push(template);
            }
            showUiTemplateEditor.value = false;
            saveData({ saveMemories: false });
            showToast('UI模板已保存', 'success');
        };

        const deleteUiTemplate = (index) => {
            confirmAction('确定要删除这个UI模板吗？此操作无法撤销。', () => {
                const template = currentUiTemplates.value[index];
                const list = getUiTemplateListByScope(template?.scope);
                const targetIndex = list.findIndex(item => item.id === template?.id);
                if (targetIndex !== -1) list.splice(targetIndex, 1);
                saveData();
                showToast('UI模板已删除', 'success');
            });
        };

        const downloadJsonFile = (data, fileName) => {
            const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json;charset=utf-8' });
            cardUtils.downloadBlob(blob, fileName);
        };

        const readJsonFileInput = (event, handleData, handleError) => {
            const input = event.target;
            const file = input.files?.[0];
            if (!file) return;
            const reader = new FileReader();
            reader.onload = async ({ target }) => {
                try {
                    await handleData(JSON.parse(target.result));
                } catch (error) {
                    handleError(error);
                } finally {
                    input.value = '';
                }
            };
            reader.onerror = () => {
                handleError(reader.error || new Error('读取文件失败'));
                input.value = '';
            };
            reader.readAsText(file);
        };

        const importUiTemplates = (event) => readJsonFileInput(event, data => {
            const templates = Array.isArray(data) ? data : (Array.isArray(data.templates) ? data.templates : []);
            if (!templates.length) throw new Error('未找到模板数组');
            const normalized = templates.map(t => {
                const cleanTemplate = sanitizeUiTemplateImportEntry(t);
                return normalizeUiTemplate({ ...cleanTemplate, id: generateUUID(), enabled: cleanTemplate.enabled === true });
            });
            const globalTemplates = normalized.filter(template => template.scope === 'global');
            const characterTemplates = normalized.filter(template => template.scope !== 'global');
            if (characterTemplates.length && !currentCharacter.value) {
                showToast('绑定角色卡的模板需要先选择角色卡', 'warning');
                return;
            }
            ensureGlobalUiTemplates().push(...globalTemplates);
            ensureCurrentUiTemplates().push(...characterTemplates);
            saveData();
            showToast(`成功导入 ${normalized.length} 个UI模板`, 'success');
        }, error => showToast(`UI模板导入失败: ${error.message}`, 'error'));

        const deleteCharacterData = async (char, legacyIndex, knownStorageKeys = null) => {
            if (!getMainDb()) await initDB();
            let savedBranches = null;
            if (char.uuid) savedBranches = await getScopedStoredValue('branches', char.uuid);
            const branchList = currentCharacter.value?.uuid === char.uuid
                ? storyBranches.value
                : (Array.isArray(savedBranches?.branches) ? savedBranches.branches : []);
            const branchScopeIds = new Set(branchList
                .filter(branch => branch?.id && branch.id !== STORY_BRANCH_MAIN_ID)
                .map(branch => getStoryBranchScopeId(char.uuid, branch.id)));
            if (char.uuid) {
                const storageKeys = knownStorageKeys || (await Promise.all([
                    readStorageKeys(getMainDb()),
                    readStorageKeys(getLegacyDb())
                ])).flat();
                storageKeys.forEach(key => {
                    const logicalKey = getStorageLogicalKey(key);
                    const storageName = CHARACTER_SCOPED_STORAGE_NAMES
                        .find(name => logicalKey.startsWith(`${name}_`));
                    const scopeId = storageName ? logicalKey.slice(storageName.length + 1) : '';
                    if (scopeId && getStoryBranchOwnerId(scopeId) === char.uuid && scopeId !== char.uuid) {
                        branchScopeIds.add(scopeId);
                    }
                });
            }
            const allBranchScopeIds = [...branchScopeIds];
            // Once assigned, a card's current list position never grants ownership of a legacy slot.
            const ids = [...new Set([char.uuid ?? legacyIndex, ...allBranchScopeIds].filter(id => id !== undefined && id !== null))];
            await Promise.all(ids.flatMap(id => CHARACTER_SCOPED_STORAGE_NAMES
                .map(name => deleteScopedStoredValue(name, id))));

            if (!char.uuid) return;
            ensureGlobalUiTemplates().forEach(template => {
                if (!template.runtimeByCharacter) return;
                [char.uuid, ...allBranchScopeIds].forEach(scopeId => delete template.runtimeByCharacter[scopeId]);
            });
        };

        const finishCharacterDeletion = async () => {
            await Promise.all([
                saveCharactersNow(),
                saveMemorySettingsNow(),
                setStoredValue('global_ui_templates', globalUiTemplates.value),
                currentCharacterIndex.value >= 0
                    ? setStoredValue('last_active_char', currentCharacterIndex.value)
                    : deleteStoredValue('last_active_char')
            ]);
        };

        const stopCurrentCharacterWork = async () => {
            if (isConversationBusy.value) {
                stopGeneration();
                if (!await waitForConversationIdle()) {
                    showToast('正在停止生成，请稍后再删除角色', 'warning');
                    return false;
                }
            }
            await flushPendingChatHistorySave();
            abortConversationBackgroundWork();
            return true;
        };

        const clearCurrentCharacterData = () => {
            _characterSwitchEpoch++;
            boundChat = null;
            currentCharacterIndex.value = -1;
            chatHistory.value = [];
            classicMemories.value = [];
            storyBranches.value = [];
            activeStoryBranchId.value = STORY_BRANCH_MAIN_ID;
            selectedStoryBranchId.value = STORY_BRANCH_MAIN_ID;
            storyRouteDragState = null;
            storyRouteMapDragging.value = false;
            suppressStoryRouteNodeClick = false;
            showStoryBranchModal.value = false;
            _classicMemoriesLoaded = false;
        };

        const deleteCharacter = (index) => {
            confirmAction('确定要删除这个角色吗？此操作无法撤销。', async () => {
                try {
                    const char = characters.value[index];
                    if (!char) return;
                    const isCurrent = currentCharacterIndex.value === index;
                    if (isCurrent && !await stopCurrentCharacterWork()) return;

                    await deleteCharacterData(char, index);

                    suspendCharacterAutoSave = true;
                    characters.value.splice(index, 1);
                    if (isCurrent) {
                        clearCurrentCharacterData();
                    } else if (currentCharacterIndex.value > index) {
                        currentCharacterIndex.value--;
                    }
                    await finishCharacterDeletion();
                    showToast('角色已删除', 'success');
                } catch (err) {
                    console.error('Failed to delete character or associated data:', err);
                    showToast('删除角色失败', 'error');
                } finally {
                    suspendCharacterAutoSave = false;
                }
            });
        };

        const toggleCharacterFavorite = (index) => {
            const char = characters.value[index];
            if (!char) return;

            if (isCharacterFavorite(char)) {
                const { favoriteAt, ...characterData } = char;
                characters.value[index] = characterData;
                showToast('已取消收藏', 'info');
            } else {
                characters.value[index] = {
                    ...char,
                    favoriteAt: Date.now()
                };
                showToast('已收藏角色卡', 'success');
            }
            saveCharactersNow().catch(error => {
                console.error('Save character favorite failed:', error);
                showToast('收藏状态保存失败', 'error');
            });
        };

        const toggleBatchDeleteMode = () => {
            isBatchDeleteMode.value = !isBatchDeleteMode.value;
            selectedCharacterIndices.value.clear();
        };

        const toggleCharacterSelection = (index) => {
            if (selectedCharacterIndices.value.has(index)) {
                selectedCharacterIndices.value.delete(index);
            } else {
                selectedCharacterIndices.value.add(index);
            }
        };

        const batchDeleteCharacters = () => {
            if (selectedCharacterIndices.value.size === 0) return;

            confirmAction(`确定要删除选中的 ${selectedCharacterIndices.value.size} 个角色吗？此操作无法撤销。`, async () => {
                try {
                    const currentUUID = currentCharacter.value ? currentCharacter.value.uuid : null;
                    const indices = Array.from(selectedCharacterIndices.value).sort((a, b) => b - a);
                    const deletingCurrent = indices.includes(currentCharacterIndex.value);
                    if (deletingCurrent && !await stopCurrentCharacterWork()) return;
                    if (!getMainDb()) await initDB();
                    const storageKeys = (await Promise.all([
                        readStorageKeys(getMainDb()),
                        readStorageKeys(getLegacyDb())
                    ])).flat();

                    suspendCharacterAutoSave = true;
                    for (const index of indices) {
                        const char = characters.value[index];
                        if (!char) continue;
                        await deleteCharacterData(char, index, storageKeys);
                        characters.value.splice(index, 1);
                    }

                    if (deletingCurrent) {
                        clearCurrentCharacterData();
                    } else if (currentUUID) {
                        const newIndex = characters.value.findIndex(c => c.uuid === currentUUID);
                        currentCharacterIndex.value = newIndex;
                    } else {
                        currentCharacterIndex.value = -1;
                    }

                    await finishCharacterDeletion();
                    showToast('删除成功', 'success');
                    toggleBatchDeleteMode();
                } catch (err) {
                    console.error('Batch delete failed:', err);
                    showToast('删除失败', 'error');
                } finally {
                    suspendCharacterAutoSave = false;
                }
            });
        };

        const enforceSpecialRules = () => {
            const imageGenToken = settings.imageGenKey.trim();
            const baseUrl = IMAGE_GEN_BASE_URL;

            // 1. NAI画图正则 (统一版本)
            const imageGenRegexName = 'NAI画图正则';
            const targetArtists = cardUtils.getImageStyleArtists(settings.imageStyle, settings.customImageArtists);

            const encodedTargetArtists = encodeURIComponent(targetArtists);
            const imageRequestUrl = `${baseUrl}/generate?tag=$1&token=${encodeURIComponent(imageGenToken)}&model=${settings.imageModel}&artist=${encodedTargetArtists}&size=${settings.imageSize}&steps=40&scale=6&cfg=0&sampler=k_dpmpp_2m_sde&negative={{{{bad anatomy}}}},{bad feet},bad hands,{{{bad proportions}}},{blurry},cloned face,cropped,{{{deformed}}},{{{disfigured}}},error,{{{extra arms}}},{extra digit},{{{extra legs}}},extra limbs,{{extra limbs}},{fewer digits},{{{fused fingers}}},gross proportions,ink eyes,ink hair,jpeg artifacts,{{{{long neck}}}},low quality,{malformed limbs},{{missing arms}},{missing fingers}},{{missing legs}},{{{more than 2 nipples}}},mutated hands,{{{mutation}}},normal quality,owres,{{poorly drawn face}},{{poorly drawn hands}},reen eyes,signature,text,{{too many fingers}},{{{ugly}}},username,uta,watermark,worst quality,{{{more than 2 legs}}},awkward hand sign,weird hand gesture,contorted hand,unnatural finger pose,deformed hand gesture,{shaka},{hang loose},{{rock on}},{shaka sign}&nocache=0&noise_schedule=karras`;
            const imageGenRegexContent = {
                name: imageGenRegexName,
                regex: getImageTagRegex().toString(),
            replacement: `<div class="generated-image-card is-generating" data-image-request="${imageRequestUrl}" style="width:100%;height:auto;max-width:100%;box-sizing:border-box;padding:2px;border:1px solid rgba(255,255,255,.58);background:transparent;position:relative;border-radius:12px;overflow:hidden;display:flex;justify-content:center;align-items:center;box-shadow:0 4px 14px rgba(148,163,184,.06)"><img alt="" style="max-width:100%;height:100%;width:100%;display:block;object-fit:contain;border-radius:9px;transition:transform .3s ease"><div class="generated-image-progress" aria-live="polite"><svg class="generated-image-spinner" viewBox="0 0 50 50" aria-hidden="true"><circle class="generated-image-spinner-path" cx="25" cy="25" r="20" fill="none" stroke-width="2"></circle></svg><span class="generated-image-progress-label">等待生成</span><span class="generated-image-progress-track"><i class="generated-image-progress-bar"></i></span></div><button type="button" class="generated-image-reroll" title="重新生成图片" aria-label="重新生成图片"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"></path></svg></button></div>`,
                placement: [2],
                markdownOnly: true,
                promptOnly: false,
                scope: 'global',
                enabled: false // Default closed
            };
            // 查找当前是否已存在新命名的正则
            const newRegexIndex = regexScripts.value.findIndex(r => r.name === imageGenRegexName);

            if (newRegexIndex !== -1) {
                // 如果已存在，保留目前的启用状态并更新内容
                imageGenRegexContent.enabled = regexScripts.value[newRegexIndex].enabled;
                regexScripts.value.splice(newRegexIndex, 1);
            }

            // 添加新的到首位
            regexScripts.value.unshift(imageGenRegexContent);

            // 2. 自动生图世界书
            const autoImageGenWIName = '自动生图';
            const imageGenCount = Math.min(8, Math.max(2, Number(settings.imageGenCount) || 2));
            const autoImageGenWIContent = {
                comment: autoImageGenWIName,
                keys: [],
                content: BUILTIN_PROMPTS.buildAutoImageGenPrompt(imageGenCount),
                constant: true,
                enabled: false, // Default closed
                scope: 'global',
                position: 'at_depth',
                depth: 4,
                order: 100,
                useProbability: false,
                probability: 100
            };

            const wiIndex = worldInfo.value.findIndex(w => w.comment === autoImageGenWIName);
            if (wiIndex !== -1) {
                // 存在，保留启用状态并更新内容
                autoImageGenWIContent.enabled = worldInfo.value[wiIndex].enabled;
                worldInfo.value.splice(wiIndex, 1);
            }
            // 添加新的到首位
            worldInfo.value.unshift(autoImageGenWIContent);

        };

        watch(() => settings.imageGenKey, () => {
            if (!_initComplete) return;
            enforceSpecialRules();
            if (isAutoImageGenEnabled.value) {
                updateImageGenRegexState({ enableRegex: true });
            }
            saveData();
            fetchQuota();
        });

        const prepareLoadedChatHistoryForDisplay = (messages = []) => messages
            .filter(msg => msg !== null && msg !== undefined)
            .map(msg => {
                if (msg.isSelf === undefined) {
                    msg.isSelf = msg.role === 'user';
                }
                if (msg.role === 'user' || msg.role === 'assistant') {
                    delete msg.skipReveal;
                    msg.shouldAnimate = true;
                }
                if (msg.role === 'assistant' && msg.isSummaryOpen === undefined && hasThinkingOrTools(msg)) {
                    msg.isSummaryOpen = false;
                }
                if (msg.role === 'assistant' && Array.isArray(msg.styleFilterHits)) {
                    msg.styleFilterHits = msg.styleFilterHits
                        .map(normalizeStyleFilterHit)
                        .filter(Boolean);
                    if (!msg.styleFilterHits.length) delete msg.styleFilterHits;
                } else {
                    delete msg.styleFilterHits;
                }
                return msg;
            });

        const createInitialChatHistory = (char) => char?.first_mes ? [{
            role: 'assistant',
            name: char.name,
            content: char.first_mes
        }] : [];

        const getStoredChatHistoryWithRetry = async (id) => {
            for (let attempt = 1; attempt <= 3; attempt++) {
                try {
                    return await getScopedStoredValue('chat', id);
                } catch (error) {
                    if (attempt === 3 || !isRetryableChatStorageError(error)) throw error;
                    await new Promise(resolve => setTimeout(resolve, attempt * 250));
                }
            }
        };

        const loadStoredChatHistory = async (char, fallbackIndex = null, storyScopeId = char?.uuid) => {
            let savedChat = await getStoredChatHistoryWithRetry(storyScopeId);
            // Numeric slots are only consumed by stageOwners, before any cards can
            // move. A slot left behind by an interrupted old migration is ambiguous.
            if (savedChat === undefined && storyScopeId === char?.uuid && Number.isInteger(fallbackIndex)
                && !migration.owners.some(m => m.uuid === char.uuid)
                && await getStoredChatHistoryWithRetry(fallbackIndex) !== undefined)
                throw Error('旧聊天归属尚未核实，已保留原编号。');
            if (savedChat === undefined && storyScopeId !== char.uuid) throw Error('此分支的聊天记录尚未读到');
            if (savedChat === undefined) {
                // A new card has no chat key. Existing source references make
                // "no key" ambiguous; do not promote a greeting to authoritative data.
                const memories = await getScopedStoredValue('classic_memories', storyScopeId);
                if (memories?.some(m => !m.chantSource)) throw Error('尚未读到记忆对应的原文');
                if (storyScopeId === globalThis.ChantLab?.owner?.()) {
                    const prefix = 'chant:c:archive:' + storyScopeId + ':main:';
                    for (let i = 0; i < localStorage.length; i++)
                        if (localStorage.key(i)?.startsWith(prefix)) throw Error('尚未读到微信档案对应的原文');
                    if ((await getStoredValue('chant_group_archives_v1'))?.length)
                        throw Error('尚未读到群聊档案对应的原文');
                }
                return createInitialChatHistory(char);
            }
            if (!Array.isArray(savedChat)) {
                throw new TypeError('保存的聊天记录格式不是数组');
            }
            for (const message of savedChat) {
                if (!message || typeof message !== 'object' || Array.isArray(message))
                    throw new TypeError('保存的聊天记录包含无效消息');
            }
            return savedChat.length > 0
                ? prepareLoadedChatHistoryForDisplay(savedChat)
                : createInitialChatHistory(char);
        };

        const saveStoryBranchesForCharacter = async (char = currentCharacter.value, branchState = {}) => {
            if (!char?.uuid) return;
            if (!getMainDb()) await initDB();
            await RPHubStorage.saveBranchDirectory(char.uuid, {
                version: 1,
                activeBranchId: branchState.activeBranchId ?? activeStoryBranchId.value,
                branches: cloneForStorage(branchState.branches ?? storyBranches.value)
            }, branchState.resetWorld);
        };

        const saveStoryBranchesAndRuntime = (char, branchState) => Promise.all([
            saveStoryBranchesForCharacter(char, branchState),
            saveMemorySettingsNow(),
            setStoredValue('global_ui_templates', globalUiTemplates.value),
            saveCharactersNow()
        ]);

        const readStoryBranchesForCharacter = async (char) => {
            if (!getMainDb()) await initDB();
            const saved = await getScopedStoredValue('branches', char.uuid);
            if (saved !== undefined && (!Array.isArray(saved?.branches) || saved.branches.some(b =>
                !b || typeof b.id !== 'string' || !b.id.trim() || b.id.includes('__branch__') || b.id !== b.id.trim()) ||
                new Set(saved.branches.map(b => b.id)).size !== saved.branches.length))
                throw Error('分支目录无法核对');
            const branches = normalizeStoryBranches(char, saved);
            const activeBranchId = saved?.activeBranchId ?? STORY_BRANCH_MAIN_ID;
            if (!branches.some(branch => branch.id === activeBranchId)) throw Error('上次打开的分支暂时无法核对');
            return { activeBranchId, branches };
        };

        const loadStoryBranchesForCharacter = async (char) => {
            const branchState = await readStoryBranchesForCharacter(char);
            storyBranches.value = branchState.branches;
            activeStoryBranchId.value = branchState.activeBranchId;
        };

        const updateCurrentStoryBranchSummary = () => {
            const branch = storyBranches.value.find(item => item.id === activeStoryBranchId.value);
            if (!branch) return;
            branch.updatedAt = Date.now();
            branch.floorCount = postprocessChatHistory(chatHistory.value, { includeSystem: false }).length;
            branch.messageCount = chatHistory.value.filter(message => ['user', 'assistant'].includes(message?.role)).length;
            branch.wordCount = getConversationBodyLength(chatHistory.value);
        };

        const clearStoryBranchTransientContext = () => {
            lastContextMessages.value = [];
            lastTriggeredWorldInfos.value = [];
            lastRealTimeRequest.value = '';
            resetActiveToolResultContext();
        };

        const saveCurrentStoryBranchState = async (switchEpoch = null) => {
            const char = currentCharacter.value;
            const storyScopeId = getCurrentStoryBranchScopeId();
            if (!char?.uuid || !storyScopeId) return true;
            const token = boundChat;
            const isCurrentRequest = () => ownsChat(token) && (switchEpoch === null || switchEpoch === _characterSwitchEpoch);
            if (retryingClassicMemoryId.value) {
                showToast('请等待当前总结记忆重试完成后再切换分支', 'warning');
                return false;
            }
            if (isConversationBusy.value) {
                stopGeneration();
                const stopped = await waitForConversationIdle();
                if (!stopped) {
                    showToast('正在停止生成，请稍后再切换分支', 'warning');
                    return false;
                }
            }
            if (!isCurrentRequest()) return false;
            abortConversationBackgroundWork();
            await flushPendingChatHistorySave();
            if (!isCurrentRequest()) return false;
            updateCurrentStoryBranchSummary();
            const historySource = chatHistory.value;
            const branchState = {
                activeBranchId: activeStoryBranchId.value,
                branches: cloneForStorage(storyBranches.value)
            };
            saveGlobalUiTemplateRuntimeForCharacter();
            if (!await saveChatHistoryNow(storyScopeId, historySource, true)) return false;
            if (!isCurrentRequest()) return false;
            await saveStoryBranchesAndRuntime(char, branchState);
            return true;
        };

        const selectStoryBranchNode = (branchId) => {
            if (!storyBranches.value.some(branch => branch.id === branchId)) return;
            selectedStoryBranchId.value = branchId;
        };

        const openStoryBranchNameEditor = () => {
            const target = storyBranches.value.find(branch => branch.id === selectedStoryBranchId.value);
            if (!target || storyBranchSwitching.value) return;
            if (target.id === STORY_BRANCH_MAIN_ID) {
                showToast('主线名称不可修改', 'warning');
                return;
            }
            storyBranchNameDraft.value = target.name;
            showStoryBranchNameEditor.value = true;
        };

        const saveStoryBranchName = async () => {
            const target = storyBranches.value.find(branch => branch.id === selectedStoryBranchId.value);
            const name = storyBranchNameDraft.value.trim().replace(/\s+/g, ' ').slice(0, 30);
            if (!target || storyBranchSwitching.value) return;
            if (target.id === STORY_BRANCH_MAIN_ID) {
                showStoryBranchNameEditor.value = false;
                showToast('主线名称不可修改', 'warning');
                return;
            }
            if (!name) {
                showToast('分支名称不能为空', 'warning');
                return;
            }
            if (name === target.name) {
                showStoryBranchNameEditor.value = false;
                return;
            }
            const previousName = target.name;
            const previousUpdatedAt = target.updatedAt;
            storyBranchSwitching.value = true;
            try {
                target.name = name;
                target.updatedAt = Date.now();
                await saveStoryBranchesForCharacter();
                showStoryBranchNameEditor.value = false;
                showToast(`已将“${previousName}”改名为“${name}”`, 'success');
            } catch (error) {
                target.name = previousName;
                target.updatedAt = previousUpdatedAt;
                console.error('Failed to rename story branch:', error);
                showToast(`修改分支名称失败：${error.message || '请稍后重试'}`, 'error');
            } finally {
                storyBranchSwitching.value = false;
            }
        };

        const deleteSelectedStoryBranch = () => {
            const target = storyBranches.value.find(branch => branch.id === selectedStoryBranchId.value);
            const char = currentCharacter.value;
            if (!target || !char?.uuid) return;
            if (!selectedStoryRouteCanDelete.value) {
                showToast('请选择需要删除的分支，主线不能删除', 'warning');
                return;
            }
            const parentId = storyBranches.value.some(branch => branch.id === target.parentId)
                ? target.parentId
                : STORY_BRANCH_MAIN_ID;
            const parent = storyBranches.value.find(branch => branch.id === parentId);
            const hasChildren = storyBranches.value.some(branch => branch.parentId === target.id);
            confirmAction(
                `确定要删除“${target.name}”吗？${hasChildren ? `下级分支会顺延到“${parent?.name || '主线'}”下，` : ''}该分支的聊天、记忆和 UI 状态会被删除，此操作无法撤销。`,
                async () => {
                    try {
                        if (target.id === activeStoryBranchId.value) {
                            await switchStoryBranch(parentId, { closeModal: false, notify: false });
                            if (activeStoryBranchId.value !== parentId) {
                                throw new Error(`无法切换到“${parent?.name || '主线'}”`);
                            }
                        }
                        storyBranchSwitching.value = true;
                        if (!getMainDb()) await initDB();
                        const scopeId = getStoryBranchScopeId(char.uuid, target.id);
                        await Promise.all([
                            deleteScopedStoredValue('chat', scopeId),
                            deleteScopedStoredValue('classic_memories', scopeId)
                        ]);
                        getUiTemplatesForRuntime(char).forEach(template => {
                            if (!template.runtimeByCharacter) return;
                            delete template.runtimeByCharacter[scopeId];
                        });
                        storyBranches.value.forEach(branch => {
                            if (branch.parentId === target.id) branch.parentId = parentId;
                        });
                        storyBranches.value = storyBranches.value.filter(branch => branch.id !== target.id);
                        selectedStoryBranchId.value = parentId;
                        await saveStoryBranchesAndRuntime(char);
                        showToast(`已删除“${target.name}”${hasChildren ? '，下级分支已顺延保留' : ''}`, 'success');
                    } catch (error) {
                        console.error('Failed to delete story branch:', error);
                        showToast(`删除分支失败：${error.message || '请稍后重试'}`, 'error');
                    } finally {
                        storyBranchSwitching.value = false;
                    }
                }
            );
        };

        const setStoryStart = index => {
            const char = currentCharacter.value, branch = currentStoryBranch.value;
            const rows = chatHistory.value, message = rows[index];
            if (!branch || branch.id === STORY_BRANCH_MAIN_ID || !['user','assistant'].includes(message?.role)) return;
            confirmAction('将这条消息设为本世界剧情起点？此前的消息将列入共同历史，可随时重新设置。', async () => {
                const available = () => currentCharacter.value === char && currentStoryBranch.value === branch
                    && chatHistory.value === rows && rows[index] === message && !isConversationBusy.value
                    && !localStorage.getItem('rp_hub_full_backup_pending_v1');
                if (!available() || storyBranchSwitching.value) throw Error('会话已变动，请重新选择消息。');
                storyBranchSwitching.value = true;
                const prior = branch.storyBoundary;
                try {
                    const mark = await RPHubStoryBranches.makeStoryBoundary({owner:char.uuid,world:branch.id,
                        from:prior?.from ?? null,method:'manual',offset:index},rows);
                    if (!available()) throw Error('会话已变动，请重新选择消息。');
                    await RPHubStorage.saveStoryBoundary(mark,prior);
                    branch.storyBoundary = mark;
                    showToast('已设置本世界剧情起点','success');
                } finally {
                    storyBranchSwitching.value = false;
                }
            });
        };

        const createStoryBranch = async (forkMessageIndex = null) => {
            const char = currentCharacter.value;
            if (!char?.uuid || clearingChat || storyBranchSwitching.value || switchingCharacterIndex.value !== -1 || !ownsChat(boundChat)) return;
            const forkFromMessage = Number.isInteger(forkMessageIndex);
            const forkMessage = forkFromMessage ? chatHistory.value[forkMessageIndex] : null;
            if (forkFromMessage && forkMessage?.role !== 'assistant') return;
            const forkMessageId = forkMessage?.id;
            const parent = forkFromMessage
                ? currentStoryBranch.value
                : storyBranches.value.find(branch => branch.id === selectedStoryBranchId.value)
                || currentStoryBranch.value;
            if (!parent) return;
            storyBranchSwitching.value = true;
            let createdBranch = null;
            const previousState = {
                activeId: activeStoryBranchId.value,
                chatHistory: chatHistory.value,
                classicMemories: classicMemories.value
            };
            try {
                if (!await saveCurrentStoryBranchState()) return;
                const parentId = parent.id;
                const parentScopeId = getStoryBranchScopeId(char.uuid, parentId);
                const branchId = generateUUID();
                const branchScopeId = getStoryBranchScopeId(char.uuid, branchId);
                const branchNumber = storyBranches.value.filter(branch => branch.id !== STORY_BRANCH_MAIN_ID).length + 1;
                const branchName = `分支 ${branchNumber}`;
                const now = Date.now();
                const [loadedChatHistory, sourceClassicMemories] = await Promise.all([
                    loadStoredChatHistory(char, null, parentScopeId),
                    readCharacterMemories(parentScopeId)
                ]);
                const storedClassicMemories = sourceClassicMemories.summaryMemories;
                let sourceChatHistory = loadedChatHistory;
                let branchClassicMemories = storedClassicMemories;
                let forkTurn = null;
                if (forkFromMessage) {
                    // The clicked raw row is authoritative even when imported IDs repeat.
                    const sourceIndex = forkMessageIndex;
                    const saved = loadedChatHistory[sourceIndex];
                    if (saved?.role !== 'assistant' || saved.id !== forkMessageId || saved.content !== forkMessage.content) {
                        throw new Error('目标消息已发生变化，请重试');
                    }
                    sourceChatHistory = loadedChatHistory.slice(0, sourceIndex + 1);
                    forkTurn = buildConversationTurnSnapshot(sourceChatHistory, { includeSystem: false }).turns.length;
                    branchClassicMemories = trimClassicMemoriesToTurn(storedClassicMemories, forkTurn);
                }
                const storyBoundary = await RPHubStoryBranches.makeStoryBoundary({owner:char.uuid,world:branchId,
                    from:parentId,method:'fork',offset:sourceChatHistory.length},sourceChatHistory);
                const floorCount = postprocessChatHistory(sourceChatHistory, { includeSystem: false }).length;
                const wordCount = getConversationBodyLength(sourceChatHistory);

                const branchChat=cloneForStorage(sourceChatHistory);
                // Inherited dialogue is visible; actionable mainline calendar receipts stay with their owner.
                for (const message of branchChat) {
                    if (!message) continue;
                    delete message.calendarActions;
                    delete message.journalDrafts;
                    if (message.toolCalls?.some(t=>['family-calendar','family-journal'].includes(t.toolType)))
                        message.toolCalls=message.toolCalls.filter(t=>!['family-calendar','family-journal'].includes(t.toolType));
                }
                const source = boundChat;
                await RPHubStorage.commitConversation(branchScopeId, branchChat, cloneForStorage(branchClassicMemories),
                    () => ownsChat(source) && currentCharacter.value === char, true);
                createdBranch = { branchId, branchScopeId, parentId };

                getUiTemplatesForRuntime(char).forEach(template => {
                    if (!template.runtimeByCharacter || typeof template.runtimeByCharacter !== 'object') {
                        template.runtimeByCharacter = {};
                    }
                    const sourceRuntime = template.runtimeByCharacter[parentScopeId] || {
                        variableState: template.variableState || template.initialVariableState || {},
                        changeLog: template.changeLog || []
                    };
                    if (forkFromMessage) {
                        const changeLog = Array.isArray(sourceRuntime.changeLog) ? sourceRuntime.changeLog : [];
                        template.runtimeByCharacter[branchScopeId] = {
                            variableState: buildUiTemplateStateAtTurn({ ...template, changeLog }, forkTurn),
                            changeLog: cloneForStorage(changeLog.filter(log => Number(log?.turn || 0) <= forkTurn))
                        };
                    } else {
                        template.runtimeByCharacter[branchScopeId] = cloneForStorage(sourceRuntime);
                    }
                });

                storyBranches.value.push({
                    id: branchId,
                    name: branchName,
                    parentId,
                    createdAt: now,
                    updatedAt: now,
                    storyBoundary,
                    forkFloor: floorCount,
                    floorCount,
                    messageCount: sourceChatHistory.filter(message => ['user', 'assistant'].includes(message?.role)).length,
                    wordCount
                });
                activeStoryBranchId.value = branchId;
                await saveStoryBranchesAndRuntime(char);
                loadGlobalUiTemplateRuntimeForCharacter(char);
                _isApplyingCharacterScopedData = true;
                resetChatRenderWindow();
                chatHistory.value = branchChat;
                bindLoadedChat();
                classicMemories.value = numberClassicMemories(prepareClassicMemoriesForRuntime(branchClassicMemories));
                _classicMemoriesLoaded = true;
                clearStoryBranchTransientContext();
                finishApplyingCharacterScopedData();
                selectedStoryBranchId.value = branchId;
                showToast(`已创建并进入“${branchName}”`, 'success');
            } catch (error) {
                _isApplyingCharacterScopedData = false;
                if (createdBranch) {
                    storyBranches.value = storyBranches.value.filter(branch => branch.id !== createdBranch.branchId);
                    activeStoryBranchId.value = previousState.activeId;
                    chatHistory.value = previousState.chatHistory;
                    bindLoadedChat();
                    classicMemories.value = previousState.classicMemories;
                    getUiTemplatesForRuntime(char).forEach(template => {
                        if (template.runtimeByCharacter) delete template.runtimeByCharacter[createdBranch.branchScopeId];
                    });
                    loadGlobalUiTemplateRuntimeForCharacter(char);
                    await Promise.allSettled([
                        deleteScopedStoredValue('chat', createdBranch.branchScopeId),
                        deleteScopedStoredValue('classic_memories', createdBranch.branchScopeId),
                        saveStoryBranchesForCharacter(char),
                        saveMemorySettingsNow(),
                        setStoredValue('global_ui_templates', globalUiTemplates.value),
                        saveCharactersNow()
                    ]);
                }
                console.error('Failed to create story branch:', error);
                showToast(`创建分支失败：${error.message || '请稍后重试'}`, 'error');
            } finally {
                storyBranchSwitching.value = false;
            }
        };

        const switchStoryBranch = async (branchId, options = {}) => {
            const { closeModal = true, notify = true } = options;
            const char = currentCharacter.value;
            const target = storyBranches.value.find(branch => branch.id === branchId);
            if (!char?.uuid || !target || branchId === activeStoryBranchId.value || storyBranchSwitching.value) return;
            if (clearingChat || switchingCharacterIndex.value !== -1 || !ownsChat(boundChat)) return;
            const from=activeStoryBranchId.value;
            const preserve=options.location || locationDrafts.has(from) || locationDrafts.has(branchId);
            if(preserve && pendingChatImageReadCount.value){showToast('图片正在读取，请稍后再切换','warning');return;}
            storyBranchSwitching.value = true;
            try {
                if (!await saveCurrentStoryBranchState()) return;
                const targetScopeId = getStoryBranchScopeId(char.uuid, branchId);
                const [loadedChatHistory, memory] = await Promise.all([
                    loadStoredChatHistory(char, null, targetScopeId),
                    readCharacterMemories(targetScopeId)
                ]);
                await saveStoryBranchesForCharacter(char, {activeBranchId:branchId});

                _isApplyingCharacterScopedData = true;
                if(preserve)locationDrafts.set(from,{text:userInput.value,images:pendingChatImages.value.slice(),card:pendingCardInteraction.value});
                clearPendingChatImages();clearPendingCardInteraction();
                if(preserve){
                    const draft=locationDrafts.get(branchId);
                    userInput.value=draft?.text || '';pendingChatImages.value=draft?.images || [];pendingCardInteraction.value=draft?.card || '';
                }
                locationOrigin.value=null;
                activeStoryBranchId.value = branchId;
                resetChatRenderWindow();
                chatHistory.value = loadedChatHistory;
                bindLoadedChat();
                classicMemories.value = memory.summaryMemories;
                _classicMemoriesLoaded = true;
                loadGlobalUiTemplateRuntimeForCharacter(char);
                clearStoryBranchTransientContext();
                updateCurrentStoryBranchSummary();
                finishApplyingCharacterScopedData();
                currentView.value = 'chat';
                await scrollChatToBottom();
                selectedStoryBranchId.value = branchId;
                if (closeModal) showStoryBranchModal.value = false;
                if (notify) showToast(`已进入“${target.name}”`, 'success');
            } catch (error) {
                _isApplyingCharacterScopedData = false;
                console.error('Failed to switch story branch:', error);
                showToast(`切换分支失败：${error.message || '原分支未被覆盖'}`, 'error');
            } finally {
                storyBranchSwitching.value = false;
            }
        };

        const openStoryBranchModal = () => {
            if (!currentCharacter.value) {
                showToast('请先选择角色卡', 'warning');
                return;
            }
            selectedStoryBranchId.value = activeStoryBranchId.value;
            storyRouteDragState = null;
            storyRouteMapDragging.value = false;
            suppressStoryRouteNodeClick = false;
            showStoryBranchModal.value = true;
        };

        const readCharacterMemories = async characterId => {
            const saved = await getScopedStoredValue('classic_memories', characterId);
            if (saved !== undefined && !Array.isArray(saved)) throw Error('记忆资料无法读取');
            const prepared = prepareClassicMemoriesForRuntime(saved);
            if (saved && (prepared.length !== saved.length || prepared.some((m,i) =>
                m.secondaryCompressed && m.sourceMemories.length !== (saved[i].sourceMemories?.length ?? 0))))
                throw Error('记忆来源无法核对');
            return { summaryMemories: numberClassicMemories(prepared), summaryLoaded: true };
        };

        const selectCharacter = async (index, isNewImport = false, { silent = false } = {}) => {
            if (!_initComplete || storyBranchSwitching.value || clearingChat) return false;
            const char = characters.value[index];
            if (!char) {
                showToast('角色不存在，无法读取聊天记录', 'error');
                return;
            }
            if (!isNewImport && currentCharacterIndex.value === index) {
                if (!silent) {
                    currentView.value = 'chat';
                    await scrollChatToBottom();
                }
                return true;
            }
            clearPendingChatImages();
            clearPendingCardInteraction();
            const switchEpoch = ++_characterSwitchEpoch;
            const isLatestSwitch = () => switchEpoch === _characterSwitchEpoch;
            switchingCharacterIndex.value = index;
            try {
            await _characterSwitchSavePromise;
            if (!isLatestSwitch()) return;

            if (isConversationBusy.value) {
                stopGeneration();
                const stopped = await waitForConversationIdle();
                if (!isLatestSwitch()) return;
                await saveChatHistoryNow(getCurrentStoryBranchScopeId(), chatHistory.value);
                if (!isLatestSwitch()) return;
                if (!stopped) {
                    showToast('正在停止生成，请稍后再切换角色卡', 'warning');
                    return;
                }
            }
            await flushPendingChatHistorySave();
            if (!isLatestSwitch()) return;
            abortUiTemplateUpdate();
            const previousCharacterIndex = currentCharacterIndex.value;
            abortClassicBatchExtraction();
            if (previousCharacterIndex !== -1 && !await saveCurrentStoryBranchState(switchEpoch)) return;
            if (!isLatestSwitch()) return;

            let branchState;
            let loadedChatHistory;
            let loadedMemories;
            try {
                if (!char.uuid) {
                    char.uuid = generateUUID();
                    await saveCharactersNow();
                    if (!isLatestSwitch()) return;
                }
                branchState = await readStoryBranchesForCharacter(char);
                if (!isLatestSwitch()) return;
                const storyScopeId = getStoryBranchScopeId(char.uuid, branchState.activeBranchId);
                [loadedChatHistory, loadedMemories] = await Promise.all([
                    loadStoredChatHistory(char, index, storyScopeId),
                    readCharacterMemories(storyScopeId)
                ]);
                if (!isLatestSwitch()) return;
                if (characters.value[index]?.uuid !== char.uuid) throw Error('角色列表已变更');
            } catch (error) {
                if (!isLatestSwitch()) return;
                console.error('Error loading chat history:', error);
                showToast('聊天记录读取失败，已保留当前会话且不会覆盖原记录，请稍后重试', 'error', 5000);
                return;
            }

            _isApplyingCharacterScopedData = true;
            currentCharacterIndex.value = index;
            storyBranches.value = branchState.branches;
            activeStoryBranchId.value = branchState.activeBranchId;
            selectedStoryBranchId.value = branchState.activeBranchId;
            resetChatRenderWindow();
            if (previousCharacterIndex !== index) {
                loadGlobalUiTemplateRuntimeForCharacter(char);
            }
            chatHistory.value = loadedChatHistory;
            bindLoadedChat();
            classicMemories.value = loadedMemories.summaryMemories;
            _classicMemoriesLoaded = loadedMemories.summaryLoaded;

            // Load Character Specific Data
            applyCharacterScopedResources(char);
            clearStoryBranchTransientContext();
            finishApplyingCharacterScopedData();

            if (char.recentGenerationTimes) {
                recentGenerationTimes.value = JSON.parse(JSON.stringify(char.recentGenerationTimes));
            } else {
                recentGenerationTimes.value = [];
            }

            // Enforce special rules (Nai画图正则 & 自动生图)
            enforceSpecialRules();

            // Sync image style rules
            if (isAutoImageGenEnabled.value) {
                const messages = updateImageGenRegexState({ enableRegex: true });
                if (!silent && messages.length > 0) {
                    showToast('已同步生图风格：' + messages.join('，'), 'success');
                }
            }

            if (!silent) {
                currentView.value = 'chat';
                await scrollChatToBottom();
                if (!isLatestSwitch()) return;
                showToast(`已切换到角色: ${char.name}`, 'success');

                // 弹出自动生图询问 (仅在导入新卡时)
                if (isNewImport) showAutoImageGenModal.value = true;
            }

            _characterSwitchSavePromise = setStoredValue('last_active_char', index).catch(() =>
                showToast('这次角色选择未能保存，重开后可能回到上一位角色。','warning'));
            await _characterSwitchSavePromise;
            return isLatestSwitch();
            } catch (error) {
                notifyChatSaveFailure(error);
                return false;
            } finally {
                if (isLatestSwitch()) switchingCharacterIndex.value = -1;
            }
        };

        const handleAvatarUpload = (event) => {
            const file = event.target.files[0];
            if (file) {
                const reader = new FileReader();
                reader.onload = async (e) => {
                    try {
                        editingCharacter.data.avatar = await compressImage(e.target.result, 400, 0.8);
                    } catch (err) {
                        editingCharacter.data.avatar = e.target.result;
                    }
                };
                reader.readAsDataURL(file);
            }
        };

        // Import/Export Logic

        const normalizeWorldInfoEntry = (entry) => (
            cardUtils.normalizeWorldInfoEntry(entry, { systemNames: systemWorldInfoNames })
        );

        function decodeBook(file) {
            // File is a Blob, so the worker receives a handle, not a second JSON string.
            const task=async function(e){
                try{
                    const data=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await e.data.arrayBuffer()));
                    const items=Array.isArray(data)?data:data?.entries;
                    if(!items||typeof items!=='object')throw Error();
                    postMessage(Array.isArray(items)?items:Object.values(items));
                }catch{postMessage(null)}
            };
            return new Promise((ok,no)=>{
                const url=URL.createObjectURL(new Blob(['onmessage='+task.toString()],{type:'text/javascript'}));
                let w;
                const stop=()=>{w?.terminate();URL.revokeObjectURL(url)};
                try{
                    w=new Worker(url);
                    w.onmessage=e=>{stop();ok(e.data)};
                    w.onerror=()=>{stop();no(Error('read'))};
                    w.postMessage(file);
                }catch{stop();file.text().then(JSON.parse).then(v=>ok(Array.isArray(v)?v:Object.values(v?.entries||{})),no)}
            });
        }
        async function importWorldInfo(e){
            const input=e.target,file=input.files?.[0];input.value='';
            if(!file||importingBook.value)return;
            const who=currentCharacter.value,rev=bookRevision;
            const ready=()=>_initComplete&&rev===bookRevision&&currentCharacter.value===who&&currentView.value==='worldinfo'&&
                !RPHubStorage.writesArePaused()&&!localStorage.getItem('rp_hub_full_backup_pending_v1');
            importingBook.value=true;
            let reason='文件没读完整，请选择原来的世界书 JSON。';
            try{
                const src=await decodeBook(file);
                if(!Array.isArray(src)||!src.length)throw Error();
                const all=worldInfo.value.map(v=>unwrapForStorage(v)),names=new Map(),seen=new Map();
                // Names are local to a scope. Repeated names in one book retain their ordinal.
                const key=v=>JSON.stringify([v.scope,v.comment.trim()||[v.keys,v.content]]);
                function index(v,i){const k=key(v);if(!names.has(k))names.set(k,[]);names.get(k).push(i)}
                all.forEach(index);
                for(let i=0;i<src.length;i++){
                    if(i%80===0)await new Promise(ok=>setTimeout(ok,0));
                    const item=src[i];
                    if(!item||typeof item.content!=='string'||Array.isArray(item)||item.extensions&&typeof item.extensions!=='object')throw Error();
                    const v=normalizeWorldInfoEntry(item);
                    if(typeof v.comment!=='string'||typeof v.content!=='string'||v.keys.some(k=>typeof k!=='string'))throw Error();
                    if(!who&&v.scope!=='global')throw Error();
                    const k=key(v),at=seen.get(k)||0,j=names.get(k)?.[at];seen.set(k,at+1);
                    if(j==null)all.push(v);else all[j]={...v,enabled:all[j].enabled};
                }
                reason='页面或条目有变化，请回到原来的世界书重新导入。';
                if(!ready())throw Error();
                const globals=all.filter(v=>v.scope==='global'),bound=all.filter(v=>v.scope!=='global');
                const merged=[...globals,...bound], chars=unwrapForStorage(characters.value).slice();
                if(who)chars[currentCharacterIndex.value]={...chars[currentCharacterIndex.value],worldInfo:bound};
                reason='世界书没有保存。请检查可用空间，稍后再导入。';
                await new Promise((ok,no)=>{
                    const tx=getMainDb().transaction('store','readwrite'),st=tx.objectStore('store');
                    tx.oncomplete=ok;tx.onabort=()=>no(tx.error);
                    try{
                        st.put(merged,'rp_hub_worldinfo');st.put(globals,'rp_hub_global_worldinfo');
                        if(who)st.put(chars,'rp_hub_characters');
                    }catch(error){tx.abort();no(error)}
                });
                installingBook=true;
                globalWorldInfo.value=globals;if(who)who.worldInfo=bound;
                if(who===currentCharacter.value){worldInfo.value=merged;bookPage.value=1}
                await nextTick();
                showToast('世界书已更新，原有条目的开关已保留。','success');
            }catch{showToast(reason,'error')}
            finally{installingBook=false;importingBook.value=false}
        }

        const toWorldInfoExportEntry = (entry) => {
            const normalized = normalizeWorldInfoEntry(entry);
            return cardUtils.toWorldInfoExportEntry(normalized);
        };

        const getCombinedWorldInfo = (char) => {
            const characterEntries = Array.isArray(char.worldInfo)
                ? JSON.parse(JSON.stringify(char.worldInfo))
                    .map(entry => normalizeWorldInfoEntry({ ...entry, scope: 'character' }))
                    .filter(entry => entry.scope !== 'global')
                : [];
            return [
                ...JSON.parse(JSON.stringify(globalWorldInfo.value))
                    .map(entry => normalizeWorldInfoEntry({ ...entry, scope: 'global' })),
                ...characterEntries
            ];
        };

        const applyCharacterScopedResources = (char) => {
            worldInfo.value = getCombinedWorldInfo(char);
            combineRegexScriptsForCharacter(char);
        };

        const syncWorldInfoToCurrentCharacter = () => {
            const char = characters.value[currentCharacterIndex.value];
            if (char) char.worldInfo = worldInfo.value.filter(e=>e.scope!=='global').map(normalizeWorldInfoEntry);
        };

        const parseWorldInfoKeysText = cardUtils.parseWorldInfoKeysText;

        const setWorldInfoKeysText = (keys = []) => {
            worldInfoKeysText.value = (Array.isArray(keys) ? keys : [])
                .map(key => String(key || '').trim())
                .filter(Boolean)
                .join(', ');
        };

        const updateEditingWorldInfoKeys = (text) => {
            worldInfoKeysText.value = String(text || '');
            editingWorldInfo.data.keys = parseWorldInfoKeysText(worldInfoKeysText.value, editingWorldInfo.data.useRegex);
        };

        const importCharacterData = async (rawData, avatarUrl, { askImageGeneration = true, activate = true } = {}) => {
            const imported = cardUtils.parseImportedCharacterCard(rawData);
            const char = {
                name: imported.name,
                description: imported.description,
                first_mes: imported.first_mes,
                avatar: avatarUrl || defaultAvatar,
                personality: imported.personality,
                creator_notes: imported.creator_notes,
                worldInfo: imported.worldInfoEntries
                    .map(entry => normalizeWorldInfoEntry({ ...entry, scope: 'character' }))
                    .filter(entry => entry.scope !== 'global'),
                regexScripts: imported.regexScripts
                    .map(script => cardUtils.normalizeImportedRegexScript(
                        { ...script, scope: 'character' },
                        { fallbackScope: 'character', systemNames: systemRegexNames }
                    ))
                    .filter(script => script.scope !== 'global'),
                uiTemplates: imported.uiTemplates.map(template => normalizeUiTemplate({
                    ...sanitizeUiTemplateImportEntry(template),
                    id: generateUUID(),
                    scope: 'character'
                })),
                recentGenerationTimes: [],
                uuid: generateUUID(),
                createdAt: Date.now()
            };

            characters.value.push(char);
            try {
                await saveCharactersNow();
            } catch (error) {
                const index = characters.value.findIndex(item => item.uuid === char.uuid);
                if (index >= 0) characters.value.splice(index, 1);
                throw error;
            }

            if (!activate) return char;
            showAddCharacterMenu.value = false;
            if (currentView.value === 'characters' && useCharacterDeck.value) {
                characterSearchQuery.value = '';
                await nextTick();
                await characterDeck.value?.revealImportedCard(char.uuid);
            }
            const newCharacterIndex = characters.value.findIndex(item => item.uuid === char.uuid);
            await selectCharacter(newCharacterIndex, askImageGeneration);
            return char;
        };

        const importCharacter = (event) => {
            const file = event.target.files[0];
            if (!file) return;

            showAddCharacterMenu.value = false;

            // Reset file input
            event.target.value = '';

            if (file.name.toLowerCase().endsWith('.jsonl')) {
                const token = boundChat;
                const current = () => ownsChat(token) && !clearingChat && !storyBranchSwitching.value &&
                    switchingCharacterIndex.value === -1;
                const reader = new FileReader();
                reader.onload = async (e) => {
                    try {
                        const records = String(e.target.result || '')
                            .split(/\r?\n/)
                            .filter(line => line.trim())
                            .map(line => JSON.parse(line));
                        if (!records.length) throw new Error('文件中没有有效的聊天记录');
                        if (currentCharacterIndex.value < 0) {
                            showToast('请先选择一个角色才能导入聊天记录', 'warning');
                            return;
                        }

                        const char = currentCharacter.value;
                        if (!char?.uuid || !current()) throw new Error('会话已切换，请重新选择文件');

                        if (records[0]?.type === STORY_BRANCH_CHAT_EXPORT_TYPE) {
                            const manifest = records[0];
                            if (Number(manifest.version) !== STORY_BRANCH_CHAT_EXPORT_VERSION) {
                                throw new Error(`不支持的分支聊天版本：${manifest.version}`);
                            }
                            if (!Array.isArray(manifest.branches) || !manifest.branches.length) {
                                throw new Error('文件中没有分支信息');
                            }

                            const chatByBranch = new Map();
                            records.slice(1).forEach(record => {
                                const branchId = String(record?.branchId || '').trim();
                                if (!branchId || !Array.isArray(record?.messages)) {
                                    throw new Error('分支聊天数据不完整');
                                }
                                if (record.messages.some(message => !message || typeof message !== 'object' || Array.isArray(message))) {
                                    throw new Error(`分支“${branchId}”包含无效消息`);
                                }
                                if (chatByBranch.has(branchId)) throw new Error(`分支“${branchId}”重复`);
                                chatByBranch.set(branchId, cloneForStorage(record.messages));
                            });

                            const importedBranches = normalizeStoryBranches(char, { branches: manifest.branches });
                            importedBranches.forEach(branch => {
                                if (!chatByBranch.has(branch.id)) throw new Error(`缺少分支“${branch.name}”的聊天记录`);
                                const messages = chatByBranch.get(branch.id);
                                branch.floorCount = postprocessChatHistory(messages, { includeSystem: false }).length;
                                branch.messageCount = messages.filter(message => ['user', 'assistant'].includes(message.role)).length;
                                branch.wordCount = getConversationBodyLength(messages);
                            });
                            const importedIds = new Set(importedBranches.map(branch => branch.id));
                            if ([...chatByBranch.keys()].some(branchId => !importedIds.has(branchId))) {
                                throw new Error('聊天记录中包含未知分支');
                            }
                            const importedActiveId = importedIds.has(String(manifest.activeBranchId))
                                ? String(manifest.activeBranchId)
                                : STORY_BRANCH_MAIN_ID;

                            if (!await stopCurrentCharacterWork()) return;
                            if (!getMainDb()) await initDB();
                            const memory = await readCharacterMemories(getStoryBranchScopeId(char.uuid, importedActiveId));
                            if (!current() || importedBranches.some(b => b.id.includes('__branch__')))
                                throw Error('分支归属无法核对');
                            await RPHubStorage.commitImportedBranches(char.uuid, {
                                version: 1, activeBranchId: importedActiveId, branches: cloneForStorage(importedBranches)
                            }, importedBranches.map(branch => ({
                                scope: getStoryBranchScopeId(char.uuid, branch.id), rows: chatByBranch.get(branch.id)
                            })), current);
                            if (!current()) return;

                            _isApplyingCharacterScopedData = true;
                            storyBranches.value = importedBranches;
                            activeStoryBranchId.value = importedActiveId;
                            selectedStoryBranchId.value = importedActiveId;
                            resetChatRenderWindow();
                            const activeChat = chatByBranch.get(importedActiveId);
                            chatHistory.value = activeChat.length
                                ? prepareLoadedChatHistoryForDisplay(activeChat)
                                : createInitialChatHistory(char);
                            classicMemories.value = memory.summaryMemories;
                            _classicMemoriesLoaded = true;
                            bindLoadedChat();
                            loadGlobalUiTemplateRuntimeForCharacter(char);
                            clearStoryBranchTransientContext();
                            finishApplyingCharacterScopedData();
                            currentView.value = 'chat';
                            await scrollChatToBottom();

                            const messageCount = [...chatByBranch.values()].reduce((sum, messages) => sum + messages.length, 0);
                            showToast(`成功导入 ${importedBranches.length} 个分支，共 ${messageCount} 条聊天记录`, 'success');
                            return;
                        }

                        if (records.some(message => !message || typeof message !== 'object' || Array.isArray(message))) {
                            throw new Error('聊天记录包含无效消息');
                        }
                        const importedChat = cloneForStorage(records);
                        if (!await stopCurrentCharacterWork()) return;
                        _isApplyingCharacterScopedData = true;
                        await setScopedStoredValue('chat', token.scope, importedChat, { clone: false, current });
                        if (!current()) { _isApplyingCharacterScopedData = false; return; }
                        chatHistory.value = prepareLoadedChatHistoryForDisplay(importedChat);
                        bindLoadedChat();
                        if (currentStoryBranch.value?.storyBoundary) delete currentStoryBranch.value.storyBoundary;
                        updateCurrentStoryBranchSummary();
                        await saveStoryBranchesForCharacter(char,{resetWorld:activeStoryBranchId.value});
                        finishApplyingCharacterScopedData();
                        showToast(`成功为 ${char.name} 导入 ${importedChat.length} 条聊天记录`, 'success');
                    } catch (err) {
                        _isApplyingCharacterScopedData = false;
                        console.error('Chat import error:', err);
                        showToast('聊天记录解析失败: ' + err.message, 'error');
                    }
                };
                reader.readAsText(file);
            } else if (file.type === 'application/json' || file.name.toLowerCase().endsWith('.json')) {
                const reader = new FileReader();
                reader.onload = async (e) => {
                    try {
                        const data = JSON.parse(e.target.result);
                        await importCharacterData(data, null);
                    } catch (err) {
                        showToast('JSON解析失败: ' + err.message, 'error');
                    }
                };
                reader.readAsText(file);
            } else if (file.type === 'image/png' || file.name.endsWith('.png')) {
                const reader = new FileReader();
                reader.onload = async (e) => {
                    try {
                        const buffer = e.target.result;
                        const { data } = cardUtils.parsePngCharacterData(buffer);
                        const blob = new Blob([buffer], { type: 'image/png' });
                        const avatarUrl = await cardUtils.blobToDataUrl(blob);
                        await importCharacterData(data, avatarUrl);
                    } catch (err) {
                        if (err.chunks) console.warn("Available chunks:", Object.keys(err.chunks));
                        console.error(err);
                        showToast('PNG解析失败: ' + err.message, 'error');
                    }
                };
                reader.readAsArrayBuffer(file);
            } else {
                showToast('不支持的文件格式', 'error');
            }
        };

        const buildCharacterExportData = (char) => cardUtils.buildCharacterCardData(char, {
            worldInfoMapper: (entry) => toWorldInfoExportEntry({ ...entry, scope: 'character' }),
            uiTemplateMapper: (template) => toUiTemplateExportEntry({ ...template, scope: 'character' }),
            regexScriptMapper: (script) => toRegexExportEntry({ ...script, scope: 'character' }, 'character')
        });

        const exportCharacterJson = (index) => {
            const char = characters.value[index];
            if (!char) return;

            try {
                const v2Data = buildCharacterExportData(char);
                const blob = new Blob([JSON.stringify(v2Data, null, 2)], { type: 'application/json' });
                cardUtils.downloadBlob(blob, (char.name || 'character') + '.json');
                showToast('角色卡 JSON 导出成功', 'success');
            } catch (e) {
                console.error('JSON export error:', e);
                showToast('JSON 导出失败: ' + e.message, 'error');
            }
        };

        const exportCharacterChat = async (index) => {
            const char = characters.value[index];
            if (!char) return;

            try {
                if (!getMainDb()) await initDB();
                const isCurrentCharacter = currentCharacterIndex.value === index;
                if (isCurrentCharacter) await flushPendingChatHistorySave();
                const savedBranches = char.uuid ? await getScopedStoredValue('branches', char.uuid) : null;
                const branches = isCurrentCharacter
                    ? cloneForStorage(storyBranches.value)
                    : normalizeStoryBranches(char, savedBranches);
                const activeBranchId = isCurrentCharacter
                    ? activeStoryBranchId.value
                    : String(savedBranches?.activeBranchId || STORY_BRANCH_MAIN_ID);

                const branchChats = await Promise.all(branches.map(async branch => {
                    let messages;
                    if (isCurrentCharacter && branch.id === activeStoryBranchId.value) {
                        messages = cloneForStorage(chatHistory.value);
                    } else if (char.uuid) {
                        messages = await getScopedStoredValue('chat', getStoryBranchScopeId(char.uuid, branch.id));
                    }
                    return {
                        branchId: branch.id,
                        messages: Array.isArray(messages) ? cloneForStorage(messages) : []
                    };
                }));
                const totalMessages = branchChats.reduce((sum, branch) => sum + branch.messages.length, 0);
                if (!totalMessages) {
                    showToast('当前角色没有可导出的聊天记录', 'warning');
                    return;
                }

                const chatByBranch = new Map(branchChats.map(branch => [branch.branchId, branch.messages]));
                const branchMetadata = branches.map(branch => {
                    const messages = chatByBranch.get(branch.id);
                    return {
                        ...branch,
                        floorCount: postprocessChatHistory(messages, { includeSystem: false }).length,
                        messageCount: messages.filter(message => ['user', 'assistant'].includes(message?.role)).length,
                        wordCount: getConversationBodyLength(messages)
                    };
                });
                const manifest = {
                    type: STORY_BRANCH_CHAT_EXPORT_TYPE,
                    version: STORY_BRANCH_CHAT_EXPORT_VERSION,
                    characterName: char.name || '',
                    exportedAt: new Date().toISOString(),
                    activeBranchId: branchMetadata.some(branch => branch.id === activeBranchId)
                        ? activeBranchId
                        : STORY_BRANCH_MAIN_ID,
                    branches: branchMetadata
                };
                const chatLines = [manifest, ...branchChats].map(record => JSON.stringify(record)).join('\n');
                const chatBlob = new Blob([chatLines], { type: 'application/x-ndjson;charset=utf-8' });
                cardUtils.downloadBlob(chatBlob, (char.name || 'character') + '_全部分支_chat.jsonl');
                showToast(`已导出 ${branches.length} 个分支，共 ${totalMessages} 条聊天记录`, 'success');
            } catch (chatExpError) {
                console.error('Chat export error:', chatExpError);
                showToast('聊天记录导出失败: ' + chatExpError.message, 'error');
            }
        };

        const exportCharacterPng = async (index) => {
            const char = characters.value[index];
            if (!char) return;

            try {
                const v2Data = buildCharacterExportData(char);
                const pngBytes = await cardUtils.imageUrlToPngBytes(char.avatar, { crossOrigin: "Anonymous" });
                const finalPng = cardUtils.injectPngTextChunk(
                    pngBytes,
                    'chara',
                    cardUtils.encodeBase64Utf8(JSON.stringify(v2Data))
                );
                cardUtils.downloadBlob(new Blob([finalPng], { type: 'image/png' }), (char.name || 'character') + '.png');
                showToast('角色卡 PNG 导出成功', 'success');
            } catch (e) {
                console.error('PNG export error:', e);
                showToast('PNG 导出失败: ' + e.message, 'error');
            }
        };

        // Preset Management
        const createPreset = () => {
            editingPreset.id = undefined;
            editingPreset.data = { name: 'New Preset', content: '', enabled: false, role: 'system' };
            showPresetEditor.value = true;
        };

        const editPreset = (index) => {
            editingPreset.id = index;
            editingPreset.data = normalizePreset(JSON.parse(JSON.stringify(presets.value[index])));
            showPresetEditor.value = true;
        };

        const savePreset = () => {
            const normalizedPreset = normalizePreset(editingPreset.data);
            if (editingPreset.id !== undefined) {
                presets.value[editingPreset.id] = normalizedPreset;
            } else {
                presets.value.push(normalizedPreset);
            }
            showPresetEditor.value = false;
        };

        const deletePreset = (index) => {
            confirmAction('确定要删除这个预设吗？此操作无法撤销。', () => {
                presets.value.splice(index, 1);
                showToast('预设已删除', 'success');
            });
        };

        // Expose triggerSlash for character cards (Defined early)
        window.triggerSlash = async (text) => {
            const command = String(text || '').trim();
            if (!command) return;

            if (isConversationBusy.value) {
                showToast('正在生成中，请稍后...', 'warning');
                return;
            }

            pendingCardInteraction.value = command;
            await nextTick();
            inputBox.value?.focus();
        };

        // Lifecycle
        let cottageController = null;
        const startupChatReady = ref(false);
        watch([startupChatReady,()=>currentCharacter.value?.uuid,activeStoryBranchId,currentView],()=>{
            calendarDecisionCards.value=new Map();
            refreshVisibleCalendar();
        });
        onMounted(()=>window.addEventListener('focus',refreshVisibleCalendar));
        onBeforeUnmount(()=>window.removeEventListener('focus',refreshVisibleCalendar));
        const residenceRevision = () => [currentCharacter.value?.uuid,activeStoryBranchId.value,chatHistory.value.length,chatHistory.value.at(-1)?.id].join('|');
        const finishStartupChat = () => {
            if (startupChatReady.value) return;
            startupChatReady.value = true;
            nextTick(() => {
                performance.mark('rphub-chat-startup-ready');
                document.dispatchEvent(new Event('rphub-chat-startup-ready'));
            });
        };
        const initializeApp = async () => {
            cottageController = window.RPHubCottage?.mount(document.querySelector('#app .cottage-room'));
            document.addEventListener('fullscreenchange', syncChatFullscreenState);
            document.addEventListener('webkitfullscreenchange', syncChatFullscreenState);

            await loadData();

            updateModalRef.value?.check(); // 必须在 loadData 之后检查，否则同步存储尚未加载

            // Check for default username
            if (user.name === '请前往设置自定义你的名称') {
                tempUserSetup.name = '';
                tempUserSetup.description = user.description;
                tempUserSetup.person = user.person || 'second';
                showUserSetupModal.value = true;
            }

            // User temperature and selected slot were restored by loadData().

            // --- Enforce Defaults ---

            // 1. Enforce Default Preset (破限)
            const builtinPresetDefaults = BUILTIN_CORE_PRESETS;
            const defaultPresetName = builtinPresetDefaults[0].name;
            const builtinPresetNameSet = new Set(builtinPresetDefaults.map(preset => preset.name));
            const existingBuiltinPresetMap = new Map();

            presets.value.forEach((preset) => {
                if (!preset || !builtinPresetNameSet.has(preset.name) || existingBuiltinPresetMap.has(preset.name)) {
                    return;
                }
                existingBuiltinPresetMap.set(preset.name, normalizePreset(preset));
            });

            const existingDefaultPreset = existingBuiltinPresetMap.get(defaultPresetName);
            const fallbackBuiltinEnabled = existingDefaultPreset ? existingDefaultPreset.enabled !== false : true;
            const orderedBuiltinPresets = builtinPresetDefaults.map((preset) => {
                const existingPresetData = existingBuiltinPresetMap.get(preset.name);
                return normalizePreset({
                    ...existingPresetData,
                    name: preset.name,
                    role: preset.role,
                    content: preset.content,
                    enabled: existingPresetData ? existingPresetData.enabled !== false : fallbackBuiltinEnabled
                });
            });

            presets.value = [
                ...orderedBuiltinPresets,
                ...presets.value.filter(preset => preset && !builtinPresetNameSet.has(preset.name))
            ];
            // 1.6 Enforce Default Preset (防抢话)
            syncBuiltinPreset(BUILTIN_PRESETS.antiRobbery);

            // 1.6.1 Enforce Default Preset (防神化)
            syncBuiltinPreset(BUILTIN_PRESETS.antiDeification);
            // 1.7 Enforce Default Preset (防重复)
            syncBuiltinPreset(BUILTIN_PRESETS.antiRepeat);

            // 1.7.2 Enforce Default Preset (人格内核)
            syncBuiltinPreset(BUILTIN_PRESETS.personalityCore);

            // 1.7.3 Enforce Default Preset (去User中心化)
            syncBuiltinPreset(BUILTIN_PRESETS.deUserCentric);

            // 1.7.5 Enforce Default Preset (文风（抗八股）)
            syncBuiltinPreset(BUILTIN_PRESETS.writingStyle);
            syncBuiltinPreset(BUILTIN_PRESETS.storyPanels);
            syncBuiltinPreset(BUILTIN_PRESETS.lifelike);

            // 1.7.5.1 固定 NSFW增强在文风预设之后
            syncBuiltinPreset(BUILTIN_PRESETS.nsfw);

            // 1.7.6 Enforce Default Preset (时间戳)
            syncBuiltinPreset(BUILTIN_PRESETS.timestamp);

            // 1.8 Enforce Default Preset (第二人称)
            syncBuiltinPreset({
                ...BUILTIN_PRESETS.secondPerson,
                enabled: user.person !== 'third',
                syncEnabled: true
            });

            // 1.7 Enforce Default Preset (第三人称)
            syncBuiltinPreset({
                ...BUILTIN_PRESETS.thirdPerson,
                enabled: user.person === 'third',
                syncEnabled: true
            });

            // 1.9 Enforce Default Preset (禁止规则)
            syncBuiltinPreset(BUILTIN_PRESETS.prohibited);

            // 1.10 Enforce Default Preset (COT)
            const cotPresetName = 'COT';
            const syncDynamicPresetContent = () => {
                const useThinkingOpening = usesThinkingCotTag(settings.model);
                const uiTemplateAnalysisEnabled = isUiTemplateAnalysisEnabled();
                const cotPresetContent = buildCotPresetContent({
                    memoryEnabled: memorySettings.enabled,
                    uiTemplateAnalysisEnabled,
                    storyPanelsEnabled: isStoryPanelsEnabled.value,
                    useThinkingOpening
                });
                let existingCotPreset = presets.value.find(p => p.name === cotPresetName);
                if (!existingCotPreset) {
                    presets.value.push({
                        name: cotPresetName,
                        content: cotPresetContent,
                        enabled: true
                    });
                    existingCotPreset = presets.value.find(p => p.name === cotPresetName);
                } else if (existingCotPreset.content !== cotPresetContent) {
                    existingCotPreset.content = cotPresetContent;
                }

                const prefillEnabled = isPresetEnabled(existingCotPreset);
                BUILTIN_CORE_PRESETS.forEach(preset => {
                    const prefillPhase = preset.name === '破限预注入 · AI 1' ? 1
                        : preset.name === '破限预注入 · AI 2' ? 2
                            : 0;
                    if (!prefillPhase) return;
                    const existingPreset = presets.value.find(item => item.name === preset.name);
                    if (!existingPreset) return;
                    existingPreset.content = buildCotPresetContent({
                        memoryEnabled: memorySettings.enabled,
                        uiTemplateAnalysisEnabled,
                        useThinkingOpening,
                        prefillPhase,
                        prefillEnabled,
                        prefillBaseContent: preset.content
                    });
                });
            };
            syncDynamicPresetContent();
            watch([
                () => memorySettings.enabled,
                () => settings.uiTemplateEnabled,
                () => settings.uiTemplateMainModelAnalysis,
                () => activeUiTemplates.value.length,
                isStoryPanelsEnabled,
                () => settings.model,
                isTruncationEnabled,
                () => presets.value.find(preset => preset.name === cotPresetName)?.enabled
            ], syncDynamicPresetContent);
            removeLegacyUserRegex();

            // No general-purpose save while restoring. Use exactly one role selection
            // path even for the first launch after importing a backup without last_active_char.
            if (characters.value.length) {
                const selected = lastActiveCharacterId.value ?? 0;
                if (!/^(0|[1-9]\d*)$/.test(String(selected)) || !['string','number'].includes(typeof selected))
                    throw Error('上次的角色编号无法核对');
                const index = Number(selected);
                const char = characters.value[index];
                if (!char) throw Error('上次的角色已无法核对');
                _isApplyingCharacterScopedData = true;
                currentCharacterIndex.value = index;
                resetChatRenderWindow();
                await loadStoryBranchesForCharacter(char);
                const scope = getStoryBranchScopeId(char.uuid);
                const [rows, memory] = await Promise.all([
                    loadStoredChatHistory(char, index, scope), readCharacterMemories(scope)
                ]);
                chatHistory.value = rows;
                classicMemories.value = memory.summaryMemories;
                _classicMemoriesLoaded = true;
                bindLoadedChat();
                // The resident return is consumed when readiness changes. Preserve its scroll decision first.
                const returning = window.RPHubResidenceReturn;
                if (returning?.revision === residenceRevision() && Number.isSafeInteger(returning.renderLimit)) {
                    chatRenderLimit.value = Math.max(CHAT_RENDER_INITIAL_LIMIT, Math.min(returning.renderLimit, chatHistory.value.length));
                }
                const resumeChatPosition = returning?.current?.view === 'chat' &&
                    returning.revision === residenceRevision() && returning.current.scroll?.some(s => s.kind === 'chat');
                loadGlobalUiTemplateRuntimeForCharacter(char);

                // Load Char Specifics
                applyCharacterScopedResources(char);
                finishApplyingCharacterScopedData();

                if (char.recentGenerationTimes) recentGenerationTimes.value = JSON.parse(JSON.stringify(char.recentGenerationTimes));
                else recentGenerationTimes.value = [];


                // Enforce special rules (Nai画图正则 & 自动生图)
                enforceSpecialRules();

                // Sync image style rules
                if (isAutoImageGenEnabled.value) {
                    updateImageGenRegexState({ enableRegex: true });
                }

                if (!resumeChatPosition) await scrollChatToBottom();
            }
            // Drain Vue's pre/post watchers while writes are still locked.
            await nextTick();
            await RPHubStorage.finishStartup(migration.original, migration.owners);
            migration.original = null;
            _initComplete = true;
            document.getElementById('app').inert = false;
            finishStartupChat();
            if (currentCharacter.value && globalThis.ChantLab?.enabled) document.dispatchEvent(new Event('shore-classic-ready'));
            outdoorService.select(settings.weatherCity);
            resumeWeather();
            document.addEventListener('visibilitychange',resumeWeather);
            fetchQuota();

            try {
                Object.assign(proactiveSettings, RPHubProactive.normalize(JSON.parse(localStorage.getItem(proactiveConfigKey) || '{}')));
            } catch (_) { proactiveSettings.enabled = false; }
            proactiveReady = true;
            document.addEventListener('visibilitychange', handleProactiveVisibility);
            window.addEventListener('pageshow', handleProactivePageShow);
            await checkProactiveOffer();
            fetchModels();

            // Initial Status Check
            checkAllStatuses();

            // --- Mobile Keyboard Adaptation (VisualViewport) ---
            if (window.visualViewport) {
                window.visualViewport.addEventListener('resize', handleMobileViewportResize, { passive: true });
                window.visualViewport.addEventListener('scroll', handleMobileViewportResize, { passive: true });
            }
            window.addEventListener('orientationchange', handleMobileOrientationChange, { passive: true });
            window.addEventListener('resize', handleMobileViewportResize, { passive: true });
            scheduleMobileVisualViewportSync({ force: true });

            // --- 全局点击外部区域收起面板 ---
            document.addEventListener('click', (e) => {
                if (settingsHelpTopic.value
                    && !e.target.closest('.settings-help-trigger')
                    && !e.target.closest('.settings-help-popover')) {
                    settingsHelpTopic.value = '';
                }
                if (showTokenUsageTimeFilter.value && !e.target.closest('.token-usage-time-filter-container')) {
                    showTokenUsageTimeFilter.value = false;
                }
                if (showProfileDropdown.value && !e.target.closest('.profile-dropdown-container')) {
                    showProfileDropdown.value = false;
                }
                if (showApiProviderSelector.value && !e.target.closest('.api-provider-selector-container')) {
                    showApiProviderSelector.value = false;
                }
            });
        };
        onMounted(async () => {
            const root = document.getElementById('app');
            root.inert = true;
            try {
                RPHubStorage.beginStartup();
                await initializeApp();
            }
            catch (error) {
                if (_initComplete) throw error;
                migration.original = null;
                RPHubStorage.abandonStartup?.();
                // Never signal chat readiness on failure. A reload starts with a fresh
                // Vue tree, timers, locks and IDB handles. The backup tool is standalone.
                const dialog = document.createElement('dialog');
                dialog.id = 'shore-read-error';
                dialog.setAttribute('aria-label','资料读取未完成');
                dialog.style.cssText = 'width:min(90vw,22rem);padding:20px;border:0;border-radius:14px;line-height:1.7;color:#484541';
                const reason = error?.name === 'QuotaExceededError' ? '本机空间不足，请先腾出一些空间。' : '资料还没读完整。';
                dialog.textContent = reason + '已暂停保存，请重新读取。仍无法打开时，可前往保险柜检查备份。';
                const reload = document.createElement('button');
                reload.textContent = '重新读取';
                reload.style.cssText = 'display:block;min-height:44px;color:#a65374;font-weight:600';
                reload.onclick = () => location.reload();
                const backup = document.createElement('a');
                backup.href = new URL('full-backup.html',location.href);
                backup.textContent = '前往保险柜';
                backup.style.cssText = 'display:inline-flex;align-items:center;min-height:44px';
                dialog.append(reload,backup);
                dialog.oncancel = event => event.preventDefault();
                document.body.append(dialog);
                dialog.showModal();
            }
        });

        onBeforeUnmount(() => {
            document.removeEventListener('visibilitychange',resumeWeather);
            cottageController?.destroy();
            document.removeEventListener('visibilitychange', handleProactiveVisibility);
            window.removeEventListener('pageshow', handleProactivePageShow);
            activeSortable?.destroy();
            generatedImageObserver?.disconnect();
            generatedImageTasks.clear();
            closeNavigation();
            document.removeEventListener('fullscreenchange', syncChatFullscreenState);
            document.removeEventListener('webkitfullscreenchange', syncChatFullscreenState);
            if (window.visualViewport) {
                window.visualViewport.removeEventListener('resize', handleMobileViewportResize);
                window.visualViewport.removeEventListener('scroll', handleMobileViewportResize);
            }
            window.removeEventListener('orientationchange', handleMobileOrientationChange);
            window.removeEventListener('resize', handleMobileViewportResize);
            if (mobileViewportRaf) cancelAnimationFrame(mobileViewportRaf);
            clearTimeout(mobileKeyboardBlurTimer);
        });
        // 解析并截断生成的包含 HTML UI 的正文，避免闪屏问题
        const processMainContent = (mainText, isGeneratingState) => {
            mainText = stripUiTemplateUpdateBlock(mainText);
            if (!isGeneratingState) return { text: mainText, showSpinner: false };
            const imageStart = cardUtils.findLastUnprotectedMatch(mainText, /image###/gi)?.index ?? -1;
            if (imageStart !== -1) {
                const imageTail = mainText.slice(imageStart + 'image###'.length);
                if (!imageTail.includes('###') && !/[\r\n]/.test(imageTail)) mainText = mainText.slice(0, imageStart);
            }
            // 只暂存未闭合的 UI；完整面板及其后的正文可以继续流式展示。
            const uiTokens = /```[\s\S]*?(?:```|$)|~~~[\s\S]*?(?:~~~|$)|`[^`\r\n]*`|<!--[\s\S]*?(?:-->|$)|<(script|style)\b(?:[^"'<>]|"[^"]*"|'[^']*')*>[\s\S]*?(?:<\/\1\s*>|$)|<!doctype\b[^>]*(?:>|$)|<\/?[a-z][\w:-]*(?:[^"'<>]|"[^"]*(?:"|$)|'[^']*(?:'|$))*(>|$)/gi;
            const openTags = [];
            let pendingStart = -1;
            const waitForUi = index => ({ text: mainText.slice(0, pendingStart < 0 ? index : pendingStart), showSpinner: true });
            for (const match of mainText.matchAll(uiTokens)) {
                const token = match[0];
                const fence = token.startsWith('```') ? '```' : token.startsWith('~~~') ? '~~~' : '';
                if (fence) {
                    const isHtml = /^(?:```|~~~)[ \t]*(?:html|xml|vue)\b|^(?:```|~~~)[^\n]*\n\s*<(?:!doctype|html|head|body|div|span|style|script|table|img)\b/i.test(token);
                    if (isHtml && (token.length < 6 || !token.endsWith(fence))) return waitForUi(match.index);
                    continue;
                }
                if (token.startsWith('`') || token.startsWith('<!--')) continue;
                if (match[1]) {
                    if (!/<\/(?:script|style)\s*>$/i.test(token)) return waitForUi(match.index);
                    continue;
                }
                if (/^<!doctype\b/i.test(token)) {
                    if (pendingStart < 0) pendingStart = match.index;
                    continue;
                }
                const tag = token.match(/^<(\/?)(html|div|script|style)(?=[\s/>]|$)/i);
                if (!tag) continue;
                if (match[2] !== '>') return waitForUi(match.index);
                const name = tag[2].toLowerCase();
                if (!tag[1]) {
                    if (pendingStart < 0) pendingStart = match.index;
                    openTags.push(name);
                } else {
                    const openIndex = openTags.lastIndexOf(name);
                    if (openIndex < 0) continue;
                    openTags.splice(openIndex);
                    if (!openTags.length) pendingStart = -1;
                }
            }
            return pendingStart < 0 ? { text: mainText, showSpinner: false } : waitForUi(pendingStart);
        };

        const switchProfile = (id) => {
            const profile = userProfiles.value.find(p => p.uuid === id);
            if (profile) {
                activeProfileId.value = id;
                Object.assign(user, { preferences: '', ...JSON.parse(JSON.stringify(profile)) });
                saveData();
                showToast(`已切换为人设: ${user.name}`, 'success');
            }
        };

        const createNewProfile = () => {
            const newProfile = {
                uuid: generateUUID(),
                name: '新人设',
                description: '',
                preferences: '',
                avatar: null,
                person: 'second'
            };
            userProfiles.value.push(newProfile);
            switchProfile(newProfile.uuid);
        };



        const deleteProfile = (id) => {
            if (userProfiles.value.length <= 1) {
                showToast('无法删除唯一的人设', 'error');
                return;
            }

            confirmAction('确定要删除此人设吗？此操作不可逆。', () => {
                const index = userProfiles.value.findIndex(p => p.uuid === id);
                if (index !== -1) {
                    userProfiles.value.splice(index, 1);
                    if (activeProfileId.value === id) {
                        switchProfile(userProfiles.value[0].uuid);
                    } else {
                        saveData();
                    }
                    showToast('人设已删除', 'success');
                }
            });
        };

        const activeKeepFloors = computed(() => memorySettings.summaryKeepFloors);
        const keepFloorsSliderMin = SUMMARY_KEEP_FLOORS_MIN;
        const keepFloorsSliderMax = SUMMARY_KEEP_FLOORS_MAX;
        const keepFloorsSlider = computed({
            get: () => memorySettings.summaryKeepFloors,
            set: value => {
                memorySettings.summaryKeepFloors = normalizeKeepFloors(
                    value, SUMMARY_KEEP_FLOORS_MIN, SUMMARY_KEEP_FLOORS_MAX, SUMMARY_KEEP_FLOORS_DEFAULT
                );
            }
        });
        // Deliberately separate from normal summary patrol and Chant snapshot creation.
        const reviewState=ref(null);
        let reviewSession=null;
        const closeRepair=()=>{
            reviewSession?.close();
            reviewSession=null;
            reviewState.value=null;
            document.getElementById('memory-repair')?.close();
        };
        watch([currentView,activeStoryBranchId,storyBranchSwitching,switchingCharacterIndex,
            ()=>currentCharacter.value?.uuid],closeRepair);
        async function showRepair(){
            const dialog=document.getElementById('memory-repair');
            if(!dialog||reviewState.value)return;
            const owner=currentCharacter.value?.uuid,epoch=_classicExtractionEpoch;
            const model=String(memorySettings.classicModel||'').trim(),vector=getMemoryEmbeddingModel(),api=settings.apiUrl;
            const config=JSON.stringify([model,vector,api]);
            const ui=reactive({stage:'start',busy:true,progress:'正在查看本机进度…',text:'',error:'',model,vector,
                confirmed:false,undo:false,rows:[],groups:[]});
            reviewState.value=ui;
            dialog.showModal();
            const guard=()=>{
                if(!owner||reviewState.value!==ui||!dialog.open||currentView.value!=='memory'
                    ||epoch!==_classicExtractionEpoch||owner!==currentCharacter.value?.uuid
                    ||owner!==getCurrentStoryBranchScopeId()||activeStoryBranchId.value!=='main'
                    ||switchingCharacterIndex.value!==-1||storyBranchSwitching.value||!_classicMemoriesLoaded
                    ||isConversationBusy.value||isClassicBatchExtracting.value||retryingClassicMemoryId.value
                    ||_classicSummaryInFlightKeys.size||window.RPHubStorage?.writesArePaused?.()
                    ||localStorage.getItem('rp_hub_full_backup_pending_v1')||settings.apiUrl!==api
                    ||getMemoryEmbeddingModel()!==vector||String(memorySettings.classicModel||'').trim()!==model)
                    throw Error('busy');
            };
            const ctx={owner,model,vector,api,config,guard,db:getMainDb,names:[user.name,currentCharacter.value?.name],
                history:()=>chatHistory.value,memories:()=>classicMemories.value,
                normal:prepareClassicMemoriesForRuntime,turns:h=>buildConversationTurnSnapshot(h).turns,visible:visibleMemoryText,
                canPay(){
                    guard();
                    if(!memorySettings.enabled||memorySettings.mode!==MEMORY_MODE_ENHANCED||!model||!vector||!api||!settings.apiKey)
                        throw Error('settings');
                },
                async complete(messages,signal){
                    guard();
                    const result=await requestTrackedChatCompletion({model,messages,temperature:0.2,stream:false,maxAttempts:1,signal},'summary');
                    const clean=parseCot(result.content||'');
                    return {text:clean.main,finish:result.finishReason,tools:!!result.toolCalls?.length||!!clean.closingTags};
                },
                async embed(texts,signal){
                    guard();
                    const vectors=await requestMemoryEmbeddings(texts,signal,vector,undefined,true);
                    return vectors.map(quantizeEmbeddingForStorage);
                },
                verify(groups,plan){
                    const leaves=getSummarySources(groups);
                    const dims=new Set();
                    for(const {n} of plan){
                        const matches=leaves.filter(m=>Number(m.turn)===n);
                        const m=matches[0];
                        if(matches.length!==1||!canIndexMainlineSummary(m)||!hasCurrentSummaryEmbedding(m))throw Error('index');
                        const vector=getSummaryEmbedding(m);
                        if(!(cosineSimilarity(vector,vector)>0.999))throw Error('vector');
                        dims.add(vector.length);
                    }
                    if(dims.size!==1)throw Error('dimensions');
                    const existing=getSummarySources(classicMemories.value).find(m=>canIndexMainlineSummary(m)&&hasCurrentSummaryEmbedding(m));
                    if(existing&&!dims.has(getSummaryEmbedding(existing).length))throw Error('dimensions');
                },
                reflect(groups){
                    if(currentCharacter.value?.uuid!==owner||owner!==getCurrentStoryBranchScopeId()||activeStoryBranchId.value!=='main')return;
                    const patch=prepareClassicMemoriesForRuntime(groups);
                    classicMemories.value=classicMemories.value.map(m=>patch.find(x=>x.id===m.id)||m);
                }
            };
            try{
                const mod=await import('./dialogue-repair.js?v=review-2');
                guard();
                ui.busy=false;ui.progress='';
                reviewSession=mod.create(ctx,ui);
                await reviewSession.action('open');
            }catch{
                ui.busy=false;ui.progress='';ui.error='暂时打不开，请等主线空闲后联网重试。';
            }
        }
        async function repairAction(task){
            if(task==='remember'){await nextTick();return reviewSession?.remember()}
            if(task==='stop'){reviewSession?.stop();return}
            document.getElementById('memory-repair')?.scrollTo(0,0);
            await reviewSession?.action(task);
            document.getElementById('memory-repair')?.scrollTo(0,0);
        }


        const dialogueReviewOpen = ref(false);
        const oldStats=ref(''), oldStatsStatus=ref(''), attributionStats=ref(false), canCheckRefs=ref(false);
        let statsReader;
        let oldStatsGeneration=0;
        function closeOldStats(){
            oldStatsGeneration++;
            statsReader?.abort();
            document.getElementById('old-summary-stats')?.close();
            oldStats.value='';oldStatsStatus.value='';
        }
        watch([currentView,activeStoryBranchId,storyBranchSwitching,switchingCharacterIndex,()=>currentCharacter.value?.uuid],closeOldStats);
        async function openOldStats(mode){
            const dlg=document.getElementById('old-summary-stats'),owner=currentCharacter.value?.uuid;
            const verify=mode==='verify';
            if(!dlg||dlg.open!==verify||currentView.value!=='memory'||activeStoryBranchId.value!==STORY_BRANCH_MAIN_ID)return;
            if(verify && (!attributionStats.value || !canCheckRefs.value || !oldStats.value || !canReference.value))return;
            canCheckRefs.value=false;
            attributionStats.value=verify||mode==='attribution';
            const gen=++oldStatsGeneration;
            statsReader?.abort();
            statsReader=new AbortController();
            const {signal}=statsReader;
            const ready=()=>owner&&currentCharacter.value?.uuid===owner&&owner===getCurrentStoryBranchScopeId()
                &&activeStoryBranchId.value===STORY_BRANCH_MAIN_ID&&currentView.value==='memory'
                &&switchingCharacterIndex.value===-1&&!storyBranchSwitching.value&&_classicMemoriesLoaded
                &&!isConversationBusy.value&&!isClassicBatchExtracting.value&&!localStorage.getItem('rp_hub_full_backup_pending_v1');
            dialogueReviewOpen.value=false;
            oldStats.value='';oldStatsStatus.value='正在本机核对…';
            if(!verify)dlg.showModal();
            try{
                if(ready()){
                    // Use the stored summary bucket: runtime normalization can omit
                    // old groups. Never load the private main chat for this report.
                    const memories=await new Promise((resolve,reject)=>{
                        const tx=getMainDb().transaction('store','readonly');
                        const q=tx.objectStore('store').get('rp_hub_classic_memories_'+owner);
                        tx.oncomplete=()=>resolve(q.result);
                        tx.onabort=tx.onerror=()=>reject(new Error('read'));
                    });
                    if(gen!==oldStatsGeneration||!dlg.open)return;
                    if(!ready())throw createAbortReason();
                    const args={owner,scope:getCurrentStoryBranchScopeId(),branch:activeStoryBranchId.value,
                        memories,canIndex:canIndexMainlineSummary,current:hasCurrentSummaryEmbedding};
                    const review=window.RPHubDialogueMemoryPreview;
                    if(!attributionStats.value)oldStats.value=review.statistics(args);
                    else {
                        // Metadata only. Opening this report never reads world bodies.
                        // Verifying the saved pointers takes a separate local action.
                        const reader=verify ? await loadWorldRecall() : null;
                        const stillHere=()=>!signal.aborted && gen===oldStatsGeneration && dlg.open &&
                            ready() && (!verify || canReference.value);
                        const verifySource=async ref=>{
                            if(!stillHere())throw createAbortReason();
                            if(!ref?.range)return null;
                            return !!reader.readSpan(ref,await reader.resolve(ref,owner,signal));
                        };
                        const report=await review.attribution({...args,history:chatHistory.value,
                            verify:reader?verifySource:null,signal,
                            onReferences:found=>{if(stillHere()&&!reader)canCheckRefs.value=found;}
                        });
                        if(stillHere())oldStats.value=report;
                    }
                }
            }catch{ /* No content or request logging. */ }
            if(gen===oldStatsGeneration)oldStatsStatus.value=oldStats.value?'':'暂时读不到这条主线的摘要，请等主线空闲再试。';
        }
        async function copyOldStats(){
            const text=oldStats.value;
            if(!text)return;
            try{await navigator.clipboard.writeText(text);if(oldStats.value===text)oldStatsStatus.value='统计结果已复制。';}
            catch{if(oldStats.value===text)oldStatsStatus.value='请长按上方的统计结果，选中后复制。';}
        }
        watch([currentView, activeStoryBranchId, () => currentCharacter.value?.uuid], () => { dialogueReviewOpen.value = false; });
        const dialogueReview = computed(() => {
            if (!dialogueReviewOpen.value || currentView.value !== 'memory' || switchingCharacterIndex.value !== -1
                || storyBranchSwitching.value || !_classicMemoriesLoaded || activeStoryBranchId.value !== STORY_BRANCH_MAIN_ID) return [];
            return window.RPHubDialogueMemoryPreview.scan({
                owner: currentCharacter.value?.uuid, branch: activeStoryBranchId.value, scope: getCurrentStoryBranchScopeId(),
                history: chatHistory.value, turns: buildConversationTurnSnapshot().turns, memories: classicMemories.value,
                visibleText: visibleMemoryText, turnSummary: window.RPHubDialogueMemory.turnSummary
            });
        });
        const classicMemoryPageCount = computed(() => Math.max(1, Math.ceil(classicMemories.value.length / LIST_PAGE_SIZE)));
        watch(classicMemoryPageCount, pageCount => { classicMemoryPage.value = Math.min(classicMemoryPage.value, pageCount); });
        watch(() => currentCharacter.value?.uuid, () => { classicMemoryPage.value = 1; });
        const memoryRows = computed(() => {
            const messagesById = new Map(
                chatHistory.value.filter(message => message?.id).map(message => [message.id, message])
            );
            const currentTurnsByAssistantId = new Map();
            const snapshot = buildConversationTurnSnapshot(chatHistory.value, { includeSystem: false });
            snapshot.turns.forEach(turnInfo => {
                getClassicTurnSourceIds(turnInfo, 'assistant').forEach(id => currentTurnsByAssistantId.set(id, turnInfo.turn));
            });
            // This row describes visible text, not the cost of a future prompt.
            const chars = text => {
                let count=0;
                for(const _ of String(text || ''))count++;
                return count;
            };
            const getLiveLength = (ids, fallback) => {
                const texts = (ids || [])
                    .map(id => messagesById.get(id))
                    .filter(Boolean)
                    .map(message => parseCot(message.content || '').main);
                return texts.length
                    ? texts.reduce((total, text) => total + chars(text), 0)
                    : chars(parseCot(fallback || '').main);
            };
            const sortedMemories = [...classicMemories.value]
                .map(memory => {
                    const sourceMemories = isSecondaryClassicMemory(memory)
                        ? getSecondaryClassicSourceMemories(memory)
                        : [];
                    const userFallback = memory.sourceUserText
                        || sourceMemories.map(item => item.sourceUserText || '').filter(Boolean).join('\n\n');
                    const assistantFallback = memory.sourceAssistantText
                        || sourceMemories.map(item => item.sourceAssistantText || '').filter(Boolean).join('\n\n');
                    const userChars = getLiveLength(memory.sourceUserIds, userFallback);
                    const assistantChars = getLiveLength(memory.sourceAssistantIds, assistantFallback);
                    const summaryChars = chars(memory.summary);
                    const liveTurns = (memory.sourceAssistantIds || [])
                        .map(id => currentTurnsByAssistantId.get(id))
                        .filter(Number.isFinite);
                    const storedRange = getClassicMemoryTurnRange(memory);
                    const displayTurnStart = isSecondaryClassicMemory(memory)
                        ? (liveTurns.length ? Math.min(...liveTurns) : storedRange.start)
                        : (liveTurns[0] || Number(memory.turn) || 1);
                    const displayTurnEnd = isSecondaryClassicMemory(memory)
                        ? (liveTurns.length ? Math.max(...liveTurns) : storedRange.end)
                        : displayTurnStart;
                    return {
                        ...memory,
                        locatableTurns:liveTurns.length?liveTurns:(isSecondaryClassicMemory(memory)?
                            sourceMemories.filter(m=>!m.chantSource).map(m=>Number(m.turn)).filter(n=>n>0):
                            [Number(memory.turn)].filter(n=>n>0)),
                        displayTurn: displayTurnEnd,
                        displayTurnStart,
                        displayTurnEnd,
                        originalChars: userChars + assistantChars,
                        summaryChars
                    };
                })
                .sort((a, b) => (b.displayTurnEnd || 0) - (a.displayTurnEnd || 0));
            return sortedMemories;
        });
        const displayedClassicMemories=computed(()=>memoryRows.value.slice((classicMemoryPage.value-1)*LIST_PAGE_SIZE,classicMemoryPage.value*LIST_PAGE_SIZE));
        const findNumber=ref(''),findMode=ref('page'),findHint=ref(''),matchedId=ref(null);
        function memoryTop(){
            const node=document.querySelector('.memory-browse');
            if(!node)return;
            let container=node.parentElement;
            while(container&&!/(auto|scroll)/.test(getComputedStyle(container).overflowY))container=container.parentElement;
            if(container)container.scrollTop=0;else window.scrollTo(0,0);
        }
        function turnPage(page,id=null){
            classicMemoryPage.value=page;matchedId.value=id;findHint.value='';
            nextTick(()=>document.querySelector(id==null?'.memory-browse':'.memory-item[data-match]')?.scrollIntoView({block:'start'}));
        }
        function seekMemory(){
            const raw=String(findNumber.value).trim(),n=Number(raw);
            if(!/^[0-9]+$/.test(raw)||!Number.isSafeInteger(n)||n<1){findHint.value='请输入大于零的整数。';return}
            if(findMode.value==='page'){
                if(n>classicMemoryPageCount.value){findHint.value='一共 '+classicMemoryPageCount.value+' 页，请换个页码。';return}
                return turnPage(n);
            }
            const i=memoryRows.value.findIndex(m=>{
                if(m.chantSource)return false;
                if(m.locatableTurns.length)return m.locatableTurns.includes(n);
                return Number.isFinite(Number(m.turnStart))&&n>=m.displayTurnStart&&n<=m.displayTurnEnd;
            });
            if(i<0){findHint.value='没有找到这一轮的记忆。';return}
            turnPage(1+Math.floor(i/LIST_PAGE_SIZE),memoryRows.value[i].id);
        }
        const memoryStats = computed(() => ({ activeTotal: classicMemories.value.length }));

        // 点正文里的记忆引用，查看 AI 当时依据的总结记忆；按编号在当前分支的记忆（含已合并的原始总结）里查找。
        // Session-only counts from the chat sender. Keep all prompt text, URLs and source IDs out of this ledger.
        const worldRecallReceipts = ref([]);
        const worldRecallNotice = ref(null);
        let recallSequence = 0;
        let turnExtraTokens = 0;
        const recallProblems = {
            capacity_unknown:'已识别番外。这个模型的通道容量尚未确认，无法确定本次能带入多少剧情。',
            capacity_insufficient:'本次请求剩余空间不足，放不下可用的番外正文。主线资料已保留。',
            not_found:'没有找到与这次提问对应的独有剧情。可以核对世界名称及剧情起点。',
            source_invalid:'这次引用的剧情来源已变动、停用或无法核验。可以到档案柜查看现有原文。',
            ambiguous:'这次提问对应多个平行世界。请使用其中一个世界的完整名称。',
            input_unavailable:'无法确认番外资料应放入本轮哪条输入。已暂停这次回忆，原提问仍保留在聊天中。',
            capacity_rejected:'模型通道拒绝了这次请求的长度。请核对通道为当前模型提供的限额。'
        };
        const recallLimits = ['manual','channel','manual+channel','observed','compat','unknown'];
        const recordWorldReceipt = raw => {
            const statuses = ['full','excerpt',...Object.keys(recallProblems)];
            if (activeStoryBranchId.value !== STORY_BRANCH_MAIN_ID || !statuses.includes(raw.status)) return;
            const count = value => Number.isFinite(value) ? Math.max(0,Math.round(value)) : null;
            const world = storyBranches.value.filter(b=>b.id!==STORY_BRANCH_MAIN_ID).findIndex(b=>b.id===raw.worldId);
            if (raw.turnStart) turnExtraTokens=0;
            const extraTokens = count(raw.extraTokens) ?? 0;
            if (raw.sent) turnExtraTokens+=extraTokens;
            const entry = Object.freeze({
                sequence:++recallSequence,
                stage:['send','regenerate','retry','continuation'].includes(raw.stage) ? raw.stage : 'unknown',
                status:raw.status, world:world<0 ? null : world+1, sent:raw.sent===true,
                baseTokens:count(raw.baseTokens), localTokens:count(raw.localTokens), roomTokens:count(raw.roomTokens), limit:count(raw.limit),
                margin:count(raw.margin), toolReserve:count(raw.toolReserve), outputReserve:count(raw.outputReserve), calibrated:raw.calibrated===true,
                capacitySource:recallLimits.includes(raw.capacitySource) ? raw.capacitySource : 'unknown',
                storyChars:count(raw.storyChars) ?? 0, briefChars:count(raw.briefChars) ?? 0, extraTokens, turnExtraTokens,
                assemblyMs:count(raw.assemblyMs), attempt:count(raw.attempt),
                grep:['absent','empty','hit','error'].includes(raw.grep) ? raw.grep : 'absent',
                grepCounts:Object.freeze({
                    hit:count(raw.grepCounts?.hit) ?? 0, empty:count(raw.grepCounts?.empty) ?? 0, error:count(raw.grepCounts?.error) ?? 0
                })
            });
            worldRecallReceipts.value=[...worldRecallReceipts.value.slice(-31),entry];
            worldRecallNotice.value=recallProblems[entry.status] ? {
                status:entry.status,text:recallProblems[entry.status],capacity:entry.status.startsWith('capacity_')
            } : null;
        };
        const dismissWorldRecallNotice = () => { worldRecallNotice.value=null; };
        watch([() => currentCharacter.value?.uuid,activeStoryBranchId],()=>{
            worldRecallReceipts.value=[]; turnExtraTokens=0; dismissWorldRecallNotice();
        },{flush:'sync'});
        watch(()=>chatHistory.value.at(-1),last=>{
            if (last?.role==='user') dismissWorldRecallNotice();
        },{flush:'sync'});
        const openRecallCapacitySettings = async () => {
            if (isConversationBusy.value) return;
            await openResidenceEntry('models');
            await nextTick();
            const section=document.getElementById('recall-channel-capacity');
            section?.scrollIntoView({block:'center'});
            section?.focus({preventScroll:true});
        };
        const memoryCitationNos = ref([]);
        const worldCitationItems = ref([]);
        let citationRequest = 0;
        const closeMemoryCitation = () => { citationRequest++; memoryCitationNos.value=[]; worldCitationItems.value=[]; };
        watch([() => currentCharacter.value?.uuid,activeStoryBranchId,currentView], closeMemoryCitation);
        const hasWorldCitation = msg => activeStoryBranchId.value === STORY_BRANCH_MAIN_ID && msg?.role === 'assistant'
            && msg?.worldRecallSources?.some(ref => ref?.owner === currentCharacter.value?.uuid);
        const loadWorldCitations = async entries => {
            if (!entries.length || activeStoryBranchId.value !== STORY_BRANCH_MAIN_ID) return;
            const request = citationRequest, owner = currentCharacter.value?.uuid;
            worldCitationItems.value = [{no:'world-loading', turnLabel:'平行世界', summary:'正在核对原文…'}];
            const items = [], seen = new Set(), originals = new Map();
            for (const {ref,label,exact} of entries) {
                if (request !== citationRequest) return;
                if (!ref || ref.owner !== owner) continue;
                const {range, ...sourceRef} = ref;
                const sourceKey = JSON.stringify(sourceRef);
                const key = JSON.stringify([label,sourceKey,exact && range ? [range.anchor,range.start,range.end] : null]);
                if (seen.has(key)) continue;
                seen.add(key);
                try {
                    const api = await loadWorldRecall();
                    if (!originals.has(sourceKey)) originals.set(sourceKey,await api.resolve(ref,owner));
                    const live=originals.get(sourceKey);
                    const original=live.texts.map((text,i)=>live.labels[i]+'：'+text).join('\n\n');
                    const item={no:'world-'+items.length,turnLabel:label+' · '+live.name,position:{ref},summary:original};
                    if (exact) {
                        const excerpt=api.readSpan(ref,live);
                        if (!excerpt) throw Error('来源区间已失效');
                        item.summary=excerpt;
                        item.portion=range.brief?'本次送入的创作要求':'本次送入的剧情正文';
                        if (live.texts.length>1 || excerpt!==live.texts[range.anchor]) item.original=original;
                    }
                    items.push(item);
                } catch {
                    items.push({no:'world-'+items.length, turnLabel:'平行世界来源', summary:'来源已变动、已停用或暂不可核验。'});
                }
            }
            if (request === citationRequest) worldCitationItems.value = items;
        };
        const memoryCitationItems = computed(() => {
            const byNo = new Map(flattenClassicMemories(classicMemories.value).map(memory => [memory.no, memory]));
            return memoryCitationNos.value.map(no => {
                const memory = byNo.get(no);
                if (!memory) return { no, missing: true };
                return {
                    no,
                    position:memory.sourceAssistantIds?.length ? {owner:currentCharacter.value?.uuid,branch:activeStoryBranchId.value,id:memory.sourceAssistantIds[0]} : null,
                    turnLabel: `第 ${memoryCitationLabels.value.get(no)} 轮`,
                    summary: memory.summary
                };
            }).concat(worldCitationItems.value);
        });
        const showMemoryCitation = (nos, refs = [], verified=false, groups) => {
            closeMemoryCitation();
            const numbers = [...new Set(String(nos || '').split(',').map(Number).filter(no => Number.isInteger(no) && no > 0))];
            memoryCitationNos.value = numbers;
            if (activeStoryBranchId.value !== STORY_BRANCH_MAIN_ID) return;
            const entries = verified && Array.isArray(groups) && groups.length>1
                ? groups.flatMap((group,i)=>(group.sources||[]).map(ref=>({ref,label:'回复第 '+(i+1)+' 段参考',exact:true})))
                : refs.map(ref=>({ref,label:verified?'本轮参考':'历史关联来源',exact:verified}));
            if (numbers.length) {
                for (const memory of flattenClassicMemories(classicMemories.value)) {
                    if (!numbers.includes(memory.no)) continue;
                    for (const leaf of [memory,...(memory.sourceMemories || [])]) {
                        for (const ref of leaf.worldRecallSources || []) entries.push({ref,label:'总结关联原文'});
                    }
                }
            }
            return loadWorldCitations(entries);
        };
        const messageMemoryCitationNos = (msg) => {
            if (msg?.role !== 'assistant') return '';
            const text = parseCot(msg.content || '').main;
            return [...new Set([...text.matchAll(/\[M(\d{1,6})\]/g)].map(match => Number(match[1])))].filter(no => no > 0).join(',');
        };
        const openMessageCitations = msg => showMemoryCitation(messageMemoryCitationNos(msg),
            hasWorldCitation(msg) ? msg.worldRecallSources : [],msg?.worldRecallReceiptVersion===1,msg?.worldRecallSourceGroups);
        const openMemoryCitation = (event) => {
            if (settings.showMemoryCitations) showMemoryCitation(event.target.closest?.('.memory-cite, .memory-cite-text')?.dataset.memoryNos);
        };
        // HTML 卡片在 iframe 里渲染，卡片脚本借这里的处理给引用加角标，点击后在这里打开判断依据。
        window.RPHubMemoryCitations = {
            decorate: decorateMemoryCitations,
            open: showMemoryCitation,
            visible: () => settings.showMemoryCitations,
            frameStyle: () => {
                const tone = getComputedStyle(document.documentElement).getPropertyValue('--primary-500').trim() || '99 102 241';
                return `.memory-cite-text{text-decoration:underline dotted rgb(${tone} / .75);text-decoration-thickness:1.5px;text-underline-offset:.3em;cursor:pointer}`
                    + `.memory-cite{display:inline-flex;align-items:center;justify-content:center;min-width:1.4em;height:1.4em;margin:0 .15em;padding:0 .35em;border:0;border-radius:999px;background:rgb(${tone} / .14);color:rgb(${tone});font:700 .75em/1 system-ui,sans-serif;vertical-align:.4em;cursor:pointer}`
                    + (settings.showMemoryCitations ? '' : '.memory-cite,.memory-cite-pending{display:none!important}.memory-cite-text{ text-decoration:none!important;background:transparent!important;cursor:inherit!important}');
            }
        };

        const applyPersonPresetSelection = (person) => {
            user.person = person === 'third' ? 'third' : 'second';
            const secondPersonPreset = presets.value.find(preset => preset.name === '第二人称');
            const thirdPersonPreset = presets.value.find(preset => preset.name === '第三人称');
            if (secondPersonPreset) secondPersonPreset.enabled = user.person === 'second';
            if (thirdPersonPreset) thirdPersonPreset.enabled = user.person === 'third';
        };

        // Presentation-only navigation adapters: all reads/writes remain in the original handlers.
        const residencePanel = ref(null);
        const residenceSelected = ref('main');
        const residenceParent = ref('main');
        const residenceSelectedName = computed(() => storyBranches.value.find(b => b.id === residenceSelected.value)?.name || '平行世界');
        const awayFromBottom=ref(false), locationOrigin=ref(null);
        function measureChatEnd(){
            const e=chatContainer.value;
            awayFromBottom.value=!!e && e.clientHeight>0 && e.scrollHeight-e.clientHeight-e.scrollTop>4;
        }
        async function jumpLatest(){
            await nextTick();
            const e=chatContainer.value;
            if(e){e.scrollTop=e.scrollHeight;measureChatEnd();}
        }
        // Reserve the visible strip above the composer without changing the scroll range.
        // Measuring real previews also covers a wrapped draft, images and the mobile keyboard.
        function layoutLatest(){
            const list=chatContainer.value;
            const composer=inputBox.value?.closest('.input-island');
            if(!list || !composer)return;
            if(!awayFromBottom.value || showChatModelSelector.value){
                list.style.removeProperty('--latest-gutter');
                return;
            }
            const top=composer.getBoundingClientRect().top;
            const previewTop=Array.from(composer.querySelectorAll('[data-composer-preview]'))
                .reduce((min,el)=>Math.min(min,top+el.offsetTop),top);
            composer.style.setProperty('--preview-rise',Math.ceil(top-previewTop)+'px');
            list.style.setProperty('--latest-gutter',Math.max(0,Math.ceil(list.getBoundingClientRect().bottom-previewTop)+44)+'px');
        }
        watch([awayFromBottom,showChatModelSelector,pendingCardInteraction,()=>pendingChatImages.value.length],layoutLatest,{flush:'post'});
        watch(chatContainer,(e,prev,cleanup)=>{
            if(!e){awayFromBottom.value=false;return;}
            const resize=new ResizeObserver(()=>{measureChatEnd();layoutLatest();});
            const composer=inputBox.value?.closest('.input-island');
            if(composer)resize.observe(composer);
            resize.observe(e);
            const end=e.querySelector('.chat-end-marker');
            if(end){
                const observer=new IntersectionObserver(measureChatEnd,{root:e});
                observer.observe(end);cleanup(()=>{observer.disconnect();resize.disconnect();});
            }else cleanup(()=>resize.disconnect());
            measureChatEnd();
        },{flush:'post'});
        const locationDrafts=new Map();
        let originScroll=null;
        watch(()=>currentCharacter.value?.uuid,()=>{locationDrafts.clear();locationOrigin.value=null;});
        watch(currentView,v=>{if(v!=='chat')locationOrigin.value=null;});
        async function enterLocationWorld(id){
            const from=activeStoryBranchId.value,owner=currentCharacter.value?.uuid;
            if(isConversationBusy.value || storyBranchSwitching.value || pendingChatImageReadCount.value){
                showToast('请等待当前操作结束','warning');return false;
            }
            if(!storyBranches.value.some(w=>w.id===id)){showToast('来源世界已失效','warning');return false;}
            const scroll=from!==id && currentView.value==='chat' && chatContainer.value
                ? {top:chatContainer.value.scrollTop,limit:chatRenderLimit.value} : residenceNavigation.savedChatPosition(owner,from);
            if(from!==id)await switchStoryBranch(id,{location:true});
            if(owner!==currentCharacter.value?.uuid || activeStoryBranchId.value!==id)return false;
            currentView.value='chat';await nextTick();
            if(from!==id){locationOrigin.value=from;originScroll=scroll;}
            return true;
        }
        async function locateOriginalChat(position){
            const owner=currentCharacter.value?.uuid;
            const branch=position.result?.source.branch || position.ref?.world || position.branch;
            if(!owner || owner!==(position.result?.source.owner || position.ref?.owner || position.owner))return;
            try{
                let index,anchor;
                const archive=await import('./archive-search.js?v=1214');
                if(position.ref){
                    const live=await (await loadWorldRecall()).resolve(position.ref,owner);
                    const slot=position.ref.range?.anchor ?? live.positions.length-1;
                    index=live.positions[slot];anchor=position.ref.anchors[slot];
                }else if(position.result){
                    const detail=await archive.locate(position.result,'',undefined,0);
                    index=detail.lines.find(line=>line.focus)?.index;anchor=position.result.anchor;
                }
                if(owner!==currentCharacter.value?.uuid || !await enterLocationWorld(branch))return;
                const rows=chatHistory.value;
                if(anchor){
                    if(!rows[index] || archive.worldMessageAnchor(rows,index).signature!==anchor.signature)throw Error();
                }else{
                    index=rows.findIndex(row=>row.id===position.id);
                    if(index<0 || rows.findLastIndex(row=>row.id===position.id)!==index)throw Error();
                }
                closeMemoryCitation();
                chatRenderLimit.value=Math.max(chatRenderLimit.value,rows.length-index);
                await nextTick();await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
                if(owner!==currentCharacter.value?.uuid || branch!==activeStoryBranchId.value)return;
                const target=chatContainer.value?.querySelector('[data-chat-index="'+index+'"]');
                if(!target)throw Error();
                target.scrollIntoView({block:'center',behavior:'instant'});
                measureChatEnd();
            }catch{showToast('原文已变化或暂时无法定位','warning');}
        }
        async function returnLocationWorld(){
            const id=locationOrigin.value;
            const scroll=originScroll;
            if(!id || !await enterLocationWorld(id))return;
            locationOrigin.value=null;originScroll=null;
            if(scroll){
                chatRenderLimit.value=scroll.limit;await nextTick();
                if(chatContainer.value && activeStoryBranchId.value===id)chatContainer.value.scrollTop=scroll.top;
            }
        }
        const enterResidenceBranch = async id => {
            if (isConversationBusy.value) return;
            if(id===activeStoryBranchId.value && await residenceNavigation.resumeCurrentChat())return;
            await switchStoryBranch(id);
            if (activeStoryBranchId.value === id) { residencePanel.value = null; currentView.value = 'chat'; }
        };
        const navigateResidence = view => { residencePanel.value=null; showChatModelSelector.value=false; if(view==='chat' && currentCharacter.value) return enterResidenceBranch('main'); currentView.value=view; };
        const manageResidenceBranch = id => { selectStoryBranchNode(id); residenceSelected.value = id; residencePanel.value = 'branch'; };
        const showResidenceCreate = parent => { if (!currentCharacter.value || isConversationBusy.value) return; residenceParent.value = typeof parent === 'string' ? parent : activeStoryBranchId.value; residencePanel.value = 'create'; };
        const createResidenceBranch = async () => {
            if (isConversationBusy.value) return;
            const count = storyBranches.value.length;
            selectStoryBranchNode(residenceParent.value);
            await createStoryBranch();
            if (storyBranches.value.length > count) { residencePanel.value = null; currentView.value = 'chat'; }
        };
        const renameResidenceBranch = () => { selectStoryBranchNode(residenceSelected.value); residencePanel.value = null; openStoryBranchNameEditor(); };
        const deleteResidenceBranch = () => { selectStoryBranchNode(residenceSelected.value); residencePanel.value = null; deleteSelectedStoryBranch(); };
        const journalRoute = ref({}), restoredJournalShell = ref('');
        function enterJournal(source, day='', entry='', cover=source==='study') {
            journalRoute.value = {source,day,entry,cover};
            if (source==='calendar') shells.shellCalendarDay.value=day;
            currentView.value='fry';
        }
        const openJournalDay = day => enterJournal('calendar',day);
        const openShellJournal = (entry,shellId) => {
            enterJournal('shells','',entry);
            journalRoute.value.shellId=shellId;
        };
        function saveJournalPosition(position) {
            if(currentView.value!=='fry' || activeStoryBranchId.value!=='main')return;
            Object.assign(journalRoute.value, position);
            try {
                history.replaceState({...history.state, journalReading:{
                    ...journalRoute.value,owner:currentCharacter.value?.uuid,shellDate:shells.shellDate.value
                }},'');
            } catch (_) { /* Reading remains available without session history storage. */ }
        }
        const exitJournal = () => {
            const route=journalRoute.value;
            if(route.source==='shells')restoredJournalShell.value=route.shellId||'';
            return residenceNavigation.returnFromJournal(route.source,shells.shellDate.value);
        };
        watch(currentView,(to,from)=>{
            if(from==='fry' && to!=='fry' && history.state?.journalReading){
                const state={...history.state};delete state.journalReading;history.replaceState(state,'');
            }
        });
        watch(startupChatReady,ready=>{
            if(ready)nextTick(()=>document.dispatchEvent(new Event('shore-home-ready')));
        },{immediate:true});
        watch(startupChatReady,ready=>{
            const mark=history.state?.journalReading;
            const returning=window.RPHubResidenceReturn?.current?.view;
            if(!ready || !mark || mark.owner!==currentCharacter.value?.uuid || activeStoryBranchId.value!=='main' ||
                (performance.getEntriesByType('navigation')[0]?.type!=='reload' && returning!=='fry') ||
                !['chat','fry'].includes(currentView.value) || (returning && returning!=='fry') ||
                new URLSearchParams(location.search).has('via') || !['calendar','study','shells'].includes(mark.source))return;
            if(mark.source==='shells'){shells.shellDate.value=mark.shellDate||'';shells.shellCalendarDay.value=mark.shellDate||'';}
            enterJournal(mark.source,mark.day,mark.entry,mark.cover);
            if(mark.source==='shells')journalRoute.value.shellId=mark.shellId;
        });
        // Only the selected message is made available to the letter editor. The box
        // never becomes a chat prompt, a memory source or a background notification.
        const postDue=ref(false),postRequest=ref(null);
        const postToday=()=>calendarClock().display.localMinute.slice(0,10);
        const postAllowed=computed(()=>!!currentCharacter.value?.uuid && startupChatReady.value &&
            activeStoryBranchId.value==='main' && getCurrentStoryBranchScopeId()===currentCharacter.value.uuid &&
            !storyBranchSwitching.value && switchingCharacterIndex.value===-1);
        let postTimer,postSeq=0;
        function refreshPostDot(){
            clearTimeout(postTimer);
            const n=++postSeq;
            if(!postAllowed.value || currentView.value!=='study'){postDue.value=false;return}
            const owner=currentCharacter.value.uuid;
            LemuriaPost.list(getMainDb(),owner).then(({items})=>{
                if(n===postSeq)postDue.value=items.some(a=>!a.draft&&a.due&&LemuriaPost.state(a,postToday())==='ready');
            }).catch(()=>{if(n===postSeq)postDue.value=false});
            postTimer=setTimeout(refreshPostDot,60000-Date.now()%60000);
        }
        watch([postAllowed,currentView,()=>currentCharacter.value?.uuid],()=>{
            postDue.value=false;
            if(currentView.value!=='post')postRequest.value=null;
            refreshPostDot();
        },{flush:'sync'});
        onMounted(()=>{
            document.addEventListener('visibilitychange',refreshPostDot);
            window.addEventListener('pageshow',refreshPostDot);
        });
        onBeforeUnmount(()=>{
            clearTimeout(postTimer);postSeq++;
            document.removeEventListener('visibilitychange',refreshPostDot);
            window.removeEventListener('pageshow',refreshPostDot);
        });
        const postSafe=()=>postAllowed.value && ownsChat(boundChat) && !clearingChat &&
            !RPHubStorage.writesArePaused() && !localStorage.getItem('rp_hub_full_backup_pending_v1');
        const postSource=(s)=>{
            const rows=chatHistory.value;
            if(!postSafe() || s.owner!==currentCharacter.value.uuid || s.branch!=='main'|| s.world!=='main')return;
            const i=rows.findIndex(m=>LemuriaPost.match(m,s)),m=rows[i];
            if(i<0 || rows.some((r,j)=>j!==i&&LemuriaPost.match(r,s)) || !sourceValid(m,i,s.owner) ||
                m.isEditing_Message || isConversationBusy.value)return;
            return {i,m};
        };
        async function postFromChat(m,i){
            const owner=currentCharacter.value?.uuid;
            const ok=()=>currentView.value==='chat' && postSafe() && sourceValid(m,i,owner) &&
                !m.isEditing_Message && !isConversationBusy.value;
            try{
                if(!ok())throw Error('请等消息完整保存后，从原主线收录。');
                if(m.id==null || String(m.id)===''){
                    m.id=generateUUID();
                    if(!await saveChatHistoryNow())throw Error('原信编号未存好，请先核对聊天保存状态。');
                }
                const s={owner,branch:'main',world:'main',id:String(m.id),role:manualAuthor(m)};
                const original=m.content;
                const version=await sourceFingerprint(original);
                if(!ok()||postSource(s)?.m!==m||original!==m.content)throw Error('原消息已变化或编号重复，请重新选择。');
                postRequest.value={...s,version};
                currentView.value='post';
            }catch(e){showToast(manualFeedback(e),'warning')}
        }
        const postBridge={
            db:getMainDb,today:postToday,
            live:owner=>currentView.value==='post' && postSafe() && currentCharacter.value.uuid===owner,
            operator:()=>user.name||'我',
            async source(s,verifySaved=false){
                const row=postSource(s);
                if(!row)throw Error('找不到唯一的原主线消息，请回到聊天核对。');
                const raw=row.m.content;
                if(verifySaved){
                    // Only at final confirmation. Never collect from an unsaved edit.
                    const rows=await getScopedStoredValue('chat',s.owner);
                    const matches=Array.isArray(rows)?rows.filter(r=>LemuriaPost.match(r,s)):[];
                    if(matches.length!==1 || matches[0].content!==raw || !journalRowOwned(matches[0]))
                        throw Error('还没能核对已保存的原消息。请先确认主线已保存，再回来收录。');
                }
                const version=await sourceFingerprint(raw);
                const current=()=>postSource(s)?.m===row.m && row.m.content===raw;
                if(!current())throw Error('这条消息已变化，请重新选择。');
                const text=s.role==='user'?raw:stripUiTemplateUpdateBlock(parseCot(raw).main);
                return {version,current,text:text.replace(/\r\n?/g,'\n'),
                    reader:s.role==='user'?user.name:currentCharacter.value.name};
            },
            async locate(s){
                const row=postSource(s);
                if(!row||!await enterLocationWorld('main'))throw Error('没有找到可定位的原消息。');
                if(postSource(s)?.m!==row.m)return;
                chatRenderLimit.value=Math.max(chatRenderLimit.value,chatHistory.value.length-row.i);
                await nextTick();await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
                if(postSource(s)?.m!==row.m)return;
                const el=document.querySelector('[data-chat-index="'+row.i+'"]');
                el?.scrollIntoView({block:'center',behavior:'instant'});
                el?.classList.add('shell-location');setTimeout(()=>el?.classList.remove('shell-location'),1600);
            }
        };

        const openResidenceEntry = async key => {
            if (key === 'session') { residencePanel.value = 'session'; return; }
            if(key==='post' && !postSafe()){showToast('请等原主线打开后，再从书房进入信箱。','warning');return;}
            if(key==='shells'){restoredJournalShell.value='';shells.openShells();return;}
            if(key==='fry'){enterJournal('study');return;}
            if(key==='calendar')shells.shellCalendarDay.value='';
            if(key==='maintenance')return leaveForResidenceMaintenance();
            currentView.value=key;
        };

        const shells=window.useShoreShells({
            owner:computed(()=>currentCharacter.value?.uuid),world:activeStoryBranchId,history:chatHistory,
            branchNames:storyBranches,user,character:currentCharacter,ready:startupChatReady,db:getMainDb,
            zone:()=>calendarClock().display.zone,render:m=>renderMarkdown(processMainContent(parseCot(m.content).main,false).text,m.role),
            jobUrl:card=>{
                const img=card.querySelector('img');
                if(card.dataset.shellStored && img?.src.startsWith('data:image/'))return {url:img.src};
                const task=[...generatedImageTasks.values()].find(t=>t.cards.has(card) && t.job?.status==='done');
                if(!task || !img?.src)return null;
                const url=new URL(img.src);
                const isJobContent=!!task.job.id && url.origin===task.baseUrl &&
                    url.pathname==='/api/jobs/'+encodeURIComponent(task.job.id)+'/content';
                const returned=task.job.imageUrl && new URL(task.job.imageUrl,task.baseUrl).href===url.href;
                if(!isJobContent && !returned)return null;
                // Only the already completed job's content endpoint may be fetched again.
                // A custom image URL may generate anew on GET. Read its cached pixels instead.
                return {url:url.href,canFetch:isJobContent};
            },
            busy:()=>isConversationBusy.value||storyBranchSwitching.value,view:currentView,
            navigate:v=>{currentView.value=v;},backToList:()=>residenceNavigation.returnToShellList(),goChat:enterLocationWorld,renderLimit:chatRenderLimit,toast:showToast,
            loadWorld:id=>loadStoredChatHistory(currentCharacter.value,null,getStoryBranchScopeId(currentCharacter.value.uuid,id)),
            hasDraft:()=>pendingChatImageReadCount.value>0
        });
        const residenceNavigation = window.RPHubResidence.useNavigation({
            view:currentView,ready:startupChatReady,character:()=>currentCharacter.value,branch:()=>activeStoryBranchId.value,
            revision:residenceRevision,renderLimit:()=>chatRenderLimit.value,
            hasLocationDraft:id=>locationDrafts.has(id),draft:()=>userInput.value,setDraft:value=>{userInput.value=value;},switchBranch:switchStoryBranch
        });
        // A BFCache return reloads through the existing recovery gate. Give that reload the normal
        // one-use return token without touching a suspended page or restarting its opening on visibility.
        const preserveCachedPage = () => {
            if (!startupChatReady.value) return;
            try {
                if (localStorage.getItem('rp_hub_full_backup_pending_v1')) return;
                const url = new URL(location.href);
                const token = residenceNavigation.prepareReturn();
                if (!token) return;
                url.searchParams.set('an-return', token);
                history.replaceState(history.state, '', url);
            } catch (_) { /* The original recovery gate still owns the reload. */ }
        };
        onMounted(() => window.addEventListener('an-residence-cached-return', preserveCachedPage));
        onBeforeUnmount(() => window.removeEventListener('an-residence-cached-return', preserveCachedPage));
        const goBackResidence = () => residenceNavigation.back();
        const isResidenceFunctionView = computed(()=>!['chat','study','calendar','shells','post','fry','cabinet','cabinet-source','worlds','secret','generator','novel','square','maintenance'].includes(currentView.value));
        const saveResidencePosition = async point => {
            if(!startupChatReady.value)return;
            const previous=settings.residenceNavPosition;settings.residenceNavPosition=point;
            try{await saveGeneralSettingsNow();}catch(_){if(Vue.toRaw(settings.residenceNavPosition)===point)settings.residenceNavPosition=previous;showToast('导航位置未能保存，请稍后重试','warning');}
        };
        const leaveForResidenceBackup = async () => {
            if(!startupChatReady.value){showToast('资料仍在恢复，请稍候','warning');return;}
            if(document.querySelector('dialog[data-home-tool]'))return;
            await openFullLocalBackup(true);
        };
        // Keep the same parent lifetime and the original message window for same-origin tools.
        const openHomeTool = kind => {
            const vault=kind==='backup';
            if(vault&&!window.RPHubBackupGate?.borrow)return false;
            if(document.querySelector('dialog[data-home-tool]'))return true;
            const dialog = document.createElement('dialog');
            if (!dialog.showModal) return false;
            const frame = document.createElement('iframe');
            const back = document.createElement('button');
            const originFocus = document.activeElement;
            const url = new URL(vault?'full-backup.html':'push-test.html?entry=maintenance', location.href);
            dialog.dataset.homeTool=kind;
            if(!vault)dialog.dataset.chatLetters = '';
            dialog.setAttribute('aria-label', vault?'完整备份与恢复':'海神来信');
            dialog.style.cssText = 'position:fixed;inset:0;margin:0;padding:0;border:0;width:100%;height:100%;max-width:none;max-height:none;overflow:hidden;background:#f4f8fc';
            back.type = 'button';
            back.textContent = '← 返回'+(vault?(document.querySelector('dialog.chant-fullscreen[open]')?'Chant':'保险柜'):currentView.value==='chat'?'聊天':'上一页');
            back.style.cssText = 'padding:calc(16px + env(safe-area-inset-top)) 20px 16px;color:#1c5872;font-size:14px';
            frame.className = 'an-maintenance-frame';
            frame.title = dialog.getAttribute('aria-label');
            frame.style.cssText = 'width:100%;height:100%;display:block;border:0;visibility:hidden';
            const marker = crypto.randomUUID();
            const close = () => {
                if (!dialog.isConnected) return;
                if(vault&&frame.contentDocument?.body?.dataset.busy==='yes'){
                    if(history.state?.chatLetters!==marker)history.pushState({...history.state,chatLetters:marker},'');
                    return;
                }
                if(vault && window.RPHubBackupGate.needsReload()){
                    preserveCachedPage();location.reload();return;
                }
                window.removeEventListener('popstate', close);
                dialog.close();
                dialog.remove();
                if (history.state?.chatLetters === marker) history.back();
                originFocus?.focus?.({preventScroll:true});
            };
            back.onclick = close;
            dialog.oncancel = e => { e.preventDefault(); close(); };
            frame.onload = () => {
                if (!dialog.isConnected) return;
                const doc = frame.contentDocument;
                const link = doc?.URL === url.href && doc.querySelector(vault?'#return-home':'nav a[href]');
                if (!link) {
                    close();
                    showToast('页面暂时打不开，请联网后再试。', 'warning');
                    return;
                }
                link.textContent = back.textContent;
                link.addEventListener('click', e => { e.preventDefault(); close(); });
                doc.addEventListener('keydown', e => { if (e.key === 'Escape') { e.preventDefault(); close(); } });
                back.remove();
                frame.style.visibility = 'visible';
                link.focus({preventScroll:true});
            };
            frame.src = url.href;
            dialog.append(back, frame);
            document.body.append(dialog);
            try { dialog.showModal(); } catch (_) { dialog.remove(); return false; }
            try {
                history.pushState({...history.state, chatLetters:marker}, '');
                window.addEventListener('popstate', close);
            } catch (_) { /* The visible return link also works without History access. */ }
            return true;
        };
        const leaveForResidenceMaintenance = async () => {
            if(!startupChatReady.value){showToast('资料仍在恢复，请稍候','warning');return;}
            if(isConversationBusy.value || isClassicBatchExtracting.value){showToast('请先结束聊天生成与记忆任务，再进入通信维护','warning');return;}
            if(openHomeTool('letters'))return;
            try{if(!await saveData()){showToast('当前资料未能保存，已保留当前页面','error');return;}await flushPendingChatHistorySave();}catch(_){showToast('保存核对失败，已保留当前页面','error');return;}
            const token=residenceNavigation.prepareReturn(),open=()=>{const url=new URL('push-test.html',location.href);if(token)url.searchParams.set('an-return',token);url.searchParams.set('entry','maintenance');location.assign(url.href);};
            if(!token&&userInput.value.trim())return confirmAction('未能保留未发送草稿，继续进入通信维护将离开当前页面。是否继续？',open);
            open();
        };

        return {
            postBridge,postAllowed,postRequest,postFromChat,postDue,
            ...shells,journalIssue,manualEntry,manualAuthor,openManual,closeManual,manualSelect,chooseManualTarget,saveManual,journalCardPicker,journalInline,cardPair,cardDraftAt,saveCardMeasurement,captureJournalSelection,openJournalCard,saveJournalSelection,journalRecoveryBusy,journalRecoveryTarget,copyJournalDraft,retryJournalDraft,journalRoute,restoredJournalShell,openJournalDay,openShellJournal,saveJournalPosition,exitJournal,CoupleStatusLabel:CoupleCalendar.statusLabel,calendarClock, calendarDatabase:getMainDb, calendarCardsFor, confirmCalendarCard, dismissCalendarCard, undoCalendarCard,
            goBackResidence, isResidenceFunctionView, saveResidencePosition, leaveForResidenceBackup, leaveForResidenceMaintenance,
            residencePanel, residenceSelected, residenceParent, residenceSelectedName,
            awayFromBottom,layoutLatest,jumpLatest,locateOriginalChat,locationOrigin,returnLocationWorld,navigateResidence, enterResidenceBranch, manageResidenceBranch, showResidenceCreate, createResidenceBranch, renameResidenceBranch, deleteResidenceBranch, openResidenceEntry,
            residenceIcon: window.RPHubResidence.icon,
            proactiveSettings, proactiveOfferVisible, confirmProactiveMessage,
            showMailbox, mailboxMessages, mailboxLoading, mailboxLoadError, mailboxIssue, mailboxIssueMessages: RPHubMailbox.issueMessages, dismissMailboxIssue,
            canPickWechat:m=>currentCharacter.value?.uuid===globalThis.ChantLab?.owner()&&globalThis.ChantPicker?.can(m),
            pickWechat:m=>ChantPicker.open(m.id),deleteLetter, mailboxDrafts, restoreMailboxDraft, discardMailboxDraft, openMailbox, activeStoryBranchId,
            mailboxDevelopmentEnabled, requestMailboxDevelopmentTest, saveChatPreferencesNow,
            formatMailboxTime: RPHubMailbox.beijingTime,
            exportMailbox: () => downloadJsonFile({ version: 2, characterId: currentCharacter.value?.uuid,
                messages: mailboxMessages.value }, 'RP-Hub-mailbox.json'),
            switchProfile, createNewProfile, deleteProfile, userProfiles, activeProfileId, showProfileDropdown,
            processMainContent, replaceUserNamePlaceholder,
            currentView, showDescriptionPanel, showModelSelector, modelSelectionTarget, openModelSelector, showChatModelSelector, showCharacterEditor, showAddCharacterMenu, showPresetEditor, showUiTemplateEditor,
            showActiveToolEditor,
            showExportModal, exportItems, selectedExportIndices, openFullLocalBackup, // Export Modal
            showContextViewerModal, lastContextMessages, lastTriggeredWorldInfos, lastRealTimeRequest,
            outdoorState, outdoorService, weatherSaving, chooseWeatherCity,
            realTimeDraft, realTimeSaving, realTimeSettingsStatus, realTimeNeedsFallback, saveRealTimePreference,
            externalRealTime, setExternalRealTime, messageClock:realTimeClock.sent, formatRealTimeHeading, formatRealTimeHeadingZone,
            lastContextTotalLength, // Context Viewer
            showStoryBranchModal, showStoryBranchNameEditor, storyBranchNameDraft,
            storyBranches, storyRouteMap, currentStoryBranch, selectedStoryRouteNode,
            storyBranchSwitching, storyRouteMapDragging,
            selectedStoryRouteCanDelete,
            openStoryBranchModal, openStoryBranchNameEditor, saveStoryBranchName,
            createStoryBranch, setStoryStart, deleteSelectedStoryBranch,
            switchStoryBranch, handleStoryRouteNodeClick,
            startStoryRouteDrag, moveStoryRouteDrag, endStoryRouteDrag,
            tokenUsageHistory, tokenUsagePage, tokenUsagePageCount, tokenUsageFilter, tokenUsageTimeFilter,
            showTokenUsageTimeFilter, tokenUsageTimeFilterOptions, tokenUsageTimeFilterLabel,
            filteredTokenUsageHistory, tokenUsageStats, displayedTokenUsageHistory,
            latestMainTokenUsage, formatLatestTokenCount,
            getUncachedInputTokens, formatTokenCount, formatTokenAggregate, formatTokenUsageTime, getTokenUsageCategory, clearTokenUsageHistory,
            cloudBackup, openCloudBackup, closeCloudBackup, startCloudBackup, startCloudRestore, copyCloudBackupKey, formatCloudBackupTime,
            showCharacterExportModal, openCharacterExportModal, confirmCharacterExport, // Character Export Modal
            updateModalRef, latestUpdateConfig,
            showConfirmModal, confirmMessage, modelMode, isGeminiModel, isTruncationEnabled, isPresetEnabled, chatModelSlots, selectChatModelSlot, reasoningEffortSlider, reasoningEffortLabel, // Export for template
            isGenerating, isReceiving, isThinking, hasActiveToolInlineWork, isConversationBusy, activeToolContinuationMessageId, activeToolContinuationHasResponse, userInput, pendingCardInteraction, clearPendingCardInteraction, pendingChatImages, pendingChatImageReadCount, requestChatImageSelection, handleChatImageSelection, removePendingChatImage, modelSearchQuery, activeModelTag, modelTags, characterSearchQuery, filteredModels, filteredCharacters,
            user, settings, apiProviderOptions, selectedApiProvider, isCustomApiProvider, customApiProviderOptions, showApiProviderSelector, selectApiProvider, characters, currentCharacter, currentCharacterAvatar, currentCharacterIndex, switchingCharacterIndex, startupChatReady, chatHistory, displayedChatMessages, handleChatScroll, presets, presetRoleOptions, fontSizeOptions, availableImageStyleOptions, imageModelOptions, imageSizeOptions, imageGenCountOptions, scopeOptions, uiTemplatePlacementOptions, worldInfoPositionOptions, getPresetRoleLabel, getPresetRoleDisplayLabel, getPresetRoleBadgeClass, getSortableItemKey, regexScripts, worldInfo,
            activeTools, activeToolAggressivenessOptions: ACTIVE_TOOL_AGGRESSIVENESS_OPTIONS, editingActiveTool, normalizeActiveTools, isWebActiveTool, getActiveToolDisplayDescription, getActiveToolResultCountMin, getActiveToolResultCountMax,
            getToolCallModeText, hasThinkingOrTools, isMessageThinkingOrRunning, isThinkingSummaryOpen, toggleThinkingSummary, markThinkingSummaryDetailOpened, getTimelineSteps,
            isStyleFilterDetailsOpen, toggleStyleFilterDetails, getStyleFilterHitSegments,
            chatRoundStats, conversationBodyLength, summaryCompressedBodyLength, summaryCompressionRate,
            editingCharacter, editingPreset, editingUiTemplate, toasts, chatContainer, isChatFullscreen, isMobileKeyboardOpen, inputBox, messageElements,
            isGeneratorLoading, generatorUrl, onGeneratorLoad, // Generator exports
            isSquareLoading, squareUrl, onSquareLoad, // Square exports
            isNovelLoading, novelUrl, onNovelLoad, // Novel exports
            editorTab, characterDisplayLimit, hasOpenedCharacterManager, isDesktopCharacterLayout, characterGridView, characterDeck, useCharacterDeck, displayedCharacters, loadMoreCharacters, getCharacterWICount, getCharacterRegexCount,
            isAutoImageGenEnabled,
            apiStatus, apiLatency, imageGenStatus, imageGenLatency, checkAllStatuses, // Status Exports
            toggleAutoImageGen, setWorldInfoEnabled, handleGeneratedImageReroll,
            quotaValue, quotaLoading, quotaError,
            // Memory System Exports
            reviewState, showRepair, closeRepair, repairAction,
            lightReady: !!light, openLight, dialogueReviewOpen, dialogueReview, oldStats, oldStatsStatus, attributionStats, canCheckRefs, openOldStats, closeOldStats, copyOldStats,
            classicMemoryPage, classicMemoryPageCount, findNumber,findMode,findHint,matchedId,turnPage,seekMemory,memoryTop, memorySettings, retryingClassicMemoryId, retryClassicMemory,
            isActiveBatchExtracting: isClassicBatchExtracting,
            showMemoryBackfillModal, memoryBackfillProgress,
            startBatchMemoryExtraction, abortBatchExtraction: abortClassicBatchExtraction,
            activeKeepFloors, keepFloorsSlider, keepFloorsSliderMin, keepFloorsSliderMax,
            // 滑块值映射：4-10 为变量分析消息层数。
            uiTemplateAnalysisDepthSlider: computed({
                get: () => Math.max(4, Math.min(10, Number(settings.uiTemplateAnalysisDepth) || 4)),
                set: (val) => { settings.uiTemplateAnalysisDepth = Math.max(4, Math.min(10, Number(val) || 4)); }
            }),
            displayedClassicMemories,
            memoryStats, memoryCitationNos, memoryCitationItems, openMessageCitations, hasWorldCitation, closeMemoryCitation, worldRecallAvailable, openMemoryCitation, messageMemoryCitationNos, showMemoryCitation,
            referenceChoice, referenceOptions, referenceMode, referenceId, referenceOpen, referenceHint, canReference, openReferences, applyReference, clearReference,
            worldRecallReceipts, worldRecallNotice, dismissWorldRecallNotice, openRecallCapacitySettings,
            clearAllMemories: () => {
                confirmAction('确定要清空所有总结记忆及其向量吗？两个模式共享这些记忆，此操作无法撤销。', async () => {
                    abortClassicBatchExtraction();
                    classicMemories.value = [];
                    await saveClassicMemoriesNow();
                    showToast('记忆已清空', 'success');
                });
            },
            toggleNavigation, closeNavigation,
            capacityDraft, capacityStatus, capacityDisplay, capacitySaving, saveChannelCapacity, clearChannelCapacity, getRecallCapacity,
            fetchModels, selectModel, selectQuickModels, sendMessage, autoResizeInput, handleChatInputFocus, handleChatInputBlur, stopGeneration, clearChat, toggleChatFullscreen,
            handleConfirm, handleCancel, // Export handlers
            copyMessage, playMessageActionFeedback, canDeleteMessage, deleteMessage, regenerateMessage,
            editMessage, saveEditMessage, cancelEditMessage, savingEdit, failedEdits,
            createNewCharacter, editCharacter, saveCharacter, deleteCharacter, selectCharacter, toggleCharacterFavorite, isCharacterFavorite,
            currentUiTemplates, activeUiTemplates, uiTemplateUpdateStatus, createUiTemplate, editUiTemplate, saveUiTemplate, deleteUiTemplate, importUiTemplates, updateUiTemplatesFromChat, renderEditingUiTemplatePreview, handleUiTemplateClick,
            isBatchDeleteMode, isNavigationOpen, selectedCharacterIndices, toggleBatchDeleteMode, toggleCharacterSelection, batchDeleteCharacters,
            handleAvatarUpload, importCharacter,
            createPreset, editPreset, savePreset, deletePreset,
            renderMarkdown, messageUsesWideLayout, parseCot, closeCharacterEditor: () => showCharacterEditor.value = false,
            openExportModal: (type) => {
                exportType.value = type;
                selectedExportIndices.value.clear();

                if (type === 'presets') {
                    exportItems.value = presets.value;
                } else if (type === 'regex') {
                    exportItems.value = regexScripts.value;
                } else if (type === 'worldinfo') {
                    exportItems.value = worldInfo.value;
                } else if (type === 'uitemplates') {
                    exportItems.value = currentUiTemplates.value;
                }

                showExportModal.value = true;
            },
            toggleExportSelection: (index) => {
                if (selectedExportIndices.value.has(index)) {
                    selectedExportIndices.value.delete(index);
                } else {
                    selectedExportIndices.value.add(index);
                }
            },
            selectAllExportItems: () => {
                exportItems.value.forEach((_, index) => selectedExportIndices.value.add(index));
            },
            deselectAllExportItems: () => {
                selectedExportIndices.value.clear();
            },
            confirmExport: () => {
                const indices = Array.from(selectedExportIndices.value).sort((a, b) => a - b);
                const items = indices.map(i => exportItems.value[i]);

                if (items.length === 0) return;

                let fileName = 'export.json';
                let dataToExport = items;

                if (exportType.value === 'presets') {
                    fileName = 'presets.json';
                    // Presets are exported as a direct array of objects
                } else if (exportType.value === 'regex') {
                    fileName = 'regex_scripts.json';
                    dataToExport = items.map(script => toRegexExportEntry(script));
                } else if (exportType.value === 'worldinfo') {
                    fileName = 'world_info.json';
                    // World Info should be wrapped in entries object
                    dataToExport = { entries: items.map(toWorldInfoExportEntry) };
                } else if (exportType.value === 'uitemplates') {
                    fileName = `${currentCharacter.value?.name || 'global'}_ui_templates.json`;
                    dataToExport = {
                        type: 'rp-hub-ui-templates',
                        templates: items.map(toUiTemplateExportEntry)
                    };
                }

                downloadJsonFile(dataToExport, fileName);

                showExportModal.value = false;
                showToast(`成功导出 ${items.length} 个项目`, 'success');
            },

            importPresets: (event) => readJsonFileInput(event, data => {
                const items = Array.isArray(data) ? data : [data];
                if (items.length > 0) {
                    presets.value = [...presets.value, ...items.map(normalizePreset)];
                    showToast(`成功导入 ${items.length} 条预设`, 'success');
                }
            }, () => showToast('导入失败: 格式错误', 'error')),

            // Regex Methods
            importRegex: (event) => readJsonFileInput(event, data => {
                const items = Array.isArray(data) ? data : [data];
                const fallbackScope = currentCharacter.value ? 'character' : 'global';
                const normalized = items.map(script => {
                    const scope = script?.scope || fallbackScope;
                    const result = cardUtils.normalizeImportedRegexScript(
                        { ...script, scope },
                        { fallbackScope: scope, systemNames: systemRegexNames }
                    );
                    if (Object.prototype.hasOwnProperty.call(script || {}, 'name')) result.name = script.name;
                    else if (!script?.scriptName) delete result.name;
                    if (!Object.prototype.hasOwnProperty.call(script || {}, 'regex') && !script?.findRegex) delete result.regex;
                    return result;
                });

                regexScripts.value = [...regexScripts.value, ...normalized];
                showToast(`成功导入 ${normalized.length} 个正则脚本`, 'success');
            }, error => showToast(`导入失败: ${error.message}`, 'error')),
            createRegex: () => {
                editingRegex.id = undefined;
                editingRegex.data = {
                    name: 'New Script',
                    regex: '',
                    flags: 'g',
                    replacement: '',
                    placement: [1, 2],
                    scope: currentCharacter.value ? 'character' : 'global',
                    markdownOnly: false,
                    promptOnly: false,
                    runOnEdit: false,
                    minDepth: null,
                    maxDepth: null
                };
                showRegexEditor.value = true;
            },
            editRegex: (index) => {
                editingRegex.id = index;
                editingRegex.data = normalizeRegexScript({ ...regexScripts.value[index] });
                showRegexEditor.value = true;
            },
            saveRegex: () => {
                const data = normalizeRegexScript(editingRegex.data, editingRegex.data.scope);
                if (editingRegex.id !== undefined) {
                    regexScripts.value[editingRegex.id] = data;
                } else {
                    regexScripts.value.push(data);
                }
                showRegexEditor.value = false;
            },
            deleteRegex: (index) => {
                confirmAction('确定要删除这个正则脚本吗？此操作无法撤销。', () => {
                    regexScripts.value.splice(index, 1);
                    showToast('正则脚本已删除', 'success');
                });
            },

            editActiveTool: (index) => {
                const tool = activeTools.value[index];
                if (!tool) return;
                editingActiveTool.id = index;
                editingActiveTool.data = normalizeActiveTool(JSON.parse(JSON.stringify(tool)));
                showActiveToolEditor.value = true;
            },
            saveActiveTool: () => {
                const index = editingActiveTool.id;
                if (index === undefined || !activeTools.value[index]) {
                    showActiveToolEditor.value = false;
                    return;
                }
                const previous = activeTools.value[index];
                const data = normalizeActiveTool({
                    ...previous,
                    resultCount: editingActiveTool.data.resultCount,
                    resultCountVersion: ACTIVE_TOOL_RESULT_COUNT_VERSION,
                    tavilyApiKey: editingActiveTool.data.tavilyApiKey
                });
                activeTools.value[index] = data;
                normalizeActiveTools();
                showActiveToolEditor.value = false;
                showToast('工具设置已保存', 'success');
            },

            // World Info Methods
            importWorldInfo,importingBook,bookPage,bookPages,bookRows,bookStart,showBookPage,
            createWorldInfo: () => {
                editingWorldInfo.id = undefined;
                editingWorldInfo.data = {
                    // Basic
                    comment: '',
                    keys: [],
                    content: '',
                    enabled: true,
                    scope: currentCharacter.value ? 'character' : 'global',

                    // Position & Order
                    position: 'global_note',
                    depth: 4,
                    order: 100,

                    // Matching Strategy
                    useRegex: false,
                    scanDepth: 2,
                    probability: 100,
                    useProbability: true,

                    constant: false
                };
                setWorldInfoKeysText(editingWorldInfo.data.keys);
                showWorldInfoEditor.value = true;
            },
            editWorldInfo: (index) => {
                editingWorldInfo.id = index;
                const data = JSON.parse(JSON.stringify(worldInfo.value[index]));
                // Ensure defaults
                if (!data.position) data.position = 'at_depth';
                if (data.depth === undefined) data.depth = 4;
                if (data.order === undefined) data.order = 100;
                if (data.probability === undefined) data.probability = 100;
                if (data.useProbability === undefined) data.useProbability = true;
                if (!data.comment) data.comment = '';
                if (!data.scope) data.scope = 'character';

                // New fields defaults
                if (data.useRegex === undefined) data.useRegex = false;
                if (data.scanDepth === undefined) data.scanDepth = 2;
                if (data.constant === undefined) data.constant = false;

                editingWorldInfo.data = normalizeWorldInfoEntry(data);
                setWorldInfoKeysText(editingWorldInfo.data.keys);
                showWorldInfoEditor.value = true;
            },
            saveWorldInfo: () => {
                editingWorldInfo.data.keys = parseWorldInfoKeysText(worldInfoKeysText.value, editingWorldInfo.data.useRegex);
                const data = normalizeWorldInfoEntry(editingWorldInfo.data);
                if (editingWorldInfo.id !== undefined) {
                    worldInfo.value[editingWorldInfo.id] = data;
                } else {
                    worldInfo.value.push(data);
                }
                syncWorldInfoToCurrentCharacter();
                showWorldInfoEditor.value = false;

            },
            deleteWorldInfo: (index) => {
                confirmAction('确定要删除这个世界书条目吗？此操作无法撤销。', () => {
                    worldInfo.value.splice(index, 1);
                    syncWorldInfoToCurrentCharacter();
                    showToast('世界书条目已删除', 'success');
                });
            },

            showRegexEditor, showWorldInfoEditor, editingRegex, editingWorldInfo, worldInfoKeysText, updateEditingWorldInfoKeys,
            worldInfoSettings, showWorldInfoSettings, showMemorySettings, settingsHelpTopic, showActiveToolSettings, showUiTemplateSettings, estimatedGenerationTime, currentWaitTime,
            globalConfirmModal,

            // User Setup Method
            showUserSetupModal, tempUserSetup,
            handleUserAvatarUpload: (event) => {
                const file = event.target.files[0];
                if (file) {
                    const reader = new FileReader();
                    reader.onload = async (e) => {
                        try {
                            user.avatar = await compressImage(e.target.result, 200, 0.6);
                        } catch (err) {
                            user.avatar = e.target.result;
                        }
                        saveData();
                    };
                    reader.readAsDataURL(file);
                }
            },
            saveUserSetup: () => {
                if (!tempUserSetup.name || tempUserSetup.name === '请前往设置自定义你的名称') {
                    showToast('请输入有效的名称', 'error');
                    return;
                }
                user.name = tempUserSetup.name;
                applyPersonPresetSelection(tempUserSetup.person);

                showUserSetupModal.value = false;
                saveData();
                showToast('用户信息已保存', 'success');
            },

            // Person Toggle Logic
            isSecondPerson: computed(() => user.person !== 'third'),
            togglePerson: (person) => {
                applyPersonPresetSelection(person);
                showToast(user.person === 'second' ? '已切换至第二人称视角' : '已切换至第三人称视角', 'success');
                saveData();
            },

            // Auto Image Gen Inquiry
            showAutoImageGenModal,

            setAutoImageGen: (enabled) => {
                const autoImageGenWIName = '自动生图';
                const entry = worldInfo.value.find(w => w.comment === autoImageGenWIName);
                if (entry) {
                    entry.enabled = enabled;
                    showToast(enabled ? '自动生图已开启' : '已保持关闭状态', enabled ? 'success' : 'info');
                }
                showAutoImageGenModal.value = false;
                saveData();
            }
        };
    }
});

// 公共弹窗部件需要全局注册，供其他弹窗组件内部直接复用。
app.component('ModalShell', ModalShell);
app.component('ModalHeader', ModalHeader);
window.RPHubBackupGate.start(() => app.mount('#app'));
