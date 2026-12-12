// Headless, isolated browser fixture. All requests are fulfilled in-process;
// no listening server, desktop control, real chat service, or model connection.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';

const {chromium} = process.env.VRL_TEST_MODULES
    ? await import(pathToFileURL(path.join(process.env.VRL_TEST_MODULES,'playwright','index.mjs')).href)
    : await import('playwright');
const root=path.resolve(fileURLToPath(new URL('..',import.meta.url)));
const output=path.join(root,'test-results');fs.mkdirSync(output,{recursive:true});
const prefix='/scripts/extensions/third-party/Veridis-Lite/';
const nativeRow=label=>`<div class="extension_container"><div class="inline-drawer"><div class="inline-drawer-toggle inline-drawer-header"><b>${label}</b><span aria-hidden="true">⌄</span></div></div></div>`;
const fixture=`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Veridis Lite isolated fixture</title><link rel="stylesheet" href="${prefix}style.css"><style>
html,body{margin:0;height:100%;font-family:'Segoe UI','Microsoft YaHei',sans-serif;background:#151713;color:#ddd}body{background:radial-gradient(ellipse at 50% 30%,#33372b,#151713 75%)}
:root{--SmartThemeBlurTintColor:#25271f;--SmartThemeBodyColor:#e7e7de;--SmartThemeBorderColor:#3a3d32;--SmartThemeQuoteColor:#d6bb6d}
body{display:block;overflow:auto;min-height:100vh}#extensionsMenu{position:absolute;top:15px;left:20px}
#host-panel{width:min(1024px,calc(100vw - 32px));margin:65px auto 25px;padding:12px;background:var(--SmartThemeBlurTintColor);border:1px solid var(--SmartThemeBorderColor);border-radius:10px}#host-panel>h3{margin:0 0 12px;font-size:20px}.vrl-host-columns{display:flex;gap:10px}.vrl-host-columns>div{flex:1;min-width:0;width:50%}
.menu_button{width:min-content}.inline-drawer-header{display:flex;align-items:center;justify-content:space-between;border:1px solid var(--SmartThemeBorderColor);border-radius:9px;padding:4px 7px;margin-bottom:5px;font-size:16px;background:linear-gradient(348deg,#ffffff10,#0009)}.mes_buttons{display:flex;justify-content:flex-end}.mes_button{width:44px;height:44px;line-height:44px;text-align:center}
@media(max-width:600px){#host-panel{margin-top:60px}.vrl-host-columns{flex-direction:column}.vrl-host-columns>div{width:100%}}
</style></head><body><div id="extensionsMenu"></div><section id="host-panel"><h3>扩展程序</h3><div class="vrl-host-columns"><div id="extensions_settings" class="flex1 wide50p">${['下载扩展程序和资源','角色表情','图像生成','图像提示词模板','TTS','提示词模板','故事神谕','酒馆助手'].map(nativeRow).join('')}</div><div id="extensions_settings2" class="flex1 wide50p">${['快速回复','QR助手','聊天翻译','图片描述','总结','正则','向量存储','鸡尾酒'].map(nativeRow).join('')}</div></div></section><div id="chat" style="position:relative;width:700px;max-width:95vw;height:auto;margin:20px auto"></div><script type="module" src="${prefix}index.js"></script></body></html>`;
const host=`
class Events{constructor(){this.listeners=new Map()}on(k,f){if(!this.listeners.has(k))this.listeners.set(k,[]);this.listeners.get(k).push(f)}removeListener(k,f){this.listeners.set(k,this.listeners.get(k).filter(x=>x!==f))}async emit(k,...args){for(const f of [...(this.listeners.get(k)||[])])await f(...args)}}
export const extension_settings=JSON.parse(sessionStorage.getItem('settings')||'{"ultimate_purifier_ai_rewrite":{"untouched":true}}');
export const eventSource=new Events();export const event_types=Object.fromEntries(['APP_READY','GENERATION_STARTED','GENERATION_ENDED','GENERATION_STOPPED','MESSAGE_RECEIVED','CHARACTER_MESSAGE_RENDERED','MESSAGE_EDITED','MESSAGE_UPDATED','MESSAGE_SWIPED','MESSAGE_DELETED','MESSAGE_SWIPE_DELETED','CHAT_CHANGED'].map(k=>[k,k]));
export const saveSettingsDebounced=()=>sessionStorage.setItem('settings',JSON.stringify(extension_settings));
const ctx={chat:JSON.parse(sessionStorage.getItem('chat')||'[]'),chatId:'fixture',updateMessageBlock(index,message){window.__updates++;let node=document.querySelector('#chat .mes[mesid="'+index+'"]');if(!node){node=document.createElement('div');node.className='mes';node.setAttribute('mesid',index);node.innerHTML='<div class="mes_buttons"><div class="mes_button extraMesButtonsHint">⋯</div><div class="mes_button mes_edit">✎</div></div><div class="mes_text"></div>';document.querySelector('#chat').append(node)}node.querySelector('.mes_text').textContent=message.mes},async saveChat(){window.__saves++;sessionStorage.setItem('chat',JSON.stringify(ctx.chat))}};
export const getContext=()=>ctx;window.__saves=0;window.__updates=0;window.__notices=[];
window.toastr=Object.fromEntries(['info','warning','error','success'].map(k=>[k,m=>window.__notices.push({kind:k,message:m})]));
window.__beautify=[];eventSource.on(event_types.MESSAGE_UPDATED,index=>{window.__beautify.push(index);const node=document.querySelector('#chat .mes[mesid="'+index+'"] .mes_text');if(node){const wrapper=document.createElement('div');wrapper.className='fixture-beautified';wrapper.textContent=ctx.chat[index].mes;node.replaceChildren(wrapper)}});
window.__host={ctx,eventSource,event_types,extension_settings};ctx.chat.forEach((message,index)=>ctx.updateMessageBlock(index,message));
`;
const browser=await chromium.launch({headless:true,executablePath:process.env.VRL_TEST_CHROME||undefined});
const page=await browser.newPage({viewport:{width:1360,height:960},deviceScaleFactor:1});
const errors=[], checks=[];page.on('pageerror',error=>errors.push(error.message));
let acceptDialog = true;
page.on('dialog', dialog => acceptDialog ? dialog.accept() : dialog.dismiss());
const serve=async route=>{
    const pathname=new URL(route.request().url()).pathname;
    if(pathname==='/')return route.fulfill({contentType:'text/html',body:fixture});
    if(pathname==='/fixture-host.js')return route.fulfill({contentType:'text/javascript',body:host});
    if(pathname==='/scripts/extensions.js')return route.fulfill({contentType:'text/javascript',body:"export {extension_settings,getContext} from '/fixture-host.js';"});
    if(pathname==='/script.js')return route.fulfill({contentType:'text/javascript',body:"export {eventSource,event_types,saveSettingsDebounced} from '/fixture-host.js';"});
    if(pathname.startsWith(prefix)){
        const filename=path.resolve(root,pathname.slice(prefix.length));
        if(filename.startsWith(root+path.sep)&&fs.existsSync(filename))return route.fulfill({contentType:filename.endsWith('.css')?'text/css':'text/javascript',body:fs.readFileSync(filename)});
    }
    return route.abort();
};
await page.route('**/*',serve);
const check=(name,value=true)=>{assert.ok(value,name);checks.push(name)};
const settings=()=>page.evaluate(()=>window.__host.extension_settings.veridis_lite);
const click=action=>page.locator(`.vrl-main-dialog [data-action="${action}"]`).first().click();
const nameDialog=()=>page.locator('.vrl-name-dialog');
const ruleDialog=()=>page.locator('.vrl-rule-dialog');
const preferences = page.getByRole('dialog', { name: '设置', exact: true });
const wandSwitch = preferences.getByRole('switch', { name: '显示在魔法棒' });
const floorCount = preferences.getByRole('spinbutton', { name: '手动净化楼层数' });
const savePreferences = () => preferences.getByRole('button', { name: '保存', exact: true }).click();

async function checkPresetEditing() {
    const upload = async payload => {
        const before = await page.evaluate(() => window.__notices.length);
        await page.locator('#vrl-file').setInputFiles({
            name: '测试.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(payload)),
        });
        await page.waitForFunction(previous => window.__notices.length > previous, before);
        return page.evaluate(() => window.__notices.at(-1));
    };
    await click('new-preset');
    await nameDialog().getByRole('button', { name: '保存', exact: true }).click();
    const download = page.waitForEvent('download');
    await click('export');
    const empty = JSON.parse(fs.readFileSync(await (await download).path(), 'utf8'));
    const imported = await upload(empty);
    check('an exported blank preset can be imported again', imported.kind === 'success' && (await settings()).presets.at(-1).rules.length === 0);
    const beforeInvalid = await settings();
    const invalid = await upload({ rules: [{ subRules: [
        { targets: ['保留'], replacements: ['文本'] }, { targets: ['甲'], replacements: '错误格式' },
    ] }] });
    check('a malformed replacement reports its position and never becomes a deletion',
        invalid.kind === 'error' && invalid.message.includes('第 1 组、第 2 条') && JSON.stringify(await settings()) === JSON.stringify(beforeInvalid));

    const rules = Array.from({ length: 82 }, (_, i) => ({ targets: ['词汇' + i], replacements: ['候选' + i] }));
    rules[0].mode = 'regex';
    await upload({ rules: [{ name: '测试组', subRules: rules }] });
    await click('search');
    const search = page.locator('#vrl-search');
    await search.fill('词汇');
    const rows = page.locator('.vrl-rule-row');
    check('broad searches initially render only the first 40 matches', await rows.count() === 40);
    await click('more-results');
    await click('more-results');
    check('all matching rules can be revealed', await rows.count() === 82);
    await search.fill('候选81');
    check('a specific search finds rules beyond the first page', await rows.count() === 1 && (await rows.innerText()).includes('词汇81'));
    await search.fill('词汇0');
    await click('edit-rule');
    const targets = ruleDialog().locator('[name=targets]');
    const replacements = ruleDialog().locator('[name=replacements]');
    const save = ruleDialog().getByRole('button', { name: '保存规则' });
    await targets.fill('[');
    await replacements.fill('误填');
    await save.click();
    await ruleDialog().locator('#vrl-rule-error').waitFor();
    await targets.fill('修正词');
    await replacements.fill('候选0');
    await save.click();
    const edited = (await settings()).presets.at(-1).rules[0].subRules[0];
    check('a failed submission cannot leak an earlier replacement into a corrected rule',
        edited.targets[0] === '修正词' && edited.replacements[0] === '候选0');
    check('the old search term disappears after editing', await rows.count() === 0);
    await search.fill('修正词');
    await click('edit-rule');
    await targets.fill('[');
    await save.click();
    await targets.fill('修正词');
    await save.click();
    check('reverting an invalid pattern to the saved pattern succeeds', !await ruleDialog().isVisible());
    await click('clear-search');
    await click('search');
}

async function checkComparisonActions() {
    await click('close');
    await page.evaluate(async () => {
        const { ctx, eventSource, event_types } = window.__host;
        document.querySelector('#chat').replaceChildren();
        ctx.chat = [{ is_user: true, mes: '上一条消息' }, ...['甲', '乙', '丙'].map(text => {
            const record = { version: 1, before: '原文' + text, after: text, branch: 'swipe:0', changes: 1 };
            const extra = { veridis_lite: record };
            return { mes: text, extra, swipe_id: 0, swipes: [text, '另一候选'], swipe_info: [{ extra: structuredClone(extra) }, { extra: {} }] };
        })];
        ctx.chat.forEach((message, index) => ctx.updateMessageBlock(index, message));
        await eventSource.emit(event_types.CHAT_CHANGED);
    });
    const eye = index => page.locator(`#chat .mes[mesid="${index}"] .vrl-diff-message`);
    await eye(1).waitFor();
    await page.evaluate(async () => {
        const { ctx, eventSource, event_types } = window.__host;
        ctx.chat.shift();
        document.querySelector('#chat .mes').remove();
        document.querySelectorAll('#chat .mes').forEach((node, index) => node.setAttribute('mesid', index));
        await eventSource.emit(event_types.MESSAGE_DELETED, ctx.chat.length);
    });
    await eye(0).click();
    const modal = page.locator('.vrl-diff-dialog');
    const restore = modal.getByRole('button', { name: '恢复原文' });
    await modal.locator('.vrl-diff-body del').first().waitFor();
    check('the comparison follows the current message after renumbering',
        await modal.locator('select').inputValue() === '0' && (await modal.locator('.vrl-diff-body').innerText()).includes('甲'));
    const before = await page.evaluate(() => window.__saves);
    acceptDialog = false;
    await restore.click();
    acceptDialog = true;
    check('cancelling restoration leaves the message and comparison intact',
        await modal.isVisible() && await page.evaluate(saves => window.__host.ctx.chat[0].mes === '甲' && window.__saves === saves, before));
    await restore.click();
    await modal.waitFor({ state: 'hidden' });
    await eye(0).waitFor({ state: 'detached' });
    check('restoring from the comparison writes only the selected Swipe and removes its eye', await page.evaluate(saves => {
        const [first, second] = JSON.parse(sessionStorage.getItem('chat'));
        return window.__saves === saves + 1 && first.mes === '原文甲' && first.swipes[0] === first.mes
            && first.swipes[1] === '另一候选' && !first.extra.veridis_lite && second.mes === '乙';
    }, before));
    await eye(1).focus();
    await page.keyboard.press('Enter');
    await modal.locator('.vrl-diff-body del').first().waitFor();
    await page.evaluate(async () => {
        const { ctx, eventSource, event_types } = window.__host;
        ctx.chat[1].mes += '手动修改';
        await eventSource.emit(event_types.MESSAGE_EDITED, 1);
    });
    await modal.locator('.vrl-diff-notice').waitFor();
    check('the restore button becomes unavailable after a manual edit', await restore.isDisabled());
    await modal.locator('[data-close]').click();
}

try{
    await page.goto('http://veridis-lite.test/');await page.locator('#vrl-settings .vrl-settings-entry').waitFor();
    for(const width of [1360,390]){
        await page.setViewportSize({width,height:960});await page.locator('#vrl-settings').scrollIntoViewIfNeeded();
        const size=await page.locator('#vrl-settings .vrl-settings-entry').evaluate(button=>{const b=button.getBoundingClientRect(),p=button.parentElement.getBoundingClientRect();return{width:b.width,parent:p.width,height:b.height,nowrap:getComputedStyle(button).whiteSpace,writingMode:getComputedStyle(button).writingMode}});
        check(`native extension entry stays horizontal at ${width}px`,size.width>=size.parent-2&&size.height<=60&&size.nowrap==='nowrap'&&size.writingMode==='horizontal-tb');
    }
    await page.setViewportSize({width:1360,height:960});await page.locator('#host-panel').scrollIntoViewIfNeeded();await page.screenshot({path:path.join(output,'native-panel-preview.png')});await page.locator('#host-panel').screenshot({path:path.join(output,'native-panel-crop.png')});
    await page.locator('#vrl-settings .vrl-settings-entry').click();
    await page.locator('.vrl-main-dialog[open]').waitFor();
    check('single-page shell opens without host dependencies');
    check('fresh install has no saved preset or rule', await page.locator('#vrl-preset').isDisabled()
        && await page.locator('#vrl-groups').innerText().then(text => text.includes('暂无预设'))
        && await page.locator('#vrl-stats').innerText() === '0 个规则组 · 0 条规则' && (await settings()) === undefined);
    await click('new-preset');
    await nameDialog().locator('input').fill('临时测试预设');
    await nameDialog().getByRole('button', { name: '保存', exact: true }).click();
    check('the first preset can be created', (await settings()).presets.length === 1);
    await click('delete-preset');
    check('deleting the last preset leaves empty settings', (await settings()).presets.length === 0 && (await settings()).activePresetId === null);
    await click('settings');
    check('the main panel opens settings with the wand enabled and the floor count blank',
        await wandSwitch.isChecked() && await floorCount.inputValue() === '');
    await wandSwitch.uncheck();
    await floorCount.fill('0');
    await savePreferences();
    check('zero floors cannot be saved', await preferences.isVisible() && (await settings()).showInMagicWand);
    await floorCount.fill('12');
    await savePreferences();
    check('saving settings removes the wand entry immediately', await page.locator('#vrl-launcher').count() === 0);
    await page.reload();
    await page.locator('#vrl-settings .vrl-settings-entry').click();
    check('empty settings survive a reload', await page.locator('#vrl-preset').isDisabled() && (await settings()).presets.length === 0);
    await click('settings');
    check('the extensions panel still opens Lite and both settings survive reload',
        await page.locator('#vrl-launcher').count() === 0 && !await wandSwitch.isChecked() && await floorCount.inputValue() === '12');
    await wandSwitch.check();
    await floorCount.fill('');
    await savePreferences();
    check('enabling the wand restores the entry and clearing the count restores the default',
        await page.locator('#vrl-launcher').count() === 1 && (await settings()).manualCleanLimit === null);
    const untouched = await page.evaluate(async () => {
        const { ctx, eventSource, event_types } = window.__host;
        await eventSource.emit(event_types.GENERATION_STARTED, 'normal', {}, false);
        ctx.chat.push({ is_user: false, mes: '示例回复', extra: {} });
        await eventSource.emit(event_types.MESSAGE_RECEIVED, 0, 'normal');
        await eventSource.emit(event_types.GENERATION_ENDED, 1);
        await new Promise(resolve => setTimeout(resolve, 20));
        return ctx.chat.pop().mes === '示例回复' && window.__saves === 0 && window.__notices.length === 0;
    });
    check('generation without a preset leaves the chat untouched', untouched);
    await click('refresh-body');
    await page.waitForFunction(() => document.querySelector('#vrl-refresh-status').textContent.includes('请先新建或导入预设'));
    check('manual cleanup without a preset prompts for setup');
    check('model settings and old navigation are absent',!await page.locator('.vrl-main-dialog').innerText().then(t=>/AI|Deep Clean|透视|改写要求/.test(t)));
    const legacy={type:'veridis-rewrite-preset',version:2,rules:[{name:'示例词汇',enabled:true,subRules:[
        {mode:'text',targets:['以太'],replacements:['魔力'],enabled:true},
        {mode:'text',targets:['时辰'],replacements:['小时'],enabled:true},
        {mode:'text',targets:['方才'],replacements:['刚才'],enabled:true},
        {mode:'text',targets:['模型用词'],rewriteMode:'ai',aiPromptTemplate:'excluded',enabled:true},
    ]}]};
    await page.locator('#vrl-file').setInputFiles({name:'轻量词表.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(legacy))});
    await page.waitForFunction(()=>window.__host.extension_settings.veridis_lite?.presets.length===1);
    check('upstream preset import retains three program rules',(await settings()).presets.at(-1).rules[0].subRules.length===3);
    check('import explicitly reports omitted model rules',await page.evaluate(()=>window.__notices.at(-1).message.includes('跳过 1')));
    check('upstream namespace remains untouched',await page.evaluate(()=>JSON.stringify(window.__host.extension_settings.ultimate_purifier_ai_rewrite)==='{"untouched":true}'));
    await page.screenshot({path:path.join(output,'desktop-preview.png')});

    await page.evaluate(async()=>{
        const {ctx,eventSource:e,event_types:t}=window.__host;
        await e.emit(t.GENERATION_STARTED,'normal',{},false);
        ctx.chat.push({is_user:false,mes:'她换好衣服。方才，一时辰前出现了以太。守卫叫她停下。',extra:{}});
        await e.emit(t.MESSAGE_RECEIVED,0,'normal');
        ctx.chat[0].swipe_id=0;ctx.chat[0].swipes=[ctx.chat[0].mes];
        await e.emit(t.GENERATION_ENDED,1);
    });
    await page.waitForFunction(()=>window.__host.ctx.chat[0].mes==='她换好衣服。刚才，一小时前出现了魔力。守卫叫她停下。');
    check('actual entry responds to host completion events and synchronizes Swipe',await page.evaluate(()=>window.__saves===1&&window.__host.ctx.chat[0].swipes[0]===window.__host.ctx.chat[0].mes));
    check('beautification is automatically restored after writing',await page.locator('#chat .mes[mesid="0"] .fixture-beautified').count()===1);
    await page.evaluate(()=>{const s=window.__host.extension_settings.veridis_lite;const p=s.presets.find(p=>p.id===s.activePresetId);p.rules[0].subRules.push({id:'manual-rule',mode:'text',enabled:true,targets:['出现了'],replacements:['产生了'],remark:''})});
    await click('refresh-body');await page.waitForFunction(()=>window.__host.ctx.chat[0].mes==='她换好衣服。刚才，一小时前产生了魔力。守卫叫她停下。');
    check('manual refresh applies a newly added rule and synchronizes the current Swipe',await page.evaluate(()=>window.__host.ctx.chat[0].swipes[0]===window.__host.ctx.chat[0].mes));
    check('manual cleanup displays a concrete completion status',(await page.locator('#vrl-refresh-status').innerText()).includes('已净化'));
    const savedBeforeRepeat=await page.evaluate(()=>window.__saves);await click('refresh-body');await page.waitForFunction(()=>document.querySelector('#vrl-refresh-status').textContent.includes('无需修改'));
    check('repeated manual refresh has no extra write',await page.evaluate(()=>window.__saves)===savedBeforeRepeat);
    await click('show-comparison');await page.locator('.vrl-diff-body del').first().waitFor();
    check('comparison marks deleted and inserted text',await page.locator('.vrl-diff-body ins').count()>0&&await page.locator('.vrl-diff-body del').count()>0);
    const snippet=await page.locator('.vrl-diff-body').innerText();
    check('snippet shows one complete changed sentence without neighbouring prose',await page.locator('.vrl-diff-fragment').count()===1&&!snippet.includes('她换好衣服')&&!snippet.includes('守卫叫她停下')&&snippet.endsWith('。'));
    await page.locator('.vrl-diff-dialog').screenshot({path:path.join(output,'sentence-snippet-preview.png')});
    const savesBeforeView=await page.evaluate(()=>window.__saves);await page.locator('.vrl-diff-dialog [data-mode="full"]').click();
    check('full text comparison opens without editing the chat',await page.locator('.vrl-diff-prose').count()===1&&await page.evaluate(()=>window.__saves)===savesBeforeView);
    check('full comparison still includes unmodified neighbouring sentences',(await page.locator('.vrl-diff-prose').innerText()).includes('守卫叫她停下'));
    await page.screenshot({path:path.join(output,'comparison-preview.png')});await page.locator('.vrl-diff-dialog [data-close]').click();
    await page.waitForFunction(()=>document.querySelector('#chat .vrl-diff-message'));
    check('a message gets a comparison entry only after actual purification',await page.locator('#chat .vrl-diff-message').count()===1);
    const iconAlignment=await page.locator('#chat .vrl-diff-message').evaluate(button=>{
        const icon=button.querySelector('svg').getBoundingClientRect();
        const area=button.getBoundingClientRect();
        const edit=button.parentElement.querySelector('.mes_edit').getBoundingClientRect();
        return {x:(icon.left+icon.right-area.left-area.right)/2,
            y:(icon.top+icon.bottom-edit.top-edit.bottom)/2,
            beforeEdit:button.nextElementSibling?.matches('.mes_edit')};
    });
    check('comparison icon is centered beside the native edit button '+JSON.stringify(iconAlignment),
        Math.abs(iconAlignment.x)<1&&Math.abs(iconAlignment.y)<1&&iconAlignment.beforeEdit);

    await click('add-group');await nameDialog().locator('input').fill('标点与口癖');await nameDialog().getByRole('button',{name:'保存',exact:true}).click();
    let card=page.locator('.vrl-card').filter({has:page.getByRole('button',{name:'标点与口癖',exact:true})});
    await card.locator('.vrl-menu summary').click();
    const menuBottomReachable=await card.getByRole('button',{name:'删除分组',exact:true}).evaluate(button=>{
        const scroller=button.closest('.vrl-main-scroll');
        scroller.scrollTop+=Math.max(0,button.getBoundingClientRect().bottom+6-scroller.getBoundingClientRect().bottom);
        const {left,width,bottom}=button.getBoundingClientRect();
        return button.contains(document.elementFromPoint(left+width/2,bottom-2));
    });
    check('empty group menu is visible down to its last action',menuBottomReachable);
    await card.getByRole('button',{name:'复制分组',exact:true}).click({timeout:1500});
    const copy=page.locator('.vrl-card').filter({has:page.getByRole('button',{name:'标点与口癖（副本）',exact:true})});
    await copy.locator('.vrl-menu summary').click();
    await copy.getByRole('button',{name:'删除分组',exact:true}).click({timeout:1500});
    check('empty group menu actions remain clickable',await copy.count()===0);
    await card.locator('[data-action="add-rule"]').click();
    await ruleDialog().locator('[name="targets"]').fill('极其');await ruleDialog().getByRole('button',{name:'保存规则',exact:true}).click();
    check('literal delete rule saves without any rewrite prompt',(await settings()).presets.at(-1).rules.at(-1).subRules[0].replacements.length===0);

    await card.locator('[data-action="add-rule"]').click();await ruleDialog().locator('[name="mode"]').selectOption('regex');
    await ruleDialog().locator('[name="targets"]').fill('[');await ruleDialog().getByRole('button',{name:'保存规则',exact:true}).click();
    check('invalid regex produces an inline error',await ruleDialog().locator('#vrl-rule-error').isVisible());
    await ruleDialog().screenshot({path:path.join(output,'rule-editor-preview.png')});
    await ruleDialog().locator('[name="targets"]').fill('/——+/g');await ruleDialog().locator('[name="replacements"]').fill('，');
    await ruleDialog().getByRole('button',{name:'保存规则',exact:true}).click();
    await card.locator('[data-action="add-rule"]').click();await ruleDialog().locator('[name="mode"]').selectOption('simple');
    await ruleDialog().locator('[name="targets"]').fill('{非常,十分}*认真');await ruleDialog().locator('[name="replacements"]').fill('认真');await ruleDialog().getByRole('button',{name:'保存规则',exact:true}).click();
    check('all three rule modes are editable',(await settings()).presets.at(-1).rules.at(-1).subRules.map(r=>r.mode).join(',')==='text,regex,simple');
    const actionPlacement=await card.locator('.vrl-rule-row').first().evaluate(row=>{const d=row.querySelector('[data-action="delete-inline-rule"]').getBoundingClientRect(),e=row.querySelector('[data-action="edit-rule"]').getBoundingClientRect(),b=row.getBoundingClientRect();return{deleteRight:d.right,editLeft:e.left,editRight:e.right,rowRight:b.right}});
    check('inline delete sits left of the pencil and the pencil stays at the row right edge '+JSON.stringify(actionPlacement),actionPlacement.deleteRight<=actionPlacement.editLeft&&actionPlacement.rowRight-actionPlacement.editRight>=0&&actionPlacement.rowRight-actionPlacement.editRight<=12);
    await card.locator('[data-action="add-rule"]').click();await ruleDialog().locator('[name="targets"]').fill('临时删除示例');await ruleDialog().getByRole('button',{name:'保存规则',exact:true}).click();
    await card.getByRole('button',{name:'删除规则 临时删除示例',exact:true}).click();
    check('inline rule deletion is saved immediately',(await settings()).presets.at(-1).rules.at(-1).subRules.length===3);

    await card.locator('.vrl-rule-row').first().locator('[data-action="edit-rule"]').click();await ruleDialog().locator('[name="remark"]').fill('删除多余程度副词');await ruleDialog().getByRole('button',{name:'保存规则',exact:true}).click();
    check('ordinary remarks persist',(await settings()).presets.at(-1).rules.at(-1).subRules[0].remark==='删除多余程度副词');
    await card.locator('[data-toggle-rule]').first().uncheck();check('individual rule enable flag persists',!(await settings()).presets.at(-1).rules.at(-1).subRules[0].enabled);await card.locator('[data-toggle-rule]').first().check();
    await click('search');await page.locator('#vrl-search').fill('程度副词');check('search covers remarks and filters group cards',await page.locator('.vrl-card').count()===1);await click('clear-search');await click('search');

    await click('edit-groups');const groupEditor=page.locator('.vrl-groups-dialog');
    await groupEditor.locator('.vrl-group-edit-row').last().getByRole('button',{name:'上移分组'}).click();
    check('group ordering persists',(await settings()).presets.at(-1).rules[0].name==='标点与口癖');
    await groupEditor.screenshot({path:path.join(output,'groups-preview.png')});
    await groupEditor.getByRole('button',{name:'完成',exact:true}).click();await click('reverse');
    check('reverse order affects the saved list',(await settings()).presets.at(-1).rules[0].name==='示例词汇');

    const downloadPromise=page.waitForEvent('download');await click('export');const download=await downloadPromise;await download.saveAs(path.join(output,'exported.json'));
    const exported=JSON.parse(fs.readFileSync(path.join(output,'exported.json'),'utf8'));
    check('export contains only program preset data',!JSON.stringify(exported).includes('aiPrompt')&&!JSON.stringify(exported).includes('apiKey')&&exported.rules.length===2);

    const before=JSON.stringify(await settings());await page.locator('#vrl-file').setInputFiles({name:'invalid.json',mimeType:'application/json',buffer:Buffer.from('{broken')});
    await page.waitForFunction(()=>window.__notices.at(-1).kind==='error');check('invalid imports leave working presets intact',JSON.stringify(await settings())===before);
    const autoSwitch=page.getByRole('switch',{name:'自动净化',exact:true});
    await autoSwitch.focus();await page.keyboard.press('Space');
    const disabledByKeyboard=!(await settings()).enabled&&!(await autoSwitch.isChecked());
    await page.getByText('自动净化',{exact:true}).click();
    check('automatic cleanup switch persists with keyboard and label activation',disabledByKeyboard&&(await settings()).enabled&&await autoSwitch.isChecked());

    await click('new-preset');await nameDialog().locator('input').fill('空白预设');await nameDialog().getByRole('button',{name:'保存',exact:true}).click();
    check('new preset starts empty',(await settings()).presets.at(-1).rules.length===0);
    await click('rename-preset');await nameDialog().locator('input').fill('重命名示例');await nameDialog().getByRole('button',{name:'保存',exact:true}).click();
    check('preset can be renamed',(await settings()).presets.at(-1).name==='重命名示例');await click('delete-preset');
    const chosen=(await settings()).presets.find(p=>p.name==='轻量词表');await page.locator('#vrl-preset').selectOption(chosen.id);
    await page.reload();await page.locator('#vrl-launcher').click();
    check('saved presets and rules survive a browser reload',(await settings()).activePresetId===chosen.id&&(await page.locator('.vrl-card').count())===2);
    await click('show-comparison');await page.locator('.vrl-diff-body del').first().waitFor();check('comparison records survive a browser reload',await page.locator('.vrl-diff-body ins').count()>0);await page.locator('.vrl-diff-dialog [data-close]').click();
    const seedChat = () => page.evaluate(() => {
        window.__host.ctx.chat = Array.from({ length: 28 }, (_, i) => i % 2
            ? { is_user: false, mes: '极其' + i, extra: {}, swipe_id: 0, swipes: ['极其' + i], swipe_info: [{ extra: {} }] }
            : { is_user: true, mes: '用户极其' + i });
    });
    await seedChat();
    const cleanButton = page.getByRole('button', { name: '立即净化', exact: true });
    await cleanButton.click();
    await page.waitForFunction(() => document.querySelector('#vrl-refresh-status').textContent.includes('已净化 1 楼'));
    check('a blank count cleans just the latest assistant reply', await page.evaluate(() => {
        const { chat } = window.__host.ctx;
        return chat.at(-1).mes === '27' && chat.slice(0, -1).every(m => m.mes.includes('极其'));
    }));
    await click('settings');
    await floorCount.fill('12');
    await savePreferences();
    await seedChat();
    const beforeBatch = await page.evaluate(() => window.__saves);
    await cleanButton.click();
    await page.waitForFunction(() => document.querySelector('#vrl-refresh-status').textContent.includes('已净化 12 楼'));
    check('the configured count selects twelve assistants in one saved batch', await page.evaluate(previous => {
        const { chat } = window.__host.ctx;
        return window.__saves === previous + 1 && chat[1].mes === '极其1' && chat[3].mes === '极其3'
            && chat.filter(m => m.is_user).every(m => m.mes.startsWith('用户极其'))
            && chat.slice(4).filter(m => !m.is_user).every(m => !m.mes.includes('极其'));
    }, beforeBatch));

    for(const [width,height] of [[1920,1080],[768,1024],[390,844],[360,780]]){
        await page.setViewportSize({width,height});
        const layout=await page.locator('.vrl-main-dialog').evaluate(node=>{const b=node.getBoundingClientRect();return {left:b.left,right:b.right,top:b.top,bottom:b.bottom,width:innerWidth,height:innerHeight,overflow:node.scrollWidth>node.clientWidth+1}});
        check(`layout fits ${width}px`,layout.left>=0&&layout.top>=0&&layout.right<=width+.5&&layout.bottom<=height+.5&&!layout.overflow);
        if(width<=390){const rows=await page.locator('.vrl-preset-actions').evaluate(node=>[...node.children].map(child=>Math.round(child.getBoundingClientRect().top)));check(`preset actions stay on one row at ${width}px`,new Set(rows).size===1);}
        if(width===390)await page.screenshot({path:path.join(output,'mobile-preview.png')});
    }
    await click('settings');
    const mobileSettings = await preferences.evaluate(node => {
        const { left, right, top, bottom } = node.getBoundingClientRect();
        return left >= 0 && right <= innerWidth && top >= 0 && bottom <= innerHeight;
    });
    check('the main settings button and dialog fit the small mobile layout', mobileSettings);
    await preferences.getByRole('button', { name: '取消', exact: true }).click();
    await page.locator('.vrl-card').first().locator('[data-action="add-rule"]').click();
    await ruleDialog().locator('[name="targets"]').fill('示例');await ruleDialog().getByRole('button',{name:'保存规则',exact:true}).scrollIntoViewIfNeeded();
    check('mobile editor save control stays reachable',await ruleDialog().getByRole('button',{name:'保存规则',exact:true}).isVisible());
    await page.screenshot({path:path.join(output,'mobile-editor.png')});
    await ruleDialog().locator('[data-action="close"]').first().click();
    await page.setViewportSize({width:1360,height:960});
    // Normalize any CSS color syntax (rgb(), color(srgb …)) to rgb() including alpha via a 1px canvas.
    const panelColor=()=>page.locator('.vrl-main-dialog').evaluate(node=>{
        const ctx=Object.assign(document.createElement('canvas'),{width:1,height:1}).getContext('2d');
        ctx.fillStyle=getComputedStyle(node).backgroundColor;ctx.fillRect(0,0,1,1);
        const [r,g,b,a]=ctx.getImageData(0,0,1,1).data;
        return a===255?`rgb(${r}, ${g}, ${b})`:`rgba(${r}, ${g}, ${b}, ${a})`;
    });
    const htmlTheme=()=>page.evaluate(()=>document.documentElement.dataset.vrlTheme);
    check('the default palette ignores the tavern theme colors',await panelColor()==='rgb(28, 29, 32)'&&await htmlTheme()==='default');
    await click('settings');
    check('the palette setting starts on the built-in colors',await preferences.getByRole('radio',{name:'默认',exact:true}).isChecked());
    await preferences.getByRole('radio',{name:'跟随酒馆',exact:true}).check();
    check('choosing a palette previews it before saving',await htmlTheme()==='tavern'&&await panelColor()==='rgb(37, 39, 31)');
    await preferences.screenshot({path:path.join(output,'settings-preview.png')});
    await preferences.getByRole('button',{name:'取消',exact:true}).click();
    check('cancelling settings restores the saved palette',await htmlTheme()==='default'&&(await settings()).theme==='default');
    await click('settings');
    await preferences.getByRole('radio',{name:'跟随酒馆',exact:true}).check();
    await savePreferences();
    check('the follow-tavern palette is saved and uses the tavern tint',(await settings()).theme==='tavern'&&await panelColor()==='rgb(37, 39, 31)');
    await page.screenshot({path:path.join(output,'tavern-preview.png')});
    await page.evaluate(()=>document.documentElement.style.setProperty('--SmartThemeBlurTintColor','rgba(250, 249, 246, 0.55)'));
    check('a translucent tavern tint is drawn as an opaque panel',await panelColor()==='rgb(250, 249, 246)');
    await page.evaluate(()=>{document.documentElement.style.setProperty('--SmartThemeBlurTintColor','#faf9f6');document.documentElement.style.setProperty('--SmartThemeBodyColor','#292c25');document.documentElement.style.setProperty('--SmartThemeBorderColor','#deddd5');document.documentElement.style.setProperty('--SmartThemeQuoteColor','#86661e')});
    await page.waitForTimeout(350);
    await page.screenshot({path:path.join(output,'light-preview.png')});
    const primaryContrast=await page.locator('.vrl-main-dialog [data-action="refresh-body"]').evaluate(button=>{
        const canvas=document.createElement('canvas');canvas.width=canvas.height=1;
        const ctx=canvas.getContext('2d');
        function luminance(color){
            ctx.clearRect(0,0,1,1);ctx.fillStyle=color;ctx.fillRect(0,0,1,1);
            const channels=Array.from(ctx.getImageData(0,0,1,1).data).slice(0,3).map(byte=>{
                const value=byte/255;
                return value<=0.04045?value/12.92:((value+0.055)/1.055)**2.4;
            });
            return channels[0]*0.2126+channels[1]*0.7152+channels[2]*0.0722;
        }
        const {color,backgroundColor}=getComputedStyle(button);
        const [dark,light]=[luminance(color),luminance(backgroundColor)].sort((a,b)=>a-b);
        return (light+0.05)/(dark+0.05);
    });
    check(`light theme primary button contrast is readable (${primaryContrast.toFixed(2)}:1)`,primaryContrast>=4.5);
    await page.reload();await page.locator('#vrl-settings .vrl-settings-entry').waitFor();
    check('the saved palette is applied again after a reload',await htmlTheme()==='tavern');

    // A touch phone: coarse pointer, mobile viewport, same saved presets and chat.
    const seeded=await page.evaluate(()=>{const s=JSON.parse(sessionStorage.getItem('settings'));s.veridis_lite.theme='default';return [JSON.stringify(s),sessionStorage.getItem('chat')]});
    const phone=await browser.newContext({viewport:{width:390,height:844},deviceScaleFactor:2,isMobile:true,hasTouch:true});
    await phone.addInitScript(([s,c])=>{if(!sessionStorage.getItem('settings')){sessionStorage.setItem('settings',s);sessionStorage.setItem('chat',c)}},seeded);
    const touch=await phone.newPage();touch.on('pageerror',error=>errors.push(error.message));touch.on('dialog',dialog=>dialog.accept());
    await touch.route('**/*',serve);await touch.goto('http://veridis-lite.test/');
    await touch.locator('#vrl-settings .vrl-settings-entry').tap();await touch.locator('.vrl-main-dialog[open]').waitFor();
    const touchLayout=await touch.locator('.vrl-main-dialog').evaluate(node=>{
        const b=node.getBoundingClientRect(),scroll=node.querySelector('.vrl-main-scroll');
        const rows=[...node.querySelectorAll('.vrl-rule-row')].map(row=>row.getBoundingClientRect().right);
        const small=[...node.querySelectorAll('button:not([hidden]), summary, .vrl-check')].filter(el=>el.offsetParent&&el.getBoundingClientRect().height<35.5).length;
        return {full:b.left===0&&b.top===0&&Math.round(b.right)===innerWidth&&Math.round(b.bottom)===innerHeight,overflow:scroll.scrollWidth>scroll.clientWidth+1,rowsInside:rows.every(r=>r<=innerWidth),small};
    });
    check('touch phones get a full-screen window without sideways scrolling '+JSON.stringify(touchLayout),touchLayout.full&&!touchLayout.overflow&&touchLayout.rowsInside);
    check('touch targets are at least 36px tall',touchLayout.small===0);
    await touch.screenshot({path:path.join(output,'touch-preview.png')});
    await touch.locator('.vrl-main-dialog [data-action="show-comparison"]').tap();
    await touch.locator('.vrl-diff-body del').first().waitFor();
    const touchDiff=await touch.locator('.vrl-diff-dialog').evaluate(node=>{const b=node.getBoundingClientRect();return b.left===0&&Math.round(b.right)===innerWidth&&Math.round(b.bottom)===innerHeight});
    check('the comparison window is full-screen on a phone',touchDiff);
    check('the restore control is accessible on a touch phone', await touch.locator('.vrl-diff-dialog [data-restore]').evaluate(button => {
        const box = button.getBoundingClientRect();
        return !button.disabled && box.left >= 0 && box.right <= innerWidth && box.height >= 36;
    }));
    await touch.screenshot({path:path.join(output,'touch-comparison.png')});
    await touch.locator('.vrl-diff-dialog [data-close]').tap();
    await touch.locator('.vrl-main-dialog [data-action="settings"]').tap();
    const touchSettings=touch.getByRole('dialog',{name:'设置',exact:true});
    check('settings fit a touch phone',await touchSettings.evaluate(node=>{const b=node.getBoundingClientRect();return b.left>=0&&b.right<=innerWidth&&b.top>=0&&b.bottom<=innerHeight}));
    await touch.screenshot({path:path.join(output,'touch-settings.png')});
    await phone.close();
    await page.locator('#vrl-launcher').click();
    await checkPresetEditing();
    await checkComparisonActions();
    check('no uncaught browser errors',errors.length===0);
    console.log(JSON.stringify({checks:checks.length,results:checks,errors,scope:'headless Chromium; real extension source; simulated host and storage; no model calls or desktop control'},null,2));
}finally{
    fs.writeFileSync(path.join(output,'ui-results.json'),JSON.stringify({checks,errors},null,2));await browser.close();
}
