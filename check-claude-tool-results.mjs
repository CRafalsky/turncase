// Turncase 0.1.0 | read-only structural checks for synchronous Claude Messages.
// Accept one outbound request or messages array. A fixture reproduces a local rule.
// Never executes tools, makes network calls or writes the input.
export const limit = 8 * 1024 * 1024
const labels = {
  MISSING_RESULT: ['A tool result is missing','Check the next user turn for the matching tool_use_id. Restore the recorded result or remove the abandoned pair before sending. Never rerun a side effect just to fill the gap.'],
  DUPLICATE_CALL: ['Duplicate call ID','Two calls in one assistant turn share an ID. Check how parallel calls are assembled.'],
  DUPLICATE_RESULT: ['Duplicate result','This call has already received a result in the same turn. Check the retry and merge logic.'],
  UNEXPECTED_RESULT: ['Unmatched result','Check the ID against calls in the previous assistant turn. A history cut may have removed its call.'],
  RESULT_ORDER: ['Result out of order','Put all tool_result blocks first in the user turn. Move any extra text or images after the last result.'],
  ERROR_CONTENT: ['Non-text error result','Keep the error flag and supply only text in the error result. Store image or document attachments separately.'],
  READ_ERROR: ['Cannot read input','Provide a readable UTF-8 JSON file or pipe one JSON value to stdin.'],
  BAD_JSON: ['Cannot parse JSON','Paste one JSON request or messages array without log prefixes, Markdown fences or trailing commas.'],
  BAD_SHAPE: ['Unexpected message format','Use a nonempty array of user and assistant messages with string or block content. Tool blocks must have the correct role and a nonempty ID.'],
  OUT_OF_SCOPE: ['Unsupported block','Use synchronous client tool calls only. Async results, server tools and unrecognized block types are outside this check.'],
  TOO_LARGE: ['Input exceeds the limit','Use up to 8 MiB, 10,000 messages and 50,000 blocks. Keep both sides of each tool exchange together.'],
  NO_FINDING: ['No pairing issue found','The listed checks passed. This does not validate the full request or predict API acceptance.'],
  NO_CALLS: ['No tool calls found','This conversation contains no client tool exchanges to check.']
}
function report(status,code,path=null,fixture=null){
  const [title,hint]=labels[code]
  return {version:'0.1.0',status,code,title,hint,path,fixture}
}
const bad=(code,path)=>report('invalid',code,path)
const unsupported=path=>report('unsupported','OUT_OF_SCOPE',path)
const roles=['user','assistant']
const plain=['text','image','document','thinking','redacted_thinking']
const validId=s=>typeof s==='string' && s.trim().length>0
const isObject=x=>x!==null && typeof x==='object' && !Array.isArray(x)

function read(raw){
  if(typeof raw!=='string') return bad('BAD_JSON')
  if(raw.length>limit || new TextEncoder().encode(raw).length>limit) return bad('TOO_LARGE')
  let data
  try {data=JSON.parse(raw.replace(/^\uFEFF/,''))} catch {return bad('BAD_JSON')}
  const arr=Array.isArray(data), messages=arr?data:data?.messages
  if(!Array.isArray(messages)||!messages.length) return bad('BAD_SHAPE')
  if(messages.length>10000) return bad('TOO_LARGE')
  const turns=[]
  let count=0
  for(const [i,m] of messages.entries()){
    const root=(arr?'':'messages')+'['+i+']'
    if(!isObject(m)||!roles.includes(m.role)) return bad('BAD_SHAPE',root)
    if('tool_calls' in m || 'function_call' in m || 'tool_call_id' in m) return unsupported(root)
    const blocks=typeof m.content==='string'?[{type:'text'}]:m.content
    if(!Array.isArray(blocks)||blocks.length===0) return bad('BAD_SHAPE',root+'.content')
    // Like the Messages API, coalesce consecutive turns with the same role.
    if(turns.at(-1)?.role!==m.role) turns.push({role:m.role,items:[]})
    for(const [j,b] of blocks.entries()){
      const path=root+'.content['+j+']'
      if(++count>50000) return bad('TOO_LARGE')
      if(!isObject(b)||typeof b.type!=='string') return bad('BAD_SHAPE',path)
      const item={path,type:b.type}
      if(b.type==='tool_use'){
        if(m.role!=='assistant'||!validId(b.id)) return bad('BAD_SHAPE',path)
        if(b.caller && b.caller.type!=='direct') return unsupported(path)
        item.id=b.id
      } else if(b.type==='tool_result'){
        if('status' in b) return unsupported(path)
        if(m.role!=='user'||!validId(b.tool_use_id)||('is_error' in b && typeof b.is_error!=='boolean')) return bad('BAD_SHAPE',path)
        item.id=b.tool_use_id
        if(Array.isArray(b.content)){
          count+=b.content.length
          if(count>50000) return bad('TOO_LARGE')
          for(const [k,p] of b.content.entries()){
            if(!isObject(p)||typeof p.type!=='string') return bad('BAD_SHAPE',path+'.content['+k+']')
            if(!['text','image','document'].includes(p.type)) return unsupported(path+'.content['+k+']')
            if(b.is_error && p.type!=='text' && !item.media) {
              item.media=p.type
              item.detail=path+'.content['+k+']'
            }
          }
        } else if(b.content!==undefined && typeof b.content!=='string') return bad('BAD_SHAPE',path)
      } else if(!plain.includes(b.type)) return unsupported(path)
      turns.at(-1).items.push(item)
    }
  }
  return {turns}
}

// Project a small witness onto a fixed alphabet. Keep only the equality of IDs,
// the type of the obstruction and the order required for the first finding.
function project(calls,results){
  const names=new Map()
  function name(id){if(!names.has(id)) names.set(id,'toolu_'+(names.size+1));return names.get(id)}
  const placeholder=type=>type==='image'||type==='document' ?
    {type,source:{type:'url',url:'https://example.invalid/sample.'+(type==='image'?'png':'pdf')}} :
    {type:'text',text:'Note'}
  const messages=[{role:'user',content:'Test'}]
  if(calls.length) messages.push({role:'assistant',content:calls.map(c=>({type:'tool_use',id:name(c.id),name:'sample',input:{}}))})
  const content=results.map(r=>{
    if(r.type!=='tool_result') return placeholder(r.type)
    const answer={type:'tool_result',tool_use_id:name(r.id),content:'OK'}
    if(r.media) return {...answer,is_error:true,content:[placeholder(r.media)]}
    return answer
  })
  if(content.length) messages.push({role:'user',content})
  return {messages}
}

export function check(raw){
  const input=read(raw)
  if(!input.turns) return input
  let pending=new Map(), seenCall=false
  const issue=(code,item,calls,results)=>report('issue',code,code==='ERROR_CONTENT'?item.detail:item.path,project(calls,results))
  for(const turn of input.turns){
    if(turn.role==='assistant'){
      for(const b of turn.items){
        if(b.type!=='tool_use') continue
        if(pending.has(b.id)) return issue('DUPLICATE_CALL',b,[pending.get(b.id),b],[])
        pending.set(b.id,b)
        seenCall=true
      }
      continue
    }
    const answered=new Map()
    // Retain a completed sibling when parallelism was part of the failure.
    function parallel(code,call,results){
      const sibling=answered.values().next().value
      if(!sibling) return issue(code,code==='RESULT_ORDER'?results.at(-1):call,[call],results)
      const calls=[...pending.values()].filter(c=>c.id===call.id||c.id===sibling.id)
      return issue(code,code==='RESULT_ORDER'?results.at(-1):call,calls,[sibling,...results])
    }
    let obstacle=null
    for(const b of turn.items){
      if(b.type!=='tool_result'){obstacle??=b;continue}
      const call=pending.get(b.id)
      if(!call) return issue('UNEXPECTED_RESULT',b,[...pending.values()].slice(0,1),[b])
      if(answered.has(b.id)) return issue('DUPLICATE_RESULT',b,[call],[answered.get(b.id),b])
      if(obstacle) return parallel('RESULT_ORDER',call,[obstacle,b])
      if(b.media) return issue('ERROR_CONTENT',b,[call],[b])
      answered.set(b.id,b)
    }
    for(const call of pending.values()){
      if(!answered.has(call.id)) return parallel('MISSING_RESULT',call,answered.size?[]:[{type:'text'}])
    }
    pending=new Map()
  }
  if(pending.size){
    const first=pending.values().next().value
    return issue('MISSING_RESULT',first,[first],[])
  }
  return report('clear',seenCall?'NO_FINDING':'NO_CALLS')
}
// CLI for Node 18 or newer. Exit codes 0 clear, 1 finding, 2 invalid or unsupported.
if(typeof process!=='undefined' && process.versions?.node && process.argv[1]){
  const {pathToFileURL}=await import('node:url')
  if(import.meta.url===pathToFileURL(process.argv[1]).href){
    const args=process.argv.slice(2)
    if(args.includes('--help')||args.length>1||(!args.length && process.stdin.isTTY)){
      const {basename}=await import('node:path')
      console.log('node '+basename(process.argv[1])+' request.json\nOr pipe one outbound Claude Messages request or array on stdin. JSON output. Exit 0 clear, 1 finding, 2 invalid or unsupported. Limit 8 MiB. No network.')
      if(!args.includes('--help')) process.exitCode=2
    }else{
      const chunks=[]
      let size=0, result
      try{
        const {createReadStream}=await import('node:fs')
        const input=args.length && args[0]!=='-'?createReadStream(args[0]):process.stdin
        for await(const part of input){
          size+=part.length
          if(size>limit)break
          chunks.push(part)
        }
      }catch{result=bad('READ_ERROR')}
      if(!result && size>limit) result=bad('TOO_LARGE')
      if(!result){
        let raw
        try {raw=new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks))} catch {raw=null}
        result=check(raw)
      }
      process.stdout.write(JSON.stringify(result)+'\n')
      process.exitCode=result.status==='clear'?0:result.status==='issue'?1:2
    }
  }
}