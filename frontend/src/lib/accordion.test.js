import { describe, it, expect } from 'vitest'
import { defaultOpenIds, toggleOpenId } from './accordion.js'

const routines = [{ id: 'a' }, { id: 'b' }, { id: 'c' }]
const week = { 1: 'a', 3: 'b', 5: 'c' }

describe('defaultOpenIds', () => {
  it('abre só o treino de hoje', () => {
    expect(defaultOpenIds(routines, week, 3, null)).toEqual(['b'])
  })
  it('dia de descanso: tudo minimizado', () => {
    expect(defaultOpenIds(routines, week, 0, null)).toEqual([])
  })
  it('respeita a escolha da sessão, mesmo vazia', () => {
    expect(defaultOpenIds(routines, week, 3, [])).toEqual([])
    expect(defaultOpenIds(routines, week, 3, ['a', 'c'])).toEqual(['a', 'c'])
  })
  it('ignora id guardado que não existe mais', () => {
    expect(defaultOpenIds(routines, week, 3, ['x', 'a'])).toEqual(['a'])
  })
})

describe('toggleOpenId', () => {
  it('abre e minimiza', () => {
    expect(toggleOpenId([], 'a')).toEqual(['a'])
    expect(toggleOpenId(['a', 'b'], 'a')).toEqual(['b'])
  })
})
