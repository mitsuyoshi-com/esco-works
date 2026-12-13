const { unzipSync, zipSync, strToU8 } = require('fflate')
const { DOMParser, XMLSerializer } = require('@xmldom/xmldom')
const xml = new XMLSerializer()
const decoder = new TextDecoder('utf-8',{fatal:true})
function parse(bytes) {
  const raw=decoder.decode(bytes)
  if(/<!DOCTYPE|<!ENTITY/i.test(raw))throw Error('特殊なXML形式は編集対象外です')
  return new DOMParser({onError(level,message){if(level!=='warning')throw Error('XMLを読み取れません')}}).parseFromString(raw,'application/xml')
}
const nodes=(el,key)=>Array.from(el.getElementsByTagNameNS('*',key))
function office(bytes, extension, change) {
  let total=0,count=0
  const archive=unzipSync(bytes,{filter:f=>{
    total+=f.originalSize
    if(total>48000000||f.originalSize>12000000||++count>3000||/(^|\/)\.\.|^\/|_xmlsignatures|vbaproject|^__proto__$/i.test(f.name))throw Error('大きな資料・署名付き・マクロ付き資料は対象外です')
    return true
  }})
  const kind=extension.toLowerCase()
  const regex=kind==='.docx'?/^word\/document\.xml$/:kind==='.pptx'?/^ppt\/slides\/slide\d+\.xml$/:/^xl\/worksheets\/sheet\d+\.xml$/
  const files=Object.keys(archive).filter(x=>regex.test(x)).sort((a,b)=>a.localeCompare(b,'en',{numeric:true}))
  if(!files.length)throw Error('Office文書の種類を確認してください')
  const items=[]
  const shared=archive['xl/sharedStrings.xml']?nodes(parse(archive['xl/sharedStrings.xml']),'si').map(s=>nodes(s,'t').map(t=>t.textContent).join('')):[]
  const excel=kind==='.xlsx'
  let edited=false
  for(const file of files){
    const doc=parse(archive[file])
    const key=file.split('/').pop().replace('.xml','')
    let dirty=false,index=0
    function item(id,value,update){
      if(typeof value!=='string'||!value.length)return
      items.push({id,value,editable:!!update})
      if(change&&id===change.id){
        if(edited||!update||value!==change.before)throw Error('編集不可または元の値が一致しません')
        update(change.after)
        edited=dirty=true
      }
    }
    if(excel){
      for(const c of nodes(doc,'c')){
        const t=c.getAttribute('t')||'n',v=nodes(c,'v')[0],ref=c.getAttribute('r')
        if(!ref)continue
        const formula=nodes(c,'f').length>0
        const value=t==='s'?shared[Number(v?.textContent)]:t==='inlineStr'?nodes(c,'t').map(r=>r.textContent).join(''):v?.textContent
        item(key+':'+ref,value,formula||!['n','s','inlineStr'].includes(t)?null:after=>{
          if(t==='n'){
            if(!/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(after)||!Number.isFinite(Number(after)))throw Error('数値セルには数値を指定してください')
            v.textContent=after
          }else{
            const mk=name=>doc.createElementNS(c.namespaceURI,(c.prefix?c.prefix+':':'')+name)
            const ins=mk('is'),txt=mk('t')
            txt.setAttributeNS('http://www.w3.org/XML/1998/namespace','xml:space','preserve')
            txt.textContent=after;ins.appendChild(txt)
            c.setAttribute('t','inlineStr')
            c.replaceChild(ins,t==='inlineStr'?nodes(c,'is')[0]:v)
          }
        })
      }
    }else{
      for(const p of nodes(doc,'p')){
        const parts=nodes(p,'t')
        const original=parts.map(n=>n.textContent).join('')
        item(key+':'+(++index),original,nodes(p,'p').length||nodes(p,'fldChar').length?null:after=>{
          let left=0,right=0
          while(left<Math.min(original.length,after.length)&&original[left]===after[left])left++
          while(right<Math.min(original.length,after.length)-left&&original[original.length-right-1]===after[after.length-right-1])right++
          let pos=0,inserted=false
          for(const node of parts){
            const start=pos
            pos+=node.textContent.length
            const replacement=!inserted&&left<=pos
            const prefix=original.slice(start,Math.max(start,Math.min(pos,left)))
            const suffix=original.slice(Math.min(pos,Math.max(start,original.length-right)),pos)
            node.textContent=prefix+(replacement?after.slice(left,after.length-right):'')+suffix
            if(replacement)inserted=true
            if(/^\s|\s$/.test(node.textContent))node.setAttributeNS('http://www.w3.org/XML/1998/namespace','xml:space','preserve')
          }
        })
      }
    }
    if(dirty){archive[file]=strToU8(xml.serializeToString(doc));parse(archive[file])}
  }
  if(change&&!edited)throw Error('編集項目が見つかりません')
  return change?zipSync(archive,{level:5}):items
}
module.exports={office}
