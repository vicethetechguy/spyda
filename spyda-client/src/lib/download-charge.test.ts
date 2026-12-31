import { beforeEach, describe, expect, it, vi } from 'vitest'

const rpc = vi.hoisted(() => vi.fn())
vi.mock('./supabase', () => ({ supabase: { rpc } }))
import { chargeForDownload, isProjectPaid } from './download-charge'
import { FREE_UNTIL, setFreeClock } from './free-period'
import { generationCreditCost } from './spyda-api'

beforeEach(() => rpc.mockReset())
const row = (credits_charged: number) => ({ data: [{ wallet_balance: 500, credits_charged }], error: null })

describe('paying for a download', () => {
  it('sends the project, and reports a repeat download as free', async () => {
    rpc.mockResolvedValueOnce(row(0))
    expect(await chargeForDownload('image', true, 'a.png', 'flyer:1')).toEqual({ balance: 500, charged: 0 })
    expect(rpc).toHaveBeenCalledWith('charge_download', { p_kind: 'image', p_compressed: true, p_file_name: 'a.png', p_project: 'flyer:1' })
  })
  it('still works before the database script has been run', async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { code: 'PGRST202', message: 'missing' } }).mockResolvedValueOnce(row(100))
    expect(await chargeForDownload('file', false, 'a.pdf', 'studio:1')).toEqual({ balance: 500, charged: 100 })
    expect(rpc).toHaveBeenLastCalledWith('charge_download', { p_kind: 'file', p_compressed: false, p_file_name: 'a.pdf' })
  })
  it('never sends a key without a real project in it', async () => {
    for (const bad of ['video:undefined', 'video:null', 'flyer:', '']) {
      expect(await isProjectPaid(bad, 'a.mp4')).toBe(false)
      rpc.mockResolvedValueOnce(row(100))
      await chargeForDownload('video', false, 'a.mp4', bad)
      expect(rpc).toHaveBeenLastCalledWith('charge_download', { p_kind: 'video', p_compressed: false, p_file_name: 'a.mp4' })
    }
    expect(rpc).toHaveBeenCalledTimes(4)
  })
  it('never charges a second time after any other error', async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { code: 'P0001', message: 'Not enough Spyda credits' } })
    await expect(chargeForDownload('file', false, 'a.pdf', 'studio:1')).rejects.toThrow('You need 100')
    expect(rpc).toHaveBeenCalledTimes(1)
  })
  it('only calls a project paid when the server says so', async () => {
    rpc.mockResolvedValueOnce({ data: true, error: null })
    expect(await isProjectPaid('flyer:1', 'a.png')).toBe(true)
    rpc.mockResolvedValueOnce({ data: null, error: { code: 'PGRST202' } })
    expect(await isProjectPaid('flyer:1', 'a.png')).toBe(false)
    rpc.mockRejectedValueOnce(new Error('offline'))
    expect(await isProjectPaid('flyer:1', 'a.png')).toBe(false)
  })
})

describe('downloads in the free period', () => {
  it('leaves the wallet alone until January is over, then charges again', async () => {
    setFreeClock(() => FREE_UNTIL - 1)
    expect(await chargeForDownload('image', true, 'a.png', 'flyer:1')).toEqual({ balance: null, charged: 0 })
    expect(generationCreditCost('openai', false)).toBe(0)
    expect(rpc).not.toHaveBeenCalled()
    setFreeClock(() => FREE_UNTIL)
    rpc.mockResolvedValueOnce(row(100))
    expect((await chargeForDownload('image', false, 'a.png', 'flyer:1')).charged).toBe(100)
    expect(generationCreditCost('openai', false)).toBe(30)
  })
})
