const {AgentRunner}=require('../agent')
const fs=require('node:fs/promises')
const os=require('node:os')
const path=require('node:path')
const assert=require('node:assert/strict')
;(async()=>{
const dir=await fs.mkdtemp(path.join(os.tmpdir(),'esco-agent-test-'))
for(const model of ['gpt-6.2-sol','gpt-6.3-astra']){
 let events=[],commands=[]
 const runner=new AgentRunner({getSettings:()=>({models:{docs:model}}),emit:(n,v)=>events.push([n,v]),doFetch:async(url,opt)=>{
  assert.equal(url,'/api/agent/openai')
  const b=JSON.parse(opt.body);assert.equal(b.model,model);assert.ok(!b.apiKey)
  return Response.json(commands.shift()||{text:'回答',remainPct:88})
 }})
 const turn=permMode=>runner.startTurn({mode:'docs',workFolder:dir,text:'例',history:[],permMode})
 const call=(name,args)=>({call:{name,args:JSON.stringify(args)}})
 const file=model+'.txt'
 commands=[call('create_text',{name:file,content:'動作確認'}),call('read_text',{name:file}),call('list_files',{})]
 await turn('normal')
 assert.equal(await fs.readFile(path.join(dir,file),'utf8'),'動作確認')
 assert.ok(events.some(([n,v])=>n==='agent:text'&&v.text==='回答'))
 assert.ok(events.some(([n,v])=>n==='usage:updated'&&v.remainPct===88))
 assert.ok(!events.some(([n])=>n==='agent:usage'))
 for(const [name,perm] of [[file,'normal'],['../test.txt','normal'],['stop.txt','plan'],['unsafe.exe','normal']]){
 commands=[call('create_text',{name,content:'overwritten'})]
 await assert.rejects(turn(perm))
 }
 assert.equal(await fs.readFile(path.join(dir,file),'utf8'),'動作確認')
 await fs.unlink(path.join(dir,file))
 const {ChromeTask}=require('../chromeTask')
 const original=ChromeTask.prototype.run
 let step=0
 const scroll=call('browser_scroll',{direction:'down'})
 try{
   ChromeTask.prototype.run=async()=>({excerpt:String(++step)+'x'.repeat(3100)})
   commands=Array(40).fill(scroll)
   await turn('normal')
   assert.equal(step,40)
   assert.equal(commands.length,0)
   ChromeTask.prototype.run=async()=>({excerpt:String(++step%2),targets:[{id:String(step),label:'next'}]})
   commands=Array(20).fill(scroll)
   await assert.rejects(turn('normal'),/繰り返し|繰り返された/)
   assert.equal(commands.length,12)
   ChromeTask.prototype.run=async()=>{runner.abort.abort();return {excerpt:'stop'}}
   commands=[scroll,scroll]
   await turn('normal')
   assert.equal(commands.length,1)
 }finally{ChromeTask.prototype.run=original}
 console.log(model,'ok')
}
await fs.rmdir(dir)
})().catch(e=>{console.error(e);process.exitCode=1})
