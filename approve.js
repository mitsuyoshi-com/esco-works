const {randomUUID}=require('node:crypto')
async function confirm(runner,label,detail,signal) {
  signal.throwIfAborted()
  const requestId=randomUUID()
  const granted=await new Promise(resolve=>{
    const finish=value=>{
      signal.removeEventListener('abort',cancel)
      runner.pending.delete(requestId)
      resolve(value)
    }
    const cancel=()=>finish(false)
    runner.pending.set(requestId,{resolve:finish})
    signal.addEventListener('abort',cancel,{once:true})
    runner.emit('agent:ask',{requestId,tool:'Review',label,detail,once:true})
  })
  if(!granted||signal.aborted)throw Error('操作を中止しました')
}
module.exports={confirm}
