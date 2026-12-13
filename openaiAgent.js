const fs = require('node:fs/promises')
const path = require('node:path')
const { randomUUID } = require('node:crypto')
const readable = /\.(txt|md|csv|tsv|html|json)$/i
const creatable = /\.(txt|md|csv|html)$/i

async function localTool(runner, call, folder, policy, signal) {
  if (!folder || policy === 'none') throw Error('作業フォルダを選択してください')
  const root = await fs.realpath(folder)
  const { name, content } = JSON.parse(call.args)
  if (call.name === 'list_files') {
    return (await fs.readdir(root, {withFileTypes:true})).filter(f => f.isFile() && !f.name.startsWith('.') && readable.test(f.name)).slice(0,150).map(f=>f.name)
  }
  if (typeof name !== 'string' || !name || name.length>150 || /^[. ]|[\\/:*?"<>|\x00-\x1f]|^(con|prn|aux|nul|com\d|lpt\d)\./i.test(name) || !readable.test(name)) throw Error('対象外のファイル名です')
  const dest = path.join(root,name)
  if (call.name === 'read_text') {
    const stat = await fs.lstat(dest)
    if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink!==1 || stat.size>24000 || await fs.realpath(dest)!==dest)
      throw Error('リンクや24KBを超える資料は読み込めません')
    const check=await runner.buildCanUseTool(root,false)('Read',{file_path:dest},{signal})
    if(check.behavior!=='allow'||signal.aborted)throw Error('読み取りを中止しました')
    return fs.readFile(dest,'utf8')
  }
  if (call.name !== 'create_text' || policy !== 'create' || !creatable.test(name) || typeof content !== 'string' || !content.trim()) throw Error('作成できない形式です')
  const check=await runner.buildCanUseTool(root,false)('Write',{file_path:dest},{signal})
  if(check.behavior!=='allow'||signal.aborted)throw Error('作成を中止しました')
  await fs.writeFile(dest,content,{encoding:'utf8',flag:'wx'})
  return {created:name}
}

async function runOpenAI(runner, send, {model,mode,history,text,systemInstructions,workFolder,interview}) {
  const started=Date.now()
  runner.newConversation()
  const abort=new AbortController()
  runner.abort=abort
  const files=!workFolder||interview?'none':runner._permMode==='plan'?'read':'create'
  const parts=[{instructions:systemInstructions,mode,history:history.slice(-10).map(m=>({role:m.role,text:m.text.slice(-1800)})),request:text}]
  try {
    for(let step=0;step<8;step++){
      abort.signal.throwIfAborted()
      const input=JSON.stringify(parts)
      if(input.length>60000)throw Error('資料や指示を短くして再実行してください')
      const r=await send('/api/agent/openai',{method:'POST',redirect:'error',headers:{'content-type':'application/json','x-esco-shell':'1'},
        body:JSON.stringify({model,mode,files,input,requestId:randomUUID()}),signal:AbortSignal.any([abort.signal,AbortSignal.timeout(110000)])})
      const result=await r.json().catch(()=>({}))
      if(!r.ok)throw Error(result.error||'OpenAIを利用できません。アプリの設定を確認してください')
      if(typeof result.remainPct==='number')runner.emit('usage:updated',{remainPct:result.remainPct})
      abort.signal.throwIfAborted()
      if(!result.call){
        if(!result.text)throw Error('回答が空です')
        runner.emit('agent:text',{text:result.text})
        return
      }
      const call=result.call
      runner.emit('agent:tool',{tool:({list_files:'ファイル一覧',read_text:'資料の読み込み',create_text:'文書作成'})[call.name]||'作業'})
      try{
        const output=await localTool(runner,call,workFolder,files,abort.signal)
        parts.push({tool:call.name,name:JSON.parse(call.args).name,result:output})
      }catch(e){
        if(e.code==='EEXIST')throw Error('同名のファイルがあります。別の名前を指定してください')
        throw Error(e.code?'ファイルを処理できませんでした':e.message)
      }
    }
    throw Error('連続作業の上限です。作業フォルダを確認してください')
  } catch(e) {
    if(!abort.signal.aborted)throw e
  } finally {
    runner.abort=null
    runner.emit('agent:done',{costUsd:0,durationMs:Date.now()-started})
  }
}
module.exports={runOpenAI,localTool}
