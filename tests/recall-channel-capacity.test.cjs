const test=require('node:test'),assert=require('node:assert/strict');
const path=require('node:path'),fs=require('node:fs'),vm=require('node:vm');
const env={window:{}};
vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../assets/js/channel-capacity.js'),'utf8'),env);
const {makeSession,declaration}=env.window.RPHubChannelCapacity;
const body=(n=96000)=>[{role:'system',content:'甲'.repeat(n-4)},{role:'user',content:'合成消息'}];

test('declared input and total differ, use tighter manual/route bound',()=>{
  const b=body(), input=makeSession({declared:{input:128000}}), total=makeSession({declared:{total:128000}});
  assert.equal(input.room(b).inputLimit,128000);
  assert.equal(total.room(b).inputLimit,123904);
  assert.equal(input.room(b).total-total.room(b).total,4096);
  const both=makeSession({declared:{input:128000,total:150000},manual:{kind:'total',value:125000}});
  assert.equal(both.room(b).inputLimit,120904);
  assert.equal(declaration({id:'model with 1M in alias',max_tokens:250000}).input,null);
  assert.equal(declaration({id:'other',max_tokens:250000}).total,null);
  assert.equal(declaration({inputTokenLimit:94000,max_input_tokens:92000,context_length:128000,top_provider:{context_length:120000}}).total,120000);
  assert.equal(declaration({max_input_tokens:0,inputTokenLimit:'90000'}).input,null);
  assert.equal(makeSession({declared:{input:1000000}}).room(b).total,9000);
});

test('unknown routes preserve short compatibility; long uncertainty differs from declared insufficiency',()=>{
  const s=makeSession({}), b=body();
  assert.equal(s.room(b).reason,'capacity_unknown');
  assert.equal(s.room(body(20)).total,9000);
  assert.equal(makeSession({manual:{kind:'input',value:119000}}).room(b).reason,'capacity_insufficient');
  assert.equal(makeSession({manual:{kind:'total',value:1}}).room(b).total,0);
});

test('only two comparable numeric receipts permit conservative local calibration',()=>{
  const rows=[],s=makeSession({declared:{input:96000},observations:rows}),b=body();
  const m=s.measure(b);
  s.record(m,82000);assert.equal(s.room(b).calibrated,false);
  s.record(m,81500);assert.equal(s.room(b).calibrated,true);
  assert.ok(s.room(b).total>1000 && s.room(b).total<=9000);
  assert.equal(s.room(b,[{type:'function',function:{name:'tool_grep'}}]).calibrated,false);
  assert.equal(s.room([{role:'user',content:[{type:'image_url',image_url:{url:'data:image/png;base64,fake'}},{type:'text',text:'甲'.repeat(96000)}]}]).calibrated,false);
  assert.equal(s.room([{role:'user',content:'ABCD'.repeat(80000)}]).calibrated,false);
  const unknown=makeSession({observations:rows});
  assert.equal(unknown.room(b).limitSource,'observed');
  assert.equal(unknown.room(b).reason,'capacity_unknown');
  assert.ok(unknown.room(body(81000)).total>0);
  assert.deepEqual(Object.keys(rows[0]).sort(),['hanRatio','images','inputTokens','localTokens','recordedAt','toolShape']);
  s.record(m,0);assert.equal(rows.length,2);
  s.record(m,118000);assert.equal(s.room(b).calibrated,false);
  rows.pop(); rows.forEach(row=>row.recordedAt-=86400001);
  assert.equal(s.room(b).calibrated,false);
});

test('wire accounting includes tool envelopes, media, results and reasoning/signatures',()=>{
  const s=makeSession({declared:{total:140000}}), b=body(), basic=s.measure(b);
  const tools=[{type:'function',function:{name:'output_reply',description:'a'.repeat(2000)}}];
  const extra=[...b,{role:'assistant',content:'',tool_calls:[{id:'call',function:{arguments:'甲'.repeat(1000)}}],reasoning_content:'signature'.repeat(1000)},
    {role:'tool',tool_call_id:'call',content:'乙'.repeat(3000)}, {role:'user',content:[{type:'image_url',image_url:{url:'data:fake'}}]}];
  assert.ok(s.measure(extra,tools).localTokens-basic.localTokens>8000);
  assert.equal(s.room(b,tools,{toolReserve:350}).available,s.room(b,tools).available-350);
});

test('calibrate only from an unambiguous, complete input count on this receipt',()=>{
  const {calibrationInput}=env.window.RPHubChannelCapacity;
  assert.equal(calibrationInput({prompt_tokens:82000,prompt_tokens_details:{cached_tokens:61000}}),82000);
  assert.equal(calibrationInput({promptTokenCount:81513,cachedContentTokenCount:60000}),81513);
  assert.equal(calibrationInput({input_tokens:82000,input_tokens_details:{cached_tokens:61000},output_tokens:150,total_tokens:82150}),82000);
  assert.equal(calibrationInput({input_tokens:11000,cache_read_input_tokens:60000,cache_creation_input_tokens:10000}),81000);
  assert.equal(calibrationInput({input_tokens:82000,output_tokens:10,total_tokens:82010}),82000);
  for(const usage of [null,{},{input_tokens:11000},{total_tokens:90000,output_tokens:1000},
    {cache_read_input_tokens:60000,cache_creation_input_tokens:10000},
    {prompt_tokens:400,promptTokenCount:200},{prompt_tokens:400,prompt_tokens_details:{cached_tokens:400}},
    {input_tokens:400,input_tokens_details:{cached_tokens:405}},
    {input_tokens:1000,input_tokens_details:{cached_tokens:500},output_tokens:50,total_tokens:1550},
    {input_tokens:60000,cache_read_input_tokens:61000},{input_tokens:0,cache_read_input_tokens:60000,cache_creation_input_tokens:0},
    {input_tokens:5000,input_tokens_details:{cached_tokens:300},cache_read_input_tokens:400,cache_creation_input_tokens:0}]){
    assert.equal(calibrationInput(usage),null);
  }
});
