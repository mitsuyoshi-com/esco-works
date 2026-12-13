const {confirm}=require('./approve')
const {randomUUID}=require('node:crypto')
const net=require('node:net')
function safeUrl(value){
  const u=new URL(value)
  if(u.protocol!=='https:'||u.username||u.password||u.port||!u.hostname.includes('.')||net.isIP(u.hostname)||u.hostname.includes(':')||/(^|\.)(localhost|local|internal|lan)\.?$/i.test(u.hostname))throw Error('公開HTTPSページを指定してください')
  return u.href
}
class ChromeTask{
  constructor(runner,signal,policy){
    this.runner=runner;this.signal=signal;this.policy=policy
    this.refs=new Map()
    signal.addEventListener('abort',()=>this.close(),{once:true})
  }
  async close(){this.refs.clear();await this.browser?.close().catch(()=>{})}
  async start(){
    if(this.page)return
    const {chromium}=require('playwright-core')
    this.browser=await chromium.launch({channel:'chrome',headless:false,timeout:25000})
    this.signal.throwIfAborted()
    const ctx=await this.browser.newContext({acceptDownloads:false,serviceWorkers:'block',permissions:[]})
    await ctx.route('**/*',route=>{
      try{safeUrl(route.request().url())}catch{return route.abort()}
      return route.continue()
    })
    this.page=await ctx.newPage()
    ctx.on('page',p=>{if(p!==this.page)p.close().catch(()=>{})})
    this.page.setDefaultTimeout(8000)
    this.page.on('filechooser',f=>f.setFiles([]).catch(()=>{}))
    this.page.on('download',d=>d.cancel().catch(()=>{}))
    this.page.on('dialog',d=>d.dismiss().catch(()=>{}))
  }
  async view(){
    const page=this.page
    if(!page||page.isClosed())throw Error('Chromeで先にページを開いてください')
    await page.waitForLoadState('domcontentloaded',{timeout:8000}).catch(()=>{})
    const url=safeUrl(page.url())
    for(const el of this.refs.values())await el.handle.dispose().catch(()=>{})
    this.refs.clear()
    const targets=[]
    const handles=await page.$$('a[href],button,input,textarea,[role=button]')
    for(const h of handles.slice(0,220)){
      const info=await h.evaluate(el=>{
        const rect=el.getBoundingClientRect()
        if(!rect.width||!rect.height||rect.bottom<0||rect.top>innerHeight||el.disabled||el.readOnly)return null
        const input=['INPUT','TEXTAREA'].includes(el.tagName)
        if(input&&!['text','search','textarea','submit','button'].includes(el.type))return null
        const label=(el.innerText||el.getAttribute('aria-label')||el.labels?.[0]?.innerText||el.placeholder||el.name||el.title||el.type||'').trim().slice(0,100)
        if(input&&/pass|token|secret|otp|auth|billing|card|password|暗証|認証|決済|パスワード|カード/i.test([label,el.name,el.id,el.autocomplete].join(' ')))return null
        return {label,input:input&&!['submit','button'].includes(el.type),href:el.href||''}
      }).catch(()=>null)
      if(!info||targets.length>=55){await h.dispose();continue}
      const id=randomUUID().slice(0,8)
      this.refs.set(id,{...info,handle:h,url})
      targets.push({id,label:info.label,kind:info.input?'input':info.href?'link':'button'})
    }
    for(const h of handles.slice(220))await h.dispose().catch(()=>{})
    const excerpt=await page.evaluate(()=>{
      const w=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT)
      const out=[]
      let n,len=0
      while((n=w.nextNode())&&len<3200){
        const el=n.parentElement
        if(!el||el.closest('script,style,noscript,textarea,select,[contenteditable],[hidden],[aria-hidden=true]'))continue
        const r=el.getBoundingClientRect(),v=n.textContent.trim()
        if(v&&r.width&&r.height&&r.bottom>=0&&r.top<innerHeight){out.push(v);len+=v.length}
      }
      return out.join(' ').slice(0,3200)
    })
    return {site:new URL(url).origin,title:await page.title(),excerpt,targets}
  }
  async run(call){
    const a=JSON.parse(call.args),name=call.name
    this.signal.throwIfAborted()
    if(!['view','interact'].includes(this.policy))throw Error('ブラウザ操作は無効です')
    if(name==='browser_open'){
      const url=safeUrl(a.url)
      await confirm(this.runner,'専用Chromeで開く',url+'\n表示内容と操作候補をOpenAIに渡します。',this.signal)
      await this.start()
      await this.page.goto(url,{waitUntil:'domcontentloaded',timeout:28000})
    }else if(name==='browser_scroll'&&this.page){
      await this.page.mouse.wheel(0,a.direction==='up'?-560:560)
      await this.page.evaluate(()=>new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(ok))))
    }else if(name!=='browser_view'){
      if(this.policy!=='interact')throw Error('閲覧のみです')
      const t=this.refs.get(a.id)
      if(!t||t.url!==this.page.url())throw Error('ページの状態が変わりました')
      const what={browser_click:'クリック',browser_fill:'文字入力',browser_enter:'Enterで送信'}[name]
      if(!what||t.input!==(name!=='browser_click'))throw Error('対象が一致しません')
      if(t.href)safeUrl(t.href)
      await confirm(this.runner,'Chromeで'+what,[new URL(t.url).origin,t.label,t.href,a.value].filter(Boolean).join('\n'),this.signal)
      if(t.url!==this.page.url()||!await t.handle.isVisible())throw Error('確認中にページが変わりました')
      if(t.input&&!await t.handle.evaluate(el=>['text','search','textarea'].includes(el.type)))throw Error('入力できません')
      if(t.href&&await t.handle.evaluate(el=>el.href)!==t.href)throw Error('リンクが変わりました')
      if(name==='browser_fill')await t.handle.fill(a.value)
      else if(name==='browser_enter')await t.handle.press('Enter')
      else await t.handle.click()
    }
    return this.view()
  }
}
module.exports={ChromeTask,safeUrl}
