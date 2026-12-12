import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMessageCleaner } from '../src/runtime.js';
import { activePreset, createState } from '../src/model.js';
import { getHistory } from '../src/history.js';

class Events {
    events = new Map();
    on(key, fn) { if (!this.events.has(key)) this.events.set(key,[]);this.events.get(key).push(fn); }
    removeListener(key, fn) { this.events.set(key,this.events.get(key).filter(x=>x!==fn)); }
    async emit(key,...args) { for(const fn of [...(this.events.get(key)||[])]) await fn(...args); }
}
const types=Object.fromEntries(['GENERATION_STARTED','GENERATION_ENDED','GENERATION_STOPPED','MESSAGE_RECEIVED','MESSAGE_SWIPED','MESSAGE_EDITED','MESSAGE_UPDATED','CHARACTER_MESSAGE_RENDERED','CHAT_CHANGED'].map(k=>[k,k]));
function fixture(target='极其', replacement='') {
    const state = createState();
    const preset = { id: 'fixture-preset', name: '测试预设', rules: [
        { name: '示例', enabled: true, subRules: [{ mode: 'text', enabled: true, targets: [target], replacements: [replacement] }] },
    ] };
    state.presets.push(preset);
    state.activePresetId = preset.id;
    const bus=new Events(), timers=new Map(), warnings=[];let sequence=0,saves=0,updates=0;
    const host={chat:[],chatId:'test',saveChat:async()=>{saves++},updateMessageBlock:()=>{updates++}};
    const cleaner=createMessageCleaner({getContext:()=>host,getState:()=>state,eventSource:bus,eventTypes:types,
        notify:(message,kind)=>warnings.push({message,kind}),defer:fn=>{const id=++sequence;timers.set(id,fn);return id},cancelDefer:id=>timers.delete(id)});
    const tick=async()=>{const list=[...timers.values()];timers.clear();for(const fn of list)fn();await cleaner.flush()};
    const start=type=>bus.emit(types.GENERATION_STARTED,type||'normal',{},false);
    const receipt=(i,type)=>bus.emit(types.MESSAGE_RECEIVED,i,type||'normal');
    const end=()=>bus.emit(types.GENERATION_ENDED,host.chat.length);
    const message=text=>({is_user:false,mes:text,extra:{keep:true},swipe_id:0,swipes:[text],swipe_info:[{extra:{keep:true}}]});
    return {state,bus,host,cleaner,tick,start,receipt,end,message,warnings,get saves(){return saves},get updates(){return updates},get timerCount(){return timers.size}};
}

test('native nonstream order: reception before first Swipe materialization',async()=>{
    const f=fixture();await f.start();const m={is_user:false,mes:'他极其认真。',extra:{}};f.host.chat.push(m);
    await f.receipt(0);await f.tick();assert.equal(m.mes,'他极其认真。');
    m.swipe_id=0;m.swipes=[m.mes];await f.end();await f.tick();
    assert.equal(m.mes,'他认真。');assert.equal(m.swipes[0],m.mes);assert.equal(f.saves,1);f.cleaner.dispose();
});
test('native streaming order: generation end can precede reception',async()=>{
    const f=fixture();await f.start();const m=f.message('他极其认真。');f.host.chat.push(m);
    await f.end();await f.receipt(0);await f.tick();assert.equal(m.mes,'他认真。');assert.equal(f.saves,1);f.cleaner.dispose();
});
test('nonstream new Swipe waits for its real slot and preserves old branches',async()=>{
    const f=fixture();const m=f.message('旧极其回复');m.swipe_id=1;m.swipes.length=2;m.mes='新极其回复';f.host.chat.push(m);
    await f.start('swipe');await f.receipt(0,'swipe');await f.end();await f.tick();
    assert.equal(m.mes,'新极其回复');m.swipes[1]=m.mes;await f.tick();
    assert.equal(m.mes,'新回复');assert.equal(m.swipes[0],'旧极其回复');assert.equal(m.swipes[1],'新回复');f.cleaner.dispose();
});
test('ordinary replacement has no requirement for generation-start tracking',async()=>{
    const f=fixture();f.host.chat.push(f.message('极其'));await f.receipt(0);await f.tick();assert.equal(f.host.chat[0].mes,'');f.cleaner.dispose();
});
test('duplicate receipts do not apply a non-idempotent rule twice',async()=>{
    const f=fixture('a','aa');f.host.chat.push(f.message('a'));await f.receipt(0);await f.tick();await f.receipt(0);await f.tick();
    assert.equal(f.host.chat[0].mes,'aa');assert.equal(f.saves,1);f.cleaner.dispose();
});
test('continue processes appended text while preserving a previously cleaned prefix',async()=>{
    const f=fixture('a','aa'),m=f.message('aa');f.host.chat.push(m);await f.start('continue');m.mes+=' a';m.swipes[0]=m.mes;
    await f.receipt(0,'continue');await f.end();await f.tick();assert.equal(m.mes,'aa aa');f.cleaner.dispose();
});
test('modified continuation boundaries are rejected',async()=>{
    const f=fixture(),m=f.message('原文');f.host.chat.push(m);await f.start('continue');m.mes='不同的极其正文';await f.receipt(0);await f.end();await f.tick();
    assert.equal(m.mes,'不同的极其正文');assert.equal(f.saves,0);assert.equal(f.warnings.length,1);f.cleaner.dispose();
});
test('user, system, greetings and history are never automatically rewritten',async()=>{
    const f=fixture();f.host.chat.push({...f.message('极其'),is_user:true},{...f.message('极其'),is_system:true},f.message('极其'));
    await f.receipt(0);await f.receipt(1);await f.receipt(2,'first_message');await f.end();await f.tick();
    assert.ok(f.host.chat.every(m=>m.mes==='极其'));assert.equal(f.saves,0);f.cleaner.dispose();
});
test('chat switch, object replacement and branch switch reject stale targets',async()=>{
    for(const change of ['chat','object','branch']){
        const f=fixture(),m=f.message('极其');f.host.chat.push(m);await f.receipt(0);
        if(change==='chat') f.host.chatId='different';
        if(change==='object')f.host.chat[0]={...m};
        if(change==='branch'){m.swipes.push('其他极其分支');m.swipe_id=1;m.mes=m.swipes[1];}
        await f.tick();assert.equal(f.saves,0);assert.ok(m.mes.includes('极其'));f.cleaner.dispose();
    }
});
test('manual editing cancels a queued cleanup',async()=>{
    const f=fixture(),m=f.message('极其');f.host.chat.push(m);await f.receipt(0);await f.bus.emit(types.MESSAGE_EDITED,0);await f.tick();assert.equal(m.mes,'极其');f.cleaner.dispose();
});
test('master switch takes effect before a queued commit',async()=>{
    const f=fixture();f.host.chat.push(f.message('极其'));await f.receipt(0);f.state.enabled=false;await f.tick();assert.equal(f.saves,0);f.cleaner.dispose();
});
test('custom and Swipe metadata are preserved alongside the bounded comparison record',async()=>{
    const f=fixture(),m=f.message('极其');m.extra.display_text='old';m.swipe_info[0].extra.display_text='old';m.custom={keep:true};f.host.chat.push(m);
    await f.receipt(0);await f.tick();assert.equal(m.extra.keep,true);assert.equal(m.swipe_info[0].extra.keep,true);assert.deepEqual(m.custom,{keep:true});
    assert.equal(getHistory(m).before,'极其');assert.equal(getHistory(m).after,'');assert.deepEqual(m.extra.veridis_lite,m.swipe_info[0].extra.veridis_lite);assert.notEqual(m.extra.veridis_lite,m.swipe_info[0].extra.veridis_lite);f.cleaner.dispose();
});
test('unchanged text does not save or refresh the host',async()=>{
    const f=fixture();f.host.chat.push(f.message('正常正文'));await f.receipt(0);await f.tick();assert.equal(f.saves,0);assert.equal(f.updates,0);f.cleaner.dispose();
});
test('unmaterialized slots have a bounded retry budget and are not written',async()=>{
    const f=fixture(),m=f.message('极其');m.swipes=[];f.host.chat.push(m);await f.receipt(0);for(let i=0;i<40;i++)await f.tick();
    assert.equal(f.saves,0);assert.equal(f.timerCount,0);assert.equal(f.warnings.length,1);f.cleaner.dispose();
});
test('saving failures surface to the user',async()=>{
    const f=fixture();f.host.saveChat=async()=>{throw Error('offline')};f.host.chat.push(f.message('极其'));await f.receipt(0);await f.tick();
    assert.ok(f.warnings.some(w=>w.kind==='error'));f.cleaner.dispose();
});
test('disposing removes listeners and pending work',async()=>{
    const f=fixture();f.host.chat.push(f.message('极其'));await f.receipt(0);f.cleaner.dispose();await f.tick();assert.equal(f.saves,0);assert.ok([...f.bus.events.values()].every(list=>!list.length));
});

test('manual refresh applies newly added rules to the latest assistant only',async()=>{
    const f=fixture('甲','乙'),old=f.message('旧甲'),latest=f.message('新甲');
    f.host.chat.push(old,latest,{is_user:true,mes:'用户甲'});const result=await f.cleaner.refreshLatest();
    assert.equal(result.status,'applied');assert.equal(latest.mes,'新乙');assert.equal(latest.swipes[0],'新乙');assert.equal(old.mes,'旧甲');assert.equal(f.host.chat[2].mes,'用户甲');assert.equal(f.saves,1);f.cleaner.dispose();
});
test('manual refresh remains available when automatic processing is paused',async()=>{
    const f=fixture();f.state.enabled=false;f.host.chat.push(f.message('极其'));assert.equal((await f.cleaner.refreshLatest()).status,'applied');assert.equal(f.host.chat[0].mes,'');f.cleaner.dispose();
});
test('manual refresh re-evaluates current rules without accumulating earlier replacements',async()=>{
    const f=fixture('a','aa'),m=f.message('a');f.host.chat.push(m);await f.receipt(0);await f.tick();
    assert.equal((await f.cleaner.refreshLatest()).status,'unchanged');assert.equal(m.mes,'aa');
    activePreset(f.state).rules[0].subRules.push({mode:'text',enabled:true,targets:['z'],replacements:[]});
    assert.equal((await f.cleaner.refreshLatest()).status,'unchanged');assert.equal(m.mes,'aa');assert.equal(f.saves,1);f.cleaner.dispose();
});
test('manual refresh respects external edits and preserves appended content',async()=>{
    const f=fixture('甲','乙'),m=f.message('甲');f.host.chat.push(m);await f.receipt(0);await f.tick();
    m.mes+='\n<StatusPlaceHolderImpl/>';m.swipes[0]=m.mes;
    activePreset(f.state).rules[0].subRules[0].replacements=['丙'];await f.cleaner.refreshLatest();assert.equal(m.mes,'丙\n<StatusPlaceHolderImpl/>');
    m.mes='手动甲';m.swipes[0]=m.mes;await f.bus.emit(types.MESSAGE_EDITED,0);await f.cleaner.refreshLatest();assert.equal(m.mes,'手动丙');f.cleaner.dispose();
});
test('manual refresh after continuation uses the known original prefix without duplication',async()=>{
    const f=fixture('a','aa'),m=f.message('a');f.host.chat.push(m);await f.receipt(0);await f.tick();await f.start('continue');m.mes+=' a';m.swipes[0]=m.mes;await f.receipt(0,'continue');await f.end();await f.tick();
    assert.equal(m.mes,'aa aa');assert.equal((await f.cleaner.refreshLatest()).status,'unchanged');assert.equal(m.mes,'aa aa');f.cleaner.dispose();
});
test('manual refresh rejects active generation, bad rules and incomplete Swipe slots',async()=>{
    const f=fixture(),m=f.message('极其');f.host.chat.push(m);await f.start();assert.equal((await f.cleaner.refreshLatest()).status,'busy');await f.end();
    m.swipes=[];assert.equal((await f.cleaner.refreshLatest()).status,'busy');m.swipes=['极其'];
    activePreset(f.state).rules[0].subRules=[{mode:'regex',enabled:true,targets:['['],replacements:[]}];assert.equal((await f.cleaner.refreshLatest()).status,'error');assert.equal(m.mes,'极其');assert.equal(f.saves,0);f.cleaner.dispose();
});
test('manual refresh reports empty chats and failed saves without claiming success',async()=>{
    const f=fixture();assert.equal((await f.cleaner.refreshLatest()).status,'empty');f.host.chat.push(f.message('极其'));f.host.saveChat=async()=>{throw Error('offline')};assert.equal((await f.cleaner.refreshLatest()).status,'save-failed');f.cleaner.dispose();
});
test('a failed manual save can be retried without repeating the replacement',async()=>{
    const f=fixture('a','aa'),m=f.message('a');f.host.chat.push(m);f.host.saveChat=async()=>{throw Error('offline')};
    assert.equal((await f.cleaner.refreshLatest()).status,'save-failed');assert.equal(m.mes,'aa');let saved=0;f.host.saveChat=async()=>{saved++};
    assert.equal((await f.cleaner.refreshLatest()).status,'saved');assert.equal(m.mes,'aa');assert.equal(saved,1);f.cleaner.dispose();
});
test('a configured manual batch can exceed ten assistant replies and saves once', async () => {
    const f = fixture('甲', '乙');
    f.state.manualCleanLimit = 12;
    for (let i = 0; i < 14; i++) f.host.chat.push({ is_user: true, mes: '用户甲' }, f.message('回复甲' + i));
    const result = await f.cleaner.cleanRecent();
    assert.equal(result.changed, 12);
    assert.equal(f.saves, 1);
    assert.equal(f.host.chat[1].mes, '回复甲0');
    assert.equal(f.host.chat[3].mes, '回复甲1');
    for (let i = 2; i < 14; i++) assert.equal(f.host.chat[i * 2 + 1].mes, '回复乙' + i);
    assert.ok(f.host.chat.filter(m => m.is_user).every(m => m.mes === '用户甲'));
    f.cleaner.dispose();
});
test('beautification is notified after native formatting and before saving',async()=>{
    const f=fixture('甲','乙'),events=[];f.host.chat.push(f.message('甲'));
    f.host.updateMessageBlock=()=>events.push('native-format');f.bus.on(types.MESSAGE_UPDATED,id=>{assert.equal(id,0);events.push('beautify')});f.host.saveChat=async()=>events.push('save');
    await f.cleaner.cleanRecent();assert.deepEqual(events,['native-format','beautify','save']);f.cleaner.dispose();
});
test('manual cleanup re-notifies renderers even when there is no textual change',async()=>{
    const f=fixture();f.host.chat.push(f.message('普通正文'));let renders=0;f.bus.on(types.MESSAGE_UPDATED,()=>{renders++});
    await f.cleaner.cleanRecent();assert.equal(renders,1);assert.equal(f.saves,0);f.cleaner.dispose();
});
test('a long manual batch can be repeated after reload without compounding replacements', async () => {
    const f = fixture('a', 'aa');
    f.state.manualCleanLimit = 12;
    f.host.chat = Array.from({ length: 12 }, () => f.message('a'));
    await f.cleaner.cleanRecent();
    f.cleaner.dispose();
    f.host.chat = structuredClone(f.host.chat);
    const fresh = createMessageCleaner({ getContext: () => f.host, getState: () => f.state, eventSource: f.bus, eventTypes: types });
    assert.equal((await fresh.cleanRecent()).status, 'unchanged');
    assert.ok(f.host.chat.every(message => message.mes === 'aa' && message.swipes[0] === 'aa' && getHistory(message)?.before === 'a'));
    assert.equal(f.saves, 1);
    fresh.dispose();
});
test('renderer-owned appended content survives message update and is synchronized to Swipe',async()=>{
    const f=fixture('甲','乙'),m=f.message('甲');f.host.chat.push(m);f.bus.on(types.MESSAGE_UPDATED,()=>{m.mes+='\n<StatusPlaceHolderImpl/>'});
    await f.cleaner.cleanRecent();assert.equal(m.mes,'乙\n<StatusPlaceHolderImpl/>');assert.equal(m.swipes[0],m.mes);assert.equal(getHistory(m).after,'乙');f.cleaner.dispose();
});
test('a chat switch in a rendering callback stops the batch and never saves the other chat',async()=>{
    const f=fixture('甲','乙');f.host.chat.push(f.message('甲'),f.message('甲'));f.bus.on(types.MESSAGE_UPDATED,()=>{f.host.chat=[];f.host.chatId='other'});
    const result=await f.cleaner.cleanRecent();assert.equal(result.status,'stale');assert.equal(f.saves,0);f.cleaner.dispose();
});

test('appending prose by hand invalidates the old cleanup source even after reload', async () => {
    const f = fixture('小明', '小林');
    f.host.chat.push(f.message('小明'));
    await f.cleaner.cleanRecent();
    const edited = '小林是我手写的名字。';
    f.host.chat[0].mes = edited;
    f.host.chat[0].swipes[0] = edited;
    await f.bus.emit(types.MESSAGE_EDITED, 0);
    f.host.chat = structuredClone(f.host.chat);
    activePreset(f.state).rules[0].subRules[0].replacements = ['小李'];
    await f.cleaner.cleanRecent();
    assert.equal(f.host.chat[0].mes, edited);
    assert.equal(f.host.chat[0].swipes[0], edited);
    f.cleaner.dispose();
});

test('an empty, disabled or unrelated preset cannot revert a previous cleanup', async () => {
    const f = fixture('甲', '乙');
    const message = f.message('甲');
    f.host.chat.push(message);
    await f.cleaner.cleanRecent();
    const clean = structuredClone(message);
    const preset = activePreset(f.state);
    const group = preset.rules[0];
    group.enabled = false;
    assert.match((await f.cleaner.cleanRecent()).message, /没有启用的规则/);
    group.enabled = true;
    group.subRules[0].enabled = false;
    assert.equal((await f.cleaner.cleanRecent()).status, 'empty');
    group.subRules[0].enabled = true;
    group.subRules[0].targets = ['丙'];
    assert.equal((await f.cleaner.cleanRecent()).status, 'unchanged');
    preset.rules = [];
    assert.equal((await f.cleaner.cleanRecent()).status, 'empty');
    assert.deepEqual(message, clean);
    assert.equal(f.saves, 1);
    f.cleaner.dispose();
});

test('a single confirmed restoration keeps protected data, the other Swipe and other replies intact', async () => {
    const f = fixture('甲', '乙');
    const message = f.message('甲');
    message.swipes.push('其他甲');
    const other = f.message('甲');
    f.host.chat.push(message, other);
    await f.cleaner.cleanRecent({ limit: 2 });
    const previousOther = structuredClone(other);
    const suffix = '\n<StatusPlaceHolderImpl/>';
    message.mes += suffix;
    message.swipes[0] = message.mes;
    const selection = { index: 0, message, branchKey: 'swipe:0', history: getHistory(message) };
    const result = await f.cleaner.restoreOriginal(selection);
    assert.equal(result.status, 'applied');
    assert.equal(message.mes, '甲' + suffix);
    assert.deepEqual(message.swipes, [message.mes, '其他甲']);
    assert.equal(getHistory(message), null);
    assert.equal(message.swipe_info[0].extra.veridis_lite, undefined);
    assert.equal(message.swipe_info[0].extra.keep, true);
    assert.deepEqual(other, previousOther);
    assert.equal((await f.cleaner.restoreOriginal(selection)).status, 'stale');
    assert.equal(f.saves, 2);
    f.cleaner.dispose();
});

test('restoration rejects a stale message, edited content, a new Swipe or a busy host', async () => {
    const f = fixture('甲', '乙');
    const message = f.message('甲');
    f.host.chat.push(message);
    await f.cleaner.cleanRecent();
    const selection = { index: 0, message, branchKey: 'swipe:0', history: getHistory(message) };
    await f.start();
    assert.equal((await f.cleaner.restoreOriginal(selection)).status, 'busy');
    await f.end();
    message.mes = '乙，已编辑';
    assert.equal((await f.cleaner.restoreOriginal(selection)).status, 'stale');
    assert.equal(message.mes, '乙，已编辑');
    message.swipes.push('乙');
    message.mes = '乙';
    message.swipe_id = 1;
    assert.equal((await f.cleaner.restoreOriginal(selection)).status, 'stale');
    message.swipe_id = 0;
    f.host.chat.unshift(f.message('前一条'));
    assert.equal((await f.cleaner.restoreOriginal(selection)).status, 'stale');
    assert.equal(message.mes, '乙');
    assert.equal(f.saves, 1);
    f.cleaner.dispose();
});

test('failed restoration can be retried from the same comparison', async () => {
    const f = fixture('甲', '乙');
    const message = f.message('甲');
    f.host.chat.push(message);
    await f.cleaner.cleanRecent();
    const restore = () => f.cleaner.restoreOriginal({ index: 0, message, branchKey: 'swipe:0', history: getHistory(message) });
    message.extra.display_text = '当前显示';
    message.swipe_info[0].extra.display_text = '当前分支显示';
    const save = f.host.saveChat;
    f.host.saveChat = async () => { throw Error('offline'); };
    assert.equal((await restore()).status, 'save-failed');
    assert.equal(message.mes, '乙');
    assert.equal(message.swipes[0], '乙');
    assert.equal(getHistory(message).before, '甲');
    assert.equal(message.extra.display_text, '当前显示');
    assert.equal(message.swipe_info[0].extra.display_text, '当前分支显示');
    f.host.saveChat = save;
    assert.equal((await restore()).status, 'applied');
    assert.equal(message.mes, '甲');
    f.cleaner.dispose();
});

test('a renderer suffix does not make duplicate receipts clean the same text twice', async () => {
    const f = fixture('暖', '暖暖');
    const message = f.message('暖');
    f.host.chat.push(message);
    f.bus.on(types.MESSAGE_UPDATED, () => { message.mes += '\n<StatusPlaceHolderImpl/>'; });
    await f.receipt(0);
    await f.tick();
    await f.receipt(0);
    await f.tick();
    f.host.chat = structuredClone(f.host.chat);
    await f.receipt(0);
    await f.tick();
    assert.equal(f.host.chat[0].mes, '暖暖\n<StatusPlaceHolderImpl/>');
    assert.equal(f.saves, 1);
    f.cleaner.dispose();
});

test('a failed save after a renderer-only change retries the write without a second render', async () => {
    const f = fixture('甲', '乙');
    const message = f.message('普通正文');
    message.extra.display_text = '原显示';
    f.host.chat.push(message);
    f.bus.on(types.MESSAGE_UPDATED, () => { message.mes += '<StatusPlaceHolderImpl/>'; });
    const save = f.host.saveChat;
    f.host.saveChat = async () => { throw Error('offline'); };
    assert.equal((await f.cleaner.cleanRecent()).status, 'save-failed');
    f.host.saveChat = save;
    assert.equal((await f.cleaner.cleanRecent()).status, 'saved');
    assert.equal(message.mes, '普通正文<StatusPlaceHolderImpl/>');
    assert.equal(message.extra.display_text, '原显示');
    assert.equal(f.saves, 1);
    f.cleaner.dispose();
});

test('an unready Swipe is reported even when all other replies are unchanged', async () => {
    const f = fixture();
    f.host.chat.push(f.message('普通正文'), { ...f.message('极其'), swipes: [] });
    const result = await f.cleaner.cleanRecent({ limit: 2 });
    assert.equal(result.skipped, 1);
    assert.match(result.message, /已检查 1 楼.*跳过 1 楼/);
    assert.equal(f.saves, 0);
    f.cleaner.dispose();
});

test('editing the second queued reply during the first render cancels the stale task', async () => {
    const f = fixture('甲', '乙');
    const next = f.message('甲');
    f.host.chat.push(f.message('甲'), next);
    await f.receipt(0);
    await f.receipt(1);
    f.bus.on(types.MESSAGE_UPDATED, async index => {
        if (index !== 0) return;
        next.mes = '手改甲';
        next.swipes[0] = next.mes;
        await f.bus.emit(types.MESSAGE_EDITED, 1);
    });
    await f.tick();
    assert.equal(next.mes, '手改甲');
    assert.equal(f.saves, 1);
    f.cleaner.dispose();
});

test('switching chats during host formatting cancels the renderer notification', async () => {
    const f = fixture();
    f.host.chat.push(f.message('极其'));
    f.host.updateMessageBlock = () => { f.host.chat = [f.message('另一聊天')]; };
    let notifications = 0;
    f.bus.on(types.MESSAGE_UPDATED, () => notifications++);
    assert.equal((await f.cleaner.cleanRecent()).status, 'stale');
    assert.equal(notifications, 0);
    assert.equal(f.saves, 0);
    f.cleaner.dispose();
});

test('a late continuation without a start event only processes an identifiable suffix', async () => {
    const f = fixture('a', 'aa');
    const message = f.message('a');
    f.host.chat.push(message);
    await f.receipt(0);
    await f.tick();
    message.mes += ' a';
    await f.receipt(0, 'continue');
    await f.tick();
    assert.equal(message.mes, 'aa aa');
    assert.equal(getHistory(message).before, 'a a');
    f.host.chat.push(f.message('aa a'));
    await f.receipt(1, 'continue');
    await f.tick();
    assert.equal(f.host.chat[1].mes, 'aa a');
    assert.match(f.warnings[0].message, /续写起点/);
    f.cleaner.dispose();
});

test('a continuation cannot cross to a different Swipe with the same prefix', async () => {
    const f = fixture('甲', '乙');
    const message = f.message('甲');
    f.host.chat.push(message);
    await f.start('continue');
    message.swipes.push('甲新甲');
    message.swipe_id = 1;
    message.mes = message.swipes[1];
    await f.bus.emit(types.MESSAGE_SWIPED, 0);
    await f.receipt(0, 'continue');
    await f.end();
    await f.tick();
    assert.deepEqual(message.swipes, ['甲', '甲新甲']);
    assert.equal(f.saves, 0);
    f.cleaner.dispose();
});
