import { describe, expect, it } from 'vitest'
import { assetKey, createProfile, profiles } from './brand-kit'
function store() {
  const data = new Map<string,string>()
  return {getItem:(k:string)=>data.get(k)??null,setItem:(k:string,v:string)=>{data.set(k,v)}}
}
describe('brand kits',()=>{
  it('keeps existing workspace assets under their original key',()=>expect(assetKey('default')).toBe('spyda.brandAssets.v1'))
  it('persists named businesses without sharing their asset lists',()=>{
    const db=store(), a=createProfile(db,'Lounge 44'), b=createProfile(db,'CBN Accounting')
    db.setItem(assetKey(a.id),'orange')
    expect(db.getItem(assetKey(b.id))).toBeNull()
    expect(profiles(db).map(k=>k.name)).toEqual(['Workspace kit','Lounge 44','CBN Accounting'])
  })
  it('rejects blank or duplicate names without modifying the list',()=>{
    const db=store();createProfile(db,'Example')
    for(const name of ['   ',' example ','Workspace kit'])expect(()=>createProfile(db,name)).toThrow()
    expect(profiles(db)).toHaveLength(2)
  })
})
