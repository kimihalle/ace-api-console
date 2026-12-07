/*
Copyright (C) 2023-2026 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as published by
the Free Software Foundation, either version 3 of the License, or
(at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/
import { afterEach, expect, it, vi } from 'vitest'

import {
  areRequestTranscriptFiltersEqual,
  buildRequestTranscriptFilters,
  createDefaultRequestTranscriptDraftFilters,
  hasInvalidRequestTranscriptDateRange,
} from '../filters'

afterEach(() => {
  vi.useRealTimers()
})

it('defaults the archive date range to today', () => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-12-06T10:00:00+08:00'))

  const draft = createDefaultRequestTranscriptDraftFilters()
  expect(draft.startDate).toBe('2026-12-06')
  expect(draft.endDate).toBe('2026-12-06')

  const filters = buildRequestTranscriptFilters(draft, 20)
  expect(filters.start_timestamp).toBeGreaterThan(0)
  expect(filters.end_timestamp).toBeGreaterThan(filters.start_timestamp ?? 0)
})

it('compares applied archive filters by value for repeat-search refreshes', () => {
  const left = buildRequestTranscriptFilters(
    createDefaultRequestTranscriptDraftFilters(),
    20
  )
  const right = { ...left }
  expect(areRequestTranscriptFiltersEqual(left, right)).toBe(true)
  expect(areRequestTranscriptFiltersEqual(left, { ...right, page: 2 })).toBe(
    false
  )
})

it('converts a valid date range and all metadata filters to API parameters', () => {
  const filters = buildRequestTranscriptFilters(
    {
      userId: '42',
      modelName: '  gpt-test  ',
      status: 'partial',
      startDate: '2026-12-01',
      endDate: '2026-12-03',
    },
    20
  )

  expect(filters).toMatchObject({
    page: 1,
    size: 20,
    user_id: 42,
    model_name: 'gpt-test',
    status: 'partial',
  })
  expect(filters.start_timestamp).toBeGreaterThan(0)
  expect(filters.end_timestamp).toBeGreaterThan(filters.start_timestamp ?? 0)
})

it('rejects reversed dates without treating an incomplete range as invalid', () => {
  expect(
    hasInvalidRequestTranscriptDateRange({
      userId: '',
      modelName: '',
      status: '',
      startDate: '2026-12-04',
      endDate: '2026-12-03',
    })
  ).toBe(true)
  expect(
    hasInvalidRequestTranscriptDateRange({
      userId: '',
      modelName: '',
      status: '',
      startDate: '2026-12-04',
      endDate: '',
    })
  ).toBe(false)
})

it('ignores invalid user IDs and unsupported statuses', () => {
  expect(
    buildRequestTranscriptFilters(
      {
        userId: 'not-a-number',
        modelName: '',
        status: 'unknown',
        startDate: '',
        endDate: '',
      },
      20
    )
  ).toEqual({ page: 1, size: 20 })
})
