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
import dayjs from '@/lib/dayjs'

import type {
  RequestTranscriptDraftFilters,
  RequestTranscriptFilters,
} from '../types'

export function createDefaultRequestTranscriptDraftFilters(): RequestTranscriptDraftFilters {
  const today = dayjs().format('YYYY-MM-DD')
  return {
    userId: '',
    modelName: '',
    status: '',
    startDate: today,
    endDate: today,
  }
}

export function areRequestTranscriptFiltersEqual(
  left: RequestTranscriptFilters,
  right: RequestTranscriptFilters
): boolean {
  const keys = [
    'page',
    'size',
    'user_id',
    'model_name',
    'status',
    'start_timestamp',
    'end_timestamp',
  ] as const
  return keys.every((key) => left[key] === right[key])
}

export function buildRequestTranscriptFilters(
  draft: RequestTranscriptDraftFilters,
  size: number
): RequestTranscriptFilters {
  const filters: RequestTranscriptFilters = { page: 1, size }
  const userId = Number(draft.userId)
  if (Number.isSafeInteger(userId) && userId > 0) filters.user_id = userId
  if (draft.modelName.trim()) filters.model_name = draft.modelName.trim()
  if (
    draft.status === 'completed' ||
    draft.status === 'partial' ||
    draft.status === 'error'
  ) {
    filters.status = draft.status
  }
  if (draft.startDate) {
    const start = dayjs(draft.startDate).startOf('day')
    if (start.isValid()) filters.start_timestamp = start.unix()
  }
  if (draft.endDate) {
    const end = dayjs(draft.endDate).endOf('day')
    if (end.isValid()) filters.end_timestamp = end.unix()
  }
  return filters
}

export function hasInvalidRequestTranscriptDateRange(
  draft: RequestTranscriptDraftFilters
): boolean {
  if (!draft.startDate || !draft.endDate) return false
  const start = dayjs(draft.startDate)
  const end = dayjs(draft.endDate)
  return start.isValid() && end.isValid() && start.isAfter(end, 'day')
}
