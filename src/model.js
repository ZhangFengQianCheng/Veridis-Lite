import { validateRule } from './engine.js';

export const SETTINGS_KEY = 'veridis_lite';
export const id = () => globalThis.crypto?.randomUUID?.() || `vrl-${Date.now()}-${Math.random().toString(36).slice(2)}`;
export const clone = value => JSON.parse(JSON.stringify(value));

export function newRule() {
    return { id: id(), mode: 'text', enabled: true, targets: [], replacements: [], remark: '' };
}

function normalizeRule(source, liteExport) {
    if (!Array.isArray(source.targets) || source.targets.some(value => typeof value !== 'string')) {
        throw new Error('匹配内容必须是文本数组。');
    }
    // Legacy flat rules can omit this field for deletion. Lite always exports an array.
    const replacements = !liteExport && !('replacements' in source) ? [] : source.replacements;
    if (!Array.isArray(replacements) || replacements.some(value => typeof value !== 'string')) {
        throw new Error('替换内容必须是文本数组，删除规则请使用空数组。');
    }
    const rule = {
        id: id(), enabled: source.enabled !== false,
        mode: source.mode ?? 'text', targets: source.targets.filter(value => value.length > 0),
        replacements: [...replacements], remark: String(source.remark ?? source.note ?? ''),
    };
    validateRule(rule);
    return rule;
}

function unwrap(source, depth = 0) {
    if (depth > 10) throw new Error('预设嵌套层数过多。');
    if (Array.isArray(source)) return source;
    if (!source || typeof source !== 'object') throw new Error('预设必须是 JSON 对象或数组。');
    for (const key of ['rules', 'groups', '__content__', 'content']) if (key in source) return unwrap(source[key], depth + 1);
    if ('subRules' in source || 'targets' in source) return [source];
    const keys = Object.keys(source).filter(key => /^\d+$/.test(key)).sort((a, b) => Number(a) - Number(b));
    if (keys.length) return keys.map(key => source[key]);
    const candidates = Object.values(source)
        .filter(v => v && typeof v === 'object' && ('subRules' in v || 'targets' in v));
    if (candidates.length) return candidates;
    throw new Error('未识别到规则。请导入单个规则预设的 JSON 文件。');
}

export function importPreset(payload, name = '导入预设') {
    let skipped = 0;
    const liteExport = payload?.type === 'veridis-lite-preset' && payload.version === 1 && Array.isArray(payload.rules);
    const rules = unwrap(payload).map((source, index) => {
        if (!source || typeof source !== 'object' || Array.isArray(source)) throw new Error(`第 ${index + 1} 个分组格式错误。`);
        const entries = 'subRules' in source ? source.subRules : [source];
        if (!Array.isArray(entries)) throw new Error(`第 ${index + 1} 个分组的规则列表格式错误。`);
        const subRules = [];
        for (const [ruleIndex, entry] of entries.entries()) {
            if (entry?.rewriteMode === 'ai') { skipped++; continue; }
            try {
                if (!entry || typeof entry !== 'object' || Array.isArray(entry)) throw new Error('规则格式错误。');
                subRules.push(normalizeRule(entry, liteExport));
            } catch (error) {
                throw new Error(`第 ${index + 1} 组、第 ${ruleIndex + 1} 条规则无效：${error.message}`);
            }
        }
        return { id: id(), name: String(source.name || `规则组 ${index + 1}`), enabled: source.enabled !== false, subRules };
    });
    if (!rules.length && !liteExport) throw new Error('预设中没有规则分组。');
    if (skipped && !rules.some(group => group.subRules.length)) throw new Error('这个预设只包含 AI 规则，精简版无法使用。');
    return { preset: { id: id(), name: String(payload?.name || name), rules }, skipped };
}

export function exportPreset(preset) {
    return {
        type: 'veridis-lite-preset', version: 1, name: preset.name,
        rules: preset.rules.map(group => ({ name: group.name, enabled: group.enabled, subRules: group.subRules.map(rule => ({
            mode: rule.mode, enabled: rule.enabled, targets: [...rule.targets], replacements: [...rule.replacements], remark: rule.remark,
        })) })),
    };
}

export function normalizeManualCleanLimit(value) {
    return Number.isSafeInteger(value) && value > 0 ? value : null;
}

export const THEMES = ['default', 'tavern'];
export const normalizeTheme = value => THEMES.includes(value) ? value : 'default';

export function createState() {
    return { version: 1, enabled: true, showInMagicWand: true, manualCleanLimit: null, theme: 'default', activePresetId: null, presets: [] };
}

export function loadState(stored) {
    if (!stored || !Array.isArray(stored.presets)) return createState();
    // Only accept this extension's own shape; never read or overwrite the upstream namespace.
    const state = clone(stored);
    for (const preset of state.presets) {
        if (!preset.id || !Array.isArray(preset.rules)) throw new Error('精简版设置格式损坏，请先备份设置。');
        for (const group of preset.rules) {
            if (!Array.isArray(group.subRules)) throw new Error('精简版规则分组格式损坏。');
        }
    }
    state.enabled = state.enabled !== false;
    state.showInMagicWand = state.showInMagicWand !== false;
    state.manualCleanLimit = normalizeManualCleanLimit(state.manualCleanLimit);
    state.theme = normalizeTheme(state.theme);
    if (!state.presets.some(p => p.id === state.activePresetId)) state.activePresetId = state.presets[0]?.id ?? null;
    return state;
}

export function activePreset(state) { return state.presets.find(p => p.id === state.activePresetId); }
export function uniqueName(state, proposed) {
    const base = String(proposed || '新预设').trim() || '新预设';
    let name = base, i = 2;
    while (state.presets.some(p => p.name === name)) name = `${base} (${i++})`;
    return name;
}
