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
import { useMutation, useQueryClient } from '@tanstack/react-query'
import i18next from 'i18next'
import { toast } from 'sonner'

import { handleServerError } from '@/lib/handle-server-error'
import { requireServerSuccess } from '@/lib/server-error-message'

import { updatePasskeyDomains, updateSystemOption } from '../api'
import type { UpdateOptionRequest, UpdatePasskeyDomainsRequest } from '../types'

// Configuration keys that require status refresh
const STATUS_RELATED_KEYS = new Set([
  'SystemName',
  'Logo',
  'CompactLogo',
  'Favicon',
  'SiteBanner',
  'HeaderNavModules',
  'SidebarModulesAdmin',
  'Notice',
  'console_setting.api_info',
  'console_setting.api_info_enabled',
  'console_setting.announcements',
  'console_setting.announcements_enabled',
  'console_setting.faq',
  'console_setting.faq_enabled',
  'console_setting.uptime_kuma_groups',
  'console_setting.uptime_kuma_enabled',
  'LogConsumeEnabled',
  'log_setting.user_export_enabled',
  'log_setting.max_range_days',
  'QuotaPerUnit',
  'USDExchangeRate',
  'DisplayInCurrencyEnabled',
  'DisplayTokenStatEnabled',
  'general_setting.quota_display_type',
  'general_setting.custom_currency_symbol',
  'general_setting.custom_currency_exchange_rate',
  'oidc.display_name',
  'ServerAddress',
  'customer_support_qq',
  'customer_support_wechat',
  'customer_support_telegram',
  'passkey.enabled',
  'passkey.rp_id',
  'passkey.legacy_rp_ids',
  'passkey.origins',
  'QuotaRemindEnabled',
  'QuotaRemindThreshold',
  'ImageStudioEnabled',
])

export function useUpdateOption() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async (request: UpdateOptionRequest) =>
      requireServerSuccess(await updateSystemOption(request)),
    onSuccess: (data, variables) => {
      if (data.success) {
        // Always refresh system-options
        queryClient.invalidateQueries({ queryKey: ['system-options'] })

        if (variables.key === 'Notice') {
          // The notification popover keeps the current notice in its own
          // query, so changing the option must invalidate that query too.
          void queryClient.invalidateQueries({ queryKey: ['notice'] })
          try {
            window.localStorage.setItem(
              'ace-notice-updated',
              String(Date.now())
            )
          } catch {
            /* Storage can be disabled. */
          }
          window.dispatchEvent(new Event('ace-notice-updated'))
        }

        if (
          [
            'GroupDisplayOrder',
            'GroupRatio',
            'UserUsableGroups',
            'GroupGroupRatio',
          ].includes(variables.key)
        ) {
          void queryClient.invalidateQueries({ queryKey: ['pricing'] })
          // The public console is a separate React app on the same origin.
          try {
            window.localStorage.setItem(
              'ace-pricing-updated',
              String(Date.now())
            )
          } catch {
            /* Storage can be disabled. */
          }
          window.dispatchEvent(new Event('ace-pricing-updated'))
        }
        if (['SystemName', 'Logo', 'CompactLogo', 'Favicon'].includes(variables.key)) {
          try {
            window.localStorage.setItem(
              'ace-branding-updated',
              String(Date.now())
            )
          } catch {
            /* Storage can be disabled. */
          }
          window.dispatchEvent(new Event('ace-branding-updated'))
        }
        if (variables.key === 'ImageStudioEnabled') {
          try {
            window.localStorage.setItem(
              'ace-image-studio-updated',
              String(Date.now())
            )
          } catch {
            /* Storage can be disabled. */
          }
          window.dispatchEvent(new Event('ace-image-studio-updated'))
        }

        // If updating frontend-display-related config, also refresh status
        if (STATUS_RELATED_KEYS.has(variables.key)) {
          void queryClient.invalidateQueries({ queryKey: ['status'] })
          try {
            window.localStorage.removeItem('status')
            window.localStorage.setItem(
              'ace-status-updated',
              String(Date.now())
            )
          } catch {
            /* empty */
          }
        }

        toast.success(i18next.t('Setting updated successfully'))
      } else {
        handleServerError(data, i18next.t('Failed to update setting'))
      }
    },
    onError: (error: Error) => {
      handleServerError(error, i18next.t('Failed to update setting'))
    },
  })
}

export function useUpdatePasskeyDomains() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (request: UpdatePasskeyDomainsRequest) => {
      const result = await updatePasskeyDomains(request)
      if (
        result.code === 'PASSKEY_RP_ID_REMOVAL_CONFIRMATION_REQUIRED' &&
        result.data
      ) {
        return result
      }
      return requireServerSuccess(result)
    },
    onSuccess: (result, request) => {
      if (request.preview || !result.success) return
      queryClient.invalidateQueries({ queryKey: ['system-options'] })
      queryClient.invalidateQueries({ queryKey: ['status'] })
      try {
        window.localStorage.removeItem('status')
      } catch {
        /* Storage may be disabled. */
      }
      toast.success(i18next.t('Setting updated successfully'))
    },
    onError: (error: Error) =>
      handleServerError(error, i18next.t('Failed to update setting')),
  })
}
