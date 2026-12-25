import { test } from 'node:test'
import assert from 'node:assert/strict'
import { openOnHeadset, selectHeadset } from '../scripts/pico.mjs'
const phone = 'OTHER device product:phone model:phone\n'
const visor = 'VISOR device product:pico_4 model:PICO_4_Ultra\n'
test('USB launcher skips unrelated devices and never rebinds an occupied port', () => {
  assert.throws(() => selectHeadset(phone))
  assert.throws(() => selectHeadset(visor + 'OTHER device model:Pico_2'))
  assert.throws(() => selectHeadset(visor, 'OTHER'))
  assert.equal(selectHeadset(phone + visor), 'VISOR')
  const calls: string[][] = []
  let mapping = ''
  const adb = (...args: string[]) => {
    calls.push(args)
    return args[0] === 'devices' ? phone + visor : mapping
  }
  openOnHeadset(adb, {}, ['--check'])
  assert.equal(calls.length, 1)
  openOnHeadset(adb, {}, [])
  assert.deepEqual(calls.at(-2), ['-s', 'VISOR', 'reverse', '--no-rebind', 'tcp:4173', 'tcp:4173'])
  assert.equal(calls.at(-1)?.at(-1), 'http://localhost:4173/')
  mapping = 'UsbFfs tcp:4173 tcp:8080'
  assert.throws(() => openOnHeadset(adb, {}, []))
  assert.equal(calls.at(-1)?.at(-1), '--list')
})
