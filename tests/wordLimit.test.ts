import test from 'node:test'
import assert from 'node:assert/strict'
import { limitWords } from '../shared/wordLimit.js'

test('short text is unchanged', () => {
  assert.deepEqual(limitWords('One two three.', 10), {
    text: 'One two three.',
    truncated: false,
  })
})

test('long text stops at a sentence boundary when available', () => {
  const result = limitWords('One two three. Four five six seven eight.', 5)
  assert.equal(result.truncated, true)
  assert.equal(result.text, 'One two three.')
})

test('long text without a sentence boundary uses an ellipsis', () => {
  const result = limitWords('one two three four five six seven', 4)
  assert.equal(result.truncated, true)
  assert.equal(result.text, 'one two three four…')
})
