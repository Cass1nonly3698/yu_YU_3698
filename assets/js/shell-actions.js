(function(){
    const {ref,shallowRef,computed,watch,onMounted,onBeforeUnmount,nextTick}=Vue;
    window.useShoreShells=function({owner,world,history,branchNames,user,character,ready,db,zone,render,jobUrl,busy,view,navigate,backToList,goChat,renderLimit,toast,loadWorld,hasDraft}){
        const S=window.ShoreShells, items=shallowRef([]),working=ref(false),flash=ref(''),notice=ref(''),removed=shallowRef(null),date=ref(''),calendarDay=ref('');
        const returnSource=ref(null),shellVisit=ref(0);
        const shellReturn=computed(()=>returnSource.value?.world===world.value && returnSource.value?.owner===owner.value && view.value==='chat');
        watch(view,v=>{if(v!=='chat')returnSource.value=null;});
        watch([owner,world],()=>{returnSource.value=null;});
        function returnToShells(){if(shellReturn.value){returnSource.value=null;backToList();}}
        let generation=0,timer,flashTimer,channel;
        const module=()=>import('./shell-snapshot.js?v=1');
        async function refresh(){const n=++generation;
            if(!ready.value || !owner.value){items.value=[];return;}
            const c=await S.read(db());
            if(n===generation)items.value=c.items.filter(i=>i.owner===owner.value);
        }
        function sync(){refresh().catch(()=>{items.value=[];});}
        watch([ready,owner],()=>{items.value=[];removed.value=null;notice.value='';sync();});
        onMounted(()=>{window.addEventListener('focus',sync);document.addEventListener('visibilitychange',sync);
            if(typeof BroadcastChannel==='function'){channel=new BroadcastChannel('shore-shells-v1');channel.onmessage=sync;}});
        onBeforeUnmount(()=>{generation++;channel?.close();window.removeEventListener('focus',sync);document.removeEventListener('visibilitychange',sync);clearTimeout(timer);clearTimeout(flashTimer);});
        async function changed(){channel?.postMessage('refresh');await refresh();}
        const identities=computed(()=>{
            const counts=new Map();
            for(const r of history.value){const k=JSON.stringify([r.role,String(r.id??'')]);counts.set(k,(counts.get(k)||0)+1);}
            return counts;
        });
        const bySource=computed(()=>new Map(items.value.filter(i=>i.world===world.value).map(i=>[i.source.key,i])));
        const legacyByRow=shallowRef(new Map());
        let remap=0;
        // Old imports can acquire an ID when the existing memory system next sees the message.
        // Recheck only matching prefixes, and publish a match only if the full text is unique.
        watch(()=>[bySource.value,identities.value],async()=>{
            const tag=++remap;
            legacyByRow.value=new Map();
            const legacy=[...bySource.value.values()].filter(i=>!i.source.id || i.source.key!==JSON.stringify([i.reply.role,i.source.id]));
            if(!legacy.length)return;
            const rows=history.value,result=new Map();
            try{
                const snap=await module();
                for(const item of legacy){
                    const at=await snap.locate(item,rows);
                    if(tag!==remap)return;
                    if(at>=0)result.set(at,item);
                }
                legacyByRow.value=result;
            }catch(_){/* An unverifiable imported message retains its archived copy. */}
        },{immediate:true});
        function status(row,index){
            const id=String(row.id??''),k=JSON.stringify([row.role,id]);
            return (id && identities.value.get(k)===1 && bySource.value.get(k)) || legacyByRow.value.get(index);
        }
        function tell(text,undo=null){clearTimeout(timer);notice.value=text;removed.value=undo;
            timer=setTimeout(()=>{notice.value='';removed.value=null;},undo?9000:1050);}
        async function drop(item){
            if(working.value)return;
            const who=owner.value;working.value=true;
            try{const r=await S.remove(db(),item.id,who,()=>owner.value===who);
                await changed();tell('已取消收藏',r);}
            catch(e){toast(e.message,'warning');}finally{working.value=false;}
        }
        async function restore(){
            const last=removed.value;if(!last||working.value)return;working.value=true;
            try{await S.undo(db(),last,()=>owner.value===last.item.owner);await changed();tell('已恢复收藏');}
            catch(e){toast(e.message,'warning');}finally{working.value=false;}
        }
        async function toggle(row,index,ev){
            const existing=status(row,index);if(existing)return drop(existing);
            if(working.value || !owner.value)return;
            if(busy()){toast('请等当前回复完成后再拾取','warning');return;}
            const who=owner.value,w=world.value,rows=history.value,original=row.content;
            const previous=rows.slice(0,index).findLastIndex(m=>m.role==='user');
            const contextText=rows[previous]?.content;
            const current=()=>who===owner.value && w===world.value && rows===history.value && rows[index]===row && row.content===original && rows[previous]?.content===contextText;
            const rowElement=ev.currentTarget.closest('[data-chat-index]');
            const contextElement=previous>=0?rowElement.parentElement.querySelector('[data-chat-index="'+previous+'"]'):null;
            working.value=true;
            try{
                const snap=await module();
                for(const old of bySource.value.values()){
                    if((!old.source.id || old.source.key!==JSON.stringify([old.reply.role,old.source.id])) &&
                        old.reply.role===row.role && await snap.locate(old,rows)===index){
                        tell('这条消息已收藏');return;
                    }
                }
                const {item,images}=await snap.capture({rows,index,rowElement,contextElement,render,owner:who,world:w,
                    worldName:branchNames.value.find(b=>b.id===w)?.name||w,userName:user.name,charName:character.value.name,zone:zone(),finishedImage:jobUrl});
                const r=await S.save(db(),item,images,current);
                await changed();if(r.changed){flash.value=item.id;clearTimeout(flashTimer);flashTimer=setTimeout(()=>flash.value='',1030);tell('这一刻已拾起');}
            }catch(e){toast(e.message||'收藏未能保存','warning');}finally{working.value=false;}
        }
        async function rename(item,title){try{
            await S.rename(db(),item.id,item.owner,item.title,title,()=>owner.value===item.owner);
            await changed();
        }catch(e){toast(e.message,'warning');}}
        function open(day=''){shellVisit.value++; date.value=day;calendarDay.value=day;navigate('shells');}
        async function locate(item){
            try{
                const who=owner.value,scope=world.value,valid=()=>who===owner.value && view.value==='shells' && !busy();
                if(who!==item.owner || !valid())throw Error('请等待当前操作结束');
                if(!branchNames.value.some(b=>b.id===item.world))throw Error('原世界已不存在，无法定位原文');
                const snap=await module(),rows=scope===item.world?history.value:await loadWorld(item.world);
                if(!Array.isArray(rows)||await snap.locate(item,rows)<0)throw Error('原消息已不存在或无法唯一核对，无法定位原文');
                if(scope!==item.world && hasDraft())throw Error('图片正在读取，请稍后再定位');
                if(!valid() || world.value!==scope)return;
                if(!await goChat(item.world))return;
                if(owner.value!==who || world.value!==item.world)return;
                const at=await snap.locate(item,history.value);if(at<0)throw Error('原消息已变化，无法定位原文');
                renderLimit.value=Math.max(renderLimit.value,history.value.length-at);
                await nextTick();await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
                const el=document.querySelector('[data-chat-index="'+at+'"]');if(!el)throw Error('原消息暂时无法显示');
                returnSource.value={owner:who,world:item.world,from:scope};
                el.scrollIntoView({block:'center',behavior:'instant'});el.classList.add('shell-location');setTimeout(()=>el.classList.remove('shell-location'),1600);
            }catch(e){toast(e.message,'warning');}
        }
        return {shellVisit,shellReturn,returnToShells,shellItems:items,shellFlash:flash,shellNotice:notice,shellUndo:removed,shellDate:date,shellCalendarDay:calendarDay,
            shellStatus:status,toggleShell:toggle,removeShell:drop,undoShell:restore,renameShell:rename,openShells:open,locateShell:locate};
    };
})();
