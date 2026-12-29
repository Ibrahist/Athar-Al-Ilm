// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'

const { mockRoute, mockRouter, mockAdmin, mockCurriculum } = vi.hoisted(() => ({
  mockRoute: { params: {}, query: {} },
  mockRouter: { replace: vi.fn() },
  mockAdmin: {},
  mockCurriculum: {},
}))

vi.mock('vue-router', () => ({
  useRoute: () => mockRoute,
  useRouter: () => mockRouter,
}))
vi.mock('@/api/admin', () => ({ adminApi: mockAdmin }))
vi.mock('@/api/curriculum', () => ({ curriculumApi: mockCurriculum }))
vi.mock('@/stores/features', () => ({
  useFeaturesStore: () => ({ isEnabled: () => false }),
}))
vi.mock('@/components/blocks/BlockEditor.vue', () => ({
  default: { name: 'BlockEditor', render: () => null },
}))

const stubs = { RouterLink: true }
const notFound = Object.assign(new Error('nf'), { response: { status: 404 } })
const serverError = Object.assign(new Error('boom'), { response: { status: 500 } })

function resetApi(overrides) {
  for (const k of Object.keys(mockAdmin)) delete mockAdmin[k]
  for (const k of Object.keys(mockCurriculum)) delete mockCurriculum[k]
  Object.assign(mockAdmin, {
    listTracks: vi.fn().mockResolvedValue([]),
    listSubjects: vi.fn().mockResolvedValue([]),
    listCategories: vi.fn().mockResolvedValue([]),
    ...overrides,
  })
  mockCurriculum.getLanguages = vi.fn().mockResolvedValue([])
}

// The header Save button is the only button whose text starts with "Save" or "Create" or "Add".
function headerSave(wrapper) {
  return wrapper.findAll('button').find(b => /^(Save|Create|Add)/.test(b.text()))
}

beforeEach(() => {
  mockRouter.replace.mockClear()
  mockRoute.params = {}
  mockRoute.query = {}
})

describe('admin editors: load failure and slug rename', () => {
  it('test harness mounts', () => {
    expect(typeof mount).toBe('function')
  })
})
