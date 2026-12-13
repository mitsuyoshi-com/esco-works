const fs=require('node:fs/promises')
const path=require('node:path')
const {randomUUID,createHash}=require('node:crypto')
const {confirm}=require('./approve')
const {office}=require('./office')
const hash=b=>createHash('sha256').update(b).digest('hex')
const text=/\.(txt|md|csv|tsv|html|json)$/i
const officeFile=/\.(docx|xlsx|pptx)$/i
const valid=name=>typeof name==='string'&&name.length<=150&&!/^[. ]|[\\/:*?"<>|\x00-\x1f]|^(con|prn|aux|nul|com\d|lpt\d)\.|(?:password|credential|secret|api[_-]?key)/i.test(name)&&(text.test(name)||officeFile.test(name))
const decode=bytes=>new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes)
async function read(dest) {
  const st=await fs.lstat(dest)
  if(!st.isFile()||st.isSymbolicLink()||st.nlink!==1||st.size>(officeFile.test(dest)?12000000:48000)||await fs.realpath(dest)!==dest)throw Error('リンク・大容量の資料は扱えません')
  return fs.readFile(dest)
}
async function localTool(runner,call,folder,policy,signal,seen=new Map()) {
  if (!folder||!['read','create'].includes(policy))throw Error('作業フォルダを選択してください')
  signal.throwIfAborted()
  const root=await fs.realpath(folder)
  const args=JSON.parse(call.args)
  if(call.name==='list_files')return (await fs.readdir(root,{withFileTypes:true})).filter(f=>f.isFile()&&valid(f.name)).slice(0,150).map(f=>f.name)
  const {name,content,before,after,id}=args
  if(!valid(name))throw Error('対象外のファイル名です')
  const dest=path.join(root,name),ext=path.extname(dest).toLowerCase()
  const check=async tool=>{
    const decision=await runner.buildCanUseTool(root,false)(tool,{file_path:dest},{signal})
    if(decision.behavior!=='allow'||signal.aborted)throw Error('操作を中止しました')
  }
  if(call.name==='create_text'){
    if(policy!=='create'||!text.test(name)||typeof content!=='string'||!content.trim())throw Error('作成不可')
    await check('Write')
    await fs.writeFile(dest,content,{encoding:'utf8',flag:'wx'})
    return {created:name}
  }
  const doc=officeFile.test(name)
  if(call.name===(doc?'read_document':'read_text')){
    await check('Read')
    const bytes=await read(dest)
    const digest=hash(bytes)
    if(!doc){const value=decode(bytes);seen.set(dest,{digest});return value}
    const items=office(bytes,ext)
    const start=Number(args.start||0)
    if(!Number.isSafeInteger(start)||start<0)throw Error('読込位置が不正です')
    const rows=[]
    let length=0
    for(const row of items.slice(start,start+120)){
      length+=row.value.length
      if(length>12000&&rows.length)break
      rows.push(row.value.length>12000?{...row,value:row.value.slice(0,12000),editable:false}:row)
    }
    const ids=seen.get(dest)?.digest===digest?seen.get(dest).ids:new Set()
    for(const row of rows)if(row.editable)ids.add(row.id)
    seen.set(dest,{digest,ids})
    return {rows,next:start+rows.length<items.length?start+rows.length:null}
  }
  if(call.name!==(doc?'edit_document':'edit_text')||policy!=='create'||runner._permMode==='plan'||runner._permMode==='readonly')throw Error('編集は許可されていません')
  if(!seen.has(dest)||doc&&!seen.get(dest).ids.has(id))throw Error('先に編集対象を読み込んでください')
  if(typeof before!=='string'||!before||typeof after!=='string'||before===after||!after.trim()||/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(after))throw Error('置換内容を確認してください')
  await check('Edit')
  const bytes=await read(dest)
  const {digest}=seen.get(dest)
  if(hash(bytes)!==digest)throw Error('読込後に変更されました。再読込してください')
  let updated
  if(doc){
    updated=office(bytes,ext,args)
    const row=office(updated,ext).find(r=>r.id===id)
    if(row?.value!==after)throw Error('変更後の検証に失敗しました')
  }else{
    const original=decode(bytes)
    const i=original.indexOf(before)
    if(i<0||i!==original.lastIndexOf(before))throw Error('置換箇所を一意に特定できません')
    const result=original.slice(0,i)+after+original.slice(i+before.length)
    if(ext==='.json')JSON.parse(result.replace(/^\uFEFF/,''))
    updated=Buffer.from(result)
  }
  await confirm(runner,'既存ファイルの変更',dest+(doc?'  '+id:'')+'\n変更前\n'+before+'\n変更後\n'+after+'\n原本を同じフォルダにバックアップします。',signal)
  const suffix=randomUUID(),tmp=path.join(root,'.esco-'+suffix+'.tmp')
  const backup=dest+'.'+suffix+'.bak'
  try{
    if(await fs.realpath(folder)!==root||hash(await read(dest))!==digest)throw Error('確認中に変更がありました。保存していません')
    await fs.writeFile(tmp,updated,{flag:'wx'})
    await fs.writeFile(backup,bytes,{flag:'wx'})
    if(hash(await read(dest))!==digest)throw Error('確認中に原本が変更されました')
    signal.throwIfAborted()
    await fs.rename(tmp,dest)
    seen.delete(dest)
    return {edited:name,backup:path.basename(backup)}
  }finally{await fs.unlink(tmp).catch(()=>{})}
}
module.exports={localTool}
