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

export interface PromotionSettings {
  enabled: boolean
  default_tier_id: number
  trial_tab_name: string
  paid_tab_name: string
  promo_icon_enabled: boolean
  promo_icon_url: string
}

export interface PromotionTier {
  id: number
  name: string
  enabled: boolean
  signup_gift_quota: number
  inviter_gift_quota: number
  gift_validity_days: number
  allowed_groups: string
}

export interface PromotionAdminData {
  settings: PromotionSettings
  tiers: PromotionTier[]
  group_ratios: Record<string, number>
}

export interface ManagedInviteCode {
  user_id: number
  username: string
  code: string
  tier_id: number
  enabled: boolean
}

export interface PageData<T> {
  page: number
  page_size: number
  total: number
  items: T[]
}

export interface SelfPromotion {
  enabled: boolean
  code_enabled: boolean
  code: string
  tier_id: number
  tier_name: string
  tier_override?: boolean
  referred_count: number
  rewarded_count: number
  reward_quota: number
  signup_gift_quota?: number
  inviter_gift_quota?: number
}

export interface GiftQuotaSummary {
  available_quota: number
  eligible_groups: string[]
  next_expiry: number
}
