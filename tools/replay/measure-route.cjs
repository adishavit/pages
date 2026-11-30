const puppeteer=require('puppeteer-core');
(async()=>{
 const browser=await puppeteer.launch({executablePath:process.env.CHROME_BIN,headless:true,args:['--no-sandbox']});
 try{
 for(const [line,ref] of [['433','6952'],['19','10804']]){
  const ctx=await browser.createBrowserContext(),page=await ctx.newPage();
  await page.evaluateOnNewDocument(()=>{
    window.routeTiming={};
    const started=performance.now();
    const timer=setInterval(()=>{
      const record=(key)=>{if(!(key in window.routeTiming))window.routeTiming[key]=Math.round(performance.now()-started);};
      try{
        if(typeof VERSION==='string')window.routeTiming.version=VERSION;
        if(typeof stops!=='undefined'&&stops.length>=2)record('stopsMs');
        if(typeof road!=='undefined'&&road?.length>1&&typeof routeLine!=='undefined'&&routeLine)record('streetMapMs');
        if(typeof vehicles!=='undefined'&&vehicles.size)record('vehicleMs');
        if(typeof okCount==='number'&&okCount)record('liveRefreshMs');
        if(window.routeTiming.streetMapMs&&window.routeTiming.liveRefreshMs)clearInterval(timer);
      }catch{}
    },50);
  });
  await page.goto('https://videocortex.io/pages/pluribus/?line='+line+'&ref='+ref+'&v=241-smoke',{waitUntil:'domcontentloaded',timeout:90000});
  await page.waitForFunction(()=>window.routeTiming.streetMapMs&&window.routeTiming.liveRefreshMs,{timeout:105000}).catch(()=>{});
  const result=await page.evaluate(()=>({timings:window.routeTiming,diagnostics:typeof LOG==='undefined'?[]:LOG.filter(l=>l.includes('snapshot')||l.includes('road:')||l.includes('failed')).slice(-12)}));
  console.log('ROUTE',line,JSON.stringify(result)); if(result.timings.version!=='v241'||!result.timings.streetMapMs)process.exitCode=1;
  await ctx.close();
 }
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});