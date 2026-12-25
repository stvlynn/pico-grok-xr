import { test } from 'node:test'
import assert from 'node:assert/strict'
import { VALID_SHAPES, DEFAULT_COLORS, resolveAgentAvatar } from 'grok-bot-sdk/avatar'
import { SHAPES } from '../src/avatar.ts'
import { Desk, ACCOUNT_COLORS } from '../src/model.ts'

import { spokenField } from '../src/voice.ts'

// No ambient web storage or file-backed Node storage in these tests.
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: { getItem: () => null, setItem: () => {} },
})
test('every shape ID in the pinned Grok Bot SDK has an original 3D sculpt', () => {
  assert.deepEqual(SHAPES.map(s => s.id).sort(), [...VALID_SHAPES].sort())
})
test('calibration changes real scale and collider extents without losing relative placement', () => {
  const d = new Desk()
  for (const b of d.bots) {
    const { position } = d.physics.body(b.id)!
    assert.ok(position)
  }
  d.fit(0.36, 0.24)
  for (const b of d.bots) {
    const { position } = d.physics.body(b.id)!
    assert.equal(position.y, b.radius)
    assert.ok(Math.abs(position.x) + b.radius <= 0.18)
    assert.ok(Math.abs(position.z) + b.radius <= 0.12)
  }
  d.fit(1.1, 0.66)
  assert.ok(Math.abs(d.physics.body('flower')!.position.z + 0.145) < 1e-7)
  d.physics.dispose()
})

test('cloud creation offers the exact SDK palette and native shapes', () => {
  const colours = DEFAULT_COLORS.map(
    avatarColor => resolveAgentAvatar({ avatarColor, agentId: 'fixture' }).character.baseHex,
  )
  assert.deepEqual([...ACCOUNT_COLORS].sort(), colours.sort())
  const d = new Desk()
  for (const [i, shape] of SHAPES.entries()) {
    const color = ACCOUNT_COLORS[i % ACCOUNT_COLORS.length]
    const remote = d.remoteProfile({ id: 'id-' + i, shape: shape.id, name: shape.label, color })
    assert.equal(remote.shape, shape.id)
    assert.equal(remote.color, color)
  }
})
test('voice profile values remove final punctuation, reject excess input and avoid existing account names', () => {
  assert.equal(spokenField('  小岛。', 12), '小岛')
  assert.equal(spokenField('Make  notes!', 24), 'Make notes')
  assert.throws(() => spokenField('……'.repeat(15), 12))
  assert.throws(() => spokenField('。', 12))
  const d = new Desk()
  d.status = {
    mode: 'sdk',
    label: 'Grok Bot',
    bots: [
      { id: 'a', name: '奶油花' },
      { id: 'b', name: '奶油花2' },
    ],
  }
  assert.equal(d.suggestedName('flower'), '奶油花3')
})
test('switching or closing a conversation cannot commit a different Bot’s pending question', () => {
  const d = new Desk(),
    [a, b] = d.bots
  d.focus(a.id)
  a.draft = '我的问题'
  d.voice.phase = 'review'
  d.focus(b.id)
  assert.equal(d.voice.phase, 'idle')
  d.voice.commit()
  assert.equal(a.draft, '我的问题')
  assert.deepEqual(b.history, [])
  d.focus(a.id)
  d.voice.discard()
  assert.equal(a.draft, '')
})
