// Client-side capacity accounting. Sessions live for one generation. Only numeric
// observations survive a session, in RAM and scoped to one model and channel.
(() => {
    'use strict';
    const positive = n => Number.isSafeInteger(n) && n > 0;
    const safeLimit = n => positive(n) ? n : null;
    function declaration(entry) {
        // context_length is a combined window. Input limits expressed by the
        // route already exclude its output allowance.
        const lower = (...n) => n.filter(positive).length ? Math.min(...n.filter(positive)) : null;
        return {
            input: lower(entry?.inputTokenLimit, entry?.max_input_tokens),
            total: lower(entry?.context_length, entry?.top_provider?.context_length)
        };
    }
    function textSize(text) {
        let weight=0, han=0;
        for(let i=0;i<text.length;i++){
            const cp=text.charCodeAt(i);
            if(cp<128){
                const word=cp===9 || cp===32 || cp>=48 && cp<=57 || cp>=65 && cp<=90 || cp>=97 && cp<=122;
                weight+=word ? .33 : .65;
            }else if(cp>=0x3400 && cp<=0x9fff){weight+=1.25;han++;}
            else if(cp>=0xd800 && cp<=0xdbff && text.charCodeAt(i+1)>=0xdc00 && text.charCodeAt(i+1)<=0xdfff){weight+=2.5;i++;}
            else weight+=1.2;
        }
        return {tokens:Math.ceil(weight),han};
    }
    function makeSession({declared={},manual,observations=[],current=()=>true,outputReserve=4096}) {
        const manualInput=manual?.kind==='input' ? safeLimit(manual.value) : null;
        const manualTotal=manual?.kind==='total' ? safeLimit(manual.value) : null;
        const capInputs=[safeLimit(declared.input),manualInput].filter(positive);
        const capWindows=[safeLimit(declared.total),manualTotal].filter(positive);
        const combined=capWindows.length ? Math.min(...capWindows) : null;
        const inputOnly=capInputs.length ? Math.min(...capInputs) : null;
        const combinedInput=combined===null ? Infinity : Math.max(0,combined-outputReserve);
        const hardLimit=inputOnly===null && combined===null ? null : Math.min(inputOnly ?? Infinity,combinedInput);
        const source=manualInput || manualTotal ? (positive(declared.input)||positive(declared.total)?'manual+channel':'manual') : 'channel';
        const cache=new Map();
        let cacheChars=0;
        function count(text) {
            const cached=cache.get(text); if(cached)return cached;
            const size=textSize(text);
            if(text.length>=24 && cache.size<2048 && cacheChars+text.length<=2000000) {
                cache.set(text,size);cacheChars+=text.length;
            }
            return size;
        }
        function measure(messages,tools=[]) {
            let localTokens=0,han=0,textLength=0,images=0,results=0,signatures=0;
            const add=text=>{
                if(typeof text!=='string')return;
                const n=count(text);localTokens+=n.tokens;han+=n.han;textLength+=text.length;
            };
            const json=o=>{if(o!=null)add(JSON.stringify(o));};
            json(tools);
            for(const m of messages) {
                localTokens+=8; add(m.name);add(m.tool_call_id);json(m.tool_calls);
                if(m.role==='tool')results++;
                if(m.reasoning || m.reasoning_details || m.reasoning_content || m.extra_content)signatures++;
                json(m.reasoning_details);json(m.extra_content);add(m.reasoning);add(m.reasoning_content);
                if(Array.isArray(m.content)){
                    for(const part of m.content){
                        if(part?.type==='image_url'){images++;localTokens+=1536;}
                        else if(typeof part?.text==='string')add(part.text);
                        else json(part);
                    }
                }else add(m.content);
            }
            // Separate raw text, Gemini's input wrapper and actual result chains.
            const toolShape=[tools.length,results,signatures].join('/');
            return {localTokens,hanRatio:han/Math.max(1,textLength),images,toolShape};
        }
        const comparable=(a,b)=>!a.images && !b.images && a.toolShape===b.toolShape &&
            Math.abs(a.hanRatio-b.hanRatio)<=.08 && a.localTokens>=b.localTokens*.8 && a.localTokens<=b.localTokens*1.25;
        function room(messages,tools=[],{toolReserve=0}={}) {
            const reading=measure(messages,tools);
            const now=Date.now();
            const matching=observations.filter(s=>s.recordedAt<=now && now-s.recordedAt<86400000 && comparable(s,reading));
            // Never use unrelated historical usage or a single conversion ratio.
            let ratio=1,calibrated=false;
            if(matching.length>=2){
                const rates=matching.map(s=>s.inputTokens/s.localTokens), upper=Math.max(...rates);
                if(upper/Math.min(...rates)<=1.2){ratio=upper*1.05;calibrated=true;}
            }
            const baseTokens=Math.ceil(reading.localTokens*ratio);
            let inputLimit=hardLimit,limitSource=source;
            const legacyInput=32768-4096;
            if(inputLimit===null){
                const proven=calibrated ? Math.max(...matching.map(s=>s.inputTokens)) : 0;
                if(proven>legacyInput){inputLimit=proven;limitSource='observed';}
                else if(reading.localTokens+256<=legacyInput){inputLimit=legacyInput;limitSource='compat';}
                else limitSource='unknown';
            }
            const margin=Math.max(256,limitSource==='compat'?0:Math.ceil(baseTokens*.025));
            toolReserve=Math.max(0,Number.isFinite(toolReserve)?Math.ceil(toolReserve):0);
            const available=(inputLimit ?? 0)-baseTokens-margin-toolReserve;
            const total=current() ? Math.max(0,Math.min(9000,Math.floor(available/Math.max(1,ratio)))) : 0;
            const uncertain=limitSource==='unknown'||limitSource==='observed'||limitSource==='compat';
            return {total,available,baseTokens,inputLimit,limitSource,localTokens:reading.localTokens,
                calibrated,margin,toolReserve,outputReserve:limitSource==='compat'?4096:combined!==null && combinedInput<= (inputOnly??Infinity)?outputReserve:0,
                rawInputExceeded:hardLimit!==null && baseTokens>hardLimit,
                baseExceeded:hardLimit!==null && baseTokens+margin>hardLimit,
                reason:total>0?null:uncertain?'capacity_unknown':'capacity_insufficient'};
        }
        function record(measurement,inputTokens) {
            if(!current() || !measurement || measurement.images || !positive(inputTokens) || measurement.localTokens<128) return;
            const rate=inputTokens/measurement.localTokens;
            if(rate<.25 || rate>4 || !Number.isFinite(rate))return;
            const {localTokens,hanRatio,images,toolShape}=measurement;
            observations.push({localTokens,hanRatio,images,toolShape,inputTokens,recordedAt:Date.now()});
            if(observations.length>24)observations.shift();
        }
        return {measure,room,record,current};
    }
    // Calibration compares the entire local request with an entire provider input.
    // Billing compatibility accepts additional partial or ambiguous usage shapes.
    function calibrationInput(usage) {
        if (!usage || typeof usage!=='object') return null;
        const count=n=>Number.isSafeInteger(n) && n>=0;
        const explicit=[usage.prompt_tokens,usage.promptTokenCount].filter(n=>n!==undefined);
        if (explicit.length) {
            const input=explicit[0];
            if (!positive(input) || !explicit.every(n=>n===input)) return null;
            const caches=[usage.prompt_tokens_details?.cached_tokens,usage.cachedContentTokenCount];
            return caches.every(n=>n===undefined || (count(n) && n<input)) ? input : null;
        }
        const input=usage.input_tokens, output=usage.output_tokens, total=usage.total_tokens;
        if (!positive(input)) return null;
        const cached=usage.input_tokens_details?.cached_tokens;
        const read=usage.cache_read_input_tokens, created=usage.cache_creation_input_tokens;
        let full;
        if (read!==undefined || created!==undefined) {
            // Separate cache buckets describe non-overlapping native input segments.
            if (usage.input_tokens_details!==undefined || !count(read) || !count(created)) return null;
            full=input+read+created;
        } else if (cached!==undefined) {
            // Responses-style cached_tokens is a subset of the reported input.
            if (!count(cached) || cached>=input) return null;
            full=input;
        } else {
            // A bare input_tokens from a gateway is usable only when the total reconciles.
            if (!count(output) || !count(total) || total!==input+output) return null;
            full=input;
        }
        if (total!==undefined && (!count(total) || !count(output) || total!==full+output)) return null;
        return positive(full) ? full : null;
    }
    window.RPHubChannelCapacity=Object.freeze({makeSession,declaration,calibrationInput});
})();
