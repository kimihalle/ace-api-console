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
import { afterEach, expect, test, vi } from 'vitest'

import { api } from '@/lib/api'
import { parseQuotaFromDollars, quotaUnitsToEditableAmount } from '@/lib/format'
import {
  DEFAULT_CURRENCY_CONFIG,
  useSystemConfigStore,
} from '@/stores/system-config-store'

import { createPromotionTier } from './api'

afterEach(() => vi.restoreAllMocks())

test('converts a decimal display amount to integer quota units', () => {
  useSystemConfigStore.getState().setConfig({
    currency: { ...DEFAULT_CURRENCY_CONFIG },
  })

  expect(parseQuotaFromDollars(0.1)).toBe(50_000)
  expect(quotaUnitsToEditableAmount(50_000)).toBe(0.1)
})

test('rejects an unsuccessful HTTP-200 tier creation response', async () => {
  vi.spyOn(api, 'post').mockResolvedValue({
    data: { success: false, message: 'Tier validation failed' },
  } as never)

  await expect(
    createPromotionTier({
      name: 'Starter',
      enabled: true,
      signup_gift_quota: 0,
      inviter_gift_quota: 0,
      gift_validity_days: 0,
      allowed_groups: [],
    })
  ).rejects.toThrow('Tier validation failed')
})
