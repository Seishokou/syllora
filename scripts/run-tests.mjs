import { spawnSync } from 'node:child_process'

const files = [
  'tests/advisorPrivacy.test.ts',
  'tests/studentAdvice.test.ts',
  'tests/advisorContext.test.ts',
  'tests/wordLimit.test.ts',
  'tests/academicReview.test.ts',
]

const result = spawnSync(
  process.execPath,
  ['--import', 'tsx', '--test', ...files],
  {
    stdio: 'inherit',
    env: { ...process.env, TSX_TSCONFIG_PATH: 'tsconfig.app.json' },
  },
)

process.exit(result.status ?? 1)
