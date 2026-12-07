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
import { describe, expect, test } from 'vitest'

import {
  formatCompactNumber,
  formatNumber,
  formatTimestampRelative,
} from './format'

describe('locale-aware formatters', () => {
  test('accepts the internal Simplified Chinese language code', () => {
    expect(() => formatNumber(1234.5, 'zhCN')).not.toThrow()
    expect(formatNumber(1234.5, 'zhCN')).toBe(
      new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 }).format(
        1234.5
      )
    )
  })

  test('normalizes locale arrays for compact and relative number formatting', () => {
    expect(() => formatCompactNumber(12345, ['zhCN', 'en'])).not.toThrow()
    expect(() =>
      formatTimestampRelative(Date.now(), 'milliseconds', 'zhCN')
    ).not.toThrow()
  })
})
