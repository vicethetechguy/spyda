import { afterEach, describe, expect, it, vi } from 'vitest'
import { magicAnalysis } from '../../api/_magic.js'

const { claude, gpt, edit, charge } = vi.hoisted(()=>({
  claude:vi.fn(), gpt:vi.fn(), edit:vi.fn(),
  charge:vi.fn(async (_id:string,_mode:string,_key:boolean,run:()=>Promise<unknown>)=>({result:await run(),charge:{creditsCharged:30}}))
}))
vi.mock('@anthropic-ai/sdk',()=>({default:class {messages={create:claude}}}))
vi.mock('../../api/_utils.js',()=>({analyzeDesignWithOpenAI:gpt,requestOpenAiImageEdit:edit}))
vi.mock('../../api/_claude-usage.js',()=>({recordClaudeUsage:vi.fn()}))
vi.mock('../../api/_billing.js',()=>({HttpError:class extends Error {constructor(_code:number,msg:string){super(msg)}},withGenerationCharge:charge,billingSummary:(c:unknown)=>c}))
afterEach(()=>{vi.unstubAllEnvs();vi.clearAllMocks()})
const body = {base64Image:'data:image/jpeg;base64,AAAA',action:'magic-plan',mode:'ultra'}
const layers = [{kind:'image',x:30,y:30,width:20,height:30,name:'Cup'}]
describe('Magic layer services',()=>{
  it('starts two independent inventories under one Ultra charge',async()=>{
    vi.stubEnv('ANTHROPIC_API_KEY','test')
    vi.stubEnv('OPENAI_API_KEY','test')
    let release!: (v:unknown)=>void
    claude.mockReturnValueOnce(new Promise(resolve=>{release=resolve}))
    gpt.mockResolvedValueOnce({layers})
    const pending = magicAnalysis(body,'user')
    expect(claude).toHaveBeenCalledTimes(1)
    expect(gpt).toHaveBeenCalledTimes(1)
    release({content:[{type:'text',text:JSON.stringify({layers})}]})
    const result = await pending
    expect(result).toMatchObject({providers:['Claude','GPT'],layers:[{agreed:true}]})
    expect(gpt.mock.calls[0][1]).not.toContain('Cup')
    expect(claude.mock.calls[0][0].messages[0].content[1].text).toBe(gpt.mock.calls[0][1])
    expect(gpt).toHaveBeenCalledTimes(1)
    expect(charge.mock.calls.map(call=>call[1])).toEqual(['magic-ultra'])
    expect(result).toHaveProperty('billing')
    expect(edit).not.toHaveBeenCalled()
  })
  it('does not downgrade Ultra when one model fails',async()=>{
    vi.stubEnv('ANTHROPIC_API_KEY','test')
    vi.stubEnv('OPENAI_API_KEY','test')
    gpt.mockResolvedValueOnce({layers})
    await expect(magicAnalysis({...body,mode:'pro'},'user')).resolves.toMatchObject({providers:['GPT']})
    expect(claude).not.toHaveBeenCalled()
    claude.mockResolvedValueOnce({content:[{type:'text',text:JSON.stringify({layers})}]})
    gpt.mockRejectedValueOnce(new Error('unavailable'))
    await expect(magicAnalysis(body,'user')).rejects.toThrow('both maps')
  })
  it('respects a Claude-only selection and chooses Claude automatically without a GPT key',async()=>{
    vi.stubEnv('ANTHROPIC_API_KEY','test')
    vi.stubEnv('OPENAI_API_KEY','test')
    const reply={content:[{type:'text',text:JSON.stringify({layers})}]}
    claude.mockResolvedValueOnce(reply).mockResolvedValueOnce(reply)
    await expect(magicAnalysis({...body,mode:'pro',model:'claude'},'user')).resolves.toMatchObject({providers:['Claude']})
    vi.stubEnv('OPENAI_API_KEY','')
    await expect(magicAnalysis({...body,mode:'pro'},'user')).resolves.toMatchObject({providers:['Claude']})
    await expect(magicAnalysis({...body,mode:'pro',model:'gpt'},'user')).rejects.toThrow('GPT')
    await expect(magicAnalysis(body,'user')).rejects.toThrow('both Claude and GPT')
    expect(claude).toHaveBeenCalledTimes(2)
    expect(gpt).not.toHaveBeenCalled()
    // Auto pays for the model that ran; a mode that is unavailable never charges.
    expect(charge.mock.calls.map(call=>call[1])).toEqual(['magic-claude','magic-claude'])
  })
  it('never sends a failed GPT-only request to Claude',async()=>{
    vi.stubEnv('ANTHROPIC_API_KEY','test')
    vi.stubEnv('OPENAI_API_KEY','test')
    gpt.mockRejectedValueOnce(new Error('failed'))
    await expect(magicAnalysis({...body,mode:'pro',model:'gpt'},'user')).rejects.toThrow('GPT')
    expect(claude).not.toHaveBeenCalled()
  })
  it('retains unique elements from both maps and only sends disputed coordinates for a fresh reading',async()=>{
    vi.stubEnv('ANTHROPIC_API_KEY','test')
    vi.stubEnv('OPENAI_API_KEY','test')
    const price = {...layers[0],kind:'text',text:'£25',name:'Price'}
    const logo = {...layers[0],x:5,kind:'logo',name:'Badge'}
    const dish = {...layers[0],x:70,name:'Dish'}
    claude.mockResolvedValueOnce({content:[{type:'text',text:JSON.stringify({layers:[price,logo]})}]})
    gpt.mockResolvedValueOnce({layers:[{...price,text:'£35'},dish]}).mockResolvedValueOnce({layers:[price,logo]})
    const result=await magicAnalysis(body,'user')
    expect(result.layers).toMatchObject([{text:'£25',conflict:true,verified:true},{name:'Dish',single:true},{name:'Badge',verified:true}])
    expect(gpt.mock.calls[1][1]).toContain('regions')
    expect(gpt.mock.calls[1][1]).not.toMatch(/£25|£35|Badge|Dish/)
  })
  it('rejects malformed masks before billing and sends a fixed edit request for valid repairs',async()=>{
    vi.stubEnv('OPENAI_API_KEY','test')
    const repair = {...body,action:'magic-repair'}
    await expect(magicAnalysis(repair,'user')).rejects.toThrow(/mask/)
    expect(charge).not.toHaveBeenCalled()
    edit.mockResolvedValueOnce({data:[{b64_json:'AAAA'}]})
    await expect(magicAnalysis({...repair,mask:'data:image/png;base64,AAAA'},'user')).resolves.toMatchObject({image:'data:image/webp;base64,AAAA'})
    expect(charge.mock.calls.map(call=>call[1])).toEqual(['magic-repair'])
  })
  it('rebuilds a whole background without a mask, in the shape of the flyer',async()=>{
    vi.stubEnv('OPENAI_API_KEY','test')
    const whole = {...body,action:'magic-repair',whole:true}
    await expect(magicAnalysis({...whole,shape:'9999x9999'},'user')).rejects.toThrow(/shape/)
    expect(charge).not.toHaveBeenCalled()
    edit.mockResolvedValueOnce({data:[{b64_json:'AAAA'}]})
    await expect(magicAnalysis({...whole,shape:'portrait'},'user')).resolves.toMatchObject({image:'data:image/webp;base64,AAAA'})
    expect(edit.mock.calls[0][0]).toMatchObject({size:'1024x1536',maskDataUrl:null})
    expect(charge.mock.calls.map(call=>call[1])).toEqual(['magic-repair'])
  })
  it('caps every GPT reading',async()=>{
    vi.stubEnv('OPENAI_API_KEY','test')
    gpt.mockResolvedValueOnce({layers})
    await magicAnalysis({...body,mode:'pro'},'user')
    expect(charge.mock.calls[0][1]).toBe('magic-gpt')
    expect(gpt.mock.calls[0][4]).toMatchObject({maxTokens:6500,timeoutMs:90000})
  })
})
