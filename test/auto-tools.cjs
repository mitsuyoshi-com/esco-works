const assert=require('node:assert/strict')
const fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path')
const {selectModel,MODEL}=require('../routing')
const {AgentRunner}=require('../agent')
const {localTool}=require('../localFiles')
const {office}=require('../office')
const {zipSync,strToU8}=require('fflate')
const {safeUrl,ChromeTask}=require('../chromeTask')
const routes=[
 ['メール返信の下書き','sol'],['顧客向け提案書を作って','astra'],['議事録を要約','sonnet'],['利益を試算','astra'],
 ['Excelを新規作成','sonnet'],['Chromeで検索して','astra'],['Wordの誤字を修正','astra'],['契約書を精査','sonnet'],
 ['Haikuで返信文','haiku'],['Solで在庫を集計','sol'],['Astraで議事録','astra'],['Claudeで試算','sonnet']]
for(const [q,key] of routes)assert.equal(selectModel('auto',q,'chat').model,MODEL[key],q)
assert.equal(selectModel(MODEL.haiku,'試算','docs').model,MODEL.haiku)
assert.equal(selectModel('auto','それを短く','chat',MODEL.astra).model,MODEL.astra)
const fixture=(name,body)=>zipSync({[name]:strToU8(body),'unchanged.dat':strToU8('kept')})
const samples=[
 ['a.docx','word/document.xml','<w:document xmlns:w="urn:w"><w:p><w:r><w:t>東</w:t></w:r><w:r><w:t>京</w:t></w:r></w:p></w:document>','東京','東京支店'],
 ['a.pptx','ppt/slides/slide1.xml','<a:p xmlns:a="urn:a"><a:r><a:t>大阪</a:t></a:r></a:p>','大阪','名古屋'],
 ['a.xlsx','xl/worksheets/sheet1.xml','<worksheet xmlns="urn:s"><row><c r="A1"><v>300</v></c><c r="B1"><f>A1+1</f><v>301</v></c></row></worksheet>','300','600']
]
;(async()=>{
const dir=await fs.mkdtemp(path.join(os.tmpdir(),'esco-07-'))
const abort=new AbortController()
let answer=true
const runner=new AgentRunner({getSettings:()=>({}),emit:(ev,p)=>{if(ev==='agent:ask'){assert(p.once);runner.respondPermission(p.requestId,answer)}}})
runner._permMode='normal'
const seen=new Map()
const run=(name,args,mode='create')=>localTool(runner,{name,args:JSON.stringify(args)},dir,mode,abort.signal,seen)
for(const [name,part,body,before,after] of samples){
 const file=path.join(dir,name)
 await fs.writeFile(file,fixture(part,body))
 const {rows}=await run('read_document',{name,start:'0'})
 assert.equal(rows[0].value,before)
 if(name.endsWith('xlsx'))assert.equal(rows[1].editable,false)
 const edit={name,before,after,id:rows[0].id}
 await assert.rejects(run('edit_document',edit,'read'))
 const result=await run('edit_document',edit)
 assert.equal(office(await fs.readFile(file),path.extname(name))[0].value,after)
 assert.equal(office(await fs.readFile(path.join(dir,result.backup)),path.extname(name))[0].value,before)
}
const file=path.join(dir,'test.txt'),edit={name:'test.txt',before:'old',after:'new'}
await fs.writeFile(file,'old')
await assert.rejects(run('edit_text',edit))
await run('read_text',{name:edit.name})
answer=false
await assert.rejects(run('edit_text',edit))
assert.equal(await fs.readFile(file,'utf8'),'old')
answer=true
await fs.writeFile(file,'changed')
await assert.rejects(run('edit_text',edit))
assert.equal(await fs.readFile(file,'utf8'),'changed')
await run('read_text',{name:edit.name})
await run('edit_text',{...edit,before:'changed'})
assert.equal(await fs.readFile(file,'utf8'),'new')
for(const url of ['file:///sample','http://example.org','https://localhost','https://127.0.0.1','https://a:b@example.org'])assert.throws(()=>safeUrl(url))
await assert.rejects(new ChromeTask(runner,abort.signal,'off').run({name:'browser_open',args:'{}'}))
await assert.rejects(new ChromeTask(runner,abort.signal,'view').run({name:'browser_click',args:'{}'}))
for(const f of await fs.readdir(dir))await fs.unlink(path.join(dir,f))
await fs.rmdir(dir)
console.log('PASS routing, Office, text, backups, rejection, version conflicts, browser permissions')
})().catch(e=>{console.error(e);process.exitCode=1})
