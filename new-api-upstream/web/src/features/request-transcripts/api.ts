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
import { t } from 'i18next'

import type { ApiResponse } from '@/features/profile/types'
import { api, getFreshAuthHeaders } from '@/lib/api'
import { createServerError } from '@/lib/server-error-message'

import type {
  RequestTranscript,
  RequestTranscriptCleanupResult,
  RequestTranscriptConfig,
  RequestTranscriptDetail,
  RequestTranscriptFilters,
  RequestTranscriptPage,
} from './types'

type ExportFilters = Omit<RequestTranscriptFilters, 'page' | 'size'>

function toQueryParams(params: Partial<RequestTranscriptFilters>): URLSearchParams {
  const query = new URLSearchParams()
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== '') query.set(key, String(value))
  })
  return query
}

function requireData<T>(response: ApiResponse<T>, fallback: string): T {
  if (!response.success || response.data === undefined) {
    throw createServerError(response, t(fallback))
  }
  return response.data
}

export async function getRequestTranscriptConfig(): Promise<RequestTranscriptConfig> {
  const response = await api.get<ApiResponse<RequestTranscriptConfig>>(
    '/api/request-transcripts/config'
  )
  return requireData(response.data, 'Failed to load request archive settings')
}

export async function updateRequestTranscriptConfig(
  config: RequestTranscriptConfig
): Promise<RequestTranscriptConfig> {
  const response = await api.put<ApiResponse<RequestTranscriptConfig>>(
    '/api/request-transcripts/config',
    config
  )
  return requireData(response.data, 'Failed to save request archive settings')
}

export async function getRequestTranscripts(
  params: RequestTranscriptFilters
): Promise<RequestTranscriptPage> {
  const response = await api.get<ApiResponse<RequestTranscriptPage>>(
    `/api/request-transcripts?${toQueryParams(params)}`
  )
  return requireData(response.data, 'Failed to load request archive records')
}

export async function getRequestTranscript(
  requestId: string
): Promise<RequestTranscriptDetail> {
  const response = await api.get<ApiResponse<RequestTranscriptDetail>>(
    `/api/request-transcripts/${encodeURIComponent(requestId)}`
  )
  return requireData(response.data, 'Failed to load request archive details')
}

export async function cleanExpiredRequestTranscripts(): Promise<RequestTranscriptCleanupResult> {
  const response = await api.delete<
    ApiResponse<RequestTranscriptCleanupResult>
  >('/api/request-transcripts')
  return requireData(response.data, 'Failed to clean expired request records')
}

export async function exportRequestTranscripts(
  filters: ExportFilters
): Promise<Blob> {
  const response = await fetch(
    `/api/request-transcripts/export?${toQueryParams(filters)}`,
    {
      credentials: 'include',
      headers: await getFreshAuthHeaders(),
    }
  )
  if (!response.ok) {
    const body: unknown = await response.json().catch(() => null)
    throw createServerError(body ?? { status: response.status }, t('Failed to export request archive'))
  }
  return response.blob()
}

export type { RequestTranscript }
