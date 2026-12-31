import { expect, it, vi } from 'vitest'
import { planAnimation } from '../../api/_animator-director.js'
import { directionInput } from '../../src/core/motion-direction.js'

vi.mock('../../api/_claude-usage.js',async original=>({...await original<object>(),recordClaudeUsage:vi.fn()}))

const input=directionInput.parse({
  brief:'Reveal the offer',width:1080,height:1080,seconds:8,cameraAvailable:false,
  layers:[{index:0,kind:'text',name:'Offer',text:'Sale',role:'Headline',editable:true,x:50,y:50,width:75,height:10}]
})
const variations=['Elegant','Energetic','Subtle'].map(style=>({
  style,title:style,detail:'Reveal the offer',shot:'Locked',stage:'Orbit',pacing:'Quick',accents:[]
}))
function mockClient(text:string,stop_reason='end_turn'){
  const stream=vi.fn(()=>({finalMessage:async()=>({stop_reason,content:[{type:'text',text}]})}))
  return {client:{beta:{messages:{stream}}} as unknown as Parameters<typeof planAnimation>[1],stream}
}
it('requests structured motion directions and validates the reply',async()=>{
  const {client,stream}=mockClient(JSON.stringify({variations}))
  expect(await planAnimation(input,client)).toEqual(variations)
  expect(stream).toHaveBeenCalledWith(expect.objectContaining({
    output_config:{format:{type:'json_schema',schema:expect.objectContaining({type:'object',additionalProperties:false})}},
    messages:[{role:'user',content:JSON.stringify(input)}]
  }))
})
it('rejects incomplete model results inside the charge callback',async()=>{
  await expect(planAnimation(input,mockClient('{"variations":[]}').client)).rejects.toThrow('incomplete motion plan')
  // Opus 5.6 can stop with a reply outside the schema: never used, even when it reads well.
  await expect(planAnimation(input,mockClient(JSON.stringify({variations}),'schema_enforcement_failed').client)).rejects.toThrow('incomplete motion plan')
})
