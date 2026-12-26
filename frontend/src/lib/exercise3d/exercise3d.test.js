import { describe, it, expect } from 'vitest'
import { EX3D_IDS, has3d } from './ids.js'
import data from './map.json'
import { EXIDX } from '../exercises.js'

describe('3D exercise mapping', () => {
  it('ids.js stays in sync with map.json', () => {
    expect([...EX3D_IDS].sort()).toEqual(Object.keys(data.map).sort())
  })

  it('every mapped id is a real catalogue exercise with a clip entry', () => {
    for (const [id, entry] of Object.entries(data.map)) {
      expect(EXIDX[id], id).toBeTruthy()
      expect(data.clips[entry.ttf], id).toBeTruthy()
      expect(['exato', 'aproximado']).toContain(entry.tipo)
    }
  })

  it('covers the fullbody 3x exercises', () => {
    const fullbody = ['0043', '0025', '0027', '0085', '0405', '0585', '0201', '0605', '0126',
      '0032', '0652', '0314', '0410', '0861', '0586', '0447', '0334', '0383',
      '0739', '0251', '0292', '1409', '0818', '0597', '0313', '0430', '0594', '0472']
    for (const id of fullbody) expect(has3d(id), id).toBe(true)
  })

  it('approximate matches are labelled, never passed off as exact', () => {
    // EZ-bar curl shows a straight-bar 3D; leg press 45 shows the machine clip.
    expect(data.map['0447'].tipo).toBe('aproximado')
    expect(data.map['0739'].tipo).toBe('aproximado')
    expect(data.map['0025'].tipo).toBe('exato')
  })
})
