const assert=require('node:assert/strict')
const {ChromeTask}=require('../chromeTask')
const {AgentRunner}=require('../agent')
;(async()=>{
 const signal=new AbortController()
 let count=0
 const runner=new AgentRunner({getSettings:()=>({}),emit:(evt,p)=>{if(evt==='agent:ask'){count++;runner.respondPermission(p.requestId,true)}}})
 const task=new ChromeTask(runner,signal.signal,'interact')
 const run=(name,args={})=>task.run({name,args:JSON.stringify(args)})
 try{
  await task.start()
  await task.page.route('**/*',route=>route.fulfill({contentType:'text/html',body:'<title>Fixture</title><form onsubmit="event.preventDefault();document.querySelector(\'p\').textContent=document.querySelector(\'input\').value"><input placeholder="Search"><input type="password"><button>Find</button><p>Ready</p></form>'}))
  let v=await run('browser_open',{url:'https://example.invalid/'})
  assert.equal(v.targets.length,2)
  const first=v.targets[0].id
  v=await run('browser_fill',{id:first,value:'fixture42'})
  await assert.rejects(run('browser_click',{id:first}))
  v=await run('browser_click',{id:v.targets[1].id})
  assert(v.excerpt.includes('fixture42'))
  v=await run('browser_enter',{id:v.targets[0].id})
  assert(v.excerpt.includes('fixture42'))
  assert.equal(count,4)
  console.log('PASS Chrome: open, snapshot, fill, click, enter, stale actions and passwords excluded')
 }finally{await task.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
