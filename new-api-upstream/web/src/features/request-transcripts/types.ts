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

export interface RequestTranscriptConfig {
  enabled: boolean
  retention_days: number
}

export interface RequestTranscript {
  request_id: string
  user_id: number
  username: string
  model: string
  created_at: number
  status: 'completed' | 'partial' | 'error'
  prompt_tokens: number
  completion_tokens: number
  is_stream: boolean
  truncated: boolean
}

export interface RequestTranscriptMessage {
  role: string
  content: string
}

export interface RequestTranscriptDetail {
  request_id: string
  user_id: number
  username: string
  model: string
  created_at: number
  status: 'completed' | 'partial' | 'error'
  input: RequestTranscriptMessage[]
  output: string
  reasoning_summary?: string
  usage: { input_tokens: number; output_tokens: number }
  is_stream: boolean
  truncated: boolean
}

export interface RequestTranscriptFilters {
  page: number
  size: number
  user_id?: number
  model_name?: string
  status?: 'completed' | 'partial' | 'error'
  start_timestamp?: number
  end_timestamp?: number
}

export interface RequestTranscriptDraftFilters {
  userId: string
  modelName: string
  status: string
  startDate: string
  endDate: string
}

export interface RequestTranscriptPage {
  items: RequestTranscript[]
  total: number
}

export interface RequestTranscriptCleanupResult {
  deleted_count: number
}
