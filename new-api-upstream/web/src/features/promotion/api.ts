/*
Copyright (C) 2023-2026 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/
import { api } from '@/lib/api'
import { requireServerSuccess } from '@/lib/server-error-message'

import type {
  GiftQuotaSummary,
  ManagedInviteCode,
  PageData,
  PromotionAdminData,
  PromotionSettings,
  PromotionTier,
  SelfPromotion,
} from './types'

type ApiResponse<T> = { success: boolean; data: T }

export async function getPromotionAdminData() {
  const response = await api.get<ApiResponse<PromotionAdminData>>(
    '/api/option/promotion'
  )
  return requireServerSuccess(response.data)
}

export async function savePromotionSettings(settings: PromotionSettings) {
  const response = await api.put<ApiResponse<null>>(
    '/api/option/promotion',
    settings
  )
  return requireServerSuccess(response.data)
}

export async function createPromotionTier(
  tier: Omit<PromotionTier, 'id' | 'allowed_groups'> & {
    allowed_groups: string[]
  }
) {
  const response = await api.post<ApiResponse<PromotionTier>>(
    '/api/option/promotion/tiers',
    tier
  )
  return requireServerSuccess(response.data)
}

export async function updatePromotionTier(
  id: number,
  tier: Omit<PromotionTier, 'id' | 'allowed_groups'> & {
    allowed_groups: string[]
  }
) {
  const response = await api.put<ApiResponse<PromotionTier>>(
    `/api/option/promotion/tiers/${id}`,
    tier
  )
  return requireServerSuccess(response.data)
}

export async function deletePromotionTier(id: number) {
  const response = await api.delete<ApiResponse<null>>(
    `/api/option/promotion/tiers/${id}`
  )
  return requireServerSuccess(response.data)
}

export async function getManagedInviteCodes(params: {
  keyword: string
  p: number
  page_size: number
}) {
  const response = await api.get<ApiResponse<PageData<ManagedInviteCode>>>(
    '/api/option/promotion/codes',
    { params }
  )
  return requireServerSuccess(response.data)
}

export async function updateManagedInviteCode(
  code: ManagedInviteCode
) {
  const response = await api.patch<ApiResponse<null>>(
    `/api/option/promotion/codes/${code.user_id}`,
    { code: code.code, tier_id: code.tier_id, enabled: code.enabled }
  )
  return requireServerSuccess(response.data)
}

export async function getSelfPromotion() {
  const response = await api.get<ApiResponse<SelfPromotion>>(
    '/api/user/promotion'
  )
  return response.data
}

export async function getGiftQuotaSummary() {
  const response = await api.get<ApiResponse<GiftQuotaSummary>>(
    '/api/user/gift-wallet'
  )
  return response.data
}
