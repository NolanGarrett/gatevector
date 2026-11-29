import {AppLocationAccuracy} from '@evenrealities/even_hub_sdk';

// One owner for the SDK subscription shared by legacy vicinity and new airport mode.
export function locationSession({getBridge,isVisible,getMode,onFix,onState,onPause}){
  let running='',live=false,unsubscribe,timer,epoch=0,work=Promise.resolve(),lastPush=0;
  const want=()=>getBridge()&&isVisible()?getMode():'';
  const valid=(id,mode)=>id===epoch&&want()===mode;
  function sync(force=false){
    const mode=want();
    if(!force&&mode===running)return work;
    const id=++epoch;
    clearTimeout(timer);unsubscribe?.();unsubscribe=undefined;
    running=mode;lastPush=0;onPause();
    work=work.catch(()=>{}).then(async()=>{
      const bridge=getBridge();if(!bridge)return;
      if(live){live=false;try{await bridge.stopAppLocationUpdates();}catch{/* host may already be suspended */}}
      if(!mode||!valid(id,mode))return;
      const automatic=mode==='airport';
      const accuracy=automatic?AppLocationAccuracy.High:AppLocationAccuracy.Medium;
      let received=false;
      const accept=fix=>{if(valid(id,mode)&&fix){received=true;onFix(fix,mode);}};
      const once=async()=>{let fix;try{fix=await bridge.getAppLocation({accuracy,timeoutMs:6500});}catch{/* unavailable */}accept(fix);return Boolean(fix);};
      unsubscribe=bridge.onAppLocationChanged(fix=>{if(valid(id,mode)){lastPush=Date.now();accept(fix);}});
      onState('waiting',mode);
      const initial=automatic?await once():false;
      if(!valid(id,mode))return;
      try{live=await bridge.startAppLocationUpdates({accuracy,intervalMs:automatic?5000:4000,distanceFilter:automatic?0:15});}catch{/* unavailable */}
      if(!valid(id,mode))return;
      if(!received)onState(live?'waiting':initial?'waiting':'unavailable',mode);
      if(!live){unsubscribe?.();unsubscribe=undefined;}
      // Some hosts suppress stationary pushes even at a zero distance filter. A fresh one-shot can corroborate; replayed timestamps never do.
      const pulse=async()=>{
        if(!valid(id,mode))return;
        if(Date.now()-lastPush>10_000)await once();
        if(valid(id,mode))timer=setTimeout(pulse,12_000);
      };
      if(automatic&&(live||initial))timer=setTimeout(pulse,12_000);
    }).catch(()=>{if(valid(id,mode))onState('unavailable',mode);});
    return work;
  }
  return {sync};
}
