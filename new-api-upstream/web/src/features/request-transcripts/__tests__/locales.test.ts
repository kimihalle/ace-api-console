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
import { createInstance } from 'i18next'
import { expect, it } from 'vitest'

import zhCN from '@/i18n/locales/zh.json'

it('loads request archive labels from the active Chinese translation namespace', async () => {
  const i18n = createInstance()
  await i18n.init({
    lng: 'zhCN',
    fallbackLng: 'en',
    resources: { zhCN: { translation: zhCN.translation } },
  })

  expect(i18n.t('Request Archive')).toBe('请求归档')
  expect(i18n.t('Capture settings')).toBe('采集设置')
  expect(i18n.t('Start date')).toBe('开始日期')
  expect(i18n.t('End date')).toBe('结束日期')
  expect(i18n.t('Refresh')).toBe('刷新')
})
