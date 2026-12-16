const {randomUUID,createHash}=require('node:crypto')
const {localTool}=require('./localFiles')
const {ChromeTask}=require('./chromeTask')

// Chrome assigns fresh element IDs on every snapshot. Compare stable results locally.
function checkProgress(recent,call,args,output,chrome,target) {
  let state
  if(call.name.startsWith('browser_')){
    const targets=output.targets?.map(({label,kind})=>[label,kind])
    state=[chrome.page?.url(),output.site,output.title,output.excerpt,targets,target?.href,target?.label,args.direction,args.value,args.url]
  }else{
    state=[args,output]
  }
  const key=createHash('sha256').update(JSON.stringify([call.name,state])).digest('hex')
  recent.push(key)
  if(recent.length>48)recent.shift()
  // Stop on four consecutive repeats of the same sequence, including A/B cycles.
  for(let period=1;period*4<=recent.length;period++){
    const tail=recent.slice(-4*period)
    if(tail.slice(period).every((v,i)=>v===tail[i])){
      throw Error('同じ操作と結果が繰り返されたため停止しました。調査対象や次の操作を指定してください。')
    }
  }
}

async function runOpenAI(runner, send, {model,mode,history,text,systemInstructions,workFolder,interview,enableBrowser}) {
  const started=Date.now()
  runner.newConversation()
  const abort=new AbortController()
  runner.abort=abort
  const files=!workFolder||interview?'none':runner._permMode==='plan'?'read':'create'
  const browser=!enableBrowser||interview?'off':runner._permMode==='plan'?'view':'interact'
  const chrome=new ChromeTask(runner,abort.signal,browser)
  const seen=new Map()
  const recent=[]
  const parts=[{instructions:systemInstructions,files,browser,folderHint:!workFolder?'ファイルの読み書きが必要ならチャットの作業フォルダボタンで対象フォルダを選ぶよう案内し、保存済みと答えない。':undefined,mode,history:history.slice(-10).map(m=>({role:m.role,text:m.text.slice(-1800)})),request:text}]
  try {
    while(true){
      abort.signal.throwIfAborted()
      while(parts.length>2&&JSON.stringify(parts).length>59000)parts.splice(1,1)
      const input=JSON.stringify(parts)
      if(input.length>60000)throw Error('資料や指示を短くして再実行してください')
      const r=await send('/api/agent/openai',{method:'POST',redirect:'error',headers:{'content-type':'application/json','x-esco-shell':'1'},
        body:JSON.stringify({model,mode,files,edition:2,browser,input,requestId:randomUUID()}),signal:AbortSignal.any([abort.signal,AbortSignal.timeout(110000)])})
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
      runner.emit('agent:tool',{tool:({list_files:'ファイル一覧',read_text:'資料の読み込み',create_text:'文書作成',read_document:'Office資料の読み込み',edit_text:'文章の変更',edit_document:'Office資料の変更'})[call.name]||'Chrome操作'})
      try{
        const args=JSON.parse(call.args)
        const target=chrome.refs.get(args.id)
        const output=call.name.startsWith('browser_')?await chrome.run(call):await localTool(runner,call,workFolder,files,abort.signal,seen)
        abort.signal.throwIfAborted()
        checkProgress(recent,call,args,output,chrome,target)
        parts.push({tool:call.name,name:args.name,result:output})
      }catch(e){
        if(e.code==='EEXIST')throw Error('同名のファイルがあります。別の名前を指定してください')
        throw Error(e.code?'ファイルを処理できませんでした':e.message)
      }
    }
  } catch(e) {
    if(!abort.signal.aborted)throw e
  } finally {
    await chrome.close()
    runner.abort=null
    runner.emit('agent:done',{costUsd:0,durationMs:Date.now()-started})
  }
}
module.exports={runOpenAI,localTool}
